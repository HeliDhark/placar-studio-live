(function () {
  'use strict';

  // Cenas do OBS: lista em cartões com a cena principal; o editor detalhado continua no núcleo.
  const control = window.PlacarControl;
  const rules = window.PlacarRules;
  const { visualItems, gameItems } = window.Placar;
  const { $, $$ } = control;
  const MAX_LIVE_THUMBNAILS = 4;
  const moduleLabels = { scoreboard: 'Placar', lineup: 'Escalação', background: 'Background' };
  const thumbnailsOn = new Set();
  let lastListToken = '';

  const state = () => control.getState();

  // ---- Editor de cada cena: módulos, posição, background e chat ----
  const { queuePatch, patchPath, toast, activeGame, activeVisual, patchActiveVisual, cloneVisualItems, clone, deepMerge, inputValue, resizePreview, safeObject, displayImage } = control;
  const { fileToDataUrl, resolveVisual, readPath } = window.Placar;
  const defaultChatUrl = 'https://botrix.live/widgets/chat/?bid=SVP4I0OtKcIpXTtXgkw1Tw&bots=true&emojis=true&hideCommands=false&hideMessages=true&hideMessagesSeconds=200&widgetSize=20&trovo=false&twitch=false&youtube=false&kick=true&platformIcon=false&theme=carbon&ignoredUsers=&streamTogether=true&cheer=true&pointsReward=false&animation=slideIn&showTimestamp=false&shadowThickness=1';
  let lastVisualOptionsToken = '';
  let activeScenePanel = 'scoreboard';
  function scoreboardModule(visual = activeVisual()) {
    return visual && visual.modules && visual.modules.scoreboard ? visual.modules.scoreboard : {};
  }

  function lineupModule(visual = activeVisual()) {
    return visual && visual.modules && visual.modules.lineup ? visual.modules.lineup : {};
  }

  function backgroundModule(visual = activeVisual()) {
    return visual && visual.modules && visual.modules.background ? visual.modules.background : {};
  }

  function ensureBackgroundModule(visual) {
    if (!visual.modules) visual.modules = {};
    if (!visual.modules.background) visual.modules.background = freshBackgroundModule(activeGame().id);
    return visual.modules.background;
  }

  function freshBackgroundModule(gameId = 'game_1') {
    return {
      enabled: false, gameId, followScoreboardGame: true,
      image: 'assets/background-default.png', imageFit: 'cover', brightness: 1,
      showBars: true, useTeamColors: true, homeColor: '#ef0800', awayColor: '#2000c7', barTextColor: '#ffffff',
      barHeight: 60, barTextSize: 46, barGap: 58,
      showChat: true, chatUrl: defaultChatUrl, chatX: 1146, chatY: 504, chatWidth: 746, chatHeight: 480,
      chatScale: 1, chatOpacity: 1, chatTitle: 'CHAT', showChatTitle: true,
      chatFrameColor: '#000000', chatSurfaceColor: '#ffffff', chatTextColor: '#ffffff', chatRadius: 17, chatPadding: 18
    };
  }

  function formatVisualOutput(field, value) {
    const number = Number(value || 0);
    const formatted = Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return `${formatted}×`;
  }

  function formatBackgroundOutput(field, value) {
    const number = Number(value || 0);
    const formatted = Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    if (['brightness', 'chatScale'].includes(field)) return `${formatted}×`;
    if (field === 'chatOpacity') return `${Math.round(number * 100)}%`;
    return `${formatted}px`;
  }

  function renderVisuals() {
    if (!state()) return;
    const items = visualItems(state());
    const visual = activeVisual();
    const module = scoreboardModule(visual);
    // Modelo único (10/12): o placar vem da barra lateral, igual para todas as cenas.
    const boardTemplate = window.PlacarBoardModel ? window.PlacarBoardModel.boardModel(state()) : module.template;
    const lineup = lineupModule(visual);
    const background = backgroundModule(visual);
    const select = $('#visualSelect');
    const token = items.map(item => `${item.id}:${item.name}`).join('|');
    if (token !== lastVisualOptionsToken) {
      select.textContent = '';
      items.forEach(item => {
        const option = document.createElement('option');
        option.value = item.id;
        option.textContent = item.name;
        select.appendChild(option);
      });
      lastVisualOptionsToken = token;
    }
    select.value = visual.id;
    if (document.activeElement !== $('#visualName')) $('#visualName').value = visual.name || '';
    $('#visualScoreboardEnabled').checked = module.enabled !== false && !((visual.arts || {}).off || []).includes('placar');
    $('#visualPlayTracks').checked = visual.playTracks === true;
    $('#visualLineupEnabled').checked = lineup.enabled === true;
    $('#visualBackgroundEnabled').checked = background.enabled === true;
    const fixed = visual.modules && visual.modules.fixedLineup ? visual.modules.fixedLineup : {};
    $('#visualFixedEnabled').checked = fixed.enabled === true;
    $('#visualFixedSides').value = ['home', 'away'].includes(fixed.sides) ? fixed.sides : 'both';
    $('#visualFixedCenter').checked = fixed.centerScoreboard !== false;
    $$('[data-fixed-field]').forEach(input => {
      if (document.activeElement === input) return;
      const field = input.dataset.fixedField;
      input.value = String(field === 'scale' ? Number(fixed.scale) || 1 : Number(fixed[field]) || 0);
    });
    $('#visualFixedScaleOut').textContent = `${Math.round((Number(fixed.scale) || 1) * 100)}%`;
    const liveScene = visual.modules && visual.modules.liveScene ? visual.modules.liveScene : {};
    $('#liveSceneLayout').value = liveScene.layout || '';
    $('#liveSceneSportv').hidden = boardTemplate !== 'sportv';
    ['field', 'qr', 'alert', 'chat', 'stats'].forEach(part => { const box = document.querySelector(`[data-live-switch="${part}"]`); if (box) box.checked = part === 'stats' ? (liveScene.stats || {}).enabled !== false : Boolean((liveScene[part] || {}).enabled); });
    $$('[data-live-field]').forEach(input => {
      if (document.activeElement === input) return;
      const [part, key] = input.dataset.liveField.split('.');
      const value = (liveScene[part] || {})[key];
      if (value !== undefined && value !== null) input.value = String(value);
    });
    const enabledByPanel = { scoreboard: module.enabled !== false, background: background.enabled === true, lineup: lineup.enabled === true, fixed: fixed.enabled === true, live: ['field', 'qr', 'alert', 'chat'].some(part => (liveScene[part] || {}).enabled) };
    $$('[data-scene-panel]').forEach(button => button.classList.toggle('module-off', !enabledByPanel[button.dataset.scenePanel]));
    $('#visualLineupMode').value = ['home', 'away', 'both'].includes(lineup.mode) ? lineup.mode : 'home';
    // Modelo 3: "Sequência completa" ou "Quadro tático".
    $('#visualLineupPresentation').value = lineup.presentation === 'sequence' ? 'sequence' : 'board';
    $('#visualLineupShowBench').checked = lineup.showBench !== false;
    $('#visualLineupShowCoach').checked = lineup.showCoach !== false;
    const games = gameItems(state());
    const gameSelect = $('#visualGameSelect');
    const gameToken = games.map(game => `${game.id}:${game.name}`).join('|');
    if (gameSelect.dataset.token !== gameToken) {
      gameSelect.dataset.token = gameToken;
      gameSelect.textContent = '';
      games.forEach(game => {
        const option = document.createElement('option');
        option.value = game.id;
        option.textContent = game.name;
        gameSelect.appendChild(option);
      });
    }
    gameSelect.value = module.gameId || games[0].id;
    const lineupGameSelect = $('#visualLineupGameSelect');
    if (lineupGameSelect.dataset.token !== gameToken) {
      lineupGameSelect.dataset.token = gameToken;
      lineupGameSelect.textContent = '';
      games.forEach(game => {
        const option = document.createElement('option');
        option.value = game.id;
        option.textContent = game.name;
        lineupGameSelect.appendChild(option);
      });
    }
    lineupGameSelect.value = lineup.gameId || games[0].id;
    const backgroundGameSelect = $('#visualBackgroundGameSelect');
    if (backgroundGameSelect.dataset.token !== gameToken) {
      backgroundGameSelect.dataset.token = gameToken;
      backgroundGameSelect.textContent = '';
      games.forEach(game => {
        const option = document.createElement('option');
        option.value = game.id;
        option.textContent = game.name;
        backgroundGameSelect.appendChild(option);
      });
    }
    backgroundGameSelect.value = background.gameId || games[0].id;
    $('#backgroundFollowScoreboardGame').checked = background.followScoreboardGame !== false;
    $('#backgroundShowBars').checked = background.showBars !== false;
    $('#backgroundUseTeamColors').checked = background.useTeamColors !== false;
    $('#backgroundShowChat').checked = background.showChat !== false;
    $('#backgroundShowChatTitle').checked = background.showChatTitle !== false;
    if (document.activeElement !== $('#backgroundChatUrl')) $('#backgroundChatUrl').value = background.chatUrl || '';
    $('#backgroundGameField').classList.toggle('field-hidden', background.followScoreboardGame !== false);
    $('#backgroundCustomColors').classList.toggle('field-hidden', background.useTeamColors !== false);
    $('#deleteVisual').disabled = items.length <= 1;
    const linha = boardTemplate === 'linha';
    const geo = boardTemplate === 'geometrico';
    const soma = boardTemplate === 'soma';
    const sportv = boardTemplate === 'sportv';
    if (document.activeElement !== $('#visualScoreboardTemplate')) $('#visualScoreboardTemplate').value = sportv ? 'sportv' : soma ? 'soma' : geo ? 'geometrico' : linha ? 'linha' : 'tv';
    $('#visualTvOptions').classList.toggle('field-hidden', linha || geo || soma || sportv);
    $('#visualTemplateHint').textContent = sportv
      ? 'Placar do SporTV (pacote oficial, vertical 2022): no canto de cima à esquerda. Entra com as siglas, abre os nomes inteiros com o relógio por alguns segundos e volta; gol com a linha azul e a faixa roxa GOOOOL. Nome no placar mostra os nomes inteiros.'
      : soma
      ? 'Placar da Soma Esportiva (Modelo Soma): no alto e no meio. Entrada com o sinal de soma virando o ×; gol com a onda azul. Nome no placar mostra os nomes completos e o campeonato.'
      : geo
      ? 'Placar geométrico (Modelo Geométrico). Posição 0/0 e escala 1 = como na arte, no canto superior esquerdo. Nome no placar mostra os nomes completos, os escudos e o campeonato.'
      : linha
        ? 'Placar em barra única (Modelo Linha). Posição 0/0 e escala 1 = como na arte, no canto superior esquerdo. Nome no placar mostra os nomes completos dos times.'
        : 'Placar TV Globo. Posição 0/0 e escala 1 = canto superior esquerdo, como na TV.';
    $('#visualGeoStrips').hidden = !geo;
    if (!linha && !geo) renderTvOptions(module);
    $$('[data-visual-field]').forEach(input => {
      const value = module[input.dataset.visualField];
      if (document.activeElement !== input) input.value = value == null ? '' : value;
      const output = input.parentElement && input.parentElement.querySelector('output');
      if (output) output.textContent = formatVisualOutput(input.dataset.visualField, value);
    });
    $$('[data-background-field]').forEach(input => {
      const value = background[input.dataset.backgroundField];
      if (document.activeElement !== input) input.value = value == null ? '' : value;
      const output = input.parentElement && input.parentElement.querySelector('output');
      if (output) output.textContent = formatBackgroundOutput(input.dataset.backgroundField, value);
    });
    const url = control.activeOverlayUrl();
    $('#visualUrl').textContent = url;
    $('#previewVisualName').textContent = visual.name || 'Cena do OBS';
    const frame = $('#visualPreviewFrame');
    // Cada prévia consulta o servidor 4 vezes por segundo: só fica carregada com Cenas do OBS aberta.
    if (document.body.dataset.activePage !== 'scenes') {
      if (frame.getAttribute('src')) frame.removeAttribute('src');
      frame.dataset.visualId = '';
    } else if (frame.dataset.visualId !== visual.id) {
      frame.dataset.visualId = visual.id;
      frame.src = `overlay.html?preview=1&visual=${encodeURIComponent(visual.id)}`;
    }
  }

  // piece: dentro da Cena live, só a peça do lápis clicado (campo, chat, QR, alerta ou a montagem).
  let activePiece = '';
  function setScenePanel(name, asked = null) {
    const piece = name !== 'live' ? '' : asked === null ? activePiece || 'field' : asked || 'field';
    activePiece = piece;
    if (!['scoreboard', 'lineup', 'fixed', 'live', 'background'].includes(name)) name = 'scoreboard';
    activeScenePanel = name;
    $$('[data-scene-panel]').forEach(button => button.classList.toggle('active', button.dataset.scenePanel === name && (name !== 'live' || button.dataset.scenePiece === piece)));
    $$('.scenes-right [data-piece]').forEach(card => { card.hidden = name === 'live' && card.dataset.piece !== piece; });
    $$('[data-scene-panel-content]').forEach(panel => panel.classList.toggle('active', panel.dataset.scenePanelContent === name));
    requestAnimationFrame(resizePreview);
  }


  function bindEditor() {
    $$('[data-scene-panel]').forEach(button => button.addEventListener('click', () => setScenePanel(button.dataset.scenePanel, button.dataset.scenePiece || '')));
    $('#visualSelect').addEventListener('change', event => queuePatch({ visuals: { activeId: event.target.value } }));
    $('#visualName').addEventListener('input', event => patchActiveVisual(visual => {
      visual.name = String(event.target.value || '').slice(0, 60);
    }, 120));
    $('#visualScoreboardEnabled').addEventListener('change', event => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.scoreboard) visual.modules.scoreboard = {};
      // Desligar tira só o placar da tela (as artes continuam); ligar vale também para a cena antiga com o módulo desligado.
      const off = ((visual.arts || {}).off || []).filter(id => id !== 'placar');
      visual.arts = { cover: true, ...(visual.arts || {}), off: event.target.checked ? off : [...off, 'placar'] };
      if (event.target.checked) visual.modules.scoreboard.enabled = true;
    }));
    // Trilhas de gol: só as cenas com a chave ligada tocam no OBS (duas cenas abertas não tocam em dobro).
    $('#visualPlayTracks').addEventListener('change', event => patchActiveVisual(visual => { visual.playTracks = event.target.checked; }));
    $('#visualLineupEnabled').addEventListener('change', event => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.lineup) visual.modules.lineup = {};
      visual.modules.lineup.enabled = event.target.checked;
      if (event.target.checked) visual.modules.lineup.playId = Date.now();
    }));
    $('#visualLineupEnabled').addEventListener('focus', () => setScenePanel('lineup'));
    // Escalação fixa: liga/desliga, lados, centralizar o placar e posição dos painéis.
    const patchFixed = change => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      visual.modules.fixedLineup = { enabled: false, sides: 'both', x: 0, y: 0, scale: 1, centerScoreboard: true, ...(visual.modules.fixedLineup || {}) };
      change(visual.modules.fixedLineup);
    });
    $('#visualFixedEnabled').addEventListener('change', event => patchFixed(fixed => { fixed.enabled = event.target.checked; }));
    $('#visualFixedEnabled').addEventListener('focus', () => setScenePanel('fixed'));
    $('#visualFixedSides').addEventListener('change', event => patchFixed(fixed => { fixed.sides = event.target.value; }));
    $('#visualFixedCenter').addEventListener('change', event => patchFixed(fixed => { fixed.centerScoreboard = event.target.checked; }));
    $$('[data-fixed-field]').forEach(input => input.addEventListener('input', () => patchFixed(fixed => {
      const value = Number(input.value);
      fixed[input.dataset.fixedField] = Number.isFinite(value) ? value : 0;
      if (input.dataset.fixedField === 'scale') $('#visualFixedScaleOut').textContent = `${Math.round(value * 100)}%`;
    })));
    $('#visualFixedReset').addEventListener('click', () => patchFixed(fixed => { Object.assign(fixed, { x: 0, y: 0, scale: 1 }); }));
    // Cena live: campo ao vivo, QR e alerta (cada um liga sozinho) e a montagem pronta.
    const LIVE_DEFAULTS = { field: { enabled: false, x: 594, y: 548, width: 500 }, qr: { enabled: false, x: 1110, y: 548, size: 216, link: '', title: 'MANDE SEU', accent: 'PIX', caption: '', fg: '#111111', bg: '#ffffff', logo: 'none' }, alert: { enabled: false, x: 960, y: 300 }, chat: { enabled: false, url: '', x: 36, y: 880, width: 1848, height: 180, surface: '#161616' } };
    const patchLive = change => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      const current = visual.modules.liveScene || {};
      visual.modules.liveScene = { layout: current.layout || '', stats: { enabled: true, ...(current.stats || {}) }, ...Object.fromEntries(Object.keys(LIVE_DEFAULTS).map(part => [part, { ...LIVE_DEFAULTS[part], ...(current[part] || {}) }])) };
      change(visual.modules.liveScene, visual);
    });
    $$('[data-live-switch]').forEach(box => box.addEventListener('change', () => patchLive(live => { live[box.dataset.liveSwitch].enabled = box.checked; })));
    $$('[data-live-field]').forEach(input => input.addEventListener(input.tagName === 'SELECT' || input.type === 'color' ? 'change' : 'input', () => patchLive(live => {
      const [part, key] = input.dataset.liveField.split('.');
      live[part][key] = input.type === 'number' ? (Number.isFinite(Number(input.value)) ? Number(input.value) : 0) : input.value;
    })));
    $('#liveSceneLayout').addEventListener('change', event => patchLive(live => { live.layout = event.target.value; }));
    $('#liveSceneBuild').addEventListener('click', () => patchLive((live, visual) => {
      if ((window.PlacarBoardModel ? window.PlacarBoardModel.boardModel(state()) : (visual.modules.scoreboard || {}).template) === 'sportv') {
        live.layout = live.layout || 'C';
        ['field', 'qr', 'chat', 'stats'].forEach(part => { live[part].enabled = true; });
        visual.modules.fixedLineup = { x: 0, y: 0, scale: 1, ...(visual.modules.fixedLineup || {}), enabled: true, sides: 'both', centerScoreboard: true };
        toast(`Cena live ${live.layout} montada.`);
        return;
      }
      Object.assign(live.field, { enabled: true, x: 594, y: 548, width: 500 });
      Object.assign(live.qr, { enabled: true, x: 1110, y: 548, size: 216 });
      Object.assign(live.alert, { enabled: true, x: 960, y: 300 });
      visual.modules.fixedLineup = { sides: 'both', x: 0, scale: 1, ...(visual.modules.fixedLineup || {}), enabled: true, y: -147, centerScoreboard: true };
      Object.assign(live.chat, { enabled: true, x: 36, y: 880, width: 1848, height: 180 });
      toast('Cena live montada.');
    }));
    $('#liveAlertTest').addEventListener('click', () => fetch('/api/livepix/test', { method: 'POST' }).then(() => toast('Alerta de teste enviado.')));
    function showLivepix(status) {
      const line = $('#livepixStatus');
      if (!line || !status) return;
      if (document.activeElement !== $('#livepixClientId')) $('#livepixClientId').value = status.clientId || '';
      if (document.activeElement !== $('#livepixScope')) $('#livepixScope').value = status.scope || '';
      $('#livepixEnabled').checked = Boolean(status.enabled);
      line.textContent = !status.configured ? 'Não configurado.'
        : status.lastError ? status.lastError
          : status.enabled && status.lastCheck ? `Conectado. Última consulta: ${new Date(status.lastCheck).toLocaleTimeString('pt-BR')}.`
            : status.enabled ? 'Conectando…' : 'Chaves salvas; recebimento desligado.';
    }
    const loadLivepix = () => fetch('/api/livepix').then(r => r.json()).then(showLivepix).catch(() => {});
    $('#livepixSave').addEventListener('click', async () => {
      const body = { clientId: $('#livepixClientId').value.trim(), clientSecret: $('#livepixClientSecret').value.trim(), scope: $('#livepixScope').value.trim(), enabled: $('#livepixEnabled').checked };
      const response = await fetch('/api/livepix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const status = await response.json().catch(() => ({}));
      $('#livepixClientSecret').value = '';
      if (!response.ok) return toast(status.message || 'Não foi possível salvar.', true);
      showLivepix(status);
      toast('Chaves do LivePix salvas.');
      setTimeout(loadLivepix, 4000);
    });
    loadLivepix();
    setInterval(() => { if ($('[data-scene-panel-content="live"]').classList.contains('active')) loadLivepix(); }, 10000);
    $('#visualBackgroundEnabled').addEventListener('change', event => patchActiveVisual(visual => {
      ensureBackgroundModule(visual).enabled = event.target.checked;
    }));
    $('#visualBackgroundEnabled').addEventListener('focus', () => setScenePanel('background'));
    // Trocar o modelo da cena: preserva a posição e escala configuradas pelo usuário.
    $('#visualScoreboardTemplate').addEventListener('change', event => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.scoreboard) visual.modules.scoreboard = {};
      visual.modules.scoreboard.template = ['linha', 'geometrico', 'soma', 'sportv'].includes(event.target.value) ? event.target.value : 'tv';
    }));
    function resetScoreboardPosition() {
      patchActiveVisual(visual => {
        if (!visual.modules) visual.modules = {};
        if (!visual.modules.scoreboard) visual.modules.scoreboard = {};
        visual.modules.scoreboard.x = 0;
        visual.modules.scoreboard.y = 0;
        visual.modules.scoreboard.scale = 1;
        if (visual.modules.scoreboard.stripX !== undefined) visual.modules.scoreboard.stripX = 0;
        if (visual.modules.scoreboard.stripY !== undefined) visual.modules.scoreboard.stripY = 0;
      });
      $$('[data-visual-field]').forEach(input => {
        const field = input.dataset.visualField;
        if (field === 'x' || field === 'y' || field === 'stripX' || field === 'stripY') input.value = 0;
        if (field === 'scale') {
          input.value = 1;
          const output = input.parentElement && input.parentElement.querySelector('output');
          if (output) output.textContent = formatVisualOutput('scale', 1);
        }
      });
      toast('Posição do placar resetada para o padrão.');
    }
    const resetScoreboardBtn = $('#resetScoreboardPosition');
    if (resetScoreboardBtn) resetScoreboardBtn.addEventListener('click', resetScoreboardPosition);
    const resetScoreboardPreciseBtn = $('#resetScoreboardPositionPrecise');
    if (resetScoreboardPreciseBtn) resetScoreboardPreciseBtn.addEventListener('click', resetScoreboardPosition);
    $('#visualTvOpenOnEnter').addEventListener('change', event => patchActiveVisual(visual => { visual.modules.scoreboard.openOnEnter = event.target.checked; }));
    $('#visualTvTextFont').addEventListener('change', event => patchActiveVisual(visual => { visual.modules.scoreboard.textFont = event.target.value; }));
    $('#visualTvNumberFont').addEventListener('change', event => patchActiveVisual(visual => { visual.modules.scoreboard.numberFont = event.target.value; }));
    $('#visualTvClockFont').addEventListener('change', event => patchActiveVisual(visual => { visual.modules.scoreboard.clockFont = event.target.value; }));
    $('#visualGameSelect').addEventListener('change', event => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.scoreboard) visual.modules.scoreboard = {};
      visual.modules.scoreboard.gameId = event.target.value;
    }));
    $('#visualLineupGameSelect').addEventListener('change', event => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.lineup) visual.modules.lineup = {};
      visual.modules.lineup.gameId = event.target.value;
    }));
    $('#visualBackgroundGameSelect').addEventListener('change', event => patchActiveVisual(visual => {
      ensureBackgroundModule(visual).gameId = event.target.value;
    }));
    $('#backgroundFollowScoreboardGame').addEventListener('change', event => patchActiveVisual(visual => {
      ensureBackgroundModule(visual).followScoreboardGame = event.target.checked;
    }));
    $('#backgroundShowBars').addEventListener('change', event => patchActiveVisual(visual => {
      ensureBackgroundModule(visual).showBars = event.target.checked;
    }));
    $('#backgroundUseTeamColors').addEventListener('change', event => patchActiveVisual(visual => {
      ensureBackgroundModule(visual).useTeamColors = event.target.checked;
    }));
    $('#backgroundShowChat').addEventListener('change', event => patchActiveVisual(visual => {
      ensureBackgroundModule(visual).showChat = event.target.checked;
    }));
    $('#backgroundShowChatTitle').addEventListener('change', event => patchActiveVisual(visual => {
      ensureBackgroundModule(visual).showChatTitle = event.target.checked;
    }));
    $('#backgroundChatUrl').addEventListener('change', event => patchActiveVisual(visual => {
      ensureBackgroundModule(visual).chatUrl = String(event.target.value || '').trim().slice(0, 4000);
    }));
    $('#visualLineupMode').addEventListener('change', event => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.lineup) visual.modules.lineup = {};
      visual.modules.lineup.mode = ['home', 'away', 'both'].includes(event.target.value) ? event.target.value : 'home';
    }));
    $('#visualLineupPresentation').addEventListener('change', event => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.lineup) visual.modules.lineup = {};
      visual.modules.lineup.presentation = event.target.value === 'sequence' ? 'sequence' : 'board';
      visual.modules.lineup.playId = Date.now();
    }));
    $('#visualLineupShowBench').addEventListener('change', event => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.lineup) visual.modules.lineup = {};
      visual.modules.lineup.showBench = event.target.checked;
    }));
    $('#visualLineupShowCoach').addEventListener('change', event => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.lineup) visual.modules.lineup = {};
      visual.modules.lineup.showCoach = event.target.checked;
    }));
    $$('[data-visual-field]').forEach(input => {
      const event = input.type === 'range' ? 'input' : 'change';
      input.addEventListener(event, () => patchActiveVisual(visual => {
        if (!visual.modules) visual.modules = {};
        if (!visual.modules.scoreboard) visual.modules.scoreboard = {};
        visual.modules.scoreboard[input.dataset.visualField] = inputValue(input);
      }, event === 'input' ? 90 : 0));
    });
    $$('[data-background-field]').forEach(input => {
      const event = input.type === 'range' || input.type === 'color' ? 'input' : 'change';
      input.addEventListener(event, () => patchActiveVisual(visual => {
        ensureBackgroundModule(visual)[input.dataset.backgroundField] = inputValue(input);
      }, event === 'input' ? 90 : 0));
    });
    $('#backgroundImageUpload').addEventListener('change', async event => {
      try {
        const image = await fileToDataUrl(event.target.files[0]);
        if (image) patchActiveVisual(visual => { ensureBackgroundModule(visual).image = image; });
      } catch (error) { toast(error.message, true); }
      event.target.value = '';
    });
    $('#backgroundImageDefault').addEventListener('click', () => patchActiveVisual(visual => {
      ensureBackgroundModule(visual).image = 'assets/background-default.png';
    }));
    $('#testBackgroundChat').addEventListener('click', () => {
      const url = String(backgroundModule().chatUrl || '').trim();
      if (!/^https:\/\/([a-z0-9-]+\.)*botrix\.live\/widgets\/chat\//i.test(url)) return toast('Informe um link válido do widget de chat do BotRix.', true);
      window.open(url, '_blank', 'noopener,noreferrer');
    });
    $('#syncBackgroundVisuals').addEventListener('click', () => {
      const items = cloneVisualItems();
      const source = clone(backgroundModule());
      items.forEach(visual => {
        if (!visual.modules) visual.modules = {};
        const currentGameId = visual.modules.background && visual.modules.background.gameId;
        visual.modules.background = { ...clone(source), gameId: currentGameId || source.gameId || activeGame().id };
      });
      queuePatch({ visuals: { activeId: activeVisual().id, items } });
      toast('Design do background e do chat aplicado a todas as cenas.');
    });

    $('#addVisual').addEventListener('click', () => {
      const items = cloneVisualItems();
      const id = `visual_${Date.now().toString(36)}`;
      items.push({
        id,
        name: `Cena ${items.length + 1}`,
        modules: {
          scoreboard: { enabled: true, template: 'tv', gameId: activeGame().id, x: 0, y: 0, scale: 1, openOnEnter: false, textFont: '', numberFont: '', clockFont: '' },
          lineup: { enabled: false, gameId: activeGame().id, mode: 'home', presentation: 'board', playId: 0, showBench: true, showCoach: true },
          background: freshBackgroundModule(activeGame().id)
        }
      });
      queuePatch({ visuals: { activeId: id, items } });
    });
    $('#duplicateVisual').addEventListener('click', () => {
      const items = cloneVisualItems();
      const source = activeVisual();
      const duplicate = JSON.parse(JSON.stringify(source));
      duplicate.id = `visual_${Date.now().toString(36)}`;
      duplicate.name = `${String(source.name || 'Cena').slice(0, 52)} — cópia`;
      // A cópia nasce com as trilhas desligadas; senão as duas cenas tocariam juntas.
      duplicate.playTracks = false;
      items.push(duplicate);
      queuePatch({ visuals: { activeId: duplicate.id, items } });
    });
    $('#deleteVisual').addEventListener('click', () => {
      const items = cloneVisualItems();
      if (items.length <= 1) return;
      const current = activeVisual();
      if (!confirm(`Excluir “${current.name}”? A URL dessa saída deixará de existir.`)) return;
      const filtered = items.filter(item => item.id !== current.id);
      queuePatch({ visuals: { activeId: filtered[0].id, items: filtered } });
    });

    $('#copyVisualUrl').addEventListener('click', () => control.copyActiveOverlayUrl());
    $('#visualLineupReplay').addEventListener('click', () => {
      patchActiveVisual(visual => {
        if (!visual.modules) visual.modules = {};
        if (!visual.modules.lineup) visual.modules.lineup = {};
        visual.modules.lineup.enabled = true;
        visual.modules.lineup.playId = Date.now();
      });
      toast('Apresentação reiniciada.');
    });

  }

  function overlayUrl(visualId) {
    return `${control.obsOrigin()}/overlay.html?visual=${encodeURIComponent(visualId)}`;
  }

  function sceneCard(visual, index, main, active, onPage) {
    const card = document.createElement('article');
    card.className = `scene-card${visual.id === main.id ? ' is-main' : ''}${visual.id === active.id ? ' is-editing' : ''}`;
    card.dataset.sceneId = visual.id;
    const thumb = document.createElement('div');
    thumb.className = 'overlay-preview scene-thumb';
    if (onPage && thumbnailsOn.has(visual.id)) {
      const frame = document.createElement('iframe');
      frame.title = `Prévia de ${visual.name}`;
      frame.loading = 'lazy';
      frame.src = `overlay.html?preview=1&visual=${encodeURIComponent(visual.id)}`;
      thumb.appendChild(frame);
    } else {
      const show = document.createElement('button');
      show.className = 'button small';
      show.dataset.showThumb = visual.id;
      show.textContent = 'Ver prévia';
      thumb.appendChild(show);
    }
    const title = document.createElement('div');
    title.className = 'scene-card-title';
    const name = document.createElement('strong');
    name.textContent = visual.name || `Cena ${index + 1}`;
    title.appendChild(name);
    if (visual.id === main.id) {
      const badge = document.createElement('span');
      badge.className = 'main-badge';
      badge.textContent = 'PRINCIPAL';
      title.appendChild(badge);
    }
    const modules = visual.modules || {};
    const on = Object.keys(moduleLabels).filter(key => modules[key] && modules[key].enabled !== false && (key === 'scoreboard' || modules[key].enabled === true));
    const game = gameItems(state()).find(item => item.id === (modules.scoreboard || {}).gameId);
    const meta = document.createElement('small');
    meta.textContent = `${on.map(key => moduleLabels[key]).join(' · ') || 'Nenhum módulo'}${game ? ` — ${game.name}` : ''}`;
    const copy = document.createElement('button');
    copy.className = 'button small ghost';
    copy.dataset.copyScene = visual.id;
    copy.textContent = 'Copiar link do OBS';
    card.append(thumb, title, meta, copy);
    return card;
  }

  function render() {
    if (!state()) return;
    const visuals = visualItems(state());
    const main = rules.mainVisual(state());
    const active = control.activeVisual();
    if (!thumbnailsOn.size) visuals.slice(0, MAX_LIVE_THUMBNAILS).forEach(visual => thumbnailsOn.add(visual.id));
    [...thumbnailsOn].forEach(id => { if (!visuals.some(visual => visual.id === id)) thumbnailsOn.delete(id); });
    const games = gameItems(state()).map(game => [game.id, game.name]);
    const onPage = document.body.dataset.activePage === 'scenes';
    const summary = visual => Object.entries(visual.modules || {}).map(([key, module]) => [key, module && module.enabled, module && module.gameId]);
    const token = JSON.stringify([visuals.map(visual => [visual.id, visual.name, summary(visual)]), main.id, active.id, [...thumbnailsOn], games, onPage]);
    if (token !== lastListToken) {
      lastListToken = token;
      const list = $('#sceneList');
      list.textContent = '';
      visuals.forEach((visual, index) => list.appendChild(sceneCard(visual, index, main, active, onPage)));
      requestAnimationFrame(control.resizePreview);
    }
    const isMain = active.id === main.id;
    $('#makeMainScene').disabled = isMain;
    $('#makeMainScene').textContent = isMain ? 'Esta é a cena principal' : 'Tornar principal';
  }

  async function copyLink(visualId) {
    const url = overlayUrl(visualId);
    try {
      await navigator.clipboard.writeText(url);
      control.toast('Link da cena copiado. Cole numa fonte Navegador do OBS (1920 × 1080).');
    } catch {
      control.toast(`Use ${url}`, true);
    }
  }

  function bind() {
    $('#sceneList').addEventListener('click', event => {
      const copy = event.target.closest('[data-copy-scene]');
      if (copy) return copyLink(copy.dataset.copyScene);
      const show = event.target.closest('[data-show-thumb]');
      if (show) {
        if (thumbnailsOn.size >= MAX_LIVE_THUMBNAILS) thumbnailsOn.delete([...thumbnailsOn][0]);
        thumbnailsOn.add(show.dataset.showThumb);
        return render();
      }
      const card = event.target.closest('[data-scene-id]');
      if (card && card.dataset.sceneId !== control.activeVisual().id) control.queuePatch({ visuals: { activeId: card.dataset.sceneId } });
    });
    $$('[data-goal-test]').forEach(button => button.addEventListener('click', () => {
      if (state().visual.scoreboardVisible === false) return control.toast('A animação de gol aparece com o placar exibido.', true);
      control.patchActiveVisual(item => { item.modules.scoreboard.goalTest = { side: button.dataset.goalTest, id: Date.now() }; });
      control.toast('Animação de gol enviada para o OBS.');
    }));
    $('#makeMainScene').addEventListener('click', () => {
      control.queuePatch({ visuals: { mainId: control.activeVisual().id } });
      control.toast(`${control.activeVisual().name} agora é a cena principal do Ao vivo.`);
    });
  }

  let tvFonts = [];
  let tvFontsFetchedAt = 0;
  function renderTvOptions(module) {
    if (Date.now() - tvFontsFetchedAt > 5000) {
      tvFontsFetchedAt = Date.now();
      fetch('/api/fonts', { cache: 'no-store' }).then(response => response.json()).then(data => {
        tvFonts = Array.isArray(data.fonts) ? data.fonts : [];
        renderTvOptions(control.activeVisual().modules.scoreboard || {});
      }).catch(() => {});
    }
    $('#visualTvOpenOnEnter').checked = module.openOnEnter === true;
    for (const [selector, value] of [['#visualTvTextFont', module.textFont], ['#visualTvNumberFont', module.numberFont], ['#visualTvClockFont', module.clockFont]]) {
      const select = $(selector);
      if (document.activeElement === select) continue;
      const names = [...new Set([...tvFonts, ...(value ? [value] : [])])];
      const token = names.join('|');
      if (select.dataset.token !== token) {
        select.textContent = '';
        select.appendChild(new Option('Padrão (Segoe UI)', ''));
        names.forEach(name => select.appendChild(new Option(name, name)));
        select.dataset.token = token;
      }
      select.value = value || '';
    }
  }

  control.registerArea('scenes', {
    render: () => { renderVisuals(); render(); },
    bind: () => { bindEditor(); bind(); setScenePanel('scoreboard'); },
    onOpen: () => { renderVisuals(); setScenePanel(activeScenePanel); render(); resizePreview(); }
  });
})();
