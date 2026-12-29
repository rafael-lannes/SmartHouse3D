// The island: a black tab that hangs from the MacBook's notch. At rest it shows how many
// lights are on; under the pointer it springs open into a small live model of the home
// with scenes and devices; when something changes elsewhere it peeks out to say so.
import './island.css';
import * as THREE from 'three';
import { loadConfig, isStatelessAC, includeInAllOff, hiddenGroupedLightIds, groupForLight } from '../config.js';
import { createStore } from '../store.js';
import { createWorld } from '../three/world.js';
import { h, clamp } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { lightColor } from '../three/lights.js';
import { MODE_COLORS } from '../three/ac.js';
import { post, incoming, isNative } from '../bridge.js';
import { L } from '../i18n.js';

const MODE_LABEL = () => ({ cool: L('Cool', 'Frio'), heat: L('Heat', 'Quente'), dry: L('Dry', 'Secar'), fan: L('Fan', 'Ventilar'), auto: L('Auto', 'Auto') });
const NAVY = new THREE.Color('#17274f');
const tmp = new THREE.Color();
const css = (c) => `#${c.getHexString()}`;
const PEEK_MS = 2400;

export async function bootIsland(root, { desk = false } = {}) {
  const boot = window.__HOUSE_BOOT__?.island || {};
  const perf = window.__HOUSE_BOOT__?.perf || {};
  const show3D = perf.island3D !== false;
  const unloadHidden3D = perf.unloadHidden3D !== false;
  const query = new URLSearchParams(location.search);
  // The notch this island grows out of, in points. A screen without one gets a drawn tab.
  const notch = {
    w: boot.notchWidth ?? (Number(query.get('notch')) || 190),
    h: boot.notchHeight ?? (Number(query.get('notchHeight')) || 30),
    real: boot.hasNotch ?? false,
  };

  let config;
  try {
    config = await loadConfig();
  } catch (error) {
    console.error(error);
    post('ready', { error: String(error?.message || error) });
    return;
  }
  const store = createStore(config);
  const { state } = store;
  const roomName = new Map(config.rooms.map((r) => [r.id, r.name]));

  /* ---------- skeleton ---------- */

  const earLeft = h('div.ear.left');
  const earRight = h('div.ear.right');
  const stage = h('div.isle-stage');
  const title = h('div.isle-title', h('span.isle-badge', h('img', { src: './icon.png', alt: '', style: { width: '16px', height: '16px', borderRadius: '4px', display: 'block' } })), h('b', config.name));
  const status = h('div.isle-status');
  const power = h('button.isle-power', { 'aria-label': 'Everything on / off', onclick: toggleEverything }, icon('power', 15, 2.4));
  const scenes = h('div.isle-scenes');
  const list = h('div.isle-list');
  const body = h('div.isle-body',
    h('div.isle-head', title, h('i.isle-gap'), h('div.isle-right', status, power)),
    h('div.isle-main', stage, h('div.isle-side', scenes, list)));
  const shape = h('div.isle-shape', earLeft, earRight, body);
  const isle = h('div.isle', h('div.isle-glow'), shape);
  isle.dataset.state = 'collapsed';
  isle.classList.toggle('real', notch.real);
  isle.classList.toggle('no-3d', !show3D);
  // At rest on Windows: a tab with what is on, or only a slim line until the pointer comes.
  isle.classList.toggle('slim', (boot.rest || query.get('rest')) === 'slim');
  // The desktop widget: the open island as a card that stays open, moved by its title.
  isle.classList.toggle('desk', desk);
  const align = !desk ? (boot.align || query.get('align') || 'center') : 'center';
  if (align === 'left' || align === 'right') isle.classList.add(`align-${align}`);
  const peeks = boot.peek !== false;
  isle.style.setProperty('--notch-w', `${notch.w}px`);
  isle.style.setProperty('--notch-h', `${notch.h}px`);
  // How see-through the black of the tab is while it rests or peeks (Settings → Island).
  const opacity = Number(boot.opacity ?? query.get('opacity')) || 100;
  isle.style.setProperty('--rest-alpha', String(Math.min(100, Math.max(20, opacity)) / 100));
  root.replaceChildren(isle);

  /* ---------- scenes ---------- */

  const sceneButtons = new Map();
  for (const s of config.scenes.slice(0, 5)) {
    const b = h('button.isle-scene', { onclick: () => store.applyScene(s.id) }, icon(s.icon, 17), h('span', s.name));
    sceneButtons.set(s.id, b);
    scenes.append(b);
  }
  if (!config.scenes.length) scenes.hidden = true;

  /* ---------- devices ---------- */

  const rows = [];

  for (const cfg of config.acs) {
    const sub = h('div.chip-sub');
    const value = h('span.chip-value');
    const bubble = h('span.chip-bubble');
    const diyIr = isStatelessAC(cfg);
    const syncDot = diyIr ? h('i.unconfirmed-dot', { title: L('Right-click Power to sync state without sending IR', 'Botão direito no Power: sincronizar estado sem enviar IR') }) : null;
    const step = (d, silent = false) => (e) => {
      e.stopPropagation();
      if (silent) e.preventDefault();
      store.setAC(cfg.id, silent ? { target: state.acs[cfg.id].target + d } : { on: true, target: state.acs[cfg.id].target + d }, { silent });
    };
    const el = h('div.chip.ac',
      bubble,
      h('div.chip-text', h('div.chip-name', cfg.name, syncDot), sub),
      h('button.chip-step', { 'aria-label': 'Cooler', onclick: step(-1), onrightclick: diyIr ? step(-1, true) : null }, icon('minus', 13, 2.4)),
      value,
      h('button.chip-step', { 'aria-label': 'Warmer', onclick: step(1), onrightclick: diyIr ? step(1, true) : null }, icon('plus', 13, 2.4)),
      h('button.chip-power', {
        title: diyIr ? L('Click: power · Right-click: sync state', 'Clique: ligar/desligar · Botão direito: sincronizar sem enviar IR') : null,
        'aria-label': `${cfg.name} power`,
        onclick: () => store.setAC(cfg.id, { on: !state.acs[cfg.id].on }),
        onrightclick: diyIr ? () => { store.setAC(cfg.id, { on: !state.acs[cfg.id].on }, { silent: true }); } : null,
      }, icon('power', 13, 2.4)));
    let shownMode = null;
    list.append(el);
    rows.push(() => {
      const s = state.acs[cfg.id];
      el.classList.toggle('on', s.on);
      el.classList.toggle('idle', s.on && s.idle);
      el.style.setProperty('--c', MODE_COLORS[s.mode]);
      if (syncDot) syncDot.hidden = !store.isUnconfirmed(cfg.id);
      if (shownMode !== s.mode) { bubble.replaceChildren(icon(s.mode, 15)); shownMode = s.mode; }
      value.textContent = `${s.target}°`;
      const modes = MODE_LABEL();
      sub.textContent = `${!s.on ? L('Off', 'Desligado') : s.idle ? L('Idle', 'Espera') : modes[s.mode]} · ${s.roomTemp.toFixed(0)}° ${L('inside', 'amb.')}`;
    });
  }

  for (const cfg of config.fans || []) {
    const sub = h('div.chip-sub');
    const value = cfg.levels > 1 ? h('span.chip-value') : null;
    const syncDot = h('i.unconfirmed-dot', { title: L('Right-click Power to sync state without sending IR/RF', 'Botão direito no Power: sincronizar estado sem enviar IR/RF') });
    const step = (d, silent = false) => (e) => {
      e.stopPropagation();
      if (silent) e.preventDefault();
      store.setFan(cfg.id, silent ? { speed: state.fans[cfg.id].speed + d } : { on: true, speed: state.fans[cfg.id].speed + d }, { silent });
    };
    const hasSmartLights = (cfg.lightIds?.length || 0) > 0;
    const showLight = hasSmartLights || cfg.hasLight;
    const toggleFanLight = (e) => {
      e.stopPropagation();
      if (hasSmartLights) {
        const anyOn = cfg.lightIds.some((lid) => state.lights[lid]?.on);
        for (const lid of cfg.lightIds) store.setLight(lid, { on: !anyOn });
      } else {
        store.setFan(cfg.id, { lightOn: !state.fans[cfg.id].lightOn });
      }
    };
    const lightBtn = showLight
      ? h('button.chip-step', { 'aria-label': `${cfg.name} light`, onclick: toggleFanLight }, icon('bulb', 13, 2.2))
      : null;
    const el = h('div.chip.ac',
      h('span.chip-bubble', icon('fan', 15)),
      h('div.chip-text', h('div.chip-name', cfg.name, syncDot), sub),
      cfg.levels > 1 ? h('button.chip-step', { 'aria-label': 'Slower', onclick: step(-1), onrightclick: step(-1, true) }, icon('minus', 13, 2.4)) : null,
      value,
      cfg.levels > 1 ? h('button.chip-step', { 'aria-label': 'Faster', onclick: step(1), onrightclick: step(1, true) }, icon('plus', 13, 2.4)) : null,
      lightBtn,
      h('button.chip-power', {
        title: L('Click: power · Right-click: sync state', 'Clique: ligar/desligar · Botão direito: sincronizar sem enviar IR/RF'),
        'aria-label': `${cfg.name} power`,
        onclick: () => store.setFan(cfg.id, { on: !state.fans[cfg.id].on }),
        onrightclick: () => { store.setFan(cfg.id, { on: !state.fans[cfg.id].on }, { silent: true }); },
      }, icon('power', 13, 2.4)));
    list.append(el);
    rows.push(() => {
      const s = state.fans[cfg.id];
      const smartOn = hasSmartLights ? cfg.lightIds.filter((lid) => state.lights[lid]?.on).length : 0;
      const lightActive = hasSmartLights ? smartOn > 0 : s.lightOn;
      el.classList.toggle('on', s.on);
      el.style.setProperty('--c', '#4fd8d8');
      syncDot.hidden = !store.isUnconfirmed(cfg.id);
      if (value) value.textContent = `${s.speed}/${cfg.levels}`;
      if (lightBtn) lightBtn.style.color = lightActive ? '#ffd480' : '';
      const speedText = !s.on ? L('Off', 'Desligado') : (cfg.levels > 1 ? `${L('Speed', 'Vel')} ${s.speed}/${cfg.levels}` : L('On', 'Ligado'));
      const lightText = hasSmartLights && smartOn > 0 ? ` · ${smartOn}/${cfg.lightIds.length} ${L('light', 'luz')}` : (s.lightOn ? L(' · Light', ' · Luz') : '');
      sub.textContent = `${speedText}${lightText} · ${roomName.get(cfg.room)}`;
    });
  }

  for (const cfg of config.remotes || []) {
    const sub = h('div.chip-sub');
    const value = cfg.track.enabled ? h('span.chip-value') : null;
    const syncDot = (cfg.hasPower || cfg.track.enabled)
      ? h('i.unconfirmed-dot', { title: L('Right-click Power to sync state without sending IR/RF', 'Botão direito no Power: sincronizar estado sem enviar IR/RF') })
      : null;
    const step = (d, silent = false) => (e) => {
      e.stopPropagation();
      if (silent) e.preventDefault();
      store.setRemote(cfg.id, { level: state.remotes[cfg.id].level + d * cfg.track.step }, { silent });
    };
    const el = h('div.chip.ac',
      h('span.chip-bubble', icon(cfg.icon || 'remote', 15)),
      h('div.chip-text', h('div.chip-name', cfg.name, syncDot), sub),
      cfg.track.enabled ? h('button.chip-step', { 'aria-label': 'Down', onclick: step(-1), onrightclick: step(-1, true) }, icon('minus', 13, 2.4)) : null,
      value,
      cfg.track.enabled ? h('button.chip-step', { 'aria-label': 'Up', onclick: step(1), onrightclick: step(1, true) }, icon('plus', 13, 2.4)) : null,
      cfg.hasPower ? h('button.chip-power', {
        title: L('Click: power · Right-click: sync state', 'Clique: ligar/desligar · Botão direito: sincronizar sem enviar IR/RF'),
        'aria-label': `${cfg.name} power`,
        onclick: () => store.setRemote(cfg.id, { on: !state.remotes[cfg.id].on }),
        onrightclick: () => { store.setRemote(cfg.id, { on: !state.remotes[cfg.id].on }, { silent: true }); },
      }, icon('power', 13, 2.4)) : null);
    list.append(el);
    rows.push(() => {
      const s = state.remotes[cfg.id];
      el.classList.toggle('on', cfg.hasPower ? s.on : false);
      el.style.setProperty('--c', '#6ea8ff');
      if (syncDot) syncDot.hidden = !store.isUnconfirmed(cfg.id);
      if (value) value.textContent = `${s.level}${cfg.track.unit}`;
      sub.textContent = `${cfg.hasPower ? (s.on ? L('On', 'Ligado') : L('Off', 'Desligado')) : 'IR/RF'} · ${roomName.get(cfg.room)}`;
    });
  }

  const hiddenLights = hiddenGroupedLightIds(config);

  function groupSummary(ids) {
    const members = ids.map((id) => state.lights[id]).filter(Boolean);
    const onMembers = members.filter((m) => m.on);
    const active = onMembers.length ? onMembers : members;
    const brightness = active.length ? active.reduce((a, m) => a + m.brightness, 0) / active.length : 0.8;
    const temp = active.length ? Math.round((active.reduce((a, m) => a + m.temp, 0) / active.length) / 100) * 100 : 3000;
    const colored = active.find((m) => m.color);
    return {
      total: members.length,
      onCount: onMembers.length,
      anyOn: onMembers.length > 0,
      brightness,
      temp,
      color: colored ? colored.color : null,
    };
  }

  for (const cfg of config.lightGroups || []) {
    if (!cfg.lightIds.length) continue;
    const dimmable = cfg.capabilities.includes('brightness');
    const sub = h('div.chip-sub');
    const el = h(`div.chip.light${dimmable ? '.dimmable' : ''}`, { role: 'button', 'aria-label': cfg.name },
      h('span.chip-bubble', icon('group', 14)),
      h('div.chip-text', h('div.chip-name', cfg.name), sub),
      h('i.chip-level'));
    let gesture = null;
    el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      el.setPointerCapture(ev.pointerId);
      const g = groupSummary(cfg.lightIds);
      gesture = { x: ev.clientX, start: g.anyOn ? g.brightness : 0, moved: false };
      el.classList.add('pressed');
    });
    el.addEventListener('pointermove', (ev) => {
      if (!gesture) return;
      const dx = ev.clientX - gesture.x;
      if (!gesture.moved && dimmable && Math.abs(dx) > 5) gesture.moved = true;
      if (gesture.moved) {
        const b = clamp(gesture.start + dx / el.clientWidth, 0, 1);
        store.setLights(cfg.lightIds, b < 0.04 ? { on: false } : { on: true, brightness: b });
      }
    });
    const finish = (ev) => {
      if (!gesture) return;
      const tapped = !gesture.moved && ev.type === 'pointerup';
      gesture = null;
      el.classList.remove('pressed');
      if (tapped) {
        for (const id of cfg.lightIds) world?.lights.get(id)?.bump();
        store.toggleLights(cfg.lightIds);
      }
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    list.append(el);
    rows.push(() => {
      const g = groupSummary(cfg.lightIds);
      el.classList.toggle('on', g.anyOn);
      el.style.setProperty('--c', css(lightColor({ on: g.anyOn, brightness: g.brightness, temp: g.temp, color: g.color }, tmp)));
      el.style.setProperty('--level', g.anyOn ? String(g.brightness) : '0');
      const status = !g.anyOn
        ? L(`${g.total} off`, `${g.total} apagadas`)
        : (dimmable ? `${Math.round(g.brightness * 100)}% · ${g.onCount}/${g.total}` : `${g.onCount}/${g.total} ${L('on', 'acesas')}`);
      sub.textContent = `${status} · ${roomName.get(cfg.room)}`;
    });
  }

  for (const cfg of config.lights) {
    if (hiddenLights.has(cfg.id)) continue;
    const dimmable = cfg.capabilities.includes('brightness');
    const sub = h('div.chip-sub');
    const el = h(`div.chip.light${dimmable ? '.dimmable' : ''}`, { role: 'button', 'aria-label': cfg.name },
      h('span.chip-bubble', icon(cfg.capabilities.length ? cfg.type : 'plug', 15)),
      h('div.chip-text', h('div.chip-name', cfg.name), sub),
      h('i.chip-level'));
    // Click toggles, dragging sideways dims: the same gesture as the panel's tiles.
    let gesture = null;
    el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      el.setPointerCapture(ev.pointerId);
      const s = state.lights[cfg.id];
      gesture = { x: ev.clientX, start: s.on ? s.brightness : 0, moved: false };
      el.classList.add('pressed');
    });
    el.addEventListener('pointermove', (ev) => {
      if (!gesture) return;
      const dx = ev.clientX - gesture.x;
      if (!gesture.moved && dimmable && Math.abs(dx) > 5) gesture.moved = true;
      if (gesture.moved) {
        const b = clamp(gesture.start + dx / el.clientWidth, 0, 1);
        store.setLight(cfg.id, b < 0.04 ? { on: false } : { on: true, brightness: b });
      }
    });
    const finish = (ev) => {
      if (!gesture) return;
      const tapped = !gesture.moved && ev.type === 'pointerup';
      gesture = null;
      el.classList.remove('pressed');
      if (tapped) { world?.lights.get(cfg.id)?.bump(); store.toggleLight(cfg.id); }
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    list.append(el);
    rows.push(() => {
      const s = state.lights[cfg.id];
      el.classList.toggle('on', s.on);
      el.style.setProperty('--c', css(lightColor(s, tmp)));
      el.style.setProperty('--level', s.on ? String(s.brightness) : '0');
      sub.textContent = `${lightLabel(cfg, s)} · ${roomName.get(cfg.room)}`;
    });
  }

  function lightLabel(cfg, s) {
    if (!s.on) return L('Off', 'Desligada');
    return cfg.capabilities.includes('brightness') ? `${Math.round(s.brightness * 100)}%` : L('On', 'Ligada');
  }

  function toggleEverything() {
    const anyOn = Object.values(state.lights).some((l) => l.on)
      || config.acs.some((a) => includeInAllOff('ac', a) && state.acs[a.id]?.on)
      || (config.fans || []).some((f) => (includeInAllOff('fan', f) && state.fans[f.id]?.on) || state.fans[f.id]?.lightOn)
      || (config.remotes || []).some((r) => includeInAllOff('remote', r) && state.remotes[r.id]?.on);
    if (anyOn) {
      store.setAllLights(false);
      for (const a of config.acs) if (includeInAllOff('ac', a)) store.setAC(a.id, { on: false });
      for (const f of config.fans || []) {
        const patch = {};
        if (includeInAllOff('fan', f)) patch.on = false;
        if (f.hasLight && !(f.lightIds?.length)) patch.lightOn = false;
        if (Object.keys(patch).length) store.setFan(f.id, patch);
      }
      for (const r of config.remotes || []) if (r.hasPower && includeInAllOff('remote', r)) store.setRemote(r.id, { on: false });
    } else {
      store.setAllLights(true);
    }
  }

  /* ---------- the model ---------- */

  let world = null;
  let resizeObs = null;
  let unloadTimer = 0;
  let widgetActive = desk && !isNative;
  let inGameMode = false;
  let focused = null;

  function ensureWorld() {
    if (!show3D) return null;
    if (world) return world;
    const canvas = h('canvas', { tabindex: -1 });
    stage.replaceChildren(canvas);
    try {
      world = createWorld(canvas, config, store, {
        background: '#000000',
        compact: true,
        perf,
        onHover: () => {},
        onPick(target) {
          if (!target) return;
          if (target.kind === 'light') {
            const grp = groupForLight(config, target.id);
            if (grp) store.toggleLights(grp.lightIds);
            else store.toggleLight(target.id);
          }
          else if (target.kind === 'ac') store.setAC(target.id, { on: !state.acs[target.id].on });
          else if (target.kind === 'fan') store.setFan(target.id, { on: !state.fans[target.id].on });
          else if (target.kind === 'remote' && store.remoteCfg.get(target.id)?.hasPower) store.setRemote(target.id, { on: !state.remotes[target.id].on });
          else if (target.kind === 'room') {
            focused = focused === target.id ? null : target.id;
            world?.focus(focused ? { kind: 'room', id: focused } : null);
          }
        },
      });
      world.setInsets(0, 0);
      resizeObs?.disconnect();
      resizeObs = new ResizeObserver(() => world?.resize());
      resizeObs.observe(canvas);
      if (window.__house) window.__house.world = world;
    } catch (error) {
      console.error(error); // no WebGL: the island still works as a remote
      world = null;
    }
    return world;
  }

  function dropWorld() {
    clearTimeout(unloadTimer);
    unloadTimer = 0;
    if (!world) return;
    resizeObs?.disconnect();
    resizeObs = null;
    world.dispose();
    world = null;
    stage.replaceChildren();
    if (window.__house) window.__house.world = null;
  }

  if (show3D && !unloadHidden3D) ensureWorld();

  /* ---------- what it shows ---------- */

  function mood() {
    const sum = new THREE.Color(0, 0, 0);
    let weight = 0;
    for (const cfg of config.lights) {
      const s = state.lights[cfg.id];
      if (!s.on) continue;
      const w = cfg.capabilities.includes('brightness') ? s.brightness : 1;
      lightColor(s, tmp);
      sum.r += tmp.r * w; sum.g += tmp.g * w; sum.b += tmp.b * w;
      weight += w;
    }
    if (!weight) return NAVY.clone();
    sum.multiplyScalar(0.6 / weight);
    return NAVY.clone().lerp(sum, clamp(weight / 3, 0.35, 0.9));
  }

  const plainEar = (iconName, text, color) => [
    h('span.ear-icon', { vars: { '--c': color } }, icon(iconName, 14, 2.2)),
    text != null ? h('span.ear-text', text) : null,
  ].filter(Boolean);

  let peek = null; // { left: [...nodes], right: text } while something is being announced

  function update() {
    const lights = Object.values(state.lights);
    const onCount = lights.filter((l) => l.on).length;
    const acOn = config.acs.map((a) => state.acs[a.id]).find((a) => a.on);
    const fanOn = (config.fans || []).map((f) => state.fans[f.id]).some((f) => f.on);
    const m = css(mood());
    isle.style.setProperty('--mood', m);
    isle.classList.toggle('quiet', onCount === 0 && !acOn && !fanOn);

    if (isle.dataset.state === 'peek' && peek) {
      earLeft.replaceChildren(...peek.left);
      earRight.replaceChildren(h('span.ear-text.strong', peek.right));
    } else {
      earLeft.replaceChildren(...(onCount ? plainEar('home', String(onCount), '#ffb46b') : acOn || fanOn ? plainEar('home', null, '#8fa3c7') : []));
      earRight.replaceChildren(...(acOn ? plainEar(acOn.mode, `${acOn.target}°`, MODE_COLORS[acOn.mode]) : fanOn ? plainEar('fan', null, '#4fd8d8') : []));
    }

    status.replaceChildren(
      h('i.dot', { style: onCount || acOn || fanOn ? {} : { background: 'rgba(255,255,255,.25)', boxShadow: 'none' } }),
      h('b', onCount ? L(`${onCount} of ${lights.length}`, `${onCount} de ${lights.length}`) : L('No', 'Sem')),
      L(' lights on', ' luzes acesas'),
      acOn ? ` · ${acOn.target}°` : '',
      fanOn ? L(' · Fan', ' · Vent.') : '');
    power.classList.toggle('on', onCount > 0 || Boolean(acOn) || fanOn);
    for (const [id, b] of sceneButtons) b.classList.toggle('active', state.scene === id);
    for (const row of rows) row();
  }

  /* ---------- states ---------- */

  let peekTimer = 0;
  let introTimer = 0;

  function setState(next) {
    if (isle.dataset.state === next) return;
    const was = isle.dataset.state;
    isle.dataset.state = next;
    body.inert = next !== 'expanded';
    if (next === 'expanded') {
      clearTimeout(peekTimer);
      clearTimeout(unloadTimer);
      unloadTimer = 0;
      peek = null;
      if (!desk || (widgetActive && !inGameMode)) {
        const w = ensureWorld();
        w?.setRunning(true);
        // The model sweeps in and its lamps come on once the island has room for it, so
        // the first frames of the spring do not have to wait for the 3D renderer.
        // (With Reduce Motion the camera does not sweep: the model is simply there.)
        if (w && was !== 'expanded' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          clearTimeout(introTimer);
          introTimer = setTimeout(() => world?.intro(), 110);
        }
      }
    } else if (was === 'expanded') {
      // Keep drawing while the island closes over the model, then rest (and release VRAM).
      setTimeout(() => { if (isle.dataset.state !== 'expanded') world?.setRunning(false); }, 500);
      if (unloadHidden3D) {
        clearTimeout(unloadTimer);
        unloadTimer = setTimeout(() => { if (isle.dataset.state !== 'expanded') dropWorld(); }, 8000);
      }
      if (focused) { focused = null; world?.focus(null); }
    }
    update();
  }

  // Says what just changed somewhere else, unless the island is open (then you see it anyway).
  function announce(before, source) {
    if (isle.dataset.state === 'expanded' || !peeks) return;
    const news = describe(before, source);
    if (!news) return;
    peek = news;
    setState('peek');
    update();
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => { peek = null; if (isle.dataset.state === 'peek') setState('collapsed'); }, PEEK_MS);
  }

  // A change an AI assistant made (AI Access) wears its sparkles instead of the device's icon.
  function describe(before, source) {
    const ear = (iconName, text, color) => (source ? plainEar('sparkles', text, '#c3b2ff') : plainEar(iconName, text, color));
    if (state.scene && state.scene !== before.scene) {
      const s = config.scenes.find((x) => x.id === state.scene);
      if (s) return { left: ear(s.icon, s.name, '#a9cbff'), right: 'Scene' };
    }
    const lights = config.lights.filter((l) => {
      const [a, b] = [before.lights[l.id], state.lights[l.id]];
      return a && (a.on !== b.on || Math.abs(a.brightness - b.brightness) > 0.02 || a.color !== b.color);
    });
    const acs = config.acs.filter((c) => {
      const [a, b] = [before.acs[c.id], state.acs[c.id]];
      return a && (a.on !== b.on || a.target !== b.target || a.mode !== b.mode);
    });
    if (acs.length === 1 && !lights.length) {
      const [cfg, s] = [acs[0], state.acs[acs[0].id]];
      return { left: ear(s.mode, cfg.name, s.on ? MODE_COLORS[s.mode] : '#8fa3c7'), right: s.on ? `${s.target}°` : 'Off' };
    }
    if (lights.length === 1 && !acs.length) {
      const [cfg, s] = [lights[0], state.lights[lights[0].id]];
      return { left: ear(cfg.capabilities.length ? cfg.type : 'plug', cfg.name, s.on ? css(lightColor(s, tmp)) : '#8fa3c7'), right: lightLabel(cfg, s) };
    }
    if (lights.length + acs.length > 1) {
      const on = Object.values(state.lights).filter((l) => l.on).length;
      return { left: ear('home', config.name, on ? '#ffb46b' : '#8fa3c7'), right: on ? `${on} on` : 'All off' };
    }
    return null;
  }

  const copy = () => JSON.parse(JSON.stringify({ lights: state.lights, acs: state.acs, scene: state.scene }));
  let last = copy();
  store.on((change) => {
    if (change.type === 'tick') { for (const row of rows) row(); return; }
    const before = last;
    last = copy();
    update();
    if (change.remote) announce(before, change.source);
  });

  incoming.islandState = (next) => setState(next === 'expanded' ? 'expanded' : 'collapsed');
  incoming.widgetVisible = (visible) => {
    if (!desk) return;
    widgetActive = Boolean(visible);
    if (widgetActive && !inGameMode) {
      clearTimeout(unloadTimer);
      unloadTimer = 0;
      ensureWorld()?.setRunning(true);
    } else {
      world?.setRunning(false);
      if (unloadHidden3D) {
        clearTimeout(unloadTimer);
        unloadTimer = setTimeout(() => { if (!widgetActive || inGameMode) dropWorld(); }, 8000);
      }
    }
  };
  incoming.gameMode = (active) => {
    inGameMode = Boolean(active);
    if (inGameMode) {
      world?.setRunning(false);
      if (desk || isle.dataset.state !== 'expanded') dropWorld();
    } else if (desk && widgetActive) {
      ensureWorld()?.setRunning(true);
    }
  };
  incoming.adopt = (other) => store.adopt(other);
  incoming.applyRemote = (remote) => store.applyRemote(remote);

  // The order the parts of the open island come in: header, model, scenes, devices.
  const stagger = (el, ms) => { el.classList.add('reveal'); el.style.setProperty('--d', `${Math.round(ms)}ms`); };
  stagger(body.querySelector('.isle-head'), 60);
  stagger(body.querySelector('.isle-stage'), 90);
  [...scenes.children].forEach((el, i) => stagger(el, 130 + i * 30));
  [...list.children].forEach((el, i) => stagger(el, 190 + Math.min(i, 9) * 24));

  body.inert = true;
  update();
  if (desk) {
    let locked = Boolean(boot.locked);
    const head = body.querySelector('.isle-head');
    const grab = () => head.classList.toggle('grab', !locked);
    grab();
    incoming.setLocked = (on) => { locked = Boolean(on); grab(); };
    // Dragging the title moves the widget: the native window takes over the drag.
    head.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || locked || ev.target.closest('button')) return;
      post('widget.drag');
    });
    setState('expanded');
  } else if (window.__HOUSE_BOOT__?.island?.expanded || query.get('expanded')) setState('expanded');
  // Without the native shell (vite dev) the pointer drives it, so the page can be worked on.
  if (!isNative && !desk) {
    shape.addEventListener('pointerenter', () => setState('expanded'));
    shape.addEventListener('pointerleave', () => setState('collapsed'));
  }
  post('ready', { summary: store.summary() });
  window.__house = { store, world, config, island: { setState, announce } };
}
