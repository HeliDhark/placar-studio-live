(function () {
  'use strict';

  // Preparar jogo: passos que não travam e escolha de fonte (SofaScore, Banco ou Manual) por lado.
  const control = window.PlacarControl;
  const rules = window.PlacarRules;
  const apply = window.PlacarCatalogApply;
  const { gameItems } = window.Placar;
  const { $, $$ } = control;
  const defaultNames = { home: 'TIME DA CASA', away: 'TIME VISITANTE' };
  const steps = ['game', 'teams', 'competition', 'lineup'];
  const uiSource = { home: '', away: '', competition: '' };
  let activeStep = 'game';
  let lastGameId = '';
  let lastResultsToken = '';

  const state = () => control.getState();
  const { queuePatch, patchPath, toast, activeGame, displayImage, clone: cloneValue, deepMerge, inputValue, safeObject, api, readPath, fileToDataUrl } = { ...control, ...window.Placar };

  // ---- Dados do jogo, alimentador e editor de escalação ----
  let lastLineupRender = '';
  let lineupEditorSide = 'home';
  let lastFeederOptionsToken = '';
  function renderFeederOptions() {
    const select = $('#feederMode');
    if (!select || !state()) return;
    const config = activeGame().sofascore || {};
    const current = config.feederMode || 'auto';
    const token = current;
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
    select.value = current;
  }

  function blankLineupTeam() {
    return {
      formation: '4-3-3', coach: '', coachId: '', coachPhoto: '', catalogTeamId: '',
      starters: ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'].map(position => ({ catalogPlayerId: '', number: '', name: '', position, photo: '', captain: false, yellowCards: 0 })),
      bench: []
    };
  }

  // Fonte da escalação de um lado; estados antigos sem fonte por lado usam o modo do jogo.
  function lineupSource(lineups, side = lineupEditorSide) {
    const sources = ['sofascore', 'catalog', 'manual'];
    const team = lineups && lineups[side] || {};
    if (sources.includes(team.source)) return team.source;
    if (lineups && sources.includes(lineups.sourceMode)) return lineups.sourceMode;
    return lineups && lineups.sync === false ? 'manual' : 'sofascore';
  }

  function editableLineups() {
    const source = activeGame().lineups || { sync: true, home: blankLineupTeam(), away: blankLineupTeam() };
    return cloneValue(source);
  }

  function lineupPlayerRow(player, index, list) {
    const row = document.createElement('div');
    row.className = `lineup-player-row${list === 'bench' ? ' bench' : ''}`;
    row.dataset.list = list;
    row.dataset.index = index;
    // Só a alça arrasta (senão não dá para selecionar o texto dos campos).
    const handle = document.createElement('span');
    handle.setAttribute('role', 'button');
    handle.tabIndex = 0;
    handle.className = 'lineup-handle';
    handle.textContent = '⇄';
    handle.title = 'Arraste para trocar de lugar (ou clique aqui e depois no outro)';
    handle.dataset.lineupSwap = '1';
    handle.addEventListener('pointerdown', () => { row.draggable = true; });
    ['pointerup', 'pointercancel'].forEach(type => handle.addEventListener(type, () => { row.draggable = false; }));
    row.addEventListener('dragend', () => { row.draggable = false; });
    const number = document.createElement('input');
    number.value = player.number || '';
    number.maxLength = 4;
    number.placeholder = list === 'bench' ? 'Nº' : String(index + 1);
    number.dataset.lineupList = list;
    number.dataset.lineupIndex = index;
    number.dataset.lineupPlayerField = 'number';
    let name;
    const lineups = activeGame().lineups || {};
    const catalogMode = lineupSource(lineups) === 'catalog' && window.PlacarCatalog;
    if (catalogMode) {
      name = document.createElement('select');
      name.className = 'player-catalog-select';
      name.dataset.lineupCatalogPlayer = '1';
      const empty = document.createElement('option');
      empty.value = '';
      empty.textContent = list === 'bench' ? 'Escolha o reserva' : `Escolha o titular ${index + 1}`;
      name.appendChild(empty);
      const teamId = lineups[lineupEditorSide] && lineups[lineupEditorSide].catalogTeamId || activeGame().teams[lineupEditorSide].catalogTeamId;
      const team = (state().catalog && state().catalog.teams || []).find(item => item.id === teamId);
      const roster = team ? window.PlacarCatalog.rosterForTeam(team) : [];
      roster.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).forEach(playerOption => {
        const option = document.createElement('option');
        option.value = playerOption.id;
        option.textContent = `${playerOption.number ? `${playerOption.number} · ` : ''}${playerOption.name}`;
        name.appendChild(option);
      });
      // Jogadores Roblox de fora do elenco (e o escolhido, se for um deles).
      const rosterIds = new Set(roster.map(item => item.id));
      const others = (catalog().players || []).filter(item => !rosterIds.has(item.id) && (apply.isRoblox(item) || item.id === player.catalogPlayerId)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      if (others.length) {
        const group = document.createElement('optgroup');
        group.label = 'Jogadores Roblox';
        others.forEach(item => group.appendChild(new Option(item.name, item.id)));
        name.appendChild(group);
      }
      name.value = player.catalogPlayerId || '';
    } else {
      name = document.createElement('input');
      name.value = player.name || '';
      name.maxLength = 80;
      name.placeholder = list === 'bench' ? 'Nome do reserva' : `Titular ${index + 1}`;
      name.dataset.lineupPlayerField = 'name';
      name.setAttribute('list', 'lineupNames');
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

      const capBtn = document.createElement('button');
      capBtn.type = 'button';
      capBtn.className = `button lineup-badge-btn lineup-cap-btn${player.captain ? ' active' : ''}`;
      capBtn.textContent = 'C';
      capBtn.title = player.captain ? 'Capitão da equipe (clique para remover)' : 'Definir como capitão';
      capBtn.dataset.lineupAction = 'toggleCaptain';
      capBtn.dataset.lineupList = list;
      capBtn.dataset.lineupIndex = index;

      const cardsBtn = document.createElement('button');
      cardsBtn.type = 'button';
      const cards = Math.max(0, Math.min(3, parseInt(player.yellowCards, 10) || 0));
      cardsBtn.className = `button lineup-badge-btn lineup-cards-btn${cards > 0 ? ' active' : ''}`;
      cardsBtn.textContent = cards > 0 ? '🟨'.repeat(cards) : '—';
      cardsBtn.title = `Cartões amarelos: ${cards} (clique para alternar 0-3)`;
      cardsBtn.dataset.lineupAction = 'cycleCards';
      cardsBtn.dataset.lineupList = list;
      cardsBtn.dataset.lineupIndex = index;

      const slot = document.createElement('span');
      slot.className = 'starter-index';
      slot.textContent = String(index + 1);
      row.append(handle, number, name, position, capBtn, cardsBtn, slot);
    } else {
      const position = document.createElement('select');
      [['', 'Linha'], ['GK', 'Goleiro']].forEach(([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        position.appendChild(option);
      });
      position.value = player.position === 'GK' ? 'GK' : '';
      position.dataset.lineupList = list;
      position.dataset.lineupIndex = index;
      position.dataset.lineupPlayerField = 'position';

      const cardsBtn = document.createElement('button');
      cardsBtn.type = 'button';
      const cards = Math.max(0, Math.min(3, parseInt(player.yellowCards, 10) || 0));
      cardsBtn.className = `button lineup-badge-btn lineup-cards-btn${cards > 0 ? ' active' : ''}`;
      cardsBtn.textContent = cards > 0 ? '🟨'.repeat(cards) : '—';
      cardsBtn.title = `Cartões amarelos: ${cards} (clique para alternar 0-3)`;
      cardsBtn.dataset.lineupAction = 'cycleCards';
      cardsBtn.dataset.lineupList = list;
      cardsBtn.dataset.lineupIndex = index;

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.title = 'Remover reserva';
      remove.dataset.removeLineupBench = index;
      row.append(handle, number, name, position, cardsBtn, remove);
    }
    return row;
  }

  function renderLineupStatus() {
    const lineups = activeGame().lineups || {};
    const panel = $('#lineupSyncStatus');
    const title = $('strong', panel);
    const detail = $('small', panel);
    panel.classList.remove('connected', 'stale');
    const sourceMode = lineupSource(lineups);
    if (sourceMode === 'catalog') {
      panel.classList.add('connected');
      title.textContent = 'Banco esportivo ativo';
      detail.textContent = lineups.lastStatus || 'Escolha o elenco e os jogadores que formarão esta escalação.';
    } else if (sourceMode === 'manual') {
      panel.classList.add('stale');
      title.textContent = 'Edição manual ativa';
      detail.textContent = 'A leitura automática da escalação deste time está pausada; o outro time e os dados do jogo continuam sincronizados.';
    } else if (lineups.lastUpdate) {
      panel.classList.add('connected');
      title.textContent = 'Escalações sincronizadas';
      detail.textContent = lineups.lastStatus || 'Titulares, reservas e treinador recebidos.';
    } else {
      title.textContent = 'Aguardando escalações';
      detail.textContent = lineups.lastStatus || 'O alimentador tentará abrir e ler a aba de escalações do jogo.';
    }
  }

  function renderTactics(team, count) {
    const presets = ['2-2','1-2-1','2-2-1','3-2','2-3-1','3-2-1','2-3-2','3-3-1','3-3-2','3-4-1','4-3-2','3-4-2','4-3-3','4-4-2','4-2-3-1','3-5-2'];
    const choices = presets.filter(text => text.split('-').reduce((sum, n) => sum + Number(n), 0) === count - 1);
    const quick = $('#lineupQuickFormation');
    quick.replaceChildren(new Option('Escolher formação', ''), ...choices.map(text => new Option(text, text)));
    quick.value = choices.includes(team.formation) ? team.formation : '';
    const starters = (team.starters || []).slice(0, count);
    const lines = window.Placar.lineupLines({ ...team, starters });
    const spots = window.Placar.lineupPitch(lines);
    const board = $('#lineupPitchBoard');
    const sideTeam = (activeGame() && activeGame().teams && activeGame().teams[lineupEditorSide]) || {};
    board.style.setProperty('--tp-color', sideTeam.primary || '#2563eb');
    const buttons = lines.flat().map((player, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.draggable = true;
      button.dataset.list = 'starters';
      button.dataset.index = starters.indexOf(player);
      button.dataset.lineupSwap = '';
      button.className = `tactics-player${i === 0 || player.position === 'GK' ? ' is-gk' : ''}`;
      button.style.left = (50 + (spots[i].x + 10) / 5.5) + '%';
      button.style.bottom = (7 - spots[i].y / 6.5) + '%';
      button.title = player.name || `Titular ${starters.indexOf(player) + 1}`;
      const num = document.createElement('span');
      num.className = 'tp-num';
      num.textContent = player.number || String(starters.indexOf(player) + 1);
      const name = document.createElement('span');
      name.className = 'tp-name';
      name.textContent = window.Placar.shortPlayerName(player.name) || '—';
      button.append(num, name);
      return button;
    });
    board.replaceChildren(...buttons);
  }

  function renderLineups(force = false) {
    if (!state()) return;
    renderLineupStatus();
    const editor = $('#lineupEditor');
    const focused = document.activeElement;
    const typingInEditor = Boolean(focused && editor.contains(focused) && /^(INPUT|TEXTAREA)$/.test(focused.tagName));
    if (!force && typingInEditor) return;
    const game = activeGame();
    const lineups = game.lineups || { home: blankLineupTeam(), away: blankLineupTeam() };
    const sourceMode = lineupSource(lineups);
    $('#lineupSourceMode').value = sourceMode;
    $('#lineupSourceLabel').textContent = lineupEditorSide === 'away' ? 'Fonte do visitante' : 'Fonte da casa';
    $('#lineupCatalogLoader').classList.toggle('active', sourceMode === 'catalog');
    const team = lineups[lineupEditorSide] || blankLineupTeam();
    const token = JSON.stringify([game.id, game.match.playersPerSide, lineupEditorSide, team, sourceMode, state().catalog]);
    if (!force && token === lastLineupRender) return;
    lastLineupRender = token;
    $('#lineupTeamSelect').value = lineupEditorSide;
    $('#lineupEditorTeamName').textContent = game.teams[lineupEditorSide].name || (lineupEditorSide === 'home' ? 'Time da casa' : 'Time visitante');
    $('#lineupFormation').value = team.formation || '';
    $('#lineupCoach').value = team.coach || '';
    // Sugestões ao digitar: o elenco do time (no manual).
    const rosterTeam = (catalog().teams || []).find(item => item.id === (team.catalogTeamId || game.teams[lineupEditorSide].catalogTeamId));
    $('#lineupNames').replaceChildren(...(rosterTeam ? apply.rosterForTeam(catalog(), rosterTeam) : []).map(player => new Option(player.name, player.name)), ...(catalog().players || []).filter(apply.isRoblox).map(player => { const option = document.createElement('option'); option.value = player.name; option.label = 'Roblox'; return option; }));
    $('#refreshCatalogLineup').hidden = !rosterTeam;
    const starters = $('#lineupStarterList');
    starters.textContent = '';
    const perSide = apply.playersPerSide(game.match.playersPerSide);
    $('#lineupPerSide').value = String(perSide);
    renderTactics(team, perSide);
    (team.starters || []).slice(0, perSide).forEach((player, index) => starters.appendChild(lineupPlayerRow(player, index, 'starters')));
    const bench = $('#lineupBenchList');
    bench.textContent = '';
    (team.bench || []).forEach((player, index) => bench.appendChild(lineupPlayerRow(player, index, 'bench')));
    $('#lineupBenchEmpty').hidden = Boolean((team.bench || []).length);
    $('#lineupBenchMax').value = String(apply.benchMaxOf(team.benchMax));
    const lineupSaveBtn = $('#saveLineupToCatalog');
    if (lineupSaveBtn) {
      const match = window.PlacarCatalogApply ? window.PlacarCatalogApply.findTeamMatch(catalog(), {
        id: game.teams[lineupEditorSide].catalogTeamId || lineups[lineupEditorSide]?.catalogTeamId,
        sofascoreId: game.sofascore?.[`${lineupEditorSide}ExternalId`],
        name: game.teams[lineupEditorSide].name
      }) : null;
      lineupSaveBtn.textContent = match ? 'Atualizar time no Banco' : 'Salvar time no Banco';
      lineupSaveBtn.title = match ? `Atualizar "${match.name}" no Banco esportivo com esta escalação` : 'Salvar time e escalação no Banco esportivo';
    }
  }

  function patchLineup(update, delay = 0) {
    const lineups = editableLineups();
    const wasAutomatic = lineupSource(lineups) === 'sofascore';
    update(lineups);
    // Só o SofaScore vira manual (para não ser trocado por cima); o time do Banco continua ligado ao Banco.
    if (wasAutomatic || lineupSource(lineups) !== 'catalog') lineups[lineupEditorSide].source = 'manual';
    queuePatch({ lineups }, delay);
    renderTactics(lineups[lineupEditorSide], apply.playersPerSide(activeGame().match.playersPerSide));
    if (wasAutomatic) toast('Edição manual ativada para esta escalação.');
  }

  function renderSofaScore() {
    if (!state()) return;
    const config = activeGame().sofascore || {};
    const panel = $('#sofascoreConnection');
    if (!panel) return;
    const title = $('strong', panel);
    const detail = $('small', panel);
    const age = Date.now() - Number(config.lastUpdate || 0);
    panel.classList.remove('connected', 'stale');
    if (!config.enabled) {
      title.textContent = 'Automação SofaScore pausada';
      detail.textContent = 'Os controles manuais continuam funcionando.';
    } else if (!String(config.url || '').trim()) {
      title.textContent = 'Selecione um jogo do SofaScore';
      detail.textContent = 'Cole o link exato do jogo no SofaScore para sincronizar.';
    } else if (config.lastUpdate && age < 20000) {
      panel.classList.add('connected');
      title.textContent = 'SofaScore conectado';
      detail.textContent = `${config.lastStatus || 'Página conectada'} · atualizado agora`;
    } else if (config.lastUpdate) {
      panel.classList.add('stale');
      title.textContent = 'Conexão interrompida';
      detail.textContent = `${config.lastStatus || 'Última leitura'} · alimentador reiniciará a leitura`;
    } else {
      title.textContent = 'Aguardando conexão';
      detail.textContent = 'O alimentador do Windows conectará nesta URL em segundo plano.';
    }
    renderBancoStatus(config);
  }

  // O que o link reconheceu no Banco: a competição e os times ligados sozinhos (pelo ID do SofaScore).
  function renderBancoStatus(config) {
    const box = $('#sofascoreBancoStatus');
    if (!box) return;
    const game = activeGame();
    const data = (window.PlacarCatalog && window.PlacarCatalog.catalogData()) || {};
    const find = (list, id) => (data[list] || []).find(item => item.id === id);
    if (!String(config.url || '').trim() || !config.lastUpdate) { box.textContent = ''; return; }
    const competition = find('competitions', game.match.catalogCompetitionId);
    const parts = [competition ? `${competition.name} ✓`
      : `${game.match.competition || 'Competição'} — não está no Banco${config.tournamentId ? ` (crie a competição com o ID ${config.tournamentId} no SofaScore)` : ''}`];
    ['home', 'away'].forEach(side => {
      const team = find('teams', game.teams[side].catalogTeamId);
      parts.push(team ? `${team.name} ✓` : `${game.teams[side].name} — não está no Banco`);
    });
    box.textContent = `No Banco: ${parts.join(' · ')}`;
  }

  function createEmptyGame(index) {
    const id = `game_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    return {
      id,
      name: `Jogo ${index}`,
      match: {
        competition: 'CAMPEONATO', competitionLogo: '', catalogCompetitionId: '', period: 'PRE_GAME', scoreHome: 0, scoreAway: 0,
        aggregateEnabled: false, aggregateHomeBase: 0, aggregateAwayBase: 0, additionalTime: 0, halfMinutes: 45, extraMinutes: 15, playersPerSide: 11,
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
        sourceMode: 'sofascore', sync: true, lastUpdate: 0, lastStatus: 'Aguardando escalações do SofaScore',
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
      sofascore: {
        enabled: true, url: '', lastUpdate: 0, lastPage: '', lastStatus: 'Selecione o link do jogo',
        urlRevision: 0, urlUpdatedAt: 0, urlUpdatedBy: '', feederMode: 'auto', feederDeviceId: '',
        sync: { teams: true, abbreviations: true, crests: true, colors: true, presentation: true, competition: false, score: true, redCards: true, clock: true, period: true, stats: true }
      },
      feedSources: {
        score: 'sofascore',
        clock: 'sofascore',
        incidents: 'sofascore',
        lineup: 'sofascore',
        presentation: 'sofascore',
        teamColors: 'sofascore',
        stats: 'sofascore'
      }
    };
  }


  control.shared.renderFeederOptions = renderFeederOptions;
  control.shared.resetLineups = () => { lastLineupRender = ''; };

  function renderGameData() {
    if (!state()) return;
    if (document.activeElement !== $('#activeGameName')) $('#activeGameName').value = activeGame().name || '';
    renderFeederOptions();
    renderLineups();
    renderSofaScore();
  }

  function bindGameData() {
    $('#activeGameName').addEventListener('input', event => {
      const items = cloneValue(gameItems(state()));
      const game = items.find(item => item.id === activeGame().id);
      game.name = String(event.target.value || '').slice(0, 60) || game.name;
      queuePatch({ games: { activeId: game.id, items } }, 120);
    });
    $('#addGame').addEventListener('click', () => {
      const items = cloneValue(gameItems(state()));
      const game = createEmptyGame(items.length + 1);
      items.push(game);
      queuePatch({ games: { activeId: game.id, items } });
    });
    $('#duplicateGame').addEventListener('click', () => {
      const items = cloneValue(gameItems(state()));
      const game = cloneValue(activeGame());
      game.id = `game_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      game.name = `${String(game.name || 'Jogo').slice(0, 50)} — cópia`;
      if (game.sofascore) {
        game.sofascore.lastUpdate = 0;
        game.sofascore.lastPage = '';
        game.sofascore.urlRevision = 0;
      }
      items.push(game);
      queuePatch({ games: { activeId: game.id, items } });
    });
    $('#deleteGame').addEventListener('click', () => {
      const items = cloneValue(gameItems(state()));
      if (items.length <= 1) return toast('É preciso manter pelo menos um jogo.', true);
      const current = activeGame();
      if (!confirm(`Excluir “${current.name}” e suas configurações?`)) return;
      const filtered = items.filter(game => game.id !== current.id);
      queuePatch({ games: { activeId: filtered[0].id, items: filtered } });
    });
    $('#feederMode').addEventListener('change', event => {
      const value = event.target.value;
      if (value.startsWith('device:')) queuePatch({ sofascore: { feederMode: 'device', feederDeviceId: value.slice(7) } });
      else queuePatch({ sofascore: { feederMode: value, feederDeviceId: '' } });
      setTimeout(() => { if (control.shared.pollWindowsFeeder) control.shared.pollWindowsFeeder(); }, 300);
    });

    $('#lineupTeamSelect').addEventListener('change', event => {
      lineupEditorSide = event.target.value === 'away' ? 'away' : 'home';
      lastLineupRender = '';
      renderLineups(true);
      if (window.PlacarCatalog) window.PlacarCatalog.render(true);
    });
    $('#lineupSourceMode').addEventListener('change', event => {
      const sourceMode = ['sofascore', 'catalog', 'manual'].includes(event.target.value) ? event.target.value : 'manual';
      const lineups = editableLineups();
      if (sourceMode === 'sofascore') lineups[lineupEditorSide] = rules.rearmFeedSubs(lineups[lineupEditorSide]);
      lineups[lineupEditorSide].source = sourceMode;
      lineups.lastStatus = sourceMode === 'sofascore'
          ? 'Aguardando escalações do SofaScore'
          : sourceMode === 'catalog'
            ? 'Selecione uma equipe do banco esportivo'
            : 'Edição manual ativa';
      lastLineupRender = '';
      queuePatch({ lineups });
      if (window.PlacarCatalog) window.PlacarCatalog.render(true);
    });
    // Jogadores em campo (os dois times): quem sobra vai para os reservas e a formação passa a somar certo.
    $('#lineupPerSide').addEventListener('change', event => {
      const count = apply.playersPerSide(event.target.value);
      const lineups = apply.resizeLineups(editableLineups(), count);
      const current = activeGame();
      if (current) {
        current.match.playersPerSide = count;
        current.lineups = lineups;
      }
      lastLineupRender = '';
      event.target.blur();
      renderLineups(true);
      queuePatch({ match: { playersPerSide: count }, lineups });
    });
    $('#lineupQuickFormation').addEventListener('change', event => {
      if (!event.target.value) return;
      patchLineup(lineups => { lineups[lineupEditorSide].formation = event.target.value; });
      renderLineups(true);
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
        const player = (state().catalog && state().catalog.players || []).find(item => item.id === catalogSelect.value);
        const membership = player && (player.memberships || []).find(item => item.teamId === catalogTeamId) || {};
        const fallbackPosition = lineupTeam[list][index] && lineupTeam[list][index].position || '';
        // Jogador que já está em outro lugar: os dois trocam (senão ele apareceria duas vezes).
        const other = player && ['starters', 'bench'].map(name => ({ list: name, index: (lineupTeam[name] || []).findIndex(item => item && item.catalogPlayerId === player.id) })).find(spot => spot.index >= 0);
        if (other && !(other.list === list && other.index === index)) {
          const swapped = apply.swapLineup(lineupTeam, other, { list, index });
          if (swapped) lineups[lineupEditorSide] = { ...swapped, source: 'catalog' };
          lineups.lastStatus = 'Escalação escolhida no banco esportivo';
          lastLineupRender = '';
          queuePatch({ lineups });
          renderLineups(true);
          return;
        }
        lineupTeam[list][index] = player ? {
          catalogPlayerId: player.id, number: membership.number || player.number || '', name: player.name,
          position: membership.position || player.position || fallbackPosition, photo: membership.photo || player.photo || '',
          captain: Boolean(player.captain || membership.captain),
          yellowCards: Math.max(0, Math.min(3, parseInt(player.yellowCards !== undefined ? player.yellowCards : membership.yellowCards, 10) || 0))
        } : { catalogPlayerId: '', number: '', name: '', position: fallbackPosition, photo: '', captain: false, yellowCards: 0 };
        lineupTeam.source = 'catalog';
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
        const value = String(input.value || '').slice(0, 80);
        team[list][index][input.dataset.lineupPlayerField] = value;
        // Nome terminado de escrever: liga ao jogador do Banco (foto e número) ou solta do anterior.
        if (input.dataset.lineupPlayerField === 'name' && event.type === 'change') {
          const teamId = team.catalogTeamId || activeGame().teams[lineupEditorSide].catalogTeamId;
          team[list][index] = apply.linkLineupPlayer(catalog(), (catalog().teams || []).find(item => item.id === teamId) || null, team[list][index], value);
          lastLineupRender = '';
        }
      }, event.type === 'input' ? 120 : 0);
    }
    function handleLineupBadgeClick(event) {
      const btn = event.target.closest('[data-lineup-action]');
      if (!btn) return;
      const action = btn.dataset.lineupAction;
      const list = btn.dataset.lineupList;
      const index = Number(btn.dataset.lineupIndex);
      patchLineup(lineups => {
        const team = lineups[lineupEditorSide];
        if (!team || !Array.isArray(team[list]) || !team[list][index]) return;
        const player = team[list][index];
        if (action === 'toggleCaptain') {
          const next = !player.captain;
          if (next) {
            (team.starters || []).forEach(p => { if (p) p.captain = false; });
            (team.bench || []).forEach(p => { if (p) p.captain = false; });
          }
          player.captain = next;
        } else if (action === 'cycleCards') {
          const cur = Math.max(0, Math.min(3, parseInt(player.yellowCards, 10) || 0));
          player.yellowCards = (cur + 1) % 4;
        }
        lastLineupRender = '';
      });
      // O botão clicado segura o foco dentro do editor: redesenha mesmo assim.
      renderLineups(true);
    }
    // Arrastar (ou ⇄ e depois o outro lugar): troca titular com reserva, ou dois da mesma lista.
    let picked = null;
    let pickedSide = '';
    const spotOf = row => (row ? { list: row.dataset.list, index: Number(row.dataset.index) } : null);
    const clearPick = () => { picked = null; document.querySelectorAll('.lineup-player-row.is-picked,.lineup-player-row.is-over,.tactics-player.is-picked,.tactics-player.is-over').forEach(row => row.classList.remove('is-picked', 'is-over')); };
    const swapSpots = (from, to) => {
      const lineups = editableLineups();
      const next = apply.swapLineup(lineups[lineupEditorSide], from, to);
      clearPick();
      if (!next) return;
      patchLineup(all => { all[lineupEditorSide] = next; });
      lastLineupRender = '';
      renderLineups(true);
    };
    ['#lineupStarterList', '#lineupBenchList', '#lineupPitchBoard'].forEach(selector => {
      const root = $(selector);
      root.addEventListener('dragstart', event => {
        const row = event.target.closest && event.target.closest('.lineup-player-row,.tactics-player');
        if (!row) return;
        clearPick();
        picked = spotOf(row);
        pickedSide = lineupEditorSide;
        row.classList.add('is-picked');
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', row.dataset.index);
      });
      root.addEventListener('dragover', event => {
        const row = event.target.closest('.lineup-player-row,.tactics-player');
        if (!picked || !row) return;
        event.preventDefault();
        document.querySelectorAll('.lineup-player-row.is-over,.tactics-player.is-over').forEach(item => { if (item !== row) item.classList.remove('is-over'); });
        row.classList.add('is-over');
      });
      root.addEventListener('drop', event => {
        const row = event.target.closest('.lineup-player-row,.tactics-player');
        if (!picked || !row || pickedSide !== lineupEditorSide) return;
        event.preventDefault();
        swapSpots(picked, spotOf(row));
      });
      root.addEventListener('dragend', clearPick);
      root.addEventListener('click', event => {
        const button = event.target.closest('[data-lineup-swap]');
        if (!button) return;
        const row = button.closest('.lineup-player-row,.tactics-player');
        if (picked && pickedSide === lineupEditorSide) { swapSpots(picked, spotOf(row)); return; }
        picked = spotOf(row);
        pickedSide = lineupEditorSide;
        row.classList.add('is-picked');
        toast('Agora clique no ⇄ do lugar para trocar.');
      });
    });
    // Elenco do Banco de novo, sem perder a escalação montada.
    $('#refreshCatalogLineup').addEventListener('click', () => {
      const lineups = editableLineups();
      const lineup = lineups[lineupEditorSide];
      const teamId = lineup.catalogTeamId || activeGame().teams[lineupEditorSide].catalogTeamId;
      const team = (catalog().teams || []).find(item => item.id === teamId);
      if (!team) { toast('Este lado ainda não tem um time do Banco.', true); return; }
      const result = apply.refreshLineup(catalog(), team, lineup);
      lineups[lineupEditorSide] = { ...result.lineup, catalogTeamId: team.id };
      lastLineupRender = '';
      queuePatch({ lineups });
      renderLineups(true);
      toast(`${apply.teamLabel(catalog(), team)}: elenco atualizado${result.added ? `, ${result.added} novo(s) nos reservas` : ', ninguém novo para entrar'}${result.left ? ` (${result.left} não couberam: o máximo é 24)` : ''}.`);
    });
    // Amarelos de cada jogador na competição (SofaScore) → pendurados pela regra de suspensão da competição no Banco.
    // Só serve para o aviso "fora do próximo jogo"; não troca a escalação para manual nem trava ninguém.
    let yellowsBusy = false;
    $('#pullLineupYellows').addEventListener('click', async () => {
      if (yellowsBusy) return;
      const S = window.PlacarSuspension;
      const game = activeGame();
      const competition = (catalog().competitions || []).find(item => item.id === (game.match && game.match.catalogCompetitionId));
      const tournamentId = String((competition && competition.externalIds && competition.externalIds.sofascore) || '');
      if (!/^\d{1,12}$/.test(tournamentId)) { toast('A competição deste jogo precisa estar no Banco ligada ao SofaScore.', true); return; }
      const rule = S.ruleForGame(game, catalog());
      if (rule.preset === 'off') { toast('As suspensões desta competição estão em "Não usar" (Banco esportivo).', true); return; }
      const lineups = editableLineups();
      const ids = [...new Set(['home', 'away'].flatMap(side => ['starters', 'bench'].flatMap(list => ((lineups[side] || {})[list] || [])
        .filter(player => player && String(player.name || '').trim()).map(player => S.playerSofaId(player, catalog())))).filter(Boolean))].slice(0, 80);
      if (!ids.length) { toast('Os jogadores da escalação não têm o ID do SofaScore (puxe a escalação ou o elenco pelo SofaScore).', true); return; }
      const button = $('#pullLineupYellows');
      const status = $('#pullLineupYellowsStatus');
      yellowsBusy = true; button.disabled = true;
      try {
        const seasonId = String((competition.sofaSeason && competition.sofaSeason.id) || '');
        const created = await fetch('/api/catalog/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'yellows', id: tournamentId, query: ids.join(','), ...(seasonId ? { seasonId } : {}) }) });
        const answer = await created.json().catch(() => ({}));
        if (!created.ok) throw new Error(answer.message || 'Não foi possível pedir os cartões.');
        let job = null;
        for (const started = Date.now(); Date.now() - started < 4 * 60 * 1000;) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          job = (await (await fetch(`/api/catalog/import/${answer.job.id}`)).json()).job;
          if (!job) throw new Error('A busca se perdeu. Tente de novo.');
          if (job.status === 'done' || job.status === 'error') break;
          status.textContent = job.total ? `Lendo os cartões… ${job.done} de ${job.total}` : 'Pedindo ao SofaScore…';
        }
        if (!job || job.status !== 'done') throw new Error((job && job.message) || 'O alimentador não respondeu a tempo.');
        const fresh = editableLineups();
        const report = S.applyYellows(fresh, job.result.players, rule, catalog());
        lastLineupRender = '';
        queuePatch({ lineups: fresh });
        renderLineups(true);
        const text = `${report.updated} jogador(es) com os amarelos de ${competition.name}${job.result.season ? ` ${job.result.season}` : ''}. Pendurados: ${report.hanging.length ? report.hanging.join(', ') : 'ninguém'}.${report.missing ? ` ${report.missing} sem dado no SofaScore ficaram como estavam.` : ''}`;
        status.textContent = text;
        toast(text);
      } catch (error) {
        status.textContent = error.message;
        toast(error.message, true);
      } finally { yellowsBusy = false; button.disabled = false; }
    });
    $('#lineupStarterList').addEventListener('input', editLineupPlayer);
    $('#lineupStarterList').addEventListener('change', editLineupPlayer);
    $('#lineupStarterList').addEventListener('click', handleLineupBadgeClick);
    $('#lineupBenchList').addEventListener('input', editLineupPlayer);
    $('#lineupBenchList').addEventListener('change', editLineupPlayer);
    $('#lineupBenchList').addEventListener('click', handleLineupBadgeClick);
    // Máximo de reservas: não muda a fonte. Time do Banco refaz os reservas (os titulares ficam); nos outros, só corta.
    $('#lineupBenchMax').addEventListener('change', event => {
      const lineups = editableLineups();
      const team = lineups[lineupEditorSide];
      const max = apply.benchMaxOf(event.target.value);
      team.benchMax = max;
      const catalogTeam = team.source === 'catalog' && (catalog().teams || []).find(item => item.id === team.catalogTeamId);
      if (catalogTeam) team.bench = apply.catalogBench(catalog(), catalogTeam, (team.starters || []).map(player => player.catalogPlayerId).filter(Boolean), max);
      else team.bench = (team.bench || []).slice(0, max);
      lastLineupRender = '';
      queuePatch({ lineups });
    });
    $('#addLineupBench').addEventListener('click', () => patchLineup(lineups => {
      const team = lineups[lineupEditorSide];
      const bench = team.bench;
      if (bench.length >= 24) return;
      // Passou do máximo: o máximo sobe junto (senão o reserva novo some).
      if (bench.length >= apply.benchMaxOf(team.benchMax)) team.benchMax = bench.length + 1;
      bench.push({ number: '', name: '', position: '', captain: false, yellowCards: 0 });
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

    $('#openSofaScore')?.addEventListener('click', () => {
      const sofa = activeGame().sofascore || {};
      const value = String(sofa.url || '').trim();
      try {
        const url = new URL(value);
        if (!url.hostname.includes('sofascore.com')) throw new Error();
        window.open(url.href, '_blank', 'noopener');
      } catch { toast('Cole um link válido de jogo do SofaScore.', true); }
    });

    $('#feedPresetSofascore')?.addEventListener('click', () => {
      queuePatch({
        feedSources: {
          score: 'sofascore',
          clock: 'sofascore',
          incidents: 'sofascore',
          presentation: 'sofascore',
          teamColors: 'sofascore',
          lineup: 'sofascore',
          stats: 'sofascore'
        }
      });
      toast('Predefinição "Tudo SofaScore" aplicada.');
    });

  }
  const game = () => control.activeGame();
  const catalog = () => (window.PlacarCatalog && window.PlacarCatalog.catalogData()) || {};
  const capital = side => (side === 'home' ? 'Home' : 'Away');

  function teamSource(side) {
    return uiSource[side] || game().teams[side].source || 'sofascore';
  }

  function competitionSource() {
    return uiSource.competition || game().match.competitionSource || 'manual';
  }

  function withActiveGame(update) {
    const items = control.clone(gameItems(state()));
    const target = items.find(item => item.id === game().id);
    update(target);
    control.queuePatch({ games: { items } });
  }

  const fixtureCompetition = () => (state().catalog.competitions || []).find(c => c.id === $('#prepareFixtureCompetition').value);
  function renderFixturePicker(reset = false) {
    if (!state() || !window.PlacarRealGames) return;
    const competitions = $('#prepareFixtureCompetition');
    const matches = $('#prepareFixtureMatch');
    const wantedCompetition = reset ? game().match.catalogCompetitionId : competitions.value;
    const wantedMatch = reset ? game().match.preparedFixtureKey : matches.value;
    const choices = (state().catalog.competitions || []).map(c => [
      c.id, [c.name, c.sofaSeason?.name, c.externalIds?.sofascore ? 'SofaScore' : 'Manual'].filter(Boolean).join(' · ')
    ]);
    function fill(select, placeholder, options, wanted) {
      const rows = [['', placeholder], ...options];
      if (rows.length !== select.length || rows.some(([value, label], i) => select.options[i].value !== value || select.options[i].text !== label)) {
        select.replaceChildren(...rows.map(([value, label]) => new Option(label, value)));
      }
      select.value = wanted || '';
      if (select.selectedIndex < 0) select.selectedIndex = 0;
    }
    fill(competitions, 'Escolha a competição', choices, wantedCompetition);
    const competition = fixtureCompetition();
    const real = window.PlacarRealGames;
    const fixtures = real.prepareFixtures(state(), competition);
    const status = { finished: 'Encerrado', live: 'Ao vivo', postponed: 'Adiado', cancelled: 'Cancelado', notPlayed: 'Não realizado' };
    fill(matches, 'Escolha o jogo', fixtures.map(f => [f.key,
      [f.stage, f.home.name + ' × ' + f.away.name, real.whenShort(f.startAt) || 'Data a definir', status[f.status]].filter(Boolean).join(' · ')
    ]), wantedMatch);
    matches.disabled = !fixtures.length;
    $('#prepareFixtureUse').disabled = !matches.value;
    const hint = $('#prepareFixtureHint');
    hint.textContent = !competition || fixtures.length ? '' : competition.externalIds?.sofascore
      ? (competition.sofaSeason ? 'Sem jogos nesta edição. Use Atualizar agora na aba Jogos.' : 'Escolha a edição do SofaScore no Banco esportivo.')
      : 'Cadastre os jogos na aba Jogos da competição no Banco esportivo.';
    hint.hidden = !hint.textContent;
  }

  function useFixture() {
    const competition = fixtureCompetition();
    const key = $('#prepareFixtureMatch').value;
    const entry = window.PlacarRealGames.prepareFixtures(state(), competition).find(f => f.key === key);
    if (!entry) {
      renderFixturePicker();
      return toast('A lista de jogos mudou. Escolha o jogo novamente.', true);
    }
    const auto = Boolean(competition.sofaSeason);
    const previous = game();
    const sameEvent = auto && window.PlacarRealGames.broadcastEvent(previous, entry.eventId);
    const url = !auto ? '' : sameEvent ? previous.sofascore.url : entry.eventPath
      ? 'https://www.sofascore.com/pt/football/match/' + entry.eventPath + '#id:' + entry.eventId
      : 'https://www.sofascore.com/event/' + entry.eventId + '#id:' + entry.eventId;
    const sameMatch = sameEvent || (previous.match.preparedFixtureKey === key && url === previous.sofascore.url);
    if (!sameMatch && (previous.match.scoreHome || previous.match.scoreAway || previous.match.clock?.seconds || previous.match.clock?.running || previous.match.period !== 'PRE_GAME')
      && !confirm('Aplicar ' + entry.home.name + ' × ' + entry.away.name + ' neste jogo e reiniciar o placar e o relógio?')) return;
    const date = entry.startAt ? new Date(entry.startAt * 1000) : null;
    Object.keys(uiSource).forEach(part => { uiSource[part] = ''; });
    withActiveGame(target => {
      apply.applyCompetitionToGame(competition, target);
      Object.assign(target.match, { preparedFixtureKey: key, round: !auto && entry.round ? entry.round + 'ª rodada' : entry.stage,
        startAt: entry.startAt, kickoff: '', date: date ? date.toLocaleDateString('pt-BR') : '',
        time: date ? date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '' });
      target.sofascore.url = url;
      target.sofascore.enabled = auto;
      for (const side of ['home', 'away']) {
        const team = entry[side];
        if (sameMatch && (team.id ? target.teams[side].catalogTeamId === team.id : target.teams[side].name === team.name)) continue;
        const bankTeam = team.id && state().catalog.teams.find(t => t.id === team.id);
        if (bankTeam) apply.applyTeamToGame(state().catalog, bankTeam, side, target);
        if (auto) {
          if (!bankTeam) Object.assign(target.teams[side], { catalogTeamId: '', name: team.name, abbr: team.name.slice(0, 3).toUpperCase(),
            primary: side === 'home' ? '#e33b2f' : '#1769d2', secondary: '#ffffff', textColor: '#ffffff', crest: '', city: '', stripColors: [] });
          target.teams[side].source = 'sofascore';
          target.sofascore.sync[side + 'Team'] = true;
          target.lineups[side] = { ...blankLineupTeam(), source: 'sofascore' };
        }
      }
      if (entry.stadium) target.match.stadium = entry.stadium;
      if (entry.city) target.match.city = entry.city;
      if (entry.phaseKey) {
        if (entry.legs === 2 && !entry.isSecondLeg) target.match.tiebreakMode = 'none';
        else {
          const stageRule = competition.knockout && competition.knockout.tiebreaks && competition.knockout.tiebreaks[entry.phaseKey];
          if (stageRule) target.match.tiebreakMode = stageRule;
        }
      }
    });
    toast(entry.home.name + ' × ' + entry.away.name + ' disponível no Preparar jogo.');
  }

  function chooseTeam(side, teamId) {
    const team = (catalog().teams || []).find(item => item.id === teamId);
    if (!team) return;
    withActiveGame(target => apply.applyTeamToGame(catalog(), team, side, target));
    uiSource[side] = '';
    $(`#teamSearch${capital(side)}`).value = '';
    control.toast(`${team.name} carregado no ${side === 'home' ? 'time da casa' : 'visitante'}.`);
  }

  function chooseCompetition(id) {
    const competition = (catalog().competitions || []).find(item => item.id === id);
    if (!competition) return;
    withActiveGame(target => apply.applyCompetitionToGame(competition, target));
    uiSource.competition = '';
    $('#competitionSearch').value = '';
    control.toast(`${competition.name} carregada neste jogo.`);
  }

  function setTeamSource(side, source) {
    uiSource[side] = source;
    if (source === 'sofascore') {
      control.queuePatch(control.deepMerge(rules.restoreAuto(`${side}Team`), { teams: { [side]: { catalogTeamId: '' } } }));
      uiSource[side] = '';
    } else if (source === 'manual') {
      control.queuePatch(rules.manualOverride(`${side}Team`));
      uiSource[side] = '';
    }
    render(true);
    if (source === 'catalog') $(`#teamSearch${capital(side)}`).focus();
  }

  function setCompetitionSource(source) {
    uiSource.competition = source;
    if (source === 'sofascore') {
      control.queuePatch(control.deepMerge(rules.restoreAuto('competition'), { match: { catalogCompetitionId: '' } }));
      uiSource.competition = '';
    } else if (source === 'manual') {
      control.queuePatch(rules.manualOverride('competition'));
      uiSource.competition = '';
    }
    render(true);
    if (source === 'catalog') $('#competitionSearch').focus();
  }

  function resultButton({ id, image, name, meta, attribute }) {
    const button = document.createElement('button');
    button.className = 'source-result';
    button.dataset[attribute] = id;
    const img = document.createElement('img');
    img.alt = '';
    if (image) img.src = image;
    const text = document.createElement('span');
    const strong = document.createElement('b');
    strong.textContent = name;
    const small = document.createElement('small');
    small.textContent = meta;
    text.append(strong, small);
    button.append(img, text);
    return button;
  }

  // Escolhido neste jogo (faixa verde no alto) e a árvore quando a busca está vazia; digitando, a lista de antes.
  const trees = {};
  function renderPickNow(box, item, meta) {
    box.hidden = !item;
    if (!item) return;
    box.textContent = '';
    const img = document.createElement('img');
    img.alt = '';
    if (item.crest || item.logo) img.src = item.crest || item.logo;
    const name = document.createElement('b');
    name.textContent = item.name;
    const info = document.createElement('span');
    info.textContent = meta;
    const mark = document.createElement('small');
    mark.textContent = '✓ NESTE JOGO';
    box.append(img, name, info, mark);
  }

  function showTreeOrResults(results, tree, query) {
    const searching = Boolean(String(query || '').trim());
    results.hidden = !searching;
    tree.root.hidden = searching;
    if (!searching) tree.render();
    return searching;
  }

  function renderTeamResults(side) {
    const root = $(`#teamResults${capital(side)}`);
    const data = catalog();
    const query = $(`#teamSearch${capital(side)}`).value;
    const chosenId = game().teams[side].catalogTeamId;
    const chosen = (data.teams || []).find(team => team.id === chosenId);
    const placeNames = new Map((data.places || []).map(place => [place.id, place.name]));
    renderPickNow($(`#teamPickNow${capital(side)}`), chosen, chosen ? [chosen.abbr, (chosen.category || 'principal') === 'principal' ? '' : apply.categoryName(data, chosen.category), placeNames.get(chosen.placeId), `${apply.rosterForTeam(data, chosen).length} jogadores`].filter(Boolean).join(' · ') : '');
    if (!showTreeOrResults(root, trees[side], query)) return;
    const countries = new Map((data.places || []).filter(place => place.kind === 'country').map(country => [country.id, country.name]));
    const teams = apply.searchTeams(data, query, 8);
    root.textContent = '';
    if (!(data.teams || []).length) {
      root.textContent = 'O Banco ainda não tem times cadastrados.';
      return;
    }
    if (!teams.length) {
      root.textContent = 'Nenhum time encontrado.';
      return;
    }
    teams.forEach(team => root.appendChild(resultButton({
      id: team.id,
      image: team.crest,
      name: apply.teamLabel(data, team),
      meta: [team.abbr, countries.get(team.placeId), `${apply.rosterForTeam(data, team).length} jogadores`].filter(Boolean).join(' · '),
      attribute: `teamPick${capital(side)}`
    })));
    root.querySelectorAll('.source-result').forEach(button => button.classList.toggle('chosen', button.dataset[`teamPick${capital(side)}`] === chosenId));
  }

  function renderCompetitionResults() {
    const root = $('#competitionResults');
    const data = catalog();
    const chosenId = game().match.catalogCompetitionId;
    const chosen = (data.competitions || []).find(item => item.id === chosenId);
    const placeName = chosen && (apply.findPlace(data, chosen.placeId || 'other') || {}).name;
    renderPickNow($('#competitionPickNow'), chosen, chosen ? [placeName, `${(chosen.participantIds || []).length} times`].filter(Boolean).join(' · ') : '');
    if (!showTreeOrResults(root, trees.competition, $('#competitionSearch').value)) return;
    const term = rules.normalizeName($('#competitionSearch').value);
    const found = (data.competitions || []).filter(item => !term || rules.normalizeName(item.name).includes(term)).slice(0, 8);
    root.textContent = '';
    if (!found.length) {
      root.textContent = (data.competitions || []).length ? 'Nenhuma competição encontrada.' : 'O Banco ainda não tem competições cadastradas.';
      return;
    }
    found.forEach(item => root.appendChild(resultButton({ id: item.id, image: item.logo, name: item.name, meta: '', attribute: 'competitionPick' })));
    root.querySelectorAll('.source-result').forEach(button => button.classList.toggle('chosen', button.dataset.competitionPick === chosenId));
  }

  function renderSourceSwitch(root, source) {
    root.querySelectorAll('[data-source]').forEach(button => button.classList.toggle('active', button.dataset.source === source));
    const card = root.closest('.source-card');
    card.dataset.source = source;
  }

  function renderSuggestion(side) {
    const team = game().teams[side];
    const box = $(`#teamSuggest${capital(side)}`);
    const match = teamSource(side) === 'sofascore' ? apply.findUniqueTeamByName(catalog(), team.name) : null;
    box.hidden = !match || match.id === team.catalogTeamId;
    if (!box.hidden) {
      box.dataset.teamId = match.id;
      box.querySelector('span').textContent = `"${match.name}" existe no Banco.`;
    }
  }

  // Trilha de gol por lado: do time, uma geral, de outro time ou nenhuma. O que faltar cai na trilha padrão do Banco.
  const TRACK_MODES = ['team', 'general', 'other', 'none'];
  function fillSelect(select, options, value) {
    const token = JSON.stringify(options);
    if (select.dataset.token !== token) {
      select.textContent = '';
      options.forEach(([optionValue, label]) => select.appendChild(new Option(label, optionValue)));
      select.dataset.token = token;
    }
    if (document.activeElement !== select) select.value = value;
  }

  function renderTrackChoice(side) {
    const name = capital(side);
    const current = game();
    const bank = catalog();
    const choice = current.teams[side].trackChoice || {};
    const mode = TRACK_MODES.includes(choice.mode) ? choice.mode : 'team';
    if (document.activeElement !== $(`#trackMode${name}`)) $(`#trackMode${name}`).value = mode;
    $(`#trackGeneralField${name}`).hidden = mode !== 'general';
    $(`#trackOtherField${name}`).hidden = mode !== 'other';
    fillSelect($(`#trackGeneral${name}`), [['', 'Escolha uma trilha…'], ...(bank.tracks || []).map(track => [track.id, track.name])], choice.trackId || '');
    fillSelect($(`#trackOther${name}`), [['', 'Escolha um time…'], ...(bank.teams || []).filter(team => team.goalTrack).map(team => [team.id, team.name])], choice.teamId || '');
    const found = window.Placar.resolveGoalTrack(current, side, bank);
    $(`#trackHint${name}`).textContent = mode === 'none' ? 'Neste lado o gol não toca trilha.' : found ? `Vai tocar: ${found.name || 'trilha padrão'}` : 'Sem trilha para este lado: não toca nada.';
  }

  function bindTrackChoice(side) {
    const name = capital(side);
    const save = choice => queuePatch({ teams: { [side]: { trackChoice: { mode: 'team', trackId: '', teamId: '', ...choice } } } });
    $(`#trackMode${name}`).addEventListener('change', event => {
      const previous = game().teams[side].trackChoice || {};
      const mode = TRACK_MODES.includes(event.target.value) ? event.target.value : 'team';
      save({ mode, trackId: mode === 'general' ? previous.trackId || '' : '', teamId: mode === 'other' ? previous.teamId || '' : '' });
    });
    $(`#trackGeneral${name}`).addEventListener('change', event => save({ mode: 'general', trackId: event.target.value }));
    $(`#trackOther${name}`).addEventListener('change', event => save({ mode: 'other', teamId: event.target.value }));
  }

  function stepDone(step) {
    const current = game();
    if (step === 'game') return Boolean(String(current.name || '').trim());
    if (step === 'teams') return current.teams.home.name !== defaultNames.home && current.teams.away.name !== defaultNames.away;
    if (step === 'competition') {
      const name = String(current.match.competition || '').trim().toUpperCase();
      return Boolean(name) && name !== 'CAMPEONATO';
    }
    const named = side => (current.lineups[side].starters || []).filter(player => String(player.name || '').trim()).length >= 7;
    return named('home') && named('away');
  }

  function showStep(step) {
    activeStep = steps.includes(step) ? step : 'game';
    $$('[data-prepare-step]').forEach(button => button.classList.toggle('active', button.dataset.prepareStep === activeStep));
    $$('[data-prepare-panel]').forEach(panel => panel.classList.toggle('active', panel.dataset.preparePanel === activeStep));
  }

  function render(force = false) {
    if (!state()) return;
    const current = game();
    if (current.id !== lastGameId) {
      lastGameId = current.id;
      renderFixturePicker(true);
      Object.keys(uiSource).forEach(key => { uiSource[key] = ''; });
      force = true;
    }
    $$('[data-prepare-step]').forEach(button => button.classList.toggle('is-done', stepDone(button.dataset.prepareStep)));
    ['home', 'away'].forEach(side => {
      renderSourceSwitch($(`[data-source-side="${side}"]`), teamSource(side));
      control.displayImage($(`#prepare${capital(side)}Crest`), current.teams[side].crest);
      $(`#prepare${capital(side)}Title`).textContent = current.teams[side].name || (side === 'home' ? 'Casa' : 'Visitante');
      renderSuggestion(side);
      renderTrackChoice(side);
      const saveBtn = $(`#saveTeamToCatalog${capital(side)}`);
      if (saveBtn) {
        const match = window.PlacarCatalogApply ? window.PlacarCatalogApply.findTeamMatch(catalog(), {
          id: current.teams[side].catalogTeamId || current.lineups[side]?.catalogTeamId,
          sofascoreId: current.sofascore?.[`${side}ExternalId`],
          name: current.teams[side].name
        }) : null;
        saveBtn.textContent = match ? 'Atualizar no Banco' : 'Salvar no Banco';
        saveBtn.title = match ? `Atualizar "${match.name}" no Banco esportivo com os dados deste jogo` : 'Salvar este time e elenco como novo cadastro no Banco';
      }
    });
    renderSourceSwitch($('[data-source-competition]'), competitionSource());
    control.displayImage($('#prepareCompetitionLogo'), current.match.competitionLogo);
    const token = JSON.stringify([teamSource('home'), teamSource('away'), competitionSource(), (catalog().teams || []).length, (catalog().competitions || []).length, (catalog().places || []).length, current.teams.home.catalogTeamId, current.teams.away.catalogTeamId, current.match.catalogCompetitionId]);
    if (force || token !== lastResultsToken) {
      lastResultsToken = token;
      if (teamSource('home') === 'catalog') renderTeamResults('home');
      if (teamSource('away') === 'catalog') renderTeamResults('away');
      if (competitionSource() === 'catalog') renderCompetitionResults();
    }
  }

  function handleSaveTeamToCatalog(side) {
    try {
      if (!window.PlacarCatalogApply) throw new Error('Módulo do Banco esportivo não carregado.');
      const c = cloneValue(catalog());
      const g = cloneValue(game());
      const result = window.PlacarCatalogApply.saveTeamFromGame(c, g, side);
      if (!result) return;
      const items = cloneValue(gameItems(state()));
      const idx = items.findIndex(item => item.id === g.id);
      if (idx >= 0) items[idx] = g;
      queuePatch({
        catalog: c,
        games: { items }
      });
      toast(`Time "${result.team.name}" ${result.isUpdate ? 'atualizado' : 'salvo'} com sucesso no Banco esportivo (${result.playerCount} jogadores).`);
      render(true);
      renderLineups(true);
      if (window.PlacarCatalog) window.PlacarCatalog.render(true);
    } catch (err) {
      toast(err.message, true);
    }
  }

  // Editar à mão nome ou escudo de um lado que vem do SofaScore passa aquele lado para Manual (Banco continua Banco).
  function onManualEdit(group) {
    const current = game();
    const source = group === 'competition' ? current.match.competitionSource : current.teams[group.replace('Team', '')].source;
    if (source === 'sofascore') control.queuePatch(rules.manualOverride(group));
  }

  function onSyncCheckbox(group, checked) {
    control.queuePatch(checked ? rules.restoreAuto(group) : rules.manualOverride(group));
  }

  function bind() {
    $$('[data-prepare-step]').forEach(button => button.addEventListener('click', () => showStep(button.dataset.prepareStep)));
    ['home', 'away'].forEach(side => {
      $(`[data-source-side="${side}"]`).addEventListener('click', event => {
        const button = event.target.closest('[data-source]');
        if (button) setTeamSource(side, button.dataset.source);
      });
      bindTrackChoice(side);
      trees[side] = window.PlacarPrepareTree.create({ root: $(`#teamTree${capital(side)}`), kind: 'team', getCatalog: catalog, getSelectedId: () => game().teams[side].catalogTeamId, onPick: id => chooseTeam(side, id) });
      trees[side].bind();
      $(`#teamSearch${capital(side)}`).addEventListener('input', () => renderTeamResults(side));
      $(`#teamResults${capital(side)}`).addEventListener('click', event => {
        const button = event.target.closest('.source-result');
        if (button) chooseTeam(side, button.dataset[`teamPick${capital(side)}`]);
      });
      const saveBtn = $(`#saveTeamToCatalog${capital(side)}`);
      if (saveBtn) saveBtn.addEventListener('click', () => handleSaveTeamToCatalog(side));
    });
    const lineupSaveBtn = $('#saveLineupToCatalog');
    if (lineupSaveBtn) lineupSaveBtn.addEventListener('click', () => handleSaveTeamToCatalog(lineupEditorSide));
    $('[data-source-competition]').addEventListener('click', event => {
      const button = event.target.closest('[data-source]');
      if (button) setCompetitionSource(button.dataset.source);
    });
    trees.competition = window.PlacarPrepareTree.create({ root: $('#competitionTree'), kind: 'competition', getCatalog: catalog, getSelectedId: () => game().match.catalogCompetitionId, onPick: id => chooseCompetition(id) });
    trees.competition.bind();
    $('#competitionSearch').addEventListener('input', renderCompetitionResults);
    $('#competitionResults').addEventListener('click', event => {
      const button = event.target.closest('.source-result');
      if (button) chooseCompetition(button.dataset.competitionPick);
    });
    $$('[data-suggest-apply]').forEach(button => button.addEventListener('click', () => {
      const side = button.dataset.suggestApply;
      chooseTeam(side, $(`#teamSuggest${capital(side)}`).dataset.teamId);
    }));
    [['sofascore.sync.homeTeam', 'homeTeam'], ['sofascore.sync.awayTeam', 'awayTeam'], ['sofascore.sync.competition', 'competition']].forEach(([path, group]) => {
      const box = $(`[data-bind="${path}"]`);
      if (box) box.addEventListener('change', () => onSyncCheckbox(group, box.checked));
    });
    $$('[data-manual-group]').forEach(input => {
      const event = input.type === 'file' ? 'change' : input.tagName === 'BUTTON' ? 'click' : 'input';
      input.addEventListener(event, () => onManualEdit(input.dataset.manualGroup));
    });
  }

  // Faixinha do Modelo 3 (uniforme do dia, manual por jogo): 2 cores (fora/dentro) e uma 3ª opcional.
  // Sem ajuste, começa com a cor principal e a secundária do time.
  function stripColorsOf(side) {
    const team = activeGame().teams[side] || {};
    const saved = Array.isArray(team.stripColors) ? team.stripColors.filter(color => /^#[0-9a-f]{6}$/i.test(color)) : [];
    return saved.length >= 2 ? saved : [team.primary || '#e33b2f', team.secondary || '#111111'];
  }

  function renderStrip() {
    for (const side of ['home', 'away']) {
      const colors = stripColorsOf(side);
      $$(`[data-strip-color="${side}"]`).forEach(input => {
        const index = Number(input.dataset.stripIndex);
        if (document.activeElement !== input && colors[index]) input.value = colors[index];
        if (index === 2) input.disabled = colors.length < 3;
      });
      const third = $(`[data-strip-third="${side}"]`);
      if (third) third.checked = colors.length >= 3;
    }
  }

  function bindStrip() {
    for (const side of ['home', 'away']) {
      const save = delay => {
        const values = $$(`[data-strip-color="${side}"]`).sort((a, b) => a.dataset.stripIndex - b.dataset.stripIndex).map(input => input.value);
        const third = $(`[data-strip-third="${side}"]`);
        queuePatch({ teams: { [side]: { stripColors: third && third.checked ? values.slice(0, 3) : values.slice(0, 2) } } }, delay);
      };
      $$(`[data-strip-color="${side}"]`).forEach(input => input.addEventListener('input', () => save(90)));
      const third = $(`[data-strip-third="${side}"]`);
      if (third) third.addEventListener('change', () => save(0));
    }
  }

  // Arbitragem: nomes já usados viram sugestão; a linha conta de onde veio o árbitro.
  let officialNamesToken = '';
  function renderOfficials() {
    if (!state()) return;
    const names = state().officialNames || [];
    const token = names.join('|');
    if (token !== officialNamesToken) {
      officialNamesToken = token;
      const list = $('#officialNamesList');
      list.textContent = '';
      names.forEach(name => list.appendChild(new Option(name)));
    }
    const officials = (game().match || {}).officials || {};
    let country = officials.refereeCountry || '';
    try { if (country) country = new Intl.DisplayNames(['pt-BR'], { type: 'region' }).of(country) || country; } catch {}
    const games = officials.refereeGames || 0;
    const perGame = (value, digits) => (games ? (value / games).toFixed(digits).replace('.', ',') : '0');
    $('#officialsRefereeInfo').textContent = !officials.referee
      ? 'O árbitro chega pelo SofaScore quando o jogo tem link; os outros nomes são digitados (os já usados aparecem como sugestão).'
      : officials.refereeSource === 'manual'
        ? 'Árbitro digitado à mão: o SofaScore não troca. Apague o nome para voltar a receber do SofaScore.'
        : `Árbitro do SofaScore${country ? ` · ${country}` : ''}${games ? ` · ${games} jogos · ${perGame(officials.refereeYellow, 1)} amarelos e ${perGame(officials.refereeRed, 2)} vermelhos por jogo` : ''}.`;
  }

  function bindOfficials() {
    // Digitar o árbitro trava o nome (o SofaScore não troca); apagar devolve para o SofaScore.
    $('#officialReferee').addEventListener('input', event => patchPath('match.officials.refereeSource', String(event.target.value || '').trim() ? 'manual' : '', 90));
  }

  control.registerArea('prepare', {
    render: () => { renderGameData(); render(false); renderStrip(); renderOfficials(); },
    tick: renderSofaScore,
    bind: () => {
      bindGameData(); bind(); bindStrip(); bindOfficials();
      for (const id of ['#prepareFixtureCompetition', '#prepareFixtureMatch']) {
        $(id).addEventListener('focus', () => renderFixturePicker());
        $(id).addEventListener('change', () => renderFixturePicker());
      }
      $('#prepareFixtureUse').addEventListener('click', useFixture);
    },
    onOpen: () => { renderLineups(true); render(true); renderFixturePicker(); }
  });
})();
