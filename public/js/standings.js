(function () {
  'use strict';

  // Tabelas de classificação (regras puras, sem DOM): modelos de formato, ordenação com desempate, faixas,
  // recortes para a tela e a rodada ao vivo.
  const TIEBREAKERS = {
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

  // Ordena: pontos, critérios na ordem, ordem manual (empate total), nome.
  function order(rows, competition, groupId) {
    const format = competition.format || {};
    const points = format.points || { win: 3, draw: 1 };
    const keys = (format.tiebreakers || []).filter(key => TIEBREAKERS[key]);
    const manual = ((competition.manualOrder || {})[groupId]) || [];
    const value = (item, key) => key === 'wins' ? item.w : key === 'goalDiff' ? item.gf - item.ga : key === 'goalsFor' ? item.gf : key === 'fewerAgainst' ? -item.ga : -item.l;
    const pointsOf = item => item.w * number(points.win) + item.d * number(points.draw);
    const sameStats = (a, b) => pointsOf(a) === pointsOf(b) && keys.every(key => value(a, key) === value(b, key));
    const manualIndex = item => { const index = manual.indexOf(item.teamId); return index < 0 ? Infinity : index; };
    const sorted = rows.slice().sort((a, b) => {
      if (pointsOf(b) !== pointsOf(a)) return pointsOf(b) - pointsOf(a);
      for (const key of keys) if (value(b, key) !== value(a, key)) return value(b, key) - value(a, key);
      const ma = manualIndex(a);
      const mb = manualIndex(b);
      if (ma !== mb) return ma === Infinity ? 1 : mb === Infinity ? -1 : ma - mb;
      return String(a.name).localeCompare(String(b.name), 'pt-BR');
    });
    return sorted.map((item, index) => ({ ...item, position: index + 1, p: pointsOf(item), tied: sorted.some(other => other !== item && sameStats(other, item)) }));
  }

  function baseRows(competition, catalog, groupId) {
    const teams = new Map(((catalog && catalog.teams) || []).map(team => [team.id, team]));
    return (((competition.standings || {})[groupId]) || []).filter(item => teams.has(item.teamId)).map(item => {
      const team = teams.get(item.teamId);
      return { teamId: item.teamId, name: team.name || '', abbr: team.abbr || '', crest: team.crest || '', w: number(item.w), d: number(item.d), l: number(item.l), gf: number(item.gf), ga: number(item.ga), guaranteedZone: item.guaranteed || '' };
    });
  }

  function standingsTable(competition, catalog, groupId = 'main', round = null) {
    if (!competition) return [];
    const zones = ((competition.format || {}).zones) || [];
    const official = order(baseRows(competition, catalog, groupId), competition, groupId);
    const officialPosition = new Map(official.map(item => [item.teamId, item.position]));
    const rows = round ? order(withRound(baseRows(competition, catalog, groupId), round, groupId), competition, groupId) : official;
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
    const rows = ((next.standings || {})[groupId]) || [];
    const summed = withRound(rows.map(item => ({ teamId: item.teamId, w: number(item.w), d: number(item.d), l: number(item.l), gf: number(item.gf), ga: number(item.ga) })), { games: finished }, groupId);
    next.standings = { ...(next.standings || {}), [groupId]: summed };
    next.round = { ...(next.round || {}), games: games.filter(game => !finished.includes(game)) };
    return next;
  }

  // Jogo da transmissão na rodada: o jogo ativo, se for desta competição e os dois times forem do Banco e da tabela.
  function broadcastGame(competition, game) {
    if (!competition || !game || !game.match || game.match.catalogCompetitionId !== competition.id) return null;
    const homeId = game.teams && game.teams.home && game.teams.home.catalogTeamId;
    const awayId = game.teams && game.teams.away && game.teams.away.catalogTeamId;
    if (!homeId || !awayId) return null;
    const groups = ((competition.format || {}).groups) || [];
    const keys = groups.length ? groups.map(group => group.id) : ['main'];
    const has = (key, id) => (((competition.standings || {})[key]) || []).some(item => item.teamId === id);
    const groupId = keys.find(key => has(key, homeId) && has(key, awayId));
    if (!groupId) return null;
    const period = game.match.period;
    const status = period === 'PRE_GAME' || period === 'WARMUP' ? 'pending' : period === 'FINISHED' ? 'finished' : 'live';
    return { id: 'broadcast', groupId, homeId, awayId, homeScore: number(game.match.scoreHome), awayScore: number(game.match.scoreAway), status, fromBroadcast: true };
  }

  // Rodada ao vivo: jogos digitados + o da transmissão (o mesmo par digitado à mão é trocado pelo da transmissão).
  // closedGameId: o jogo da transmissão já entrou na tabela oficial ("Fechar rodada") e não conta de novo.
  // Jogos do alimentador (SofaScore): só os com os dois times no Banco, com a chave ligada e ainda não fechados.
  // Mesmo par: transmissão > alimentador > digitado.
  // Tabela oficial ligada (official.enabled): o jogo que a tabela já contou (passou da base, ou sem base) fica fora,
  // inclusive o da transmissão (pelas bases do mesmo jogo na lista do SofaScore).
  function liveRound(competition, games, game, closedGameId = '', feed = null, closedEventIds = [], official = null) {
    const closed = closedGameId && game && game.id === closedGameId;
    const linked = broadcastGame(competition, game);
    const pair = item => [item.homeId, item.awayId].sort().join('|');
    const closedEvents = new Set((closedEventIds || []).map(String));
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
    const group = groups.find(item => item.id === request.groupId) || groups[0] || null;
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
    const snapshot = {
      kind: request.kind === 'full' ? 'full' : 'mini',
      title: pageTitles[0],
      pageTitles,
      pages: pages.map(list => list.map(item => ({ position: item.position, abbr: item.abbr, name: item.name, p: item.p, j: item.j, w: item.w, sg: item.sg, gf: item.gf, color: item.zone ? item.zone.color : '', guaranteed: item.guaranteed, delta: item.delta, inGame: Boolean(item.teamId) && [teams('home'), teams('away')].includes(item.teamId), ...extra(item) })))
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
    if (!competition || ((competition.format || {}).groups || []).length || !(competition.participantIds || []).length) return null;
    if (Object.values(competition.standings || {}).some(rows => rows.length)) return null;
    return { ...competition, standings: { ...(competition.standings || {}), main: competition.participantIds.map(teamId => ({ teamId, w: 0, d: 0, l: 0, gf: 0, ga: 0 })) } };
  }

  window.PlacarStandings = {
    emptyTable, TEMPLATES, TIEBREAKERS, applyTemplate, standingsTable, liveStandingsTable, tableSlice, aroundSlice, closeRound, tableSnapshot, broadcastGame, liveRound, positionsChanged };
})();
