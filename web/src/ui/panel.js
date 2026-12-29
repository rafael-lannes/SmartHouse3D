// The control panel that opens from the tray icon: header, scenes, rooms,
// device tiles and the detail sheets for a light or an AC.
import * as THREE from 'three';
import { h, clamp, createSlider, createColorPad, openMenu } from './dom.js';
import { icon } from './icons.js';
import { lightColor } from '../three/lights.js';
import { MODE_COLORS } from '../three/ac.js';
import { AC_SWINGS } from '../store.js';
import { isStatelessAC, includeInAllOff, hiddenGroupedLightIds } from '../config.js';
import { haptic, isPhone } from '../bridge.js';
import { L } from '../i18n.js';

const MODE_LABEL = () => ({ cool: L('Cool', 'Frio'), heat: L('Heat', 'Quente'), dry: L('Dry', 'Secar'), fan: L('Fan', 'Ventilar'), auto: L('Auto', 'Auto') });
const FAN_LABEL = () => ({ auto: L('Auto', 'Auto'), low: L('Low', 'Baixa'), medium: L('Medium', 'Média'), high: L('High', 'Alta'), turbo: L('Turbo', 'Turbo') });
const SWING_LABEL = () => ({ swing: L('Swing', 'Oscilar'), l1: 'L1', l2: 'L2', l3: 'L3', l4: 'L4', l5: 'L5', off: L('Off', 'Fixo') });
const SWATCHES = ['#ff5a4f', '#ff9a3c', '#ffd84a', '#5fe08a', '#42d6e8', '#4f8dff', '#8b5cff', '#ff5fc4'];

const TEMP_GRADIENT = 'linear-gradient(90deg, #2f7df6 0%, #58b4f5 34%, #f3e2c0 62%, #f6a54a 82%, #f0762c 100%)';
const FAN_GRADIENT = 'linear-gradient(90deg, #2c6d7a 0%, #3ec8c8 55%, #7ef5e2 100%)';
const REMOTE_GRADIENT = 'linear-gradient(90deg, #3b5898 0%, #5a8dff 55%, #9ec2ff 100%)';
const DIM_GRADIENT = 'linear-gradient(90deg, #4a4f5e 0%, #b9a98c 45%, #ffe2b0 100%)';
const KELVIN_GRADIENT = 'linear-gradient(90deg, #ff9438 0%, #ffbd7a 30%, #ffe2c2 62%, #dfe9ff 100%)';

const NAVY = new THREE.Color('#17274f');
const tmp = new THREE.Color();
const css = (c) => `#${c.getHexString()}`;

function lightStatus(cfg, s) {
  if (!s.on) return L('Off', 'Desligada');
  return cfg.capabilities.includes('brightness') ? `${Math.round(s.brightness * 100)}%` : L('On', 'Ligada');
}

function acTemperatureColor(target, cfg) {
  const t = clamp((target - cfg.min) / (cfg.max - cfg.min), 0, 1);
  return tmp.set('#1c4fc0').lerp(new THREE.Color('#8a3d12'), t).clone();
}

