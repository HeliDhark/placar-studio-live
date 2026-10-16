(function () {
  'use strict';

  // Lógica pura de aplicar o Banco esportivo a um jogo, sem DOM.
  const { normalizeName } = window.PlacarRules;
  const positionOrder = { GK: 0, DF: 1, MF: 2, FW: 3 };
  const fallbackPositions = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'];

  function list(catalog, name) {
    return catalog && Array.isArray(catalog[name]) ? catalog[name] : [];
  }

  function rosterForTeam(catalog, team) {
    if (!team) return [];
    const explicit = new Set(team.playerIds || []);
    return list(catalog, 'players').filter(player => explicit.has(player.id) || (player.memberships || []).some(item => item.teamId === team.id));
  }

  function coachesForTeam(catalog, team) {
    if (!team) return [];
    const explicit = new Set(team.coachIds || []);
    return list(catalog, 'coaches').filter(coach => explicit.has(coach.id) || (coach.teamIds || []).includes(team.id));
  }

  // O vínculo time↔pessoa fica gravado dos dois lados; estas funções escrevem os dois juntos.
  function findById(catalog, name, id) {
    return list(catalog, name).find(item => item.id === id) || null;
  }

  function setPlayerLink(catalog, teamId, playerId, on) {
    const team = findById(catalog, 'teams', teamId);
    const player = findById(catalog, 'players', playerId);
    if (!team || !player) return;
    const memberships = Array.isArray(player.memberships) ? player.memberships : [];
    const others = (team.playerIds || []).filter(id => id !== playerId);
    if (on) {
      team.playerIds = [...others, playerId];
      if (!memberships.some(item => item.teamId === teamId)) {
        memberships.push({ teamId, number: player.number || '', position: player.position || 'MF', photo: '' });
      }
      player.memberships = memberships;
      return;
    }
    team.playerIds = others;
    team.defaultStarterIds = (team.defaultStarterIds || []).filter(id => id !== playerId);
    player.memberships = memberships.filter(item => item.teamId !== teamId);
  }

  function setCoachLink(catalog, teamId, coachId, on) {
    const team = findById(catalog, 'teams', teamId);
    const coach = findById(catalog, 'coaches', coachId);
    if (!team || !coach) return;
    const coachIds = (team.coachIds || []).filter(id => id !== coachId);
    const teamIds = (coach.teamIds || []).filter(id => id !== teamId);
    team.coachIds = on ? [...coachIds, coachId] : coachIds;
    coach.teamIds = on ? [...teamIds, teamId] : teamIds;
  }

  function linkedCompetitions(catalog, teamId) {
    return list(catalog, 'competitions').filter(item => [...(item.participantIds || []), ...(item.guestIds || [])].includes(teamId));
  }

  function linkCounts(catalog, teamId) {
    const team = findById(catalog, 'teams', teamId);
    return {
      players: rosterForTeam(catalog, team).length,
      coaches: coachesForTeam(catalog, team).length,
      competitions: linkedCompetitions(catalog, teamId).length
    };
  }

  function unlinkTeam(catalog, teamId) {
    const team = findById(catalog, 'teams', teamId);
    const counts = linkCounts(catalog, teamId);
    rosterForTeam(catalog, team).forEach(player => setPlayerLink(catalog, teamId, player.id, false));
    coachesForTeam(catalog, team).forEach(coach => setCoachLink(catalog, teamId, coach.id, false));
    linkedCompetitions(catalog, teamId).forEach(item => {
      item.participantIds = (item.participantIds || []).filter(id => id !== teamId);
      item.guestIds = (item.guestIds || []).filter(id => id !== teamId);
    });
    return counts;
  }

  function playerSnapshot(player, team) {
    const membership = (player.memberships || []).find(item => item.teamId === team.id) || {};
    return {
      catalogPlayerId: player.id,
      number: membership.number || player.number || '',
      name: player.name,
      position: membership.position || player.position || 'MF',
      photo: membership.photo || player.photo || ''
    };
  }

  function applyTeamToGame(catalog, team, side, game) {
    const roster = rosterForTeam(catalog, team);
    const defaultIds = (team.defaultStarterIds || []).filter(id => roster.some(player => player.id === id));
    const orderedIds = [...defaultIds, ...roster.map(player => player.id).filter(id => !defaultIds.includes(id))];
    const chosen = orderedIds.slice(0, 11).map(id => roster.find(player => player.id === id)).filter(Boolean);
    chosen.sort((a, b) => (positionOrder[playerSnapshot(a, team).position] ?? 9) - (positionOrder[playerSnapshot(b, team).position] ?? 9));
    const starters = fallbackPositions.map((position, index) => chosen[index] ? playerSnapshot(chosen[index], team) : { catalogPlayerId: '', number: '', name: '', position, photo: '' });
    const chosenIds = new Set(chosen.map(player => player.id));
    const bench = roster.filter(player => !chosenIds.has(player.id)).map(player => playerSnapshot(player, team));
    const coach = coachesForTeam(catalog, team)[0] || null;
    game.teams[side] = {
      ...game.teams[side], name: team.name, abbr: team.abbr, primary: team.primary, secondary: team.secondary,
      textColor: team.textColor, crest: team.crest, catalogTeamId: team.id, source: 'catalog'
    };
    game.lineups.sourceMode = 'catalog';
    game.lineups.sync = false;
    game.lineups.lastUpdate = Date.now();
    game.lineups.lastStatus = `Elenco carregado do banco esportivo · ${team.name}`;
    game.lineups[side] = {
      formation: team.formation || '4-3-3', coach: coach ? coach.name : '', coachId: coach ? coach.id : '', coachPhoto: coach ? coach.photo || '' : '',
      catalogTeamId: team.id, starters, bench
    };
    game.flashscore.sync[`${side}Team`] = false;
  }

  function applyCompetitionToGame(competition, game) {
    Object.assign(game.match, {
      competition: competition.name, competitionLogo: competition.logo, catalogCompetitionId: competition.id, competitionSource: 'catalog'
    });
    game.flashscore.sync.competition = false;
  }

  function searchTeams(catalog, query, limit = 8) {
    const term = normalizeName(query);
    const teams = list(catalog, 'teams');
    if (!term) return teams.slice(0, limit);
    const rank = team => {
      const name = normalizeName(team.name);
      const abbr = normalizeName(team.abbr);
      if (name.startsWith(term) || abbr.startsWith(term)) return 0;
      if (name.includes(term) || abbr.includes(term)) return 1;
      return -1;
    };
    return teams
      .map(team => ({ team, score: rank(team) }))
      .filter(item => item.score >= 0)
      .sort((a, b) => a.score - b.score)
      .slice(0, limit)
      .map(item => item.team);
  }

  function findUniqueTeamByName(catalog, name) {
    const target = normalizeName(name);
    if (!target) return null;
    const matches = list(catalog, 'teams').filter(team => normalizeName(team.name) === target);
    return matches.length === 1 ? matches[0] : null;
  }

  window.PlacarCatalogApply = {
    rosterForTeam, coachesForTeam, setPlayerLink, setCoachLink, linkCounts, unlinkTeam,
    playerSnapshot, applyTeamToGame, applyCompetitionToGame, searchTeams, findUniqueTeamByName
  };
})();
