// The Settings window: everything about House Control in one place, laid out like Windows'
// own Settings — the sections on the left, cards of settings on the right. The native side
// owns every value; this page shows them and asks for changes.
import './settings.css';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { isNative, post, call, incoming } from '../bridge.js';
import { L, setLang } from '../i18n.js';

const PANES = () => [
  { id: 'general', name: L('General', 'Geral'), icon: 'settings' },
  { id: 'performance', name: L('Performance', 'Desempenho'), icon: 'gauge' },
  { id: 'island', name: L('Island', 'Ilha'), icon: 'box' },
  { id: 'widget', name: L('Desktop widget', 'Widget da área de trabalho'), icon: 'laptop' },
  { id: 'home', name: L('Home', 'Casa'), icon: 'home' },
  { id: 'connections', name: L('Connections', 'Conexões'), icon: 'link' },
  { id: 'iphone', name: L('Phone', 'Celular'), icon: 'phone' },
  { id: 'ai', name: L('AI Access', 'Acesso de IA'), icon: 'sparkles' },
  { id: 'shortcuts', name: L('Getting around', 'Atalhos e uso'), icon: 'key' },
  { id: 'about', name: L('About', 'Sobre'), icon: 'book' },
];

const SERVICES = () => [
  { id: 'smartlife', name: 'Smart Life', tint: '#ff8a3d', icon: 'plug', off: L('Not signed in', 'Não conectado'), on: () => L('Signed in', 'Conectado') },
  { id: 'homeassistant', name: 'Home Assistant', tint: '#41bdf5', icon: 'homeassistant', off: L('Not connected', 'Não conectado'), on: (i) => i.name || L('Connected', 'Conectado') },
  { id: 'hue', name: 'Philips Hue', tint: '#8f7bff', icon: 'bridge', off: L('Not paired', 'Não pareado'), on: (i) => i.name || L('Connected', 'Conectado') },
];

