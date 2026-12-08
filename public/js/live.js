(function () {
  'use strict';

  const control = window.PlacarControl;
  const rules = window.PlacarRules;
  const { clockSeconds, formatClock, displayClockSeconds, matchDurations, showPeriodLabel, parseClock, periods, gameItems, visualItems } = window.Placar;
  const { $, $$ } = control;
  const FEED_FRESH_MS = 15000;
  let lastPenaltyRender = '';
  let lastSceneOptions = '';
  let lastOtherGames = '';
  let lineupTargetId = '';
  const phone = window.matchMedia('(max-width: 759px)');

  const state = () => control.getState();
  const game = () => control.activeGame();

  // Mexer à mão num campo que o SofaScore atualiza desliga só aquele grupo (regra AUTO → MANUAL).
  function manualPatch(group, patch, target = game()) {
    if (rules.syncBadge(target, group) === 'auto') {
      control.deepMerge(patch, rules.manualOverride(group));
      if (target && target.sofascore && target.sofascore.url) {
        control.deepMerge(patch, { sofascore: { sync: { [group]: false } } });
      }
    }
    return patch;
  }

  function patchMatch(group, match) {
    control.queuePatch(manualPatch(group, { match }));
  }

  function setClock(clock) {
    patchMatch('clock', { clock });
  }

  function startClock() {
    const clock = game().match.clock;
    if (!clock.running) setClock(rules.clockStartPatch(clock, Date.now()));
  }

  function pauseClock() {
    const clock = game().match.clock;
    if (clock.running) setClock({ ...clock, seconds: clockSeconds(clock), running: false, startedAt: null });
  }

  function setAdditionalTime(value) {
    patchMatch('additionalTime', { additionalTime: rules.addedTimeValue(value) });
  }

  function lineupTarget() {
    const visuals = visualItems(state());
    return visuals.find(visual => visual.id === lineupTargetId) || rules.mainVisual(state());
  }

  function updateLineup(update, message) {
    control.patchVisual(lineupTarget().id, visual => {
      if (!visual.modules) visual.modules = {};
      if (!visual.modules.lineup) visual.modules.lineup = {};
      update(visual.modules.lineup);
    });
    if (message) control.toast(message);
  }

  function showLineup(presentation, mode = $('#lineupQuickSide').value) {
    updateLineup(lineup => Object.assign(lineup, {
      enabled: true,
      gameId: game().id,
      mode,
      presentation,
      playId: Date.now(),
      showBench: lineup.showBench !== false,
      showCoach: lineup.showCoach !== false,
      auto: $('#lineupAuto').checked
    }));
    const labels = { sequence: 'Apresentação completa', board: 'Quadro tático' };
    control.toast(`${labels[presentation] || 'Escalação'} ${mode === 'both' ? 'dos dois times' : mode === 'home' ? 'da casa' : 'do visitante'} exibida em ${lineupTarget().name}.`);
  }

  function penaltyRounds() {
    const penalties = game().penalties;
    return Array.isArray(penalties.rounds) && penalties.rounds.length ? penalties.rounds : [];
  }

  function activeRound() {
    const rounds = penaltyRounds();
    return rounds.find(round => round.id === game().penalties.activeRoundId) || rounds[0];
  }

  function totalGoals(side) {
    return penaltyRounds().reduce((sum, round) => sum + (round[side] || []).filter(Boolean).length, 0);
  }

  function copyRounds() {
    return penaltyRounds().map(round => ({ ...round, home: [...round.home], away: [...round.away] }));
  }

  function setKick(side, index, value) {
    const rounds = copyRounds();
    const round = rounds.find(item => item.id === game().penalties.activeRoundId) || rounds[0];
    round[side][index] = value;
    control.queuePatch({ penalties: { rounds } });
  }

  function kickButton(className, label, side, index, value) {
    const button = document.createElement('button');
    button.className = className;
    button.textContent = label;
    button.dataset.kickSide = side;
    button.dataset.kickIndex = index;
    button.dataset.kickValue = String(value);
    return button;
  }

  function renderKickList(side, kicks) {
    const list = $(`#${side}KickList`);
    list.textContent = '';
    (kicks || []).forEach((value, index) => {
      const row = document.createElement('div');
      row.className = 'kick-row';
      const number = document.createElement('span');
      number.textContent = String(index + 1);
      row.append(
        number,
        kickButton(`clear${value == null ? ' active' : ''}`, '—', side, index, null),
        kickButton(`success${value === true ? ' active' : ''}`, '✓ Gol', side, index, true),
        kickButton(`miss${value === false ? ' active' : ''}`, '× Erro', side, index, false)
      );
      list.appendChild(row);
    });
  }

  function renderPenalties() {
    const current = game();
    const token = JSON.stringify([current.id, current.penalties, current.teams.home.name, current.teams.away.name, current.match.period]);
    if (token === lastPenaltyRender) return;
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
    $('#penaltyHomeName').textContent = current.teams.home.name;
    $('#penaltyAwayName').textContent = current.teams.away.name;
    renderKickList('home', round && round.home);
    renderKickList('away', round && round.away);
    $('#homePenaltyTotal').textContent = `${totalGoals('home')} gol(s)`;
    $('#awayPenaltyTotal').textContent = `${totalGoals('away')} gol(s)`;
    $('#penaltyHistory').textContent = rounds.map((item, index) => `${index + 1}ª: ${(item.home || []).filter(Boolean).length} × ${(item.away || []).filter(Boolean).length}`).join('  ·  ');
    const period = current.match.period;
    const periodLabel = period === 'FINISHED' ? 'Encerrado' : period === 'PENALTIES' ? 'Em andamento' : period === 'PENALTY_WAIT' ? 'Aguardando cobranças' : 'Fora do modo de pênaltis';
    $('#penaltyLiveSummary').textContent = `${periodLabel} · ${totalGoals('home')} × ${totalGoals('away')}`;
  }

  function renderRedCards(element, count) {
    const total = Math.max(0, Math.min(9, Number(count) || 0));
    if (element.dataset.count === String(total)) return;
    element.dataset.count = String(total);
    element.textContent = '';
    for (let index = 0; index < total; index += 1) element.appendChild(document.createElement('i'));
    const label = document.createElement('b');
    label.textContent = String(total);
    element.appendChild(label);
  }

  function renderBadges(current) {
    $$('[data-sync-badge]').forEach(badge => {
      const mode = rules.syncBadge(current, badge.dataset.syncBadge);
      const key = `${mode}:${phone.matches}`;
      if (badge.dataset.key === key) return;
      badge.dataset.key = key;
      badge.hidden = mode === 'none';
      badge.dataset.mode = mode;
      badge.textContent = mode === 'none' ? '' : mode === 'auto' ? `✓ ${badge.dataset.label}` : `${badge.dataset.label} na mão`;
      if (mode === 'manual') { const back = document.createElement('u'); back.textContent = phone.matches ? '↺ auto' : 'Voltar ao automático'; badge.appendChild(back); }
      badge.title = mode === 'manual' ? 'Clique para voltar a receber este valor do SofaScore' : 'Atualizado pelo SofaScore';
    });
  }

  function renderStatus(current) {
    const status = rules.airStatus(state(), current.id, window.PlacarObsScene ? window.PlacarObsScene.program() : null);
    const air = $('#liveAirBadge');
    air.textContent = status.text;
    air.title = status.title;
    air.classList.toggle('on', status.on);
    const sofaConfig = current.sofascore || {};
    const hasSs = /sofascore\.com/i.test(String(sofaConfig.url || ''));
    const ssFresh = Date.now() - Number(sofaConfig.lastUpdate || 0) < FEED_FRESH_MS;
    const feed = $('#liveFeedStatus');
    const label = !hasSs || sofaConfig.feederMode === 'off' ? 'Sem SofaScore'
      : sofaConfig.enabled === false ? 'Automático pausado'
      : ssFresh ? 'SofaScore conectado' : 'Aguardando SofaScore';
    const stateClass = !hasSs || sofaConfig.feederMode === 'off' ? 'off' : sofaConfig.enabled === false ? 'paused' : ssFresh ? 'ok' : 'wait';
    feed.querySelector('b').textContent = label;
    feed.dataset.state = stateClass;
    const pause = $('#livePauseAuto');
    const hasAnyFeed = hasSs && sofaConfig.feederMode !== 'off';
    pause.hidden = !hasAnyFeed;
    const isPaused = hasSs && sofaConfig.enabled === false;
    pause.setAttribute('aria-pressed', String(!isPaused));
    pause.textContent = isPaused ? 'Retomar automático' : 'Pausar automático';
    const visible = state().visual && state().visual.scoreboardVisible !== false;
    $('#showScoreboard').classList.toggle('is-current', visible);
    $('#hideScoreboard').classList.toggle('is-current', !visible);
    const reveal = nameReveal();
    const lock = $('#nameRevealLock');
    lock.classList.toggle('is-current', reveal.locked);
    lock.setAttribute('aria-pressed', String(reveal.locked));
    lock.textContent = reveal.locked ? 'Destravar nome' : 'Travar nome';
    renderScorerRow();
    renderCardRow();
    renderSubRow();
    renderVarRow();
    renderTableCard();
    renderCupCard();
  }

  // Tabelas (Modelo 3): competição (a do jogo ou outra do Banco), grupo, mini/completa e recorte.
  let tableKind = 'mini';
  let tableToken = '';
  function renderTableCard() {
    $$('[data-table-kind]').forEach(button => button.classList.toggle('is-current', button.dataset.tableKind === tableKind));
    const catalogData = state().catalog || {};
    // As que têm tabela e as feitas à mão (com participantes), que ganham a tabela zerada ao serem escolhidas.
    const competitions = (catalogData.competitions || []).filter(item => (item.tableMode === 'matches' && (item.matches || []).length) || Object.values(item.standings || {}).some(rows => rows.length) || (!(item.knockout && item.knockout.enabled) && (item.participantIds || []).length > 1));
    const select = $('#tableCompetition');
    const token = JSON.stringify(competitions.map(item => [item.id, item.name, (item.format.groups || []).map(group => [group.id, group.name]), Object.values(item.standings || {}).flat().map(row => row.teamId)]));
    if (token !== tableToken && document.activeElement !== select) {
      tableToken = token;
      const previous = select.value;
      select.textContent = '';
      select.appendChild(new Option('Do jogo (Preparar jogo)', ''));
      competitions.forEach(item => select.appendChild(new Option(item.name, item.id)));
      select.value = [...select.options].some(option => option.value === previous) ? previous : '';
    }
    const id = select.value || game().match.catalogCompetitionId || '';
    const competition = (catalogData.competitions || []).find(item => item.id === id);
    const groups = (competition && competition.format && competition.format.groups) || [];
    const empty = competition && !(groups.length ? groups.map(group => group.id) : ['main']).some(key => window.PlacarStandings.tableRows(competition, key).length);
    $('#tableEmptyHint').hidden = !empty;
    if (empty) $('#tableEmptyHint').textContent = groups.length ? `${competition.name}: ponha os times nos grupos (Banco › competição › Formato da tabela).` : `${competition.name} ainda não tem tabela: ela nasce zerada com os participantes ao mostrar ou adicionar um jogo.`;
    const groupSelect = $('#tableGroup');
    if (document.activeElement !== groupSelect) {
      const previousGroup = groupSelect.value;
      groupSelect.textContent = '';
      groups.forEach(group => groupSelect.appendChild(new Option(group.name, group.id)));
      const general = window.PlacarStandings.generalGroupId(groups);
      if (groups.length > 1) groupSelect.appendChild(new Option('Classificação geral', general));
      if (groups.length > 1) groupSelect.appendChild(new Option('Todos os grupos (numa tela, Geométrico e TV)', 'grid'));
      if (groups.some(group => group.id === previousGroup) || ([general, 'grid'].includes(previousGroup) && groups.length > 1)) groupSelect.value = previousGroup;
    }
    $('#tableGroupField').style.display = groups.length ? '' : 'none';
    renderGroupEditor(competition, groups, groupSelect.value);
    const mode = $('#tableMode').value;
    $('#tablePageField').style.display = mode === 'page' ? '' : 'none';
    $('#tableTopField').style.display = mode === 'top' ? '' : 'none';
    $('#tableTeamsField').style.display = mode === 'teams' ? '' : 'none';
    renderOfficial(competition);
    renderRoundCard();
    const auto = state().visual.tableAuto || {};
    if (document.activeElement !== $('#tableAuto')) $('#tableAuto').checked = Boolean(auto.enabled);
    const teamsSelect = $('#tableTeams');
    if (mode === 'teams' && document.activeElement !== teamsSelect) {
      const chosen = new Set([...teamsSelect.selectedOptions].map(option => option.value));
      const key = groups.length ? (groupSelect.value || groups[0].id) : 'main';
      const teams = new Map((catalogData.teams || []).map(team => [team.id, team]));
      teamsSelect.textContent = '';
      (competition ? window.PlacarStandings.tableRows(competition, key) : []).forEach(row => {
        const team = teams.get(row.teamId);
        if (!team) return;
        const option = new Option(team.name, team.id);
        option.selected = chosen.has(team.id);
        teamsSelect.appendChild(option);
      });
    }
  }

  function createEmptyTable(competitionId) {
    const catalogData = state().catalog || {};
    const filled = window.PlacarStandings.emptyTable((catalogData.competitions || []).find(item => item.id === competitionId));
    if (!filled) return false;
    control.queuePatch({ catalog: { ...catalogData, competitions: catalogData.competitions.map(item => (item.id === competitionId ? filled : item)) } });
    return true;
  }

  // Jogos da rodada da competição/grupo escolhidos (estado ao vivo); o da transmissão vem do placar.
  const STATUS_LABELS = { pending: 'Não começou', live: 'Ao vivo', finished: 'Encerrado' };
  let roundToken = '';
  function roundGames(competitionId) { return (((state().visual.liveRounds || {})[competitionId] || {}).games || []); }
  function patchRound(competitionId, games, extra = {}) {
    const current = ((state().visual || {}).liveRounds || {})[competitionId] || {};
    const keepRound = extra.selectedRound !== undefined ? extra.selectedRound : current.selectedRound;
    roundToken = '';
    control.queuePatch({ visual: { liveRounds: { [competitionId]: { games, closedGameId: current.closedGameId || '', ...(keepRound ? { selectedRound: keepRound } : {}), ...extra } } } });
  }
  // Times que faltam no Banco: os dos jogos da rodada e os da tabela oficial (com as chaves ligadas), sem repetir.
  function missingTeams(live) {
    const lists = [live.feed && live.feed.enabled !== false ? live.feed.unknownTeams : [], live.official && live.official.enabled ? live.official.unknownTeams : []];
    const seen = new Set();
    return lists.flat().filter(team => team && team.name && !seen.has(team.externalId || team.name) && seen.add(team.externalId || team.name));
  }

  // Jogos da rodada (aba Jogos): competição e grupo próprios; entram também as copas e as que têm jogos guardados.
  const roundCompetitionId = () => $('#roundCompetition').value || game().match.catalogCompetitionId || '';
  function roundGroupId(competition) {
    const groups = ((competition || {}).format || {}).groups || [];
    if (!groups.length) return 'main';
    const picked = $('#roundGroup').value;
    if (picked === '__all__') return '__all__';
    return groups.some(group => group.id === picked) ? picked : '__all__';
  }
  const roundTeams = (competition, groupId) => {
    if (!competition) return [];
    if (groupId === '__all__') {
      const groups = (competition.format && competition.format.groups) || [];
      const fromGroups = groups.flatMap(g => window.PlacarStandings.tableRows(competition, g.id).map(row => row.teamId));
      return [...new Set([...fromGroups, ...(competition.participantIds || [])])];
    }
    const rows = window.PlacarStandings.tableRows(competition, groupId).map(row => row.teamId);
    return rows.length || competition?.format?.groups?.length ? rows : (competition && competition.participantIds) || [];
  };
  // Rodada do calendário só com os jogos do grupo escolhido (sem grupo ou "Todos": como veio).
  function calendarRoundInGroup(competition, selected) {
    const groups = ((competition || {}).format || {}).groups || [];
    const groupId = roundGroupId(competition);
    if (!groups.length || groupId === '__all__' || groupId === 'main') return selected;
    const ids = new Set(roundTeams(competition, groupId));
    const group = groups.find(item => item.id === groupId);
    return { ...selected, group: group ? group.name : '', games: (selected.games || []).filter(item => ids.has(item.homeId) || ids.has(item.awayId)) };
  }
  let roundPickToken = '';
  // Consulta local do operador. Só o botão Mostrar envia a rodada escolhida para a arte.
  const pickedCalendarRound = () => {
    const option = $('#roundCalendarPick').selectedOptions[0];
    return option && option.dataset.round !== undefined ? {
      tournamentId: option.dataset.tournamentId, seasonId: option.dataset.seasonId,
      round: Number(option.dataset.round), stage: option.dataset.stage
    } : null;
  };
  function renderCalendarPicker(competition, live) {
    const season = competition && competition.sofaSeason;
    const select = $('#roundCalendarPick');
    $('#roundCalendarFields').hidden = !season;
    if (!season) { select.dataset.season = ''; return false; }
    const R = window.PlacarRealGames;
    const calendar = R.calendarOf(competition, live);
    const options = R.calendarRounds(calendar);
    const seasonKey = JSON.stringify([competition.id, season.tournamentId, season.id]);
    const token = JSON.stringify(options);
    if (select.dataset.season !== seasonKey || select.dataset.options !== token) {
      const same = select.dataset.season === seasonKey;
      const previous = same ? select.value : null;
      const entries = options.map(item => {
        const option = new Option(R.roundLabel(item), item.key);
        Object.assign(option.dataset, { tournamentId: season.tournamentId, seasonId: season.id, round: item.round, stage: item.stage });
        return option;
      });
      select.replaceChildren(...entries, new Option('Rodada atual e jogos digitados', 'manual'));
      const events = (calendar && calendar.games) || [];
      const current = options.find(item => R.sameSeason(season, live.feed) && item.round && item.round === Number(live.feed.round));
      const near = events.find(item => item.status === 'live') || events.find(item => item.status === 'pending') || events.at(-1);
      const initial = current || (near && options.find(item => item.round === Number(near.round || 0) && item.stage === (near.stage || '')));
      if (same && (previous === 'manual' && select.dataset.pickedManual === 'yes' || options.some(item => item.key === previous))) select.value = previous;
      else if (initial) select.value = initial.key;
      if (!same) select.dataset.pickedManual = '';
      select.dataset.season = seasonKey;
      select.dataset.options = token;
    }
    const updated = calendar && calendar.updatedAt;
    const when = updated ? new Date(updated).toLocaleString('pt-BR') : '';
    const read = updated ? `Atualizado em ${when}` : 'Calendário ainda não carregado';
    const error = calendar && calendar.error;
    $('#roundSeasonInfo').textContent = [`Edição ${season.name || season.id}`, read, error ? `Falha na atualização: ${error}` : ''].filter(Boolean).join(' · ');
    return Boolean(pickedCalendarRound());
  }
  function renderRoundCard() {
    const rounds = state().visual.liveRounds || {};
    const competitions = ((state().catalog || {}).competitions || []).filter(item => item.sofaSeason || (item.matches || []).length || (item.participantIds || []).length > 1 || Object.values(item.standings || {}).some(rows => rows.length) || rounds[item.id] || String((item.externalIds || {}).sofascore || ''));
    const select = $('#roundCompetition');
    const token = JSON.stringify(competitions.map(item => [item.id, item.name]));
    if (token !== roundPickToken && document.activeElement !== select) {
      roundPickToken = token;
      const previous = select.value;
      select.replaceChildren(new Option('Do jogo (Preparar jogo)', ''), ...competitions.map(item => new Option(item.name, item.id)));
      select.value = competitions.some(item => item.id === previous) ? previous : '';
    }
    const competition = competitions.find(item => item.id === roundCompetitionId()) || null;
    const groups = ((competition || {}).format || {}).groups || [];
    const groupSelect = $('#roundGroup');
    const groupToken = JSON.stringify([competition && competition.id, groups.map(group => [group.id, group.name])]);
    if (groupSelect.dataset.token !== groupToken) {
      groupSelect.dataset.token = groupToken;
      groupSelect.replaceChildren(
        ...(groups.length ? [new Option('Todos os grupos', '__all__')] : []),
        ...groups.map(group => new Option(group.name, group.id))
      );
    }
    const live = (competition && rounds[competition.id]) || {};
    const browsing = renderCalendarPicker(competition, live);
    // Com grupos, o filtro vale também para a rodada do calendário do SofaScore (fase de grupos da Libertadores etc.).
    $('#roundGroupField').style.display = groups.length ? '' : 'none';
    $('#roundFeedField').style.display = browsing ? 'none' : '';
    $('#roundManualActions').style.display = browsing ? 'none' : '';
    $('#roundShowButton').textContent = browsing ? 'Mostrar rodada selecionada' : 'Mostrar jogos da rodada';
    if (browsing) {
      const R = window.PlacarRealGames;
      const selected = calendarRoundInGroup(competition, R.selectedRound(state().catalog, competition, live, pickedCalendarRound()));
      $('#tableFeedRegister').hidden = true;
      $('#tableFeedInfo').textContent = '';
      const gameToken = JSON.stringify([competition.id, selected]);
      if (roundToken === gameToken) return;
      roundToken = gameToken;
      const status = { pending: 'A jogar', live: 'Ao vivo', finished: 'Encerrado', postponed: 'Adiado', cancelled: 'Cancelado' };
      const rows = selected.games.map(item => {
        const score = item.status === 'finished' || item.status === 'live' ? `${item.homeScore ?? '–'} × ${item.awayScore ?? '–'}` : '×';
        const label = [`${item.homeName} ${score} ${item.awayName}`, status[item.status], R.whenShort(item.startAt) || 'Data a definir'].join(' · ');
        return Object.assign(document.createElement('div'), { className: 'round-feed', textContent: label });
      });
      $('#tableRoundGames').replaceChildren(...rows);
      return;
    }
    renderRoundGames(competition, roundGroupId(competition));
  }

  // Tabela oficial pelo SofaScore: ligada, troca a tabela do Banco a cada leitura (2 min); com grupos no SofaScore,
  // cada grupo (casado pela letra, criado se faltar) recebe a sua.
  function renderOfficial(competition) {
    const live = competition ? (state().visual.liveRounds || {})[competition.id] || {} : {};
    const official = live.official || null;
    const grouped = Boolean(competition && ((competition.format || {}).groups || []).length);
    if (competition && competition.tableMode === 'matches') {
      $('#tableOfficialToggle').checked = false;
      $('#tableOfficialToggle').disabled = true;
      $('#tableOfficialInfo').textContent = 'Classificação calculada pelos jogos encerrados no Banco.';
      return;
    }
    if (document.activeElement !== $('#tableOfficialToggle')) $('#tableOfficialToggle').checked = Boolean(official && official.enabled);
    $('#tableOfficialToggle').disabled = !competition;
    const age = official && official.updatedAt ? Math.max(0, Math.round((Date.now() - official.updatedAt) / 1000)) : 0;
    $('#tableOfficialInfo').textContent = !(official && official.enabled) ? 'Desligada: a tabela do Banco fica como está.'
        : !official.updatedAt ? `Ligada: ${grouped ? 'as tabelas dos grupos chegam' : 'a tabela chega'} na próxima leitura do SofaScore (até 2 min).`
          : `Atualizada há ${age < 60 ? `${age} s` : `${Math.round(age / 60)} min`}`;
  }

  function renderRoundGames(competition, groupId) {
    const box = $('#tableRoundGames');
    const focused = document.activeElement;
    if (focused && box.contains(focused) && /^(INPUT|TEXTAREA)$/.test(focused.tagName)) return;
    renderRoundBankPicker(competition, groupId);
    const teams = new Map(((state().catalog || {}).teams || []).map(team => [team.id, team]));
    const tableTeams = competition ? roundTeams(competition, groupId).filter(id => teams.has(id)) : [];
    const games = competition ? roundGames(competition.id) : [];
    const live = competition ? (state().visual.liveRounds || {})[competition.id] || {} : {};
    const manual = competition && !competition.sofaSeason && window.Placar.resolveManualRound
      ? window.Placar.resolveManualRound(competition, live, 0, groupId)
      : null;
    if ($('#tableSaveRoundBank')) $('#tableSaveRoundBank').hidden = !(competition && !competition.sofaSeason && Array.isArray(competition.matches) && competition.matches.length);
    // Jogos da rodada pelo SofaScore: chave, rodada, quando atualizou e os times que faltam no Banco.
    const feed = !competition || !competition.sofaSeason || window.PlacarRealGames.sameSeason(competition.sofaSeason, live.feed) ? live.feed || null : null;
    const byMatches = competition && competition.tableMode === 'matches';
    const broadcast = competition && window.PlacarStandings.liveRound(competition, [], game(), live.closedGameId || '', byMatches ? feed : null,
      live.closedEventIds || []).games.find(item => item.fromBroadcast);
    if (document.activeElement !== $('#tableFeedToggle')) $('#tableFeedToggle').checked = Boolean(feed && feed.enabled !== false);
    $('#tableFeedToggle').disabled = !feed;
    $('#tableFeedInfo').textContent = feed
      ? `Rodada ${feed.round || '?'} · atualizado há ${Math.max(0, Math.round((Date.now() - (feed.updatedAt || 0)) / 1000))} s`
      : 'Sem jogos do SofaScore: clique em Atualizar agora (a competição precisa do número do SofaScore no Banco).';
    $('#tableFeedRegister').hidden = !missingTeams(live).length;
    const broadcastPair = broadcast ? [broadcast.homeId, broadcast.awayId].sort().join('|') : '';
    const sameBroadcast = item => byMatches ? Boolean(broadcast && broadcast.eventId && String(item.eventId) === broadcast.eventId) : [item.homeId, item.awayId].sort().join('|') === broadcastPair;
    const feedGames = feed && feed.enabled !== false ? (feed.games || []).filter(item => (groupId === '__all__' || item.unknown || (item.groupId || 'main') === groupId) && !sameBroadcast(item)) : [];
    const closedEvents = new Set(live.closedEventIds || []);
    const token = JSON.stringify([competition && competition.id, byMatches, groupId, tableTeams, games, manual && manual.games, live.selectedRound, broadcast, feedGames, [...closedEvents]]);
    if (token === roundToken) return;
    roundToken = token;
    box.textContent = '';
    const name = id => (teams.get(id) || {}).abbr || (teams.get(id) || {}).name || '?';
    if (!competition) { box.appendChild(Object.assign(document.createElement('span'), { className: 'hint', textContent: 'Escolha uma competição.' })); return; }
    if (broadcast && (groupId === '__all__' || broadcast.groupId === groupId)) {
      box.appendChild(Object.assign(document.createElement('div'), { className: 'round-broadcast', textContent: `Transmissão: ${name(broadcast.homeId)} ${broadcast.homeScore} × ${broadcast.awayScore} ${name(broadcast.awayId)} · ${STATUS_LABELS[broadcast.status]} (do placar)` }));
    } else if (game().match.catalogCompetitionId === competition.id) {
      box.appendChild(Object.assign(document.createElement('div'), { className: 'hint', textContent: 'Jogo da transmissão: com os dois times do Banco em Preparar jogo > Times, vale o placar ao vivo; sem isso, vale o do SofaScore.' }));
    }
    feedGames.forEach(item => {
      const minute = item.status === 'live' && item.minute != null ? ` ${item.minute}'` : '';
      const closed = closedEvents.has(String(item.eventId)) ? ' · já na tabela' : '';
      const note = !item.unknown ? closed : item.homeId && item.awayId ? ' · confira o grupo do jogo' : ' · time não está no Banco';
      box.appendChild(Object.assign(document.createElement('div'), {
        className: `round-feed${item.unknown ? ' is-unknown' : ''}`,
        textContent: `${item.homeAbbr || item.homeName} ${item.homeScore} × ${item.awayScore} ${item.awayAbbr || item.awayName} · ${STATUS_LABELS[item.status]}${minute} · SofaScore${note}`
      }));
    });
    appendRoundRows(box, competition, groupId, tableTeams, name);
  }

  function renderGroupEditor(competition, groups, displayed) {
    const editor = $('#tableGroupEditor');
    editor.hidden = !groups.length;
    if (!groups.length) return;
    const pick = $('#tableEditGroup');
    const context = JSON.stringify([competition.id, displayed, groups]);
    if (pick.dataset.context !== context) {
      pick.replaceChildren(...groups.map(g => new Option(g.name, g.id)));
      pick.value = groups.some(g => g.id === displayed) ? displayed : groups[0].id;
      pick.dataset.context = context;
    }
    if (!editor.open) return;
    const box = $('#tableEditGames');
    const ids = roundTeams(competition, pick.value);
    const names = new Map((state().catalog.teams || []).map(team => [team.id, team.name]));
    const token = JSON.stringify([context, pick.value, ids.map(id => [id, names.get(id)]), roundGames(competition.id), competition.tableMode]);
    if (box.dataset.token === token) return;
    box.dataset.token = token;
    box.replaceChildren();
    appendRoundRows(box, competition, pick.value, ids, id => names.get(id) || '?');
  }

  function cleanRoundEntry(entry) {
    return {
      id: entry.id,
      groupId: entry.groupId || 'main',
      ...(Number.isInteger(Number(entry.round)) && Number(entry.round) >= 1 ? { round: Number(entry.round) } : {}),
      homeId: entry.homeId,
      awayId: entry.awayId,
      ...(Number(entry.startAt) > 0 ? { startAt: Number(entry.startAt) } : {}),
      ...(entry.stadium ? { stadium: entry.stadium } : {}),
      ...(entry.city ? { city: entry.city } : {}),
      ...(entry.whenLabel ? { whenLabel: entry.whenLabel } : {}),
      homeScore: Math.max(0, Math.min(99, Math.floor(Number(entry.homeScore) || 0))),
      awayScore: Math.max(0, Math.min(99, Math.floor(Number(entry.awayScore) || 0))),
      status: ['pending', 'live', 'finished'].includes(entry.status) ? entry.status : 'pending'
    };
  }

  function appendRoundRows(box, competition, groupId, tableTeams, name) {
    const byMatches = competition.tableMode === 'matches';
    const rawAll = roundGames(competition.id);
    const live = (state().visual.liveRounds || {})[competition.id] || {};
    const manual = !competition.sofaSeason && box === $('#tableRoundGames') && window.Placar.resolveManualRound
      ? window.Placar.resolveManualRound(competition, live, 0, groupId)
      : null;
    const shown = manual ? manual.games : rawAll.filter(item => groupId === '__all__' || (item.groupId || 'main') === groupId);
    const catalogTeams = new Map(((state().catalog || {}).teams || []).map(team => [team.id, team]));
    const findInRaw = item => rawAll.findIndex(entry => entry.id === item.id || ((entry.groupId || 'main') === (item.groupId || 'main') && entry.homeId === item.homeId && entry.awayId === item.awayId && (!entry.round || !item.round || Number(entry.round) === Number(item.round))));
    shown.forEach(item => {
      const update = changes => {
        const nextStatus = changes.status !== undefined ? changes.status
          : ((changes.homeScore !== undefined || changes.awayScore !== undefined) && item.status === 'pending' && ((changes.homeScore ?? item.homeScore) > 0 || (changes.awayScore ?? item.awayScore) > 0) ? 'live' : item.status);
        const merged = cleanRoundEntry({ ...item, ...changes, status: nextStatus });
        const at = findInRaw(item);
        const nextList = at >= 0 ? rawAll.map((entry, idx) => idx === at ? merged : entry) : [...rawAll, merged];
        patchRound(competition.id, nextList);
      };
      const row = document.createElement('div');
      row.className = 'round-row';
      const top = document.createElement('div');
      top.className = 'round-row-main';
      const teamSelect = (value, key) => {
        const select = document.createElement('select');
        const options = tableTeams.includes(value) || !value ? tableTeams : [...tableTeams, value];
        options.forEach(id => select.appendChild(new Option(name(id), id)));
        select.value = value;
        if (item.fromBank) select.disabled = true;
        select.addEventListener('change', () => {
          const next = { [key]: select.value };
          if (key === 'homeId') {
            const homeTeam = catalogTeams.get(select.value) || {};
            if (!item.city && homeTeam.city) next.city = homeTeam.city;
            if (!item.stadium && homeTeam.stadium) next.stadium = homeTeam.stadium;
          }
          update(next);
        });
        return select;
      };
      const step = (key, delta) => Object.assign(document.createElement('button'), { className: 'chip small', textContent: delta > 0 ? '+' : '−', onclick: () => update({ [key]: Math.max(0, Math.min(99, (Number(item[key]) || 0) + delta)) }) });
      const score = key => Object.assign(document.createElement('b'), { textContent: String(item[key] || 0) });
      const status = document.createElement('select');
      Object.entries(STATUS_LABELS).forEach(([key, label]) => status.appendChild(new Option(label, key)));
      status.value = item.status || 'pending';
      status.addEventListener('change', () => update({ status: status.value }));
      const rawIdx = findInRaw(item);
      const remove = Object.assign(document.createElement('button'), {
        className: 'chip small',
        textContent: item.fromBank ? '↺' : '×',
        title: item.fromBank ? 'Desfazer alteração ao vivo deste jogo (voltar ao salvo no Banco)' : 'Tirar jogo',
        disabled: Boolean(item.fromBank && rawIdx < 0),
        onclick: () => {
          if (rawIdx >= 0) patchRound(competition.id, rawAll.filter((_, idx) => idx !== rawIdx));
        }
      });
      top.append(teamSelect(item.homeId, 'homeId'), step('homeScore', -1), score('homeScore'), step('homeScore', 1), document.createTextNode('×'), step('awayScore', -1), score('awayScore'), step('awayScore', 1), teamSelect(item.awayId, 'awayId'), status, remove);
      if (byMatches) {
        const label = Object.assign(document.createElement('label'), { textContent: 'Rodada ' });
        const input = Object.assign(document.createElement('input'), { type: 'number', min: '1', max: '1000', step: '1', value: item.round || '', placeholder: 'Auto', disabled: Boolean(item.fromBank) });
        input.addEventListener('change', () => { if (input.reportValidity()) update({ round: Number(input.value) || undefined }); });
        label.appendChild(input);
        top.appendChild(label);
      }
      const meta = document.createElement('div');
      meta.className = 'round-row-meta';
      const homeTeam = catalogTeams.get(item.homeId) || {};
      const field = (key, value, placeholder, maxLength) => {
        const input = Object.assign(document.createElement('input'), { type: 'text', value: value || '', placeholder, maxLength });
        input.addEventListener('change', () => update({ [key]: input.value.trim() }));
        return input;
      };
      meta.append(
        field('whenLabel', item.whenLabel, 'Dia e hora (ex.: Hoje · 16:00)', 36),
        field('stadium', item.stadium, homeTeam.stadium ? `Estádio (${homeTeam.stadium})` : 'Estádio / Local', 60),
        field('city', item.city, homeTeam.city ? `Cidade (${homeTeam.city})` : 'Cidade', 40)
      );
      row.append(top, meta);
      box.appendChild(row);
    });
  }

  function renderRoundBankPicker(competition, groupId) {
    const wrap = $('#roundBankPicker');
    const select = $('#roundBankMatch');
    const numSelect = $('#roundManualNumber');
    if (!wrap || !select) return;
    const allMatches = (competition && !competition.sofaSeason && Array.isArray(competition.matches)) ? competition.matches : [];
    const matches = allMatches.filter(m => groupId === '__all__' || (m.groupId || 'main') === groupId);
    wrap.hidden = !matches.length;
    if (!matches.length) return;
    const live = (state().visual.liveRounds || {})[competition.id] || {};
    const manual = window.Placar.resolveManualRound(competition, live, 0, groupId);
    const teams = new Map(((state().catalog || {}).teams || []).map(team => [team.id, team]));
    const labelOf = id => (teams.get(id) || {}).abbr || (teams.get(id) || {}).name || '?';
    const rounds = [...new Set(matches.map(m => Number(m.round) || 1))].sort((a, b) => a - b);
    if (numSelect) {
      const numToken = JSON.stringify([competition.id, groupId, rounds, manual.selectedRound]);
      if (numSelect.dataset.token !== numToken && document.activeElement !== numSelect) {
        numSelect.dataset.token = numToken;
        numSelect.replaceChildren(
          ...rounds.map(r => {
            const count = matches.filter(m => (Number(m.round) || 1) === r).length;
            return new Option(`${r}ª rodada (${count} ${count === 1 ? 'jogo' : 'jogos'})`, String(r));
          }),
          new Option(`Todas as rodadas (${matches.length})`, '-1')
        );
        numSelect.value = String(manual.selectedRound || rounds[0] || 1);
      }
    }
    const token = JSON.stringify([competition.id, groupId, matches.map(m => [m.id, m.round, m.homeId, m.awayId, m.status, m.homeScore, m.awayScore])]);
    if (select.dataset.token === token) return;
    select.dataset.token = token;
    const prev = select.value;
    const opts = [];
    const ogRounds = document.createElement('optgroup');
    ogRounds.label = 'Carregar rodada inteira';
    rounds.forEach(r => {
      const count = matches.filter(m => (Number(m.round) || 1) === r).length;
      ogRounds.appendChild(new Option(`Rodada ${r} (${count} ${count === 1 ? 'jogo' : 'jogos'})`, `round:${r}`));
    });
    opts.push(ogRounds);
    const ogGames = document.createElement('optgroup');
    ogGames.label = 'Jogo individual';
    matches.slice().sort((a, b) => (a.round - b.round) || ((a.startAt || Infinity) - (b.startAt || Infinity))).forEach(m => {
      const sc = m.status === 'finished' ? `${m.homeScore ?? 0}×${m.awayScore ?? 0}` : '×';
      ogGames.appendChild(new Option(`R${m.round} · ${labelOf(m.homeId)} ${sc} ${labelOf(m.awayId)}`, `match:${m.id}`));
    });
    opts.push(ogGames);
    select.replaceChildren(...opts);
    if (prev && [...select.options].some(o => o.value === prev)) select.value = prev;
  }

  function saveRoundToBankNow(id = roundCompetitionId()) {
    const catalogData = state().catalog || {};
    const original = (catalogData.competitions || []).find(item => item.id === id);
    if (!original || !Array.isArray(original.matches) || !original.matches.length) return;
    const live = (state().visual.liveRounds || {})[id] || {};
    const manual = window.Placar.resolveManualRound(original, live, 0, '__all__');
    const byId = new Map(manual.games.filter(g => g.fromBank).map(g => [g.id, g]));
    let changed = 0;
    const nextMatches = original.matches.map(m => {
      const g = byId.get(m.id);
      if (!g) return m;
      const finished = g.status === 'finished';
      const next = {
        ...m,
        status: finished ? 'finished' : 'pending',
        homeScore: finished ? (Number(g.homeScore) || 0) : null,
        awayScore: finished ? (Number(g.awayScore) || 0) : null,
        ...(g.stadium ? { stadium: g.stadium } : {}),
        ...(g.city ? { city: g.city } : {}),
        ...(g.whenLabel ? { whenLabel: g.whenLabel } : {})
      };
      if (!g.stadium) delete next.stadium;
      if (!g.city) delete next.city;
      if (!g.whenLabel) delete next.whenLabel;
      if (JSON.stringify(next) !== JSON.stringify(m)) changed += 1;
      return next;
    });
    // Mantém apenas jogos que estão "Em andamento" ou extras avulsos em live.games; a rodada continua aberta!
    const keepLive = (live.games || []).filter(g => {
      const saved = nextMatches.find(m => m.id === g.id);
      return !saved || g.status === 'live';
    });
    const nextComp = { ...JSON.parse(JSON.stringify(original)), matches: nextMatches };
    const nextCatalog = { ...catalogData, competitions: catalogData.competitions.map(item => item.id === id ? nextComp : item) };
    control.queuePatch({
      catalog: nextCatalog,
      visual: { liveRounds: { [id]: { games: keepLive, closedGameId: live.closedGameId || '', closedEventIds: live.closedEventIds || [], ...(live.selectedRound ? { selectedRound: live.selectedRound } : {}) } } }
    });
    control.toast(changed ? `${changed} ${changed === 1 ? 'jogo salvo' : 'jogos salvos'} no Banco (rodada continua aberta).` : 'Resultados já estão sincronizados com o Banco.');
  }

  function addBankMatchesToRound() {
    const id = roundCompetitionId();
    const competition = ((state().catalog || {}).competitions || []).find(item => item.id === id);
    const select = $('#roundBankMatch');
    if (!competition || !select || !select.value) return;
    const groupId = roundGroupId(competition);
    const allMatches = (competition.matches || []).filter(m => groupId === '__all__' || (m.groupId || 'main') === groupId);
    let chosen = [];
    if (select.value.startsWith('round:')) {
      const r = Number(select.value.slice(6));
      chosen = allMatches.filter(m => (Number(m.round) || 1) === r);
    } else if (select.value.startsWith('match:')) {
      const mid = select.value.slice(6);
      chosen = allMatches.filter(m => m.id === mid);
    }
    if (!chosen.length) return;
    const teams = new Map(((state().catalog || {}).teams || []).map(team => [team.id, team]));
    const existing = roundGames(competition.id);
    const seen = new Set(existing.map(g => `${g.groupId || 'main'}|${g.homeId}|${g.awayId}`));
    const added = [];
    chosen.forEach((m, idx) => {
      const key = `${m.groupId || 'main'}|${m.homeId}|${m.awayId}`;
      if (seen.has(key)) return;
      seen.add(key);
      const homeTeam = teams.get(m.homeId) || {};
      added.push({
        id: m.id || `jogo_${Date.now()}_${idx}`,
        groupId: m.groupId || 'main',
        round: m.round,
        homeId: m.homeId,
        awayId: m.awayId,
        homeScore: m.status === 'finished' ? (Number(m.homeScore) || 0) : 0,
        awayScore: m.status === 'finished' ? (Number(m.awayScore) || 0) : 0,
        status: m.status === 'finished' ? 'finished' : 'pending',
        ...(m.startAt ? { startAt: m.startAt } : {}),
        ...(m.whenLabel ? { whenLabel: m.whenLabel } : {}),
        ...(m.stadium || homeTeam.stadium ? { stadium: m.stadium || homeTeam.stadium } : {}),
        ...(m.city || homeTeam.city ? { city: m.city || homeTeam.city } : {})
      });
    });
    if (!added.length) return control.toast('Esses jogos já estão na lista da rodada.');
    patchRound(competition.id, [...existing, ...added]);
    control.toast(`${added.length} ${added.length === 1 ? 'jogo adicionado' : 'jogos adicionados'} à rodada.`);
  }

  function addRoundGame(id = roundCompetitionId(), selectedGroup) {
    createEmptyTable(id);
    const competition = ((state().catalog || {}).competitions || []).find(item => item.id === id);
    if (!competition) return control.toast('Escolha uma competição.', true);
    const rawGroup = selectedGroup || roundGroupId(competition);
    const teams = roundTeams(competition, rawGroup);
    if (teams.length < 2) return control.toast('A competição precisa de pelo menos dois times.', true);
    const groups = (competition.format && competition.format.groups) || [];
    const saveGroup = rawGroup === '__all__' ? ((groups[0] && groups[0].id) || 'main') : rawGroup;
    const homeTeam = ((state().catalog || {}).teams || []).find(team => team.id === teams[0]) || {};
    patchRound(competition.id, [...roundGames(competition.id), {
      id: `jogo_${Date.now()}`, groupId: saveGroup, homeId: teams[0], awayId: teams[1], homeScore: 0, awayScore: 0, status: 'live',
      ...(homeTeam.stadium ? { stadium: homeTeam.stadium } : {}),
      ...(homeTeam.city ? { city: homeTeam.city } : {})
    }]);
  }

  // Fechar rodada: os jogos encerrados (inclusive o da transmissão) entram na tabela oficial do Banco.
  function closeRoundNow(id = roundCompetitionId()) {
    const catalogData = state().catalog || {};
    const original = (catalogData.competitions || []).find(item => item.id === id);
    if (!original) return control.toast('Escolha uma competição com tabela.', true);
    const live = (state().visual.liveRounds || {})[id] || {};
    const byMatches = original.tableMode === 'matches';
    const round = window.PlacarStandings.liveRound(original, live.games || [], game(), live.closedGameId || '', live.feed || null, live.closedEventIds || [], live.official || null, true);
    if (round.ambiguous) return control.toast('Há mais de um confronto possível. Confira a rodada dos jogos antes de fechar.', true);
    const finished = round.games.filter(item => item.status === 'finished');
    if (!finished.length) return control.toast('Nenhum jogo encerrado para fechar.', true);
    if (byMatches) {
      const teams = new Set((catalogData.teams || []).map(item => item.id));
      if (finished.some(item => !teams.has(item.homeId) || !teams.has(item.awayId))) return control.toast('Cadastre no Banco os dois times de cada jogo antes de fechar.', true);
    }
    const groups = (original.format && original.format.groups) || [];
    let competition = { ...JSON.parse(JSON.stringify(original)), round: { games: round.games } };
    (groups.length ? groups.map(group => group.id) : ['main']).forEach(key => { competition = window.PlacarStandings.closeRound(competition, key); });
    if (byMatches && competition.round.games.some(item => item.status === 'finished')) {
      return control.toast('Rodada aberta. Confira o número da rodada, os confrontos repetidos e o limite de 1.000 jogos no Banco.', true);
    }
    const destination = byMatches ? 'no histórico de jogos' : 'na tabela oficial';
    if (!window.confirm(`Fechar a rodada? ${finished.length} jogo(s) encerrado(s) ${destination} de ${original.name}.`)) return;
    const broadcastClosed = finished.find(item => item.fromBroadcast);
    const remaining = byMatches ? (live.games || []).filter(item => !round.closedTypedIds.includes(item.id)) : competition.round.games.filter(item => !item.fromBroadcast);
    competition.round = { games: [] };
    const nextCatalog = { ...catalogData, competitions: catalogData.competitions.map(item => item.id === id ? competition : item) };
    // Jogos do SofaScore encerrados ficam marcados como fechados (não contam de novo nas próximas leituras).
    const closedEventIds = [...new Set([...(live.closedEventIds || []), ...finished.filter(item => item.fromFeed || (byMatches && item.eventId)).map(item => String(item.eventId))])].slice(-60);
    const closedGameId = broadcastClosed ? (byMatches ? broadcastClosed.id : game().id) : (live.closedGameId || '');
    control.queuePatch({ catalog: nextCatalog, visual: { liveRounds: { [id]: { games: remaining.filter(item => !item.fromFeed), closedGameId, closedEventIds } } } });
    control.toast(`Rodada fechada: ${finished.length} jogo(s) ${destination}.`);
  }

  // Copa (Modelo 3): competição com mata-mata (a do jogo ou outra), chave ou confrontos de uma fase.
  let cupToken = '';
  const cupChecked = new Set();
  const cupCompetition = () => {
    const competitions = ((state().catalog || {}).competitions || []).filter(item => item.knockout && item.knockout.enabled);
    const id = $('#cupCompetition').value || game().match.catalogCompetitionId || '';
    return competitions.find(item => item.id === id) || null;
  };
  // Chave pelo SofaScore: a copa escolhida (ou a do jogo, mesmo antes de ter mata-mata); ligada, o alimentador troca
  // a chave do Banco pela do SofaScore a cada 2 min enquanto lê um jogo dessa copa. O placar ao vivo da transmissão manda.
  const cupFeedCompetition = () => cupCompetition() || ((state().catalog || {}).competitions || []).find(item => item.id === game().match.catalogCompetitionId) || null;
  function renderCupFeed() {
    const competition = cupFeedCompetition();
    const sofascoreId = competition && competition.externalIds ? String(competition.externalIds.sofascore || '') : '';
    const cup = competition ? ((((state().visual || {}).liveRounds || {})[competition.id] || {}).cup || null) : null;
    const toggle = $('#cupSofaScoreToggle');
    if (document.activeElement !== toggle) toggle.checked = Boolean(cup && cup.enabled);
    toggle.disabled = !competition || !sofascoreId;
    const age = cup && cup.updatedAt ? Math.max(0, Math.round((Date.now() - cup.updatedAt) / 1000)) : 0;
    const missing = cup && cup.enabled ? (cup.unknownTeams || []).length : 0;
    $('#cupSofaScoreInfo').textContent = !competition ? 'Escolha a copa ou ligue o jogo a uma competição do Banco.'
      : !sofascoreId ? `${competition.name}: vale a chave montada no Banco. O SofaScore é opcional (pede o ID dela em Banco → competição).`
        : !(cup && cup.enabled) ? 'Desligada: a chave do Banco fica como está.'
          : !cup.updatedAt ? 'Ligada: a chave chega na próxima leitura (até 2 min), enquanto o alimentador lê um jogo desta copa.'
            : `Atualizada há ${age < 60 ? `${age} s` : `${Math.round(age / 60)} min`}${missing ? ` · ${missing} time(s) fora do Banco: use "Importar chave do SofaScore" no Banco` : ''}`;
  }
  // Jogo da transmissão na copa: aviso, Gravar resultado e agregado com a ida (uma vez por confronto).
  const aggregateApplied = new Set();
  const gameCup = () => ((state().catalog || {}).competitions || []).find(item => item.id === game().match.catalogCompetitionId && item.knockout && item.knockout.enabled) || null;
  function renderCupBroadcast() {
    const K = window.PlacarKnockout;
    const competition = gameCup();
    const teams = new Map(((state().catalog || {}).teams || []).map(team => [team.id, team]));
    const found = competition ? K.broadcastTie(competition, game(), state().catalog) : null;
    let text;
    if (!competition) text = 'Jogo da transmissão: ligue o jogo a uma competição com mata-mata (Preparar jogo > Competição).';
    else if (!game().teams.home.catalogTeamId || !game().teams.away.catalogTeamId) text = 'Jogo da transmissão: os dois times precisam vir do Banco (Preparar jogo > Times).';
    else if (!found) text = 'Jogo da transmissão: os times do jogo não formam um confronto desta copa.';
    else {
      const phase = K.resolveKnockout(competition, state().catalog).phases.find(item => item.key === found.phaseKey);
      const leg = phase.legs === 2 ? (found.leg === 'leg2' ? 'VOLTA' : 'IDA') : 'JOGO ÚNICO';
      const abbr = id => (teams.get(id) || {}).abbr || '?';
      const base = K.aggregateBase(competition, game(), state().catalog);
      text = `Jogo da transmissão: ${leg} · ${phase.name} · ${abbr(game().teams.home.catalogTeamId)} × ${abbr(game().teams.away.catalogTeamId)}`
        + (base ? ` (ida ${base.home} × ${base.away})` : '') + (found.status === 'pending' ? ' · ainda não começou' : '');
      // Volta com a ida gravada: o agregado do placar pega a ida sozinho (uma vez; depois vale o que o operador mudar).
      const key = base && `${game().id}|${base.tieId}`;
      if (base && game().match.aggregateCupTie !== base.tieId && !aggregateApplied.has(key)) {
        aggregateApplied.add(key);
        control.queuePatch({ match: { aggregateEnabled: true, aggregateHomeBase: base.home, aggregateAwayBase: base.away, aggregateCupTie: base.tieId } });
        control.toast(`Agregado ligado com a ida da copa (${base.home} × ${base.away}).`);
      }
    }
    $('#cupBroadcastInfo').textContent = text;
    $('#cupRecordButton').disabled = !found || found.status === 'pending';
  }

  function recordCupResult() {
    const K = window.PlacarKnockout;
    const catalogData = state().catalog || {};
    const competition = gameCup();
    const updated = competition ? K.recordBroadcast(competition, game(), state().catalog) : null;
    if (!updated) return control.toast('O jogo ainda não começou (ou não é um confronto da copa).', true);
    control.queuePatch({ catalog: { ...catalogData, competitions: catalogData.competitions.map(item => item.id === competition.id ? updated : item) } });
    control.toast(`Resultado gravado no Banco (${competition.name}).`);
  }

  function renderCupCard() {
    const K = window.PlacarKnockout;
    if (!K) return;
    renderCupBroadcast();
    renderCupFeed();
    const catalogData = state().catalog || {};
    // As com mata-mata e as outras com participantes (dá para ligar o mata-mata daqui).
    const competitions = (catalogData.competitions || []).filter(item => (item.knockout && item.knockout.enabled) || (item.participantIds || []).length > 1);
    const select = $('#cupCompetition');
    const kind = $('#cupKind').value;
    const competition = cupCompetition();
    const phases = competition ? K.phaseList(competition.knockout) : [];
    const phaseSelect = $('#cupPhase');
    const phaseKey = phases.some(phase => phase.key === phaseSelect.value) ? phaseSelect.value : (phases[0] || {}).key || '';
    const resolved = competition ? K.resolveKnockout(competition, state().catalog).phases.find(phase => phase.key === phaseKey) : null;
    const teams = new Map((catalogData.teams || []).map(team => [team.id, team]));
    const abbr = id => (teams.get(id) || {}).abbr || 'a definir';
    $('#cupPhaseField').style.display = kind === 'phase' ? '' : 'none';
    $('#cupFromField').style.display = kind === 'bracket' ? '' : 'none';
    const fromPhases = phases.filter(phase => ['r64', 'r32', 'r16', 'qf', 'sf'].includes(phase.key));
    const fromSelect = $('#cupFrom');
    const fromKey = fromPhases.some(phase => phase.key === fromSelect.value) ? fromSelect.value : (fromPhases[0] || {}).key || '';
    $('#cupTiesField').style.display = kind === 'phase' ? '' : 'none';
    const token = JSON.stringify([competitions.map(item => [item.id, item.name, Boolean(item.knockout && item.knockout.enabled)]), select.value, game().match.catalogCompetitionId, kind, phases.map(phase => phase.key), phaseKey, fromKey, resolved && resolved.ties.map(tie => [tie.id, tie.homeId, tie.awayId])]);
    if (token === cupToken || select.closest('.live-cup-card').contains(document.activeElement)) return;
    cupToken = token;
    const previous = select.value;
    select.textContent = '';
    select.appendChild(new Option('Do jogo (Preparar jogo)', ''));
    competitions.forEach(item => select.appendChild(new Option(item.knockout && item.knockout.enabled ? item.name : `${item.name} (sem mata-mata)`, item.id)));
    select.value = [...select.options].some(option => option.value === previous) ? previous : '';
    phaseSelect.textContent = '';
    phases.forEach(phase => phaseSelect.appendChild(new Option(phase.name, phase.key)));
    phaseSelect.value = phaseKey;
    fromSelect.textContent = '';
    fromPhases.forEach(phase => fromSelect.appendChild(new Option(phase.name, phase.key)));
    fromSelect.value = fromKey;
    const box = $('#cupTies');
    box.textContent = '';
    const plainCup = !competition && (catalogData.competitions || []).find(item => item.id === (select.value || game().match.catalogCompetitionId || ''));
    $('#cupEnable').hidden = !plainCup;
    if (plainCup) $('#cupEnable').textContent = `Ligar o mata-mata de ${plainCup.name}`;
    $('#cupTiesField').style.display = kind === 'phase' || !competition ? '' : 'none';
    if (!competition) box.appendChild(Object.assign(document.createElement('span'), { className: 'hint', textContent: plainCup ? `${plainCup.name} não tem mata-mata. Ligue aqui e monte os confrontos em Banco esportivo > competição > Mata-mata.` : 'Escolha uma competição com mata-mata (Banco esportivo > competição > Mata-mata).' }));
    (resolved ? resolved.ties : []).forEach((tie, index) => {
      const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked: cupChecked.has(tie.id) });
      input.addEventListener('change', () => { if (input.checked) cupChecked.add(tie.id); else cupChecked.delete(tie.id); });
      const label = document.createElement('label');
      label.append(input, document.createTextNode(`Jogo ${index + 1}: ${abbr(tie.homeId)} × ${abbr(tie.awayId)}`));
      box.appendChild(label);
    });
  }

  function showCup() {
    const K = window.PlacarKnockout;
    // Confronto do jogo: faixa "Informações" com IDA → VOLTA → AGREGADO → PÊNALTIS (placar no ar).
    if ($('#cupKind').value === 'tie') {
      const seconds = Math.max(1, Math.min(120, Math.round(Number($('#cupSeconds').value) || 10)));
      if (!window.Placar.model3StatSnapshot(game(), { key: 'tie' }, state().catalog, 0)) return control.toast('O jogo da transmissão não é um confronto de uma copa (veja o aviso no cartão).', true);
      control.queuePatch({ visual: { statShow: { key: 'tie', id: Date.now(), seconds, fixed: $('#cupFixed').checked, active: true } } });
      return control.toast('Confronto do jogo no ar.');
    }
    const competition = cupCompetition();
    if (!K || !competition) return control.toast('Escolha uma competição com mata-mata (ou ligue o jogo a ela em Preparar jogo).', true);
    const kind = $('#cupKind').value === 'phase' ? 'phase' : 'bracket';
    const phase = kind === 'phase' ? $('#cupPhase').value : '';
    const from = kind === 'bracket' ? $('#cupFrom').value : '';
    const valid = new Set(((K.resolveKnockout(competition, state().catalog).phases.find(item => item.key === phase)) || { ties: [] }).ties.map(tie => tie.id));
    const tieIds = [...cupChecked].filter(id => valid.has(id));
    const seconds = Math.max(1, Math.min(120, Math.round(Number($('#cupSeconds').value) || 10)));
    const snapshot = kind === 'phase' ? K.phaseSnapshot(competition, state().catalog, phase, tieIds) : K.bracketSnapshot(competition, state().catalog);
    if (!snapshot) return control.toast('Essa copa não tem o que mostrar.', true);
    control.queuePatch({ visual: { cupShow: { id: Date.now(), action: 'show', competitionId: competition.id, kind, phase, from, tieIds, seconds, fixed: $('#cupFixed').checked } } });
    control.toast(kind === 'phase' ? 'Confrontos da fase no ar.' : 'Chave da copa no ar.');
  }

  function showTable() {
    const competitionId = $('#tableCompetition').value || game().match.catalogCompetitionId || '';
    if (!competitionId) return control.toast('Escolha a competição (ou ligue o jogo a uma competição em Preparar jogo).', true);
    createEmptyTable(competitionId);
    const request = tableRequest();
    if (!window.PlacarStandings.tableSnapshot(state().catalog, request, game(), state().visual.liveRounds || {})) return control.toast('Essa tabela está vazia (ou o recorte não tem times).', true);
    control.queuePatch({ visual: { tableShow: request } });
    control.toast(`Tabela ${tableKind === 'full' ? 'completa' : 'mini'} no ar.`);
  }
  // O pedido da tabela como os campos estão (também usado no "Como vai entrar").
  function tableRequest() {
    const seconds = Math.max(1, Math.min(120, Math.round(Number($('#tableSeconds').value) || 8)));
    const competitionId = $('#tableCompetition').value || game().match.catalogCompetitionId || '';
    return {
      id: Date.now(), action: 'show', competitionId, groupId: $('#tableGroup').value || '', kind: tableKind, mode: $('#tableMode').value,
      page: Math.max(1, Math.min(10, Math.round(Number($('#tablePage').value) || 1))), top: Math.max(1, Math.min(20, Math.round(Number($('#tableTop').value) || 4))),
      teamIds: [...$('#tableTeams').selectedOptions].map(option => option.value), seconds, fixed: $('#tableFixed').checked, live: $('#tableLive').checked, highlightTeams: !$('#tableHighlightTeams') || $('#tableHighlightTeams').checked, style: $('#tableStyle').value, season: $('#tableSeason').value.trim(), heading: $('#tableHeading').value.trim()
    };
  }
  control.shared.tableRequest = tableRequest;

  // VAR (Modelo 3): time (ou sem time), jogador, checagem (fica no ar até a decisão) e decisão com efeito no placar.
  let varSide = 'none';
  let varKind = 'check';
  let varToken = '';
  let varChoices = new Map();
  const VAR_NEEDS_TEAM = ['goalCancelled', 'redCard', 'cardCancelled', 'identity'];
  function renderVarRow() {
    $$('[data-var-side]').forEach(button => button.classList.toggle('is-current', button.dataset.varSide === varSide));
    $$('[data-var-kind]').forEach(button => button.classList.toggle('is-current', button.dataset.varKind === varKind));
    const onAir = (state().visual && state().visual.varShow) || {};
    const live = onAir.phase === 'check';
    $('#varDecisionBlock').classList.toggle('is-live', live);
    $('#varLive').hidden = !live;
    if (live) $('#varLive').textContent = `NO AR: ${(window.Placar.VAR_KINDS[onAir.kind] || window.Placar.VAR_KINDS.check)} — ${onAir.motive || ''}`;
    const select = $('#varPlayer');
    select.disabled = varSide === 'none';
    if (document.activeElement === select) return;
    const options = varSide === 'none' ? { starters: [], bench: [], roster: [] } : window.Placar.scorerOptions(game(), state().catalog, varSide);
    const token = JSON.stringify([varSide, options]);
    if (token === varToken) return;
    varToken = token;
    const previous = select.value;
    varChoices = new Map();
    select.textContent = '';
    const groups = [['Titulares', options.starters], ['Reservas', options.bench], ['Elenco do Banco', options.roster]].filter(([, items]) => items.length);
    select.appendChild(new Option(varSide === 'none' ? 'Sem jogador' : 'Jogador (opcional)', ''));
    groups.forEach(([label, items]) => {
      const group = document.createElement('optgroup');
      group.label = label;
      items.forEach(item => {
        varChoices.set(item.key, item);
        group.appendChild(new Option([item.number, item.name].filter(Boolean).join(' '), item.key));
      });
      select.appendChild(group);
    });
    select.value = varChoices.has(previous) ? previous : '';
  }

  function varSideValue() { return varSide === 'none' ? '' : varSide; }

  function showVarCheck(motive) {
    const text = String(motive || '').trim();
    if (!text) return control.toast('Escreva o motivo.', true);
    control.queuePatch({ visual: { varShow: { id: Date.now(), phase: 'check', side: varSideValue(), kind: varKind, motive: text } } });
    control.toast(`VAR: ${varKind === 'monitor' ? 'revisão no monitor' : 'checagem'} — ${text.toLocaleLowerCase('pt-BR')}.`);
  }

  function showVarDecision(decision, text = '') {
    const side = varSideValue();
    if (VAR_NEEDS_TEAM.includes(decision) && !side) return control.toast('Escolha o time.', true);
    if (decision === 'custom' && !String(text).trim()) return control.toast('Escreva a decisão.', true);
    const choice = side ? varChoices.get($('#varPlayer').value) : null;
    const cardType = $('#varCardType').value;
    const patch = { visual: { varShow: { id: Date.now(), phase: 'decision', side, decision, decisionText: String(text).trim(), cardType,
      catalogPlayerId: choice ? choice.catalogPlayerId : '', number: choice ? choice.number : '', name: choice ? choice.name : '' } } };
    const effect = rules.varDecisionEffect(game(), { decision, side, cardType });
    if (effect) control.deepMerge(patch, manualPatch(effect.group, effect.patch));
    control.queuePatch(patch);
    const label = decision === 'custom' ? String(text).trim() : window.Placar.VAR_DECISIONS[decision];
    control.toast(`VAR: ${String(label).toLocaleLowerCase('pt-BR')}.`);
  }

  // Substituição (Modelo 3): até 5 pares sai/entra; Mostrar troca na escalação do jogo e pede os GCs.
  let subSide = 'home';
  let subToken = '';
  let subPairs = [{ out: '', in: '' }];
  let subOut = new Map();
  let subIn = new Map();
  function subLabel(item) { return [item.number, item.name].filter(Boolean).join(' '); }
  function renderSubRow() {
    $$('[data-sub-side]').forEach(button => button.classList.toggle('is-current', button.dataset.subSide === subSide));
    const box = $('#subPairs');
    if (box.contains(document.activeElement)) return;
    const options = window.Placar.substitutionOptions(game(), state().catalog, subSide);
    const token = JSON.stringify([subSide, options, subPairs]);
    if (token !== subToken) {
      subToken = token;
      subOut = new Map(options.out.map(item => [item.key, item]));
      subIn = new Map(options.in.map(item => [item.key, item]));
      box.textContent = '';
      subPairs.forEach((pair, index) => {
        const row = document.createElement('div');
        row.className = 'sub-pair';
        const out = document.createElement('select');
        out.className = 'sub-out scorer-player';
        out.setAttribute('aria-label', `Sai (par ${index + 1})`);
        out.appendChild(new Option(options.out.length ? 'Quem sai' : 'Sem titulares', ''));
        options.out.forEach(item => out.appendChild(new Option(subLabel(item), item.key)));
        out.value = subOut.has(pair.out) ? pair.out : '';
        const incoming = document.createElement('select');
        incoming.className = 'sub-in scorer-player';
        incoming.setAttribute('aria-label', `Entra (par ${index + 1})`);
        incoming.appendChild(new Option(options.in.length ? 'Quem entra' : 'Sem reservas', ''));
        [['Reservas', options.in.filter(item => item.benchIndex >= 0)], ['Elenco do Banco', options.in.filter(item => item.benchIndex < 0)]]
          .filter(([, items]) => items.length).forEach(([label, items]) => {
            const group = document.createElement('optgroup');
            group.label = label;
            items.forEach(item => group.appendChild(new Option(subLabel(item), item.key)));
            incoming.appendChild(group);
          });
        incoming.value = subIn.has(pair.in) ? pair.in : '';
        out.addEventListener('change', () => { subPairs[index].out = out.value; });
        incoming.addEventListener('change', () => { subPairs[index].in = incoming.value; });
        const remove = document.createElement('button');
        remove.className = 'chip';
        remove.textContent = '×';
        remove.title = 'Tirar este par';
        remove.disabled = subPairs.length === 1;
        remove.addEventListener('click', () => { subPairs.splice(index, 1); renderSubRow(); });
        const outMark = document.createElement('span');
        outMark.className = 'sub-mark out';
        outMark.textContent = '▼ Sai';
        const inMark = document.createElement('span');
        inMark.className = 'sub-mark in';
        inMark.textContent = '▲ Entra';
        row.append(outMark, out, inMark, incoming, remove);
        box.appendChild(row);
      });
    }
    $('#subAddPair').disabled = subPairs.length >= 5;
    $('#subUndo').disabled = !((game().lineups || {})[subSide] || {}).subLog || !game().lineups[subSide].subLog.length;
  }

  function showSubstitution() {
    const lineup = (game().lineups || {})[subSide];
    const chosen = subPairs.map(pair => ({ out: subOut.get(pair.out), in: subIn.get(pair.in) }));
    if (!lineup || chosen.some(pair => !pair.out || !pair.in)) return control.toast('Confira os pares: jogador repetido ou vazio.', true);
    const pairs = chosen.map(pair => ({
      slot: pair.out.slot,
      benchIndex: pair.in.benchIndex,
      player: pair.in.benchIndex >= 0 ? lineup.bench[pair.in.benchIndex]
        : { catalogPlayerId: pair.in.catalogPlayerId, number: pair.in.number, name: pair.in.name, photo: window.Placar.scorerPhoto(game(), state().catalog, subSide, { catalogPlayerId: pair.in.catalogPlayerId }) }
    }));
    const next = rules.applySubstitutions(lineup, pairs);
    if (!next) return control.toast('Confira os pares: jogador repetido ou vazio.', true);
    const subPairsPayload = chosen.map(pair => ({ outNumber: pair.out.number, outName: pair.out.name, inNumber: pair.in.number, inName: pair.in.name }));
    control.queuePatch({
      lineups: { [subSide]: { starters: next.starters, bench: next.bench, subbedOff: next.subbedOff, subLog: next.subLog } },
      visual: { subShow: { id: Date.now(), side: subSide, pairs: subPairsPayload, events: [{ side: subSide, pairs: subPairsPayload }] } }
    });
    control.toast(chosen.map(pair => `${subLabel(pair.in)} no lugar de ${subLabel(pair.out)}`).join(' · ') + '.');
    subPairs = [{ out: '', in: '' }];
    subToken = '';
  }

  function undoSubstitution() {
    const lineup = (game().lineups || {})[subSide];
    const back = lineup && rules.undoSubstitutions(lineup);
    if (!back) return control.toast('Nada para desfazer (ou a escalação mudou).', true);
    control.queuePatch({ lineups: { [subSide]: { starters: back.starters, bench: back.bench, subbedOff: back.subbedOff, subLog: back.subLog } } });
    control.toast('Última substituição desfeita.');
    subToken = '';
  }

  // Cartão (Modelo 3): lado e jogador como no Autor do gol; vermelho e 2º amarelo somam o cartão vermelho do placar.
  let cardSide = 'home';
  let cardToken = '';
  let cardChoices = new Map();
  function renderCardRow() {
    $$('[data-card-side]').forEach(button => button.classList.toggle('is-current', button.dataset.cardSide === cardSide));
    const select = $('#cardPlayer');
    if (document.activeElement !== select) {
      const options = window.Placar.scorerOptions(game(), state().catalog, cardSide);
      const token = JSON.stringify([cardSide, options]);
      if (token !== cardToken) {
        cardToken = token;
        const previous = select.value;
        cardChoices = new Map();
        select.textContent = '';
        const groups = [['Titulares', options.starters], ['Reservas', options.bench], ['Elenco do Banco', options.roster]].filter(([, items]) => items.length);
        select.appendChild(new Option(groups.length ? 'Escolha o jogador' : 'Sem jogadores na escalação', ''));
        groups.forEach(([label, items]) => {
          const group = document.createElement('optgroup');
          group.label = label;
          items.forEach(item => {
            cardChoices.set(item.key, item);
            group.appendChild(new Option([item.number, item.name].filter(Boolean).join(' '), item.key));
          });
          select.appendChild(group);
        });
        select.value = cardChoices.has(previous) ? previous : '';
      }
    }
    $$('[data-card-type]').forEach(button => { button.disabled = !cardChoices.has(select.value); });
  }
  // Jogador pendurado (regra de suspensão da competição no Banco): já deixa marcado "Fora do próximo jogo".
  function cardRule() { return window.PlacarSuspension ? window.PlacarSuspension.ruleForGame(game(), state().catalog) : null; }
  function cardHangingCheck() {
    const choice = cardChoices.get($('#cardPlayer').value);
    const rule = cardRule();
    const hanging = Boolean(choice && rule && window.PlacarSuspension.isHanging(choice.yellowCards, rule));
    if ($('#cardSuspended')) $('#cardSuspended').checked = hanging;
    if ($('#cardHanging')) { $('#cardHanging').hidden = !hanging; $('#cardHanging').textContent = hanging ? `Pendurado (${choice.yellowCards} amarelo${choice.yellowCards > 1 ? 's' : ''})` : ''; }
  }

  function showCard(type) {
    const choice = cardChoices.get($('#cardPlayer').value);
    if (!choice) return control.toast('Escolha o jogador.', true);
    const rule = cardRule();
    const byRule = Boolean(rule && type === 'secondYellow' && window.PlacarSuspension.outNextGame(type, choice.yellowCards, rule));
    const suspended = (Boolean($('#cardSuspended') && $('#cardSuspended').checked) || byRule) && type !== 'red';
    const patch = { visual: { cardShow: { id: Date.now(), side: cardSide, type, catalogPlayerId: choice.catalogPlayerId, number: choice.number, name: choice.name, suspended } } };
    const redCards = rules.cardRedCards(game().teams[cardSide], type);
    if (redCards !== null) control.deepMerge(patch, manualPatch('redCards', { teams: { [cardSide]: { redCards } } }));
    control.queuePatch(patch);
    const labels = { yellow: 'Cartão amarelo', red: 'Cartão vermelho', secondYellow: 'Segundo amarelo' };
    if ($('#cardSuspended')) $('#cardSuspended').checked = false;
    if ($('#cardHanging')) $('#cardHanging').hidden = true;
    control.toast(`${labels[type]}: ${[choice.number, choice.name].filter(Boolean).join(' ')}${suspended ? ' (fora do próximo jogo)' : ''}.`);
  }

  // Autor do gol (Modelo 3): escolhe o lado e o jogador (escalação + elenco do Banco) e pede a faixa.
  let scorerSide = 'home';
  let scorerOwn = false;
  let scorerToken = '';
  let lastAutoScorerKey = '';
  let scorerChoices = new Map();
  function renderScorerRow() {
    const autoScorer = game().sofascore && game().sofascore.lastScorer || {};
    const autoKey = [autoScorer.key, autoScorer.side, autoScorer.name].filter(Boolean).join('|');
    let autoTargetName = '';
    if (autoKey && autoKey !== lastAutoScorerKey && (autoScorer.side === 'home' || autoScorer.side === 'away')) {
      lastAutoScorerKey = autoKey;
      scorerSide = autoScorer.side;
      scorerOwn = Boolean(autoScorer.ownGoal);
      scorerToken = '';
      autoTargetName = String(autoScorer.name || '').trim().toLowerCase();
    }
    $$('[data-scorer-side]').forEach(button => button.classList.toggle('is-current', button.dataset.scorerSide === scorerSide));
    $('#scorerOwn').classList.toggle('is-current', scorerOwn);
    const select = $('#scorerPlayer');
    if (document.activeElement === select) return;
    // Gol contra: o lado escolhido é o do time que ganhou o gol; a lista é a do outro time.
    const options = window.Placar.scorerOptions(game(), state().catalog, scorerOwn ? (scorerSide === 'away' ? 'home' : 'away') : scorerSide);
    const token = JSON.stringify([scorerSide, scorerOwn, options]);
    if (token === scorerToken) return;
    scorerToken = token;
    const previous = select.value;
    scorerChoices = new Map();
    select.textContent = '';
    const groups = [['Titulares', options.starters], ['Reservas', options.bench], ['Elenco do Banco', options.roster]].filter(([, items]) => items.length);
    if (!groups.length) select.appendChild(new Option('Sem jogadores na escalação', ''));
    else select.appendChild(new Option('Escolha o jogador', ''));
    let matchedKey = '';
    groups.forEach(([label, items]) => {
      const group = document.createElement('optgroup');
      group.label = label;
      items.forEach(item => {
        scorerChoices.set(item.key, item);
        if (!matchedKey && autoTargetName && String(item.name || '').trim().toLowerCase() === autoTargetName) matchedKey = item.key;
        group.appendChild(new Option([item.number, item.name].filter(Boolean).join(' '), item.key));
      });
      select.appendChild(group);
    });
    select.value = matchedKey || (scorerChoices.has(previous) ? previous : '');
  }

  // Nome no placar: um toque mostra o nome por alguns segundos; travado, fica até destravar.
  function nameReveal() {
    const value = state().visual && state().visual.nameReveal || {};
    return { id: Number(value.id) || 0, sides: Array.isArray(value.sides) ? value.sides : [], locked: value.locked === true };
  }

  let previewChoice = '';
  try { previewChoice = localStorage.getItem('placar.livePreview') || ''; } catch {}
  // Cena que mostra o jogo em operação: a principal, se for dela; senão a primeira que o mostra.
  function previewFor(visuals, main) {
    const shows = visual => (((visual || {}).modules || {}).scoreboard || {}).gameId === game().id;
    return shows(main) ? main : visuals.find(shows) || main;
  }
  let lastPreviewPick = '';
  function renderPreviewPick(visuals, main) {
    const select = $('#livePreviewScene');
    if (previewChoice && previewChoice !== 'obs' && !visuals.some(visual => visual.id === previewChoice)) previewChoice = '';
    const auto = previewFor(visuals, main);
    const token = JSON.stringify([visuals.map(visual => [visual.id, visual.name]), auto && auto.id]);
    if (token !== lastPreviewPick) {
      lastPreviewPick = token;
      select.replaceChildren(new Option(`Cena do jogo (${auto ? auto.name : '—'})`, ''), ...visuals.map(visual => new Option(visual.name, visual.id)), new Option('OBS no ar', 'obs'));
    }
    if (document.activeElement !== select) select.value = previewChoice;
  }
  // "OBS no ar": uma foto por segundo da cena que está no programa do OBS.
  async function previewObs() {
    if (previewChoice === 'obs' && control.liveShown() && !document.hidden && !$('.live-preview-card').hasAttribute('data-preview-off')) {
      const link = window.PlacarObsLink;
      const image = $('#livePreviewObs');
      try {
        if (!link || !link.connected()) throw new Error('sem OBS');
        const current = await link.request('GetCurrentProgramScene');
        const { imageData } = await link.request('GetSourceScreenshot', { sourceName: current.currentProgramSceneName || current.sceneName, imageFormat: 'jpg', imageWidth: 640, imageCompressionQuality: 60 });
        image.src = imageData;
        image.alt = 'OBS no ar';
      } catch { image.removeAttribute('src'); image.alt = 'Conecte o OBS (página OBS)'; }
    }
    setTimeout(previewObs, 1000);
  }
  function renderSceneOptions() {
    const visuals = visualItems(state());
    const main = rules.mainVisual(state());
    if (!visuals.some(visual => visual.id === lineupTargetId) || lineupTargetId === main.id) lineupTargetId = '';
    const lineupOff = visual => Boolean(window.PlacarArts) && !window.PlacarArts.sceneHas(visual, 'escalacao');
    const token = JSON.stringify([visuals.map(visual => [visual.id, visual.name, lineupOff(visual)]), main.id, lineupTargetId]);
    if (token !== lastSceneOptions) {
      lastSceneOptions = token;
      const select = $('#lineupTargetScene');
      select.textContent = '';
      visuals.forEach(visual => {
        const option = document.createElement('option');
        option.value = visual.id === main.id ? '' : visual.id;
        option.textContent = `na ${visual.name}${visual.id === main.id ? ' (principal)' : ''}${lineupOff(visual) ? ' (escalação desligada na cena)' : ''}`;
        select.appendChild(option);
      });
      select.value = lineupTargetId;
    }
    const targetLineup = (lineupTarget().modules || {}).lineup || {};
    if (document.activeElement !== $('#lineupAuto')) $('#lineupAuto').checked = targetLineup.auto !== false;
    // Prévia: segue o jogo em operação (a cena que o mostra), uma cena escolhida ou o que o OBS tem no ar.
    renderPreviewPick(visuals, main);
    const frame = $('#livePreviewFrame');
    const picked = previewChoice === 'obs' ? null : visuals.find(visual => visual.id === previewChoice) || previewFor(visuals, main);
    const source = picked ? `overlay.html?preview=1&visual=${encodeURIComponent(picked.id)}` : '';
    frame.hidden = !picked;
    $('#livePreviewObs').hidden = Boolean(picked);
    // No celular a prévia só carrega quando pedida: cada prévia consulta o servidor 4 vezes por segundo pelo túnel.
    const card = $('.live-preview-card');
    const off = !control.liveShown() || (phone.matches && document.body.dataset.liveTab !== 'preview');
    card.toggleAttribute('data-preview-off', off);
    if (off && frame.dataset.source) {
      frame.removeAttribute('src');
      frame.dataset.source = '';
    }
    if (!picked) { if (frame.dataset.source) { frame.removeAttribute('src'); frame.dataset.source = ''; } }
    else if (frame.dataset.source !== source && !off) {
      frame.dataset.source = source;
      frame.src = source;
    }
  }

  function renderOtherGames() {
    const current = game();
    const others = gameItems(state()).filter(item => item.id !== current.id && rules.onAirScenes(state(), item.id).length);
    const token = JSON.stringify(others.map(item => [item.id, item.name, item.teams.home.abbr || item.teams.home.name, item.teams.away.abbr || item.teams.away.name, item.match.scoreHome, item.match.scoreAway]));
    if (token === lastOtherGames) return;
    lastOtherGames = token;
    const strip = $('#otherGamesStrip');
    strip.hidden = !others.length;
    strip.textContent = '';
    others.forEach(item => {
      const row = document.createElement('div');
      row.className = 'other-game';
      const name = document.createElement('strong');
      name.textContent = item.name;
      row.appendChild(name);
      ['home', 'away'].forEach(side => {
        const key = side === 'home' ? 'scoreHome' : 'scoreAway';
        const team = document.createElement('span');
        team.className = 'other-team';
        const label = document.createElement('b');
        label.textContent = item.teams[side].abbr || item.teams[side].name;
        const minus = document.createElement('button');
        minus.className = 'step small';
        minus.textContent = '−';
        minus.dataset.otherScore = `${item.id}:${key}:-1`;
        const score = document.createElement('em');
        score.textContent = String(Number(item.match[key]) || 0);
        const plus = document.createElement('button');
        plus.className = 'step small';
        plus.textContent = '+';
        plus.dataset.otherScore = `${item.id}:${key}:1`;
        team.append(label, minus, score, plus);
        row.appendChild(team);
      });
      strip.appendChild(row);
    });
  }

  function tick() {
    if (!state()) return;
    const current = game();
    const { match, teams } = current;
    control.displayImage($('#liveHomeCrest'), teams.home.crest);
    control.displayImage($('#liveAwayCrest'), teams.away.crest);
    $('#liveHomeName').textContent = teams.home.name || 'TIME DA CASA';
    $('#liveAwayName').textContent = teams.away.name || 'TIME VISITANTE';
    ['home', 'away'].forEach(side => {
      const chip = $(`[data-save-live-team="${side}"]`);
      if (chip) {
        const match = window.PlacarCatalogApply ? window.PlacarCatalogApply.findTeamMatch(state().catalog, {
          id: teams[side].catalogTeamId || (current.lineups && current.lineups[side]?.catalogTeamId),
          sofascoreId: current.sofascore?.[`${side}ExternalId`],
          name: teams[side].name
        }) : null;
        chip.textContent = match ? 'Atualizar no Banco' : 'Salvar no Banco';
        chip.title = match ? `Atualizar "${match.name}" no Banco esportivo com a escalação deste jogo` : 'Salvar time e escalação no Banco esportivo';
      }
    });
    // Os lados são as siglas do jogo (o nome inteiro aparece ao passar o mouse).
    const abbr = { home: teams.home.abbr || 'Casa', away: teams.away.abbr || 'Visitante' };
    $$('[data-scorer-side],[data-card-side],[data-sub-side],[data-var-side]').forEach(button => {
      const side = button.dataset.scorerSide || button.dataset.cardSide || button.dataset.subSide || button.dataset.varSide;
      if (abbr[side] && button.textContent !== abbr[side]) { button.textContent = abbr[side]; button.title = teams[side].name || ''; }
    });
    [['#trackPlayHome', 'home'], ['#trackPlayAway', 'away']].forEach(([id, side]) => { const label = `▶ ${abbr[side]}`; if ($(id).textContent !== label) $(id).textContent = label; });
    ['home', 'away'].forEach(side => { const node = $(`.live-team.${side}`); const color = teams[side].primary || teams[side].color || ''; if (node.dataset.color !== color) { node.dataset.color = color; node.style.setProperty('--team', color || 'var(--primary)'); } });
    $('#liveHomeScore').textContent = Number(match.scoreHome) || 0;
    $('#liveAwayScore').textContent = Number(match.scoreAway) || 0;
    renderRedCards($('#liveHomeRedCards'), teams.home.redCards);
    renderRedCards($('#liveAwayRedCards'), teams.away.redCards);
    const period = $('#livePeriod');
    const labelForPeriod = key => (window.Placar.periodLabelFor ? window.Placar.periodLabelFor(key, match) : (periods[key] || key));
    period.textContent = labelForPeriod(match.period);
    const periodSelect = $('#livePeriodSelect');
    if (periodSelect && document.activeElement !== periodSelect) {
      const order = rules.periodOrderFor ? rules.periodOrderFor(match) : rules.PERIOD_ORDER;
      const list = order.includes(match.period) ? order : [...order, match.period].filter(Boolean);
      const pToken = `${Number(match.halves) === 1 ? '1' : '2'}:${list.join('|')}`;
      if (periodSelect.dataset.order !== pToken) {
        periodSelect.dataset.order = pToken;
        periodSelect.replaceChildren(...list.map(key => new Option(labelForPeriod(key), key)));
      }
      periodSelect.value = match.period || 'PRE_GAME';
    }
    period.classList.toggle('muted', !showPeriodLabel(match.period, match.clock));
    if (document.activeElement !== $('#livePeriodSelect')) $('#livePeriodSelect').value = match.period || 'PRE_GAME';
    $('#liveClock').textContent = formatClock(displayClockSeconds(match.period, match.clock, Date.now(), matchDurations(match)), match.clock);
    // Jogo parado: a palavra no período do painel e o botão aceso.
    if (match.halt) period.textContent = `${period.textContent} · ${match.halt}`;
    $$('[data-halt]').forEach(button => button.classList.toggle('is-current', button.dataset.halt === (match.halt || '') && Boolean(match.halt)));
    $('#woOpen').classList.toggle('is-current', match.halt === 'W.O.');
    // Campo livre do acréscimo: não sobrescreve enquanto você digita.
    if (document.activeElement !== $('#liveAddedInput')) $('#liveAddedInput').value = String(Number(match.additionalTime) || 0);
    renderBadges(current);
    renderStatus(current);
  }

  // Estatísticas (Modelo 3): números por jogo; Mostrar/Retirar vão como pedido para as cenas (visual.statShow).
  let statActiveFilter = 'all';
  let statSearchTerm = '';

  function applyStatFilter() {
    const term = (statSearchTerm || '').trim().toLowerCase();
    $$('[data-stat-key]').forEach(row => {
      const key = row.dataset.statKey;
      const groups = (row.dataset.statGroups || '').split(',').map(s => s.trim());
      const nameEl = row.querySelector('.stat-name');
      const nameText = (nameEl ? (nameEl.value || nameEl.textContent || '') : '').toLowerCase();
      const matchGroup = statActiveFilter === 'all' || groups.includes(statActiveFilter);
      const matchSearch = !term || nameText.includes(term) || key.toLowerCase().includes(term);
      row.classList.toggle('is-hidden', !(matchGroup && matchSearch));
    });
  }

  function renderStats() {
    const g = game();
    const stats = g.stats || {};
    const locks = g.statsLocks || {};
    const ss = g.sofascore || {};
    const lastStats = ss.lastStats || null;
    const statsSource = (g.feedSources && g.feedSources.stats) || 'sofascore';
    const sourceLabel = 'SofaScore';
    const show = (state().visual || {}).statShow || {};
    let hasAnyLock = false;

    $$('[data-stat-key]').forEach(row => {
      const key = row.dataset.statKey;
      const item = key === 'aggregate' ? window.Placar.model3Aggregate(g) : stats[key] || {};
      const homeVal = window.Placar.formatStatValue ? window.Placar.formatStatValue(key, item.home) : `${Number(item.home) || 0}`;
      const awayVal = window.Placar.formatStatValue ? window.Placar.formatStatValue(key, item.away) : `${Number(item.away) || 0}`;
      row.querySelector('[data-stat-value="home"]').textContent = homeVal;
      row.querySelector('[data-stat-value="away"]').textContent = awayVal;
      row.classList.toggle('on-air', show.active === true && show.key === key);

      const isLocked = Boolean(locks[key]);
      row.classList.toggle('is-manual', isLocked);
      const restoreBtn = row.querySelector('[data-stat-restore]');
      if (restoreBtn) {
        const canRestore = isLocked && lastStats && lastStats[key];
        restoreBtn.style.display = canRestore ? 'inline-flex' : 'none';
        restoreBtn.title = `Restaurar para o ${sourceLabel}`;
        if (canRestore) hasAnyLock = true;
      }
    });
    const custom = $('#statCustomName');
    if (custom && document.activeElement !== custom) custom.value = (stats.custom && stats.custom.name) || '';
    const customShowBtn = $('[data-stat-key="custom"] [data-stat-show]');
    if (customShowBtn) customShowBtn.disabled = !String((custom && custom.value) || '').trim();

    const restoreAllBtn = $('#statRestoreAll');
    if (restoreAllBtn) {
      restoreAllBtn.style.display = hasAnyLock ? 'inline-flex' : 'none';
      restoreAllBtn.textContent = `↺ Restaurar ${sourceLabel}`;
      restoreAllBtn.title = `Voltar todas as estatísticas para os números do ${sourceLabel}`;
    }

    applyStatFilter();
  }

  function changeStat(key, which, delta) {
    const item = { ...((game().stats || {})[key] || {}) };
    if (key === 'possession') {
      const home = which === 'home' ? (Number(item.home) || 0) + delta : 100 - ((Number(item.away) || 0) + delta);
      return control.queuePatch({
        stats: { possession: window.Placar.possessionPair(home) },
        statsLocks: { possession: true }
      });
    }
    if (key === 'duelsWonPercent') {
      const home = which === 'home' ? (Number(item.home) || 0) + delta : 100 - ((Number(item.away) || 0) + delta);
      return control.queuePatch({
        stats: { duelsWonPercent: window.Placar.possessionPair(home) },
        statsLocks: { duelsWonPercent: true }
      });
    }
    const isDecimal = window.Placar.STAT_DECIMAL_KEYS && window.Placar.STAT_DECIMAL_KEYS.includes(key);
    if (isDecimal) {
      const cur = Number(item[which]) || 0;
      item[which] = Math.max(0, Math.min(99.99, Math.round((cur + delta) * 100) / 100));
      return control.queuePatch({
        stats: { [key]: { home: Number(item.home) || 0, away: Number(item.away) || 0 } },
        statsLocks: { [key]: true }
      });
    }
    const isPercent = window.Placar.STAT_PERCENT_KEYS && window.Placar.STAT_PERCENT_KEYS.includes(key);
    const max = isPercent ? 100 : 999;
    item[which] = Math.max(0, Math.min(max, Math.round((Number(item[which]) || 0) + delta)));
    control.queuePatch({
      stats: { [key]: { home: Number(item.home) || 0, away: Number(item.away) || 0 } },
      statsLocks: { [key]: true }
    });
  }

  function bindStats() {
    $$('[data-stat-filter]').forEach(btn => btn.addEventListener('click', () => {
      $$('[data-stat-filter]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      statActiveFilter = btn.dataset.statFilter || 'all';
      applyStatFilter();
    }));
    const searchInput = $('#statSearchInput');
    if (searchInput) {
      searchInput.addEventListener('input', e => {
        statSearchTerm = e.target.value || '';
        applyStatFilter();
      });
    }
    $$('[data-stat-step]').forEach(button => button.addEventListener('click', () => {
      changeStat(button.closest('[data-stat-key]').dataset.statKey, button.dataset.statStep, Number(button.dataset.delta));
    }));
    const customInput = $('#statCustomName');
    if (customInput) customInput.addEventListener('input', event => control.queuePatch({ stats: { custom: { name: event.target.value } } }, 300));
    $$('[data-stat-show]').forEach(button => button.addEventListener('click', () => {
      const key = button.closest('[data-stat-key]').dataset.statKey;
      const seconds = Math.max(1, Math.min(120, Math.round(Number($('#statSeconds').value) || 7)));
      control.queuePatch({ visual: { statShow: { key, id: Date.now(), seconds, fixed: $('#statFixed').checked, active: true } } });
    }));
    $('#statHide').addEventListener('click', () => control.queuePatch({ visual: { statShow: { id: Date.now(), active: false } } }));
    $$('[data-stat-restore]').forEach(button => button.addEventListener('click', async () => {
      const key = button.closest('[data-stat-key]').dataset.statKey;
      try {
        await window.Placar.api.request('/api/game/stats/restore', {
          method: 'POST',
          body: { gameId: game().id, key }
        });
        control.refresh();
      } catch (err) {
        console.error('Falha ao restaurar estatística:', err);
      }
    }));
    const restoreAllBtn = $('#statRestoreAll');
    if (restoreAllBtn) {
      restoreAllBtn.addEventListener('click', async () => {
        try {
          await window.Placar.api.request('/api/game/stats/restore', {
            method: 'POST',
            body: { gameId: game().id, key: 'all' }
          });
          control.refresh();
        } catch (err) {
          console.error('Falha ao restaurar todas as estatísticas:', err);
        }
      });
    }
    // Tabelas.
    $$('[data-table-kind]').forEach(button => button.addEventListener('click', () => { tableKind = button.dataset.tableKind === 'full' ? 'full' : 'mini'; renderTableCard(); }));
    ['#tableCompetition', '#tableGroup', '#tableMode'].forEach(selector => $(selector).addEventListener('change', renderTableCard));
    $('#tableShowButton').addEventListener('click', showTable);
    $('#tableAddGame').addEventListener('click', () => addRoundGame());
    if ($('#roundBankAdd')) $('#roundBankAdd').addEventListener('click', () => addBankMatchesToRound());
    if ($('#tableSaveRoundBank')) $('#tableSaveRoundBank').addEventListener('click', () => saveRoundToBankNow());
    if ($('#roundManualNumber')) $('#roundManualNumber').addEventListener('change', event => {
      const id = roundCompetitionId();
      if (!id) return;
      patchRound(id, roundGames(id), { selectedRound: Number(event.target.value) || 0 });
    });
    $('#tableEditGroup').addEventListener('change', renderTableCard);
    $('#tableGroupEditor').addEventListener('toggle', renderTableCard);
    $('#tableEditAdd').addEventListener('click', () => addRoundGame($('#tableCompetition').value || game().match.catalogCompetitionId, $('#tableEditGroup').value));
    $('#tableCloseRound').addEventListener('click', () => closeRoundNow());
    $('#tableEditClose').addEventListener('click', () => closeRoundNow($('#tableCompetition').value || game().match.catalogCompetitionId));
    // Jogos da rodada pelo SofaScore: liga/desliga e cadastra os times que faltam.
    const feedCompetitionId = roundCompetitionId;
    ['#roundCompetition', '#roundGroup'].forEach(selector => $(selector).addEventListener('change', event => { event.target.blur(); roundToken = ''; renderRoundCard(); }));
    $('#roundCalendarPick').addEventListener('change', event => { event.target.dataset.pickedManual = event.target.value === 'manual' ? 'yes' : ''; renderRoundCard(); });
    $('#tableFeedToggle').addEventListener('change', () => {
      const id = feedCompetitionId();
      if (id) control.queuePatch({ visual: { liveRounds: { [id]: { feed: { enabled: $('#tableFeedToggle').checked } } } } });
    });
    $('#tableFeedRegister').addEventListener('click', () => {
      const id = feedCompetitionId();
      const missing = missingTeams(((state().visual.liveRounds || {})[id]) || {});
      if (!missing.length) return;
      const next = window.PlacarCatalogApply.teamsFromRoundFeed(state().catalog, id, missing);
      control.queuePatch({ catalog: next });
      control.toast(`${missing.length} time(s) cadastrado(s) no Banco. Entram na tabela na próxima leitura.`);
    });
    // "Atualizar agora": o alimentador lê a competição na próxima volta (tabela e rodada atual; na Copa, a chave).
    const refreshCompetition = async id => {
      if (!id) return control.toast('Escolha a competição.', true);
      try {
        const competition = ((state().catalog || {}).competitions || []).find(item => item.id === id);
        const season = competition && competition.sofaSeason;
        const body = { competitionId: id, ...(season ? { tournamentId: season.tournamentId, seasonId: season.id } : {}) };
        const response = await fetch('/api/competition-refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const result = await response.json();
        if (result.reason === 'season_changed') return control.toast('A edição foi alterada. Confira a edição selecionada e atualize novamente.', true);
        if (!result.ok) return control.toast('Essa competição não tem o número do SofaScore no Banco (importe ou ligue a um jogo dela uma vez).', true);
        control.toast(result.feeder ? 'Buscando no SofaScore… (alguns segundos)' : 'Pedido feito, mas o alimentador do Windows está desligado.', !result.feeder);
      } catch { control.toast('Não deu para pedir a atualização.', true); }
    };
    $('#roundRefreshNow').addEventListener('click', () => refreshCompetition(roundCompetitionId()));
    $('#tableRefreshNow').addEventListener('click', () => refreshCompetition($('#tableCompetition').value || game().match.catalogCompetitionId || ''));
    $('#cupRefreshNow').addEventListener('click', () => refreshCompetition($('#cupCompetition').value || game().match.catalogCompetitionId || ''));
    $('#tableOfficialToggle').addEventListener('change', () => {
      const id = $('#tableCompetition').value || game().match.catalogCompetitionId || '';
      const toggle = $('#tableOfficialToggle');
      const competition = ((state().catalog || {}).competitions || []).find(item => item.id === id);
      if (!id || !competition || competition.tableMode === 'matches') { toggle.checked = false; return; }
      if (toggle.checked && !window.confirm(`Ligar a tabela oficial pelo SofaScore? A tabela de ${competition.name} no Banco passa a ser trocada pela do SofaScore a cada leitura.`)) { toggle.checked = false; return; }
      control.queuePatch({ visual: { liveRounds: { [id]: { official: { enabled: toggle.checked } } } } });
    });
    const saveAuto = () => {
      const competitionId = $('#tableCompetition').value || game().match.catalogCompetitionId || '';
      control.queuePatch({ visual: { tableAuto: { enabled: $('#tableAuto').checked, competitionId, groupId: $('#tableGroup').value || '', seconds: Math.max(1, Math.min(60, Math.round(Number($('#tableAutoSeconds').value) || 6))) } } });
    };
    $('#tableAuto').addEventListener('change', saveAuto);
    $('#tableAutoSeconds').addEventListener('change', saveAuto);
    $('#tableHide').addEventListener('click', () => control.queuePatch({ visual: { tableShow: { id: Date.now(), action: 'hide', competitionId: '', groupId: '', kind: tableKind, mode: 'page', page: 1, top: 4, teamIds: [], seconds: 8, fixed: false } } }));
    // Jogos da rodada (Modelo Geométrico): a rodada do SofaScore ou os jogos digitados da competição escolhida.
    // Mostrar: a rodada (como sempre) ou os próximos jogos, com a opção de juntar outra competição.
    // Fase da Copa: as fases da chave com confronto montado (ida e volta separadas); começa na que ainda está aberta.
    const fillRoundPhases = () => {
      const select = $('#roundPhase');
      const previous = select.value;
      const phases = window.PlacarRealGames.cupPhases(state(), roundCompetitionId());
      select.replaceChildren(...(phases.length ? phases.map(item => new Option(item.label, item.key)) : [new Option('Esta competição não tem chave de mata-mata', '')]));
      const open = phases.find(item => item.open);
      select.value = phases.some(item => item.key === previous) ? previous : open ? open.key : (phases.at(-1) || {}).key || '';
    };
    const syncRoundMode = () => {
      const upcoming = $('#roundMode').value === 'upcoming';
      ['#roundExtraField', '#roundCountField', '#roundModeHint'].forEach(selector => { $(selector).hidden = !upcoming; });
      $('#roundPhaseField').hidden = $('#roundMode').value !== 'cup';
      if ($('#roundMode').value === 'cup') fillRoundPhases();
    };
    ['focus', 'pointerdown'].forEach(type => $('#roundPhase').addEventListener(type, () => fillRoundPhases()));
    $('#roundMode').addEventListener('change', syncRoundMode);
    ['focus', 'pointerdown'].forEach(type => $('#roundExtra').addEventListener(type, () => {
      const select = $('#roundExtra');
      const previous = select.value;
      const main = roundCompetitionId();
      const others = ((state().catalog || {}).competitions || []).filter(item => item.id !== main);
      select.replaceChildren(new Option('Nenhuma', ''), ...others.map(item => new Option(item.name, item.id)));
      select.value = others.some(item => item.id === previous) ? previous : '';
    }));
    syncRoundMode();
    $('#roundShowButton').addEventListener('click', () => {
      const competitionId = roundCompetitionId();
      if (!competitionId) return control.toast('Escolha a competição (ou ligue o jogo a uma competição em Preparar jogo).', true);
      if ($('#roundMode').value === 'cup') {
        const [phase, leg] = String($('#roundPhase').value || '').split('|');
        const round = phase ? window.PlacarRealGames.cupPhaseRound(state(), competitionId, phase, Number(leg) || 1) : null;
        if (!round || !round.games.length) return control.toast('Essa competição não tem confrontos nessa fase (monte a chave no Banco ou importe a chave do SofaScore).', true);
        const seconds = Math.max(1, Math.min(120, Math.round(Number($('#tableSeconds').value) || 10)));
        const logos = ($('#roundLogos') && $('#roundLogos').value) || 'inherit';
        control.queuePatch({ visual: { roundShow: { id: Date.now(), action: 'show', competitionId, calendarRound: null, upcoming: round, logos, seconds, fixed: $('#tableFixed').checked } } });
        return control.toast(`${round.stage}: ${round.games.length} jogo(s) no ar.`);
      }
      if ($('#roundMode').value === 'upcoming') {
        const ids = [competitionId, $('#roundExtra').value].filter(Boolean);
        const games = window.PlacarRealGames.upcomingRound(state(), ids, Number($('#roundCount').value) || 10);
        if (!games.length) return control.toast('Não achei jogos futuros nessa competição (cadastre os jogos no Banco ou ligue o calendário do SofaScore).', true);
        const seconds = Math.max(1, Math.min(120, Math.round(Number($('#tableSeconds').value) || 10)));
        const logos = ($('#roundLogos') && $('#roundLogos').value) || 'inherit';
        control.queuePatch({ visual: { roundShow: { id: Date.now(), action: 'show', competitionId, calendarRound: null, upcoming: { upcoming: true, stage: 'Próximos jogos', games }, logos, seconds, fixed: $('#tableFixed').checked } } });
        return control.toast(`${games.length} próximo(s) jogo(s) no ar.`);
      }
      const live = ((state().visual || {}).liveRounds || {})[competitionId] || {};
      const competition = ((state().catalog || {}).competitions || []).find(item => item.id === competitionId);
      const calendarRound = competition && competition.sofaSeason ? pickedCalendarRound() : null;
      const feed = live.feed && live.feed.enabled !== false && (!competition || !competition.sofaSeason || window.PlacarRealGames.sameSeason(competition.sofaSeason, live.feed)) ? live.feed : null;
      const manual = !calendarRound && !(feed && feed.games && feed.games.length) && competition && !competition.sofaSeason && window.Placar.resolveManualRound
        ? window.Placar.resolveManualRound(competition, live, 0, roundGroupId(competition))
        : null;
      const picked = calendarRound ? calendarRoundInGroup(competition, window.PlacarRealGames.selectedRound(state().catalog, competition, live, calendarRound)) : null;
      const games = picked ? picked.games : feed && feed.games && feed.games.length ? feed.games : manual ? manual.games : live.games || [];
      if (!games.length) return control.toast(picked && picked.group ? `Nenhum jogo do ${picked.group} nessa rodada.` : 'Essa competição ainda não tem jogos da rodada (ligue "Jogos da rodada pelo SofaScore" ou cadastre/digite os jogos).', true);
      const seconds = Math.max(1, Math.min(120, Math.round(Number($('#tableSeconds').value) || 10)));
      const logos = ($('#roundLogos') && $('#roundLogos').value) || 'inherit';
      // Rodada do calendário filtrada por grupo: vai a lista pronta, com "1ª rodada · Grupo A".
      if (picked && picked.group) {
        const stage = [picked.round ? `${picked.round}ª rodada` : '', window.PlacarRoundNames ? window.PlacarRoundNames.roundNamePt(picked.stage) : picked.stage, picked.group].filter(Boolean).join(' · ');
        const list = picked.games.slice(0, 16).map(item => ({ homeId: item.homeId || '', awayId: item.awayId || '', homeName: item.homeName || '', awayName: item.awayName || '', startAt: item.startAt || 0, status: item.status, homeScore: item.homeScore, awayScore: item.awayScore, eventId: item.eventId || '', stadium: item.stadium || '', city: item.city || '' }));
        control.queuePatch({ visual: { roundShow: { id: Date.now(), action: 'show', competitionId, calendarRound: null, upcoming: { upcoming: true, stage, games: list }, logos, seconds, fixed: $('#tableFixed').checked } } });
        return control.toast(`${stage}: ${list.length} jogo(s) no ar.`);
      }
      control.queuePatch({ visual: { roundShow: { id: Date.now(), action: 'show', competitionId, calendarRound, upcoming: null, logos, seconds, fixed: $('#tableFixed').checked } } });
    });
    $('#roundHideButton').addEventListener('click', () => control.queuePatch({ visual: { roundShow: { id: Date.now(), action: 'hide' } } }));
    $('#motmShowButton').addEventListener('click', () => {
      const match = game().match;
      const manual = match.motmMode === 'manual';
      const chosen = $('#motmPlayer').value ? JSON.parse($('#motmPlayer').value) : {};
      if (manual && !match.motmName?.trim()) return control.toast('Digite o nome do jogador.', true);
      if (manual && match.motmGrade && !/^(?:10(?:[.,]0)?|[0-9](?:[.,][0-9])?)$/.test(match.motmGrade)) return control.toast('Use uma nota de 0 a 10.', true);
      if (!manual && !((game() && game().ratings) || []).length) return control.toast('Ainda não há notas do SofaScore neste jogo.', true);
      control.queuePatch({ visual: { motmShow: { id: Date.now(), action: 'show', seconds: Math.max(1, Math.min(120, Math.round(Number($('#motmSeconds').value) || 12))), fixed: $('#motmFixed').checked, manual, grade: manual ? match.motmGrade : '', side: manual ? match.motmSide : chosen.side || '', externalId: manual ? '' : chosen.externalId || '', name: manual ? match.motmName : chosen.name || '' } } });
      control.toast('Melhor em campo no ar (Modelo Geométrico).');
    });
    $('#motmLineup').addEventListener('change', event => {
      if (!event.target.value) return;
      const chosen = JSON.parse(event.target.value);
      [['match.motmSide', chosen.side], ['match.motmName', chosen.name]].forEach(([bind, value]) => {
        const field = document.querySelector(`#motmManual [data-bind="${bind}"]`);
        if (!field) return;
        field.value = value;
        ['input', 'change'].forEach(type => field.dispatchEvent(new Event(type, { bubbles: true })));
      });
      event.target.value = '';
    });
    $('#motmHideButton').addEventListener('click', () => control.queuePatch({ visual: { motmShow: { id: Date.now(), action: 'hide' } } }));
    $('#venueShowButton').addEventListener('click', () => {
      if (!String(game().match.stadium || '').trim()) return control.toast('Preencha o estádio.', true);
      control.queuePatch({ visual: { venueShow: { id: Date.now(), action: 'show', seconds: Math.max(1, Math.min(120, Math.round(Number($('#venueSeconds').value) || 10))), fixed: $('#venueFixed').checked, mode: $('#venueMode').value, unit: $('#venueUnit').value, icon: $('#venueIcon').value } } });
      control.toast('Estádio e clima no ar (Modelo Geométrico).');
    });
    $('#venueHideButton').addEventListener('click', () => control.queuePatch({ visual: { venueShow: { id: Date.now(), action: 'hide' } } }));
    // Confronto direto e artilharia (Geométrico): pedidos ao alimentador como no Banco.
    const importJob = async (kind, id, query = '', seasonId = '') => {
      const created = await fetch('/api/catalog/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, id, query, ...(seasonId ? { seasonId } : {}) }) });
      const answer = await created.json().catch(() => ({}));
      if (!created.ok) throw new Error(answer.message || 'Não foi possível pedir ao alimentador.');
      const started = Date.now();
      while (Date.now() - started < 3 * 60 * 1000) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        const job = (await (await fetch(`/api/catalog/import/${answer.job.id}`)).json()).job;
        if (!job) throw new Error('O pedido se perdeu. Tente de novo.');
        if (job.status === 'done') return job.result;
        if (job.status === 'error') throw new Error(job.message);
      }
      throw new Error('O alimentador não respondeu a tempo.');
    };
    // Link do jogo: ".../match/slug/CODIGO#id:NUMERO" — o confronto pede o código; o número diz quem é o mandante.
    const sofaGameCodes = () => {
      const url = String((game().sofascore && game().sofascore.url) || '');
      const code = (url.split('#')[0].split('?')[0].split('/').filter(Boolean).pop() || '');
      const number = (url.match(/#id:(\d{4,12})\b/) || [])[1] || '';
      return { code: /^[A-Za-z0-9]{3,20}$/.test(code) ? code : '', number };
    };
    $('#h2hFetch').addEventListener('click', async () => {
      const { code, number } = sofaGameCodes();
      if (!code) return control.toast('Ligue o jogo a um link do SofaScore (Preparar jogo) para buscar o confronto.', true);
      const button = $('#h2hFetch');
      button.disabled = true;
      $('#h2hInfo').textContent = 'Buscando no SofaScore…';
      try {
        const data = await importJob('h2h', number, code);
        control.queuePatch({ match: { h2h: { updatedAt: Date.now(), homeId: data.homeId || '', awayId: data.awayId || '', games: data.games || [] } } });
        control.toast(`Confronto direto: ${(data.games || []).length} jogos.`);
      } catch (error) { $('#h2hInfo').textContent = ''; control.toast(error.message, true); }
      finally { button.disabled = false; }
    });
    $('#h2hShowButton').addEventListener('click', () => {
      const cut = control.shared.h2hManual && control.shared.h2hManual() ? 'manual' : $('#h2hCut').value;
      const year = Number($('#h2hYear').value) || 0;
      if (cut === 'year' && !year) return control.toast('Digite o ano do recorte.', true);
      if (!window.PlacarGeoH2hRules.h2hView(game(), { cut, year })) return control.toast(cut === 'manual' ? 'Preencha ao menos as vitórias ou os empates.' : 'Sem jogos para esse recorte (busque no SofaScore primeiro).', true);
      control.queuePatch({ visual: { h2hShow: { id: Date.now(), action: 'show', cut, year, seconds: Math.max(1, Math.min(120, Math.round(Number($('#h2hSeconds').value) || 15))), fixed: $('#h2hFixed').checked } } });
      control.toast('Confronto direto no ar.');
    });
    $('#h2hHideButton').addEventListener('click', () => control.queuePatch({ visual: { h2hShow: { id: Date.now(), action: 'hide' } } }));

    const scorersCompetition = () => ((state().catalog && state().catalog.competitions) || []).find(item => item.id === (game().match.catalogCompetitionId || '')) || null;
    const scorerRow = (item = {}) => {
      const row = document.createElement('div');
      row.className = 'scorer-row';
      // Alça para arrastar (e ↑ ↓ no celular): no modo manual a arte usa esta ordem.
      row.draggable = true;
      row.innerHTML = '<span class="scorer-grip" title="Arraste para mudar a ordem">⠿</span><b></b><input data-scorer="name" maxlength="60" placeholder="Jogador"><input data-scorer="team" maxlength="60" placeholder="Time"><input data-scorer="goals" type="number" min="0" max="999" placeholder="Gols"><span class="scorer-move"><button type="button" data-move="-1" title="Subir">↑</button><button type="button" data-move="1" title="Descer">↓</button></span><button type="button" data-remove title="Tirar">✕</button>';
      row.querySelector('[data-scorer="name"]').value = item.name || '';
      row.querySelector('[data-scorer="team"]').value = item.team || '';
      row.querySelector('[data-scorer="goals"]').value = item.goals ?? '';
      row.dataset.extra = JSON.stringify({ teamId: item.teamId || '', crest: item.crest || '', photo: item.photo || '' });
      row.querySelector('[data-remove]').addEventListener('click', () => { row.remove(); numberScorers(); });
      row.querySelectorAll('[data-move]').forEach(button => button.addEventListener('click', () => {
        const up = Number(button.dataset.move) < 0;
        const other = up ? row.previousElementSibling : row.nextElementSibling;
        if (!other) return;
        if (up) other.before(row); else other.after(row);
        numberScorers();
      }));
      // Só arrasta pela alça (os campos continuam editáveis).
      row.addEventListener('pointerdown', event => { row.draggable = Boolean(event.target.closest('.scorer-grip')); });
      row.addEventListener('dragstart', event => { row.classList.add('is-dragging'); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', ''); });
      row.addEventListener('dragend', () => { row.classList.remove('is-dragging'); numberScorers(); });
      return row;
    };
    const numberScorers = () => $$('#scorersList .scorer-row').forEach((row, index) => { row.querySelector('b').textContent = String(index + 1); });
    const fillScorers = list => { const root = $('#scorersList'); root.textContent = ''; list.forEach(item => root.appendChild(scorerRow(item))); numberScorers(); };
    const readScorers = () => $$('#scorersList .scorer-row').map(row => ({ ...JSON.parse(row.dataset.extra || '{}'), name: row.querySelector('[data-scorer="name"]').value.trim(), team: row.querySelector('[data-scorer="team"]').value.trim(), goals: Number(row.querySelector('[data-scorer="goals"]').value) || 0 })).filter(item => item.name);
    const saveScorers = (list, message) => {
      const competition = scorersCompetition();
      if (!competition) return control.toast('Escolha a competição do jogo (Preparar jogo > Competição).', true);
      const catalog = state().catalog;
      control.queuePatch({ catalog: { ...catalog, competitions: catalog.competitions.map(item => item.id === competition.id ? { ...item, scorers: list.slice().sort((a, b) => b.goals - a.goals), scorersUpdatedAt: Date.now() } : item) } });
      if (message) control.toast(message);
    };
    $('#scorersList').addEventListener('scorers-fill', event => fillScorers(event.detail));
    $('#scorersList').addEventListener('dragover', event => {
      const dragging = $('#scorersList .scorer-row.is-dragging');
      if (!dragging) return;
      event.preventDefault();
      const after = $$('#scorersList .scorer-row:not(.is-dragging)').find(row => { const rect = row.getBoundingClientRect(); return event.clientY < rect.top + rect.height / 2; });
      if (after) after.before(dragging); else $('#scorersList').appendChild(dragging);
      numberScorers();
    });
    $('#scorersAdd').addEventListener('click', () => { $('#scorersList').appendChild(scorerRow()); numberScorers(); });
    $('#scorersSort').addEventListener('click', () => {
      const goalsOf = row => Number(row.querySelector('[data-scorer="goals"]').value) || 0;
      $$('#scorersList .scorer-row').sort((a, b) => goalsOf(b) - goalsOf(a)).forEach(row => $('#scorersList').appendChild(row));
      numberScorers();
    });
    $('#scorersSave').addEventListener('click', () => {
      const rows = readScorers();
      if (game().match.scorersMode !== 'manual') return saveScorers(rows, 'Artilharia salva na competição.');
      const competition = scorersCompetition();
      if (competition) control.queuePatch({ catalog: { competitions: state().catalog.competitions.map(c => c.id === competition.id ? { ...c, manualScorers: rows } : c) } });
      else control.queuePatch({ match: { manualScorers: rows } });
      control.toast('Artilharia manual salva.');
    });
    $('#scorersFetch').addEventListener('click', async () => {
      const competition = scorersCompetition();
      const id = competition && competition.externalIds ? String(competition.externalIds.sofascore || '') : '';
      if (!competition) return control.toast('Escolha a competição do jogo (Preparar jogo > Competição).', true);
      if (!/^\d+$/.test(id)) return control.toast('A competição não tem o ID do SofaScore (Banco > competição > Importar do SofaScore).', true);
      const button = $('#scorersFetch');
      button.disabled = true;
      $('#scorersInfo').textContent = 'Buscando no SofaScore…';
      try {
        const data = await window.PlacarRealGames.fetchScorers(competition, scorersCompetition, importJob);
        if (game().match.scorersMode === 'manual') return;
        const teams = (state().catalog && state().catalog.teams) || [];
        const list = (data.goals || []).map(item => {
          const team = teams.find(entry => entry.externalIds && String(entry.externalIds.sofascore || '') === item.teamId);
          return { name: item.name, team: team ? team.name : item.team, teamId: team ? team.id : '', goals: item.goals,
            crest: team && team.crest ? '' : (item.teamId ? `https://img.sofascore.com/api/v1/team/${item.teamId}/image` : ''),
            photo: item.playerId ? `https://img.sofascore.com/api/v1/player/${item.playerId}/image` : '' };
        });
        fillScorers(list);
        saveScorers(list, `Artilharia do SofaScore: ${list.length} jogadores.`);
      } catch (error) { $('#scorersInfo').textContent = ''; control.toast(error.message, true); }
      finally { button.disabled = false; }
    });
    $('#scorersShowButton').addEventListener('click', () => {
      const competition = scorersCompetition();
      const manual = game().match.scorersMode === 'manual';
      const rows = manual ? readScorers() : competition?.scorers;
      if (!rows?.length) return control.toast('Informe ao menos um artilheiro antes de mostrar.', true);
      control.queuePatch({ visual: { scorersShow: { id: Date.now(), action: 'show', kind: $('#scorersKind').value, competitionId: competition?.id || '', manual, rows: manual ? rows : [], seconds: Math.max(1, Math.min(120, Math.round(Number($('#scorersSeconds').value) || 15))), fixed: $('#scorersFixed').checked } } });
      control.toast('Artilharia no ar (Modelo Geométrico).');
    });
    $('#scorersHideButton').addEventListener('click', () => control.queuePatch({ visual: { scorersShow: { id: Date.now(), action: 'hide' } } }));
    // Contagem regressiva (Geométrico): até a hora digitada ou a do SofaScore.
    $('#countdownShowButton').addEventListener('click', () => {
      const endsAt = window.PlacarGeoCountdownRules.kickoffAt(game().match);
      if (!endsAt) return control.toast('Digite a hora do início (ou ligue o jogo ao SofaScore).', true);
      if (endsAt <= Date.now()) return control.toast('Essa hora já passou.', true);
      control.queuePatch({ visual: { countdownShow: { id: Date.now(), action: 'show', endsAt, pos: $('#countdownPos').value, size: $('#countdownSize').value } } });
      control.toast(`Contagem regressiva no ar: ${window.PlacarGeoCountdownRules.formatCountdown(endsAt - Date.now())} (Modelo Geométrico).`);
    });
    $('#countdownHideButton').addEventListener('click', () => control.queuePatch({ visual: { countdownShow: { id: Date.now(), action: 'hide', endsAt: 0 } } }));
    const tickerCompetitionId = () => ($('#tickerCompetition') && $('#tickerCompetition').value) || roundCompetitionId();
    $('#tickerToggle').addEventListener('change', event => {
      const competitionId = tickerCompetitionId();
      control.queuePatch({ visual: { tickerShow: { enabled: event.target.checked, competitionId } } });
      control.toast(event.target.checked ? 'Letreiro de outros jogos ligado.' : 'Letreiro desligado.');
    });
    if ($('#tickerCompetition')) {
      $('#tickerCompetition').addEventListener('change', () => {
        const ticker = state().visual.tickerShow || {};
        control.queuePatch({ visual: { tickerShow: { enabled: Boolean(ticker.enabled), competitionId: tickerCompetitionId() } } });
      });
    }
    if ($('#tickerAddGame')) {
      $('#tickerAddGame').addEventListener('click', () => {
        const id = tickerCompetitionId();
        if (!id) return control.toast('Escolha uma competição primeiro.', true);
        $('#roundCompetition').value = id;
        addRoundGame(id, '__all__');
        const pick = [...document.querySelectorAll('.art-pick')].find(b => /rodada/i.test(b.textContent));
        if (pick) pick.click();
      });
    }
    if ($('#tickerEditRound')) {
      $('#tickerEditRound').addEventListener('click', () => {
        const id = tickerCompetitionId();
        if (id) $('#roundCompetition').value = id;
        roundToken = '';
        renderRoundCard();
        const pick = [...document.querySelectorAll('.art-pick')].find(b => /rodada/i.test(b.textContent));
        if (pick) pick.click();
      });
    }
    // Estatísticas do intervalo: marcar põe no fim da ordem; desmarcar tira; até 8.
    $('#halfStatsList').addEventListener('change', event => {
      const item = event.target.dataset.hsKey;
      if (!item) return;
      if (event.target.checked) {
        if (halfStatsOrder.length === 6 && rules.templatesOn(state()).includes('sportv')) control.toast('No SporTV entram só as 6 primeiras estatísticas.', true);
        if (halfStatsOrder.length >= 8) { event.target.checked = false; return control.toast('No máximo 8 estatísticas.', true); }
        halfStatsOrder.push(item);
      } else halfStatsOrder = halfStatsOrder.filter(key => key !== item);
      renderHalfStats();
    renderTicker();
    });
    $$('[data-hs-preset]').forEach(button => button.addEventListener('click', () => { halfStatsOrder = (HALF_STATS_PRESETS[button.dataset.hsPreset] || []).slice(); renderHalfStats(); }));
    $('#halfStatsShowButton').addEventListener('click', () => {
      if (!halfStatsOrder.length) return control.toast('Marque ao menos uma estatística.', true);
      const seconds = Math.max(1, Math.min(120, Math.round(Number($('#halfStatsSeconds').value) || 15)));
      control.queuePatch({ visual: { halfStatsShow: { id: Date.now(), action: 'show', keys: halfStatsOrder.slice(), title: $('#halfStatsTitle').value.trim(), seconds, fixed: $('#halfStatsFixed').checked } } });
      control.toast('Estatísticas do intervalo no ar (Modelo Geométrico).');
    });
    $('#halfStatsHideButton').addEventListener('click', () => control.queuePatch({ visual: { halfStatsShow: { id: Date.now(), action: 'hide' } } }));
    // Página anterior/seguinte da tela cheia no ar (tabela, confrontos, jogos da rodada).
    $$('[data-page-step]').forEach(button => button.addEventListener('click', () => control.queuePatch({ visual: { pageStep: { id: Date.now(), step: Number(button.dataset.pageStep) } } })));
    // Copa.
    $('#cupSofaScoreToggle').addEventListener('change', () => {
      const toggle = $('#cupSofaScoreToggle');
      const competition = cupFeedCompetition();
      if (!competition) { toggle.checked = false; return; }
      if (toggle.checked && !window.confirm(`Ligar a chave pelo SofaScore? O mata-mata de ${competition.name} no Banco passa a ser trocado pelo do SofaScore a cada 2 minutos (o que foi digitado à mão é substituído).`)) { toggle.checked = false; return; }
      control.queuePatch({ visual: { liveRounds: { [competition.id]: { cup: { enabled: toggle.checked } } } } });
      renderCupFeed();
    });
    $('#cupEnable').addEventListener('click', () => {
      const catalogData = state().catalog || {};
      const id = $('#cupCompetition').value || game().match.catalogCompetitionId || '';
      const competition = (catalogData.competitions || []).find(item => item.id === id);
      if (!competition) return;
      const count = (competition.participantIds || []).length;
      const startPhase = count > 32 ? 'r64' : count > 16 ? 'r32' : count > 8 ? 'r16' : 'qf';
      control.queuePatch({ catalog: { ...catalogData, competitions: catalogData.competitions.map(item => (item.id === id ? { ...item, knockout: { ...(item.knockout || {}), enabled: true, startPhase } } : item)) } });
      cupToken = '';
      control.toast(`Mata-mata ligado em ${competition.name}. Monte os confrontos no Banco.`);
    });
    ['#cupCompetition', '#cupKind', '#cupPhase', '#cupFrom'].forEach(selector => $(selector).addEventListener('change', () => { cupToken = ''; renderCupCard(); }));
    $('#cupShowButton').addEventListener('click', showCup);
    $('#cupHideButton').addEventListener('click', () => {
      if ($('#cupKind').value === 'tie') return control.queuePatch({ visual: { statShow: { id: Date.now(), active: false } } });
      control.queuePatch({ visual: { cupShow: { id: Date.now(), action: 'hide', competitionId: '', kind: 'bracket', phase: '', tieIds: [], seconds: 10, fixed: false } } });
    });
    $('#cupRecordButton').addEventListener('click', recordCupResult);
    // Apresentação dos times (Modelo 3): pelo tempo ou fixa até Retirar.
    $('#introShow').addEventListener('click', () => {
      const seconds = Math.max(1, Math.min(120, Math.round(Number($('#introSeconds').value) || 8)));
      control.queuePatch({ visual: { introShow: { id: Date.now(), action: 'show', seconds, fixed: $('#introFixed').checked } } });
      control.toast('Apresentação dos times no ar.');
    });
    $('#introHide').addEventListener('click', () => control.queuePatch({ visual: { introShow: { id: Date.now(), action: 'hide', seconds: 8, fixed: false } } }));
    // Arbitragem (Modelo TV): pelo tempo ou fixa até Retirar.
    $('#officialsShow').addEventListener('click', () => {
      const seconds = Math.max(1, Math.min(120, Math.round(Number($('#officialsSeconds').value) || 10)));
      control.queuePatch({ visual: { officialsShow: { id: Date.now(), action: 'show', seconds, fixed: $('#officialsFixed').checked } } });
      control.toast('Arbitragem no ar.');
    });
    // Promo de evento (Modelo TV): logo (fica guardado no navegador até trocar) e duas linhas.
    let promoLogo = '';
    try { promoLogo = localStorage.getItem('placar.promoLogo') || ''; } catch {}
    const showPromoLogo = () => { $('#promoLogoPreview').hidden = !promoLogo; if (promoLogo) $('#promoLogoPreview').src = promoLogo; };
    showPromoLogo();
    $('#promoLogoFile').addEventListener('change', async event => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) { event.target.value = ''; return control.toast('Logo grande demais (até 2 MB).', true); }
      promoLogo = await window.Placar.fileToDataUrl(file);
      try { localStorage.setItem('placar.promoLogo', promoLogo); } catch {}
      showPromoLogo();
    });
    $('#promoLogoClear').addEventListener('click', () => {
      promoLogo = '';
      $('#promoLogoFile').value = '';
      try { localStorage.removeItem('placar.promoLogo'); } catch {}
      showPromoLogo();
    });
    $('#promoShowButton').addEventListener('click', () => {
      const title = $('#promoTitle').value.trim();
      const line = $('#promoLine').value.trim();
      if (!promoLogo && !title && !line) return control.toast('Escolha o logo ou escreva o texto.', true);
      const seconds = Math.max(1, Math.min(120, Math.round(Number($('#promoSeconds').value) || 10)));
      control.queuePatch({ visual: { promoShow: { id: Date.now(), action: 'show', seconds, fixed: $('#promoFixed').checked, logo: promoLogo, title, line } } });
    });
    $('#promoHideButton').addEventListener('click', () => control.queuePatch({ visual: { promoShow: { id: Date.now(), action: 'hide' } } }));
    const textSeconds = id => Math.max(1, Math.min(120, Math.round(Number($(id).value) || 10)));
    // GC de entrevista (Modelo TV): jogador da escalação do lado escolhido (função pela posição) ou à mão.
    const interviewPlayers = () => {
      const lineup = ((game() || {}).lineups || {})[$('#interviewSide').value] || {};
      return [...(lineup.starters || []), ...(lineup.bench || [])].filter(player => player && String(player.name || '').trim());
    };
    const fillInterviewPlayers = () => {
      const select = $('#interviewPlayer');
      select.replaceChildren(new Option('Escolher da escalação…', ''), ...interviewPlayers().map((player, index) => new Option([player.number, player.name].filter(Boolean).join(' '), String(index))));
    };
    $('#interviewSide').addEventListener('change', fillInterviewPlayers);
    $('#interviewPlayer').addEventListener('focus', fillInterviewPlayers);
    $('#interviewPlayer').addEventListener('change', event => {
      const player = interviewPlayers()[Number(event.target.value)];
      if (!player) return;
      $('#interviewName').value = player.name;
      $('#interviewRole').value = (window.PlacarTvTextsRules && window.PlacarTvTextsRules.roleFor(player.position)) || { GK: 'Goleiro', DF: 'Defensor', MF: 'Meia', FW: 'Atacante' }[player.position] || '';
    });
    // Até 3 pessoas por GC: a primeira nos campos de sempre, as outras em linhas "+ pessoa" (cada uma com posição).
    const GC_POSITIONS = [['auto', 'Automática'], ['left', 'Esquerda'], ['center', 'Centro'], ['right', 'Direita']];
    const gcField = (label, node) => { const wrap = document.createElement('label'); wrap.append(label, node); return wrap; };
    const gcInput = (field, max, placeholder) => {
      const input = document.createElement('input');
      input.maxLength = max;
      input.placeholder = placeholder;
      input.dataset.field = field;
      return input;
    };
    const gcSelect = (field, options) => { const select = document.createElement('select'); select.dataset.field = field; options.forEach(([value, text]) => select.appendChild(new Option(text, value))); return select; };
    const gcRows = kind => $$(`#${kind}ExtraPeople .gc-person`);
    const gcRefresh = kind => {
      gcRows(kind).forEach((row, index) => { $('.gc-person-tag', row).textContent = `Pessoa ${index + 2}`; });
      $(`#${kind}AddPerson`).disabled = gcRows(kind).length >= 2;
    };
    const lineupPlayersOf = side => {
      const lineup = ((game() || {}).lineups || {})[side] || {};
      return [...(lineup.starters || []), ...(lineup.bench || [])].filter(player => player && String(player.name || '').trim());
    };
    const roleOf = player => (window.PlacarTvTextsRules && window.PlacarTvTextsRules.roleFor(player.position)) || '';
    function gcAddPerson(kind) {
      if (gcRows(kind).length >= 2) return;
      const row = document.createElement('div');
      row.className = `gc-person${kind === 'interview' ? ' is-interview' : ''}`;
      const tag = document.createElement('span');
      tag.className = 'gc-person-tag';
      row.appendChild(tag);
      if (kind === 'interview') {
        const side = gcSelect('side', [['home', 'Casa'], ['away', 'Visitante']]);
        const player = gcSelect('player', [['', 'Escolher da escalação…']]);
        const fill = () => player.replaceChildren(new Option('Escolher da escalação…', ''), ...lineupPlayersOf(side.value).map((item, index) => new Option([item.number, item.name].filter(Boolean).join(' '), String(index))));
        side.addEventListener('change', fill);
        player.addEventListener('focus', fill);
        player.addEventListener('change', () => {
          const chosen = lineupPlayersOf(side.value)[Number(player.value)];
          if (!chosen) return;
          $('[data-field="name"]', row).value = chosen.name;
          $('[data-field="role"]', row).value = roleOf(chosen);
        });
        row.append(gcField('Time', side), gcField('Jogador', player), gcField('Nome', gcInput('name', 60, 'Nome')), gcField('Função', gcInput('role', 40, 'Função')));
      } else {
        row.append(gcField('Nome', gcInput('name', 60, 'Nome')), gcField('Segunda linha', gcInput('line', 80, 'Segunda linha')));
      }
      row.appendChild(gcField('Posição', gcSelect('position', GC_POSITIONS)));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button ghost small';
      remove.textContent = '×';
      remove.title = 'Tirar esta pessoa';
      remove.addEventListener('click', () => { row.remove(); gcRefresh(kind); });
      row.appendChild(remove);
      $(`#${kind}ExtraPeople`).appendChild(row);
      gcRefresh(kind);
    }
    const gcExtraPeople = kind => gcRows(kind).map(row => Object.fromEntries($$('[data-field]', row).filter(node => node.dataset.field !== 'player').map(node => [node.dataset.field, node.value.trim()]))).filter(person => person.name);
    $('#nameAddPerson').addEventListener('click', () => gcAddPerson('name'));
    $('#interviewAddPerson').addEventListener('click', () => gcAddPerson('interview'));
    $('#interviewShowButton').addEventListener('click', () => {
      const name = $('#interviewName').value.trim();
      if (!name) return control.toast('Escreva o nome (ou escolha o jogador).', true);
      const main = { side: $('#interviewSide').value, name, role: $('#interviewRole').value.trim(), position: $('#interviewPosition').value };
      control.queuePatch({ visual: { interviewShow: { id: Date.now(), action: 'show', seconds: textSeconds('#interviewSeconds'), fixed: $('#interviewFixed').checked, ...main, people: [main, ...gcExtraPeople('interview')] } } });
    });
    $('#interviewHideButton').addEventListener('click', () => control.queuePatch({ visual: { interviewShow: { id: Date.now(), action: 'hide' } } }));
    // Resultado (Modelo TV): jogo da cena ou outro jogo com times do Banco.
    $('#resultMode').addEventListener('change', event => { $$('.result-other').forEach(row => { row.hidden = event.target.value !== 'other'; }); });
    $('#resultShowButton').addEventListener('click', () => {
      const mode = $('#resultMode').value;
      const request = { id: Date.now(), action: 'show', seconds: textSeconds('#resultSeconds'), fixed: $('#resultFixed').checked, mode, body: $('#resultBody').value.trim(), title: $('#resultTitle').value.trim(), finished: Boolean($('#resultFinished') && $('#resultFinished').checked), scorerHome: ($('#resultScorerHome') ? $('#resultScorerHome').value.trim() : ''), scorerAway: ($('#resultScorerAway') ? $('#resultScorerAway').value.trim() : '') };
      if (mode === 'other') {
        const home = window.PlacarRealGames.teamForField($('#resultHome'), 'home');
        const away = window.PlacarRealGames.teamForField($('#resultAway'), 'away');
        if (!home || !away) return control.toast('Outro jogo: escolha os dois times da lista do Banco.', true);
        Object.assign(request, { homeId: home.id, awayId: away.id, homeName: home.id ? '' : home.name, awayName: away.id ? '' : away.name, homeScore: $('#resultHomeScore').value, awayScore: $('#resultAwayScore').value });
      }
      control.queuePatch({ visual: { resultShow: request } });
    });
    $('#resultHideButton').addEventListener('click', () => control.queuePatch({ visual: { resultShow: { id: Date.now(), action: 'hide' } } }));
    // Próximo jogo no centro (Modelo TV): linha de cima e dia/hora vêm preenchidos do jogo e podem ser trocados.
    const muBottom = () => {
      const mode = $('#muBottomMode').value;
      $('.mu-when').hidden = mode !== 'when';
      $('.mu-free').hidden = mode !== 'free';
    };
    $('#muBottomMode').addEventListener('change', muBottom);
    document.addEventListener('placar:live-art', () => {
      const match = (game() || {}).match || {};
      if (!$('#muTop').value) $('#muTop').value = [match.competition, match.round].filter(Boolean).join(' · ');
      if (!$('#muWhen').value) $('#muWhen').value = [match.date, match.time].filter(Boolean).join(' · ');
    });
    // Logos próprias da apresentação do SporTV.
    $('#sportvLogoFiles').addEventListener('change', async event => {
      const files = [...event.target.files].slice(0, 2);
      if (!files.length) return;
      if (files.some(file => file.size > 500 * 1024)) return control.toast('Cada logo pode ter até 500 KB.', true);
      const custom = await Promise.all(files.map(file => window.Placar.fileToDataUrl(file)));
      control.queuePatch({ visual: { sportvIntro: { ...(state().visual.sportvIntro || {}), custom, logos: 'custom' } } });
      $('#sportvLogoInfo').textContent = `${custom.length} logo(s) guardada(s).`;
    });
    $('#sportvLogoClear').addEventListener('click', () => { control.queuePatch({ visual: { sportvIntro: { ...(state().visual.sportvIntro || {}), custom: [], logos: 'both' } } }); $('#sportvLogoInfo').textContent = ''; });
    $('#muShowButton').addEventListener('click', () => {
      const home = window.PlacarRealGames.teamForField($('#muHome'), 'home');
      const away = window.PlacarRealGames.teamForField($('#muAway'), 'away');
      if (!home || !away) return control.toast('Escolha os dois times da lista do Banco.', true);
      const stadium = ($('#muStadium') && $('#muStadium').value.trim()) || '';
      const city = ($('#muCity') && $('#muCity').value.trim()) || '';
      control.queuePatch({ visual: { matchupShow: { id: Date.now(), action: 'show', seconds: textSeconds('#muSeconds'), fixed: $('#muFixed').checked, homeId: home.id, awayId: away.id, homeName: $('#muHomeName').value.trim() || (home.id ? '' : home.name), awayName: $('#muAwayName').value.trim() || (away.id ? '' : away.name), top: $('#muTop').value.trim(), ...(stadium ? { stadium } : {}), ...(city ? { city } : {}), bottomMode: $('#muBottomMode').value, when: $('#muWhen').value.trim(), tag: $('#muTag').value.trim(), free: $('#muFree').value.trim() } } });
    });
    $('#muHideButton').addEventListener('click', () => control.queuePatch({ visual: { matchupShow: { id: Date.now(), action: 'hide' } } }));
    // Enquete (Modelo TV): resultado digitado; o QR code fica guardado neste navegador até trocar.
    let pollQr = '';
    try { pollQr = localStorage.getItem('placar.pollQr') || ''; } catch {}
    const showPollQr = () => { $('#pollQrPreview').hidden = !pollQr; if (pollQr) $('#pollQrPreview').src = pollQr; };
    showPollQr();
    $('#pollQrFile').addEventListener('change', async event => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      if (file.size > 700 * 1024) { event.target.value = ''; return control.toast('QR code grande demais (até 700 KB).', true); }
      pollQr = await window.Placar.fileToDataUrl(file);
      try { localStorage.setItem('placar.pollQr', pollQr); } catch {}
      showPollQr();
    });
    $('#pollQrClear').addEventListener('click', () => { pollQr = ''; $('#pollQrFile').value = ''; try { localStorage.removeItem('placar.pollQr'); } catch {} showPollQr(); });
    $('#pollShowButton').addEventListener('click', () => {
      const options = [1, 2, 3, 4].map(index => ({ label: $('#pollLabel' + index).value.trim(), value: $('#pollValue' + index).value.trim() })).filter(option => option.label);
      if (!options.length) return control.toast('Preencha pelo menos uma opção.', true);
      if (options.some(option => !option.value || !Number.isFinite(Number(option.value.replace('%', '').replace(',', '.'))))) return control.toast('Digite a porcentagem de cada opção (ex.: 43,16).', true);
      control.queuePatch({ visual: { pollShow: { id: Date.now(), action: 'show', seconds: textSeconds('#pollSeconds'), fixed: $('#pollFixed').checked, question: $('#pollQuestion').value.trim(), options, qr: pollQr, qrText: $('#pollQrText').value.trim() } } });
    });
    $('#pollHideButton').addEventListener('click', () => control.queuePatch({ visual: { pollShow: { id: Date.now(), action: 'hide' } } }));
    // Público no estádio (Modelo TV).
    $('#crowdShowButton').addEventListener('click', () => {
      const number = $('#crowdNumber').value.replace(/\D/g, '');
      if (!number) return control.toast('Digite o público (ex.: 40570).', true);
      control.queuePatch({ visual: { crowdShow: { id: Date.now(), action: 'show', seconds: textSeconds('#crowdSeconds'), fixed: $('#crowdFixed').checked, title: $('#crowdTitle').value.trim(), line: $('#crowdLine').value.trim(), number } } });
    });
    $('#crowdHideButton').addEventListener('click', () => control.queuePatch({ visual: { crowdShow: { id: Date.now(), action: 'hide' } } }));
    // Próximos jogos: times do Banco pelo nome (até 16 jogos), com paginação no SporTV.
    $('#nextShowButton').addEventListener('click', () => {
      const games = [];
      const total = $$('[data-next-pick]').length || 4;
      for (let index = 1; index <= total; index += 1) {
        const homeNode = $('#nextHome' + index);
        const awayNode = $('#nextAway' + index);
        if (!homeNode || !awayNode) continue;
        const homeText = homeNode.value.trim();
        const awayText = awayNode.value.trim();
        if (!homeText && !awayText) continue;
        const home = window.PlacarRealGames.teamForField(homeNode, 'home');
        const away = window.PlacarRealGames.teamForField(awayNode, 'away');
        if (!home || !away) return control.toast('Jogo ' + index + ': escolha os dois times da lista do Banco.', true);
        const place = ($('#nextPlace' + index) && $('#nextPlace' + index).value.trim()) || '';
        games.push({ homeId: home.id, awayId: away.id, homeName: home.id ? '' : home.name, awayName: away.id ? '' : away.name, when: ($('#nextWhen' + index) && $('#nextWhen' + index).value.trim()) || '', ...(place ? { place } : {}) });
      }
      if (!games.length) return control.toast('Escolha os times de pelo menos um jogo.', true);
      const seconds = Math.max(1, Math.min(120, Math.round(Number($('#nextSeconds').value) || 10)));
      const perPage = Number($('#nextPerPage') && $('#nextPerPage').value) === 4 ? 4 : 3;
      control.queuePatch({ visual: { nextShow: { id: Date.now(), action: 'show', seconds, fixed: $('#nextFixed').checked, games, perPage, title: $('#nextTitle').value.trim(), when: $('#nextWhen').value.trim() } } });
    });
    $('#nextHideButton').addEventListener('click', () => control.queuePatch({ visual: { nextShow: { id: Date.now(), action: 'hide' } } }));
    // Textos (Modelo TV): GC de nome e lower third, pelo tempo ou fixos até Retirar.
    $('#nameShowButton').addEventListener('click', () => {
      const name = $('#nameShowName').value.trim();
      if (!name) return control.toast('Escreva o nome.', true);
      const main = { name, line: $('#nameShowLine').value.trim(), position: $('#nameShowPosition').value };
      control.queuePatch({ visual: { nameShow: { id: Date.now(), action: 'show', seconds: textSeconds('#nameShowSeconds'), fixed: $('#nameShowFixed').checked, style: $('#nameShowStyle').value, ...main, people: [main, ...gcExtraPeople('name')] } } });
    });
    $('#nameHideButton').addEventListener('click', () => control.queuePatch({ visual: { nameShow: { id: Date.now(), action: 'hide' } } }));
    $('#textShowButton').addEventListener('click', () => {
      const topic = $('#textShowTopic').value.trim();
      const body = $('#textShowBody').value.trim();
      if (!topic && !body) return control.toast('Escreva o assunto ou o texto.', true);
      control.queuePatch({ visual: { textShow: { id: Date.now(), action: 'show', seconds: textSeconds('#textShowSeconds'), fixed: $('#textShowFixed').checked, topic, body, top: $('#textShowTop').value.trim(), side: $('#textShowSide').value } } });
    });
    // SporTV: ranking digitado e tela dividida.
    $('#rankingShowButton').addEventListener('click', () => {
      const teams = (state().catalog || {}).teams || [];
      const plain = value => String(value || '').trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const rows = $('#rankingRows').value.split('\n').map(line => { const [name, ...rest] = line.split(';'); const team = teams.find(item => plain(item.name) === plain(name)); return { name: (name || '').trim(), value: rest.join(';').trim(), teamId: team ? team.id : '' }; }).filter(row => row.name).slice(0, 6);
      const title = $('#rankingTitle').value.trim();
      if (!title || !rows.length) return control.toast('Escreva a estatística e ao menos um time com o valor.', true);
      control.queuePatch({ visual: { rankingShow: { id: Date.now(), action: 'show', title, column: $('#rankingColumn').value.trim(), source: $('#rankingSource').value.trim(), rows, seconds: textSeconds('#rankingSeconds'), fixed: $('#rankingFixed').checked } } });
    });
    $('#rankingHideButton').addEventListener('click', () => control.queuePatch({ visual: { rankingShow: { id: Date.now(), action: 'hide' } } }));
    // Vinhetas e transição de cena (OBS pela ligação da página OBS).
    const obs = () => { const link = window.PlacarObsLink; if (!link || !link.connected()) { control.toast('Conecte o OBS na página OBS primeiro.', true); return null; } return link; };
    $('#obsSceneRefresh').addEventListener('click', async () => {
      const link = obs();
      if (!link) return;
      try {
        const { scenes = [] } = await link.request('GetSceneList');
        const select = $('#obsSceneTarget');
        const keep = select.value;
        select.replaceChildren(new Option('Não trocar de cena', ''), ...scenes.map(scene => new Option(scene.sceneName, scene.sceneName)).reverse());
        select.value = scenes.some(scene => scene.sceneName === keep) ? keep : '';
        control.toast(`${scenes.length} cenas lidas do OBS.`);
      } catch (error) { control.toast(error.message, true); }
    });
    // Troca escondida embaixo da vinheta: retirar (ou pedir outra) cancela. O corte do OBS muda de nome com o idioma.
    const VINHETA_WAIT = 10000;
    let vinhetaCut = 0;
    const cutTo = async (link, sceneName) => {
      const { transitions = [] } = await link.request('GetSceneTransitionList');
      const cut = transitions.find(item => item.transitionKind === 'cut_transition');
      if (!cut) throw new Error('O OBS não tem a transição de corte: a cena não foi trocada.');
      await link.request('SetCurrentSceneTransition', { transitionName: cut.transitionName });
      await link.request('SetCurrentProgramScene', { sceneName });
    };
    let vinhetaTurn = 0;
    try { $('#vinhetaHold').checked = localStorage.getItem('placar.vinhetaHold') !== '0'; } catch {}
    $('#vinhetaHold').addEventListener('change', event => { try { localStorage.setItem('placar.vinhetaHold', event.target.checked ? '1' : '0'); } catch {} });
    $('#vinhetaShowButton').addEventListener('click', async () => {
      const kind = $('#vinhetaKind').value;
      const text = $('#vinhetaText').value.trim();
      if (kind === 'custom' && !text) return control.toast('Escreva o texto da vinheta.', true);
      const scene = $('#obsSceneTarget').value;
      if (scene && !obs()) return;
      const link = scene ? obs() : null;
      const obsLink = window.PlacarObsLink;
      const id = Date.now();
      vinhetaTurn = id;
      clearTimeout(vinhetaCut);
      let via = '';
      // Com o OBS ligado, a vinheta sai por uma fonte só dela, por cima da cena no ar e da de destino.
      if (obsLink && obsLink.connected() && window.PlacarObsScene) {
        try {
          const current = await obsLink.request('GetCurrentProgramScene');
          await window.PlacarObsScene.ensureVinheta([current.currentProgramSceneName || current.sceneName, scene]);
          via = 'fonte';
        } catch (error) { control.toast(`${error.message} A vinheta vai pela tela do placar.`, true); }
        if (vinhetaTurn !== id) return;
      }
      control.queuePatch({ visual: { vinhetaShow: { id, action: 'show', kind, text, via, sound: $('#vinhetaSound').checked } } });
      // A cena só troca depois que a tela do placar avisa que a vinheta começou (ela cobre tudo de 1,2 s a 4,9 s).
      const limit = Date.now() + VINHETA_WAIT;
      const watch = () => {
        if ((state().visual.vinhetaShow || {}).id !== id) return;
        if (state().visual.vinhetaStarted === id) {
          if (!link) return;
          const hold = $('#vinhetaHold').checked;
          const times = rules.vinhetaTimes(kind, state().visual.vinhetaStartedAt, Date.now(), hold);
          const seen = Date.now();
          vinhetaCut = setTimeout(async () => {
            try {
              const media = hold && window.PlacarObsScene ? await window.PlacarObsScene.heldMedia(scene).catch(() => []) : [];
              if (vinhetaTurn !== id) return;
              await cutTo(link, scene);
              if (!media.length) return;
              await window.PlacarObsScene.mediaAction(media, 'PAUSE');
              // Solta no fim mesmo se a vinheta for retirada antes: o vídeo nunca fica preso.
              setTimeout(() => window.PlacarObsScene.mediaAction(media, 'RESTART'), Math.max(0, times.release - (Date.now() - seen)));
            } catch (error) { control.toast(error.message, true); }
          }, times.cut);
          return;
        }
        if (Date.now() > limit) {
          control.toast(`A vinheta não apareceu: nenhuma tela dela está à vista (OBS desconectado, aba escondida ou fonte fora da cena no ar).${link ? ' A cena do OBS não foi trocada.' : ''}`, true);
          return;
        }
        vinhetaCut = setTimeout(watch, 100);
      };
      vinhetaCut = setTimeout(watch, 100);
    });
    $('#vinhetaHideButton').addEventListener('click', () => { vinhetaTurn = 0; clearTimeout(vinhetaCut); control.queuePatch({ visual: { vinhetaShow: { id: Date.now(), action: 'hide' } } }); });
    const wipe = async transitionName => {
      const sceneName = $('#obsSceneTarget').value;
      if (!sceneName) return control.toast('Leia as cenas e escolha para qual trocar.', true);
      const link = obs();
      if (!link) return;
      try {
        await link.request('SetCurrentSceneTransition', { transitionName });
        await link.request('SetCurrentProgramScene', { sceneName });
      } catch (error) { control.toast(`O OBS não trocou: ${error.message} Confira se a transição "${transitionName}" existe.`, true); }
    };
    $('#transitionGo').addEventListener('click', () => wipe('SporTV ida'));
    $('#transitionBack').addEventListener('click', () => wipe('SporTV volta'));
    $('#splitShowButton').addEventListener('click', () => control.queuePatch({ visual: { splitShow: { id: Date.now(), action: 'show', leftPlace: $('#splitLeftPlace').value.trim(), leftName: $('#splitLeftName').value.trim(), rightPlace: $('#splitRightPlace').value.trim(), rightName: $('#splitRightName').value.trim(), seconds: textSeconds('#splitSeconds'), fixed: $('#splitFixed').checked } } }));
    $('#splitHideButton').addEventListener('click', () => control.queuePatch({ visual: { splitShow: { id: Date.now(), action: 'hide' } } }));
    $('#textHideButton').addEventListener('click', () => control.queuePatch({ visual: { textShow: { id: Date.now(), action: 'hide' } } }));
    // Placar embaixo (Modelo TV): pelo tempo ou fixa até Retirar.
    $('#lowScoreShow').addEventListener('click', () => {
      const seconds = Math.max(1, Math.min(120, Math.round(Number($('#lowScoreSeconds').value) || 10)));
      control.queuePatch({ visual: { lowScoreShow: { id: Date.now(), action: 'show', seconds, fixed: $('#lowScoreFixed').checked } } });
      control.toast('Placar embaixo no ar.');
    });
    $('#lowScoreHide').addEventListener('click', () => control.queuePatch({ visual: { lowScoreShow: { id: Date.now(), action: 'hide', seconds: 10, fixed: false } } }));
    $('#officialsHide').addEventListener('click', () => control.queuePatch({ visual: { officialsShow: { id: Date.now(), action: 'hide', seconds: 10, fixed: false } } }));
  }

  function render() {
    if (!state()) return;
    tick();
    renderStats();
    renderPenalties();
    renderSceneOptions();
    renderOtherGames();
    renderEvents();
    playTrackEvents();
    renderTrackControls();
    renderOfficials();
    renderHalfStats();
    renderNextTeams();
    renderCountdownInfo();
    renderH2hScorers();
    renderMotm();
  }

  // Confronto: quantos jogos já buscados; artilharia: a lista da competição do jogo (refeita quando a competição muda).
  let scorersKey = '';
  function renderH2hScorers() {
    const info = $('#h2hInfo');
    if (!info || !game()) return;
    const h2h = game().match.h2h || {};
    if (!$('#h2hFetch').disabled) info.textContent = (h2h.games || []).length ? `${h2h.games.length} jogos entre os dois (buscado ${new Date(h2h.updatedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}).` : 'Ainda não buscado.';
    const competition = ((state().catalog && state().catalog.competitions) || []).find(item => item.id === (game().match.catalogCompetitionId || '')) || null;
    if (!$('#scorersFetch').disabled) $('#scorersInfo').textContent = competition ? `${competition.name}${competition.scorersUpdatedAt ? ` · atualizada ${new Date(competition.scorersUpdatedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}` : 'O jogo não tem competição do Banco.';
    const manual = game().match.scorersMode === 'manual';
    $('#scorersFetch').hidden = manual;
    const rows = manual ? (competition ? competition.manualScorers ?? competition.scorers : game().match.manualScorers) : competition?.scorers;
    if (manual) $('#scorersInfo').textContent = competition?.name || 'Artilharia deste jogo';
    const key = JSON.stringify([game().id, competition?.id, manual, rows]);
    if (key === scorersKey) return;
    scorersKey = key;
    $('#scorersList').dispatchEvent(new CustomEvent('scorers-fill', { detail: rows || [] }));
  }

  // Contagem regressiva: de onde vem a hora (digitada ou SofaScore).
  function renderCountdownInfo() {
    const info = $('#countdownInfo');
    if (!info || !game()) return;
    const match = game().match || {};
    const sofa = Number(match.startAt) > 0 ? new Date(Number(match.startAt) * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    info.textContent = match.kickoff ? `Usando a hora digitada (${match.kickoff}).${sofa ? ` SofaScore: ${sofa}.` : ''}` : sofa ? `Hora do SofaScore: ${sofa}.` : 'Sem hora do SofaScore: digite a hora do início.';
  }

  // Lista dos times do Banco para a busca dos próximos jogos (refeita só quando o Banco muda).
  let nextTeamsKey = '';
  function renderNextTeams() {
    const teams = ((state().catalog && state().catalog.teams) || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const key = teams.map(team => team.id + team.name).join('|');
    if (key === nextTeamsKey) return;
    nextTeamsKey = key;
    $$('[data-team-field]').forEach(input => window.PlacarTeamField && window.PlacarTeamField.attach(input, () => state().catalog));
  }

  // Melhor em campo manual: os jogadores das duas escalações; escolher preenche o time e o nome.
  let motmLineupKey = '';
  function renderMotmLineup() {
    const select = $('#motmLineup');
    if (!select || document.activeElement === select) return;
    const teams = game().teams || {};
    const sides = ['home', 'away'].map(side => {
      const options = window.Placar.scorerOptions(game(), state().catalog, side);
      return { side, label: (teams[side] || {}).name || (side === 'home' ? 'Casa' : 'Visitante'), players: [...options.starters, ...options.bench] };
    });
    const key = JSON.stringify(sides.map(item => [item.label, item.players.map(player => [player.number, player.name])]));
    if (key === motmLineupKey) return;
    motmLineupKey = key;
    select.replaceChildren(new Option(sides.some(item => item.players.length) ? 'Escolher da escalação…' : 'Sem escalação neste jogo', ''), ...sides.filter(item => item.players.length).map(item => {
      const group = document.createElement('optgroup');
      group.label = item.label;
      item.players.forEach(player => group.appendChild(new Option([player.number, player.name].filter(Boolean).join(' '), JSON.stringify({ side: item.side, name: player.name }))));
      return group;
    }));
  }
  // Melhor em campo: lista dos jogadores com nota (maior primeiro).
  let motmKey = '';
  function renderMotm() {
    const select = $('#motmPlayer');
    if (!select) return;
    const manual = game()?.match?.motmMode === 'manual';
    $('#motmManual').hidden = !manual;
    select.parentElement.hidden = manual;
    if (manual) renderMotmLineup();
    const ratings = ((game() && game().ratings) || []).slice().sort((a, b) => b.rating - a.rating);
    const key = JSON.stringify(ratings.map(item => [item.side, item.externalId, item.name, item.rating]));
    if (key === motmKey || document.activeElement === select) return;
    motmKey = key;
    const previous = select.value;
    select.textContent = '';
    select.appendChild(new Option(ratings.length ? 'Automático (maior nota)' : 'Automático (sem notas ainda)', ''));
    const abbr = side => (game().teams[side] || {}).abbr || (side === 'home' ? 'CAS' : 'FOR');
    ratings.forEach(item => select.appendChild(new Option(`${item.rating.toFixed(1)} · ${item.name} (${abbr(item.side)})`, JSON.stringify({ side: item.side, externalId: item.externalId, name: item.name }))));
    select.value = [...select.options].some(option => option.value === previous) ? previous : '';
  }

  // Letreiro de outros jogos: competição escolhida (SofaScore ou jogos manuais da rodada).
  function renderTicker() {
    const toggle = $('#tickerToggle');
    if (!toggle) return;
    const ticker = state().visual.tickerShow || {};
    const competitions = (state().catalog || {}).competitions || [];
    const select = $('#tickerCompetition');
    if (select && document.activeElement !== select) {
      const token = JSON.stringify([competitions.map(c => [c.id, c.name]), ticker.competitionId || '']);
      if (select.dataset.token !== token) {
        select.dataset.token = token;
        select.replaceChildren(new Option('A mesma de Rodada', ''), ...competitions.map(c => new Option(c.name, c.id)));
        select.value = competitions.some(c => c.id === ticker.competitionId) ? ticker.competitionId : '';
      }
    }
    if (document.activeElement !== toggle) toggle.checked = Boolean(ticker.enabled);
    const id = ticker.competitionId || roundCompetitionId();
    const comp = competitions.find(c => c.id === id) || null;
    const live = (state().visual.liveRounds || {})[id] || {};
    const feedGames = live.feed && live.feed.enabled !== false && Array.isArray(live.feed.games) && live.feed.games.length ? live.feed.games : null;
    const resolvedManual = !feedGames && comp && !comp.sofaSeason && window.Placar.resolveManualRound
      ? window.Placar.resolveManualRound(comp, live).games
      : (Array.isArray(live.games) ? live.games : []);
    const list = feedGames || resolvedManual;
    const sourceLabel = feedGames ? 'SofaScore' : 'manuais';
    $('#tickerInfo').textContent = !id
      ? 'Escolha uma competição.'
      : list.length
        ? `${list.length} jogos no letreiro (${sourceLabel})`
        : 'Sem jogos ainda: clique em "+ jogo manual" ou ative o SofaScore em Rodada.';
    const preview = $('#tickerPreview');
    if (preview) {
      const teams = new Map(((state().catalog || {}).teams || []).map(team => [team.id, team]));
      const pToken = JSON.stringify([id, list.map(g => [g.homeId, g.awayId, g.homeScore, g.awayScore, g.status, g.whenLabel])]);
      if (preview.dataset.token !== pToken) {
        preview.dataset.token = pToken;
        preview.replaceChildren(...list.slice(0, 8).map(item => {
          const h = (teams.get(item.homeId) || {}).abbr || item.homeAbbr || item.homeName || '?';
          const a = (teams.get(item.awayId) || {}).abbr || item.awayAbbr || item.awayName || '?';
          const sc = item.status === 'pending' ? (item.whenLabel || '×') : `${item.homeScore ?? 0} × ${item.awayScore ?? 0}`;
          return Object.assign(document.createElement('div'), { className: 'round-feed', textContent: `${h} ${sc} ${a} · ${STATUS_LABELS[item.status] || item.status}` });
        }));
      }
    }
  }

  // Estatísticas do intervalo (Geométrico): a ordem é a da marcação (até 8); cada item mostra os números atuais.
  const HALF_STATS_PRESETS = {
    default: ['possession', 'shots', 'shotsOnTarget', 'expectedGoals', 'corners', 'fouls', 'yellowCards', 'saves'],
    attack: ['possession', 'shots', 'shotsOnTarget', 'shotsInsideBox', 'bigChances', 'expectedGoals', 'corners', 'touchesInBox'],
    defense: ['tackles', 'interceptions', 'clearances', 'recoveries', 'duelsWonPercent', 'aerialDuels', 'fouls', 'saves'],
    clear: []
  };
  let halfStatsOrder = HALF_STATS_PRESETS.default.slice();
  let halfStatsKey = '';
  function renderHalfStats() {
    const P = window.Placar;
    const box = $('#halfStatsList');
    if (!P || !box) return;
    const stats = (game() && game().stats) || {};
    const keys = P.STAT_KEYS.filter(key => key !== 'custom' && P.STAT_LABELS[key]);
    const key = JSON.stringify([halfStatsOrder, keys.map(item => [item, (stats[item] || {}).home, (stats[item] || {}).away])]);
    if (key === halfStatsKey) return;
    halfStatsKey = key;
    box.textContent = '';
    keys.forEach(item => {
      const at = halfStatsOrder.indexOf(item);
      const value = stats[item] || {};
      const label = document.createElement('label');
      label.className = `hs-item${at >= 0 ? ' is-on' : ''}`;
      const order = Object.assign(document.createElement('span'), { className: 'hs-order', textContent: at >= 0 ? String(at + 1) : '' });
      const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked: at >= 0 });
      input.dataset.hsKey = item;
      const name = document.createElement('span');
      name.textContent = P.STAT_LABELS[item].charAt(0) + P.STAT_LABELS[item].slice(1).toLocaleLowerCase('pt-BR');
      const val = Object.assign(document.createElement('span'), { className: 'hs-val', textContent: `${P.formatStatValue(item, value.home)} × ${P.formatStatValue(item, value.away)}` });
      label.append(order, input, name, val);
      box.appendChild(label);
    });
  }

  // Aviso da arbitragem: nenhum árbitro preenchido no jogo ativo.
  function renderOfficials() {
    const officials = ((game() || {}).match || {}).officials || {};
    const filled = ['referee', 'assistant1', 'assistant2', 'fourth', 'var', 'avar'].some(role => String(officials[role] || '').trim());
    $('#officialsEmpty').hidden = filled;
  }

  // Trilhas de gol: o painel toca como o overlay, só nos acontecimentos novos do jogo em edição (gol e ▶ tocam a trilha
  // do lado; gol anulado e ■ param). Ao abrir o painel ou trocar de jogo, só marca a referência: nada antigo toca.
  let trackGameId = null;
  let trackBaseline = 0;
  let trackSeq = null;
  function playTrackEvents() {
    const panel = window.PlacarTrackPanel;
    if (!panel) return;
    const events = state().events || {};
    const seq = Number(events.seq) || 0;
    const current = game();
    const mine = (Array.isArray(events.items) ? events.items : []).filter(event => event.gameId === current.id);
    const top = mine.reduce((max, event) => Math.max(max, Number(event.id) || 0), 0);
    // Jogo diferente do anterior (ou a central reiniciou a contagem): só marca a referência, nada antigo toca.
    const reset = trackGameId !== current.id || (trackSeq !== null && seq < trackSeq);
    const fresh = reset ? [] : mine.filter(event => Number(event.id) > trackBaseline);
    trackGameId = current.id;
    trackSeq = seq;
    trackBaseline = reset ? top : Math.max(trackBaseline, top);
    fresh.forEach(event => {
      const data = event.data || {};
      if (event.type === 'goalCancel' || (event.type === 'track' && data.action === 'stop')) panel.stop();
      else if ((event.type === 'goal' && state().visual.trackAuto !== false) || (event.type === 'track' && data.action === 'play')) {
        const track = window.Placar.resolveGoalTrack(current, data.side === 'away' ? 'away' : 'home', state().catalog);
        if (track) panel.play(track.url);
      }
    });
  }

  function renderTrackControls() {
    const panel = window.PlacarTrackPanel;
    if (!panel) return;
    const volume = $('#trackVolumePanel');
    if (document.activeElement !== volume) volume.value = panel.getVolume();
    const mute = $('#trackMute');
    mute.setAttribute('aria-pressed', String(panel.isMuted()));
    mute.classList.toggle('is-current', panel.isMuted());
  }

  function bindTracks() {
    const panel = window.PlacarTrackPanel;
    const request = (action, side) => control.queuePatch({ visual: { trackShow: { id: Date.now(), action, side } } });
    $('#trackPlayHome').addEventListener('click', () => request('play', 'home'));
    $('#trackPlayAway').addEventListener('click', () => request('play', 'away'));
    $('#trackStop').addEventListener('click', () => request('stop', 'home'));
    $('#trackVolumePanel').addEventListener('input', event => panel.setVolume(event.target.value));
    $('#trackMute').addEventListener('click', () => { panel.setMuted(!panel.isMuted()); renderTrackControls(); });
  }

  // Acontecimentos (central do servidor): os últimos 50 do jogo em edição, do mais novo para o mais antigo; os
  // filtros por tipo ficam guardados só neste computador.
  const EVENT_GROUPS = { goal: 'goals', goalCancel: 'goals', scorer: 'goals', card: 'cards', sub: 'subs', var: 'var', screen: 'screens', period: 'other', penalty: 'other', goalTest: 'other' };
  const EVENT_FILTERS_KEY = 'placar-acontecimentos-filtros';
  let eventFilters = (() => { try { return JSON.parse(localStorage.getItem(EVENT_FILTERS_KEY) || 'null') || {}; } catch { return {}; } })();
  let eventsToken = '';
  function eventText(event, teams) {
    const data = event.data || {};
    const team = side => ((teams || {})[side] || {}).name || (side === 'away' ? 'Visitante' : 'Casa');
    const player = item => [item && item.number, item && item.name].filter(Boolean).join(' ');
    const cards = { yellow: 'CARTÃO AMARELO', red: 'CARTÃO VERMELHO', secondYellow: 'SEGUNDO AMARELO' };
    const screens = { stat: 'Estatística', intro: 'Apresentação dos times', table: 'Tabela', cup: 'Copa', lineup: 'Escalação' };
    const periodName = key => window.Placar.periods[key] || key || '—';
    switch (event.type) {
      case 'goal': return `GOL · ${team(data.side)} · ${data.from} → ${data.to}${data.scorer && data.scorer.name ? ` · ${player(data.scorer)}${data.scorer.ownGoal ? ' (contra)' : ''}` : ''}`;
      case 'goalCancel': return `GOL RETIRADO · ${team(data.side)} · ${data.from} → ${data.to}`;
      case 'scorer': return `${data.ownGoal ? 'GOL CONTRA' : 'AUTOR DO GOL'} · ${team(data.side)} · ${player(data)}`;
      case 'card': return `${cards[data.type] || 'CARTÃO'} · ${team(data.side)}${player(data) ? ` · ${player(data)}` : ''}`;
      case 'sub': return `SUBSTITUIÇÃO · ${(data.events || []).map(item => `${team(item.side)}: ${(item.pairs || []).map(pair => `sai ${pair.outName || pair.outNumber}, entra ${pair.inName || pair.inNumber}`).join('; ')}`).join(' · ')}`;
      case 'var': return data.phase === 'check' ? `VAR · checagem${data.motive ? `: ${data.motive}` : ''}` : data.phase === 'clear' ? 'VAR · retirado' : `VAR · decisão${data.decisionText ? `: ${data.decisionText}` : ''}`;
      case 'period': return `${periodName(data.from)} → ${periodName(data.to)}`;
      case 'penalty': return `PÊNALTI · ${team(data.side)} · ${data.result ? 'converteu' : 'perdeu'} (${data.index + 1}ª cobrança)`;
      case 'screen': return `TELA · ${screens[data.kind] || data.kind} ${data.action === 'show' ? 'pedida' : 'retirada'}`;
      case 'goalTest': return `TESTE DE GOL · ${team(data.side)}`;
      default: return event.type;
    }
  }
  control.shared.eventText = eventText;
  control.shared.toggleClock = () => { if (game().match.clock.running) pauseClock(); else startClock(); };
  function renderEvents() {
    const current = game();
    const all = ((state().events || {}).items || []).filter(event => event.gameId === current.id);
    const shown = all.filter(event => eventFilters[EVENT_GROUPS[event.type] || 'other'] !== false).slice(-50).reverse();
    $$('[data-event-filter]').forEach(button => button.classList.toggle('is-on', eventFilters[button.dataset.eventFilter] !== false));
    const token = JSON.stringify([current.id, shown.map(event => event.id), current.teams.home.name, current.teams.away.name]);
    if (token === eventsToken) return;
    eventsToken = token;
    $('#eventsInfo').textContent = all.length ? `${all.length} neste jogo` : '';
    const list = $('#eventsList');
    list.textContent = '';
    if (!shown.length) {
      const empty = document.createElement('li');
      empty.className = 'events-empty';
      empty.textContent = all.length ? 'Nenhum acontecimento com esses filtros.' : 'Nada ainda neste jogo: gols, cartões, substituições, VAR e telas aparecem aqui.';
      list.appendChild(empty);
      return;
    }
    shown.forEach(event => {
      const item = document.createElement('li');
      item.className = `events-item is-${EVENT_GROUPS[event.type] || 'other'}`;
      const minute = document.createElement('b');
      minute.textContent = event.minute || '—';
      const text = document.createElement('span');
      text.textContent = eventText(event, current.teams);
      const origin = document.createElement('small');
      origin.textContent = event.origin === 'sofascore' ? 'SofaScore' : event.origin === 'painel' ? 'painel' : 'sistema';
      item.append(minute, text, origin);
      list.appendChild(item);
    });
  }

  function changeOtherScore(spec) {
    const [gameId, key, delta] = spec.split(':');
    const items = control.clone(gameItems(state()));
    const target = items.find(item => item.id === gameId);
    if (!target) return;
    target.match[key] = Math.max(0, (Number(target.match[key]) || 0) + Number(delta));
    if (rules.syncBadge(target, 'score') === 'auto') target.sofascore.sync.score = false;
    control.queuePatch({ games: { items } });
  }

  function bind() {
    bindStats();
    bindTracks();
    $$('[data-event-filter]').forEach(button => button.addEventListener('click', () => {
      eventFilters = { ...eventFilters, [button.dataset.eventFilter]: eventFilters[button.dataset.eventFilter] === false };
      try { localStorage.setItem(EVENT_FILTERS_KEY, JSON.stringify(eventFilters)); } catch {}
      eventsToken = '';
      renderEvents();
    }));
    $$('[data-score]').forEach(button => button.addEventListener('click', () => {
      const key = button.dataset.score === 'home' ? 'scoreHome' : 'scoreAway';
      patchMatch('score', { [key]: Math.max(0, (Number(game().match[key]) || 0) + Number(button.dataset.delta)) });
    }));
    $$('[data-red-card]').forEach(button => button.addEventListener('click', () => {
      const side = button.dataset.redCard;
      const redCards = Math.max(0, Math.min(9, (Number(game().teams[side].redCards) || 0) + Number(button.dataset.delta)));
      control.queuePatch(manualPatch('redCards', { teams: { [side]: { redCards } } }));
    }));
    $$('[data-save-live-team]').forEach(button => button.addEventListener('click', () => {
      const side = button.dataset.saveLiveTeam;
      try {
        if (!window.PlacarCatalogApply) throw new Error('Módulo do Banco esportivo não carregado.');
        const c = control.clone(state().catalog || {});
        const g = control.clone(game());
        const result = window.PlacarCatalogApply.saveTeamFromGame(c, g, side);
        if (!result) return;
        const items = control.clone(gameItems(state()));
        const idx = items.findIndex(item => item.id === g.id);
        if (idx >= 0) items[idx] = g;
        control.queuePatch({
          catalog: c,
          games: { items }
        });
        control.toast(`Time "${result.team.name}" ${result.isUpdate ? 'atualizado' : 'salvo'} com sucesso no Banco esportivo (${result.playerCount} jogadores).`);
        tick();
      } catch (err) {
        control.toast(err.message, true);
      }
    }));
    // Período por lista: o rótulo do período é uma lista (mesmo caminho das setas, com o período escolhido).
    $('#livePreviewScene').addEventListener('change', event => {
      previewChoice = event.target.value;
      try { localStorage.setItem('placar.livePreview', previewChoice); } catch {}
      event.target.blur();
      renderSceneOptions();
    });
    previewObs();
    const periodSelect = $('#livePeriodSelect');
    rules.PERIOD_ORDER.forEach(key => periodSelect.appendChild(new Option(periods[key] || key, key)));
    periodSelect.addEventListener('change', () => stepPeriodTo(periodSelect.value));
    $$('[data-period-step]').forEach(button => button.addEventListener('click', () => stepPeriodTo(Number(button.dataset.periodStep))));
    function stepPeriodTo(direction) {
      const patch = rules.periodStepPatch(game().match, direction, Date.now());
      if (patch.clock) {
        control.queuePatch(manualPatch('clock', manualPatch('period', { match: patch })));
      } else {
        patchMatch('period', patch);
      }
    }
    $('#clockStart').addEventListener('click', startClock);
    $('#clockPause').addEventListener('click', pauseClock);
    // Paralisar/Suspender: marca o jogo e congela o relógio; Retomar: tira a marca e o relógio volta a andar.
    $$('[data-halt]').forEach(button => button.addEventListener('click', () => {
      const halt = button.dataset.halt;
      const clock = game().match.clock;
      if (halt) {
        control.queuePatch({ match: { halt, haltSource: 'manual', clock: { ...clock, seconds: clockSeconds(clock), running: false, startedAt: null } } });
        control.toast(`Jogo ${halt.toLowerCase()}: relógio parado.`);
      } else {
        control.queuePatch({ match: { halt: '', haltSource: '' } });
        if (['FIRST_HALF', 'SECOND_HALF', 'EXTRA_FIRST', 'EXTRA_SECOND'].includes(game().match.period) && !clock.running) setClock(rules.clockStartPatch(clock, Date.now()));
        control.toast('Jogo retomado.');
      }
    }));
    // Resultado decretado: placar fixo com os números digitados, sem tocar gol (a central ignora o número com W.O.).
    // O botão W.O. só abre os dois números (a linha fechada não ocupa espaço no Ao vivo).
    $('#woOpen').addEventListener('click', () => { $('.wo-row').hidden = !$('.wo-row').hidden; });
    $('#woSet').addEventListener('click', () => {
      $('.wo-row').hidden = true;
      const goals = id => Math.max(0, Math.min(99, Math.floor(Number($(id).value) || 0)));
      const clock = game().match.clock;
      control.queuePatch({ match: { halt: 'W.O.', haltSource: 'manual', scoreHome: goals('#woHome'), scoreAway: goals('#woAway'), clock: { ...clock, seconds: clockSeconds(clock), running: false, startedAt: null } } });
      control.toast(`Resultado decretado: ${goals('#woHome')} × ${goals('#woAway')} (W.O.).`);
    });
    // Zerar: para e volta ao começo do tempo atual (relógio que correu sozinho, medições).
    $('#clockReset').addEventListener('click', () => setClock(rules.clockResetPatch(game().match, Date.now())));
    $$('[data-clock-delta]').forEach(button => button.addEventListener('click', () => {
      setClock(rules.clockAdjustPatch(game().match.clock, Number(button.dataset.clockDelta), Date.now()));
    }));
    $('#clockSet').addEventListener('click', () => {
      const typed = parseClock($('#clockSetValue').value);
      if (typed == null) return control.toast('Informe o tempo em minutos (20) ou no formato MM:SS (20:30).', true);
      // No formato de 45 minutos, o valor vale dentro do tempo atual (ex.: 45:00 no 2º tempo = fim do 2º tempo).
      const { period, clock } = game().match;
      const seconds = rules.clockInputSeconds(period, clock, typed, matchDurations(game().match));
      setClock({ ...clock, seconds, running: false, startedAt: null, precision: 'seconds' });
    });
    $$('[data-added-delta]').forEach(button => button.addEventListener('click', () => {
      setAdditionalTime((Number(game().match.additionalTime) || 0) + Number(button.dataset.addedDelta));
    }));
    $$('[data-added-set]').forEach(button => button.addEventListener('click', () => setAdditionalTime(button.dataset.addedSet)));
    $('#addedClear').addEventListener('click', () => setAdditionalTime(0));
    $('#liveAddedInput').addEventListener('change', event => setAdditionalTime(event.target.value));
    $('#liveAddedInput').addEventListener('keydown', event => { if (event.key === 'Enter') event.target.blur(); });
    $$('[data-sync-badge]').forEach(badge => badge.addEventListener('click', () => {
      if (badge.dataset.mode === 'manual') {
        const patch = rules.restoreAuto(badge.dataset.syncBadge);
        const g = game();
        if (g && g.sofascore && g.sofascore.url) {
          control.deepMerge(patch, { sofascore: { sync: { [badge.dataset.syncBadge]: true } } });
        }
        control.queuePatch(patch);
      }
    }));
    $('#livePauseAuto').addEventListener('click', () => {
      const g = game();
      const ss = g.sofascore || {};
      control.queuePatch({ sofascore: { enabled: ss.enabled === false } });
    });
    $('#showScoreboard').addEventListener('click', () => control.queuePatch({ visual: { scoreboardVisible: true } }));
    $$('[data-name-reveal]').forEach(button => button.addEventListener('click', () => {
      const sides = button.dataset.nameReveal === 'both' ? ['home', 'away'] : [button.dataset.nameReveal];
      const current = nameReveal();
      // Travado, só troca os lados; um id novo faria o nome ficar mais alguns segundos ao destravar.
      control.queuePatch({ visual: { nameReveal: { id: current.locked ? current.id : Date.now(), sides, locked: current.locked } } });
    }));
    $('#nameRevealLock').addEventListener('click', () => {
      const current = nameReveal();
      const sides = current.sides.length ? current.sides : ['home', 'away'];
      control.queuePatch({ visual: { nameReveal: { ...current, sides, locked: !current.locked } } });
    });
    $('#hideScoreboard').addEventListener('click', () => control.queuePatch({ visual: { scoreboardVisible: false } }));
    $$('[data-var-side]').forEach(button => button.addEventListener('click', () => {
      varSide = ['home', 'away'].includes(button.dataset.varSide) ? button.dataset.varSide : 'none';
      varToken = '';
      renderVarRow();
    }));
    $$('[data-var-kind]').forEach(button => button.addEventListener('click', () => { varKind = button.dataset.varKind === 'monitor' ? 'monitor' : 'check'; renderVarRow(); }));
    $$('[data-var-motive]').forEach(button => button.addEventListener('click', () => showVarCheck(button.dataset.varMotive)));
    $('#varMotiveSend').addEventListener('click', () => showVarCheck($('#varMotiveText').value));
    $$('[data-var-decision]').forEach(button => button.addEventListener('click', () => showVarDecision(button.dataset.varDecision)));
    $('#varDecisionSend').addEventListener('click', () => showVarDecision('custom', $('#varDecisionText').value));
    $('#varClear').addEventListener('click', () => {
      control.queuePatch({ visual: { varShow: { id: Date.now(), phase: 'clear' } } });
      control.toast('VAR: checagem retirada.');
    });
    $$('[data-sub-side]').forEach(button => button.addEventListener('click', () => {
      subSide = button.dataset.subSide === 'away' ? 'away' : 'home';
      subPairs = [{ out: '', in: '' }];
      subToken = '';
      renderSubRow();
    }));
    $('#subAddPair').addEventListener('click', () => { if (subPairs.length < 5) subPairs.push({ out: '', in: '' }); renderSubRow(); });
    $('#subShow').addEventListener('click', showSubstitution);
    $('#subUndo').addEventListener('click', undoSubstitution);
    $$('[data-card-side]').forEach(button => button.addEventListener('click', () => {
      cardSide = button.dataset.cardSide === 'away' ? 'away' : 'home';
      cardToken = '';
      renderCardRow();
    }));
    $('#cardPlayer').addEventListener('change', () => { renderCardRow(); cardHangingCheck(); });
    $$('[data-card-type]').forEach(button => button.addEventListener('click', () => showCard(button.dataset.cardType)));
    $$('[data-scorer-side]').forEach(button => button.addEventListener('click', () => {
      scorerSide = button.dataset.scorerSide === 'away' ? 'away' : 'home';
      scorerToken = '';
      renderScorerRow();
    }));
    $('#scorerOwn').addEventListener('click', () => { scorerOwn = !scorerOwn; scorerToken = ''; renderScorerRow(); });
    $('#scorerShow').addEventListener('click', () => {
      const choice = scorerChoices.get($('#scorerPlayer').value);
      if (!choice) return control.toast('Escolha o jogador.', true);
      control.queuePatch({ visual: { scorerShow: { id: Date.now(), side: scorerSide, catalogPlayerId: choice.catalogPlayerId, number: choice.number, name: choice.name, ownGoal: scorerOwn } } });
      control.toast(`Faixa do autor: ${[choice.number, choice.name].filter(Boolean).join(' ')}.`);
    });
    // Gol com autor: soma o gol do lado e pede o gol já com o jogador (uma animação só).
    $('#scorerGoal').addEventListener('click', () => {
      const choice = scorerChoices.get($('#scorerPlayer').value);
      if (!choice) return control.toast('Escolha o jogador.', true);
      const key = scorerSide === 'away' ? 'scoreAway' : 'scoreHome';
      const patch = manualPatch('score', { match: { [key]: (Number(game().match[key]) || 0) + 1 } });
      control.deepMerge(patch, { visual: { scorerShow: { id: Date.now(), side: scorerSide, catalogPlayerId: choice.catalogPlayerId, number: choice.number, name: choice.name, withGoal: true, ownGoal: scorerOwn } } });
      control.queuePatch(patch);
      control.toast(`Gol com autor: ${[choice.number, choice.name].filter(Boolean).join(' ')}.`);
    });

    $('#lineupTargetScene').addEventListener('change', event => { lineupTargetId = event.target.value; });
    if (phone.addEventListener) phone.addEventListener('change', () => renderSceneOptions());
    else phone.addListener(() => renderSceneOptions());
    document.body.dataset.liveTab = 'score';
    $('#liveMobileTabs').addEventListener('click', event => {
      const tab = event.target.closest('[data-live-tab]');
      if (!tab) return;
      document.body.dataset.liveTab = tab.dataset.liveTab;
      $$('[data-live-tab]').forEach(button => button.classList.toggle('active', button === tab));
      if (tab.dataset.liveTab === 'penalties') $('#livePenaltyPanel').open = true;
      renderSceneOptions();
      requestAnimationFrame(control.resizePreview);
    });
    // As 7 abas, a fileira de artes e o "No ar agora" ficam em live-tabs.js.
    $('#clockSetPrompt').addEventListener('click', () => {
      const value = prompt('Tempo exato: minutos (0, 20) ou MM:SS (20:30)', $('#liveClock').textContent);
      if (value == null) return;
      $('#clockSetValue').value = value.trim();
      $('#clockSet').click();
    });
    $('#playLineupSequence').addEventListener('click', () => showLineup('sequence'));
    $('#showLineupBoard').addEventListener('click', () => showLineup('board'));
    $('#showLineupBoth').addEventListener('click', () => showLineup('board', 'both'));
    $('#replayLineup').addEventListener('click', () => updateLineup(lineup => { lineup.enabled = true; lineup.playId = Date.now(); }, 'Apresentação reiniciada.'));
    $('#hideLineup').addEventListener('click', () => {
      updateLineup(lineup => { lineup.enabled = false; });
      control.queuePatch({ visual: { lineupBarShow: { id: Date.now(), action: 'hide' } } });
    });
    // Faixa de escalação (Modelo TV): a escalação do momento no pé da tela, linha por linha.
    $('#showLineupBar').addEventListener('click', () => {
      const mode = $('#lineupQuickSide').value;
      control.queuePatch({ visual: { lineupBarShow: { id: Date.now(), action: 'show', mode } } });
      control.toast(`Faixa de escalação ${mode === 'both' ? 'dos dois times' : mode === 'home' ? 'da casa' : 'do visitante'} no ar.`);
    });
    // Escalação do Modelo 3: Avançar passa para a próxima parte; Automático liga/desliga o andar sozinho.
    $('#advanceLineup').addEventListener('click', () => updateLineup(lineup => { lineup.advanceId = Date.now(); }));
    $('#lineupAuto').addEventListener('change', event => updateLineup(lineup => { lineup.auto = event.target.checked; }));

    $('#otherGamesStrip').addEventListener('click', event => {
      const button = event.target.closest('[data-other-score]');
      if (button) changeOtherScore(button.dataset.otherScore);
    });

    const stopClock = () => ({ ...game().match.clock, running: false, startedAt: null });
    $('#waitPenalties').addEventListener('click', () => control.queuePatch({ visual: { scoreboardVisible: true }, match: { period: 'PENALTY_WAIT', clock: stopClock() } }));
    $('#enterPenalties').addEventListener('click', () => {
      control.queuePatch({ visual: { scoreboardVisible: true }, match: { period: 'PENALTIES', clock: stopClock() } });
      $('#livePenaltyPanel').open = true;
    });
    $('#exitPenalties').addEventListener('click', () => control.queuePatch({ match: { period: 'FINISHED' } }));
    $('#addPenaltyRound').addEventListener('click', () => {
      const rounds = copyRounds();
      const id = `round_${Date.now()}`;
      rounds.push({ id, name: `Rodada ${rounds.length + 1}`, home: [null, null, null, null, null], away: [null, null, null, null, null] });
      control.queuePatch({ penalties: { rounds, activeRoundId: id } });
    });
    $('#penaltyRoundTabs').addEventListener('click', event => {
      const select = event.target.closest('[data-select-round]');
      if (select) return control.queuePatch({ penalties: { activeRoundId: select.dataset.selectRound } });
      const remove = event.target.closest('[data-remove-round]');
      if (!remove || penaltyRounds().length === 1) return;
      const rounds = copyRounds().filter(round => round.id !== remove.dataset.removeRound);
      const current = game().penalties.activeRoundId;
      control.queuePatch({ penalties: { rounds, activeRoundId: current === remove.dataset.removeRound ? rounds[0].id : current } });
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
        const round = rounds.find(item => item.id === game().penalties.activeRoundId) || rounds[0];
        round[add.dataset.addKick].push(null);
        control.queuePatch({ penalties: { rounds } });
      }
    });
    $('#resetPenalties').addEventListener('click', () => {
      if (!confirm('Zerar todas as rodadas de pênaltis?')) return;
      const rounds = [{ id: 'round_1', name: 'Rodada 1', home: [null, null, null, null, null], away: [null, null, null, null, null] }];
      control.queuePatch({ penalties: { rounds, activeRoundId: 'round_1' } });
    });

    // O foco veio do Tab? (o :focus-visible também liga com qualquer tecla depois de um clique do mouse)
    let byTab = false;
    document.addEventListener('keydown', event => { if (event.key === 'Tab') byTab = true; }, true);
    document.addEventListener('pointerdown', () => { byTab = false; }, true);
    document.addEventListener('keydown', event => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName)) return;
      if (event.key === 'F12') {
        event.preventDefault();
        control.queuePatch({ visual: { scoreboardVisible: false } });
      }
      if (event.code === 'Space') {
        // Só na página Ao vivo; com um botão escolhido pelo teclado (Tab), o Espaço é do botão. Depois de um clique do
        // mouse continua sendo o relógio (senão repetiria o botão clicado, como um gol).
        if (!['live', 'mesa'].includes(document.body.dataset.activePage) || event.target.isContentEditable) return;
        if (byTab && event.target.matches && event.target.matches('button,summary,a')) return;
        event.preventDefault();
        if (event.repeat) return;
        if (game().match.clock.running) pauseClock(); else startClock();
      }
    });
  }

  control.registerArea('live', { render, tick, bind, onOpen: () => { render(); requestAnimationFrame(control.resizePreview); } });
})();
