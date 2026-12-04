(function () {
  'use strict';

  // Tabelas de classificação (regras puras, sem DOM): modelos de formato, ordenação com desempate, faixas,
  // recortes para a tela e a rodada ao vivo.
  const TIEBREAKERS = {
    headToHead: 'Confronto direto',
    wins: 'Vitórias',
    goalDiff: 'Saldo de gols',
    goalsFor: 'Gols marcados',
    fewerAgainst: 'Menos gols sofridos',
    fewerLosses: 'Menos derrotas'
  };
  const letters = count => Array.from({ length: count }, (_, index) => ({ id: `grupo_${index + 1}`, name: `Grupo ${String.fromCharCode(65 + index)}` }));
  const TEMPLATES = {
    brasileirao: { label: 'Brasileirão', teams: 20, points: { win: 3, draw: 1 }, tiebreakers: ['wins', 'goalDiff', 'goalsFor'], groups: [],
      zones: [{ name: 'Libertadores', from: 1, to: 4, color: '#17bc4b' }, { name: 'Pré-Libertadores', from: 5, to: 6, color: '#1cbd8f' }, { name: 'Sul-Americana', from: 7, to: 12, color: '#0c70b3' }, { name: 'Rebaixamento', from: 17, to: 20, color: '#b6001b' }] },
    champions: { label: 'Champions (liga)', teams: 36, points: { win: 3, draw: 1 }, tiebreakers: ['goalDiff', 'goalsFor'], groups: [],
      zones: [{ name: 'Oitavas', from: 1, to: 8, color: '#17bc4b' }, { name: 'Playoffs', from: 9, to: 24, color: '#0c70b3' }, { name: 'Eliminados', from: 25, to: 36, color: '#b6001b' }] },
    libertadores: { label: 'Libertadores (grupos)', teams: 4, points: { win: 3, draw: 1 }, tiebreakers: ['goalDiff', 'goalsFor'], groups: letters(8),
      zones: [{ name: 'Oitavas', from: 1, to: 2, color: '#17bc4b' }, { name: 'Sul-Americana', from: 3, to: 3, color: '#0c70b3' }] },
    liga: { label: 'Liga simples', teams: 20, points: { win: 3, draw: 1 }, tiebreakers: ['wins', 'goalDiff', 'goalsFor'], groups: [], zones: [] },
    blank: { label: 'Em branco', teams: 0, points: { win: 3, draw: 1 }, tiebreakers: [], groups: [], zones: [] }
  };

  const copy = value => JSON.parse(JSON.stringify(value));

  // Troca o formato pelo do modelo (a tabela da competição fica como está).
  function applyTemplate(format, key) {
    const template = TEMPLATES[key] || TEMPLATES.blank;
    return { ...(format || {}), template: TEMPLATES[key] ? key : 'blank', points: copy(template.points), tiebreakers: copy(template.tiebreakers), zones: copy(template.zones), groups: copy(template.groups) };
  }

  const number = value => Math.max(0, Math.floor(Number(value) || 0));

  function rowsFromMatches(competition, groupId = 'main') {
    const games = (competition.matches || []).filter(item => (item.groupId || 'main') === groupId);
    const registered = (competition.standings || {})[groupId] || [];
    const teams = new Set(registered.map(row => row.teamId));
    if (groupId === 'main' && !((competition.format || {}).groups || []).length) {
      (competition.participantIds || []).forEach(id => teams.add(id));
    }
    games.forEach(game => { teams.add(game.homeId); teams.add(game.awayId); });
    const stored = new Map(registered.map(row => [row.teamId, row]));
    const rows = [...teams].map(teamId => ({ ...stored.get(teamId), teamId, w: 0, d: 0, l: 0, gf: 0, ga: 0, guaranteed: stored.get(teamId)?.guaranteed || '' }));
    return withRound(rows, { games: games.filter(game => game.status === 'finished') }, groupId);
  }

  function generalGroupId(groups = []) {
    let id = 'general';
    while (groups.some(group => group.id === id)) id += '_';
    return id;
  }

  function pointsOf(row, format) {
    const points = format?.points || { win: 3, draw: 1 };
    return row.pointsFixed ?? (number(row.w) * number(points.win) + number(row.d) * number(points.draw) + (row.pointsAdjust || 0));
  }

  function tableRows(competition, groupId = 'main', round = null) {
    if (groupId === generalGroupId(competition.format?.groups)) {
      const totals = new Map();
      for (const group of competition.format?.groups || []) {
        const base = tableRows(competition, group.id);
        for (const row of round ? withRound(base, round, group.id) : base) {
          const total = totals.get(row.teamId) || { teamId: row.teamId };
          for (const stat of ['w', 'd', 'l', 'gf', 'ga']) total[stat] = number(total[stat]) + number(row[stat]);
          total.pointsFixed = (total.pointsFixed || 0) + pointsOf(row, competition.format);
          totals.set(row.teamId, total);
        }
      }
      return [...totals.values()];
    }
    return competition.tableMode === 'matches' ? rowsFromMatches(competition, groupId) : (competition.standings || {})[groupId] || [];
  }

  const groupOf = item => item.groupId || 'main';
  const sameFixture = (a, b) => groupOf(a) === groupOf(b) && a.homeId === b.homeId && a.awayId === b.awayId;
  const matchDay = seconds => new Date(seconds * 1000).toDateString();
  // undefined = jogo novo. null = identificação conflitante ou mais de um candidato.
  function findFixture(list, game) {
    const identified = list.filter(item => (item.id && item.id === game.id) || (item.eventId && String(item.eventId) === String(game.eventId)));
    if (identified.length) {
      const item = identified[0];
      return identified.length === 1 && sameFixture(item, game)
        && !(item.eventId && game.eventId && String(item.eventId) !== String(game.eventId))
        && !(item.round && game.round && Number(item.round) !== Number(game.round)) ? item : null;
    }
    const matches = list.filter(item => sameFixture(item, game) && !(item.eventId && game.eventId && String(item.eventId) !== String(game.eventId))
      && !(item.round && game.round && Number(item.round) !== Number(game.round))
      && !(item.startAt && game.startAt && matchDay(item.startAt) !== matchDay(game.startAt)));
    return matches.length > 1 ? null : matches[0];
  }

  function projectedGames(competition, games) {
    return games.filter((game, index) => {
      if (games.some((other, at) => at !== index && findFixture([other], game) !== undefined)) return false;
      const fixture = findFixture(competition.matches || [], game);
      return fixture === undefined || (fixture && fixture.status === 'pending');
    });
  }

  // Soma à tabela os jogos da rodada que estão ao vivo ou encerrados (cópia; a oficial não muda).
  function withRound(rows, round, groupId) {
    const map = new Map(rows.map(item => [item.teamId, { ...item }]));
    ((round && round.games) || []).filter(game => (game.groupId || 'main') === groupId && (game.status === 'live' || game.status === 'finished'))
      .forEach(game => {
        const home = map.get(game.homeId);
        const away = map.get(game.awayId);
        if (!home || !away) return;
        const hs = number(game.homeScore);
        const as = number(game.awayScore);
        home.gf += hs; home.ga += as; away.gf += as; away.ga += hs;
        if (hs > as) { home.w += 1; away.l += 1; } else if (hs < as) { away.w += 1; home.l += 1; } else { home.d += 1; away.d += 1; }
      });
    return [...map.values()];
  }

  // Cada critério subdivide somente os blocos que os anteriores deixaram empatados.
  function splitBlock(block, score) {
    const buckets = new Map();
    for (const item of block) {
      const value = score(item);
      if (!buckets.has(value)) buckets.set(value, []);
      buckets.get(value).push(item);
    }
    return [...buckets.keys()].sort((a, b) => b - a).map(key => buckets.get(key));
  }

  function order(rows, competition, groupId, round = null) {
    const format = competition.format || {};
    const rank = {
      wins: r => r.w, goalDiff: r => r.gf - r.ga, goalsFor: r => r.gf,
      fewerAgainst: r => -r.ga, fewerLosses: r => -r.l
    };
    const groups = format.groups || [];
    const general = groupId === generalGroupId(groups);
    const included = game => general ? groups.some(g => g.id === groupOf(game)) : groupOf(game) === groupId;
    const games = (competition.matches || []).filter(game => game.status === 'finished' && included(game));
    for (const game of round?.games || []) {
      if (included(game) && ['finished', 'live'].includes(game.status) && findFixture(games, game) === undefined) games.push(game);
    }
    const headToHead = block => {
      if (block.length < 2) return [block];
      const mini = new Map(block.map(r => [r.teamId, { w: 0, d: 0, gf: 0, ga: 0 }]));
      for (const game of games) {
        const home = mini.get(game.homeId);
        const away = mini.get(game.awayId);
        if (!home || !away) continue;
        const h = number(game.homeScore), a = number(game.awayScore);
        home.gf += h; away.ga += h; away.gf += a; home.ga += a;
        if (h > a) home.w++;
        else if (a > h) away.w++;
        else { home.d++; away.d++; }
      }
      let blocks = [block];
      for (const score of [r => pointsOf(r, format), rank.goalDiff, rank.goalsFor]) {
        blocks = blocks.flatMap(tied => splitBlock(tied, r => score(mini.get(r.teamId))));
      }
      return blocks;
    };
    let blocks = splitBlock(rows, r => pointsOf(r, format));
    for (const key of format.tiebreakers || []) {
      if (key === 'headToHead') blocks = blocks.flatMap(headToHead);
      else if (Object.hasOwn(rank, key)) blocks = blocks.flatMap(block => splitBlock(block, rank[key]));
    }
    const indexes = ids => new Map((ids || []).map((id, i) => [id, i]));
    const manual = indexes(competition.manualOrder?.[groupId]);
    const fixed = indexes(competition.fixedOrder?.[groupId]);
    const byIndex = (map, a, b) => (map.get(a.teamId) ?? map.size) - (map.get(b.teamId) ?? map.size);
    const sorted = blocks.flatMap((block, tieGroup) => block.sort((a, b) => byIndex(manual, a, b) || a.name.localeCompare(b.name, 'pt-BR'))
      .map(item => ({ ...item, tied: block.length > 1, tieGroup, p: pointsOf(item, format) })));
    if (fixed.size) sorted.sort((a, b) => byIndex(fixed, a, b));
    return sorted.map((item, index) => ({ ...item, position: index + 1 }));
  }

  function baseRows(competition, catalog, groupId, round = null) {
    const teams = new Map(((catalog && catalog.teams) || []).map(team => [team.id, team]));
    return tableRows(competition, groupId, round).filter(item => teams.has(item.teamId)).map(item => {
      const team = teams.get(item.teamId);
      return { pointsFixed: item.pointsFixed, pointsAdjust: item.pointsAdjust, teamId: item.teamId, name: team.name || '', abbr: team.abbr || '', crest: team.crest || '', w: number(item.w), d: number(item.d), l: number(item.l), gf: number(item.gf), ga: number(item.ga), guaranteedZone: item.guaranteed || '' };
    });
  }

  function standingsTable(competition, catalog, groupId = 'main', round = null) {
    if (!competition) return [];
    const zones = ((competition.format || {}).zones) || [];
    const base = baseRows(competition, catalog, groupId);
    const official = order(base, competition, groupId);
    const officialPosition = new Map(official.map(item => [item.teamId, item.position]));
    const projection = round && competition.tableMode === 'matches' ? { games: projectedGames(competition, round.games || []) } : round;
    const projected = projection && (groupId === generalGroupId(competition.format?.groups)
      ? baseRows(competition, catalog, groupId, projection) : withRound(base, projection, groupId));
    const rows = projected ? order(projected, competition, groupId, projection) : official;
    return rows.map(item => {
      // Vaga garantida (ex.: campeão de outra competição): a cor da faixa escolhida, em qualquer posição.
      const guaranteed = item.guaranteedZone ? zones.find(entry => entry.name === item.guaranteedZone) || null : null;
      const zone = guaranteed || zones.find(entry => entry.from <= item.position && item.position <= entry.to) || null;
      const { guaranteedZone, ...rest } = item;
      return { ...rest, j: item.w + item.d + item.l, sg: item.gf - item.ga, zone: zone ? { name: zone.name, color: zone.color } : null, guaranteed: Boolean(guaranteed), delta: round ? officialPosition.get(item.teamId) - item.position : 0 };
    });
  }

  // Recorte para a tela: página (1-based), primeiros N ou só alguns times (na ordem da tabela).
  function tableSlice(rows, options = {}) {
    const list = rows || [];
    if (options.mode === 'top') return list.slice(0, Math.max(0, number(options.top)));
    if (options.mode === 'teams' || options.mode === 'match') {
      const ids = new Set(options.teamIds || []);
      return list.filter(item => ids.has(item.teamId));
    }
    const size = Math.max(1, number(options.size) || 10);
    const page = Math.max(1, number(options.page) || 1);
    return list.slice((page - 1) * size, page * size);
  }

  // "Ao redor do jogo": as posições perto dos dois times em campo. Perto um do outro (até 4 posições), uma janela de 5
  // com os dois; longe, dois blocos de 3 (cada time no meio) e um tracinho (gap) antes do segundo. Sem os times, o topo.
  function aroundSlice(rows, teamIds = []) {
    const list = rows || [];
    const found = (teamIds || []).map(id => list.findIndex(item => item.teamId === id)).filter(index => index >= 0).sort((a, b) => a - b);
    const block = (center, size) => {
      const start = Math.max(0, Math.min(list.length - size, center - Math.floor(size / 2)));
      return list.slice(start, start + size).map(item => ({ ...item }));
    };
    if (!found.length) return list.slice(0, 5).map(item => ({ ...item }));
    const [a, b = a] = [found[0], found[found.length - 1]];
    if (b - a <= 4) return block(Math.floor((a + b) / 2), 5);
    const second = block(b, 3);
    second[0].gap = true;
    return [...block(a, 3), ...second];
  }

  // Fechar rodada: os jogos encerrados entram na tabela oficial e saem da rodada.
  function closeRound(competition, groupId = 'main') {
    const next = copy(competition);
    const games = (next.round && next.round.games) || [];
    const finished = games.filter(game => (game.groupId || 'main') === groupId && game.status === 'finished');
    if (next.tableMode === 'matches') {
      const matches = next.matches || (next.matches = []);
      const lastRound = matches.reduce((max, item) => groupOf(item) === groupId ? Math.max(max, item.round) : max, 0);
      const done = new Set();
      for (const game of finished) {
        if (games.some(other => other !== game && findFixture([other], game) !== undefined)) continue;
        const fixture = findFixture(matches, game);
        if (fixture === null || !game.homeId || !game.awayId || game.homeId === game.awayId) continue;
        if (fixture) {
          if (fixture.status === 'notPlayed') continue;
          Object.assign(fixture, { status: 'finished', homeScore: number(game.homeScore), awayScore: number(game.awayScore) });
          if (!fixture.eventId && game.eventId) fixture.eventId = String(game.eventId);
          if (!fixture.startAt && game.startAt) fixture.startAt = number(game.startAt);
        } else {
          if (matches.length >= 1000 || !game.id) continue;
          const occupied = new Set(matches.filter(item =>
            [item.homeId, item.awayId].some(id => id === game.homeId || id === game.awayId)).map(item => Number(item.round)));
          let round = Number(game.round);
          if (!round) {
            round = lastRound < 1000 ? lastRound + 1 : 1;
            while (round <= 1000 && occupied.has(round)) round++;
          }
          if (!Number.isInteger(round) || round < 1 || round > 1000 || occupied.has(round)) continue;
          matches.push({ id: game.id, groupId, round, homeId: game.homeId, awayId: game.awayId, startAt: number(game.startAt),
            status: 'finished', homeScore: number(game.homeScore), awayScore: number(game.awayScore),
            source: game.fromFeed ? 'sofascore' : 'manual', eventId: String(game.eventId || '') });
        }
        done.add(game);
      }
      next.round = { ...(next.round || {}), games: games.filter(game => !done.has(game)) };
      return next;
    }
    const rows = ((next.standings || {})[groupId]) || [];
    const summed = withRound(rows.map(item => ({ ...item, w: number(item.w), d: number(item.d), l: number(item.l), gf: number(item.gf), ga: number(item.ga) })), { games: finished }, groupId);
    next.standings = { ...(next.standings || {}), [groupId]: summed };
    next.round = { ...(next.round || {}), games: games.filter(game => !finished.includes(game)) };
    return next;
  }

  // A vaga da transmissão (ex. game_1) pode ser usada em várias partidas. O ID histórico
  // identifica o evento ou o confronto; o hash mantém os IDs dos times dentro do limite de 80 caracteres.
  function broadcastFixtureId(fixture) {
    if (fixture.eventId) return 'transmissao_sofa_' + fixture.eventId;
    const key = JSON.stringify([groupOf(fixture), fixture.homeId, fixture.awayId, fixture.round || 0, fixture.startAt || 0]);
    let hash = 14695981039346656037n;
    for (let i = 0; i < key.length; i++) hash = BigInt.asUintN(64, (hash ^ BigInt(key.charCodeAt(i))) * 1099511628211n);
    return 'transmissao_' + hash.toString(36);
  }

  // Jogo da transmissão na rodada: o jogo ativo, se for desta competição e os dois times forem do Banco e da tabela.
  function broadcastGame(competition, game) {
    if (!competition || !game || !game.match || game.match.catalogCompetitionId !== competition.id) return null;
    const homeId = game.teams && game.teams.home && game.teams.home.catalogTeamId;
    const awayId = game.teams && game.teams.away && game.teams.away.catalogTeamId;
    if (!homeId || !awayId) return null;
    const groups = ((competition.format || {}).groups) || [];
    const keys = groups.length ? groups.map(group => group.id) : ['main'];
    const belongs = key => {
      const rows = tableRows(competition, key);
      return [homeId, awayId].every(id => rows.some(row => row.teamId === id));
    };
    const eligible = keys.filter(belongs);
    const groupId = competition.tableMode === 'matches' && eligible.length !== 1 ? null : eligible[0];
    if (!groupId) return null;
    const period = game.match.period;
    const status = period === 'PRE_GAME' || period === 'WARMUP' ? 'pending' : period === 'FINISHED' ? 'finished' : 'live';
    if (competition.tableMode === 'matches') {
      const round = String(game.match.round || '').trim().match(/^(?:rodada\s+)?(\d+)(?:[ªºa.]?\s*rodada)?$/i);
      const url = String((game.sofascore || {}).url || '');
      const event = url.match(/#id:(\d+)\b/i) || url.match(/[?&](?:id|eventId)=(\d+)\b/i) || url.match(/\/(\d+)\/?(?:[?#].*)?$/);
      const fixture = { groupId, homeId, awayId, homeScore: number(game.match.scoreHome), awayScore: number(game.match.scoreAway), status,
        fromBroadcast: true, round: round ? Number(round[1]) : 0, startAt: number(game.match.startAt), eventId: event ? event[1] : '' };
      return { ...fixture, id: broadcastFixtureId(fixture) };
    }
    return { id: 'broadcast', groupId, homeId, awayId, homeScore: number(game.match.scoreHome), awayScore: number(game.match.scoreAway), status, fromBroadcast: true };
  }

  // Rodada ao vivo: jogos digitados + o da transmissão (o mesmo par digitado à mão é trocado pelo da transmissão).
  // closedGameId: o jogo da transmissão já entrou na tabela oficial ("Fechar rodada") e não conta de novo.
  // Jogos do alimentador (SofaScore): só os com os dois times no Banco, com a chave ligada e ainda não fechados.
  // Mesmo par: transmissão > alimentador > digitado.
  // Tabela oficial ligada (official.enabled): o jogo que a tabela já contou (passou da base, ou sem base) fica fora,
  // inclusive o da transmissão (pelas bases do mesmo jogo na lista do SofaScore).
  function liveRound(competition, games, game, closedGameId = '', feed = null, closedEventIds = [], official = null, forClosing = false) {
    const closed = closedGameId && game && game.id === closedGameId;
    const linked = broadcastGame(competition, game);
    const pair = item => [item.homeId, item.awayId].sort().join('|');
    const closedEvents = new Set((closedEventIds || []).map(String));
    if (competition && competition.tableMode === 'matches') {
      const fed = feed && feed.enabled !== false ? (feed.games || []).filter(item => !item.unknown && item.homeId && item.awayId)
        .map(item => ({ ...item, round: number(item.round || feed.round), fromFeed: true })) : [];
      const twin = linked && findFixture(fed, linked);
      const broadcast = linked && { ...linked, round: linked.round || (twin && twin.round), startAt: linked.startAt || (twin && twin.startAt),
        eventId: linked.eventId || (twin && twin.eventId) || '' };
      if (broadcast) broadcast.id = broadcastFixtureId(broadcast);
      const stored = broadcast && closed && findFixture(competition.matches || [], broadcast);
      const alreadyClosed = broadcast && (closedGameId === broadcast.id || (stored && stored.status === 'finished'));
      const activeFeed = fed.filter(item => item !== twin && !closedEvents.has(String(item.eventId)));
      const sources = broadcast ? [...fed, ...(twin ? [] : [broadcast])] : fed;
      const typed = (games || []).filter(item => findFixture(sources, item) === undefined);
      const combined = [...typed, ...activeFeed, ...(broadcast && !alreadyClosed && twin !== null && !closedEvents.has(String(broadcast.eventId)) ? [broadcast] : [])];
      if (forClosing) {
        const ended = combined.filter(item => item.status === 'finished');
        const closedTypedIds = (games || []).filter(item => {
          const source = findFixture(sources, item);
          return ended.includes(source === twin && twin ? broadcast : source || item);
        }).map(item => item.id);
        return { games: combined, closedTypedIds, ambiguous: (games || []).some(item => item.status === 'finished' && findFixture(sources, item) === null)
          || Boolean(broadcast && !alreadyClosed && broadcast.status === 'finished' && twin === null) };
      }
      return { games: projectedGames(competition, combined) };
    }
    const keys = (((competition || {}).format || {}).groups || []).map(group => group.id);
    const played = id => {
      const row = (keys.length ? keys : ['main']).map(key => (((competition || {}).standings || {})[key] || []).find(item => item.teamId === id)).find(Boolean);
      return row ? number(row.w) + number(row.d) + number(row.l) : null;
    };
    const counted = item => item.homeBase != null && item.awayBase != null && played(item.homeId) !== null && played(item.awayId) !== null
      && played(item.homeId) <= item.homeBase && played(item.awayId) <= item.awayBase;
    const inOfficial = item => Boolean(official && official.enabled) && !counted(item);
    const feedList = feed && feed.enabled !== false && Array.isArray(feed.games) ? feed.games.filter(Boolean) : [];
    const twin = linked && feedList.find(item => item.homeId && item.awayId && pair(item) === pair(linked));
    const broadcast = closed || (twin && inOfficial(twin)) ? null : linked;
    const fed = feedList.length
      ? feedList.filter(item => !item.unknown && item.homeId && item.awayId && !closedEvents.has(String(item.eventId)) && !inOfficial(item))
        .map(item => ({ id: item.id, eventId: item.eventId, groupId: item.groupId || 'main', homeId: item.homeId, awayId: item.awayId, homeScore: number(item.homeScore), awayScore: number(item.awayScore), status: item.status, fromFeed: true }))
      : [];
    // Transmissão fechada: a cópia do SofaScore do mesmo jogo também fica fora.
    const taken = new Set(linked ? [pair(linked)] : []);
    const feedGames = fed.filter(item => !taken.has(pair(item)));
    feedGames.forEach(item => taken.add(pair(item)));
    const typed = (games || []).filter(item => !taken.has(pair(item)));
    return { games: [...typed, ...feedGames, ...(broadcast ? [broadcast] : [])] };
  }

  // Posições dos times do jogo mudaram (a primeira leitura não conta).
  function positionsChanged(previous, next) {
    if (!previous || !next) return false;
    return Object.keys(next).some(id => previous[id] !== undefined && previous[id] !== next[id]);
  }

  // Retrato para a tela: competição (a do jogo se não escolhida), grupo, recorte e páginas (10 na mini, 20 na completa).
  // Ao vivo (request.live): tabela oficial + rodada (liveRounds[competição] + jogo da transmissão), com a diferença.
  // options.detail: cada linha leva também time, E/D, escudo e cores (Modelo Linha); o retrato leva zonas e grupo.
  function tableSnapshot(catalog, request = {}, game = null, liveRounds = {}, options = {}) {
    const competitions = (catalog && catalog.competitions) || [];
    const id = request.competitionId || (game && game.match && game.match.catalogCompetitionId) || '';
    const competition = competitions.find(item => item.id === id);
    if (!competition) return null;
    const groups = ((competition.format || {}).groups) || [];
    // "Todos os grupos": uma página por grupo (cada uma com o seu título), com o mesmo recorte em cada grupo.
    const allGroups = request.groupId === 'all' && groups.length > 0;
    const group = request.groupId === generalGroupId(groups) && groups.length ? { id: request.groupId, name: 'Classificação geral' } : groups.find(item => item.id === request.groupId) || groups[0] || null;
    const live = (liveRounds || {})[competition.id] || {};
    const round = request.live ? liveRound(competition, live.games || [], game, live.closedGameId || '', live.feed || null, live.closedEventIds || [], live.official || null) : null;
    const size = request.kind === 'full' ? 20 : 10;
    const teams = side => game && game.teams && game.teams[side] && game.teams[side].catalogTeamId;
    const pagesOf = rows => {
      let list;
      // Completa com mais de 20 times: páginas iguais (36 = 18 + 18, 24 = 12 + 12), sem uma página quase vazia no fim.
      const pageSize = request.kind === 'full' && rows.length > size ? Math.ceil(rows.length / Math.ceil(rows.length / size)) : size;
      if (request.mode === 'all') list = Array.from({ length: Math.ceil(rows.length / pageSize) }, (_, index) => rows.slice(index * pageSize, (index + 1) * pageSize));
      else if (request.mode === 'top') list = [tableSlice(rows, { mode: 'top', top: Math.min(size, number(request.top) || 4) })];
      // "Ao redor do jogo" é recorte da mini; na completa vale a página inteira.
      else if (request.mode === 'around' && request.kind !== 'full') list = [aroundSlice(rows, [teams('home'), teams('away')].filter(Boolean))];
      else if (request.mode === 'match') list = [tableSlice(rows, { mode: 'teams', teamIds: [teams('home'), teams('away')].filter(Boolean) })];
      else if (request.mode === 'teams') list = [tableSlice(rows, { mode: 'teams', teamIds: request.teamIds || [] }).slice(0, size)];
      else list = [tableSlice(rows, { mode: 'page', page: allGroups ? 1 : request.page || 1, size: pageSize })];
      return list.filter(page => page.length);
    };
    const upper = value => String(value || '').toLocaleUpperCase('pt-BR');
    const titleOf = item => upper(competition.name) + (item ? ` · ${upper(item.name)}` : '') + (request.live ? ' · AO VIVO' : '');
    const parts = (allGroups ? groups : [group]).map(item => ({ group: item, pages: pagesOf(standingsTable(competition, catalog, item ? item.id : 'main', round)) }))
      .filter(part => part.pages.length);
    const pages = parts.flatMap(part => part.pages);
    if (!pages.length) return null;
    const pageTitles = parts.flatMap(part => part.pages.map(() => titleOf(part.group)));
    const teamOf = id => ((catalog && catalog.teams) || []).find(team => team.id === id) || {};
    const hex = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback);
    const extra = item => {
      if (!options.detail) return {};
      const team = teamOf(item.teamId);
      return { teamId: item.teamId, d: item.d, l: item.l, crest: item.crest || team.crest || '', primary: hex(team.primary, '#e33b2f'), secondary: hex(team.secondary, '#111111'), textColor: hex(team.textColor, '#ffffff'), gap: Boolean(item.gap) };
    };
    const highlightTeams = request.highlightTeams !== false;
    const snapshot = {
      kind: request.kind === 'full' ? 'full' : 'mini',
      highlightTeams,
      title: pageTitles[0],
      pageTitles,
      pages: pages.map(list => list.map(item => ({ position: item.position, abbr: item.abbr, name: item.name, p: item.p, j: item.j, w: item.w, sg: item.sg, gf: item.gf, color: item.zone ? item.zone.color : '', guaranteed: item.guaranteed, delta: item.delta, inGame: highlightTeams && Boolean(item.teamId) && [teams('home'), teams('away')].includes(item.teamId), ...extra(item) })))
    };
    if (options.detail) {
      snapshot.zones = (((competition.format || {}).zones) || []).map(zone => ({ name: zone.name, color: zone.color }));
      snapshot.group = group ? upper(group.name) : '';
    }
    return snapshot;
  }

  function liveStandingsTable(competition, catalog, game, groupId = 'main') {
    if (!competition) return [];
    const round = game ? liveRound(competition, [], game) : null;
    return standingsTable(competition, catalog, groupId, round);
  }

  // Competição feita à mão, sem tabela ainda: todos os participantes zerados (sem grupos; com grupos, os times são postos
  // neles no Banco). null = já tem tabela ou não dá para montar sozinho.
  function emptyTable(competition) {
    if (!competition || competition.tableMode === 'matches' || ((competition.format || {}).groups || []).length || !(competition.participantIds || []).length) return null;
    if (Object.values(competition.standings || {}).some(rows => rows.length)) return null;
    return { ...competition, standings: { ...(competition.standings || {}), main: competition.participantIds.map(teamId => ({ teamId, w: 0, d: 0, l: 0, gf: 0, ga: 0 })) } };
  }

  // Faixa de posições que cada time ainda pode terminar no grupo (melhor e pior), com todos os resultados possíveis.
  // Empate em pontos conta contra (o saldo ainda pode virar). Jogos por resultado: força bruta até 8 jogos restantes;
  // acima disso, ou na tabela digitada, só a conta de pontos máximos (mais segura, menos precisa).
  const statusCache = new Map();
  function groupStatus(competition, catalog, groupId, options = {}) {
    const table = standingsTable(competition, catalog, groupId);
    const teams = new Map();
    if (!table.length) return { done: false, teams };
    const format = competition.format || {};
    const win = number((format.points || {}).win ?? 3), draw = number((format.points || {}).draw ?? 1);
    const byMatches = competition.tableMode === 'matches';
    // Tabela digitada sem o Formato novo: não dá para saber quantos jogos faltam.
    if (!byMatches && !format.plan && options.finished !== true) return { done: false, teams };
    const remaining = byMatches ? (competition.matches || []).filter(game => groupOf(game) === groupId && game.status === 'pending'
      && table.some(row => row.teamId === game.homeId) && table.some(row => row.teamId === game.awayId)) : null;
    const legs = Number(options.groupLegs ?? format.plan?.groupLegs) === 2 ? 2 : 1;
    const expected = (table.length - 1) * legs;
    const left = row => byMatches ? remaining.filter(game => game.homeId === row.teamId || game.awayId === row.teamId).length : Math.max(0, expected - row.j);
    // Tabela digitada com mais jogos que o Formato diz: o número de jogos do Formato está errado, não calcula.
    if (!byMatches && options.finished !== true && table.some(row => row.j > expected)) return { done: false, teams };
    const done = byMatches ? remaining.length === 0 && table.every(row => row.j > 0) : (options.finished === true || table.every(row => left(row) === 0 && row.j > 0));
    if (done) {
      table.forEach(row => teams.set(row.teamId, { best: row.position, worst: row.position }));
      return { done: true, teams };
    }
    const range = new Map(table.map(row => [row.teamId, { best: Infinity, worst: 0 }]));
    if (byMatches && remaining.length <= 8) {
      // Resultado guardado por assinatura (pontos + jogos que faltam): as telas recalculam a chave muitas vezes.
      const signature = JSON.stringify([win, draw, table.map(row => [row.teamId, row.p]), remaining.map(game => [game.homeId, game.awayId])]);
      const cached = statusCache.get(signature);
      if (cached) { cached.forEach((value, id) => teams.set(id, value)); return { done: false, teams }; }
      const n = table.length, index = new Map(table.map((row, i) => [row.teamId, i]));
      const base = table.map(row => row.p), pts = new Array(n), best = new Array(n).fill(Infinity), worst = new Array(n).fill(0);
      const pairs = remaining.map(game => [index.get(game.homeId), index.get(game.awayId)]);
      const total = 3 ** pairs.length;
      for (let code = 0; code < total; code++) {
        for (let i = 0; i < n; i++) pts[i] = base[i];
        let rest = code;
        for (const [h, a] of pairs) {
          const outcome = rest % 3; rest = (rest - outcome) / 3;
          if (outcome === 0) pts[h] += win; else if (outcome === 1) pts[a] += win; else { pts[h] += draw; pts[a] += draw; }
        }
        for (let i = 0; i < n; i++) {
          let above = 0, level = 0;
          for (let j = 0; j < n; j++) { if (j === i) continue; if (pts[j] > pts[i]) above++; else if (pts[j] === pts[i]) level++; }
          if (above + 1 < best[i]) best[i] = above + 1;
          if (above + level + 1 > worst[i]) worst[i] = above + level + 1;
        }
      }
      table.forEach((row, i) => range.set(row.teamId, { best: best[i], worst: worst[i] }));
      if (statusCache.size > 300) statusCache.clear();
      statusCache.set(signature, new Map(range));
    } else {
      const max = new Map(table.map(row => [row.teamId, row.p + left(row) * Math.max(win, draw)]));
      table.forEach(row => {
        let above = 0, threat = 0;
        table.forEach(other => {
          if (other.teamId === row.teamId) return;
          if (other.p > max.get(row.teamId)) above++;
          if (max.get(other.teamId) >= row.p) threat++;
        });
        range.set(row.teamId, { best: above + 1, worst: threat + 1 });
      });
    }
    range.forEach((value, id) => teams.set(id, value));
    return { done: false, teams };
  }

  // Selo do grupo: first (1º garantido), in (classificado), third (só pode passar como terceiro), out (fora), open.
  function groupBadge(entry, direct, thirds) {
    if (!entry || !Number.isFinite(entry.best)) return 'open';
    if (entry.worst === 1 && direct >= 1) return 'first';
    if (entry.worst <= direct) return 'in';
    if (entry.best > direct + (thirds > 0 ? 1 : 0)) return 'out';
    if (thirds > 0 && entry.best === direct + 1 && entry.worst === direct + 1) return 'third';
    return 'open';
  }

  window.PlacarStandings = {
    emptyTable, rowsFromMatches, tableRows, generalGroupId, order, TEMPLATES, TIEBREAKERS, applyTemplate, standingsTable, liveStandingsTable, tableSlice, aroundSlice, closeRound, tableSnapshot, broadcastGame, liveRound, positionsChanged, groupStatus, groupBadge };
})();