export function bootSettings(root) {
  const boot = window.__HOUSE_BOOT__ || {};
  let state = boot.settings || sample();
  if (state.resolvedLanguage) setLang(state.resolvedLanguage);
  let pane = boot.pane || new URLSearchParams(location.search).get('pane') || 'general';
  if (!PANES().some((p) => p.id === pane)) pane = 'general';

  const nav = h('nav.s-nav');
  const content = h('main.s-content');
  const brandVersion = h('small');
  root.replaceChildren(h('div.s-app', h('aside.s-side',
    h('div.s-brand', h('span.s-logo', h('img', { src: './icon.png', alt: 'SmartHouse3D' })), h('div', h('b', 'SmartHouse3D'), brandVersion)),
    nav), content));

  const set = (key, value) => {
    if (isNative) post('settings.set', { key, value });
    else {
      const extra = key === 'language' ? { resolvedLanguage: value === 'auto' ? undefined : value } : {};
      state = { ...state, [key]: value, ...extra };
      if (key === 'language') setLang(value);
      render();
    }
  };

  incoming.settingsChanged = (next) => {
    state = next;
    if (next.resolvedLanguage) setLang(next.resolvedLanguage);
    render();
  };
  incoming.showPane = (id) => { if (PANES().some((p) => p.id === id)) { pane = id; render(); } };

  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !recording) window.close?.();
  });

  /* ---------- building blocks ---------- */

  function toggle(on, onChange, label) {
    const el = h('button.s-toggle', { role: 'switch', 'aria-checked': String(Boolean(on)), 'aria-label': label,
      onclick: () => onChange(!on) }, h('i'));
    el.classList.toggle('on', Boolean(on));
    return h('div.s-toggle-wrap', h('span.s-toggle-text', on ? L('On', 'Ligado') : L('Off', 'Desligado')), el);
  }

  function choice(value, options, onChange, label, allowReselect = false) {
    return h('div.s-segmented', { role: 'radiogroup', 'aria-label': label },
      options.map(([id, text]) => h(`button${id === value ? '.on' : ''}`, {
        role: 'radio', 'aria-checked': String(id === value), onclick: () => (allowReselect || id !== value) && onChange(id),
      }, text)));
  }

  function select(value, options, onChange, label) {
    const el = h('select.s-select', { 'aria-label': label, onchange: (e) => onChange(e.target.value) },
      options.map(([id, text]) => h('option', { value: id, selected: id === value }, text)));
    return el;
  }

  function range(value, min, max, step, onChange, label) {
    const out = h('span.s-range-value', `${value}%`);
    const input = h('input.s-range', { type: 'range', min, max, step, value, 'aria-label': label });
    input.addEventListener('input', () => { out.textContent = `${input.value}%`; });
    input.addEventListener('change', () => onChange(Number(input.value)));
    return h('div.s-inline', input, out);
  }

  function row(iconName, title, detail, control, extra) {
    return h('div.s-row', iconName ? h('span.s-row-icon', icon(iconName, 18)) : null,
      h('div.s-row-text', h('div.s-row-title', title), detail ? h('div.s-row-detail', detail) : null),
      control ? h('div.s-row-control', control) : null, extra);
  }

  function group(...rows) { return h('section.s-group', rows); }
  function button(text, onclick, primary = false) { return h(`button.s-btn${primary ? '.primary' : ''}`, { onclick }, text); }
  function linkButton(text, onclick) { return h('button.s-link', { onclick }, text, icon('external', 14, 2)); }

  /* ---------- panes ---------- */

  function general() {
    const startup = state.startWithWindows;
    return [
      group(
        row('globe', L('Language', 'Idioma'),
          L('Choose the interface language for the panel, editor, settings and tray menu.', 'Escolha o idioma do painel, editor, configurações e menu da bandeja.'),
          select(state.language || 'auto', [
            ['auto', L('Auto (Windows)', 'Automático (Windows)')],
            ['pt-BR', 'Português (Brasil)'],
            ['en', 'English'],
          ], (v) => set('language', v), L('Language', 'Idioma'))),
        row('power', L('Start with Windows', 'Iniciar com o Windows'), startup === 'disabled'
          ? L('Switched off in Task Manager → Startup apps. Turn it on here to allow it again.', 'Desativado no Gerenciador de Tarefas → Aplicativos de inicialização. Ative aqui para permitir novamente.')
          : L('SmartHouse3D waits in the tray from the moment you sign in.', 'O SmartHouse3D fica pronto na bandeja assim que você faz login.'),
        toggle(startup === 'on', (on) => set('startWithWindows', on), L('Start with Windows', 'Iniciar com o Windows'))),
        row('key', L('Keyboard shortcut', 'Atalho de teclado'), state.hotkeyProblem || L('Opens and closes the panel from anywhere.', 'Abre e fecha o painel de qualquer lugar.'),
          h('div.s-inline', hotkeyButton(), toggle(state.hotkeyEnabled, (on) => set('hotkeyEnabled', on), L('Keyboard shortcut', 'Atalho de teclado')))),
        row('bulb', L('Count lights in the tray icon', 'Contar luzes no ícone da bandeja'),
          L('A small badge on the house says how many lights are on.', 'Um selo na casinha indica quantas luzes estão acesas.'),
          toggle(state.trayBadge, (on) => set('trayBadge', on), L('Count lights in the tray icon', 'Contar luzes no ícone da bandeja'))),
      ),
      h('h3.s-sub', L('From the taskbar', 'Na barra de tarefas')),
      group(
        row('home', L('Pin SmartHouse3D to the taskbar', 'Fixar SmartHouse3D na barra de tarefas'),
          L('Right-click its icon in Start → Pin to taskbar. A click on the pinned button opens the panel right above it; a right-click lists your scenes and All lights off.',
            'Clique com o botão direito no ícone no Menu Iniciar → Fixar na barra de tarefas. Um clique abre o painel logo acima; o botão direito mostra suas cenas e Desligar todas as luzes.')),
        row('list', L('Tray icon', 'Ícone da bandeja'),
          L('Click it to open the panel, right-click it for scenes, the island, the widget and more. Drag it out of the overflow corner (˄) onto the taskbar to keep it in sight.',
            'Clique para abrir o painel ou com o botão direito para cenas, ilha, widget e configurações. Arraste-o da seta (˄) para mantê-lo sempre visível.')),
      ),
    ];
  }

  let recording = false;
  function hotkeyButton() {
    const el = h('button.s-key', { title: L('Click, then press the new shortcut', 'Clique e pressione o novo atalho') },
      recording ? L('Press keys…', 'Pressione as teclas…') : state.hotkeyText);
    el.classList.toggle('recording', recording);
    el.onclick = () => { recording = true; render(); };
    return el;
  }

  window.addEventListener('keydown', async (ev) => {
    if (!recording) return;
    ev.preventDefault();
    if (ev.key === 'Escape') { recording = false; render(); return; }
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(ev.key)) return;
    const modifiers = (ev.altKey ? 1 : 0) | (ev.ctrlKey ? 2 : 0) | (ev.shiftKey ? 4 : 0) | (ev.metaKey ? 8 : 0);
    const key = ev.keyCode;
    recording = false;
    if (!isNative) { state = { ...state, hotkeyText: describeKeys(ev) }; render(); return; }
    try {
      await call('settings.hotkey', { modifiers, key });
    } catch (e) {
      state = { ...state, hotkeyProblem: e.message };
      render();
    }
  });

  function performance() {
    return [
      h('p.s-lead', L(
        'Tune RAM, CPU and GPU/VRAM usage so SmartHouse3D stays always ready in the tray without impacting games or heavy workloads.',
        'Ajuste o uso de RAM, CPU e GPU/VRAM para manter o SmartHouse3D sempre disponível na bandeja sem impactar jogos ou tarefas pesadas.',
      )),
      group(
        row('gauge', L('3D graphics quality', 'Qualidade gráfica 3D'),
          L('Balanced cuts ~65% of 3D VRAM with nearly identical visuals. Low disables bloom & MSAA for minimum GPU footprint.',
            'Equilibrada reduz ~65% da VRAM 3D com visual quase idêntico. Baixa desativa bloom e MSAA para uso mínimo de GPU.'),
          choice(state.perfQuality || 'balanced', [
            ['low', L('Low', 'Baixa')],
            ['balanced', L('Balanced', 'Equilibrada')],
            ['high', L('High', 'Alta')],
          ], (v) => set('perfQuality', v), L('3D graphics quality', 'Qualidade gráfica 3D'))),
        row('activity', L('3D animation frame cap', 'Limite de FPS das animações 3D'),
          L('Caps fan spin, AC airflow and camera transitions so the GPU never renders at 144+ FPS unnecessarily.',
            'Limita o giro do ventilador, ar do AC e transições para a GPU nunca renderizar a 144+ FPS à toa.'),
          choice(String(state.perfMaxFps || 30), [
            ['15', '15 FPS'],
            ['30', '30 FPS'],
            ['60', '60 FPS'],
          ], (v) => set('perfMaxFps', Number(v)), L('3D animation frame cap', 'Limite de FPS das animações 3D'))),
        row('zap', L('Release 3D / VRAM when hidden', 'Liberar 3D / VRAM quando oculto'),
          L('Frees WebGL GPU memory a few seconds after closing the panel or collapsing the island, and restores it automatically on open.',
            'Libera a memória de vídeo (WebGL) poucos segundos após fechar o painel ou recolher a ilha, recriando automaticamente ao abrir.'),
          toggle(state.perfUnloadHidden3D !== false, (v) => set('perfUnloadHidden3D', v), L('Release 3D / VRAM when hidden', 'Liberar 3D / VRAM quando oculto'))),
        row('box', L('3D preview in Island & Widget', 'Modelo 3D na Ilha e no Widget'),
          L('Turn off to show only quick controls and scenes in the Island/Widget — zero 3D memory outside the main panel.',
            'Desative para mostrar apenas controles rápidos e cenas na Ilha/Widget — zero memória 3D fora do painel principal.'),
          toggle(state.perfIsland3D !== false, (v) => set('perfIsland3D', v), L('3D preview in Island & Widget', 'Modelo 3D na Ilha e no Widget'))),
        row('film', L('Game Mode (auto-pause in fullscreen)', 'Modo Jogo (pausa automática em tela cheia)'),
          L('Immediately releases hidden 3D contexts and pauses background timers whenever a fullscreen game or app is running.',
            'Libera imediatamente os contextos 3D ocultos e pausa timers em segundo plano sempre que um jogo ou app estiver em tela cheia.'),
          toggle(state.perfGameMode !== false, (v) => set('perfGameMode', v), L('Game Mode (auto-pause in fullscreen)', 'Modo Jogo (pausa automática em tela cheia)'))),
      ),
      h('p.s-note', L(
        'Tip: turning off the Island or Desktop Widget completely shuts down its background WebView process to save extra RAM.',
        'Dica: desativar a Ilha ou o Widget da área de trabalho encerra completamente o processo WebView dele, economizando RAM extra.',
      )),
    ];
  }

  function island() {
    const on = state.islandEnabled;
    const displays = state.displays || [];
    return [
      h('p.s-lead', L(
        'A small black tab hangs from the top edge of your screen. Rest the pointer on it and it opens into a live 3D model of your home, with scenes and every device one click away. When something changes elsewhere, it peeks out to say so.',
        'Uma pequena aba preta fica no topo da tela. Ao passar o mouse sobre ela, abre o modelo 3D ao vivo da sua casa com cenas e dispositivos a um clique. Quando algo muda em outro lugar, ela aparece brevemente para avisar.',
      )),
      group(row('box', L('Show the island', 'Mostrar a ilha'),
        L('It never takes the keyboard from the app you are working in, and lets every click through while it is closed.',
          'Nunca rouba o foco do teclado do app em uso e deixa cliques passarem enquanto está recolhida.'),
        toggle(on, (v) => set('islandEnabled', v), L('Show the island', 'Mostrar a ilha')))),
      h('div.s-dim', { class: on ? 's-dim' : 's-dim off' },
        group(
          row('fit', L('Position', 'Posição'),
            L('Place the island at the top-left, top-center, or top-right of the screen.',
              'Posicione a ilha no canto superior esquerdo, centralizado ou superior direito.'),
            choice(state.islandAlign || 'center', [
              ['left', L('Top left', 'Sup. esq.')],
              ['center', L('Centered', 'Centralizado')],
              ['right', L('Top right', 'Sup. dir.')],
            ], (v) => set('islandAlign', v), L('Position', 'Posição'))),
          row('fit', L('At rest', 'Em repouso'),
            L('A tab with how many lights are on, or only a thin line until the pointer comes.',
              'Uma aba indicando quantas luzes estão acesas, ou apenas uma linha fina até o mouse chegar.'),
            choice(state.islandRest, [['tab', L('Tab', 'Aba')], ['slim', L('Slim line', 'Linha fina')]], (v) => set('islandRest', v), L('At rest', 'Em repouso'))),
          row('fit', L('Width', 'Largura'),
            L('Compact is only as wide as what it shows; Wide matches a MacBook’s notch.',
              'Compacta ocupa só o espaço necessário; Larga tem a largura do notch de um MacBook.'),
            choice(state.islandWidth || 'compact', [['compact', L('Compact', 'Compacta')], ['medium', L('Medium', 'Média')], ['wide', L('Wide', 'Larga')]], (v) => set('islandWidth', v), L('Width', 'Largura'))),
          row('dim', L('Opacity', 'Opacidade'),
            L('How solid its black is while it rests or peeks, so you can see what is under it.',
              'Define a transparência da aba em repouso para enxergar o que está atrás.'),
            range(state.islandOpacity ?? 80, 20, 100, 5, (v) => set('islandOpacity', v), L('Opacity', 'Opacidade'))),
          row('clock', L('Opens after', 'Tempo para abrir'),
            L('How long the pointer rests on it first, so passing by does nothing.',
              'Quanto tempo o mouse precisa ficar parado em cima antes de abrir.'),
            choice(String(delayBucket(state.islandDelay)), [['120', L('Quickly', 'Rápido')], ['220', L('Normal', 'Normal')], ['450', L('Slowly', 'Devagar')]],
              (v) => set('islandDelay', Number(v)), L('Opens after', 'Tempo para abrir'))),
          row('activity', L('Peek when something changes', 'Avisar quando algo mudar'),
            L('A lamp switched from your phone, a scene picked in the panel: it shows what happened for a moment.',
              'Se uma luz for acionada pelo celular ou por uma cena, ela mostra rapidamente a mudança.'),
            toggle(state.islandPeek, (v) => set('islandPeek', v), L('Peek when something changes', 'Avisar quando algo mudar'))),
          row('film', L('Hide while an app is full screen', 'Ocultar em tela cheia'),
            L('Steps aside for games, videos and presentations, the way notifications do.',
              'Fica oculta durante jogos, vídeos e apresentações em tela cheia.'),
            toggle(state.islandHideInFullscreen, (v) => set('islandHideInFullscreen', v), L('Hide while an app is full screen', 'Ocultar em tela cheia'))),
          displays.length > 1
            ? row('laptop', L('Display', 'Monitor'), L('Which screen it lives on.', 'Em qual tela a ilha aparece.'),
                select(state.islandDisplay, displays.map((d) => [d.id, d.name]), (v) => set('islandDisplay', v), L('Display', 'Monitor')))
            : null,
        )),
    ];
  }

  function delayBucket(ms) { return ms <= 160 ? 120 : ms <= 320 ? 220 : 450; }

  function widget() {
    const on = state.widgetEnabled;
    const align = state.widgetAlign || 'top-right';
    return [
      h('p.s-lead', L(
        'Your home on the desktop, under every window: the 3D model, the scenes and the devices, live. Drag it by its title to put it where you like.',
        'Sua casa na área de trabalho, atrás das janelas: modelo 3D, cenas e dispositivos ao vivo. Arraste pelo título para posicionar onde preferir.',
      )),
      group(
        row('laptop', L('Show on the desktop', 'Mostrar na área de trabalho'), null, toggle(on, (v) => set('widgetEnabled', v), L('Show on the desktop', 'Mostrar na área de trabalho'))),
        row('fit', L('Position', 'Posição'),
          L('Snap the widget to the top-left, top-center, top-right, or center of the main display.',
            'Posicione no canto superior esquerdo, superior central, superior direito ou centralizado na tela.'),
          choice(align, [
            ['top-left', L('Top left', 'Sup. esq.')],
            ['top-center', L('Top center', 'Sup. centro')],
            ['top-right', L('Top right', 'Sup. dir.')],
            ['center', L('Center', 'Centro')],
          ], (v) => set('widgetAlign', v), L('Position', 'Posição'), true)),
        row('shield', L('Lock its position', 'Travar posição'),
          L('It stays where it is, and its title no longer moves it.', 'Mantém o widget fixo sem mover ao arrastar o título.'),
          toggle(state.widgetLocked, (v) => set('widgetLocked', v), L('Lock its position', 'Travar posição'))),
        row('rotate', L('Re-align widget', 'Realinhar widget'),
          L('Returns the widget to the selected alignment if you moved it manually.', 'Retorna o widget para o alinhamento selecionado caso tenha arrastado manualmente.'),
          button(L('Reset position', 'Redefinir posição'), () => post('settings.resetWidget'))),
      ),
    ];
  }

  function home() {
    const plans = state.plans || [];
    return [
      group(
        row('map', L('Floor plan', 'Planta da casa'),
          L('Your own home, or one of the two demo plans to try things with.', 'Sua própria casa ou uma das duas plantas de demonstração.'),
          select(state.activePlan, plans.map((p) => [p.id, p.name]), (v) => set('plan', v), L('Floor plan', 'Planta da casa'))),
        row('home', L('Edit home', 'Editar casa'),
          L('Draw rooms, add furniture, place lamps, ACs, fans and IR/RF remotes, and link real devices.',
            'Desenhe cômodos, adicione móveis, luzes, ar-condicionado, ventiladores e controles IR/RF.'),
          button(L('Open editor', 'Abrir editor'), () => post('openEditor'), true)),
        row('folder', L('Load a floor plan', 'Carregar planta'),
          L('Use a plan file someone shared, or one you wrote by hand.', 'Importe um arquivo JSON de planta salvo anteriormente.'),
          button(L('Choose file…', 'Escolher arquivo…'), () => post('loadPlan'))),
        row('list', L('Plan file', 'Arquivo da planta'),
          L('Where your plan is kept.', 'Onde sua planta fica salva no PC.'),
          button(L('Show in Explorer', 'Mostrar no Explorer'), () => post('revealPlan'))),
        row('activity', L('Device log', 'Log de dispositivos'),
          L('What was sent to real devices and what they answered. The first place to look when a device does not react.',
            'Registro dos comandos enviados aos dispositivos e suas respostas.'),
          button(L('Show in Explorer', 'Mostrar no Explorer'), () => post('revealLog'))),
      ),
    ];
  }

  function connections() {
    const services = state.services || {};
    return [
      h('p.s-lead', L(
        'Connect the platforms your devices live on, then link each device of the plan in the editor.',
        'Conecte as plataformas onde seus dispositivos estão e vincule cada item da planta no editor.',
      )),
      group(...SERVICES().map((s) => {
        const info = services[s.id] || {};
        const connected = Boolean(info.connected);
        return row(null, h('span.s-service', h('span.s-service-icon', { style: { background: s.tint } }, icon(s.icon, 16, 2)), s.name),
          h('span', { class: connected ? 's-ok' : '' }, connected ? s.on(info) : s.off),
          button(connected ? L('Manage…', 'Gerenciar…') : L('Connect…', 'Conectar…'), () => post('openEditor', { section: `service:${s.id}` }), !connected));
      })),
      h('p.s-note', L(
        'Smart Life is reached through Tuya\'s cloud; Home Assistant and Hue work on your own network. Sign-ins stay on this PC, encrypted for your Windows account.',
        'Smart Life conecta pela nuvem Tuya; Home Assistant e Hue funcionam na sua rede local. Credenciais ficam salvas apenas neste PC, criptografadas para sua conta Windows.',
      )),
    ];
  }

  function iphone() {
    const phones = state.phones || [];
    return [
      h('p.s-lead', L(
        'Pair the House Control app for Android or iPhone with this PC and your floor plan, device links and Home Assistant and Hue connections stay the same on both, whichever one you edit.',
        'Pareie o app House Control (Android/iPhone) com este PC para sincronizar planta, vínculos de dispositivos e conexões Home Assistant e Hue.',
      )),
      group(
        row('phone', L('Pair Phone', 'Parear celular'), state.paired
          ? (phones.length ? L(`Connected: ${phones.join(', ')}`, `Conectado: ${phones.join(', ')}`)
            : L('Paired. A phone connects while House Control is open on it, on the same Wi-Fi.', 'Pareado. O celular conecta automaticamente quando o app está aberto no mesmo Wi-Fi.'))
          : L('Show a QR code to scan with the phone app: Settings → Pair with Mac or PC.', 'Mostra um QR Code para escanear pelo app no celular: Configurações → Parear com Mac ou PC.'),
        button(state.paired ? L('Show code…', 'Mostrar código…') : L('Pair…', 'Parear…'), () => post('pairPhone'), !state.paired)),
        row('laptop', L('Name on the network', 'Nome na rede'),
          L('What the phone shows for this PC: its Windows device name.', 'Nome exibido no celular para este computador.'),
          h('span.s-muted', state.computerName || '')),
      ),
      h('p.s-note', L(
        'Both devices talk directly on your local network, encrypted with the key in the QR code; nothing goes through a server.',
        'Os dispositivos se comunicam diretamente pela rede local, criptografados pela chave do QR Code, sem passar por servidor externo.',
      )),
    ];
  }

  function ai() {
    return [
      h('p.s-lead', L(
        'Give ChatGPT, Claude or any AI assistant a private link — or connect it over MCP — and it can run your lights and air conditioners, and rebuild rooms in the 3D model from your photos. Served by this PC; Stop ends it.',
        'Dê ao ChatGPT, Claude ou qualquer assistente de IA um link privado — ou conecte via MCP — para controlar seus dispositivos e editar cômodos a partir de fotos. Hospedado no seu PC; clicar em Parar encerra na hora.',
      )),
      group(row('sparkles', L('AI Access', 'Acesso de IA'),
        state.aiLive ? L('Live: an assistant can use the link now.', 'Ativo: um assistente pode usar o link agora.') : L('Off', 'Desligado'),
        h('div.s-inline',
          state.aiLive ? button(L('Stop', 'Parar'), () => post('stopAgent')) : null,
          button(state.aiLive ? L('Open…', 'Abrir…') : L('Set up…', 'Configurar…'), () => post('openAgent'), !state.aiLive)))),
    ];
  }

  function shortcuts() {
    const rows = [
      [state.hotkeyText, L('Open or close the panel, from anywhere', 'Abrir ou fechar o painel de qualquer lugar')],
      [L('Click the tray icon', 'Clicar no ícone da bandeja'), L('Open or close the panel', 'Abrir ou fechar o painel')],
      [L('Right-click the tray icon', 'Botão direito no ícone da bandeja'), L('Scenes, all lights, the island, the widget, Settings', 'Cenas, luzes, ilha, widget e Configurações')],
      [L('Right-click the taskbar button', 'Botão direito na barra de tarefas'), L('Scenes and the everyday commands (once pinned)', 'Cenas e atalhos rápidos (quando fixado)')],
      [L('Click a lamp in 3D, or its tile', 'Clicar em uma luz no 3D ou card'), L('Switch it on or off', 'Ligar ou desligar')],
      [L('Drag sideways across a light tile', 'Arrastar lateralmente um card de luz'), L('Dim it', 'Ajustar o brilho')],
      [L('Click an AC, fan or remote', 'Clicar em AC, ventilador ou controle'), L('Full remote controls, speed and tracking', 'Controle completo, velocidades e níveis')],
      [L('Click a room', 'Clicar em um cômodo'), L('Zoom in on it and list only its devices', 'Focar no cômodo e filtrar seus dispositivos')],
      [L('Drag the 3D view / scroll over it', 'Arrastar o 3D / rolar o mouse'), L('Rotate / zoom', 'Girar / dar zoom')],
      ['Esc', L('Back, then close', 'Voltar e depois fechar')],
      ['Ctrl+,', L('Settings', 'Configurações')],
      ['Ctrl+Z / Ctrl+Y, Ctrl+S', L('Undo / redo and save in the editor', 'Desfazer / refazer e salvar no editor')],
    ];
    return [group(...rows.map(([keys, what]) => h('div.s-row.s-keyrow', h('kbd', keys), h('span', what))))];
  }

  function about() {
    return [
      h('div.s-about', h('span.s-logo.big', h('img', { src: './icon.png', alt: 'SmartHouse3D' })),
        h('div', h('h2', 'SmartHouse3D'), h('p', L(`Version ${state.version} for Windows`, `Versão ${state.version} para Windows`)),
          h('p.s-muted', L(
            'Control your smart home from a live 3D model in the Windows system tray — supporting Wi-Fi, IR/RF & DIY devices.',
            'Controle sua casa inteligente por um modelo 3D ao vivo na bandeja do Windows — com suporte a dispositivos Wi-Fi, IR/RF e DIY.',
          )))),
      group(
        row('book', L('Source code', 'Código-fonte'), L('Open source under the MIT license.', 'Código aberto sob licença MIT.'),
          linkButton('GitHub', () => post('openLink', { url: 'https://github.com/rafael-lannes/SmartHouse3D' }))),
        row('alert', L('Report a problem', 'Reportar um problema'), L('Bugs and ideas are welcome.', 'Relatos de bugs e sugestões são bem-vindos.'),
          linkButton('Issues', () => post('openLink', { url: 'https://github.com/rafael-lannes/SmartHouse3D/issues' }))),
        row('home', L('Original upstream project', 'Projeto original (upstream)'),
          L('Extended fork of 0xProbabillity/house-control-windows (MIT).', 'Fork estendido de 0xProbabillity/house-control-windows (MIT).'),
          linkButton('GitHub', () => post('openLink', { url: 'https://github.com/0xProbabillity/house-control-windows' }))),
        row('folder', L('Your data', 'Seus dados'), state.dataDirectory || '%APPDATA%\\HouseControl', null),
      ),
      h('p.s-note', L(
        'SmartHouse3D by Rafael Lannes, forked from House Control by 0xProbability (MIT License). Not affiliated with Tuya, Smart Life, Home Assistant or Signify (Philips Hue).',
        'SmartHouse3D por Rafael Lannes, fork de House Control por 0xProbability (Licença MIT). Não afiliado à Tuya, Smart Life, Home Assistant ou Signify (Philips Hue).',
      )),
    ];
  }

  const BUILD = { general, performance, island, widget, home, connections, iphone, ai, shortcuts, about };

  function render() {
    brandVersion.textContent = L(`Version ${state.version}`, `Versão ${state.version}`);
    const panes = PANES();
    nav.replaceChildren(...panes.map((p) => h(`button.s-nav-item${p.id === pane ? '.on' : ''}`, {
      onclick: () => { pane = p.id; render(); content.scrollTop = 0; },
      'aria-current': p.id === pane ? 'page' : null,
    }, icon(p.icon, 17), h('span', p.name))));
    const current = panes.find((p) => p.id === pane) || panes[0];
    content.replaceChildren(h('h1', current.name), ...BUILD[pane]());
  }

  render();
  post('ready');
}