export function createPanel(root, config, store, { onFocus, onMenu }) {
  const { state } = store;
  const ui = { room: 'all', sheet: null };
  let world = null;
  const roomName = new Map(config.rooms.map((r) => [r.id, r.name]));

  /* ---------- skeleton ---------- */

  let canvas = h('canvas', { tabindex: -1 });
  const stage = h('div.stage', canvas);
  const tooltip = h('div.tooltip');
  const homeSub = h('div.home-sub');
  const power = h('button.round.power', { title: L('Everything on / off', 'Ligar / desligar tudo'), 'aria-label': L('Toggle everything', 'Alternar tudo'), onclick: toggleEverything }, icon('power', 21, 2.2));
  const gear = h('button.round', { title: L('Settings and floor plans', 'Configurações e plantas'), 'aria-label': L('Settings and floor plans', 'Configurações e plantas'), onclick: () => onMenu(gear) }, icon('settings', 17));
  // Shown while an AI assistant has a link to this home (AI Access).
  const aiBadge = h('button.ai-badge', { hidden: true, title: L('An AI assistant has access — click to manage', 'Um assistente de IA tem acesso — clique para gerenciar'), 'aria-label': L('AI access', 'Acesso de IA'),
    onclick: () => onMenu(aiBadge, 'agent') }, icon('sparkles', 13, 2.2), h('span', 'AI'));

  const scenes = h('div.scenes');
  const rooms = h('div.rooms');
  const listTitle = h('span.title');
  const grid = h('div.grid');
  const panel = h('section.panel',
    scenes, rooms,
    h('div.list-head', listTitle,
      h('button.pill', { onclick: () => bulk(true) }, L('All on', 'Ligar todas')),
      h('button.pill', { onclick: () => bulk(false) }, L('All off', 'Desligar todas'))),
    h('div.devices', grid));
  const sheet = h('section.sheet.hidden');
  sheet.inert = true;
  const toastEl = h('div.panel-toast');

  const clip = h('div.card-clip',
    stage,
    h('div.tint'),
    h('header.top',
      h('div.home', h('div.home-badge', h('img', { src: './icon.png', alt: 'SmartHouse3D', style: { width: '100%', height: '100%', borderRadius: 'inherit', display: 'block', objectFit: 'cover' } })),
        h('div', h('div.home-name', config.name), homeSub)),
      aiBadge, gear, power),
    tooltip, panel, sheet, toastEl);
  const card = h('div.card.booting', h('div.notch'), clip);
  root.replaceChildren(card);

  /* ---------- scenes ---------- */

  const sceneButtons = new Map();
  for (const s of config.scenes) {
    const b = h('button.scene', { onclick: () => { haptic('medium'); store.applyScene(s.id); } }, icon(s.icon, 19), s.name);
    sceneButtons.set(s.id, b);
    scenes.append(b);
  }
  if (!config.scenes.length) scenes.style.display = 'none';

  /* ---------- rooms ---------- */

  const roomButtons = new Map();
  for (const r of [{ id: 'all', name: L('All', 'Todos') }, ...config.rooms]) {
    const count = h('span.count.zero', '0');
    const b = h('button.room', { onclick: () => { haptic('tick'); selectRoom(r.id); } }, r.name, count);
    roomButtons.set(r.id, { b, count });
    rooms.append(b);
  }

  function selectRoom(id) {
    if (ui.room === id) id = 'all';
    ui.room = id;
    layoutTiles();
    update();
    roomButtons.get(id).b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    onFocus(id === 'all' ? null : { kind: 'room', id });
  }

  function inScope(cfg) {
    return ui.room === 'all' || cfg.room === ui.room;
  }

  function bulk(on) {
    haptic('medium');
    if (ui.room === 'all') { store.setAllLights(on); return; }
    for (const l of config.lights) if (l.room === ui.room) store.setLight(l.id, { on });
  }

  function toggleEverything() {
    haptic('heavy');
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

  function showToast(text, ai = null) {
    toastEl.replaceChildren(...(ai ? [h('span.toast-ai', icon('sparkles', 13, 2.2), ai), h('span', text)] : [text]));
    toastEl.classList.toggle('ai', Boolean(ai));
    toastEl.classList.add('show');
    clearTimeout(toastEl.timer);
    toastEl.timer = setTimeout(() => toastEl.classList.remove('show'), 3200);
  }

  const SYNC_POWER_TIP = () => L(
    'Click: power · Right-click: sync state without sending IR/RF',
    'Clique: ligar/desligar · Botão direito: sincronizar estado sem enviar IR/RF',
  );
  const SYNC_STEP_TIP = () => L(
    'Click: adjust · Right-click: adjust tracked level without sending IR/RF',
    'Clique: ajustar · Botão direito: ajustar nível sem enviar IR/RF',
  );

  /* ---------- tiles ---------- */

  const tiles = new Map();

  function lightTile(cfg) {
    const dimmable = cfg.capabilities.includes('brightness');
    const hasSheet = cfg.capabilities.length > 0;
    const sub = h('div.tile-sub');
    // A phone has no room for the button: touching and holding the tile opens the sheet there.
    const more = hasSheet && !isPhone
      ? h('button.tile-more', { 'aria-label': `${cfg.name} settings`, onclick: (e) => { e.stopPropagation(); openSheet({ kind: 'light', id: cfg.id }); } }, icon('sliders', 15))
      : null;
    const el = h(`div.tile${dimmable ? '.dimmable' : ''}`, { role: 'button', tabindex: 0, 'aria-label': cfg.name },
      h('div.bubble', icon(cfg.capabilities.length ? cfg.type : 'plug', 19)),
      h('div.tile-text', h('div.tile-name', cfg.name), sub),
      more,
      h('div.tile-level'));

    // Tap toggles; dragging sideways dims (HomeKit-style).
    let gesture = null;
    el.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('.tile-more') || ev.button !== 0) return;
      el.setPointerCapture(ev.pointerId);
      const s = state.lights[cfg.id];
      gesture = { x: ev.clientX, y: ev.clientY, start: s.on ? s.brightness : 0, moved: false, step: null };
      el.classList.add('pressed');
      if (isPhone && hasSheet) {
        gesture.hold = setTimeout(() => {
          if (!gesture || gesture.moved) return;
          gesture = null;
          el.classList.remove('pressed');
          haptic('medium');
          openSheet({ kind: 'light', id: cfg.id });
        }, 420);
      }
    });
    el.addEventListener('pointermove', (ev) => {
      if (!gesture) return;
      const dx = ev.clientX - gesture.x;
      if (Math.hypot(dx, ev.clientY - gesture.y) > 8) clearTimeout(gesture.hold);
      // A mostly vertical move is the list being scrolled, not a dim.
      if (!gesture.moved && dimmable && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(ev.clientY - gesture.y)) {
        gesture.moved = true;
        el.classList.add('dragging');
      }
      if (gesture.moved) {
        const b = clamp(gesture.start + dx / el.clientWidth, 0, 1);
        const step = Math.round(b * 20);
        if (step !== gesture.step) { if (gesture.step !== null) haptic('tick'); gesture.step = step; }
        store.setLight(cfg.id, b < 0.04 ? { on: false } : { on: true, brightness: b });
      }
    });
    const finish = (ev) => {
      if (!gesture) return;
      const tapped = !gesture.moved && ev.type === 'pointerup';
      clearTimeout(gesture.hold);
      gesture = null;
      el.classList.remove('pressed', 'dragging');
      if (tapped) toggleLight(cfg.id);
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    el.addEventListener('keydown', (ev) => {
      if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); toggleLight(cfg.id); }
    });

    return {
      el, cfg, kind: 'light',
      update() {
        const s = state.lights[cfg.id];
        el.classList.toggle('on', s.on);
        el.style.setProperty('--c', css(lightColor(s, tmp)));
        el.style.setProperty('--level', s.on ? String(s.brightness) : '0');
        // On a phone the group heading above the tile already names the room.
        sub.textContent = ui.room === 'all' && !isPhone ? `${lightStatus(cfg, s)} · ${roomName.get(cfg.room)}` : lightStatus(cfg, s);
      },
    };
  }

  function acTile(cfg) {
    const sub = h('div.tile-sub');
    const value = h('div.value');
    const bubble = h('div.bubble');
    const diyIr = isStatelessAC(cfg);
    const syncDot = diyIr ? h('span.unconfirmed-dot', { title: L('State may be out of sync — right-click Power to sync', 'Estado não confirmado — clique com botão direito no Power para sincronizar') }) : null;
    const step = (d, silent = false) => (e) => {
      e.stopPropagation();
      if (silent) e.preventDefault();
      haptic('tick');
      const s = state.acs[cfg.id];
      store.setAC(cfg.id, silent ? { target: s.target + d } : { on: true, target: s.target + d }, { silent });
      if (silent) showToast(L(`${cfg.name}: synced to ${state.acs[cfg.id].target}° (no IR sent)`, `${cfg.name}: sincronizado para ${state.acs[cfg.id].target}° (sem enviar IR)`));
    };
    const pwr = h('button.mini-power', {
      title: diyIr ? SYNC_POWER_TIP() : `${cfg.name} power`,
      'aria-label': `${cfg.name} power`,
      onclick: (e) => { e.stopPropagation(); haptic('medium'); store.setAC(cfg.id, { on: !state.acs[cfg.id].on }); },
      onrightclick: diyIr ? () => {
        haptic('light');
        const next = !state.acs[cfg.id].on;
        store.setAC(cfg.id, { on: next }, { silent: true });
        showToast(L(`${cfg.name}: state synced (${next ? 'On' : 'Off'}) without sending IR`, `${cfg.name}: estado sincronizado (${next ? 'Ligado' : 'Desligado'}) sem enviar IR`));
      } : null,
    }, icon('power', 16, 2.2));
    const el = h('div.tile.ac', { role: 'button', tabindex: 0, 'aria-label': cfg.name, onclick: () => openSheet({ kind: 'ac', id: cfg.id }) },
      bubble,
      h('div.tile-text', h('div.tile-name', cfg.name, syncDot), sub),
      h('div.stepper',
        h('button', { title: diyIr ? SYNC_STEP_TIP() : null, 'aria-label': 'Cooler', onclick: step(-1), onrightclick: diyIr ? step(-1, true) : null }, icon('minus', 15, 2.2)),
        value,
        h('button', { title: diyIr ? SYNC_STEP_TIP() : null, 'aria-label': 'Warmer', onclick: step(1), onrightclick: diyIr ? step(1, true) : null }, icon('plus', 15, 2.2))),
      pwr);
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') openSheet({ kind: 'ac', id: cfg.id }); });
    let shownMode = null;
    return {
      el, cfg, kind: 'ac',
      update() {
        const s = state.acs[cfg.id];
        el.classList.toggle('on', s.on);
        el.classList.toggle('idle', s.on && s.idle);
        el.style.setProperty('--c', MODE_COLORS[s.mode]);
        if (syncDot) syncDot.hidden = !store.isUnconfirmed(cfg.id);
        if (shownMode !== s.mode) { bubble.replaceChildren(icon(s.mode, 19)); shownMode = s.mode; }
        value.textContent = `${s.target}°`;
        const modes = MODE_LABEL();
        sub.textContent = `${!s.on ? L('Off', 'Desligado') : s.idle ? L('Idle', 'Em espera') : modes[s.mode]} · ${cfg.style === 'window' ? L('Window · ', 'Janela · ') : ''}${L('Room', 'Ambiente')} ${s.roomTemp.toFixed(isPhone ? 0 : 1)}°`;
      },
    };
  }

  function fanTile(cfg) {
    const sub = h('div.tile-sub');
    const value = cfg.levels > 1 ? h('div.value') : null;
    const bubble = h('div.bubble', icon('fan', 19));
    const syncDot = h('span.unconfirmed-dot', { title: L('State may be out of sync — right-click Power to sync', 'Estado não confirmado — clique com botão direito no Power para sincronizar') });
    const smartIds = cfg.lightIds || [];
    const hasSmartLights = smartIds.length > 0;
    const showLight = hasSmartLights || cfg.hasLight;
    const toggleFanLight = (e) => {
      e.stopPropagation();
      haptic('light');
      if (hasSmartLights) {
        const anyOn = smartIds.some((lid) => state.lights[lid]?.on);
        for (const lid of smartIds) store.setLight(lid, { on: !anyOn });
      } else {
        store.setFan(cfg.id, { lightOn: !state.fans[cfg.id].lightOn });
      }
    };
    const lightBtn = showLight
      ? h('button.mini-aux', {
          title: hasSmartLights ? L(`Fan lights (${smartIds.length})`, `Luzes do ventilador (${smartIds.length})`) : L('Fan light', 'Luz do ventilador'),
          'aria-label': `${cfg.name} light`,
          onclick: toggleFanLight,
        }, icon('bulb', 15, 2.1))
      : null;
    const step = (d, silent = false) => (e) => {
      e.stopPropagation();
      if (silent) e.preventDefault();
      haptic('tick');
      const s = state.fans[cfg.id];
      const next = clamp(s.speed + d, 1, cfg.levels);
      store.setFan(cfg.id, silent ? { speed: next } : { on: true, speed: next }, { silent });
      if (silent) showToast(L(`${cfg.name}: synced speed ${next}/${cfg.levels} (no IR/RF sent)`, `${cfg.name}: velocidade sincronizada ${next}/${cfg.levels} (sem enviar IR/RF)`));
    };
    const stepper = cfg.levels > 1
      ? h('div.stepper',
          h('button', { title: SYNC_STEP_TIP(), 'aria-label': L('Slower', 'Diminuir velocidade'), onclick: step(-1), onrightclick: step(-1, true) }, icon('minus', 15, 2.2)),
          value,
          h('button', { title: SYNC_STEP_TIP(), 'aria-label': L('Faster', 'Aumentar velocidade'), onclick: step(1), onrightclick: step(1, true) }, icon('plus', 15, 2.2)))
      : null;
    const pwr = h('button.mini-power', {
      title: SYNC_POWER_TIP(),
      'aria-label': `${cfg.name} power`,
      onclick: (e) => { e.stopPropagation(); haptic('medium'); store.setFan(cfg.id, { on: !state.fans[cfg.id].on }); },
      onrightclick: () => {
        haptic('light');
        const next = !state.fans[cfg.id].on;
        store.setFan(cfg.id, { on: next }, { silent: true });
        showToast(L(`${cfg.name}: state synced (${next ? 'On' : 'Off'}) without sending IR/RF`, `${cfg.name}: estado sincronizado (${next ? 'Ligado' : 'Desligado'}) sem enviar IR/RF`));
      },
    }, icon('power', 16, 2.2));
    const el = h('div.tile.fan', { role: 'button', tabindex: 0, 'aria-label': cfg.name, onclick: () => openSheet({ kind: 'fan', id: cfg.id }) },
      bubble,
      h('div.tile-text', h('div.tile-name', cfg.name, syncDot), sub),
      stepper,
      lightBtn,
      pwr);
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') openSheet({ kind: 'fan', id: cfg.id }); });
    return {
      el, cfg, kind: 'fan',
      update() {
        const s = state.fans[cfg.id];
        const smartOn = hasSmartLights ? smartIds.filter((lid) => state.lights[lid]?.on) : [];
        const lightActive = hasSmartLights ? smartOn.length > 0 : s.lightOn;
        el.classList.toggle('on', s.on);
        el.style.setProperty('--c', '#4fd8d8');
        syncDot.hidden = !store.isUnconfirmed(cfg.id);
        bubble.classList.toggle('spinning', s.on);
        bubble.classList.toggle('reverse', s.reverse);
        if (value) value.textContent = `${s.speed}/${cfg.levels}`;
        if (lightBtn) {
          lightBtn.classList.toggle('on', lightActive);
          if (hasSmartLights && smartOn.length > 0) {
            lightBtn.style.setProperty('--bulb-c', css(lightColor(state.lights[smartOn[0]], tmp)));
          } else {
            lightBtn.style.removeProperty('--bulb-c');
          }
        }
        const dir = cfg.hasReverse && s.reverse ? L(' · Exhaust', ' · Exaustor') : '';
        const speedText = !s.on ? L('Off', 'Desligado') : (cfg.levels > 1 ? `${L('Speed', 'Vel')} ${s.speed}/${cfg.levels}${dir}` : `${L('On', 'Ligado')}${dir}`);
        const lightWord = smartIds.length === 1 ? L('light', 'luz') : L('lights', 'luzes');
        const lightText = hasSmartLights
          ? (smartOn.length > 0 ? ` · ${smartOn.length}/${smartIds.length} ${lightWord}` : '')
          : (s.lightOn ? L(' · Light', ' · Luz') : '');
        const roomSuffix = ui.room === 'all' && !isPhone ? ` · ${roomName.get(cfg.room)}` : '';
        sub.textContent = `${speedText}${lightText}${roomSuffix}`;
      },
    };
  }

  function remoteTile(cfg) {
    const sub = h('div.tile-sub');
    const value = cfg.track.enabled ? h('div.value') : null;
    const syncDot = (cfg.hasPower || cfg.track.enabled)
      ? h('span.unconfirmed-dot', { title: L('State may be out of sync — right-click Power to sync', 'Estado não confirmado — clique com botão direito no Power para sincronizar') })
      : null;
    const step = (d, silent = false) => (e) => {
      e.stopPropagation();
      if (silent) e.preventDefault();
      haptic('tick');
      const s = state.remotes[cfg.id];
      store.setRemote(cfg.id, { level: s.level + d * cfg.track.step }, { silent });
      if (silent) showToast(L(`${cfg.name}: synced to ${state.remotes[cfg.id].level}${cfg.track.unit} (no IR/RF sent)`, `${cfg.name}: sincronizado para ${state.remotes[cfg.id].level}${cfg.track.unit} (sem enviar IR/RF)`));
    };
    const stepper = cfg.track.enabled
      ? h('div.stepper',
          h('button', { title: SYNC_STEP_TIP(), 'aria-label': L('Decrease', 'Diminuir'), onclick: step(-1), onrightclick: step(-1, true) }, icon('minus', 15, 2.2)),
          value,
          h('button', { title: SYNC_STEP_TIP(), 'aria-label': L('Increase', 'Aumentar'), onclick: step(1), onrightclick: step(1, true) }, icon('plus', 15, 2.2)))
      : null;
    const pwr = cfg.hasPower
      ? h('button.mini-power', {
          title: SYNC_POWER_TIP(),
          'aria-label': `${cfg.name} power`,
          onclick: (e) => { e.stopPropagation(); haptic('medium'); store.setRemote(cfg.id, { on: !state.remotes[cfg.id].on }); },
          onrightclick: () => {
            haptic('light');
            const next = !state.remotes[cfg.id].on;
            store.setRemote(cfg.id, { on: next }, { silent: true });
            showToast(L(`${cfg.name}: state synced (${next ? 'On' : 'Off'}) without sending IR/RF`, `${cfg.name}: estado sincronizado (${next ? 'Ligado' : 'Desligado'}) sem enviar IR/RF`));
          },
        }, icon('power', 16, 2.2))
      : null;
    const el = h('div.tile.remote', { role: 'button', tabindex: 0, 'aria-label': cfg.name, onclick: () => openSheet({ kind: 'remote', id: cfg.id }) },
      h('div.bubble', icon(cfg.icon || 'remote', 19)),
      h('div.tile-text', h('div.tile-name', cfg.name, syncDot), sub),
      stepper,
      pwr);
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') openSheet({ kind: 'remote', id: cfg.id }); });
    return {
      el, cfg, kind: 'remote',
      update() {
        const s = state.remotes[cfg.id];
        el.classList.toggle('on', cfg.hasPower ? s.on : false);
        el.style.setProperty('--c', '#6ea8ff');
        if (syncDot) syncDot.hidden = !store.isUnconfirmed(cfg.id);
        if (value) value.textContent = `${s.level}${cfg.track.unit}`;
        const parts = [];
        if (cfg.hasPower) parts.push(s.on ? L('On', 'Ligado') : L('Off', 'Desligado'));
        if (cfg.track.enabled) parts.push(`${cfg.track.label} ${s.level}${cfg.track.unit}`);
        else parts.push(`${cfg.buttons.length} ${cfg.buttons.length === 1 ? L('button', 'botão') : L('buttons', 'botões')}`);
        if (ui.room === 'all' && !isPhone) parts.push(roomName.get(cfg.room));
        sub.textContent = parts.join(' · ');
      },
    };
  }

  const hiddenLights = hiddenGroupedLightIds(config);

  function groupSummary(ids) {
    const members = ids.map((id) => state.lights[id]).filter(Boolean);
    const onMembers = members.filter((m) => m.on);
    const active = onMembers.length ? onMembers : members;
    const brightness = active.length ? active.reduce((a, m) => a + m.brightness, 0) / active.length : 0.8;
    const temp = active.length ? Math.round((active.reduce((a, m) => a + m.temp, 0) / active.length) / 100) * 100 : 3000;
    const colored = active.find((m) => m.color);
    const color = colored ? colored.color : null;
    return {
      total: members.length,
      onCount: onMembers.length,
      anyOn: onMembers.length > 0,
      brightness,
      temp,
      color,
    };
  }

  function lightGroupTile(cfg) {
    const dimmable = cfg.capabilities.includes('brightness');
    const hasSheet = cfg.capabilities.length > 0 || cfg.lightIds.length > 0;
    const sub = h('div.tile-sub');
    const more = hasSheet && !isPhone
      ? h('button.tile-more', { 'aria-label': `${cfg.name} settings`, onclick: (e) => { e.stopPropagation(); openSheet({ kind: 'lightGroup', id: cfg.id }); } }, icon('sliders', 15))
      : null;
    const el = h(`div.tile${dimmable ? '.dimmable' : ''}`, { role: 'button', tabindex: 0, 'aria-label': cfg.name },
      h('div.bubble', icon('group', 18)),
      h('div.tile-text', h('div.tile-name', cfg.name), sub),
      more,
      h('div.tile-level'));

    let gesture = null;
    el.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('.tile-more') || ev.button !== 0) return;
      el.setPointerCapture(ev.pointerId);
      const g = groupSummary(cfg.lightIds);
      gesture = { x: ev.clientX, y: ev.clientY, start: g.anyOn ? g.brightness : 0, moved: false, step: null };
      el.classList.add('pressed');
      if (isPhone && hasSheet) {
        gesture.hold = setTimeout(() => {
          if (!gesture || gesture.moved) return;
          gesture = null;
          el.classList.remove('pressed');
          haptic('medium');
          openSheet({ kind: 'lightGroup', id: cfg.id });
        }, 420);
      }
    });
    el.addEventListener('pointermove', (ev) => {
      if (!gesture) return;
      const dx = ev.clientX - gesture.x;
      if (Math.hypot(dx, ev.clientY - gesture.y) > 8) clearTimeout(gesture.hold);
      if (!gesture.moved && dimmable && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(ev.clientY - gesture.y)) {
        gesture.moved = true;
        el.classList.add('dragging');
      }
      if (gesture.moved) {
        const b = clamp(gesture.start + dx / el.clientWidth, 0, 1);
        const step = Math.round(b * 20);
        if (step !== gesture.step) { if (gesture.step !== null) haptic('tick'); gesture.step = step; }
        store.setLights(cfg.lightIds, b < 0.04 ? { on: false } : { on: true, brightness: b });
      }
    });
    const finish = (ev) => {
      if (!gesture) return;
      const tapped = !gesture.moved && ev.type === 'pointerup';
      clearTimeout(gesture.hold);
      gesture = null;
      el.classList.remove('pressed', 'dragging');
      if (tapped) toggleLights(cfg.lightIds);
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    el.addEventListener('keydown', (ev) => {
      if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); toggleLights(cfg.lightIds); }
    });

    return {
      el, cfg, kind: 'lightGroup',
      update() {
        const g = groupSummary(cfg.lightIds);
        el.classList.toggle('on', g.anyOn);
        el.style.setProperty('--c', css(lightColor({ on: g.anyOn, brightness: g.brightness, temp: g.temp, color: g.color }, tmp)));
        el.style.setProperty('--level', g.anyOn ? String(g.brightness) : '0');
        const parts = [];
        if (!g.anyOn) parts.push(L(`${g.total} off`, `${g.total} apagadas`));
        else {
          if (dimmable) parts.push(`${Math.round(g.brightness * 100)}%`);
          parts.push(g.onCount === g.total ? L(`${g.total} lights`, `${g.total} luzes`) : `${g.onCount}/${g.total}`);
        }
        if (ui.room === 'all' && !isPhone) parts.push(roomName.get(cfg.room));
        sub.textContent = parts.join(' · ');
      },
    };
  }

  for (const cfg of config.acs) tiles.set(cfg.id, acTile(cfg));
  for (const cfg of config.fans || []) tiles.set(cfg.id, fanTile(cfg));
  for (const cfg of config.remotes || []) tiles.set(cfg.id, remoteTile(cfg));
  for (const cfg of config.lightGroups || []) if (cfg.lightIds.length) tiles.set(cfg.id, lightGroupTile(cfg));
  for (const cfg of config.lights) if (!hiddenLights.has(cfg.id)) tiles.set(cfg.id, lightTile(cfg));

  function toggleLight(id) {
    haptic('light');
    world?.lights.get(id)?.bump();
    store.toggleLight(id);
  }

  function toggleLights(ids) {
    haptic('light');
    for (const id of ids) world?.lights.get(id)?.bump();
    store.toggleLights(ids);
  }

  function layoutTiles() {
    const nodes = [];
    let i = 0;
    const add = (t) => { t.el.style.setProperty('--i', i++); nodes.push(t.el); };
    for (const room of config.rooms) {
      if (ui.room !== 'all' && room.id !== ui.room) continue;
      const devices = [...tiles.values()].filter((t) => t.cfg.room === room.id);
      if (!devices.length) continue;
      if (ui.room === 'all') nodes.push(h('div.group-label', room.name));
      devices.filter((t) => t.kind === 'ac').forEach(add);
      devices.filter((t) => t.kind === 'fan').forEach(add);
      devices.filter((t) => t.kind === 'remote').forEach(add);
      devices.filter((t) => t.kind === 'lightGroup').forEach(add);
      devices.filter((t) => t.kind === 'light').forEach(add);
    }
    if (!nodes.length) nodes.push(h('div.group-label', L('No devices in this room yet', 'Nenhum dispositivo neste cômodo')));
    else if (isPhone && config.lights.some((l) => l.capabilities.length && inScope(l))) {
      nodes.push(h('div.grid-hint', L('Touch and hold a light for brightness and colour', 'Segure em uma luz para brilho e cor')));
    }
    grid.replaceChildren(...nodes);
    grid.parentElement.scrollTop = 0;
  }

  /* ---------- sheets ---------- */

  let sheetView = null;

  function openSheet(target) {
    ui.sheet = target;
    if (target.kind === 'ac') sheetView = acSheet(target.id);
    else if (target.kind === 'fan') sheetView = fanSheet(target.id);
    else if (target.kind === 'remote') sheetView = remoteSheet(target.id);
    else if (target.kind === 'lightGroup') sheetView = lightGroupSheet(target.custom || store.lightGroupCfg.get(target.id), target.returnTo || null);
    else sheetView = lightSheet(target.id, target.returnTo || null);
    sheet.replaceChildren(...sheetView.nodes);
    panel.classList.add('hidden');
    sheet.classList.remove('hidden');
    panel.inert = true;
    sheet.inert = false;
    card.classList.add('detail');
    hideTooltip();
    const roomId = target.kind === 'ac'
      ? null
      : (target.custom?.room || (store.lightCfg.get(target.id) || store.lightGroupCfg.get(target.id) || store.fanCfg.get(target.id) || store.remoteCfg.get(target.id))?.room);
    onFocus(target.kind === 'ac' ? target : roomId ? { kind: 'room', id: roomId } : null);
    update();
  }

  function closeSheet() {
    if (!ui.sheet) return false;
    ui.sheet = null;
    sheetView = null;
    sheet.classList.add('hidden');
    panel.classList.remove('hidden');
    panel.inert = false;
    sheet.inert = true;
    card.classList.remove('detail');
    onFocus(ui.room === 'all' ? null : { kind: 'room', id: ui.room });
    update();
    return true;
  }

  function sheetHead(name, sub, powerBtn, onBack = closeSheet) {
    return h('div.sheet-head',
      h('button.round', { 'aria-label': 'Back', onclick: onBack }, icon('back', 19, 2.2)),
      h('div.sheet-title', h('div.sheet-name', name), sub),
      powerBtn);
  }

  function bigNumber(unit) {
    const num = h('span.num');
    const el = h('div.big', num, h('small', unit));
    let shown = null;
    return {
      el,
      set(value, off) {
        el.classList.toggle('off', off);
        if (value === shown) return;
        if (shown !== null) {
          num.classList.remove('tick-up', 'tick-down');
          void num.offsetWidth;
          num.classList.add(value > shown ? 'tick-up' : 'tick-down');
        }
        num.textContent = value;
        shown = value;
      },
    };
  }

  function acSheet(id) {
    const cfg = store.acCfg.get(id);
    const s = () => state.acs[id];
    let syncOnly = false;
    const set = (patch) => store.setAC(id, patch, { silent: syncOnly });
    const hasDiyIr = Boolean(cfg.irButtons && Object.values(cfg.irButtons).some((a) => a && a.type && a.type !== 'simulated'));
    const sub = h('div.sheet-sub');
    const powerBtn = h('button.round.power', {
      title: hasDiyIr ? SYNC_POWER_TIP() : null,
      'aria-label': 'Power',
      onclick: () => { haptic('medium'); set({ on: !s().on }); },
      onrightclick: hasDiyIr ? () => {
        haptic('light');
        const next = !s().on;
        store.setAC(id, { on: next }, { silent: true });
        showToast(L(`${cfg.name}: state synced (${next ? 'On' : 'Off'}) without sending IR`, `${cfg.name}: estado sincronizado (${next ? 'Ligado' : 'Desligado'}) sem enviar IR`));
      } : null,
    }, icon('power', 21, 2.2));
    const big = bigNumber('°C');
    const eco = h('button.toggle-chip', { onclick: () => { haptic('light'); set({ eco: !s().eco }); } }, icon('leaf', 17), L('Eco Mode', 'Modo Eco'), h('span.switch'));
    const slider = createSlider({
      min: cfg.min, max: cfg.max, value: s().target, gradient: TEMP_GRADIENT,
      labels: [`${cfg.min}°`, `${cfg.max}°`],
      onInput: (v) => set({ on: true, target: v }),
    });
    const syncBar = hasDiyIr
      ? h('button.sync-bar', {
          onclick: () => {
            syncOnly = !syncOnly;
            syncBar.classList.toggle('on', syncOnly);
          },
        }, icon('auto', 14), h('span', L('Adjust state without sending IR/RF', 'Ajustar estado sem enviar IR/RF')), h('span.switch'))
      : null;

    const features = () => store.acFeatures(id);
    const option = (key, label, labels, values, iconName) => {
      const value = h('div.option-value');
      let holder = h('span');
      const el = h('button.option', { onclick: () => {
        el.classList.add('open');
        openMenu(clip, el, values().map((v) => ({
          label: labels[v], selected: s()[key] === v, icon: s()[key] === v ? icon('check', 16, 2.4) : null,
          action: () => { haptic('light'); set(key === 'mode' ? { on: true, mode: v } : { [key]: v }); },
        })), { onClose: () => el.classList.remove('open') });
      } }, holder, h('span.corner', icon('down', 15, 2.2)), h('div.option-label', label), value);
      let shown = null;
      return {
        el,
        update() {
          value.textContent = labels[s()[key]];
          const ic = iconName || s().mode;
          if (shown !== ic) {
            const next = icon(ic, 24, 1.6);
            holder.replaceWith(next);
            holder = next;
            shown = ic;
          }
        },
      };
    };

    const mode = option('mode', L('Mode', 'Modo'), MODE_LABEL(), () => features().modes, null);
    const fan = option('fan', isPhone ? L('Fan', 'Vent.') : L('Fan speed', 'Velocidade'), FAN_LABEL(), () => features().fans, 'fan');
    const swing = option('swing', L('Airflow', 'Fluxo'), SWING_LABEL(), () => AC_SWINGS, 'wind');
    const sleepValue = h('div.option-value');
    const sleep = h('button.option', { onclick: () => { haptic('light'); set({ sleep: !s().sleep }); } },
      icon('moon', 24, 1.6), h('span.corner.dot'), h('div.option-label', L('Sleep', 'Dormir')), sleepValue);
    const options = h('div.options', mode.el, fan.el, sleep, swing.el);

    return {
      nodes: [
        sheetHead(cfg.name, sub, powerBtn),
        h('div.readout', big.el, eco),
        h('div.slider-row',
          h('button.round', { 'aria-label': 'Cooler', onclick: () => { haptic('tick'); set({ on: true, target: s().target - 1 }); } }, icon('minus', 18, 2.2)),
          slider.el,
          h('button.round', { 'aria-label': 'Warmer', onclick: () => { haptic('tick'); set({ on: true, target: s().target + 1 }); } }, icon('plus', 18, 2.2))),
        syncBar,
        options,
      ].filter(Boolean),
      update() {
        const a = s();
        // A real AC only shows the controls it has a function for.
        const f = features();
        const shown = [[mode.el, f.modes.length > 0], [fan.el, f.fans.length > 0], [sleep, f.sleep], [swing.el, f.swing]];
        for (const [el, on] of shown) el.hidden = !on;
        eco.hidden = !f.eco;
        options.style.gridTemplateColumns = `repeat(${shown.filter(([, on]) => on).length || 1}, 1fr)`;
        powerBtn.classList.toggle('on', a.on);
        sub.replaceChildren(icon('thermo', 14), L('Room ', 'Ambiente '), h('b', `${a.roomTemp.toFixed(1)}°C`),
          h('span.live', { style: { background: a.on ? MODE_COLORS[a.mode] : 'rgba(255,255,255,.25)', boxShadow: a.on && !a.idle ? `0 0 8px ${MODE_COLORS[a.mode]}` : 'none' } }));
        big.set(a.target, !a.on);
        slider.set(a.target);
        eco.classList.toggle('on', a.eco);
        mode.update(); fan.update(); swing.update();
        sleep.classList.toggle('active', a.sleep);
        sleepValue.textContent = a.sleep ? L('On', 'Ligado') : L('Off', 'Desligado');
      },
    };
  }

  function fanSheet(id) {
    const cfg = store.fanCfg.get(id);
    const s = () => state.fans[id];
    let syncOnly = false;
    const set = (patch) => store.setFan(id, patch, { silent: syncOnly });
    const smartIds = cfg.lightIds || [];
    const hasSmartLights = smartIds.length > 0;
    const showLight = hasSmartLights || cfg.hasLight;
    const sub = h('div.sheet-sub');
    const powerBtn = h('button.round.power', {
      title: SYNC_POWER_TIP(),
      'aria-label': 'Power',
      onclick: () => { haptic('medium'); set({ on: !s().on }); },
      onrightclick: () => {
        haptic('light');
        const next = !s().on;
        store.setFan(id, { on: next }, { silent: true });
        showToast(L(`${cfg.name}: state synced (${next ? 'On' : 'Off'}) without sending IR/RF`, `${cfg.name}: estado sincronizado (${next ? 'Ligado' : 'Desligado'}) sem enviar IR/RF`));
      },
    }, icon('power', 21, 2.2));
    const big = cfg.levels > 1 ? bigNumber(`/${cfg.levels}`) : null;
    const lightChip = showLight
      ? h('button.toggle-chip', {
          onclick: () => {
            haptic('light');
            if (hasSmartLights) {
              const anyOn = smartIds.some((lid) => state.lights[lid]?.on);
              for (const lid of smartIds) store.setLight(lid, { on: !anyOn });
            } else {
              set({ lightOn: !s().lightOn });
            }
          },
        }, icon('bulb', 17), hasSmartLights && smartIds.length > 1 ? L(`Lights (${smartIds.length})`, `Luzes (${smartIds.length})`) : L('Light', 'Luz'), h('span.switch'))
      : null;

    const slider = cfg.levels > 1
      ? createSlider({
          min: 1, max: cfg.levels, step: 1, value: s().speed, gradient: FAN_GRADIENT,
          labels: [L('Speed 1', 'Vel 1'), `${L('Speed', 'Vel')} ${cfg.levels}`],
          onInput: (v) => set({ on: true, speed: v }),
        })
      : null;

    const speedButtons = cfg.levels > 1
      ? Array.from({ length: cfg.levels }, (_, idx) => {
          const level = idx + 1;
          const btn = h('button.speed-pill', {
            onclick: () => { haptic('tick'); set({ on: true, speed: level }); },
          }, String(level));
          return { level, btn };
        })
      : [];

    const smartRows = smartIds.map((lid) => {
      const lcfg = store.lightCfg.get(lid);
      if (!lcfg) return null;
      const st = h('span.fan-bulb-sub');
      const dot = h('span.fan-bulb-dot');
      const hasCaps = lcfg.capabilities.length > 0;
      const rowEl = h('div.fan-bulb', {
        role: 'button', tabindex: 0,
        onclick: () => toggleLight(lid),
      },
        dot,
        h('div.fan-bulb-text', h('b', lcfg.name), st),
        hasCaps
          ? h('button.tile-more', {
              style: { opacity: 1 },
              'aria-label': `${lcfg.name} settings`,
              onclick: (e) => { e.stopPropagation(); openSheet({ kind: 'light', id: lid, returnTo: { kind: 'fan', id } }); },
            }, icon('sliders', 15))
          : null);
      return {
        el: rowEl,
        update() {
          const ls = state.lights[lid];
          rowEl.classList.toggle('on', ls.on);
          const col = css(lightColor(ls, tmp));
          rowEl.style.setProperty('--c', col);
          st.textContent = lightStatus(lcfg, ls);
        },
      };
    }).filter(Boolean);

    const reverseVal = h('div.option-value');
    const reverseBtn = cfg.hasReverse
      ? h('button.option', { onclick: () => { haptic('light'); set({ reverse: !s().reverse }); } },
          icon('rotate', 22, 1.8), h('span.corner.dot'), h('div.option-label', L('Direction', 'Sentido')), reverseVal)
      : null;

    const syncBar = h('button.sync-bar', {
      onclick: () => {
        syncOnly = !syncOnly;
        syncBar.classList.toggle('on', syncOnly);
      },
    }, icon('auto', 14), h('span', L('Adjust state without sending IR/RF', 'Ajustar estado sem enviar IR/RF')), h('span.switch'));

    const nodes = [
      sheetHead(cfg.name, sub, powerBtn),
      big ? h('div.readout', big.el, lightChip) : (lightChip ? h('div.readout', h('div.big-spacer'), lightChip) : null),
      slider ? h('div.slider-row',
        h('button.round', { 'aria-label': L('Slower', 'Diminuir velocidade'), onclick: () => { haptic('tick'); set({ on: true, speed: s().speed - 1 }); } }, icon('minus', 18, 2.2)),
        slider.el,
        h('button.round', { 'aria-label': L('Faster', 'Aumentar velocidade'), onclick: () => { haptic('tick'); set({ on: true, speed: s().speed + 1 }); } }, icon('plus', 18, 2.2))) : null,
      speedButtons.length ? h('div.speed-pills', speedButtons.map((x) => x.btn)) : null,
      smartRows.length ? h('div.field-label',
        h('span', L('Smart bulbs on fan', 'Lâmpadas smart no ventilador')),
        smartRows.length > 1
          ? h('button.group-action-btn', {
              onclick: () => openSheet({
                kind: 'lightGroup',
                custom: {
                  name: `${cfg.name} · ${L('Lights', 'Luzes')}`,
                  room: cfg.room,
                  lightIds: smartIds,
                  capabilities: [...new Set(smartIds.flatMap((lid) => store.lightCfg.get(lid)?.capabilities || []))],
                },
                returnTo: { kind: 'fan', id },
              }),
            }, icon('sliders', 12, 2.2), L('Brightness & colour together', 'Brilho e cor juntas'))
          : h('span', `${smartRows.length}`)) : null,
      smartRows.length ? h('div.fan-bulbs', smartRows.map((x) => x.el)) : null,
      reverseBtn ? h('div.options', { style: { gridTemplateColumns: '1fr' } }, reverseBtn) : null,
      syncBar,
    ].filter(Boolean);

    return {
      nodes,
      update() {
        const f = s();
        const smartOn = hasSmartLights ? smartIds.filter((lid) => state.lights[lid]?.on).length : 0;
        const lightActive = hasSmartLights ? smartOn > 0 : f.lightOn;
        powerBtn.classList.toggle('on', f.on);
        const speedLabel = !f.on ? L('Off', 'Desligado') : (cfg.levels > 1 ? L(`Speed ${f.speed} of ${cfg.levels}`, `Velocidade ${f.speed} de ${cfg.levels}`) : L('On', 'Ligado'));
        sub.replaceChildren(roomName.get(cfg.room), ' · ', h('b', speedLabel));
        big?.set(f.speed, !f.on);
        slider?.set(f.speed);
        lightChip?.classList.toggle('on', lightActive);
        for (const { level, btn } of speedButtons) btn.classList.toggle('active', f.on && f.speed === level);
        for (const r of smartRows) r.update();
        if (reverseBtn) {
          reverseBtn.classList.toggle('active', f.reverse);
          reverseVal.textContent = f.reverse ? L('Exhaust', 'Exaustor') : L('Ventilation', 'Ventilação');
        }
      },
    };
  }

  function remoteSheet(id) {
    const cfg = store.remoteCfg.get(id);
    const s = () => state.remotes[id];
    let syncOnly = false;
    const set = (patch) => store.setRemote(id, patch, { silent: syncOnly });
    const sub = h('div.sheet-sub');
    const powerBtn = cfg.hasPower
      ? h('button.round.power', {
          title: SYNC_POWER_TIP(),
          'aria-label': 'Power',
          onclick: () => { haptic('medium'); set({ on: !s().on }); },
          onrightclick: () => {
            haptic('light');
            const next = !s().on;
            store.setRemote(id, { on: next }, { silent: true });
            showToast(L(`${cfg.name}: state synced (${next ? 'On' : 'Off'}) without sending IR/RF`, `${cfg.name}: estado sincronizado (${next ? 'Ligado' : 'Desligado'}) sem enviar IR/RF`));
          },
        }, icon('power', 21, 2.2))
      : h('span');

    const nodes = [sheetHead(cfg.name, sub, powerBtn)];
    let big = null;
    let slider = null;

    if (cfg.track.enabled) {
      big = bigNumber(cfg.track.unit);
      slider = createSlider({
        min: cfg.track.min, max: cfg.track.max, step: cfg.track.step, value: s().level, gradient: REMOTE_GRADIENT,
        labels: [`${cfg.track.min}${cfg.track.unit}`, `${cfg.track.max}${cfg.track.unit}`],
        onInput: (v) => set({ level: v }),
      });
      nodes.push(
        h('div.readout', big.el, h('span.track-badge', icon('gauge', 14), cfg.track.label)),
        h('div.slider-row',
          h('button.round', { 'aria-label': L('Decrease', 'Diminuir'), onclick: () => { haptic('tick'); set({ level: s().level - cfg.track.step }); } }, icon('minus', 18, 2.2)),
          slider.el,
          h('button.round', { 'aria-label': L('Increase', 'Aumentar'), onclick: () => { haptic('tick'); set({ level: s().level + cfg.track.step }); } }, icon('plus', 18, 2.2))),
      );
    }

    if (cfg.buttons.length) {
      nodes.push(
        h('div.field-label', h('span', L('Remote buttons', 'Botões do controle')), h('span', `${cfg.buttons.length}`)),
        h('div.remote-grid', cfg.buttons.map((b) => h('button.remote-btn', {
          onclick: (ev) => {
            haptic('light');
            const el = ev.currentTarget;
            el.classList.remove('fired');
            void el.offsetWidth;
            el.classList.add('fired');
            store.pressRemoteButton(id, b.id);
          },
        }, icon(b.icon || 'radio', 18), h('span', b.label)))),
      );
    } else if (!cfg.track.enabled) {
      nodes.push(h('div.sheet-note', icon('remote', 20), L(
        'No buttons configured yet. Open “Edit home…” to add buttons and link Smart Life Tap-to-Run scenes.',
        'Nenhum botão configurado ainda. Abra “Editar casa…” para adicionar botões e vincular cenas Tap-to-Run do Smart Life.',
      )));
    }

    if (cfg.hasPower || cfg.track.enabled) {
      const syncBar = h('button.sync-bar', {
        onclick: () => {
          syncOnly = !syncOnly;
          syncBar.classList.toggle('on', syncOnly);
        },
      }, icon('auto', 14), h('span', L('Adjust state without sending IR/RF', 'Ajustar estado sem enviar IR/RF')), h('span.switch'));
      nodes.push(syncBar);
    }

    return {
      nodes,
      update() {
        const r = s();
        if (cfg.hasPower) powerBtn.classList.toggle('on', r.on);
        const stateText = cfg.hasPower ? (r.on ? L('On', 'Ligado') : L('Off', 'Desligado')) : L('IR/RF Remote', 'Controle IR/RF');
        sub.replaceChildren(roomName.get(cfg.room), ' · ', h('b', stateText));
        if (big) big.set(r.level, cfg.hasPower && !r.on);
        slider?.set(r.level);
      },
    };
  }

  function lightSheet(id, returnTo = null) {
    const cfg = store.lightCfg.get(id);
    const s = () => state.lights[id];
    const set = (patch) => store.setLight(id, patch);
    const caps = cfg.capabilities;
    const sub = h('div.sheet-sub');
    const powerBtn = h('button.round.power', { 'aria-label': 'Power', onclick: () => toggleLight(id) }, icon('power', 21, 2.2));
    const big = bigNumber('%');
    const onBack = returnTo ? () => openSheet(returnTo) : closeSheet;
    const nodes = [sheetHead(cfg.name, sub, powerBtn, onBack), h('div.readout', big.el)];
    const sliders = {};

    if (caps.includes('brightness')) {
      sliders.brightness = createSlider({
        min: 5, max: 100, value: Math.round(s().brightness * 100), gradient: DIM_GRADIENT, detent: 5,
        onInput: (v) => set({ on: true, brightness: v / 100 }),
      });
      nodes.push(h('div.slider-row',
        h('button.round', { 'aria-label': 'Dimmer', onclick: () => { haptic('tick'); set({ on: true, brightness: s().brightness - 0.1 }); } }, icon('dim', 18)),
        sliders.brightness.el,
        h('button.round', { 'aria-label': 'Brighter', onclick: () => { haptic('tick'); set({ on: true, brightness: s().brightness + 0.1 }); } }, icon('bright', 18))));
    }
    let kelvinLabel = null;
    if (caps.includes('temp')) {
      kelvinLabel = h('span');
      sliders.temp = createSlider({
        min: 2200, max: 6500, step: 100, value: s().temp, gradient: KELVIN_GRADIENT, compact: true, detent: 500,
        onInput: (v) => set({ on: true, temp: v }),
      });
      nodes.push(h('div.field-label', h('span', L('Colour temperature', 'Temperatura do branco')), kelvinLabel), h('div.slider-row', sliders.temp.el));
    }
    let swatches = [];
    let pad = null;
    let colorLabel = null;
    if (caps.includes('color')) {
      colorLabel = h('span');
      pad = createColorPad({ value: s().color, onInput: (c) => set({ on: true, color: c }) });
      swatches = SWATCHES.map((c) => h('button.swatch', { 'aria-label': `Colour ${c}`, vars: { '--sw': c }, onclick: () => { haptic('light'); set({ on: true, color: c }); } }));
      nodes.push(h('div.field-label', h('span', L('Colour', 'Cor')), colorLabel), pad.el, h('div.swatches', swatches));
    } else {
      nodes.push(h('div.sheet-note', icon(cfg.type, 20), L(
        `${roomName.get(cfg.room)} · drag across a light tile to dim it, or ${isPhone ? 'tap' : 'click'} the lamp in the 3D view to toggle.`,
        `${roomName.get(cfg.room)} · arraste o card de luz para ajustar o brilho ou clique na lâmpada no 3D para alternar.`,
      )));
    }

    return {
      nodes,
      update() {
        const l = s();
        powerBtn.classList.toggle('on', l.on);
        sub.replaceChildren(roomName.get(cfg.room), ' · ', h('b', l.on ? L('On', 'Ligada') : L('Off', 'Desligada')));
        big.set(caps.includes('brightness') ? Math.round(l.brightness * 100) : l.on ? 100 : 0, !l.on);
        sliders.brightness?.set(Math.round(l.brightness * 100));
        sliders.temp?.set(l.temp);
        if (kelvinLabel) kelvinLabel.textContent = l.color ? '—' : `${l.temp} K`;
        swatches.forEach((el, i) => el.classList.toggle('selected', l.color?.toLowerCase() === SWATCHES[i]));
        pad?.set(l.color);
        if (colorLabel) colorLabel.textContent = l.color ? l.color.toUpperCase() : L('White', 'Branco');
      },
    };
  }

  function lightGroupSheet(cfg, returnTo = null) {
    const ids = (cfg?.lightIds || []).filter((lid) => store.lightCfg.has(lid));
    const caps = cfg?.capabilities?.length
      ? cfg.capabilities
      : [...new Set(ids.flatMap((lid) => store.lightCfg.get(lid)?.capabilities || []))];
    const set = (patch) => store.setLights(ids, patch);
    const sub = h('div.sheet-sub');
    const powerBtn = h('button.round.power', { 'aria-label': 'Power', onclick: () => toggleLights(ids) }, icon('power', 21, 2.2));
    const big = bigNumber('%');
    const onBack = returnTo ? () => openSheet(returnTo) : closeSheet;
    const nodes = [sheetHead(cfg?.name || L('Light group', 'Grupo de luzes'), sub, powerBtn, onBack), h('div.readout', big.el)];
    const sliders = {};
    const initial = groupSummary(ids);

    if (caps.includes('brightness')) {
      sliders.brightness = createSlider({
        min: 5, max: 100, value: Math.round(initial.brightness * 100), gradient: DIM_GRADIENT, detent: 5,
        onInput: (v) => set({ on: true, brightness: v / 100 }),
      });
      nodes.push(h('div.slider-row',
        h('button.round', { 'aria-label': 'Dimmer', onclick: () => { haptic('tick'); set({ on: true, brightness: groupSummary(ids).brightness - 0.1 }); } }, icon('dim', 18)),
        sliders.brightness.el,
        h('button.round', { 'aria-label': 'Brighter', onclick: () => { haptic('tick'); set({ on: true, brightness: groupSummary(ids).brightness + 0.1 }); } }, icon('bright', 18))));
    }
    let kelvinLabel = null;
    if (caps.includes('temp')) {
      kelvinLabel = h('span');
      sliders.temp = createSlider({
        min: 2200, max: 6500, step: 100, value: initial.temp, gradient: KELVIN_GRADIENT, compact: true, detent: 500,
        onInput: (v) => set({ on: true, temp: v }),
      });
      nodes.push(h('div.field-label', h('span', L('Colour temperature', 'Temperatura do branco')), kelvinLabel), h('div.slider-row', sliders.temp.el));
    }
    let swatches = [];
    let pad = null;
    let colorLabel = null;
    if (caps.includes('color')) {
      colorLabel = h('span');
      pad = createColorPad({ value: initial.color, onInput: (c) => set({ on: true, color: c }) });
      swatches = SWATCHES.map((c) => h('button.swatch', { 'aria-label': `Colour ${c}`, vars: { '--sw': c }, onclick: () => { haptic('light'); set({ on: true, color: c }); } }));
      nodes.push(h('div.field-label', h('span', L('Colour', 'Cor')), colorLabel), pad.el, h('div.swatches', swatches));
    }

    const selfTarget = cfg?.id ? { kind: 'lightGroup', id: cfg.id, returnTo } : { kind: 'lightGroup', custom: cfg, returnTo };
    const memberRows = ids.map((lid) => {
      const lcfg = store.lightCfg.get(lid);
      if (!lcfg) return null;
      const st = h('span.fan-bulb-sub');
      const dot = h('span.fan-bulb-dot');
      const hasCaps = lcfg.capabilities.length > 0;
      const rowEl = h('div.fan-bulb', {
        role: 'button', tabindex: 0,
        onclick: () => toggleLight(lid),
      },
        dot,
        h('div.fan-bulb-text', h('b', lcfg.name), st),
        hasCaps
          ? h('button.tile-more', {
              style: { opacity: 1 },
              'aria-label': `${lcfg.name} settings`,
              onclick: (e) => { e.stopPropagation(); openSheet({ kind: 'light', id: lid, returnTo: selfTarget }); },
            }, icon('sliders', 15))
          : null);
      return {
        el: rowEl,
        update() {
          const ls = state.lights[lid];
          rowEl.classList.toggle('on', ls.on);
          rowEl.style.setProperty('--c', css(lightColor(ls, tmp)));
          st.textContent = lightStatus(lcfg, ls);
        },
      };
    }).filter(Boolean);

    if (memberRows.length) {
      nodes.push(
        h('div.field-label', h('span', L('Lights in group', 'Lâmpadas no grupo')), h('span', `${memberRows.length}`)),
        h('div.fan-bulbs.compact', memberRows.map((r) => r.el)),
      );
    }

    return {
      nodes,
      update() {
        const g = groupSummary(ids);
        powerBtn.classList.toggle('on', g.anyOn);
        const stateLabel = g.anyOn ? `${g.onCount}/${g.total} ${L('on', 'acesas')}` : L('All off', 'Todas apagadas');
        sub.replaceChildren(roomName.get(cfg?.room) || L('Group', 'Grupo'), ' · ', h('b', stateLabel));
        big.set(caps.includes('brightness') ? Math.round(g.brightness * 100) : g.anyOn ? 100 : 0, !g.anyOn);
        sliders.brightness?.set(Math.round(g.brightness * 100));
        sliders.temp?.set(g.temp);
        if (kelvinLabel) kelvinLabel.textContent = g.color ? '—' : `${g.temp} K`;
        swatches.forEach((el, i) => el.classList.toggle('selected', g.color?.toLowerCase() === SWATCHES[i]));
        pad?.set(g.color);
        if (colorLabel) colorLabel.textContent = g.color ? g.color.toUpperCase() : L('White', 'Branco');
        for (const r of memberRows) r.update();
      },
    };
  }

  /* ---------- tooltip ---------- */

  function hideTooltip() { tooltip.classList.remove('show'); }

  function showTooltip(hit) {
    if (!hit) { hideTooltip(); return; }
    let name;
    let status;
    let on;
    let color;
    if (hit.kind === 'light') {
      const cfg = store.lightCfg.get(hit.id);
      const s = state.lights[hit.id];
      name = cfg.name; status = lightStatus(cfg, s); on = s.on; color = css(lightColor(s, tmp));
    } else if (hit.kind === 'fan') {
      const cfg = store.fanCfg.get(hit.id);
      const s = state.fans[hit.id];
      name = cfg.name; status = s.on ? `${L('Speed', 'Vel')} ${s.speed}/${cfg.levels}` : L('Off', 'Desligado'); on = s.on; color = '#4fd8d8';
    } else if (hit.kind === 'remote') {
      const cfg = store.remoteCfg.get(hit.id);
      const s = state.remotes[hit.id];
      name = cfg.name;
      status = cfg.track.enabled ? `${cfg.track.label} ${s.level}${cfg.track.unit}` : (cfg.hasPower ? (s.on ? L('On', 'Ligado') : L('Off', 'Desligado')) : L('Remote', 'Controle'));
      on = cfg.hasPower ? s.on : true; color = '#6ea8ff';
    } else {
      const cfg = store.acCfg.get(hit.id);
      const s = state.acs[hit.id];
      const modes = MODE_LABEL();
      name = cfg.name; status = s.on ? `${s.idle ? L('Idle', 'Espera') : modes[s.mode]} ${s.target}°` : L('Off', 'Desligado'); on = s.on && !s.idle; color = MODE_COLORS[s.mode];
    }
    tooltip.replaceChildren(h('i.dot'), name, h('span', status));
    tooltip.classList.toggle('on', on);
    tooltip.style.setProperty('--dot', color);
    tooltip.style.left = `${clamp(hit.x, 70, card.clientWidth - 70)}px`;
    tooltip.style.top = `${Math.max(64, hit.y)}px`;
    tooltip.classList.add('show');
  }

  /* ---------- derived state ---------- */

  function mood() {
    if (ui.sheet?.kind === 'ac') {
      const a = state.acs[ui.sheet.id];
      if (!a.on) return NAVY.clone().multiplyScalar(0.8);
      if (a.mode === 'cool' || a.mode === 'heat' || a.mode === 'auto') return acTemperatureColor(a.target, store.acCfg.get(ui.sheet.id));
      return new THREE.Color(MODE_COLORS[a.mode]).multiplyScalar(0.38);
    }
    if (ui.sheet?.kind === 'fan') {
      return state.fans[ui.sheet.id]?.on ? new THREE.Color('#134e59') : NAVY.clone().multiplyScalar(0.85);
    }
    if (ui.sheet?.kind === 'remote') {
      return new THREE.Color('#1a3366');
    }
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
    sum.multiplyScalar(0.42 / weight);
    return NAVY.clone().lerp(sum, clamp(weight / 3.5, 0.25, 0.8));
  }

  function update() {
    const lights = Object.values(state.lights);
    const onCount = lights.filter((l) => l.on).length;
    const acsOn = Object.values(state.acs).filter((a) => a.on);
    const fansOn = Object.values(state.fans).filter((f) => f.on);
    const anyOn = onCount > 0 || acsOn.length > 0 || fansOn.length > 0;

    homeSub.replaceChildren(
      h('span.live', { style: anyOn ? {} : { background: 'rgba(255,255,255,.25)', boxShadow: 'none' } }),
      h('b', onCount ? L(`${onCount} of ${lights.length}`, `${onCount} de ${lights.length}`) : L('No', 'Sem')),
      L(' lights on', ' luzes acesas'),
      acsOn.length ? ` · AC ${acsOn[0].target}°` : '',
      fansOn.length ? ` · ${L('Fan', 'Vent.')} ${fansOn[0].speed}` : '');
    power.classList.toggle('on', anyOn);

    for (const [id, b] of sceneButtons) b.classList.toggle('active', state.scene === id);

    for (const [id, { b, count }] of roomButtons) {
      b.classList.toggle('active', ui.room === id);
      const n = config.lights.filter((l) => (id === 'all' || l.room === id) && state.lights[l.id].on).length;
      count.textContent = n;
      count.classList.toggle('zero', n === 0 || id === 'all');
    }

    const scoped = config.lights.filter(inScope);
    const scopedOn = scoped.filter((l) => state.lights[l.id].on).length;
    listTitle.replaceChildren(
      h('b', ui.room === 'all' ? L('Whole home', 'Casa toda') : roomName.get(ui.room)),
      L(` · ${scopedOn} of ${scoped.length} on`, ` · ${scopedOn} de ${scoped.length} acesas`),
    );

    for (const t of tiles.values()) t.update();
    sheetView?.update();
    const m = css(mood());
    card.style.setProperty('--mood', m);
  }

  store.on(() => update());
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !closeSheet()) onMenu(null, 'escape');
  });

  layoutTiles();
  update();

  return {
    get canvas() { return canvas; },
    resetCanvas() {
      const next = h('canvas', { tabindex: -1 });
      canvas.replaceWith(next);
      canvas = next;
      return canvas;
    },
    markReady() { card.classList.remove('booting'); },
    card,
    attach(w) { world = w; if (w) card.classList.remove('booting'); },
    showTooltip,
    openSheet,
    closeSheet,
    selectRoom,
    toggleLight,
    get room() { return ui.room; },
    setNotch(x) { card.style.setProperty('--notch-x', `${x}px`); },
    setAgentLive(live) { aiBadge.hidden = !live; },
    /** `ai`: something an AI assistant did (who, what), instead of an error. */
    toast: showToast,
    anchorMenu: clip,
  };
}
