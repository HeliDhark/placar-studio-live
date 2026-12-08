(function () {
  'use strict';

  // Partidas do Banco, da edição do SofaScore, da rodada ao vivo e das copas usadas nas artes de jogos.

  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const two = n => String(n).padStart(2, '0');
  const PHASES = { r64: '64 avos', r32: '32 avos', r16: 'Oitavas', qf: 'Quartas', sf: 'Semifinal', final: 'Final', third: '3º lugar' };
  const day = (date, style) => { const name = date.toLocaleDateString('pt-BR', { weekday: style }).replace('.', ''); return name.charAt(0).toUpperCase() + name.slice(1); };
  // "Dom 02/12 · 16:00" (curto, para os cantos) e "Domingo, 02/12 - 16:00" (comprido, para o centro).
  function whenShort(startAt) {
    if (!(Number(startAt) > 0)) return '';
    const date = new Date(Number(startAt) * 1000);
    return `${day(date, 'short')} ${two(date.getDate())}/${two(date.getMonth() + 1)} · ${two(date.getHours())}:${two(date.getMinutes())}`;
  }
  function whenLong(startAt) {
    if (!(Number(startAt) > 0)) return '';
    const date = new Date(Number(startAt) * 1000);
    return `${day(date, 'long')}, ${two(date.getDate())}/${two(date.getMonth() + 1)} - ${two(date.getHours())}:${two(date.getMinutes())}`;
  }
  const ORDER = { live: 0, pending: 1, finished: 2, postponed: 3, cancelled: 4, notPlayed: 5 };
  const statusOf = item => Object.hasOwn(ORDER, item.status) ? item.status : 'pending';
  const sameSeason = (season, source) => Boolean(season && season.id && season.tournamentId && source &&
    text(season.id) === text(source.seasonId) && text(season.tournamentId) === text(source.tournamentId));
  const calendarOf = (competition, live) => sameSeason(competition && competition.sofaSeason, live.calendar) ? live.calendar : null;
  const roundKey = item => JSON.stringify([Number(item.round) || 0, text(item.stage)]);
  // Fase do SofaScore em inglês ("Round of 16") vira português quando round-names.js está carregado.
  const stagePt = value => (typeof window !== 'undefined' && window.PlacarRoundNames ? window.PlacarRoundNames.roundNamePt(text(value)) : text(value));
  const roundLabel = item => [item.round ? `${item.round}ª rodada` : '', stagePt(item.stage)].filter(Boolean).join(' · ') || 'Sem rodada';
  function calendarRounds(calendar) {
    const rounds = new Map();
    for (const item of (calendar && calendar.games) || []) {
      const key = roundKey(item);
      if (!rounds.has(key)) rounds.set(key, { key, round: Number(item.round) || 0, stage: text(item.stage) });
    }
    return [...rounds.values()].sort((a, b) => (a.round || Infinity) - (b.round || Infinity));
  }
  function calendarGames(catalog, calendar, selection) {
    const seen = new Set();
    const teams = new Map((catalog.teams || []).map(team => [team.id, team]));
    const resolved = new Map();
    function resolve(item, side) {
      const data = { externalId: item[side + 'ExternalId'], name: text(item[side + 'Name']) };
      const key = JSON.stringify([data.externalId, data.name]);
      if (!resolved.has(key)) {
        const match = window.PlacarRoundFeed.matchFeedTeam(catalog, data);
        resolved.set(key, (match && teams.get(match.teamId)) || { id: '', name: data.name, abbr: text(item[side + 'Abbr']) });
      }
      return resolved.get(key);
    }
    return ((calendar && calendar.games) || []).flatMap(item => {
      const eventId = text(item.eventId);
      if (!eventId || seen.has(eventId) || (selection && roundKey(item) !== roundKey(selection))) return [];
      seen.add(eventId);
      const home = resolve(item, 'home');
      const away = resolve(item, 'away');
      return [{ ...item, eventId, homeId: home.id, awayId: away.id, homeName: home.name, awayName: away.name, homeAbbr: home.abbr, awayAbbr: away.abbr }];
    });
  }
  function selectedRound(catalog, competition, live, selection) {
    // "Próximos jogos" (Jogos da rodada): a lista já vem montada pelo painel, de uma ou mais competições.
    if (selection && selection.upcoming === true) return { round: 0, stage: selection.stage || 'Próximos jogos', games: Array.isArray(selection.games) ? selection.games : [] };
    const calendar = calendarOf(competition, live);
    if (!calendar || !sameSeason(competition.sofaSeason, selection)) return { games: [] };
    return { ...selection, games: calendarGames(catalog, calendar, selection) };
  }
  function broadcastEvent(game, eventId) {
    const url = text(game && game.sofascore && game.sofascore.url);
    const match = url.match(/#id:(\d+)\b/i) || url.match(/[?&](?:id|eventId)=(\d+)\b/i) || url.match(/\/(\d+)\/?(?:[?#].*)?$/);
    return Boolean(match && match[1] === text(eventId));
  }
  async function fetchScorers(competition, getCompetition, importJob) {
    const id = competition.id;
    const tournamentId = text(competition.externalIds && competition.externalIds.sofascore);
    const seasonId = text(competition.sofaSeason && competition.sofaSeason.id);
    const data = await importJob('scorers', tournamentId, '', seasonId);
    const current = getCompetition();
    if (!current || current.id !== id || text(current.externalIds && current.externalIds.sofascore) !== tournamentId ||
        text(current.sofaSeason && current.sofaSeason.id) !== seasonId || (seasonId && text(data && data.seasonId) !== seasonId)) {
      throw new Error('A competição ou a edição da artilharia mudou. Confira a seleção e busque novamente.');
    }
    return data;
  }

  // Uma partida cadastrada pode estar também na rodada atual ou no calendário da edição.
  // Sem identificador comum, exigimos o mesmo mando e uma rodada ou data que identifique o encontro.
  function combineBankMatches(source, matches, feedRound) {
    const byEvent = new Map();
    const byId = new Map();
    const byTeams = new Map();
    const replaced = new Set();
    const teamsKey = item => JSON.stringify([item.homeId, item.awayId]);
    source.forEach(item => {
      if (item.eventId) byEvent.set(text(item.eventId), item);
      if (item.id) byId.set(text(item.id), item);
      const key = teamsKey(item);
      if (!byTeams.has(key)) byTeams.set(key, []);
      byTeams.get(key).push(item);
    });
    const bank = matches.map(match => {
      let previous = byEvent.get(text(match.eventId));
      const sameId = byId.get(text(match.id));
      if (!previous && sameId && !(sameId.eventId && match.eventId)) previous = sameId;
      if (!previous) {
        const candidates = (byTeams.get(teamsKey(match)) || []).filter(item => {
          if ((item.eventId && match.eventId) || (item.groupId && match.groupId && item.groupId !== match.groupId)) return false;
          const round = Number(item.round || feedRound);
          if (round && Number(match.round)) return round === Number(match.round);
          return Number(item.startAt) > 0 && Number(item.startAt) === Number(match.startAt);
        });
        if (candidates.length === 1) previous = candidates[0];
      }
      if (previous) replaced.add(previous);
      // Um cadastro que ainda aguarda o jogo acompanha o andamento da edição no ar.
      const useCurrent = previous && match.status === 'pending' && statusOf(previous) !== 'pending';
      const item = { ...previous, ...match, startAt: match.startAt || (previous && previous.startAt) };
      if (useCurrent) Object.assign(item, { status: previous.status, homeScore: previous.homeScore, awayScore: previous.awayScore });
      return { item, bank: true };
    });
    return source.map((item, index) => ({ item, index })).filter(row => !replaced.has(row.item)).concat(bank);
  }

  function list(state, preparedCompetition) {
    const catalog = (state && state.catalog) || {};
    const rounds = ((state && state.visual) || {}).liveRounds || {};
    const teams = new Map((catalog.teams || []).map(team => [team.id, team]));
    const team = id => teams.get(id) || null;
    const K = window.PlacarKnockout;
    const competitions = preparedCompetition ? [preparedCompetition] : catalog.competitions || [];
    return competitions.flatMap(competition => {
      const live = rounds[competition.id] || {};
      const season = competition.sofaSeason;
      const calendar = calendarOf(competition, live);
      const editionOnly = preparedCompetition && (season || competition.externalIds?.sofascore);
      if (editionOnly && !calendar) return [];
      const feed = live.feed && live.feed.enabled !== false && (!season || sameSeason(season, live.feed)) && Array.isArray(live.feed.games) && live.feed.games.length ? live.feed : null;
      const round = feed && Number(feed.round) ? `${feed.round}ª rodada` : '';
      const source = calendar ? calendarGames(catalog, calendar) : preparedCompetition ? competition.round?.games || [] : feed ? feed.games : season ? [] : live.games || [];
      const side = (item, key) => team(item[key + 'Id']) || (season && item[key + 'Name'] ? { id: '', name: item[key + 'Name'] } : null);
      const groups = new Map(((competition.format || {}).groups || []).map(group => [group.id, group.name]));
      const matches = editionOnly ? [] : (competition.matches || []).filter(item => item && team(item.homeId) && team(item.awayId));
      const rows = matches.length ? combineBankMatches(source, matches, !preparedCompetition && !calendar && feed && feed.round) : source.map((item, index) => ({ item, index }));
      const entries = rows.map(({ item, index, bank }) => {
        const stage = bank || (preparedCompetition && !calendar) ? roundLabel({ round: item.round, stage: groups.get(item.groupId) || item.stage }) : calendar ? roundLabel(item) : round;
        const homeSide = side(item, 'home');
        return {
          matchId: bank ? item.id : '',
          eventId: text(item.eventId), eventPath: item.eventPath || '', round: Number(item.round) || 0,
          key: bank ? JSON.stringify([competition.id, 'matches', item.id]) : JSON.stringify([competition.id, season ? text(season.tournamentId) : '', season ? text(season.id) : '', text(item.eventId || item.id || index)]),
          competitionId: competition.id, competition: text(competition.name), seasonName: text(season && (season.name || season.id)), stage, home: homeSide, away: side(item, 'away'),
          stadium: text(item.stadium || (homeSide && homeSide.stadium)), city: text(item.city || (homeSide && homeSide.city)),
          status: statusOf(item), startAt: Number(item.startAt) || 0, score: (calendar || bank) ? [item.homeScore ?? null, item.awayScore ?? null] : [Number(item.homeScore) || 0, Number(item.awayScore) || 0]
        };
      });
      // Copa: cada jogo dos confrontos montados (na volta, o mando inverte). O jogo com placar, ou de um confronto já
      // decidido (vencedor escolhido à mão), entra como encerrado; o próximo jogo do confronto aberto, como pendente.
      if (!season && K && competition.knockout && competition.knockout.enabled) {
        K.resolveKnockout(competition, catalog).phases.forEach(phase => phase.ties.filter(tie => tie.homeId && tie.awayId).forEach(tie => {
          const decided = Boolean((tie.result || {}).winnerId);
          const legs = phase.legs === 2 ? [1, 2] : [1];
          const open = decided ? 0 : phase.legs === 2 && (Number(tie.nextLeg) === 2 || (Boolean(tie.leg1) && !tie.leg2)) ? 2 : 1;
          legs.forEach(n => {
            const played = tie[`leg${n}`];
            const finished = Boolean(played) || (decided && (legs.length === 1 || Boolean(tie[`leg${n}At`])));
            if (!finished && n !== open) return;
            const back = n === 2;
            const [homeId, awayId] = back ? [tie.awayId, tie.homeId] : [tie.homeId, tie.awayId];
            const key = preparedCompetition ? JSON.stringify([competition.id, phase.key, tie.id, n]) : `${competition.id}|${homeId}|${awayId}`;
            const startAt = Number(finished ? tie[`leg${n}At`] : tie.startAt || tie[`leg${n}At`]) || 0;
            const alreadyListed = entries.some(entry => entry.home && entry.away && entry.home.id === homeId && entry.away.id === awayId &&
              (!entry.matchId || (startAt && entry.startAt === startAt)));
            if (alreadyListed) return;
            // Na volta os gols ficam guardados na ordem da ida (mandante da ida primeiro).
            const score = !finished ? [0, 0] : played ? (back ? [played.away, played.home] : [played.home, played.away]) : [null, null];
            const homeClub = team(homeId);
            entries.push({ key, competitionId: competition.id, competition: text(competition.name), phaseKey: phase.key, legs: phase.legs, isSecondLeg: back, stage: [PHASES[phase.key] || text(phase.label), phase.legs === 2 ? (back ? 'volta' : 'ida') : ''].filter(Boolean).join(' · '), home: homeClub, away: team(awayId), stadium: text(tie[back ? 'leg2Venue' : 'leg1Venue'] || (homeClub && homeClub.stadium)), city: text(homeClub && homeClub.city), status: finished ? 'finished' : 'pending', startAt, score });
          });
        }));
      }
      return entries.filter(entry => entry.home && entry.away);
    }).sort((a, b) => (a.competition === b.competition ? ORDER[a.status] - ORDER[b.status] || (a.startAt || Infinity) - (b.startAt || Infinity) : 0));
  }
  function label(entry) {
    const status = { finished: 'encerrado', live: 'ao vivo', postponed: 'adiado', cancelled: 'cancelado', notPlayed: 'não realizado' };
    const score = entry.status === 'finished' || entry.status === 'live'
      ? (entry.score.includes(null) ? 'placar indisponível, ' : `${entry.score[0]} x ${entry.score[1]}, `) : '';
    return `${entry.home.name} x ${entry.away.name} · ${score}${status[entry.status] || whenShort(entry.startAt) || 'sem horário'}`;
  }
  // Próximos de uma competição: ao vivo não entra; primeiro os de data mais perto.
  const upcoming = (state, competitionId, max = 4) => list(state).filter(entry => entry.competitionId === competitionId && entry.status === 'pending').slice(0, max);
  // Próximos jogos de uma ou mais competições, do mais cedo ao mais tarde (sem data no fim), no formato da rodada.
  function upcomingRound(state, competitionIds, max = 10) {
    const ids = new Set((competitionIds || []).filter(Boolean));
    const rows = list(state).filter(entry => ids.has(entry.competitionId) && entry.status === 'pending' && entry.home && entry.away);
    rows.sort((a, b) => (a.startAt || Infinity) - (b.startAt || Infinity));
    return rows.slice(0, Math.max(1, Math.min(16, Number(max) || 10))).map(entry => ({
      homeId: entry.home.id || '', awayId: entry.away.id || '', homeName: entry.home.name || '', awayName: entry.away.name || '',
      startAt: entry.startAt || 0, status: 'pending', eventId: entry.eventId || '', stadium: entry.stadium || '', city: entry.city || '',
      ...(ids.size > 1 ? { competition: entry.competition } : {})
    }));
  }

  // Copa no "Jogos da rodada": fases da chave que já têm confronto montado, cada uma em ida e volta quando houver.
  function cupPhases(state, competitionId) {
    const catalog = (state && state.catalog) || {};
    const competition = (catalog.competitions || []).find(item => item.id === competitionId);
    const K = window.PlacarKnockout;
    if (!competition || !K || !competition.knockout || !competition.knockout.enabled) return [];
    return K.resolveKnockout(competition, catalog).phases.filter(phase => phase.ties.some(tie => tie.homeId && tie.awayId)).flatMap(phase => {
      const name = PHASES[phase.key] || text(phase.name || phase.title) || phase.key;
      const open = phase.ties.some(tie => tie.homeId && tie.awayId && !(tie.result || {}).winnerId);
      return (phase.legs === 2 ? [1, 2] : [1]).map(leg => ({ key: `${phase.key}|${leg}`, phase: phase.key, leg, legs: phase.legs, open, label: phase.legs === 2 ? `${name} · ${leg === 1 ? 'ida' : 'volta'}` : name }));
    });
  }
  // Os jogos de uma fase (e perna): na volta o mando inverte; jogado = placar, senão dia e hora (quando a chave tem).
  function cupPhaseRound(state, competitionId, phaseKey, leg = 1) {
    const catalog = (state && state.catalog) || {};
    const competition = (catalog.competitions || []).find(item => item.id === competitionId);
    const K = window.PlacarKnockout;
    if (!competition || !K || !competition.knockout || !competition.knockout.enabled) return null;
    const phase = K.resolveKnockout(competition, catalog).phases.find(item => item.key === phaseKey);
    if (!phase) return null;
    const second = phase.legs === 2 && Number(leg) === 2;
    const teams = new Map((catalog.teams || []).map(team => [team.id, team]));
    const games = phase.ties.filter(tie => tie.homeId && tie.awayId).map(tie => {
      const [homeId, awayId] = second ? [tie.awayId, tie.homeId] : [tie.homeId, tie.awayId];
      const played = second ? tie.leg2 : tie.leg1;
      const home = teams.get(homeId) || {};
      const next = Number(tie.nextLeg) || 1;
      return {
        homeId, awayId, homeName: home.name || '', awayName: (teams.get(awayId) || {}).name || '',
        status: played ? 'finished' : 'pending',
        ...(played ? { homeScore: second ? played.away : played.home, awayScore: second ? played.home : played.away } : {}),
        startAt: !played && next === (second ? 2 : 1) ? Number(tie.startAt) || 0 : 0,
        stadium: text(home.stadium), city: text(home.city)
      };
    });
    const name = PHASES[phase.key] || text(phase.name || phase.title) || phase.key;
    return { upcoming: true, stage: phase.legs === 2 ? `${name} · ${second ? 'volta' : 'ida'}` : name, games };
  }

  const prepareFixtures = (state, competition) => competition ? list(state, competition) : [];
  window.PlacarRealGames = { list, prepareFixtures, label, upcoming, upcomingRound, cupPhases, cupPhaseRound, whenShort, whenLong, sameSeason, calendarOf, calendarRounds, selectedRound, roundLabel, broadcastEvent, fetchScorers };
  if (typeof document === 'undefined' || !document.getElementById('nextFill')) return;

  // ---- Painel (Ao vivo › Jogos e Textos › Resultado) ----
  const control = window.PlacarControl;
  const $ = selector => document.querySelector(selector);
  const state = () => control.getState();
  const shortName = name => text(name).replace(/^campeonato brasileiro/i, 'Brasileirão');
  // Lista agrupada por competição; keep: só os que servem (próximos, encerrados...).
  function fill(select, empty, keep = () => true) {
    const groups = new Map();
    list(state()).filter(keep).forEach(entry => { const name = [entry.competition, entry.seasonName, entry.stage].filter(Boolean).join(' · '); if (!groups.has(name)) groups.set(name, []); groups.get(name).push(entry); });
    select.replaceChildren(new Option(empty, ''), ...[...groups].map(([name, entries]) => { const group = document.createElement('optgroup'); group.label = name; entries.forEach(entry => group.append(new Option(label(entry), entry.key))); return group; }));
    if (!groups.size) select.append(new Option('Nenhuma partida disponível para esta seleção', '', false, false));
  }
  const find = key => list(state()).find(entry => entry.key === key) || null;
  const picker = (select, empty, keep, pick, clear) => {
    ['focus', 'pointerdown'].forEach(type => select.addEventListener(type, () => { const value = select.value; fill(select, empty, keep); select.value = value; }));
    select.addEventListener('change', () => { const entry = find(select.value); if (entry && keep(entry)) pick(entry); else if (clear) clear(); });
  };
  const put = (selector, value) => { const node = $(selector); node.value = value; node.dispatchEvent(new Event('change', { bubbles: true })); };
  function putTeam(selector, entry, side) {
    $(selector).dataset.eventKey = entry ? entry.key : '';
    put(selector, entry ? entry[side].name : '');
  }
  window.PlacarRealGames.teamForField = (input, side) => {
    const entry = input.dataset.eventKey && find(input.dataset.eventKey);
    if (entry && entry[side].name === input.value.trim()) return entry[side];
    return window.PlacarCatalogApply.typedTeam(state().catalog, input.value);
  };
  function setNext(index, entry) {
    putTeam(`#nextHome${index}`, entry, 'home');
    putTeam(`#nextAway${index}`, entry, 'away');
    put(`#nextWhen${index}`, entry ? whenShort(entry.startAt) || 'Data a definir' : '');
    if ($(`#nextPlace${index}`)) put(`#nextPlace${index}`, entry ? [entry.stadium, entry.city].filter(Boolean).join(', ') : '');
    if (entry && !$('#nextTitle').value.trim()) $('#nextTitle').value = shortName(entry.competition);
  }
  const activeFixture = entry => entry.status === 'pending' || (!entry.matchId && entry.status === 'live');
  const inCompetition = (entry, select) => !select.value || entry.competitionId === select.value;
  const cornerFixture = entry => activeFixture(entry) && inCompetition(entry, $('#nextFill'));
  const bindNextPick = select => {
    const index = Number(select.dataset.nextPick);
    picker(select, 'Escolher jogo…', cornerFixture, entry => setNext(index, entry), () => setNext(index, null));
  };
  document.querySelectorAll('[data-next-pick]').forEach(bindNextPick);
  function ensureNextRows(count) {
    const extra = $('#nextExtraRows');
    if (!extra) return;
    const total = Math.max(4, Math.min(16, count));
    for (let index = 5; index <= total; index += 1) {
      if ($(`#nextHome${index}`)) continue;
      const row = document.createElement('div');
      row.className = 'form-grid next-row';
      row.dataset.nextExtra = String(index);
      row.innerHTML = `<label>Jogo ${index}<select data-next-pick="${index}" aria-label="Partida real do jogo ${index}"><option value="">Partida real…</option></select></label><label>Casa<input id="nextHome${index}" data-team-field placeholder="Buscar time"></label><label>Visitante<input id="nextAway${index}" data-team-field placeholder="Buscar time"></label><label>Dia e hora<input id="nextWhen${index}" maxlength="30" placeholder="Ex.: Domingo 16:00"></label><label>Local (opcional)<input id="nextPlace${index}" maxlength="40" placeholder="Ex.: Maracanã"></label>`;
      extra.appendChild(row);
      bindNextPick(row.querySelector('[data-next-pick]'));
      if (window.PlacarTeamField && typeof window.PlacarTeamField.bindAll === 'function') window.PlacarTeamField.bindAll(row);
    }
  }
  function clearNext() {
    const extra = $('#nextExtraRows');
    if (extra) extra.textContent = '';
    [1, 2, 3, 4].forEach(index => setNext(index, null));
    document.querySelectorAll('[data-next-pick]').forEach(select => { select.value = ''; });
    $('#nextTitle').value = '';
    $('#nextWhen').value = '';
  }
  if ($('#nextAddRow')) {
    $('#nextAddRow').addEventListener('click', () => {
      const currentCount = document.querySelectorAll('[data-next-pick]').length;
      if (currentCount >= 16) return control.toast('Máximo de 16 jogos.', true);
      ensureNextRows(currentCount + 1);
    });
  }
  const centerFixture = entry => activeFixture(entry) || (!entry.matchId && entry.status === 'finished');
  function fillOptions(select, keep) {
    const previous = select.value;
    const ids = new Set(list(state()).filter(keep).map(entry => entry.competitionId));
    const competitions = (state().catalog.competitions || []).filter(item => ids.has(item.id));
    select.replaceChildren(new Option('Todas as competições', ''), ...competitions.map(item => new Option(item.name, item.id)));
    select.value = ids.has(previous) ? previous : '';
  }
  for (const [select, keep] of [[$('#nextFill'), activeFixture], [$('#muCompetition'), centerFixture]]) {
    ['focus', 'pointerdown'].forEach(type => select.addEventListener(type, () => fillOptions(select, keep)));
  }
  const centerFilter = entry => centerFixture(entry) && inCompetition(entry, $('#muCompetition'));
  function clearCenter() {
    putTeam('#muHome', null, 'home');
    putTeam('#muAway', null, 'away');
    for (const id of ['#muHomeName', '#muAwayName', '#muTop', '#muStadium', '#muCity', '#muWhen']) if ($(id)) put(id, '');
  }
  $('#muCompetition').addEventListener('change', () => {
    fill($('#muRound'), 'Escolher uma partida…', centerFilter);
    clearCenter();
  });
  $('#nextFill').addEventListener('change', event => {
    const id = event.target.value;
    if (!id) { clearNext(); return; }
    const games = upcoming(state(), id, 16);
    clearNext();
    ensureNextRows(games.length);
    document.querySelectorAll('[data-next-pick]').forEach((select, index) => {
      fill(select, 'Escolher jogo…', cornerFixture);
      if (games[index]) {
        select.value = games[index].key;
        setNext(index + 1, games[index]);
      }
    });
    control.toast(`${games.length} ${games.length === 1 ? 'jogo preenchido' : 'jogos preenchidos'}. Confira e clique em Mostrar.`);
  });
  $('#nextClear').addEventListener('click', () => { $('#nextFill').value = ''; clearNext(); });
  picker($('#muRound'), 'Escolher uma partida…', centerFilter, entry => {
    $('#muHomeName').value = '';
    $('#muAwayName').value = '';
    putTeam('#muHome', entry, 'home');
    putTeam('#muAway', entry, 'away');
    $('#muTop').value = [entry.competition, entry.stage].filter(Boolean).join(' - ');
    if ($('#muStadium')) $('#muStadium').value = entry.stadium || '';
    if ($('#muCity')) $('#muCity').value = entry.city || '';
    $('#muWhen').value = entry.status === 'finished' ? (entry.score.includes(null) ? 'Encerrado' : `Encerrado: ${entry.score[0]} x ${entry.score[1]}`) : whenLong(entry.startAt) || 'Data a definir';
    put('#muBottomMode', 'when');
  }, clearCenter);
  picker($('#resultPick'), 'Escolher uma partida…', entry => entry.status === 'live' || entry.status === 'finished', entry => {
    put('#resultMode', 'other');
    putTeam('#resultHome', entry, 'home');
    putTeam('#resultAway', entry, 'away');
    put('#resultHomeScore', entry.score[0] ?? '');
    put('#resultAwayScore', entry.score[1] ?? '');
    $('#resultTitle').value = [shortName(entry.competition), entry.stage].filter(Boolean).join(' · ');
    if ($('#resultFinished')) $('#resultFinished').checked = entry.status === 'finished';
  });

})();