function describeKeys(ev) {
  return [ev.ctrlKey && 'Ctrl', ev.altKey && 'Alt', ev.shiftKey && 'Shift', ev.metaKey && 'Win', ev.key.length === 1 ? ev.key.toUpperCase() : ev.key]
    .filter(Boolean).join('+');
}

function sample() {
  return {
    version: '1.1.5', language: 'auto', resolvedLanguage: 'pt-BR',
    perfQuality: 'balanced', perfMaxFps: 30, perfUnloadHidden3D: true, perfIsland3D: true, perfGameMode: true,
    startWithWindows: 'on', hotkeyEnabled: true, hotkeyText: 'Ctrl+Alt+H', hotkeyProblem: '', trayBadge: true,
    islandEnabled: true, islandRest: 'tab', islandWidth: 'compact', islandOpacity: 80, islandDelay: 220, islandPeek: true, islandHideInFullscreen: true, islandDisplay: '',
    displays: [{ id: '', name: 'Display 1 (main) · 1920×1080' }, { id: 'B', name: 'Display 2 · 2560×1080' }],
    widgetEnabled: false, widgetLocked: false,
    plans: [{ id: 'home', name: 'Demo · Apartment' }, { id: 'studio', name: 'Demo · Studio' }], activePlan: 'home',
    services: { smartlife: { connected: false }, homeassistant: { connected: true, name: 'Home' }, hue: { connected: false } },
    paired: true, phones: ['iPhone'], computerName: 'DESKTOP-PC', aiLive: false, dataDirectory: '%APPDATA%\\HouseControl',
  };
}
