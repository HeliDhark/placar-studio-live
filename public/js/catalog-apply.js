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

  // Um clube e uma seleção por categoria.
  const sameSlot = (a, b) => ((a && a.type) === 'national') === ((b && b.type) === 'national') && ((a && a.category) || 'principal') === ((b && b.category) || 'principal');
  function setPlayerLink(catalog, teamId, playerId, on) {
    const team = findById(catalog, 'teams', teamId);
    const player = findById(catalog, 'players', playerId);
    if (!team || !player) return;
    const memberships = Array.isArray(player.memberships) ? player.memberships : [];
    const others = (team.playerIds || []).filter(id => id !== playerId);

    if (on) {
      // Regra PES de Exclusividade, dentro da mesma categoria (o time da Copa do Gols não tira o jogador do clube dele):
      // Se for clube (não national), desvincula de qualquer outro clube anterior.
      // Se for seleção (national), desvincula de qualquer outra seleção anterior.
      const teams = list(catalog, 'teams');
      const conflictMemberships = memberships.filter(m => {
        if (m.teamId === teamId) return false;
        const otherTeam = teams.find(t => t.id === m.teamId);
        return sameSlot(team, otherTeam);
      });

      conflictMemberships.forEach(m => {
        const otherTeam = teams.find(t => t.id === m.teamId);
        if (otherTeam) {
          otherTeam.playerIds = (otherTeam.playerIds || []).filter(id => id !== playerId);
          otherTeam.defaultStarterIds = (otherTeam.defaultStarterIds || []).filter(id => id !== playerId);
        }
      });

      const conflictTeamIds = new Set(conflictMemberships.map(m => m.teamId));
      const filteredMemberships = memberships.filter(m => !conflictTeamIds.has(m.teamId));

      team.playerIds = [...others, playerId];
      if (!filteredMemberships.some(item => item.teamId === teamId)) {
        filteredMemberships.push({ teamId, number: player.number || '', position: player.position || 'MF', photo: '' });
      }
      player.memberships = filteredMemberships;
      return;
    }

    team.playerIds = others;
    team.defaultStarterIds = (team.defaultStarterIds || []).filter(id => id !== playerId);
    player.memberships = memberships.filter(item => item.teamId !== teamId);
  }

  function transferPlayer(catalog, fromTeamId, toTeamId, playerId) {
    if (fromTeamId) {
      setPlayerLink(catalog, fromTeamId, playerId, false);
    }
    if (toTeamId) {
      setPlayerLink(catalog, toTeamId, playerId, true);
    }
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
    return list(catalog, 'competitions').filter(item => (item.participantIds || []).includes(teamId));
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
    });
    return counts;
  }

  // Árvore do Banco: Mundo e Outros são fixos; continentes ficam no Mundo e países no continente.
  const ROOT_PLACES = {
    world: { id: 'world', kind: 'world', name: 'Mundo', parentId: '' },
    other: { id: 'other', kind: 'other', name: 'Outros', parentId: '' }
  };
  const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR');

  function findPlace(catalog, id) {
    return ROOT_PLACES[id] || list(catalog, 'places').find(item => item.id === id) || null;
  }

  function placeChildren(catalog, parentId) {
    return list(catalog, 'places').filter(item => item.parentId === parentId).sort(byName);
  }

  // Caminho do Mundo até o lugar (para o título: Mundo › América do Sul › Brasil).
  function placePath(catalog, id) {
    const path = [];
    let place = findPlace(catalog, id);
    while (place && path.length < 4) {
      path.unshift(place);
      place = place.parentId ? findPlace(catalog, place.parentId) : (place.kind === 'continent' ? ROOT_PLACES.world : null);
    }
    return path;
  }

  function countriesUnder(catalog, placeId) {
    const countries = list(catalog, 'places').filter(item => item.kind === 'country');
    if (placeId === 'world') return countries;
    const place = findPlace(catalog, placeId);
    if (!place) return [];
    if (place.kind === 'continent') return countries.filter(item => item.parentId === place.id);
    return place.kind === 'country' ? [place] : [];
  }

  // Times que uma competição do lugar pode escolher: país → os do país; continente → os dos países dele;
  // Mundo → todos; Outros ou "times de outros lugares" → todos. Tipo e categoria filtram.
  function teamsForPlace(catalog, placeId, { participantType = 'both', category = '', outside = false } = {}) {
    let teams = list(catalog, 'teams');
    if (!outside && placeId !== 'world' && placeId !== 'other') {
      const ids = new Set(countriesUnder(catalog, placeId).map(item => item.id));
      teams = teams.filter(team => ids.has(team.placeId));
    }
    if (participantType && participantType !== 'both') teams = teams.filter(team => (team.type || 'club') === participantType);
    if (category) teams = teams.filter(team => (team.category || 'principal') === category);
    return [...teams].sort(byName);
  }

  // ---- Categorias (as seis fixas e as criadas no Banco) e variantes: outro time com a identidade de um time do Banco
  // (Flamengo Sub-9, Flamengo da Copa do Gols), com elenco próprio. baseTeamId liga a variante ao time de origem.
  const BASE_CATEGORIES = [
    { id: 'principal', name: 'Principal' }, { id: 'feminino', name: 'Feminino' }, { id: 'sub-23', name: 'Sub-23' },
    { id: 'sub-20', name: 'Sub-20' }, { id: 'sub-17', name: 'Sub-17' }, { id: 'sub-15', name: 'Sub-15' }
  ];
  const categories = catalog => [...BASE_CATEGORIES, ...list(catalog, 'categories')];
  const categoryName = (catalog, id) => (categories(catalog).find(item => item.id === id) || BASE_CATEGORIES[0]).name;
  const isVariant = team => Boolean(team && team.baseTeamId);
  const teamLabel = (catalog, team) => (!team ? '' : (team.category || 'principal') === 'principal' ? team.name || '' : `${team.name} · ${categoryName(catalog, team.category)}`);
  // Todas as versões de um time: a de origem primeiro, depois as variantes.
  function teamFamily(catalog, team) {
    const baseId = (team && (team.baseTeamId || team.id)) || '';
    return list(catalog, 'teams').filter(item => item.id === baseId || item.baseTeamId === baseId).sort((a, b) => Number(isVariant(a)) - Number(isVariant(b)) || teamLabel(catalog, a).localeCompare(teamLabel(catalog, b), 'pt-BR'));
  }
  const variantOf = (catalog, team, categoryId) => teamFamily(catalog, team).find(item => (item.category || 'principal') === categoryId) || null;
  // Cria (ou devolve) a versão do time numa categoria: mesma identidade; elenco vazio, ou o mesmo se pedir.
  function createVariant(catalog, teamId, categoryId, { roster = false } = {}) {
    const source = list(catalog, 'teams').find(item => item.id === teamId);
    if (!source || !categories(catalog).some(item => item.id === categoryId)) return null;
    const found = variantOf(catalog, source, categoryId);
    if (found) return found;
    const base = list(catalog, 'teams').find(item => item.id === source.baseTeamId) || source;
    const variant = {
      ...JSON.parse(JSON.stringify(base)), id: uniqueId(catalog, 'teams', `${base.id}_${categoryId}`), category: categoryId, baseTeamId: base.id,
      externalIds: { sofascore: '' }, externalId: '', sourceProvider: '', sourceUrl: '', importedAt: 0, playerIds: [], defaultStarterIds: [], coachIds: []
    };
    catalog.teams.push(variant);
    if (roster) {
      rosterForTeam(catalog, base).forEach(player => {
        const link = (player.memberships || []).find(item => item.teamId === base.id) || {};
        setPlayerLink(catalog, variant.id, player.id, true);
        const mine = (player.memberships || []).find(item => item.teamId === variant.id);
        if (mine) Object.assign(mine, { number: link.number || '', position: link.position || player.position, photo: link.photo || '' });
      });
      variant.defaultStarterIds = [...(base.defaultStarterIds || [])];
      coachesForTeam(catalog, base).forEach(coach => setCoachLink(catalog, variant.id, coach.id, true));
    }
    return variant;
  }
  // Identidade (nome, sigla, escudo, cores, trilha) de novo igual à do time de origem.
  function refreshVariant(catalog, teamId) {
    const team = list(catalog, 'teams').find(item => item.id === teamId);
    const base = team && list(catalog, 'teams').find(item => item.id === team.baseTeamId);
    if (!base) return null;
    ['name', 'abbr', 'city', 'placeId', 'type', 'crest', 'primary', 'secondary', 'textColor', 'flagShield', 'flagPosition', 'flagPositionX', 'goalTrack'].forEach(key => { if (base[key] === undefined) delete team[key]; else team[key] = JSON.parse(JSON.stringify(base[key])); });
    return team;
  }
  // Texto digitado (ou escolhido na lista) → time: "Flamengo · Sub-9" é a variante; "Flamengo" é o principal.
  function typedTeam(catalog, value) {
    const wanted = String(value || '').trim().toLocaleLowerCase('pt-BR');
    if (!wanted) return null;
    const teams = list(catalog, 'teams');
    return teams.find(team => teamLabel(catalog, team).toLocaleLowerCase('pt-BR') === wanted)
      || teams.find(team => !isVariant(team) && String(team.name || '').toLocaleLowerCase('pt-BR') === wanted)
      || teams.find(team => String(team.name || '').toLocaleLowerCase('pt-BR') === wanted) || null;
  }
  // Competição de uma categoria: troca os participantes pela versão deles nessa categoria (cria as que faltam), também nos
  // grupos, na tabela e no mata-mata já montados.
  function useCategoryTeams(catalog, competition, categoryId) {
    const map = new Map();
    let created = 0;
    (competition.participantIds || []).forEach(id => {
      const team = list(catalog, 'teams').find(item => item.id === id);
      if (!team || (team.category || 'principal') === categoryId) return;
      const before = list(catalog, 'teams').length;
      const variant = createVariant(catalog, id, categoryId);
      if (!variant) return;
      created += list(catalog, 'teams').length - before;
      map.set(id, variant.id);
    });
    const swap = value => (typeof value === 'string' ? map.get(value) || value : Array.isArray(value) ? value.map(swap) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, swap(item)])) : value);
    const next = swap(competition);
    next.participantIds = [...new Set(next.participantIds || [])];
    return { competition: next, created, changed: map.size };
  }

  // ---- Jogadores em campo (3 a 11) ----
  const SIDE_FORMATIONS = { 3: '1-1', 4: '2-1', 5: '2-2', 6: '2-2-1', 7: '3-2-1', 8: '3-3-1', 9: '3-3-2', 10: '4-3-2', 11: '4-3-3' };
  const playersPerSide = value => { const number = Math.round(Number(value)); return Number.isFinite(number) && number >= 3 && number <= 11 ? number : 11; };
  function sideFormation(formation, count) {
    const numbers = /^\d(-\d){1,4}$/.test(String(formation || '').trim()) ? String(formation).trim().split('-').map(Number) : [];
    return numbers.reduce((sum, item) => sum + item, 0) === count - 1 ? String(formation).trim() : SIDE_FORMATIONS[count];
  }

  function competitionsForPlace(catalog, placeId) {
    return list(catalog, 'competitions').filter(item => (item.placeId || 'other') === placeId).sort(byName);
  }

  // Lugar só pode ser excluído vazio (sem países, times e competições).
  function placeUsage(catalog, placeId) {
    return {
      children: placeChildren(catalog, placeId).length,
      teams: list(catalog, 'teams').filter(team => team.placeId === placeId).length,
      competitions: competitionsForPlace(catalog, placeId).length
    };
  }

  function playerSnapshot(player, team) {
    const membership = (player.memberships || []).find(item => item.teamId === team.id) || {};
    return {
      catalogPlayerId: player.id,
      number: membership.number || player.number || '',
      name: player.name,
      position: membership.position || player.position || 'MF',
      photo: membership.photo || player.photo || '',
      captain: Boolean(player.captain || membership.captain),
      yellowCards: Math.max(0, Math.min(3, parseInt(player.yellowCards !== undefined ? player.yellowCards : membership.yellowCards, 10) || 0))
    };
  }

  function applyTeamToGame(catalog, team, side, game) {
    const roster = rosterForTeam(catalog, team);
    const defaultIds = (team.defaultStarterIds || []).filter(id => roster.some(player => player.id === id));
    const orderedIds = [...defaultIds, ...roster.map(player => player.id).filter(id => !defaultIds.includes(id))];
    const perSide = playersPerSide(game.match && game.match.playersPerSide);
    const chosen = orderedIds.slice(0, perSide).map(id => roster.find(player => player.id === id)).filter(Boolean);
    chosen.sort((a, b) => (positionOrder[playerSnapshot(a, team).position] ?? 9) - (positionOrder[playerSnapshot(b, team).position] ?? 9));
    const starters = fallbackPositions.map((position, index) => chosen[index] ? playerSnapshot(chosen[index], team) : { catalogPlayerId: '', number: '', name: '', position, photo: '', captain: false, yellowCards: 0 });
    const benchMax = benchMaxOf(game.lineups[side] && game.lineups[side].benchMax);
    const bench = catalogBench(catalog, team, chosen.map(player => player.id), benchMax);
    const coach = coachesForTeam(catalog, team)[0] || null;
    game.teams[side] = {
      ...game.teams[side], name: team.name, abbr: team.abbr, primary: team.primary, secondary: team.secondary,
      textColor: team.textColor, crest: team.crest, city: team.city || '', catalogTeamId: team.id, source: 'catalog'
    };
    game.lineups.lastUpdate = Date.now();
    game.lineups.lastStatus = `Elenco carregado do banco esportivo · ${team.name}`;
    game.lineups[side] = {
      source: 'catalog', formation: sideFormation(team.formation || '4-3-3', perSide), coach: coach ? coach.name : '', coachId: coach ? coach.id : '', coachPhoto: coach ? coach.photo || '' : '',
      catalogTeamId: team.id, starters, bench, benchMax, rosterIds: roster.map(player => player.id)
    };
    if (game.sofascore && game.sofascore.sync) game.sofascore.sync[`${side}Team`] = false;
  }

  function resizeLineupTeam(team, count) {
    if (!team || typeof team !== 'object') return team;
    const perSide = playersPerSide(count);
    const currentStarters = Array.isArray(team.starters) ? team.starters : [];
    const currentBench = Array.isArray(team.bench) ? team.bench : [];
    const extra = currentStarters
      .slice(perSide)
      .filter(player => player && String(player.name || '').trim())
      .map(player => ({ ...player, captain: false }));
    const starters = currentStarters.map((player, index) => (
      index < perSide
        ? player
        : { catalogPlayerId: '', number: '', name: '', position: (player && player.position) || 'MF', photo: '', captain: false, yellowCards: 0 }
    ));
    const seenIds = new Set(extra.map(player => player.catalogPlayerId).filter(Boolean));
    const keptBench = currentBench.filter(player => !player || !player.catalogPlayerId || !seenIds.has(player.catalogPlayerId));
    const bench = extra.length ? [...extra, ...keptBench].slice(0, 24) : currentBench;
    const benchMax = extra.length ? Math.min(24, Math.max(benchMaxOf(team.benchMax), bench.length)) : benchMaxOf(team.benchMax);
    return {
      ...team,
      starters,
      bench,
      benchMax,
      formation: sideFormation(team.formation, perSide)
    };
  }

  function resizeLineups(lineups, count) {
    if (!lineups || typeof lineups !== 'object') return lineups;
    const perSide = playersPerSide(count);
    const next = { ...lineups };
    ['home', 'away'].forEach(side => {
      if (next[side]) next[side] = resizeLineupTeam(next[side], perSide);
    });
    return next;
  }

  function applyCompetitionToGame(competition, game) {
    const perSide = playersPerSide(competition.playersPerSide);
    const halves = Number(competition.halves) === 1 ? 1 : 2;
    const halfMinutes = Number(competition.halfMinutes) >= 1 && Number(competition.halfMinutes) <= 60 ? Math.floor(Number(competition.halfMinutes)) : 45;
    const extraMinutes = Number(competition.extraMinutes) >= 1 && Number(competition.extraMinutes) <= 60 ? Math.floor(Number(competition.extraMinutes)) : 15;
    const tiebreakMode = ['none', 'penalties', 'extra_penalties', 'extra'].includes(competition.tiebreakMode) ? competition.tiebreakMode : '';
    Object.assign(game.match, {
      competition: competition.name, competitionLogo: competition.logo, catalogCompetitionId: competition.id, competitionSource: 'catalog', playersPerSide: perSide,
      halves, halfMinutes, extraMinutes, tiebreakMode
    });
    if (game.lineups) game.lineups = resizeLineups(game.lineups, perSide);
    if (game.sofascore && game.sofascore.sync) game.sofascore.sync.competition = false;
  }

  function searchTeams(catalog, query, limit = 8) {
    const term = normalizeName(query);
    const teams = list(catalog, 'teams');
    if (!term) return teams.slice(0, limit);
    const rank = team => {
      const name = normalizeName(teamLabel(catalog, team));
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
    // Variantes têm o mesmo nome: vale o time de origem.
    const same = list(catalog, 'teams').filter(team => normalizeName(team.name) === target);
    const matches = same.length > 1 ? same.filter(team => !isVariant(team)) : same;
    return matches.length === 1 ? matches[0] : null;
  }

  function findTeamMatch(catalog, criteria = {}) {
    const teams = list(catalog, 'teams');
    if (!teams.length) return null;
    const { id, sofascoreId, name } = criteria;
    if (id) {
      const byId = teams.find(t => t.id === id);
      if (byId) return byId;
    }
    if (sofascoreId) {
      const bySofa = teams.find(t =>
        t.externalIds && String(t.externalIds.sofascore || '').toLowerCase() === String(sofascoreId).toLowerCase()
      );
      if (bySofa) return bySofa;
    }
    if (name) {
      const byName = findUniqueTeamByName(catalog, name);
      if (byName) return byName;
    }
    return null;
  }

  function saveTeamFromGame(catalog, game, side) {
    if (!catalog || !game || !['home', 'away'].includes(side)) return null;
    if (!Array.isArray(catalog.teams)) catalog.teams = [];
    if (!Array.isArray(catalog.players)) catalog.players = [];
    if (!Array.isArray(catalog.coaches)) catalog.coaches = [];

    const teamData = (game.teams && game.teams[side]) || {};
    const lineup = (game.lineups && game.lineups[side]) || {};
    const sofascore = game.sofascore || {};
    const sofascoreId = String(sofascore[`${side}ExternalId`] || (teamData.externalIds && teamData.externalIds.sofascore) || '').trim();
    const teamName = String(teamData.name || '').trim();

    if (!teamName) throw new Error('O time precisa de um nome para ser salvo no Banco.');

    const existingTeam = findTeamMatch(catalog, {
      id: teamData.catalogTeamId || lineup.catalogTeamId,
      sofascoreId,
      name: teamName
    });

    const isUpdate = Boolean(existingTeam);
    const now = Date.now();
    let team = existingTeam;

    if (!team) {
      team = {
        id: `team_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        name: teamName,
        abbr: String(teamData.abbr || teamName.slice(0, 3)).trim().toUpperCase(),
        type: 'club',
        placeId: 'other',
        category: 'principal',
        crest: teamData.crest || '',
        primary: teamData.primary || '#e33b2f',
        secondary: teamData.secondary || '#111111',
        textColor: teamData.textColor || '#ffffff',
        formation: lineup.formation || '4-3-3',
        playerIds: [],
        defaultStarterIds: [],
        coachIds: [],
        sourceProvider: 'sofascore',
        externalId: sofascoreId,
        externalIds: { sofascore: sofascoreId },
        importedAt: now
      };
      catalog.teams.push(team);
    } else {
      if (!team.externalIds) team.externalIds = {};
      if (sofascoreId && !team.externalIds.sofascore) team.externalIds.sofascore = sofascoreId;
      if (sofascoreId && !team.externalId) team.externalId = sofascoreId;
      if (teamData.crest && (!team.crest || team.crest.startsWith('http'))) team.crest = teamData.crest;
      if (teamData.abbr && (!team.abbr || team.abbr === 'CAS' || team.abbr === 'FOR')) team.abbr = teamData.abbr;
      if (lineup.formation) team.formation = lineup.formation;
      team.importedAt = now;
    }

    // Processar Técnico
    const coachName = String(lineup.coach || '').trim();
    if (coachName) {
      let coach = catalog.coaches.find(c =>
        (lineup.coachId && c.id === lineup.coachId) ||
        (lineup.coachExternalId && c.externalId === lineup.coachExternalId) ||
        normalizeName(c.name) === normalizeName(coachName)
      );
      if (!coach) {
        coach = {
          id: `coach_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          name: coachName,
          nationalityCountryId: '',
          photo: lineup.coachPhoto || '',
          teamIds: [team.id],
          sourceProvider: 'sofascore',
          externalId: lineup.coachExternalId || '',
          importedAt: now
        };
        catalog.coaches.push(coach);
      } else {
        if (!Array.isArray(coach.teamIds)) coach.teamIds = [];
        if (!coach.teamIds.includes(team.id)) coach.teamIds.push(team.id);
        if (lineup.coachPhoto && !coach.photo) coach.photo = lineup.coachPhoto;
        if (lineup.coachExternalId && !coach.externalId) coach.externalId = lineup.coachExternalId;
      }
      if (!Array.isArray(team.coachIds)) team.coachIds = [];
      if (!team.coachIds.includes(coach.id)) team.coachIds.push(coach.id);
    }

    // Processar Jogadores
    const incomingPlayers = [
      ...(Array.isArray(lineup.starters) ? lineup.starters.map(p => ({ ...p, isStarter: true })) : []),
      ...(Array.isArray(lineup.bench) ? lineup.bench.map(p => ({ ...p, isStarter: false })) : [])
    ].filter(p => p && String(p.name || '').trim());

    if (!Array.isArray(team.playerIds)) team.playerIds = [];
    // Titulares padrão = os titulares deste jogo (sem escalação, ficam os de antes).
    const defaultStarters = new Set(incomingPlayers.some(p => p.isStarter) ? [] : team.defaultStarterIds || []);

    for (const item of incomingPlayers) {
      const pName = String(item.name || '').trim();
      const pNumber = String(item.number || '').trim();
      const pPosition = String(item.position || 'MF').trim().toUpperCase();
      const pPhoto = String(item.photo || '').trim();
      const pExtId = String(item.externalId || '').trim();

      let player = catalog.players.find(p =>
        (item.catalogPlayerId && p.id === item.catalogPlayerId) ||
        (pExtId && p.externalId === pExtId) ||
        normalizeName(p.name) === normalizeName(pName)
      );

      if (!player) {
        player = {
          id: `player_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          name: pName,
          nationalityCountryId: '',
          number: pNumber,
          position: pPosition,
          photo: pPhoto,
          sourceProvider: 'sofascore',
          externalId: pExtId,
          importedAt: now,
          memberships: [{
            teamId: team.id,
            number: pNumber,
            position: pPosition,
            photo: pPhoto
          }]
        };
        catalog.players.push(player);
      } else {
        if (!Array.isArray(player.memberships)) player.memberships = [];
        const mIdx = player.memberships.findIndex(m => m.teamId === team.id);
        if (mIdx >= 0) {
          player.memberships[mIdx] = {
            ...player.memberships[mIdx],
            number: pNumber || player.memberships[mIdx].number || player.number,
            position: pPosition || player.memberships[mIdx].position || player.position,
            photo: player.memberships[mIdx].photo || pPhoto || player.photo
          };
        } else {
          player.memberships.push({
            teamId: team.id,
            number: pNumber || player.number,
            position: pPosition || player.position,
            photo: pPhoto || player.photo
          });
        }
        if (pExtId && !player.externalId) player.externalId = pExtId;
        if (pPhoto && !player.photo) player.photo = pPhoto;
        // Achado pelo cadastro ou pelo ID do SofaScore: o nome corrigido no jogo vale também no Banco.
        if ((item.catalogPlayerId && player.id === item.catalogPlayerId) || (pExtId && player.externalId === pExtId)) player.name = pName;
      }

      if (!team.playerIds.includes(player.id)) team.playerIds.push(player.id);
      if (item.isStarter) defaultStarters.add(player.id);
    }

    team.defaultStarterIds = [...defaultStarters].slice(0, 11);

    game.teams[side].catalogTeamId = team.id;
    if (game.lineups && game.lineups[side]) {
      game.lineups[side].catalogTeamId = team.id;
    }

    return {
      team,
      isUpdate,
      playerCount: team.playerIds.length
    };
  }

  // Jogos da rodada e tabela oficial do SofaScore: cadastra os times que faltam (sem duplicar, com ID, sigla, cores e escudo pelo
  // proxy de imagens) como participantes da competição; numa liga sem grupos, entram na tabela com zero.
  function teamsFromRoundFeed(catalog, competitionId, unknownTeams = []) {
    const next = JSON.parse(JSON.stringify(catalog || {}));
    next.teams = Array.isArray(next.teams) ? next.teams : [];
    const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? value.toLowerCase() : '');
    const usedIds = new Set(next.teams.map(team => team.id));
    const ids = [];
    const target = (next.competitions || []).find(item => item.id === competitionId);
    const targetPlace = target && findPlace(next, target.placeId);
    const homePlaceId = targetPlace && targetPlace.kind === 'country' ? targetPlace.id : 'other';
    (unknownTeams || []).forEach((item, index) => {
      if (!item || !item.name) return;
      const externalId = String(item.externalId || '');
      let team = findTeamMatch(next, { sofascoreId: externalId, name: item.name });
      if (!team) {
        const colors = item.colors || {};
        let id = `team_sofa_${externalId || Date.now().toString(36) + index}`;
        while (usedIds.has(id)) id += '_';
        usedIds.add(id);
        team = {
          id, type: 'club', name: item.name, abbr: String(item.abbr || item.name.slice(0, 3)).toUpperCase().slice(0, 8),
          crest: externalId ? `/api/image-proxy?url=${encodeURIComponent(`https://img.sofascore.com/api/v1/team/${externalId}/image`)}` : '',
          primary: hex(colors.primary) || '#e33b2f', secondary: hex(colors.secondary) || '#111111', textColor: hex(colors.text) || '#ffffff',
          category: 'principal', placeId: homePlaceId, playerIds: [], externalIds: { sofascore: externalId }
        };
        next.teams.push(team);
      }
      if (!team.externalIds) team.externalIds = { sofascore: '' };
      if (!team.externalIds.sofascore && externalId) team.externalIds.sofascore = externalId;
      ids.push(team.id);
    });
    const competition = (next.competitions || []).find(item => item.id === competitionId);
    if (competition) {
      const participants = new Set(competition.participantIds || []);
      ids.forEach(id => participants.add(id));
      competition.participantIds = [...participants];
      const groups = (competition.format && competition.format.groups) || [];
      if (!groups.length) {
        if (!competition.standings) competition.standings = {};
        const rows = competition.standings.main || (competition.standings.main = []);
        ids.forEach(id => { if (!rows.some(row => row.teamId === id)) rows.push({ teamId: id, w: 0, d: 0, l: 0, gf: 0, ga: 0 }); });
      }
    }
    return next;
  }

  // Importar pelo link: país pelo código do SofaScore (o que falta nasce no continente indicado), time sem duplicar
  // (ID do SofaScore em qualquer lugar; nome só no mesmo país), elenco com transferência e técnico.
  const uniqueId = (catalog, name, wanted) => {
    let id = wanted;
    while (list(catalog, name).some(item => item.id === id)) id += '_';
    return id;
  };

  function continentOf(catalog, placeId) {
    const place = findPlace(catalog, placeId);
    if (!place) return '';
    return place.kind === 'continent' ? place.id : place.kind === 'country' ? place.parentId || '' : '';
  }

  function findOrCreateCountry(catalog, country, continentId) {
    if (!country || (!country.code && !country.name)) return null;
    if (!Array.isArray(catalog.places)) catalog.places = [];
    const key = normalizeName(country.name);
    let place = catalog.places.find(item => item.kind === 'country' && ((country.code && item.code === country.code) || (key && normalizeName(item.name) === key)));
    if (!place) {
      place = { id: uniqueId(catalog, 'places', `place_${(country.code || key || 'pais').toLowerCase().replace(/[^a-z0-9]+/g, '_')}`), kind: 'country', name: country.name || country.code, flag: '', code: country.code || '', parentId: continentId || '' };
      catalog.places.push(place);
    } else if (country.code && !place.code) place.code = country.code;
    return place;
  }

  function upsertImportedTeam(catalog, data, placeId) {
    if (!Array.isArray(catalog.teams)) catalog.teams = [];
    if (!Array.isArray(catalog.players)) catalog.players = [];
    if (!Array.isArray(catalog.coaches)) catalog.coaches = [];
    const key = normalizeName(data.name);
    const sofascore = item => String((item.externalIds || {}).sofascore || '');
    let team = catalog.teams.find(item => data.externalId && sofascore(item) === data.externalId)
      || catalog.teams.find(item => !item.baseTeamId && item.placeId === placeId && normalizeName(item.name) === key && (!sofascore(item) || sofascore(item) === data.externalId));
    const hex = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback);
    const crest = sofaPhoto('team', data.externalId);
    let created = false;
    if (!team) {
      created = true;
      team = {
        id: uniqueId(catalog, 'teams', `team_sofa_${data.externalId || Date.now().toString(36)}`), type: data.national ? 'national' : 'club',
        name: data.name, abbr: data.abbr || data.name.slice(0, 3).toUpperCase(), placeId, category: data.category || 'principal', crest,
        primary: hex(data.colors && data.colors.primary, '#e33b2f'), secondary: hex(data.colors && data.colors.secondary, '#111111'), textColor: hex(data.colors && data.colors.text, '#ffffff'),
        formation: '4-3-3', playerIds: [], defaultStarterIds: [], coachIds: [], sourceProvider: 'sofascore', sourceUrl: '', externalId: data.externalId || '',
        importedAt: Date.now(), externalIds: { sofascore: data.externalId || '' }
      };
      catalog.teams.push(team);
    } else {
      if (!team.externalIds) team.externalIds = {};
      if (data.externalId && !team.externalIds.sofascore) team.externalIds.sofascore = data.externalId;
      if (!team.crest) team.crest = crest;
      if (!team.abbr && data.abbr) team.abbr = data.abbr;
      team.importedAt = Date.now();
    }
    applyVenue(team, data.venue);
    const roster = rosterForTeam(catalog, team);
    (data.players || []).forEach(item => {
      let player = catalog.players.find(value => item.externalId && String(value.externalId || '') === item.externalId)
        || roster.find(value => normalizeName(value.name) === normalizeName(item.name));
      if (!player) {
        player = { id: uniqueId(catalog, 'players', `player_sofa_${item.externalId}`), name: item.name, nationalityCountryId: '', number: item.number || '', position: item.position || 'MF', photo: sofaPhoto('player', item.externalId), sourceProvider: 'sofascore', sourceUrl: '', externalId: item.externalId || '', importedAt: Date.now(), memberships: [] };
        catalog.players.push(player);
      } else if (item.externalId && !player.externalId) player.externalId = item.externalId;
      if (!player.photo && player.externalId) player.photo = sofaPhoto('player', player.externalId);
      setPlayerLink(catalog, team.id, player.id, true);
      const link = (player.memberships || []).find(value => value.teamId === team.id);
      if (link) Object.assign(link, { number: item.number || link.number || '', position: item.position || link.position || 'MF' });
    });
    // Reimportar troca o elenco: sai quem veio do SofaScore e não está mais na lista (os cadastrados à mão ficam).
    // Sem lista de jogadores (página sem elenco), não mexe.
    const incoming = new Set((data.players || []).map(item => String(item.externalId || '')).filter(Boolean));
    if (incoming.size) {
      const gone = rosterForTeam(catalog, team).filter(player => player.externalId && player.sourceProvider === 'sofascore' && !incoming.has(String(player.externalId)));
      removeFromRoster(catalog, team.id, gone.map(player => player.id));
    }
    if (data.coach && data.coach.name) {
      let coach = catalog.coaches.find(value => (data.coach.externalId && String(value.externalId || '') === data.coach.externalId) || normalizeName(value.name) === normalizeName(data.coach.name));
      if (!coach) {
        coach = { id: uniqueId(catalog, 'coaches', `coach_sofa_${data.coach.externalId || Date.now().toString(36)}`), name: data.coach.name, nationalityCountryId: '', photo: sofaPhoto('manager', data.coach.externalId), teamIds: [], sourceProvider: 'sofascore', sourceUrl: '', externalId: data.coach.externalId || '', importedAt: Date.now() };
        catalog.coaches.push(coach);
      }
      if (!coach.photo && coach.externalId) coach.photo = sofaPhoto('manager', coach.externalId);
      coachesForTeam(catalog, team).filter(value => value.id !== coach.id).forEach(value => setCoachLink(catalog, team.id, value.id, false));
      setCoachLink(catalog, team.id, coach.id, true);
    }
    return { team, created };
  }

  // Importar time (no país escolhido; em Outros, vai para o país dele).
  function importTeam(catalog, data, placeId) {
    const next = JSON.parse(JSON.stringify(catalog || {}));
    const place = findPlace(next, placeId);
    const home = place && place.kind === 'country' ? place : findOrCreateCountry(next, data.country, '');
    const { team } = upsertImportedTeam(next, data, home ? home.id : 'other');
    return { catalog: next, teamId: team.id };
  }

  // Importar times da competição: cada time no país dele (o que falta nasce no continente da competição);
  // participantes = importados + os incluídos à mão (sem ID do SofaScore); tabela única recebe a classificação.
  function importCompetition(catalog, competitionId, data) {
    const next = JSON.parse(JSON.stringify(catalog || {}));
    const competition = list(next, 'competitions').find(item => item.id === competitionId);
    if (!competition) return { catalog: next, summary: { teams: 0, created: 0, players: 0 } };
    const continentId = continentOf(next, competition.placeId);
    const ids = [];
    let created = 0;
    let players = 0;
    (data.teams || []).forEach(item => {
      const home = findOrCreateCountry(next, item.country, continentId);
      const result = upsertImportedTeam(next, item, home ? home.id : (findPlace(next, competition.placeId) || {}).kind === 'country' ? competition.placeId : 'other');
      ids.push(result.team.id);
      if (result.created) created += 1;
      players += (item.players || []).length;
    });
    const manual = (competition.participantIds || []).filter(id => {
      const team = list(next, 'teams').find(item => item.id === id);
      return team && !String((team.externalIds || {}).sofascore || '');
    });
    competition.participantIds = [...new Set([...ids, ...manual])];
    competition.externalIds = { ...(competition.externalIds || {}), sofascore: data.externalId || '' };
    const groups = (competition.format && competition.format.groups) || [];
    const bySofascore = new Map(list(next, 'teams').map(team => [String((team.externalIds || {}).sofascore || ''), team.id]));
    const fill = (key, feedRows) => {
      const rows = [...feedRows].sort((a, b) => a.position - b.position).filter(row => bySofascore.has(String(row.externalId)))
        .map(row => ({ teamId: bySofascore.get(String(row.externalId)), w: row.wins || 0, d: row.draws || 0, l: row.losses || 0, gf: row.scoresFor || 0, ga: row.scoresAgainst || 0 }));
      competition.standings = { ...(competition.standings || {}), [key]: window.PlacarRoundFeed?.preserveTablePoints(rows, competition.standings?.[key]) || rows };
      competition.manualOrder = { ...(competition.manualOrder || {}), [key]: rows.map(row => row.teamId) };
    };
    if (!groups.length && (data.standings || []).length) fill('main', data.standings);
    // Competição com grupos no SofaScore: grupos casados pela letra (os que faltam são criados), cada um com a tabela.
    if ((data.groups || []).length > 1 && window.PlacarRoundFeed) {
      const placed = window.PlacarRoundFeed.officialGroups(competition.format || {}, data.groups);
      competition.format = { ...(competition.format || {}), groups: placed.groups };
      data.groups.forEach((group, index) => fill(placed.ids[index], group.rows || []));
    }
    return { catalog: next, summary: { teams: ids.length, created, players } };
  }

  // Botão "Importar chave": os times da chave que faltam nascem sem elenco (nome, sigla, cores, escudo e ID) no país
  // do jogo (criado no continente da competição) ou, sem país, no país da competição; todos viram participantes.
  function addCupTeams(catalog, competitionId, cup) {
    const next = JSON.parse(JSON.stringify(catalog || {}));
    const competition = list(next, 'competitions').find(item => item.id === competitionId);
    if (!competition) return { catalog: next, created: 0 };
    const continentId = continentOf(next, competition.placeId);
    const own = findPlace(next, competition.placeId);
    const fallback = own && own.kind === 'country' ? own.id : 'other';
    const seen = new Set();
    const ids = [];
    let created = 0;
    ((cup && cup.phases) || []).forEach(phase => phase.ties.forEach(tie => [tie.home, tie.away].forEach(team => {
      if (!team || !team.externalId || seen.has(team.externalId)) return;
      seen.add(team.externalId);
      const home = team.country && (team.country.code || team.country.name) ? findOrCreateCountry(next, team.country, continentId) : null;
      const result = upsertImportedTeam(next, { ...team, players: [] }, home ? home.id : fallback);
      ids.push(result.team.id);
      if (result.created) created += 1;
    })));
    competition.participantIds = [...new Set([...(competition.participantIds || []), ...ids])];
    return { catalog: next, created };
  }

  // Limpar elenco: lista por número (sem número no fim), marcações rápidas e a remoção do time; quem fica sem time
  // nenhum sai do Banco.
  const rosterNumber = (player, teamId) => String(((player.memberships || []).find(item => item.teamId === teamId) || {}).number || player.number || '').trim();

  function cleanRosterList(catalog, team) {
    return rosterForTeam(catalog, team).map(player => ({ id: player.id, name: player.name, number: rosterNumber(player, team.id), position: player.position || 'MF' }))
      .sort((a, b) => (a.number === '') - (b.number === '') || (Number(a.number) || 0) - (Number(b.number) || 0) || byName(a, b));
  }

  // Máximo de reservas do jogo (escolhido no passo Escalação): 0 a 24, começa em 12.
  function benchMaxOf(value) {
    const number = parseInt(value, 10);
    return Number.isInteger(number) && number >= 0 && number <= 24 ? number : 12;
  }

  // Reservas vindos do Banco: o elenco sem os titulares, por número (sem número no fim), até o máximo.
  // ---- Jogador Roblox (pelo nick; sem nacionalidade) ----
  const isRoblox = player => Boolean(player && player.sourceProvider === 'roblox');
  // Busca de pessoa: pelo nome, pelo nick, e "roblox" traz todos os do Roblox.
  function matchesPerson(person, query) {
    const term = normalizeName(query);
    if (!term) return true;
    if (normalizeName(person.name).includes(term)) return true;
    return isRoblox(person) && (normalizeName(person.nick).includes(term) || 'roblox'.startsWith(term));
  }
  // Cria ou atualiza os encontrados: a foto nova entra; nome e número mexidos à mão ficam. teamId: põe no elenco.
  function upsertRoblox(catalog, results, { display = false, teamId = '' } = {}) {
    if (!Array.isArray(catalog.players)) catalog.players = [];
    const out = { created: 0, updated: 0, ids: [] };
    (results || []).filter(item => item && item.found && item.id).forEach(item => {
      let player = catalog.players.find(entry => isRoblox(entry) && entry.externalId === String(item.id));
      if (player) {
        player.nick = item.nick;
        if (item.photo) player.photo = item.photo;
        out.updated += 1;
      } else {
        player = {
          id: uniqueId(catalog, 'players', `player_roblox_${item.id}`), name: display ? item.displayName || item.nick : item.nick, nick: item.nick, nationalityCountryId: '', number: '', position: 'MF',
          photo: item.photo || '', sourceProvider: 'roblox', externalId: String(item.id), sourceUrl: `https://www.roblox.com/users/${item.id}/profile`, importedAt: Date.now(), memberships: []
        };
        catalog.players.push(player);
        out.created += 1;
      }
      if (teamId) setPlayerLink(catalog, teamId, player.id, true);
      out.ids.push(player.id);
    });
    return out;
  }

  // Nome digitado na escalação → jogador do Banco: o do elenco do time; senão o único com esse nome no Banco.
  function playerByName(catalog, team, name) {
    const key = normalizeName(name);
    if (!key) return null;
    const inTeam = rosterForTeam(catalog, team).filter(player => normalizeName(player.name) === key);
    if (inTeam.length === 1) return inTeam[0];
    const all = list(catalog, 'players').filter(player => normalizeName(player.name) === key);
    return !inTeam.length && all.length === 1 ? all[0] : null;
  }
  // Jogador da escalação com o nome mudado: ligado ao Banco (foto, número e setor dele) ou solto, sem a foto do anterior.
  function linkLineupPlayer(catalog, team, player, name) {
    const found = playerByName(catalog, team, name);
    if (found && found.id === player.catalogPlayerId) return { ...player, name };
    if (!found) return { ...player, name, catalogPlayerId: '', externalId: '', photo: '' };
    const data = playerSnapshot(found, team || { id: '' });
    return { ...player, name: found.name, catalogPlayerId: found.id, externalId: '', number: data.number || player.number || '', photo: data.photo || '' };
  }
  // Atualizar do Banco sem refazer a escalação: foto, nome e número de quem está ligado e o elenco novo nos reservas.
  function refreshLineup(catalog, team, lineup) {
    const roster = rosterForTeam(catalog, team);
    const byId = new Map(roster.map(player => [player.id, player]));
    const update = player => {
      if (!player || !player.name) return player;
      const found = byId.get(player.catalogPlayerId) || (!player.catalogPlayerId ? playerByName(catalog, team, player.name) : null);
      if (!found) return player;
      const data = playerSnapshot(found, team);
      return { ...player, catalogPlayerId: found.id, name: found.name, number: data.number || player.number || '', photo: data.photo || player.photo || '' };
    };
    const starters = (lineup.starters || []).map(update);
    const bench = (lineup.bench || []).map(update);
    const used = new Set([...starters, ...bench, ...(lineup.subbedOff || [])].map(player => player && player.catalogPlayerId).filter(Boolean));
    // Só entra quem chegou ao elenco depois que ele foi carregado (os que você deixou de fora continuam de fora). Escalação
    // antiga, sem essa lista: os mais novos do Banco, até o máximo de reservas.
    const known = Array.isArray(lineup.rosterIds) && lineup.rosterIds.length ? new Set(lineup.rosterIds) : null;
    const unused = roster.filter(player => !used.has(player.id));
    const added = (known ? unused.filter(player => !known.has(player.id)) : unused.slice().reverse().slice(0, Math.max(0, benchMaxOf(lineup.benchMax) - bench.length))).map(player => playerSnapshot(player, team));
    const room = Math.max(0, 24 - bench.length);
    const full = [...bench, ...added.slice(0, room)];
    return { lineup: { ...lineup, starters, bench: full, benchMax: Math.max(benchMaxOf(lineup.benchMax), full.length), rosterIds: roster.map(player => player.id) }, added: Math.min(added.length, room), left: Math.max(0, added.length - room) };
  }
  // Troca dois lugares da escalação (titular com reserva, ou dois da mesma lista). No campo vale o setor do lugar.
  function swapLineup(lineup, from, to) {
    const next = JSON.parse(JSON.stringify(lineup));
    const a = next[from.list] && next[from.list][from.index];
    const b = next[to.list] && next[to.list][to.index];
    if (!a || !b || (from.list === to.list && from.index === to.index)) return null;
    const put = (slot, list, player, old) => {
      const named = Boolean(player.name);
      next[list][slot] = list === 'starters' ? { ...player, position: old.position || player.position || 'MF' } : { ...player, captain: false, position: player.position === 'GK' ? 'GK' : named ? player.position || '' : '' };
    };
    put(from.index, from.list, b, a);
    put(to.index, to.list, a, b);
    // Reserva que ficou sem ninguém sai da lista.
    next.bench = next.bench.filter(player => player && player.name);
    return next;
  }

  function catalogBench(catalog, team, starterIds, max) {
    const starters = new Set(starterIds || []);
    const byId = new Map(rosterForTeam(catalog, team).map(player => [player.id, player]));
    return cleanRosterList(catalog, team).filter(row => !starters.has(row.id)).slice(0, benchMaxOf(max)).map(row => playerSnapshot(byId.get(row.id), team));
  }

  function cleanRosterMarks(catalog, team, rule) {
    const rows = cleanRosterList(catalog, team);
    if (rule === 'noNumber') return rows.filter(row => !row.number).map(row => row.id);
    const seen = new Set();
    const key = row => (/^\d+$/.test(row.number) ? String(Number(row.number)) : row.number);
    return rows.filter(row => row.number && (seen.has(key(row)) || !seen.add(key(row)))).map(row => row.id);
  }

  function removeFromRoster(catalog, teamId, playerIds) {
    const ids = new Set(playerIds);
    ids.forEach(id => setPlayerLink(catalog, teamId, id, false));
    const linked = new Set(list(catalog, 'teams').flatMap(team => team.playerIds || []));
    catalog.players = list(catalog, 'players').filter(player => !ids.has(player.id) || (player.memberships || []).length || linked.has(player.id));
  }

  function cleanRoster(catalog, teamId, playerIds) {
    const next = JSON.parse(JSON.stringify(catalog || {}));
    removeFromRoster(next, teamId, playerIds);
    return next;
  }

  // Foto pelo SofaScore: o endereço sai do ID e passa pelo proxy de imagens (como o escudo).
  function sofaPhoto(kind, externalId) {
    return externalId ? `/api/image-proxy?url=${encodeURIComponent(`https://img.sofascore.com/api/v1/${kind}/${externalId}/image`)}` : '';
  }

  // Buscar fotos: quem do time tem ID do SofaScore e está sem foto ganha a foto (a posta à mão fica).
  function fillSofaPhotos(catalog, teamId) {
    const next = JSON.parse(JSON.stringify(catalog || {}));
    const team = list(next, 'teams').find(item => item.id === teamId);
    let count = 0;
    if (!team) return { catalog: next, count };
    rosterForTeam(next, team).filter(player => !player.photo && player.externalId).forEach(player => { player.photo = sofaPhoto('player', player.externalId); count += 1; });
    coachesForTeam(next, team).filter(coach => !coach.photo && coach.externalId).forEach(coach => { coach.photo = sofaPhoto('manager', coach.externalId); count += 1; });
    return { catalog: next, count };
  }

  // Estádio e cidade do clube vindos do SofaScore. No Brasil a cidade ganha o estado ("São Paulo - SP"), como no
  // exemplo do campo Cidade do Banco. Não troca o que já foi preenchido à mão (a não ser com overwrite).
  const BR_CITY_UF = new Map([
    ['Rio Branco', 'AC'], ['Maceió', 'AL'], ['Arapiraca', 'AL'], ['Macapá', 'AP'], ['Manaus', 'AM'], ['Salvador', 'BA'],
    ['Feira de Santana', 'BA'], ['Vitória da Conquista', 'BA'], ['Juazeiro', 'BA'], ['Jacuípe', 'BA'], ['Fortaleza', 'CE'], ['Juazeiro do Norte', 'CE'],
    ['Sobral', 'CE'], ['Crato', 'CE'], ['Horizonte', 'CE'], ['Maracanaú', 'CE'], ['Brasília', 'DF'], ['Gama', 'DF'],
    ['Taguatinga', 'DF'], ['Vitória', 'ES'], ['Cariacica', 'ES'], ['Serra', 'ES'], ['Vila Velha', 'ES'], ['Linhares', 'ES'],
    ['Goiânia', 'GO'], ['Anápolis', 'GO'], ['Aparecida de Goiânia', 'GO'], ['Itumbiara', 'GO'], ['São Luís', 'MA'], ['Imperatriz', 'MA'],
    ['Cuiabá', 'MT'], ['Rondonópolis', 'MT'], ['Sinop', 'MT'], ['Várzea Grande', 'MT'], ['Campo Grande', 'MS'], ['Dourados', 'MS'],
    ['Belo Horizonte', 'MG'], ['Uberlândia', 'MG'], ['Juiz de Fora', 'MG'], ['Ipatinga', 'MG'], ['Sete Lagoas', 'MG'], ['Varginha', 'MG'],
    ['Patos de Minas', 'MG'], ['Uberaba', 'MG'], ['Montes Claros', 'MG'], ['Pouso Alegre', 'MG'], ['Itabirito', 'MG'], ['Betim', 'MG'],
    ['Contagem', 'MG'], ['Nova Lima', 'MG'], ['Tombos', 'MG'], ['Governador Valadares', 'MG'], ['Teófilo Otoni', 'MG'], ['Pará de Minas', 'MG'],
    ['Divinópolis', 'MG'], ['Belém', 'PA'], ['Castanhal', 'PA'], ['Paragominas', 'PA'], ['Santarém', 'PA'], ['Marabá', 'PA'],
    ['João Pessoa', 'PB'], ['Campina Grande', 'PB'], ['Sousa', 'PB'], ['Patos', 'PB'], ['Curitiba', 'PR'], ['Londrina', 'PR'],
    ['Maringá', 'PR'], ['Cascavel', 'PR'], ['Ponta Grossa', 'PR'], ['Foz do Iguaçu', 'PR'], ['Toledo', 'PR'], ['Paranaguá', 'PR'],
    ['Cianorte', 'PR'], ['Recife', 'PE'], ['Caruaru', 'PE'], ['Petrolina', 'PE'], ['Jaboatão dos Guararapes', 'PE'], ['Olinda', 'PE'],
    ['Salgueiro', 'PE'], ['Afogados da Ingazeira', 'PE'], ['Teresina', 'PI'], ['Parnaíba', 'PI'], ['Altos', 'PI'], ['Piripiri', 'PI'],
    ['Rio de Janeiro', 'RJ'], ['Volta Redonda', 'RJ'], ['Macaé', 'RJ'], ['Niterói', 'RJ'], ['Nova Iguaçu', 'RJ'], ['Campos dos Goytacazes', 'RJ'],
    ['Bangu', 'RJ'], ['Duque de Caxias', 'RJ'], ['São Gonçalo', 'RJ'], ['Resende', 'RJ'], ['Saquarema', 'RJ'], ['Cabo Frio', 'RJ'],
    ['Petrópolis', 'RJ'], ['Itaboraí', 'RJ'], ['Mesquita', 'RJ'], ['Natal', 'RN'], ['Mossoró', 'RN'], ['Porto Alegre', 'RS'],
    ['Caxias do Sul', 'RS'], ['Pelotas', 'RS'], ['Novo Hamburgo', 'RS'], ['Passo Fundo', 'RS'], ['Erechim', 'RS'], ['Bento Gonçalves', 'RS'],
    ['Lajeado', 'RS'], ['Santa Cruz do Sul', 'RS'], ['Santa Maria', 'RS'], ['Ijuí', 'RS'], ['Rio Grande', 'RS'], ['São Leopoldo', 'RS'],
    ['Canoas', 'RS'], ['Guaíba', 'RS'], ['Santo Ângelo', 'RS'], ['Porto Velho', 'RO'], ['Ji-Paraná', 'RO'], ['Vilhena', 'RO'],
    ['Boa Vista', 'RR'], ['Florianópolis', 'SC'], ['Chapecó', 'SC'], ['Criciúma', 'SC'], ['Joinville', 'SC'], ['Blumenau', 'SC'],
    ['Itajaí', 'SC'], ['Brusque', 'SC'], ['Tubarão', 'SC'], ['Lages', 'SC'], ['Concórdia', 'SC'], ['Jaraguá do Sul', 'SC'],
    ['Camboriú', 'SC'], ['Balneário Camboriú', 'SC'], ['São José', 'SC'], ['São Paulo', 'SP'], ['Santos', 'SP'], ['Campinas', 'SP'],
    ['Bragança Paulista', 'SP'], ['Ribeirão Preto', 'SP'], ['Mirassol', 'SP'], ['Novo Horizonte', 'SP'], ['Araraquara', 'SP'], ['Sorocaba', 'SP'],
    ['Itu', 'SP'], ['Barueri', 'SP'], ['Jundiaí', 'SP'], ['Osasco', 'SP'], ['Guarulhos', 'SP'], ['Santo André', 'SP'],
    ['São Bernardo do Campo', 'SP'], ['São Caetano do Sul', 'SP'], ['Presidente Prudente', 'SP'], ['Bauru', 'SP'], ['São José dos Campos', 'SP'], ['Piracicaba', 'SP'],
    ['Limeira', 'SP'], ['Americana', 'SP'], ['Botucatu', 'SP'], ['Franca', 'SP'], ['Rio Claro', 'SP'], ['Taubaté', 'SP'],
    ['São José do Rio Preto', 'SP'], ['Votuporanga', 'SP'], ['Itaquaquecetuba', 'SP'], ['Mogi Mirim', 'SP'], ['Mogi das Cruzes', 'SP'], ['Capivari', 'SP'],
    ['Ituano', 'SP'], ['Lençóis Paulista', 'SP'], ['Marília', 'SP'], ['Araçatuba', 'SP'], ['Catanduva', 'SP'], ['Penápolis', 'SP'],
    ['Olímpia', 'SP'], ['Sertãozinho', 'SP'], ['Ferraz de Vasconcelos', 'SP'], ['Santana de Parnaíba', 'SP'], ['Cotia', 'SP'], ['Tanabi', 'SP'],
    ['Itapira', 'SP'], ['Santa Bárbara d\'Oeste', 'SP'], ['Monte Azul Paulista', 'SP'], ['Paulínia', 'SP'], ['Diadema', 'SP'], ['Leme', 'SP'],
    ['São Carlos', 'SP'], ['Jaú', 'SP'], ['Assis', 'SP'], ['Ourinhos', 'SP'], ['Aracaju', 'SE'], ['Itabaiana', 'SE'],
    ['Lagarto', 'SE'], ['Palmas', 'TO'], ['Araguaína', 'TO'], ['Gurupi', 'TO']
  ].map(([city, uf]) => [normalizeName(city), [city, uf]]));
  function cityWithState(city, country) {
    const name = String(city || '').replace(/\s+/g, ' ').trim();
    if (!name || /\s-\s[A-Z]{2}$/.test(name)) return name;
    const brazil = !country || /^(brazil|brasil)$/i.test(String(country).trim());
    // O SofaScore às vezes manda sem acento ("Sao Paulo"): vale o nome da tabela.
    const known = brazil ? BR_CITY_UF.get(normalizeName(name)) : null;
    return known ? `${known[0]} - ${known[1]}` : name;
  }
  function applyVenue(team, venue, overwrite = false) {
    if (!team || !venue) return false;
    let changed = false;
    const stadium = String(venue.stadium || '').trim().slice(0, 60);
    const city = cityWithState(venue.city, venue.country).slice(0, 60);
    if (stadium && (overwrite || !team.stadium) && team.stadium !== stadium) { team.stadium = stadium; changed = true; }
    if (city && (overwrite || !team.city) && team.city !== city) { team.city = city; changed = true; }
    return changed;
  }
  // Resultado do pedido "venues" do alimentador: [{ id (SofaScore), stadium, city, country }].
  function applyVenues(catalog, venues, overwrite = false) {
    const next = JSON.parse(JSON.stringify(catalog || {}));
    const byId = new Map((venues || []).map(item => [String(item.id), item]));
    let changed = 0;
    list(next, 'teams').forEach(team => {
      const venue = byId.get(String((team.externalIds || {}).sofascore || team.externalId || ''));
      if (venue && applyVenue(team, venue, overwrite)) changed += 1;
    });
    return { catalog: next, changed };
  }

  window.PlacarCatalogApply = {
    isRoblox, matchesPerson, upsertRoblox, playerByName, linkLineupPlayer, refreshLineup, swapLineup, sameSlot, BASE_CATEGORIES, categories, categoryName, isVariant, teamLabel, teamFamily, variantOf, createVariant, refreshVariant, typedTeam, useCategoryTeams, playersPerSide, sideFormation, resizeLineupTeam, resizeLineups,
    sofaPhoto, fillSofaPhotos, benchMaxOf, catalogBench,
    cleanRosterList, cleanRosterMarks, cleanRoster,
    rosterForTeam, coachesForTeam, setPlayerLink, transferPlayer, setCoachLink, linkCounts, unlinkTeam,
    findPlace, placeChildren, placePath, countriesUnder, teamsForPlace, competitionsForPlace, placeUsage, importTeam, importCompetition,
    playerSnapshot, applyTeamToGame, applyCompetitionToGame, searchTeams, findUniqueTeamByName,
    findTeamMatch, saveTeamFromGame, teamsFromRoundFeed, addCupTeams, cityWithState, applyVenue, applyVenues
  };
})();
