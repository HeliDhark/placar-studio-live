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
    return field === 'width' ? `${formatted}px` : `${formatted}×`;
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
    $('#visualScoreboardEnabled').checked = module.enabled !== false;
    $('#visualLineupEnabled').checked = lineup.enabled === true;
    $('#visualBackgroundEnabled').checked = background.enabled === true;
    const enabledByPanel = { scoreboard: module.enabled !== false, background: background.enabled === true, lineup: lineup.enabled === true };
    $$('[data-scene-panel]').forEach(button => button.classList.toggle('module-off', !enabledByPanel[button.dataset.scenePanel]));
    $('#visualScoreboardTemplate').value = ['simplified', 'tv'].includes(module.template) ? module.template : 'standard';
    $('#visualLineupMode').value = ['home', 'away', 'both'].includes(lineup.mode) ? lineup.mode : 'home';
    // Modelo 3: só "Sequência completa" e "Quadro tático" (titulares → sequência, reservas → quadro).
    const tvTemplate = module.template === 'tv';
    $$('#visualLineupPresentation option[value="starters"], #visualLineupPresentation option[value="bench"]').forEach(option => { option.hidden = tvTemplate; });
    const presentation = ['sequence', 'board', 'starters', 'bench'].includes(lineup.presentation) ? lineup.presentation : 'board';
    $('#visualLineupPresentation').value = tvTemplate ? ({ starters: 'sequence', bench: 'board' }[presentation] || presentation) : presentation;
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
    const simplified = module.template === 'simplified';
    const tv = module.template === 'tv';
    $('#visualWidthField').classList.toggle('field-hidden', simplified || tv);
    $('#visualPresetGrid').classList.toggle('field-hidden', tv);
    $('#standardPenaltyLayout').classList.toggle('field-hidden', simplified || tv);
    $('#visualTvOptions').classList.toggle('field-hidden', !tv);
    $('#visualTemplateHint').textContent = tv
      ? 'Placar de TV igual ao pacote de referência. Posição 0/0 e escala 1 = canto superior esquerdo, como na TV.'
      : simplified
        ? 'Modelo compacto sem escudos e nomes completos. Os cinco pontos inferiores indicam cartões vermelhos.'
        : 'Modelo original completo, incluindo a troca animada para o placar de pênaltis.';
    if (tv) renderTvOptions(module);
    $$('[data-visual-field]').forEach(input => {
      const value = module[input.dataset.visualField];
      if (document.activeElement !== input) input.value = value == null ? '' : value;
      const output = input.parentElement && input.parentElement.querySelector('output');
      if (output) output.textContent = formatVisualOutput(input.dataset.visualField, value);
    });
    $$('[data-lineup-visual-field]').forEach(input => {
      const value = lineup[input.dataset.lineupVisualField];
      if (document.activeElement !== input) input.value = value == null ? '' : value;
      const output = input.parentElement && input.parentElement.querySelector('output');
      if (output) output.textContent = formatVisualOutput(input.dataset.lineupVisualField, value);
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

  function setScenePanel(name) {
    if (!['scoreboard', 'lineup', 'penalties', 'background'].includes(name)) name = 'scoreboard';
    activeScenePanel = name;
    $$('[data-scene-panel]').forEach(button => button.classList.toggle('active', button.dataset.scenePanel === name));
    $$('[data-scene-panel-content]').forEach(panel => panel.classList.toggle('active', panel.dataset.scenePanelContent === name));
    requestAnimationFrame(resizePreview);
  }


  function bindEditor() {
    $$('[data-scene-panel]').forEach(button => button.addEventListener('click', () => setScenePanel(button.dataset.scenePanel)));
    $('#visualSelect').addEventListener('change', event => queuePatch({ visuals: { activeId: event.target.value } }));
    $('#visualName').addEventListener('input', event => patchActiveVisual(visual => {
      visual.name = String(event.target.value || '').slice(0, 60);
    }, 120));
    $('#visualScoreboardEnabled').addEventListener('change', event => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.scoreboard) visual.modules.scoreboard = {};
      visual.modules.scoreboard.enabled = event.target.checked;
    }));
    $('#visualScoreboardEnabled').addEventListener('focus', () => setScenePanel('scoreboard'));
    $('#visualLineupEnabled').addEventListener('change', event => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.lineup) visual.modules.lineup = {};
      visual.modules.lineup.enabled = event.target.checked;
      if (event.target.checked) visual.modules.lineup.playId = Date.now();
    }));
    $('#visualLineupEnabled').addEventListener('focus', () => setScenePanel('lineup'));
    $('#visualBackgroundEnabled').addEventListener('change', event => patchActiveVisual(visual => {
      ensureBackgroundModule(visual).enabled = event.target.checked;
    }));
    $('#visualBackgroundEnabled').addEventListener('focus', () => setScenePanel('background'));
    $('#visualScoreboardTemplate').addEventListener('change', event => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.scoreboard) visual.modules.scoreboard = {};
      const module = visual.modules.scoreboard;
      const next = ['simplified', 'tv'].includes(event.target.value) ? event.target.value : 'standard';
      const wasStandardDefault = module.template !== 'simplified' && Number(module.x) === 960 && Number(module.y) === 36 && Number(module.scale) === .55;
      const wasSimplifiedDefault = module.template === 'simplified' && Number(module.x) === 1072 && Number(module.y) === 183 && Number(module.scale) === 1;
      const wasTvDefault = module.template === 'tv' && !Number(module.x) && !Number(module.y) && Number(module.scale) === 1;
      module.template = next;
      // Modelo 3: o pacote já vem na posição da TV (canto superior esquerdo), x/y = 0 e escala 1.
      if (next === 'tv') {
        if (wasStandardDefault || wasSimplifiedDefault) Object.assign(module, { x: 0, y: 0, scale: 1 });
      } else if (next === 'simplified') {
        if (wasTvDefault) Object.assign(module, { x: 1072, y: 183, scale: 1, penaltyX: 1072, penaltyY: 183, penaltyScale: 1 });
        module.width = 1040;
        if (wasStandardDefault) Object.assign(module, { x: 1072, y: 183, scale: 1, penaltyX: 1072, penaltyY: 183, penaltyScale: 1 });
      } else {
        module.width = 1460;
        if (wasSimplifiedDefault || wasTvDefault) Object.assign(module, { x: 960, y: 36, scale: .55, penaltyX: 960, penaltyY: 262, penaltyScale: 1 });
      }
    }));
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
      visual.modules.lineup.presentation = ['sequence', 'board', 'starters', 'bench'].includes(event.target.value) ? event.target.value : 'board';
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
    $$('[data-lineup-visual-field]').forEach(input => {
      const event = input.type === 'range' ? 'input' : 'change';
      input.addEventListener(event, () => patchActiveVisual(visual => {
        if (!visual.modules) visual.modules = {};
        if (!visual.modules.lineup) visual.modules.lineup = {};
        visual.modules.lineup[input.dataset.lineupVisualField] = inputValue(input);
      }, event === 'input' ? 90 : 0));
    });
    $$('[data-background-field]').forEach(input => {
      const event = input.type === 'range' || input.type === 'color' ? 'input' : 'change';
      input.addEventListener(event, () => patchActiveVisual(visual => {
        ensureBackgroundModule(visual)[input.dataset.backgroundField] = inputValue(input);
      }, event === 'input' ? 90 : 0));
    });
    $$('[data-scoreboard-preset]').forEach(button => button.addEventListener('click', () => {
      const preset = button.dataset.scoreboardPreset;
      patchActiveVisual(visual => {
        if (!visual.modules) visual.modules = {};
        if (!visual.modules.scoreboard) visual.modules.scoreboard = {};
        const module = visual.modules.scoreboard;
        const simplified = module.template === 'simplified';
        const positions = simplified
          ? { top: { x: 960, y: 82, scale: .86 }, center: { x: 960, y: 350, scale: .86 }, bottom: { x: 960, y: 720, scale: .86 } }
          : { top: { x: 960, y: 36, scale: .55 }, center: { x: 960, y: 350, scale: .55 }, bottom: { x: 960, y: 720, scale: .55 } };
        Object.assign(module, positions[preset] || positions.top);
      });
      toast('Posição do placar aplicada.');
    }));
    $$('[data-lineup-preset]').forEach(button => button.addEventListener('click', () => {
      patchActiveVisual(visual => {
        if (!visual.modules) visual.modules = {};
        if (!visual.modules.lineup) visual.modules.lineup = {};
        Object.assign(visual.modules.lineup, button.dataset.lineupPreset === 'upper' ? { x: 960, y: 24, scale: .82 } : { x: 960, y: 58, scale: .9 });
      });
      toast('Posição da escalação aplicada.');
    }));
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
          scoreboard: { enabled: true, template: 'standard', gameId: activeGame().id, x: 960, y: 36, scale: .55, width: 1460, penaltyX: 960, penaltyY: 262, penaltyScale: 1 },
          lineup: { enabled: false, gameId: activeGame().id, mode: 'home', presentation: 'board', playId: 0, x: 960, y: 58, scale: .9, showBench: true, showCoach: true },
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
    return `${location.origin}/overlay.html?visual=${encodeURIComponent(visualId)}`;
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
    const sceneGame = gameItems(state()).find(item => item.id === ((active.modules || {}).scoreboard || {}).gameId);
    $('#scenePenaltyGame').textContent = sceneGame ? `As cores pertencem ao jogo exibido nesta cena: ${sceneGame.name}.` : '';
  }

  // As cores dos pênaltis ficam no jogo; ao editá-las, o jogo em edição passa a ser o da cena.
  function focusSceneGame() {
    const gameId = ((control.activeVisual().modules || {}).scoreboard || {}).gameId;
    if (gameId) control.selectGame(gameId);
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
      const visual = control.activeVisual();
      if (state().visual.scoreboardVisible === false || (visual.modules.scoreboard || {}).template === 'simplified') {
        return control.toast('A animação de gol aparece com o placar exibido no modelo Padrão ou no Modelo 3 (TV).', true);
      }
      control.patchActiveVisual(item => { item.modules.scoreboard.goalTest = { side: button.dataset.goalTest, id: Date.now() }; });
      control.toast('Animação de gol enviada para o OBS.');
    }));
    $('#makeMainScene').addEventListener('click', () => {
      control.queuePatch({ visuals: { mainId: control.activeVisual().id } });
      control.toast(`${control.activeVisual().name} agora é a cena principal do Ao vivo.`);
    });
    $('[data-scene-panel="penalties"]').addEventListener('click', focusSceneGame);
    $$('[data-scene-panel-content="penalties"] input').forEach(input => input.addEventListener('focus', focusSceneGame));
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
