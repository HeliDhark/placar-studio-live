(function () {
  'use strict';

  const { api, assignPath, readPath, fileToDataUrl, clockSeconds, formatClock, isTimedPeriod, displayClockSeconds, showPeriodLabel, parseClock, periods, gameItems, resolveGame, visualItems, resolveVisual } = window.Placar;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const defaultChatUrl = 'https://botrix.live/widgets/chat/?bid=SVP4I0OtKcIpXTtXgkw1Tw&bots=true&emojis=true&hideCommands=false&hideMessages=true&hideMessagesSeconds=200&widgetSize=20&trovo=false&twitch=false&youtube=false&kick=true&platformIcon=false&theme=carbon&ignoredUsers=&streamTogether=true&cheer=true&pointsReward=false&animation=slideIn&showTimestamp=false&shadowThickness=1';
  const pageMeta = {
    live: ['Ao vivo', 'Tudo que você mexe durante a transmissão, numa tela só.'],
    prepare: ['Preparar jogo', 'Fonte, times, competição e escalação, passo a passo.'],
    scenes: ['Cenas do OBS', 'Saídas do OBS e toda a aparência de cada cena.'],
    library: ['Banco esportivo', 'Cadastros reutilizáveis de competições, equipes e profissionais.'],
    settings: ['Ajustes', 'Controle remoto, alimentadores e backup.']
  };

  let state;
  let lastRevision = -1;
  let pollBusy = false;
  let saveBusy = false;
  let pendingPatch = {};
  let pendingTimer = 0;
  let toastTimer = 0;
  let lastPenaltyRender = '';
  let lastLineupRender = '';
  let lineupEditorSide = 'home';
  let lastVisualOptionsToken = '';
  let lastGameOptionsToken = '';
  let lastFeederOptionsToken = '';
  let remoteSnapshot = null;
  let remotePollBusy = false;
  let remotePanelSnapshot = null;
  let remotePanelPollBusy = false;
  let remotePanelActionBusy = false;
  let windowsFeederSnapshot = null;
  let windowsFeederPollBusy = false;
  let activeScenePanel = 'scoreboard';
  // Cada área do painel (Ao vivo, Preparar, Cenas, Ajustes) se registra aqui a partir do seu próprio arquivo.
  const areas = [];

  function registerArea(name, area) {
    areas.push({ name, ...area });
  }

  function safeObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value);
  }

  function deepMerge(target, patch) {
    if (!safeObject(patch)) return target;
    for (const [key, value] of Object.entries(patch)) {
      if (safeObject(value)) {
        if (!safeObject(target[key])) target[key] = {};
        deepMerge(target[key], value);
      } else target[key] = value;
    }
    return target;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function activeGame() {
    return resolveGame(state, state && state.games && state.games.activeId);
  }

  function routeGamePatch(patch) {
    const keys = ['match', 'teams', 'penalties', 'lineups', 'flashscore'];
    if (!keys.some(key => Object.prototype.hasOwnProperty.call(patch, key))) return patch;
    const routed = clone(patch);
    const items = clone(gameItems(state));
    const game = items.find(item => item.id === activeGame().id) || items[0];
    keys.forEach(key => {
      if (!Object.prototype.hasOwnProperty.call(routed, key)) return;
      deepMerge(game, { [key]: routed[key] });
      delete routed[key];
    });
    routed.games = { ...(routed.games || {}), items };
    return routed;
  }

  function toast(message, error = false) {
    const element = $('#toast');
    element.textContent = message;
    element.classList.toggle('error', error);
    element.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('show'), 2600);
  }

  function setSaveStatus(label, type = '') {
    const element = $('#saveState');
    element.textContent = label;
    element.className = `save-state ${type}`.trim();
  }

  function queuePatch(patch, delay = 0) {
    if (!state) return;
    patch = routeGamePatch(patch);
    deepMerge(state, patch);
    deepMerge(pendingPatch, patch);
    renderAll(false);
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(flushPatch, delay);
  }

  async function flushPatch() {
    if (saveBusy || !Object.keys(pendingPatch).length) return;
    const patch = pendingPatch;
    pendingPatch = {};
    saveBusy = true;
    setSaveStatus('Salvando…', 'saving');
    try {
      state = await api.patch(patch);
      lastRevision = Number(state.revision) || 0;
      setSaveStatus('Salvo');
      renderAll();
    } catch (error) {
      deepMerge(pendingPatch, patch);
      setSaveStatus('Erro', 'error');
      toast(error.message, true);
    } finally {
      saveBusy = false;
      if (Object.keys(pendingPatch).length) pendingTimer = setTimeout(flushPatch, 60);
    }
  }

  function patchPath(path, value, delay = 0) {
    const patch = {};
    assignPath(patch, path, value);
    queuePatch(patch, delay);
  }

  function inputValue(input) {
    if (input.type === 'checkbox') return input.checked;
    if (input.type === 'number' || input.type === 'range') {
      const value = Number(input.value);
      return Number.isFinite(value) ? value : 0;
    }
    return input.value;
  }

  function displayImage(image, source) {
    if (source) {
      if (image.src !== source) image.src = source;
      image.style.visibility = 'visible';
    } else {
      image.removeAttribute('src');
      image.style.visibility = 'hidden';
    }
  }

  function cloneVisualItems() {
    return visualItems(state).map(item => JSON.parse(JSON.stringify(item)));
  }

  function activeVisual() {
    return resolveVisual(state, state && state.visuals && state.visuals.activeId);
  }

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

  function activeOverlayUrl() {
    const visual = activeVisual();
    const origin = location.hostname.endsWith('.trycloudflare.com') ? 'http://127.0.0.1:4567' : location.origin;
    return `${origin}/overlay.html?visual=${encodeURIComponent(visual ? visual.id : 'visual_1')}`;
  }

  function patchActiveVisual(update, delay = 0) {
    const items = cloneVisualItems();
    const activeId = activeVisual().id;
    const index = items.findIndex(item => item.id === activeId);
    if (index < 0) return;
    update(items[index]);
    queuePatch({ visuals: { activeId, items } }, delay);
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
    if (!state) return;
    const items = visualItems(state);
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
    $('#visualScoreboardTemplate').value = module.template === 'simplified' ? 'simplified' : 'standard';
    $('#visualLineupMode').value = ['home', 'away', 'both'].includes(lineup.mode) ? lineup.mode : 'home';
    $('#visualLineupPresentation').value = ['sequence', 'board', 'starters', 'bench'].includes(lineup.presentation) ? lineup.presentation : 'board';
    $('#visualLineupShowBench').checked = lineup.showBench !== false;
    $('#visualLineupShowCoach').checked = lineup.showCoach !== false;
    const games = gameItems(state);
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
    $('#visualWidthField').classList.toggle('field-hidden', simplified);
    $('#standardPenaltyLayout').classList.toggle('field-hidden', simplified);
    $('#visualTemplateHint').textContent = simplified
      ? 'Modelo compacto sem escudos e nomes completos. Os cinco pontos inferiores indicam cartões vermelhos.'
      : 'Modelo original completo, incluindo a troca animada para o placar de pênaltis.';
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
    const url = activeOverlayUrl();
    $('#visualUrl').textContent = url;
    $('#previewVisualName').textContent = visual.name || 'Cena do OBS';
    const frame = $('#visualPreviewFrame');
    if (frame.dataset.visualId !== visual.id) {
      frame.dataset.visualId = visual.id;
      frame.src = `overlay.html?preview=1&visual=${encodeURIComponent(visual.id)}`;
    }
  }

  function renderGames() {
    const games = gameItems(state);
    const select = $('#activeGameSelect');
    const labels = games.map(game => {
      const scenes = window.PlacarRules.onAirScenes(state, game.id).map(visual => visual.name).join(', ');
      return scenes ? `${game.name} · NO AR · ${scenes}` : `${game.name} · fora do ar`;
    });
    const token = games.map((game, index) => `${game.id}:${labels[index]}`).join('|');
    if (token !== lastGameOptionsToken) {
      select.textContent = '';
      games.forEach((game, index) => {
        const option = document.createElement('option');
        option.value = game.id;
        option.textContent = labels[index];
        select.appendChild(option);
      });
      lastGameOptionsToken = token;
    }
    select.value = activeGame().id;
    if (document.activeElement !== $('#activeGameName')) $('#activeGameName').value = activeGame().name || '';
    renderFeederOptions();
  }

  function renderFeederOptions() {
    const select = $('#flashscoreFeeder');
    if (!select || !state) return;
    const config = activeGame().flashscore || {};
    const current = config.feederMode === 'device' && config.feederDeviceId ? `device:${config.feederDeviceId}` : config.feederMode || 'auto';
    const devices = remoteSnapshot && remoteSnapshot.approved || [];
    const token = `${current}|${devices.map(device => `${device.id}:${device.name}`).join('|')}`;
    if (token === lastFeederOptionsToken) {
      select.value = current;
      return;
    }
    lastFeederOptionsToken = token;
    select.textContent = '';
    [
      ['auto', 'Automático — primeiro disponível'],
      ['windows', 'Este Windows em segundo plano'],
      ['off', 'Somente controles manuais']
    ].forEach(([value, label]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      select.appendChild(option);
    });
    devices.forEach(device => {
      const option = document.createElement('option');
      option.value = `device:${device.id}`;
      option.textContent = `Aparelho — ${device.name}`;
      select.appendChild(option);
    });
    if (![...select.options].some(option => option.value === current) && current.startsWith('device:')) {
      const option = document.createElement('option');
      option.value = current;
      option.textContent = 'Aparelho atualmente selecionado';
      select.appendChild(option);
    }
    select.value = current;
  }

  function syncBoundControls() {
    if (!state) return;
    $$('[data-bind]').forEach(input => {
      const scope = input.dataset.bind.split('.')[0];
      const value = ['match', 'teams', 'penalties', 'lineups', 'flashscore'].includes(scope)
        ? readPath(activeGame(), input.dataset.bind)
        : readPath(state, input.dataset.bind);
      if (document.activeElement !== input) {
        if (input.type === 'checkbox') input.checked = Boolean(value);
        else input.value = value == null ? '' : value;
      }
      const output = input.parentElement && input.parentElement.querySelector('output');
      if (output) {
        const number = Number(value || 0);
        const formatted = Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
        output.textContent = input.dataset.bind === 'visual.width' ? `${formatted}px` : `${formatted}×`;
      }
    });
  }

  function renderLive() {
    if (!state) return;
    const game = activeGame();
    displayImage($('#liveHomeCrest'), game.teams.home.crest);
    displayImage($('#liveAwayCrest'), game.teams.away.crest);
    $('#liveHomeName').textContent = game.teams.home.name || 'TIME DA CASA';
    $('#liveAwayName').textContent = game.teams.away.name || 'TIME VISITANTE';
    $('#liveHomeScore').textContent = Number(game.match.scoreHome) || 0;
    $('#liveAwayScore').textContent = Number(game.match.scoreAway) || 0;
    const livePeriod = $('#livePeriod');
    livePeriod.textContent = periods[game.match.period] || game.match.period;
    livePeriod.hidden = !showPeriodLabel(game.match.period, game.match.clock);
    $('#liveClock').textContent = formatClock(displayClockSeconds(game.match.period, game.match.clock), game.match.clock);
    const timed = isTimedPeriod(game.match.period);
    $('#liveAdded').textContent = timed && Number(game.match.additionalTime) > 0 ? `+${Number(game.match.additionalTime)}` : '';
  }

  function penaltyRounds() {
    const penalties = activeGame().penalties;
    return Array.isArray(penalties.rounds) && penalties.rounds.length ? penalties.rounds : [];
  }

  function activeRound() {
    const rounds = penaltyRounds();
    return rounds.find(round => round.id === activeGame().penalties.activeRoundId) || rounds[0];
  }

  function totalGoals(side) {
    return penaltyRounds().reduce((sum, round) => sum + (round[side] || []).filter(Boolean).length, 0);
  }

  function renderKickList(side, kicks) {
    const list = $(`#${side}KickList`);
    list.textContent = '';
    (kicks || []).forEach((value, index) => {
      const row = document.createElement('div');
      row.className = 'kick-row';
      const number = document.createElement('span');
      number.textContent = String(index + 1);
      const clear = document.createElement('button');
      clear.className = `clear${value == null ? ' active' : ''}`;
      clear.textContent = '—';
      clear.dataset.kickSide = side;
      clear.dataset.kickIndex = index;
      clear.dataset.kickValue = 'null';
      const success = document.createElement('button');
      success.className = `success${value === true ? ' active' : ''}`;
      success.textContent = '✓ Gol';
      success.dataset.kickSide = side;
      success.dataset.kickIndex = index;
      success.dataset.kickValue = 'true';
      const miss = document.createElement('button');
      miss.className = `miss${value === false ? ' active' : ''}`;
      miss.textContent = '× Erro';
      miss.dataset.kickSide = side;
      miss.dataset.kickIndex = index;
      miss.dataset.kickValue = 'false';
      row.append(number, clear, success, miss);
      list.appendChild(row);
    });
  }

  function renderPenalties(force = false) {
    if (!state) return;
    const game = activeGame();
    const token = JSON.stringify([game.penalties, game.teams.home.name, game.teams.away.name]);
    if (!force && token === lastPenaltyRender) return;
    lastPenaltyRender = token;
    const rounds = penaltyRounds();
    const round = activeRound();
    const tabs = $('#penaltyRoundTabs');
    tabs.textContent = '';
    rounds.forEach((item, index) => {
      const wrap = document.createElement('div');
      wrap.className = `penalty-round-tab${item.id === round.id ? ' active' : ''}`;
      const select = document.createElement('button');
      select.textContent = item.name || `Rodada ${index + 1}`;
      select.dataset.selectRound = item.id;
      const remove = document.createElement('button');
      remove.className = 'remove-round';
      remove.textContent = '×';
      remove.dataset.removeRound = item.id;
      remove.disabled = rounds.length === 1;
      wrap.append(select, remove);
      tabs.appendChild(wrap);
    });
    $('#penaltyHomeName').textContent = game.teams.home.name;
    $('#penaltyAwayName').textContent = game.teams.away.name;
    renderKickList('home', round && round.home);
    renderKickList('away', round && round.away);
    $('#homePenaltyTotal').textContent = `${totalGoals('home')} gol(s)`;
    $('#awayPenaltyTotal').textContent = `${totalGoals('away')} gol(s)`;
    $('#penaltyHistory').textContent = rounds.map((item, index) => `${index + 1}ª: ${(item.home || []).filter(Boolean).length} × ${(item.away || []).filter(Boolean).length}`).join('  ·  ');
    const periodLabel = game.match.period === 'FINISHED' ? 'Encerrado' : game.match.period === 'PENALTIES' ? 'Em andamento' : game.match.period === 'PENALTY_WAIT' ? 'Aguardando cobranças' : 'Fora do modo de pênaltis';
    $('#penaltyLiveSummary').textContent = `${periodLabel} · ${totalGoals('home')} × ${totalGoals('away')}`;
  }

  function blankLineupTeam() {
    return {
      formation: '4-3-3', coach: '', coachId: '', coachPhoto: '', catalogTeamId: '',
      starters: ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'].map(position => ({ catalogPlayerId: '', number: '', name: '', position, photo: '' })),
      bench: []
    };
  }

  function editableLineups() {
    const source = activeGame().lineups || { sync: true, home: blankLineupTeam(), away: blankLineupTeam() };
    return clone(source);
  }

  function lineupPlayerRow(player, index, list) {
    const row = document.createElement('div');
    row.className = `lineup-player-row${list === 'bench' ? ' bench' : ''}`;
    const number = document.createElement('input');
    number.value = player.number || '';
    number.maxLength = 4;
    number.placeholder = list === 'bench' ? 'Nº' : String(index + 1);
    number.dataset.lineupList = list;
    number.dataset.lineupIndex = index;
    number.dataset.lineupPlayerField = 'number';
    let name;
    const lineups = activeGame().lineups || {};
    const catalogMode = lineups.sourceMode === 'catalog' && window.PlacarCatalog;
    if (catalogMode) {
      name = document.createElement('select');
      name.className = 'player-catalog-select';
      name.dataset.lineupCatalogPlayer = '1';
      const empty = document.createElement('option');
      empty.value = '';
      empty.textContent = list === 'bench' ? 'Escolha o reserva' : `Escolha o titular ${index + 1}`;
      name.appendChild(empty);
      const teamId = lineups[lineupEditorSide] && lineups[lineupEditorSide].catalogTeamId || activeGame().teams[lineupEditorSide].catalogTeamId;
      const team = (state.catalog && state.catalog.teams || []).find(item => item.id === teamId);
      const roster = team ? window.PlacarCatalog.rosterForTeam(team) : [];
      roster.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).forEach(playerOption => {
        const option = document.createElement('option');
        option.value = playerOption.id;
        option.textContent = `${playerOption.number ? `${playerOption.number} · ` : ''}${playerOption.name}`;
        name.appendChild(option);
      });
      name.value = player.catalogPlayerId || '';
    } else {
      name = document.createElement('input');
      name.value = player.name || '';
      name.maxLength = 80;
      name.placeholder = list === 'bench' ? 'Nome do reserva' : `Titular ${index + 1}`;
      name.dataset.lineupPlayerField = 'name';
    }
    name.dataset.lineupList = list;
    name.dataset.lineupIndex = index;
    if (list === 'starters') {
      const position = document.createElement('select');
      [['GK', 'Goleiro'], ['DF', 'Defesa'], ['MF', 'Meio'], ['FW', 'Ataque']].forEach(([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        position.appendChild(option);
      });
      position.value = player.position || 'MF';
      position.dataset.lineupList = list;
      position.dataset.lineupIndex = index;
      position.dataset.lineupPlayerField = 'position';
      const slot = document.createElement('span');
      slot.className = 'starter-index';
      slot.textContent = String(index + 1);
      row.append(number, name, position, slot);
    } else {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.title = 'Remover reserva';
      remove.dataset.removeLineupBench = index;
      row.append(number, name, remove);
    }
    return row;
  }

  function renderLineupStatus() {
    const lineups = activeGame().lineups || {};
    const panel = $('#lineupSyncStatus');
    const title = $('strong', panel);
    const detail = $('small', panel);
    panel.classList.remove('connected', 'stale');
    const sourceMode = ['flashscore', 'catalog', 'manual'].includes(lineups.sourceMode) ? lineups.sourceMode : lineups.sync === false ? 'manual' : 'flashscore';
    if (sourceMode === 'catalog') {
      panel.classList.add('connected');
      title.textContent = 'Banco esportivo ativo';
      detail.textContent = lineups.lastStatus || 'Escolha o elenco e os jogadores que formarão esta escalação.';
    } else if (sourceMode === 'manual') {
      panel.classList.add('stale');
      title.textContent = 'Edição manual ativa';
      detail.textContent = 'A leitura automática da escalação está pausada; os outros dados do jogo continuam sincronizados.';
    } else if (lineups.lastUpdate) {
      panel.classList.add('connected');
      title.textContent = 'Escalações sincronizadas';
      detail.textContent = lineups.lastStatus || 'Titulares, reservas e treinador recebidos.';
    } else {
      title.textContent = 'Aguardando escalações';
      detail.textContent = lineups.lastStatus || 'O alimentador tentará abrir e ler a aba de escalações da partida.';
    }
  }

  function renderLineups(force = false) {
    if (!state) return;
    renderLineupStatus();
    $('#lineupActiveVisualName').textContent = activeVisual().name || 'Cena 1';
    const editor = $('#lineupEditor');
    if (!force && editor.contains(document.activeElement)) return;
    const game = activeGame();
    const lineups = game.lineups || { home: blankLineupTeam(), away: blankLineupTeam() };
    const sourceMode = ['flashscore', 'catalog', 'manual'].includes(lineups.sourceMode) ? lineups.sourceMode : lineups.sync === false ? 'manual' : 'flashscore';
    $('#lineupSourceMode').value = sourceMode;
    $('#lineupCatalogLoader').classList.toggle('active', sourceMode === 'catalog');
    const team = lineups[lineupEditorSide] || blankLineupTeam();
    const token = JSON.stringify([game.id, lineupEditorSide, team, lineups.sourceMode, state.catalog]);
    if (!force && token === lastLineupRender) return;
    lastLineupRender = token;
    $('#lineupTeamSelect').value = lineupEditorSide;
    $('#lineupEditorTeamName').textContent = game.teams[lineupEditorSide].name || (lineupEditorSide === 'home' ? 'Time da casa' : 'Time visitante');
    $('#lineupFormation').value = team.formation || '';
    $('#lineupCoach').value = team.coach || '';
    const starters = $('#lineupStarterList');
    starters.textContent = '';
    (team.starters || []).slice(0, 11).forEach((player, index) => starters.appendChild(lineupPlayerRow(player, index, 'starters')));
    const bench = $('#lineupBenchList');
    bench.textContent = '';
    (team.bench || []).forEach((player, index) => bench.appendChild(lineupPlayerRow(player, index, 'bench')));
    $('#lineupBenchEmpty').hidden = Boolean((team.bench || []).length);
  }

  function patchLineup(update, delay = 0) {
    const lineups = editableLineups();
    const wasAutomatic = lineups.sync !== false;
    update(lineups);
    lineups.sourceMode = 'manual';
    lineups.sync = false;
    queuePatch({ lineups }, delay);
    if (wasAutomatic) toast('Edição manual ativada para esta escalação.');
  }

  function renderFlashscore() {
    if (!state) return;
    const config = activeGame().flashscore;
    const panel = $('#flashscoreConnection');
    const title = $('strong', panel);
    const detail = $('small', panel);
    const age = Date.now() - Number(config.lastUpdate || 0);
    panel.classList.remove('connected', 'stale');
    if (!config.enabled) {
      title.textContent = 'Automação pausada';
      detail.textContent = 'Os controles manuais continuam funcionando.';
    } else if (!String(config.url || '').trim()) {
      title.textContent = 'Selecione uma partida';
      detail.textContent = 'Cole o link exato do jogo que alimentará o placar.';
    } else if (config.lastUpdate && age < 20000) {
      panel.classList.add('connected');
      title.textContent = 'Flashscore conectado';
      detail.textContent = `${config.lastStatus || 'Página conectada'} · atualizado agora`;
    } else if (config.lastUpdate) {
      panel.classList.add('stale');
      title.textContent = 'Conexão interrompida';
      detail.textContent = `${config.lastStatus || 'Última leitura'} · mantenha a página aberta e ativa`;
    } else {
      title.textContent = 'Aguardando conexão';
      detail.textContent = 'Abra a página do jogo com a extensão instalada.';
    }
  }

  function renderWindowsFeeder() {
    if (!windowsFeederSnapshot) return;
    const panel = $('#windowsFeederConnection');
    const title = $('strong', panel);
    const detail = $('small', panel);
    panel.classList.remove('connected', 'stale');
    if (!windowsFeederSnapshot.supported) {
      title.textContent = 'Disponível no pacote para Windows';
      detail.textContent = 'O alimentador invisível é iniciado automaticamente no Windows.';
    } else if (!windowsFeederSnapshot.enabled) {
      title.textContent = 'Alimentador Windows desativado';
      detail.textContent = 'Ative para manter várias partidas rodando em segundo plano.';
    } else if (windowsFeederSnapshot.running) {
      panel.classList.add('connected');
      title.textContent = 'Alimentador Windows em execução';
      detail.textContent = `Até ${windowsFeederSnapshot.maxConcurrent} partida(s) simultâneas no mesmo programa.`;
    } else {
      panel.classList.add('stale');
      title.textContent = 'Inicializando o alimentador Windows';
      detail.textContent = 'Aguarde alguns segundos. Se persistir, use Reiniciar alimentadores.';
    }
    const list = $('#windowsFeederList');
    list.textContent = '';
    (windowsFeederSnapshot.games || []).filter(game => game.configured || game.status !== 'offline').forEach(game => {
      const row = document.createElement('div');
      row.className = 'feeder-game-row';
      const info = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = game.name;
      const detailLine = document.createElement('small');
      const labels = { feeding: 'Alimentando agora', loading: 'Carregando a partida', standby: 'Em espera', waiting: 'Aguardando', error: 'Erro', offline: 'Ainda não iniciado' };
      detailLine.textContent = `${labels[game.status] || game.status}${game.message ? ` · ${game.message}` : ''}`;
      info.append(name, detailLine);
      const badge = document.createElement('span');
      badge.className = `remote-status ${game.status === 'feeding' ? 'connected' : game.status === 'error' ? 'stale' : ''}`;
      badge.textContent = game.ownsLease ? 'Ativo' : game.status === 'standby' ? 'Reserva' : 'Preparando';
      row.append(info, badge);
      list.appendChild(row);
    });
    if (!list.children.length) {
      const empty = document.createElement('p');
      empty.className = 'remote-empty';
      empty.textContent = 'Nenhuma partida atribuída ao Windows.';
      list.appendChild(empty);
    }
  }

  async function pollWindowsFeeder() {
    if (windowsFeederPollBusy) return;
    windowsFeederPollBusy = true;
    try {
      windowsFeederSnapshot = await api.windowsFeederStatus();
      renderWindowsFeeder();
    } catch {
      windowsFeederSnapshot = null;
    } finally {
      windowsFeederPollBusy = false;
    }
  }

  function remoteDeviceRow(device, pending = false) {
    const row = document.createElement('div');
    row.className = 'remote-device-row';
    const info = document.createElement('div');
    info.className = 'remote-device-info';
    const title = document.createElement('strong');
    title.textContent = device.name || 'Dispositivo remoto';
    const detail = document.createElement('small');
    const gameLabel = device.gameId ? ` · ${device.gameId.replace('game_', 'Jogo ')}` : '';
    detail.textContent = `${device.platform || 'Dispositivo'}${device.address ? ` · ${device.address}` : ''}${gameLabel}`;
    info.append(title, detail);
    const actions = document.createElement('div');
    actions.className = 'button-row no-margin';
    if (pending) {
      const approve = document.createElement('button');
      approve.className = 'button success';
      approve.textContent = 'Autorizar';
      approve.dataset.remoteApprove = device.pairingId;
      const reject = document.createElement('button');
      reject.className = 'button danger ghost';
      reject.textContent = 'Recusar';
      reject.dataset.remoteReject = device.pairingId;
      actions.append(approve, reject);
    } else {
      const badge = document.createElement('span');
      badge.className = `remote-status ${device.status || 'offline'}`;
      badge.textContent = device.status === 'connected' ? 'Conectado' : device.status === 'stale' ? 'Instável' : 'Offline';
      const revoke = document.createElement('button');
      revoke.className = 'button danger ghost';
      revoke.textContent = 'Revogar';
      revoke.dataset.remoteRevoke = device.id;
      actions.append(badge, revoke);
    }
    row.append(info, actions);
    return row;
  }

  function renderRemote() {
    if (!remoteSnapshot) return;
    const panel = $('#remoteServerStatus');
    const title = $('strong', panel);
    const detail = $('small', panel);
    panel.classList.toggle('connected', remoteSnapshot.enabled);
    if (remoteSnapshot.enabled) {
      title.textContent = 'Acesso remoto ativo';
      detail.textContent = 'Somente aparelhos autorizados podem enviar dados do Flashscore.';
    } else {
      title.textContent = 'Acesso remoto desativado';
      detail.textContent = 'Ative somente quando for conectar um aparelho.';
    }
    const addresses = $('#remoteAddresses');
    addresses.textContent = '';
    (remoteSnapshot.addresses || []).forEach(item => {
      const code = document.createElement('code');
      code.textContent = item.url;
      addresses.appendChild(code);
    });
    if (!addresses.children.length) {
      const empty = document.createElement('p');
      empty.className = 'remote-empty';
      empty.textContent = 'Nenhum endereço de rede encontrado. Verifique o Wi-Fi ou o cabo de rede.';
      addresses.appendChild(empty);
    }
    const pending = $('#remotePendingList');
    pending.textContent = '';
    (remoteSnapshot.pending || []).forEach(device => pending.appendChild(remoteDeviceRow(device, true)));
    if (!pending.children.length) {
      const empty = document.createElement('p');
      empty.className = 'remote-empty';
      empty.textContent = 'Nenhum aparelho aguardando autorização.';
      pending.appendChild(empty);
    }
    const approved = $('#remoteApprovedList');
    approved.textContent = '';
    (remoteSnapshot.approved || []).forEach(device => approved.appendChild(remoteDeviceRow(device, false)));
    if (!approved.children.length) {
      const empty = document.createElement('p');
      empty.className = 'remote-empty';
      empty.textContent = 'Nenhum aparelho autorizado.';
      approved.appendChild(empty);
    }
    renderFeederOptions();
  }

  async function pollRemote() {
    if (remotePollBusy) return;
    remotePollBusy = true;
    try {
      remoteSnapshot = await api.remoteDevices();
      renderRemote();
    } catch {
      remoteSnapshot = null;
    } finally {
      remotePollBusy = false;
    }
  }

  function renderRemotePanel() {
    if (!remotePanelSnapshot) return;
    const panel = $('#remotePanelStatus');
    const title = $('strong', panel);
    const detail = $('small', panel);
    const phase = remotePanelSnapshot.phase || 'off';
    const active = ['starting', 'tunnel', 'ready'].includes(phase);
    const ready = phase === 'ready' && Boolean(remotePanelSnapshot.url);
    const labels = {
      off: 'Controle pela internet desligado',
      starting: 'Preparando acesso protegido…',
      tunnel: 'Criando endereço do Cloudflare…',
      ready: 'Controle remoto disponível',
      failed: 'Não foi possível criar o link'
    };
    title.textContent = labels[phase] || labels.off;
    detail.textContent = remotePanelSnapshot.detail || 'Crie um link somente quando for usar.';
    panel.classList.toggle('connected', ready);
    const linkBox = $('#remotePanelLinkBox');
    linkBox.hidden = !ready;
    $('#remotePanelUrl').value = ready ? remotePanelSnapshot.url : '';
    $('#copyRemotePanelUrl').disabled = !ready;
    $('#openRemotePanelUrl').disabled = !ready;
    $('#startRemotePanel').disabled = remotePanelActionBusy || active || remotePanelSnapshot.available === false;
    $('#stopRemotePanel').disabled = remotePanelActionBusy || !active;
  }

  async function pollRemotePanel() {
    if (remotePanelPollBusy) return;
    remotePanelPollBusy = true;
    try {
      remotePanelSnapshot = await api.remotePanelStatus();
      renderRemotePanel();
    } catch {
      remotePanelSnapshot = null;
    } finally {
      remotePanelPollBusy = false;
    }
  }

  function renderAll(syncControls = true) {
    if (!state) return;
    renderGames();
    if (syncControls) syncBoundControls();
    renderLive();
    renderPenalties();
    renderLineups();
    renderFlashscore();
    renderWindowsFeeder();
    renderVisuals();
    renderRemote();
    renderRemotePanel();
    if (window.PlacarCatalog) window.PlacarCatalog.render();
    areas.forEach(area => { if (area.render) area.render(syncControls); });
  }

  function setScenePanel(name) {
    if (!['scoreboard', 'background', 'lineup'].includes(name)) name = 'scoreboard';
    activeScenePanel = name;
    $$('[data-scene-panel]').forEach(button => button.classList.toggle('active', button.dataset.scenePanel === name));
    $$('[data-scene-panel-content]').forEach(panel => panel.classList.toggle('active', panel.dataset.scenePanelContent === name));
    requestAnimationFrame(resizePreview);
  }

  function openPage(name) {
    $$('[data-page]').forEach(page => page.classList.toggle('active', page.dataset.page === name));
    $$('[data-page-target]').forEach(button => button.classList.toggle('active', button.dataset.pageTarget === name));
    const meta = pageMeta[name] || pageMeta.live;
    $('#pageTitle').textContent = meta[0];
    $('#pageSubtitle').textContent = meta[1];
    document.body.dataset.activePage = name;
    $('#sidebar').classList.remove('open');
    if (name === 'prepare') renderLineups(true);
    if (name === 'library' && window.PlacarCatalog) window.PlacarCatalog.render(true);
    if (name === 'scenes') { renderVisuals(); setScenePanel(activeScenePanel); resizePreview(); }
    if (name === 'settings') { pollWindowsFeeder(); pollRemote(); pollRemotePanel(); }
    areas.forEach(area => { if (area.name === name && area.onOpen) area.onOpen(); });
  }

  function resizePreview() {
    const preview = $('.overlay-preview');
    if (!preview) return;
    preview.style.setProperty('--preview-scale', preview.clientWidth / 1920);
  }

  function copyRounds() {
    return penaltyRounds().map(round => ({ ...round, home: [...round.home], away: [...round.away] }));
  }

  function setKick(side, index, value) {
    const rounds = copyRounds();
    const round = rounds.find(item => item.id === activeGame().penalties.activeRoundId) || rounds[0];
    round[side][index] = value;
    lastPenaltyRender = '';
    queuePatch({ penalties: { rounds } });
  }

  function createEmptyGame(index) {
    const id = `game_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    return {
      id,
      name: `Jogo ${index}`,
      match: {
        competition: 'CAMPEONATO', competitionLogo: '', catalogCompetitionId: '', period: 'PRE_GAME', scoreHome: 0, scoreAway: 0,
        aggregateEnabled: false, aggregateHomeBase: 0, aggregateAwayBase: 0, additionalTime: 0,
        clock: { seconds: 0, running: false, startedAt: null, mode: 'countup', precision: 'seconds', displayMode: 'continuous' }
      },
      teams: {
        home: { name: 'TIME DA CASA', abbr: 'CAS', primary: '#e33b2f', secondary: '#111111', textColor: '#ffffff', crest: '', catalogTeamId: '', redCards: 0 },
        away: { name: 'TIME VISITANTE', abbr: 'FOR', primary: '#1769d2', secondary: '#ffffff', textColor: '#ffffff', crest: '', catalogTeamId: '', redCards: 0 }
      },
      penalties: {
        rounds: [{ id: 'round_1', name: 'Rodada 1', home: [null, null, null, null, null], away: [null, null, null, null, null] }],
        activeRoundId: 'round_1', syncBarColors: false, homeBarColor: '#ffffff', awayBarColor: '#ffffff',
        homeSuccess: '#27ff00', homeMiss: '#ff2d2d', awaySuccess: '#27ff00', awayMiss: '#ff2d2d',
        autoEnter: true, autoExit: true
      },
      lineups: {
        sourceMode: 'flashscore', sync: true, lastUpdate: 0, lastStatus: 'Aguardando escalações do Flashscore',
        home: {
          formation: '4-3-3', coach: '',
          starters: ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'].map(position => ({ number: '', name: '', position })),
          bench: []
        },
        away: {
          formation: '4-3-3', coach: '',
          starters: ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'].map(position => ({ number: '', name: '', position })),
          bench: []
        }
      },
      flashscore: {
        enabled: true, url: '', lastUpdate: 0, lastPage: '', lastStatus: 'Selecione o link da partida',
        urlRevision: 0, urlUpdatedAt: 0, urlUpdatedBy: '', feederMode: 'auto', feederDeviceId: '',
        sync: { teams: true, abbreviations: false, crests: true, competition: false, score: true, redCards: true, clock: true, period: true }
      }
    };
  }

  // Ao abrir o painel, o jogo em operação é o da cena principal.
  function openMainSceneGame() {
    const scoreboard = window.PlacarRules.mainVisual(state).modules.scoreboard || {};
    if (scoreboard.gameId && scoreboard.gameId !== activeGame().id && gameItems(state).some(game => game.id === scoreboard.gameId)) {
      selectGame(scoreboard.gameId);
    }
  }

  function selectGame(gameId) {
    if (gameId !== activeGame().id) queuePatch({ games: { activeId: gameId } });
  }

  async function poll() {
    if (pollBusy || saveBusy) return;
    pollBusy = true;
    try {
      const next = await api.state();
      $('#serverDot').classList.add('ok');
      $('#serverText').textContent = 'Servidor conectado';
      if (!state || Number(next.revision) !== lastRevision) {
        const firstLoad = !state;
        state = next;
        if (firstLoad) openMainSceneGame();
        lastRevision = Number(next.revision) || 0;
        lastPenaltyRender = '';
        renderAll();
      }
    } catch {
      $('#serverDot').classList.remove('ok');
      $('#serverText').textContent = 'Servidor desconectado';
    } finally { pollBusy = false; }
  }

  function bind() {
    $('#menuToggle').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
    $$('[data-page-target]').forEach(button => button.addEventListener('click', () => openPage(button.dataset.pageTarget)));
    $$('[data-scene-panel]').forEach(button => button.addEventListener('click', () => setScenePanel(button.dataset.scenePanel)));

    $('#activeGameSelect').addEventListener('change', event => {
      lastPenaltyRender = '';
      lastLineupRender = '';
      queuePatch({ games: { activeId: event.target.value } });
    });
    $('#activeGameName').addEventListener('input', event => {
      const items = clone(gameItems(state));
      const game = items.find(item => item.id === activeGame().id);
      game.name = String(event.target.value || '').slice(0, 60) || game.name;
      lastGameOptionsToken = '';
      queuePatch({ games: { activeId: game.id, items } }, 120);
    });
    $('#addGame').addEventListener('click', () => {
      const items = clone(gameItems(state));
      const game = createEmptyGame(items.length + 1);
      items.push(game);
      lastGameOptionsToken = '';
      queuePatch({ games: { activeId: game.id, items } });
    });
    $('#duplicateGame').addEventListener('click', () => {
      const items = clone(gameItems(state));
      const game = clone(activeGame());
      game.id = `game_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      game.name = `${String(game.name || 'Jogo').slice(0, 50)} — cópia`;
      game.flashscore.lastUpdate = 0;
      game.flashscore.lastPage = '';
      game.flashscore.urlRevision = 0;
      items.push(game);
      lastGameOptionsToken = '';
      queuePatch({ games: { activeId: game.id, items } });
    });
    $('#deleteGame').addEventListener('click', () => {
      const items = clone(gameItems(state));
      if (items.length <= 1) return toast('É preciso manter pelo menos um jogo.', true);
      const current = activeGame();
      if (!confirm(`Excluir “${current.name}” e suas configurações?`)) return;
      const filtered = items.filter(game => game.id !== current.id);
      lastGameOptionsToken = '';
      queuePatch({ games: { activeId: filtered[0].id, items: filtered } });
    });
    $('#flashscoreFeeder').addEventListener('change', event => {
      const value = event.target.value;
      if (value.startsWith('device:')) queuePatch({ flashscore: { feederMode: 'device', feederDeviceId: value.slice(7) } });
      else queuePatch({ flashscore: { feederMode: value, feederDeviceId: '' } });
      setTimeout(pollWindowsFeeder, 300);
    });

    $$('[data-bind]').forEach(input => {
      const event = input.type === 'range' || input.type === 'color' ? 'input' : 'change';
      input.addEventListener(event, () => patchPath(input.dataset.bind, inputValue(input), event === 'input' ? 90 : 0));
    });
    $('[data-bind="remote.enabled"]').addEventListener('change', () => setTimeout(pollRemote, 180));
    $('[data-bind="windowsFeeder.enabled"]').addEventListener('change', () => setTimeout(pollWindowsFeeder, 500));

    $('#restartWindowsFeeder').addEventListener('click', async () => {
      try {
        windowsFeederSnapshot = await api.restartWindowsFeeder();
        renderWindowsFeeder();
        toast('Alimentadores Windows reiniciados.');
      } catch (error) { toast(error.message, true); }
    });

    $('#refreshRemoteDevices').addEventListener('click', pollRemote);
    $('#settingsWorkspace').addEventListener('click', async event => {
      const approve = event.target.closest('[data-remote-approve]');
      const reject = event.target.closest('[data-remote-reject]');
      const revoke = event.target.closest('[data-remote-revoke]');
      if (!approve && !reject && !revoke) return;
      try {
        let result;
        if (approve) result = await api.remoteApprove(approve.dataset.remoteApprove);
        if (reject) result = await api.remoteReject(reject.dataset.remoteReject);
        if (revoke) {
          if (!confirm('Revogar o acesso deste aparelho? Ele precisará ser autorizado novamente.')) return;
          result = await api.remoteRevoke(revoke.dataset.remoteRevoke);
        }
        remoteSnapshot = result.devices || await api.remoteDevices();
        renderRemote();
        toast(approve ? 'Aparelho autorizado.' : reject ? 'Pedido recusado.' : 'Acesso revogado.');
      } catch (error) {
        toast(error.message, true);
      }
    });

    $('#visualSelect').addEventListener('change', event => queuePatch({ visuals: { activeId: event.target.value } }));
    $('#visualName').addEventListener('input', event => patchActiveVisual(visual => {
      visual.name = String(event.target.value || '').slice(0, 60);
      lastVisualOptionsToken = '';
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
      const next = event.target.value === 'simplified' ? 'simplified' : 'standard';
      const wasStandardDefault = module.template !== 'simplified' && Number(module.x) === 960 && Number(module.y) === 36 && Number(module.scale) === .55;
      const wasSimplifiedDefault = module.template === 'simplified' && Number(module.x) === 1072 && Number(module.y) === 183 && Number(module.scale) === 1;
      module.template = next;
      if (next === 'simplified') {
        module.width = 1040;
        if (wasStandardDefault) Object.assign(module, { x: 1072, y: 183, scale: 1, penaltyX: 1072, penaltyY: 183, penaltyScale: 1 });
      } else {
        module.width = 1460;
        if (wasSimplifiedDefault) Object.assign(module, { x: 960, y: 36, scale: .55, penaltyX: 960, penaltyY: 262, penaltyScale: 1 });
      }
    }));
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
      toast('Design do background e do chat aplicado a todos os visuais.');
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
      lastVisualOptionsToken = '';
      queuePatch({ visuals: { activeId: id, items } });
    });
    $('#duplicateVisual').addEventListener('click', () => {
      const items = cloneVisualItems();
      const source = activeVisual();
      const duplicate = JSON.parse(JSON.stringify(source));
      duplicate.id = `visual_${Date.now().toString(36)}`;
      duplicate.name = `${String(source.name || 'Visual').slice(0, 52)} — cópia`;
      items.push(duplicate);
      lastVisualOptionsToken = '';
      queuePatch({ visuals: { activeId: duplicate.id, items } });
    });
    $('#deleteVisual').addEventListener('click', () => {
      const items = cloneVisualItems();
      if (items.length <= 1) return;
      const current = activeVisual();
      if (!confirm(`Excluir “${current.name}”? A URL dessa saída deixará de existir.`)) return;
      const filtered = items.filter(item => item.id !== current.id);
      lastVisualOptionsToken = '';
      queuePatch({ visuals: { activeId: filtered[0].id, items: filtered } });
    });

    async function copyActiveOverlayUrl() {
      const url = activeOverlayUrl();
      try { await navigator.clipboard.writeText(url); toast('URL exclusiva do visual copiada.'); }
      catch { toast(`Use ${url}`, true); }
    }
    $('#copyVisualUrl').addEventListener('click', copyActiveOverlayUrl);

    $$('[data-image-path]').forEach(input => input.addEventListener('change', async () => {
      try {
        const value = await fileToDataUrl(input.files[0]);
        patchPath(input.dataset.imagePath, value);
        input.value = '';
      } catch (error) { toast(error.message, true); }
    }));

    $$('[data-clear-path]').forEach(button => button.addEventListener('click', () => patchPath(button.dataset.clearPath, '')));

    $$('[data-score]').forEach(button => button.addEventListener('click', () => {
      const key = button.dataset.score === 'home' ? 'scoreHome' : 'scoreAway';
      const value = Math.max(0, (Number(activeGame().match[key]) || 0) + Number(button.dataset.delta));
      queuePatch({ match: { [key]: value } });
    }));

    $('#showScoreboard').addEventListener('click', () => queuePatch({ visual: { scoreboardVisible: true } }));
    $('#hideScoreboard').addEventListener('click', () => queuePatch({ visual: { scoreboardVisible: false } }));

    $('#clockStart').addEventListener('click', () => {
      const clock = activeGame().match.clock;
      if (clock.mode === 'manual') return toast('Troque o modo do relógio para crescente ou regressivo.', true);
      if (!clock.running) queuePatch({ match: { clock: { ...clock, running: true, startedAt: Date.now(), precision: 'seconds' } } });
    });
    $('#clockPause').addEventListener('click', () => {
      const clock = activeGame().match.clock;
      if (!clock.running) return;
      queuePatch({ match: { clock: { ...clock, seconds: clockSeconds(clock), running: false, startedAt: null } } });
    });
    $('#clockReset').addEventListener('click', () => queuePatch({ match: { clock: { ...activeGame().match.clock, seconds: 0, running: false, startedAt: null, precision: 'seconds' } } }));
    $$('[data-clock-delta]').forEach(button => button.addEventListener('click', () => {
      const clock = activeGame().match.clock;
      const seconds = Math.max(0, clockSeconds(clock) + Number(button.dataset.clockDelta));
      queuePatch({ match: { clock: { ...clock, seconds, running: false, startedAt: null, precision: 'seconds' } } });
    }));
    $('#clockSet').addEventListener('click', () => {
      const seconds = parseClock($('#clockSetValue').value);
      if (seconds == null) return toast('Informe o tempo no formato MM:SS.', true);
      queuePatch({ match: { clock: { ...activeGame().match.clock, seconds, running: false, startedAt: null, precision: 'seconds' } } });
    });

    function openPenaltiesPanel() {
      openPage('live');
      const panel = $('#livePenaltyPanel');
      panel.open = true;
      requestAnimationFrame(() => panel.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
    function enterPenalties() {
      queuePatch({ visual: { scoreboardVisible: true }, match: { period: 'PENALTIES', clock: { ...activeGame().match.clock, running: false, startedAt: null } } });
      openPenaltiesPanel();
    }
    $('#waitPenalties').addEventListener('click', () => queuePatch({
      visual: { scoreboardVisible: true },
      match: { period: 'PENALTY_WAIT', clock: { ...activeGame().match.clock, running: false, startedAt: null } }
    }));
    $('#enterPenalties').addEventListener('click', enterPenalties);
    $('#enterPenaltiesQuick').addEventListener('click', openPenaltiesPanel);
    $('#exitPenalties').addEventListener('click', () => queuePatch({ match: { period: 'FINISHED' } }));

    function showLineup(presentation, mode = $('#lineupQuickSide').value) {
      patchActiveVisual(visual => {
        if (!visual.modules) visual.modules = {};
        if (!visual.modules.lineup) visual.modules.lineup = {};
        Object.assign(visual.modules.lineup, {
          enabled: true,
          gameId: activeGame().id,
          mode,
          presentation,
          playId: Date.now(),
          x: Number.isFinite(Number(visual.modules.lineup.x)) ? Number(visual.modules.lineup.x) : 960,
          y: Number.isFinite(Number(visual.modules.lineup.y)) ? Number(visual.modules.lineup.y) : 58,
          scale: Number(visual.modules.lineup.scale) || .9,
          showBench: visual.modules.lineup.showBench !== false,
          showCoach: visual.modules.lineup.showCoach !== false
        });
      });
      const labels = { sequence: 'Apresentação completa', board: 'Quadro tático', starters: 'Lista de titulares', bench: 'Lista de reservas' };
      toast(`${labels[presentation] || 'Escalação'} ${mode === 'both' ? 'dos dois times' : mode === 'home' ? 'da casa' : 'do visitante'} exibida.`);
    }
    $('#playLineupSequence').addEventListener('click', () => showLineup('sequence'));
    $('#showLineupBoard').addEventListener('click', () => showLineup('board'));
    $('#showLineupBoth').addEventListener('click', () => showLineup('board', 'both'));
    $('#showLineupStarters').addEventListener('click', () => showLineup('starters'));
    $('#showLineupBench').addEventListener('click', () => showLineup('bench'));
    function replayLineup() {
      patchActiveVisual(visual => {
        if (!visual.modules) visual.modules = {};
        if (!visual.modules.lineup) visual.modules.lineup = {};
        visual.modules.lineup.enabled = true;
        visual.modules.lineup.playId = Date.now();
      });
      toast('Apresentação reiniciada.');
    }
    $('#replayLineup').addEventListener('click', replayLineup);
    $('#visualLineupReplay').addEventListener('click', replayLineup);
    $('#hideLineup').addEventListener('click', () => patchActiveVisual(visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.lineup) visual.modules.lineup = {};
      visual.modules.lineup.enabled = false;
    }));

    $('#lineupTeamSelect').addEventListener('change', event => {
      lineupEditorSide = event.target.value === 'away' ? 'away' : 'home';
      lastLineupRender = '';
      renderLineups(true);
      if (window.PlacarCatalog) window.PlacarCatalog.render(true);
    });
    $('#lineupSourceMode').addEventListener('change', event => {
      const sourceMode = ['flashscore', 'catalog', 'manual'].includes(event.target.value) ? event.target.value : 'manual';
      const lineups = editableLineups();
      lineups.sourceMode = sourceMode;
      lineups.sync = sourceMode === 'flashscore';
      lineups.lastStatus = sourceMode === 'flashscore'
        ? 'Aguardando escalações do Flashscore'
        : sourceMode === 'catalog'
          ? 'Selecione uma equipe do banco esportivo'
          : 'Edição manual ativa';
      lastLineupRender = '';
      queuePatch({ lineups });
      if (window.PlacarCatalog) window.PlacarCatalog.render(true);
    });
    $('#lineupFormation').addEventListener('input', event => patchLineup(lineups => {
      lineups[lineupEditorSide].formation = String(event.target.value || '').slice(0, 20);
    }, 120));
    $('#lineupCoach').addEventListener('input', event => patchLineup(lineups => {
      lineups[lineupEditorSide].coach = String(event.target.value || '').slice(0, 100);
    }, 120));
    function editLineupPlayer(event) {
      const catalogSelect = event.target.closest('[data-lineup-catalog-player]');
      if (catalogSelect) {
        const lineups = editableLineups();
        const lineupTeam = lineups[lineupEditorSide];
        const list = catalogSelect.dataset.lineupList === 'bench' ? 'bench' : 'starters';
        const index = Number(catalogSelect.dataset.lineupIndex);
        const catalogTeamId = lineupTeam.catalogTeamId || activeGame().teams[lineupEditorSide].catalogTeamId;
        const player = (state.catalog && state.catalog.players || []).find(item => item.id === catalogSelect.value);
        const membership = player && (player.memberships || []).find(item => item.teamId === catalogTeamId) || {};
        const fallbackPosition = lineupTeam[list][index] && lineupTeam[list][index].position || '';
        lineupTeam[list][index] = player ? {
          catalogPlayerId: player.id, number: membership.number || player.number || '', name: player.name,
          position: membership.position || player.position || fallbackPosition, photo: membership.photo || player.photo || ''
        } : { catalogPlayerId: '', number: '', name: '', position: fallbackPosition, photo: '' };
        lineups.sourceMode = 'catalog';
        lineups.sync = false;
        lineups.lastStatus = 'Escalação escolhida no banco esportivo';
        lastLineupRender = '';
        queuePatch({ lineups });
        return;
      }
      const input = event.target.closest('[data-lineup-player-field]');
      if (!input) return;
      patchLineup(lineups => {
        const team = lineups[lineupEditorSide];
        const list = input.dataset.lineupList === 'bench' ? 'bench' : 'starters';
        const index = Number(input.dataset.lineupIndex);
        if (!team || !Array.isArray(team[list]) || !team[list][index]) return;
        team[list][index][input.dataset.lineupPlayerField] = String(input.value || '').slice(0, 80);
      }, event.type === 'input' ? 120 : 0);
    }
    $('#lineupStarterList').addEventListener('input', editLineupPlayer);
    $('#lineupStarterList').addEventListener('change', editLineupPlayer);
    $('#lineupBenchList').addEventListener('input', editLineupPlayer);
    $('#addLineupBench').addEventListener('click', () => patchLineup(lineups => {
      const bench = lineups[lineupEditorSide].bench;
      if (bench.length >= 24) return;
      bench.push({ number: '', name: '', position: '' });
      lastLineupRender = '';
    }));
    $('#lineupBenchList').addEventListener('click', event => {
      const remove = event.target.closest('[data-remove-lineup-bench]');
      if (!remove) return;
      patchLineup(lineups => {
        lineups[lineupEditorSide].bench.splice(Number(remove.dataset.removeLineupBench), 1);
        lastLineupRender = '';
      });
    });
    $('#resetLineupTeam').addEventListener('click', () => {
      if (!confirm(`Limpar a escalação do ${lineupEditorSide === 'home' ? 'time da casa' : 'time visitante'}?`)) return;
      patchLineup(lineups => {
        lineups[lineupEditorSide] = blankLineupTeam();
        lastLineupRender = '';
      });
    });

    $('#addPenaltyRound').addEventListener('click', () => {
      const rounds = copyRounds();
      const index = rounds.length + 1;
      const id = `round_${Date.now()}`;
      rounds.push({ id, name: `Rodada ${index}`, home: [null, null, null, null, null], away: [null, null, null, null, null] });
      lastPenaltyRender = '';
      queuePatch({ penalties: { rounds, activeRoundId: id } });
    });

    $('#penaltyRoundTabs').addEventListener('click', event => {
      const select = event.target.closest('[data-select-round]');
      if (select) return queuePatch({ penalties: { activeRoundId: select.dataset.selectRound } });
      const remove = event.target.closest('[data-remove-round]');
      if (!remove || penaltyRounds().length === 1) return;
      const rounds = copyRounds().filter(round => round.id !== remove.dataset.removeRound);
      const activeRoundId = activeGame().penalties.activeRoundId === remove.dataset.removeRound ? rounds[0].id : activeGame().penalties.activeRoundId;
      lastPenaltyRender = '';
      queuePatch({ penalties: { rounds, activeRoundId } });
    });

    $('#penaltyWorkspace').addEventListener('click', event => {
      const kick = event.target.closest('[data-kick-side]');
      if (kick) {
        const value = kick.dataset.kickValue === 'null' ? null : kick.dataset.kickValue === 'true';
        return setKick(kick.dataset.kickSide, Number(kick.dataset.kickIndex), value);
      }
      const add = event.target.closest('[data-add-kick]');
      if (add) {
        const rounds = copyRounds();
        const round = rounds.find(item => item.id === activeGame().penalties.activeRoundId) || rounds[0];
        round[add.dataset.addKick].push(null);
        lastPenaltyRender = '';
        queuePatch({ penalties: { rounds } });
      }
    });

    $('#resetPenalties').addEventListener('click', () => {
      if (!confirm('Zerar todas as rodadas de pênaltis?')) return;
      const rounds = [{ id: 'round_1', name: 'Rodada 1', home: [null, null, null, null, null], away: [null, null, null, null, null] }];
      lastPenaltyRender = '';
      queuePatch({ penalties: { rounds, activeRoundId: 'round_1' } });
    });

    $('#copyOverlay').addEventListener('click', copyActiveOverlayUrl);

    $('#startRemotePanel').addEventListener('click', async () => {
      if (remotePanelActionBusy) return;
      remotePanelActionBusy = true;
      remotePanelSnapshot = {
        ...(remotePanelSnapshot || { available: true }),
        active: true,
        phase: 'starting',
        detail: 'Preparando um acesso protegido…',
        url: ''
      };
      renderRemotePanel();
      try {
        remotePanelSnapshot = await api.remotePanelStart();
        renderRemotePanel();
        toast('Link protegido criado.');
      } catch (error) {
        toast(error.message, true);
        await pollRemotePanel();
      } finally {
        remotePanelActionBusy = false;
        renderRemotePanel();
      }
    });

    $('#stopRemotePanel').addEventListener('click', async () => {
      if (remotePanelActionBusy) return;
      remotePanelActionBusy = true;
      renderRemotePanel();
      try {
        remotePanelSnapshot = await api.remotePanelStop();
        renderRemotePanel();
        toast('Link de controle remoto encerrado.');
      } catch (error) {
        toast(error.message, true);
      } finally {
        remotePanelActionBusy = false;
        renderRemotePanel();
      }
    });

    $('#copyRemotePanelUrl').addEventListener('click', async () => {
      const url = String(remotePanelSnapshot && remotePanelSnapshot.url || '');
      if (!url) return;
      try { await navigator.clipboard.writeText(url); toast('Link protegido copiado.'); }
      catch { toast(`Copie o endereço exibido: ${url}`, true); }
    });

    $('#openRemotePanelUrl').addEventListener('click', () => {
      const url = String(remotePanelSnapshot && remotePanelSnapshot.url || '');
      if (url) window.open(url, '_blank', 'noopener');
    });

    $('#openFlashscore').addEventListener('click', () => {
      const value = String(activeGame().flashscore.url || '').trim();
      try {
        const url = new URL(value);
        if (!url.hostname.endsWith('flashscore.com.br')) throw new Error();
        window.open(url.href, '_blank', 'noopener');
      } catch { toast('Cole um link válido de jogo do Flashscore.', true); }
    });

    $('#exportState').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `placar-studio-live-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
    });

    $('#importState').addEventListener('change', async event => {
      try {
        const parsed = JSON.parse(await event.target.files[0].text());
        if (!parsed.match || !parsed.teams || !parsed.visual || !parsed.penalties) throw new Error('Backup incompatível.');
        state = await api.saveState(parsed);
        lastRevision = Number(state.revision) || 0;
        lastPenaltyRender = '';
        renderAll();
        toast('Backup importado.');
      } catch (error) { toast(error.message, true); }
      event.target.value = '';
    });

    $('#resetState').addEventListener('click', async () => {
      if (!confirm('Restaurar jogos, visuais, configurações e todo o banco esportivo? Exporte um backup antes se quiser recuperar esses dados.')) return;
      try {
        state = await api.reset();
        lastRevision = Number(state.revision) || 0;
        lastPenaltyRender = '';
        renderAll();
        toast('Configurações restauradas.');
      } catch (error) { toast(error.message, true); }
    });

    document.addEventListener('keydown', event => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName)) return;
      if (event.key === 'F12') {
        event.preventDefault();
        queuePatch({ visual: { scoreboardVisible: false } });
      }
      if (event.code === 'Space') {
        event.preventDefault();
        if (activeGame().match.clock.running) $('#clockPause').click(); else $('#clockStart').click();
      }
    });

    window.addEventListener('resize', resizePreview);
    if (window.ResizeObserver) new ResizeObserver(resizePreview).observe($('.overlay-preview'));
  }

  window.PlacarControl = {
    getState: () => state,
    activeGame,
    activeVisual,
    queuePatch,
    patchPath,
    toast,
    renderAll,
    openPage,
    registerArea,
    selectGame,
    displayImage,
    clone,
    deepMerge,
    $,
    $
  };

  async function start() {
    bind();
    areas.forEach(area => { if (area.bind) area.bind(); });
    openPage('live');
    setScenePanel('scoreboard');
    resizePreview();
    await poll();
    if (window.PlacarCatalog) window.PlacarCatalog.init(window.PlacarControl);
    await pollRemote();
    await pollRemotePanel();
    await pollWindowsFeeder();
    setInterval(poll, 600);
    setInterval(pollRemote, 1000);
    setInterval(pollRemotePanel, 1500);
    setInterval(pollWindowsFeeder, 2000);
    setInterval(() => { renderLive(); renderFlashscore(); }, 250);
  }

  document.addEventListener('DOMContentLoaded', () => start().catch(error => toast(error.message, true)));
})();
