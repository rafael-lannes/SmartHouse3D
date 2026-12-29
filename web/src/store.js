import { post, call, isNative } from './bridge.js';
import { isStatelessAC } from './config.js';

const STORAGE_KEY = 'house-control:state:v1';

export const AC_MODES = ['cool', 'heat', 'dry', 'fan', 'auto'];
export const AC_FANS = ['auto', 'low', 'medium', 'high', 'turbo'];
export const AC_SWINGS = ['swing', 'l1', 'l2', 'l3', 'l4', 'l5', 'off'];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function defaultLight(cfg) {
  return { on: false, brightness: 0.8, temp: 3000, color: cfg.color || null };
}

function defaultAC(cfg, outdoor) {
  return {
    on: false, target: 24, mode: 'cool', fan: 'auto', swing: 'swing',
    sleep: false, eco: false, roomTemp: Math.min(outdoor - 2, 27),
    // On but not running right now (a real thermostat says so); never sent to a device.
    idle: false,
  };
}

function defaultFan() {
  return { on: false, speed: 1, lightOn: false, reverse: false };
}

function defaultRemote(cfg) {
  return { on: false, level: cfg.track?.default ?? 0, lastPressed: 0 };
}

function hasIrButtons(cfg) {
  return isStatelessAC(cfg);
}

