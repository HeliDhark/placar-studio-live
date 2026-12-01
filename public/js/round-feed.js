(function () {
  'use strict';

  // Jogos da rodada vindos do SofaScore (regras puras, usadas no servidor e no painel): reconhece os times no Banco
  // pelo ID do SofaScore e, se não houver, pelo nome único (o ID aprendido é gravado depois); separa os desconhecidos.
  const NAME_STOPWORDS = new Set(['fc', 'cf', 'sc', 'ac', 'cd', 'ud', 'rc', 'sd', 'cp', 'ec', 'fk', 'sk', 'afc', 'club', 'clube', 'deportivo']);
  const nameKey = value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(word => word && !NAME_STOPWORDS.has(word)).join(' ');
  const sofascoreId = team => String((team && team.externalIds && team.externalIds.sofascore) || '');

  function matchFeedTeam(catalog, side = {}) {
    const teams = (catalog && Array.isArray(catalog.teams)) ? catalog.teams : [];
    const externalId = String(side.externalId || '');
    if (externalId) {
      const byId = teams.find(team => sofascoreId(team) === externalId);
      if (byId) return { teamId: byId.id, learned: false };
    }
    const key = nameKey(side.name);
    if (!key) return null;
    // Time do Banco com outro ID do SofaScore é outro time (ex.: sub-20 com o mesmo nome).
    const byName = teams.filter(team => !team.baseTeamId && nameKey(team.name) === key && (!sofascoreId(team) || sofascoreId(team) === externalId));
    if (byName.length !== 1) return null;
    return { teamId: byName[0].id, learned: Boolean(externalId) && !sofascoreId(byName[0]) };
  }

  function matchGroupResolver(competition, keys, standings) {
    const members = new Map(keys.map(key => [key, new Set((standings[key] || []).map(row => row.teamId))]));
    const fixtures = (competition.matches || []).filter(game => members.has(game.groupId));
    const byEvent = new Map();
    for (const game of fixtures) {
      const teams = members.get(game.groupId);
      teams.add(game.homeId);
      teams.add(game.awayId);
      if (game.eventId) byEvent.set(String(game.eventId), game);
    }
    return (homeId, awayId, eventId, round) => {
      const linked = byEvent.get(String(eventId));
      if (linked) return linked.homeId === homeId && linked.awayId === awayId ? linked.groupId : '';
      const scheduled = fixtures.filter(game => !game.eventId && Number(game.round) === Number(round)
        && game.homeId === homeId && game.awayId === awayId);
      if (scheduled.length === 1) return scheduled[0].groupId;
      const possible = keys.filter(key => members.get(key).has(homeId) && members.get(key).has(awayId));
      return possible.length === 1 ? possible[0] : '';
    };
  }

  // Inclui o jogo da transmissão: sem os times ligados em Preparar jogo, vale o placar do SofaScore (e os times
  // entram no cadastro); ligados, o placar da transmissão tem prioridade (liveRound).
  // Bases (jogos de cada time na tabela do Banco, para a tabela oficial não contar o jogo duas vezes): "Não começou"
  // acompanha a tabela; depois fica a base de antes (visto pela primeira vez ao vivo: a atual; já encerrado: sem base).
  function buildRoundFeed(catalog, competition, feed, previousGames = []) {
    const result = { games: [], unknownTeams: [], learnedIds: [] };
    if (!feed || !Array.isArray(feed.games)) return result;
    const groups = (competition && competition.format && competition.format.groups) || [];
    const keys = groups.length ? groups.map(group => group.id) : ['main'];
    const standings = (competition && competition.standings) || {};
    const inTable = (key, id) => (standings[key] || []).some(row => row.teamId === id);
    const matchGroup = competition?.tableMode === 'matches' && keys.length > 1 ? matchGroupResolver(competition, keys, standings) : null;
    const played = id => {
      const row = id && keys.map(key => (standings[key] || []).find(item => item.teamId === id)).find(Boolean);
      return row ? (Number(row.w) || 0) + (Number(row.d) || 0) + (Number(row.l) || 0) : null;
    };
    const previous = new Map((previousGames || []).filter(Boolean).map(item => [String(item.eventId), item]));
    const baseOf = (item, side, teamId) => {
      if (!teamId) return null;
      if (item.status === 'pending') return played(teamId);
      const before = previous.get(String(item.eventId));
      if (before && before[side + 'Base'] != null) return before[side + 'Base'];
      return item.status === 'live' ? played(teamId) : null;
    };
    const unknownIds = new Set();
    const learned = new Set();
    feed.games.forEach(item => {
      if (!item || !item.eventId) return;
      const sides = ['home', 'away'].map(side => {
        const data = { externalId: item[`${side}ExternalId`], name: item[`${side}Name`] };
        const match = matchFeedTeam(catalog, data);
        if (match && match.learned && !learned.has(match.teamId)) {
          learned.add(match.teamId);
          result.learnedIds.push({ teamId: match.teamId, sofascore: String(data.externalId) });
        }
        if (!match && !unknownIds.has(String(data.externalId || data.name))) {
          unknownIds.add(String(data.externalId || data.name));
          result.unknownTeams.push({ externalId: String(data.externalId || ''), name: item[`${side}Name`] || '', abbr: item[`${side}Abbr`] || '', colors: item[`${side}Colors`] || null });
        }
        return match ? match.teamId : '';
      });
      const [homeId, awayId] = sides;
      const groupId = matchGroup ? matchGroup(homeId, awayId, item.eventId, item.round || feed.round)
        : (keys.find(key => inTable(key, homeId) && inTable(key, awayId)) || keys[0]);
      result.games.push({
        id: `sofa_${item.eventId}`, eventId: String(item.eventId), groupId, homeId, awayId,
        homeName: item.homeName || '', awayName: item.awayName || '', homeAbbr: item.homeAbbr || '', awayAbbr: item.awayAbbr || '',
        homeScore: item.homeScore || 0, awayScore: item.awayScore || 0, status: item.status, minute: item.minute ?? null, startAt: Number(item.startAt) || 0,
        homePen: item.homePen ?? null, awayPen: item.awayPen ?? null, homeAgg: item.homeAgg ?? null, awayAgg: item.awayAgg ?? null, winner: item.winner || '',
        unknown: !(homeId && awayId && groupId),
        homeBase: baseOf(item, 'home', homeId), awayBase: baseOf(item, 'away', awayId)
      });
    });
    return result;
  }

  // Tabela oficial do SofaScore: linhas dos times reconhecidos, na ordem do SofaScore; os outros vão para o cadastro.
  function preserveTablePoints(rows, previous) {
    const saved = new Map((previous || []).map(row => [row.teamId, row]));
    return rows.map(row => {
      const prior = saved.get(row.teamId);
      return { ...row, ...(prior?.pointsAdjust ? { pointsAdjust: prior.pointsAdjust } : {}),
        ...(prior?.pointsFixed != null ? { pointsFixed: prior.pointsFixed } : {}) };
    });
  }

  function buildOfficialTable(catalog, feed, previous) {
    const result = { rows: [], order: [], unknownTeams: [], learnedIds: [] };
    if (!feed || !Array.isArray(feed.rows)) return result;
    [...feed.rows].sort((a, b) => (a.position || 0) - (b.position || 0)).forEach(row => {
      const match = matchFeedTeam(catalog, { externalId: row.externalId, name: row.name });
      if (!match) {
        result.unknownTeams.push({ externalId: String(row.externalId || ''), name: row.name || '', abbr: row.abbr || '', colors: row.colors || null });
        return;
      }
      if (result.order.includes(match.teamId)) return;
      if (match.learned) result.learnedIds.push({ teamId: match.teamId, sofascore: String(row.externalId) });
      result.order.push(match.teamId);
      result.rows.push({ teamId: match.teamId, w: row.wins || 0, d: row.draws || 0, l: row.losses || 0, gf: row.scoresFor || 0, ga: row.scoresAgainst || 0 });
    });
    result.rows = preserveTablePoints(result.rows, previous);
    return result;
  }

  // Grupos oficiais (Libertadores): cada grupo do SofaScore ("Group A") casa com o grupo do Banco da mesma letra
  // ("Grupo A"); o que falta é criado no fim, com id e nome pela letra.
  const groupLetter = name => {
    const text = String(name || '').trim();
    const match = text.match(/(?:group|grupo)\s+([a-z0-9]+)$/i) || text.match(/\b([A-Z])$/);
    return match ? match[1].toUpperCase() : '';
  };
  function officialGroups(format, feedGroups) {
    const groups = ((format && format.groups) || []).map(group => ({ ...group }));
    const used = new Set(groups.map(group => group.id));
    const ids = (feedGroups || []).map((feedGroup, index) => {
      const letter = groupLetter(feedGroup.name) || String(index + 1);
      const found = groups.find(group => groupLetter(group.name) === letter);
      if (found) return found.id;
      const base = `grupo_${letter.toLowerCase()}`;
      let id = base;
      for (let next = 2; used.has(id); next += 1) id = `${base}_${next}`;
      used.add(id);
      groups.push({ id, name: `Grupo ${letter}` });
      return id;
    });
    return { groups, ids };
  }

  function buildOfficialGroups(catalog, competition, feed) {
    const feedGroups = (feed && feed.groups) || [];
    const { groups, ids } = officialGroups((competition && competition.format) || {}, feedGroups);
    const result = { groups, standings: {}, order: {}, unknownTeams: [], learnedIds: [] };
    feedGroups.forEach((group, index) => {
      const built = buildOfficialTable(catalog, { rows: group.rows || [] }, competition.standings?.[ids[index]]);
      result.standings[ids[index]] = built.rows;
      result.order[ids[index]] = built.order;
      result.unknownTeams.push(...built.unknownTeams);
      result.learnedIds.push(...built.learnedIds);
    });
    return result;
  }

  const api = { preserveTablePoints, matchFeedTeam, matchGroupResolver, buildRoundFeed, buildOfficialTable, officialGroups, buildOfficialGroups, nameKey };
  if (typeof window !== 'undefined') window.PlacarRoundFeed = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