export function createStore(config) {
  const listeners = new Set();
  const lightCfg = new Map(config.lights.map((l) => [l.id, l]));
  const lightGroupCfg = new Map((config.lightGroups || []).map((g) => [g.id, g]));
  const acCfg = new Map(config.acs.map((a) => [a.id, a]));
  const fanCfg = new Map((config.fans || []).map((f) => [f.id, f]));
  const remoteCfg = new Map((config.remotes || []).map((r) => [r.id, r]));

  const state = { lights: {}, acs: {}, fans: {}, remotes: {}, scene: null };
  for (const l of config.lights) state.lights[l.id] = defaultLight(l);
  for (const a of config.acs) state.acs[a.id] = defaultAC(a, config.outdoorTemp);
  for (const f of config.fans || []) state.fans[f.id] = defaultFan();
  for (const r of config.remotes || []) state.remotes[r.id] = defaultRemote(r);
  // What each real AC can do, as reported by the native side. A simulated AC can do everything.
  const features = {};
  // IR/RF stateless devices whose restored state may be stale since the PC was last on.
  const unconfirmed = new Set();

  let restored = false;
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && saved.home === config.name) {
      for (const [id, s] of Object.entries(saved.lights || {})) if (state.lights[id]) Object.assign(state.lights[id], s);
      for (const [id, s] of Object.entries(saved.acs || {})) {
        if (state.acs[id]) {
          Object.assign(state.acs[id], s);
          if (hasIrButtons(acCfg.get(id))) unconfirmed.add(id);
        }
      }
      for (const [id, s] of Object.entries(saved.fans || {})) {
        if (state.fans[id]) {
          Object.assign(state.fans[id], s);
          unconfirmed.add(id);
        }
      }
      for (const [id, s] of Object.entries(saved.remotes || {})) {
        if (state.remotes[id]) {
          Object.assign(state.remotes[id], s);
          const cfg = remoteCfg.get(id);
          if (cfg?.hasPower || cfg?.track?.enabled) unconfirmed.add(id);
        }
      }
      for (const [id, f] of Object.entries(saved.features || {})) if (state.acs[id]) features[id] = f;
      state.scene = saved.scene || null;
      restored = true;
    }
  } catch { /* storage unavailable: start from defaults */ }

  let saveTimer = 0;
  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ home: config.name, ...state, features }));
      } catch { /* ignore */ }
    }, 200);
  }

  function emit(change) {
    for (const fn of listeners) fn(change);
    if (change.type !== 'tick') {
      persist();
      post('summary', summary());
      // The native shell passes this on to its other views of the same home (the panel
      // and the island each run their own store), which adopt it without re-sending.
      if (!change.adopted) {
        post('state', {
          lights: state.lights,
          acs: state.acs,
          fans: state.fans,
          remotes: state.remotes,
          unconfirmed: [...unconfirmed],
          scene: state.scene,
          source: change.source ?? store.source ?? null,
        });
      }
    }
  }

  // One command per device is in flight at a time. Whatever changes meanwhile is merged
  // into a single follow-up, so dragging a slider costs a couple of requests (or infrared
  // key presses) instead of dozens. A change the device refuses is rolled back.
  const COOL_DOWN = { light: 300, ac: 900 };
  const outbox = new Map();

  function transmit(kind, id, patch) {
    if (!isNative) return Promise.resolve();
    const current = kind === 'light' ? state.lights[id] : state.acs[id];
    const sent = call('command', { kind, id, patch, state: { ...current } });
    // Never let a lost reply block the device for good.
    return Promise.race([sent, new Promise((resolve) => setTimeout(resolve, 20000))]);
  }

  function dispatch(kind, id, patch, before) {
    const slot = outbox.get(id);
    if (slot) {
      slot.pending = { ...slot.pending, ...patch };
      slot.before = { ...before, ...slot.before }; // the oldest value is the one to return to
      return;
    }
    const entry = { pending: null, before: null };
    outbox.set(id, entry);
    run(kind, id, patch, before, entry);
  }

  function run(kind, id, patch, before, entry) {
    const started = performance.now();
    transmit(kind, id, patch)
      .catch((error) => rollback(kind, id, patch, before, entry, error))
      .then(() => setTimeout(() => {
        if (!entry.pending) { outbox.delete(id); return; }
        const [next, prior] = [entry.pending, entry.before];
        entry.pending = entry.before = null;
        run(kind, id, next, prior, entry);
      }, Math.max(0, COOL_DOWN[kind] - (performance.now() - started))));
  }

  function rollback(kind, id, patch, before, entry, error) {
    const current = kind === 'light' ? state.lights[id] : state.acs[id];
    let any = false;
    for (const key of error.detail?.failed || Object.keys(patch)) {
      if (!(key in patch)) continue;
      // Changed again in the meantime: that follow-up now falls back to the last good value.
      if (entry.pending && key in entry.pending) { entry.before[key] = before[key]; continue; }
      if (current[key] !== patch[key]) continue; // a real device reported something newer
      current[key] = before[key];
      any = true;
    }
    if (any) emit({ type: kind, id, reverted: true });
    store.onDeviceError?.(id, error.message);
  }

  function sanitizeLight(id, patch) {
    const caps = lightCfg.get(id).capabilities;
    const out = {};
    if ('on' in patch) out.on = Boolean(patch.on);
    if ('brightness' in patch && caps.includes('brightness')) out.brightness = clamp(patch.brightness, 0.05, 1);
    if ('temp' in patch && caps.includes('temp')) { out.temp = clamp(patch.temp, 2200, 6500); out.color = null; }
    if ('color' in patch && caps.includes('color')) out.color = patch.color;
    return out;
  }

  function writeLight(id, patch, { remote = false } = {}) {
    const cur = state.lights[id];
    if (!cur) return false;
    const clean = sanitizeLight(id, patch);
    // Only what actually changed is worth sending to the device.
    const diff = Object.fromEntries(Object.entries(clean).filter(([k, v]) => cur[k] !== v));
    if (!Object.keys(diff).length) return false;
    const before = Object.fromEntries(Object.keys(diff).map((k) => [k, cur[k]]));
    Object.assign(cur, clean);
    if (!remote) dispatch('light', id, diff, before);
    return true;
  }

  function fireAction(id, action, { repeat = 1, silent = false } = {}) {
    if (silent || !isNative || !action || !action.type || action.type === 'simulated') return Promise.resolve();
    const sent = call('action', { id, action, repeat: Math.max(1, Math.min(15, Math.round(repeat))) });
    return Promise.race([sent, new Promise((resolve) => setTimeout(resolve, 25000))])
      .catch((error) => { store.onDeviceError?.(id, error.message); });
  }

  function writeAC(id, patch, { remote = false, silent = false } = {}) {
    const cur = state.acs[id];
    const cfg = acCfg.get(id);
    if (!cur) return false;
    const clean = { ...patch };
    if ('target' in clean) clean.target = clamp(Math.round(clean.target), cfg.min, cfg.max);
    // Switched on here: running until the thermostat says otherwise at the next poll.
    if (!remote && clean.on === true && !cur.on) clean.idle = false;
    const diff = Object.fromEntries(Object.entries(clean).filter(([k, v]) => cur[k] !== v));
    if (!Object.keys(diff).length) return false;
    const before = Object.fromEntries(Object.keys(diff).map((k) => [k, cur[k]]));
    Object.assign(cur, clean);
    const { roomTemp, idle, ...sendable } = diff;
    if (!remote && !silent && Object.keys(sendable).length) {
      if (hasIrButtons(cfg)) {
        const ir = cfg.irButtons;
        if ('on' in sendable) {
          const act = sendable.on ? (ir.powerOn || ir.powerToggle) : (ir.powerOff || ir.powerToggle);
          fireAction(id, act);
        }
        if ('target' in sendable) {
          const delta = cur.target - before.target;
          if (delta > 0 && ir.tempUp) fireAction(id, ir.tempUp, { repeat: delta });
          else if (delta < 0 && ir.tempDown) fireAction(id, ir.tempDown, { repeat: -delta });
        }
        if ('mode' in sendable && ir.mode) fireAction(id, ir.mode);
        if ('fan' in sendable && ir.fan) fireAction(id, ir.fan);
      } else {
        dispatch('ac', id, sendable, before);
      }
    }
    return true;
  }

  function writeFan(id, patch, { remote = false, silent = false } = {}) {
    const cur = state.fans[id];
    const cfg = fanCfg.get(id);
    if (!cur || !cfg) return false;
    const clean = {};
    if ('on' in patch) clean.on = Boolean(patch.on);
    if ('speed' in patch) clean.speed = clamp(Math.round(Number(patch.speed)), 1, cfg.levels);
    if ('lightOn' in patch && cfg.hasLight) clean.lightOn = Boolean(patch.lightOn);
    if ('reverse' in patch && cfg.hasReverse) clean.reverse = Boolean(patch.reverse);
    const diff = Object.fromEntries(Object.entries(clean).filter(([k, v]) => cur[k] !== v));
    if (!Object.keys(diff).length) return false;
    const before = Object.fromEntries(Object.keys(diff).map((k) => [k, cur[k]]));
    Object.assign(cur, clean);

    if (!remote && !silent) {
      const a = cfg.actions || {};
      if ('on' in diff) {
        const act = diff.on ? (a.powerOn || a.power) : (a.powerOff || a.power);
        fireAction(id, act);
      }
      if ('speed' in diff) {
        const direct = a.speeds?.[String(cur.speed)];
        if (direct && direct.type && direct.type !== 'simulated') {
          fireAction(id, direct);
        } else {
          const delta = cur.speed - before.speed;
          if (delta > 0 && a.speedUp) fireAction(id, a.speedUp, { repeat: delta });
          else if (delta < 0 && a.speedDown) fireAction(id, a.speedDown, { repeat: -delta });
        }
      }
      if ('lightOn' in diff) {
        const act = diff.lightOn ? (a.lightOn || a.lightToggle) : (a.lightOff || a.lightToggle);
        fireAction(id, act);
      }
      if ('reverse' in diff && a.reverse) {
        fireAction(id, a.reverse);
      }
    }
    return true;
  }

  function writeRemote(id, patch, { remote = false, silent = false } = {}) {
    const cur = state.remotes[id];
    const cfg = remoteCfg.get(id);
    if (!cur || !cfg) return false;
    const clean = {};
    if ('on' in patch) clean.on = Boolean(patch.on);
    if ('level' in patch && cfg.track?.enabled) {
      const { min, max, step } = cfg.track;
      const snapped = min + Math.round((Number(patch.level) - min) / step) * step;
      clean.level = clamp(snapped, min, max);
    }
    if ('lastPressed' in patch) clean.lastPressed = Number(patch.lastPressed) || 0;
    const diff = Object.fromEntries(Object.entries(clean).filter(([k, v]) => cur[k] !== v));
    if (!Object.keys(diff).length) return false;
    const before = Object.fromEntries(Object.keys(diff).map((k) => [k, cur[k]]));
    Object.assign(cur, clean);

    if (!remote && !silent) {
      const pa = cfg.powerActions || {};
      if ('on' in diff) {
        const act = diff.on ? (pa.on || pa.toggle) : (pa.off || pa.toggle);
        cur.lastPressed = Date.now();
        fireAction(id, act);
      }
      if ('level' in diff && cfg.track?.enabled) {
        const steps = Math.round((cur.level - before.level) / cfg.track.step);
        cur.lastPressed = Date.now();
        if (steps > 0 && cfg.track.upAction) fireAction(id, cfg.track.upAction, { repeat: steps });
        else if (steps < 0 && cfg.track.downAction) fireAction(id, cfg.track.downAction, { repeat: -steps });
      }
    }
    return true;
  }

  function summary() {
    const lights = Object.values(state.lights);
    const acs = Object.entries(state.acs).filter(([, a]) => a.on);
    const fansOn = Object.values(state.fans).filter((f) => f.on).length;
    return {
      lightsOn: lights.filter((l) => l.on).length,
      lightsTotal: lights.length,
      acOn: acs.length,
      acTarget: acs.length ? acs[0][1].target : null,
      acMode: acs.length ? acs[0][1].mode : null,
      fansOn,
    };
  }

  const store = {
    state,
    config,
    restored,
    lightCfg,
    lightGroupCfg,
    acCfg,
    fanCfg,
    remoteCfg,
    summary,
    /** Set by the UI: called with (device id, message) when a real device refuses a change. */
    onDeviceError: null,
    /** Who is changing things right now when it is not the person at this screen ("ChatGPT"…). */
    source: null,

    /** What the panel may offer for this AC: modes, fan speeds, and the optional extras. */
    acFeatures(id) {
      return features[id] || { modes: AC_MODES, fans: AC_FANS, sleep: true, eco: true, swing: true };
    },

    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    setLight(id, patch) {
      if (writeLight(id, patch)) { state.scene = null; emit({ type: 'light', id }); }
    },
    toggleLight(id) { store.setLight(id, { on: !state.lights[id].on }); },

    setLights(ids, patch) {
      let any = false;
      for (const id of ids) any = writeLight(id, patch) || any;
      if (any) { state.scene = null; emit({ type: 'bulk' }); }
    },

    toggleLights(ids) {
      const anyOn = ids.some((id) => state.lights[id]?.on);
      store.setLights(ids, { on: !anyOn });
    },

    setAllLights(on) {
      let any = false;
      for (const id of Object.keys(state.lights)) any = writeLight(id, { on }) || any;
      if (any) { state.scene = null; emit({ type: 'bulk' }); }
    },

    setAC(id, patch, opts = {}) {
      const wasUnconfirmed = unconfirmed.delete(id);
      if (writeAC(id, patch, opts) || wasUnconfirmed) emit({ type: 'ac', id });
    },

    setFan(id, patch, opts = {}) {
      const wasUnconfirmed = unconfirmed.delete(id);
      if (writeFan(id, patch, opts) || wasUnconfirmed) emit({ type: 'fan', id });
    },

    setRemote(id, patch, opts = {}) {
      const wasUnconfirmed = unconfirmed.delete(id);
      if (writeRemote(id, patch, opts) || wasUnconfirmed) emit({ type: 'remote', id });
    },

    isUnconfirmed(id) {
      return unconfirmed.has(id);
    },

    confirm(id) {
      if (unconfirmed.delete(id)) emit({ type: 'bulk' });
    },

    pressRemoteButton(id, buttonId) {
      const cfg = remoteCfg.get(id);
      const cur = state.remotes[id];
      if (!cfg || !cur) return;
      const btn = cfg.buttons.find((b) => b.id === buttonId);
      if (!btn) return;
      cur.lastPressed = Date.now();
      emit({ type: 'remote', id });
      fireAction(id, btn.action);
    },

    fireCustomAction(id, action, repeat = 1) {
      return fireAction(id, action, { repeat });
    },

    applyScene(sceneId) {
      const scene = config.scenes.find((s) => s.id === sceneId);
      if (!scene) return;
      for (const id of Object.keys(state.lights)) {
        const patch = { ...(scene.lights['*'] || {}), ...(scene.lights[id] || {}) };
        // A scene that sets a white temperature should not be overridden by a stale colour.
        if (!('color' in patch) && 'temp' in patch) patch.color = null;
        writeLight(id, patch);
      }
      for (const id of Object.keys(state.acs)) {
        const patch = { ...(scene.acs['*'] || {}), ...(scene.acs[id] || {}) };
        if (Object.keys(patch).length) writeAC(id, patch);
      }
      state.scene = sceneId;
      emit({ type: 'bulk', scene: sceneId });
    },

    /** Reports the state again, for a view that has only just started. */
    share() { post('state', { lights: state.lights, acs: state.acs, fans: state.fans, remotes: state.remotes, unconfirmed: [...unconfirmed], scene: state.scene }); },

    // The state of another view of this home (see emit). Nothing goes to the devices:
    // the view where the change was made has already sent it.
    adopt(other) {
      let any = false;
      for (const [id, s] of Object.entries(other.lights || {})) any = writeLight(id, s, { remote: true }) || any;
      for (const [id, s] of Object.entries(other.acs || {})) any = writeAC(id, s, { remote: true }) || any;
      for (const [id, s] of Object.entries(other.fans || {})) any = writeFan(id, s, { remote: true }) || any;
      for (const [id, s] of Object.entries(other.remotes || {})) any = writeRemote(id, s, { remote: true }) || any;
      if (Array.isArray(other.unconfirmed)) {
        const prev = [...unconfirmed].sort().join('|');
        unconfirmed.clear();
        for (const id of other.unconfirmed) unconfirmed.add(id);
        if ([...unconfirmed].sort().join('|') !== prev) any = true;
      }
      const scene = other.scene ?? null;
      if (scene !== state.scene) { state.scene = scene; any = true; }
      if (any) emit({ type: 'bulk', remote: true, adopted: true, source: other.source || null });
    },

    // State reported by real devices (native provider). Never echoed back as a command.
    applyRemote(update) {
      let any = false;
      for (const [id, patch] of Object.entries(update.lights || {})) any = writeLight(id, patch, { remote: true }) || any;
      for (const [id, patch] of Object.entries(update.acs || {})) any = writeAC(id, patch, { remote: true }) || any;
      for (const [id, f] of Object.entries(update.features || {})) {
        if (!state.acs[id] || JSON.stringify(features[id]) === JSON.stringify(f)) continue;
        features[id] = f;
        any = true;
      }
      if (any) emit({ type: 'bulk', remote: true });
    },
  };

  // Without real sensors the room temperature is simulated: it drifts towards the
  // set-point while an AC runs and back towards the outdoor-ish ambient when it is off.
  setInterval(() => {
    let any = false;
    for (const [id, a] of Object.entries(state.acs)) {
      const cfg = acCfg.get(id);
      if (cfg.tuya?.sensorId || cfg.sensor?.id || cfg.link?.id) continue; // a real sensor or unit reports this room
      const ambient = Math.min(config.outdoorTemp - 2, 27);
      const goal = a.on && a.mode !== 'fan' ? a.target : ambient;
      const step = a.on ? 0.2 : 0.1;
      const next = Math.abs(goal - a.roomTemp) <= step ? goal : a.roomTemp + Math.sign(goal - a.roomTemp) * step;
      if (next !== a.roomTemp) { a.roomTemp = Math.round(next * 10) / 10; any = true; }
    }
    if (any) { for (const fn of listeners) fn({ type: 'tick' }); persist(); }
  }, 3000);

  return store;
}
