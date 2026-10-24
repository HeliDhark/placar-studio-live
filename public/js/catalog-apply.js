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
    const isNational = team.type === 'national';
    const memberships = Array.isArray(player.memberships) ? player.memberships : [];
    const others = (team.playerIds || []).filter(id => id !== playerId);

    if (on) {
      // Regra PES de Exclusividade:
      // Se for clube (não national), desvincula de qualquer outro clube anterior.
      // Se for seleção (national), desvincula de qualquer outra seleção anterior.
      const teams = list(catalog, 'teams');
      const conflictMemberships = memberships.filter(m => {
        if (m.teamId === teamId) return false;
        const otherTeam = teams.find(t => t.id === m.teamId);
        const otherIsNational = Boolean(otherTeam && otherTeam.type === 'national');
        return isNational ? otherIsNational : !otherIsNational;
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

  function countriesInScope(catalog, organizerType, organizerId) {
    if (!catalog || !organizerType || !organizerId) return [];
    const countries = list(catalog, 'countries');
    if (organizerType === 'country') {
      return countries.filter(c => c.id === organizerId);
    }
    if (organizerType === 'federation') {
      const federation = findById(catalog, 'federations', organizerId);
      if (!federation || !federation.countryId) return [];
      return countries.filter(c => c.id === federation.countryId);
    }
    if (organizerType === 'organization') {
      const organization = findById(catalog, 'organizations', organizerId);
      if (!organization) return [];
      if (organization.kind !== 'confederation') {
        return countries;
      }
      return countries.filter(c => {
        const hasExplicitConfed = Array.isArray(c.confederationIds) && c.confederationIds.includes(organization.id);
        const matchesContinent = Boolean(organization.continentId && c.continentId === organization.continentId);
        return hasExplicitConfed || matchesContinent;
      });
    }
    return [];
  }

  function eligibleTeamsForScope(catalog, { organizerType, organizerId, participantType = 'club' } = {}) {
    if (!catalog) return [];
    let teams = list(catalog, 'teams');
    if (participantType && participantType !== 'both') {
      teams = teams.filter(team => team.type === participantType);
    }
    if (!organizerType || !organizerId) {
      return teams;
    }

    if (organizerType === 'country') {
      return teams.filter(team => team.countryId === organizerId);
    }

    if (organizerType === 'federation') {
      const federation = findById(catalog, 'federations', organizerId);
      if (!federation) return [];
      return teams.filter(team => team.countryId === federation.countryId);
    }

    if (organizerType === 'organization') {
      const organization = findById(catalog, 'organizations', organizerId);
      if (!organization) return [];
      if (organization.kind === 'confederation') {
        const matchedCountries = countriesInScope(catalog, 'organization', organizerId);
        const countryIds = new Set(matchedCountries.map(c => c.id));
        return teams.filter(team => countryIds.has(team.countryId));
      }
      return teams;
    }

    return teams;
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
    const chosen = orderedIds.slice(0, 11).map(id => roster.find(player => player.id === id)).filter(Boolean);
    chosen.sort((a, b) => (positionOrder[playerSnapshot(a, team).position] ?? 9) - (positionOrder[playerSnapshot(b, team).position] ?? 9));
    const starters = fallbackPositions.map((position, index) => chosen[index] ? playerSnapshot(chosen[index], team) : { catalogPlayerId: '', number: '', name: '', position, photo: '', captain: false, yellowCards: 0 });
    const chosenIds = new Set(chosen.map(player => player.id));
    const bench = roster.filter(player => !chosenIds.has(player.id)).map(player => playerSnapshot(player, team));
    const coach = coachesForTeam(catalog, team)[0] || null;
    game.teams[side] = {
      ...game.teams[side], name: team.name, abbr: team.abbr, primary: team.primary, secondary: team.secondary,
      textColor: team.textColor, crest: team.crest, catalogTeamId: team.id, source: 'catalog'
    };
    game.lineups.lastUpdate = Date.now();
    game.lineups.lastStatus = `Elenco carregado do banco esportivo · ${team.name}`;
    game.lineups[side] = {
      source: 'catalog', formation: team.formation || '4-3-3', coach: coach ? coach.name : '', coachId: coach ? coach.id : '', coachPhoto: coach ? coach.photo || '' : '',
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

  function findTeamMatch(catalog, criteria = {}) {
    const teams = list(catalog, 'teams');
    if (!teams.length) return null;
    const { id, flashscoreId, sofascoreId, name } = criteria;
    if (id) {
      const byId = teams.find(t => t.id === id);
      if (byId) return byId;
    }
    if (flashscoreId) {
      const byFs = teams.find(t =>
        (t.externalIds && String(t.externalIds.flashscore || '').toLowerCase() === String(flashscoreId).toLowerCase()) ||
        (t.sourceProvider === 'flashscore' && String(t.externalId || '').toLowerCase() === String(flashscoreId).toLowerCase()) ||
        String(t.externalId || '').toLowerCase() === String(flashscoreId).toLowerCase()
      );
      if (byFs) return byFs;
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
    const flashscore = game.flashscore || {};
    const flashscoreId = String(flashscore[`${side}ExternalId`] || teamData.externalId || (teamData.externalIds && teamData.externalIds.flashscore) || '').trim();
    const sofascoreId = String((teamData.externalIds && teamData.externalIds.sofascore) || '').trim();
    const teamName = String(teamData.name || '').trim();

    if (!teamName) throw new Error('O time precisa de um nome para ser salvo no Banco.');

    const existingTeam = findTeamMatch(catalog, {
      id: teamData.catalogTeamId || lineup.catalogTeamId,
      flashscoreId,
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
        countryId: '',
        federationId: '',
        category: 'principal',
        crest: teamData.crest || '',
        primary: teamData.primary || '#e33b2f',
        secondary: teamData.secondary || '#111111',
        textColor: teamData.textColor || '#ffffff',
        formation: lineup.formation || '4-3-3',
        playerIds: [],
        defaultStarterIds: [],
        coachIds: [],
        sourceProvider: 'flashscore',
        externalId: flashscoreId,
        externalIds: {
          flashscore: flashscoreId,
          sofascore: sofascoreId,
          scores365: ''
        },
        importedAt: now
      };
      catalog.teams.push(team);
    } else {
      if (!team.externalIds) team.externalIds = {};
      if (flashscoreId) team.externalIds.flashscore = flashscoreId;
      if (sofascoreId) team.externalIds.sofascore = sofascoreId;
      if (flashscoreId && !team.externalId) team.externalId = flashscoreId;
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
          sourceProvider: 'flashscore',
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
    const defaultStarters = new Set(team.defaultStarterIds || []);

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
          sourceProvider: 'flashscore',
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

  function integrateCompetitionImport(catalog, importedData, options = {}) {
    if (!catalog || !importedData) return null;
    if (!Array.isArray(catalog.teams)) catalog.teams = [];
    if (!Array.isArray(catalog.countries)) catalog.countries = [];
    if (!Array.isArray(catalog.competitions)) catalog.competitions = [];

    const countryName = String(importedData.country || '').trim();
    const normCountry = normalizeName(countryName);

    // 1. Resolução do País / Organizador no escopo PES
    let organizerType = 'country';
    let organizerId = '';
    let matchedCountry = catalog.countries.find(c => {
      const cNorm = normalizeName(c.name);
      return cNorm === normCountry || c.id === `country_${normCountry}` || c.id === normCountry;
    });

    if (!matchedCountry && normCountry) {
      const aliases = {
        brasil: 'country_bra', brazil: 'country_bra',
        espanha: 'country_esp', spain: 'country_esp',
        inglaterra: 'country_eng', england: 'country_eng',
        argentina: 'country_arg', uruguai: 'country_uru', uruguay: 'country_uru',
        italia: 'country_ita', italy: 'country_ita',
        alemanha: 'country_ger', germany: 'country_ger',
        franca: 'country_fra', france: 'country_fra',
        portugal: 'country_por'
      };
      if (aliases[normCountry]) {
        matchedCountry = catalog.countries.find(c => c.id === aliases[normCountry]);
      }
    }

    let matchedOrg = null;
    if (!matchedCountry && Array.isArray(catalog.organizations)) {
      matchedOrg = catalog.organizations.find(o => {
        const oNorm = normalizeName(o.name);
        return oNorm === normCountry || o.id === `org_${normCountry}` || o.id === normCountry;
      });
      if (!matchedOrg && Array.isArray(catalog.continents)) {
        const matchedCont = catalog.continents.find(cont => normalizeName(cont.name) === normCountry);
        if (matchedCont) {
          matchedOrg = catalog.organizations.find(o => o.continentId === matchedCont.id && o.kind === 'confederation');
        }
      }
    }

    if (matchedCountry) {
      organizerType = 'country';
      organizerId = matchedCountry.id;
    } else if (matchedOrg) {
      organizerType = 'organization';
      organizerId = matchedOrg.id;
    } else if (countryName) {
      const cId = `country_${normCountry.slice(0, 3) || Date.now().toString(36)}`;
      matchedCountry = { id: cId, name: countryName, continentId: 'cont_sa', confederationIds: [] };
      catalog.countries.push(matchedCountry);
      organizerType = 'country';
      organizerId = cId;
    }

    const federation = organizerType === 'country' && Array.isArray(catalog.federations)
      ? catalog.federations.find(f => f.countryId === organizerId)
      : null;

    // 2. Processa cada clube das tabelas importadas
    const rawTables = importedData.tables || {};
    const participantIds = new Set();
    const standings = {};
    let createdTeamsCount = 0;
    let updatedTeamsCount = 0;

    for (const [groupKey, rows] of Object.entries(rawTables)) {
      if (!Array.isArray(rows)) continue;
      const groupStandings = [];

      for (const r of rows) {
        if (!r.name) continue;
        const normTeamName = normalizeName(r.name);

        let team = catalog.teams.find(t => (r.externalId && t.externalId === r.externalId) || normalizeName(t.name) === normTeamName);

        if (!team) {
          const slug = normTeamName.replace(/[^a-z0-9]/g, '').slice(0, 8);
          const ext = r.externalId ? `_${r.externalId}` : `_${Date.now().toString(36)}`;
          const teamId = `team_${slug}${ext}`;
          const abbr = (r.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 3) || 'TIM').toUpperCase();

          team = {
            id: teamId,
            name: r.name,
            abbr,
            type: 'club',
            crest: r.crest || '',
            externalId: r.externalId || '',
            countryId: organizerType === 'country' ? organizerId : '',
            federationId: federation ? federation.id : '',
            playerIds: [],
            defaultStarterIds: [],
            colors: { dark: '#111111', light: '#ffffff' }
          };
          catalog.teams.push(team);
          createdTeamsCount += 1;
        } else {
          if (!team.crest && r.crest) team.crest = r.crest;
          if (!team.externalId && r.externalId) team.externalId = r.externalId;
          if (!team.countryId && organizerType === 'country') team.countryId = organizerId;
          if (!team.federationId && federation) team.federationId = federation.id;
          updatedTeamsCount += 1;
        }

        participantIds.add(team.id);
        groupStandings.push({
          teamId: team.id,
          w: Math.max(0, Math.floor(Number(r.w) || 0)),
          d: Math.max(0, Math.floor(Number(r.d) || 0)),
          l: Math.max(0, Math.floor(Number(r.l) || 0)),
          gf: Math.max(0, Math.floor(Number(r.gf) || 0)),
          ga: Math.max(0, Math.floor(Number(r.ga) || 0))
        });
      }

      standings[groupKey] = groupStandings;
    }

    const groups = importedData.hasGroups && Array.isArray(importedData.groups) ? importedData.groups : [];
    const zones = [];
    const allRows = Object.values(rawTables).flat();
    const zoneMap = new Map();
    allRows.forEach(r => {
      if (r.zone && r.position) {
        if (!zoneMap.has(r.zone)) zoneMap.set(r.zone, { from: r.position, to: r.position });
        else {
          const z = zoneMap.get(r.zone);
          z.from = Math.min(z.from, r.position);
          z.to = Math.max(z.to, r.position);
        }
      }
    });

    const defaultColors = ['#17bc4b', '#2575fc', '#f59e0b', '#ef4444', '#8b5cf6'];
    let cIdx = 0;
    zoneMap.forEach((range, zName) => {
      zones.push({
        name: zName,
        from: range.from,
        to: range.to,
        color: defaultColors[cIdx % defaultColors.length]
      });
      cIdx += 1;
    });

    const format = {
      template: 'blank',
      points: { win: 3, draw: 1 },
      tiebreakers: ['wins', 'goal_diff', 'goals_for', 'head_to_head'],
      zones,
      groups
    };

    let competition = null;
    const targetId = options && options.targetCompetitionId;
    if (targetId && Array.isArray(catalog.competitions)) {
      competition = catalog.competitions.find(c => c.id === targetId);
    }
    if (!competition && importedData.name && Array.isArray(catalog.competitions)) {
      const normComp = normalizeName(importedData.name);
      competition = catalog.competitions.find(c => (importedData.sourceUrl && c.sourceUrl === importedData.sourceUrl) || normalizeName(c.name) === normComp);
    }

    if (competition) {
      competition.name = importedData.name || competition.name;
      competition.organizerType = organizerType;
      competition.organizerId = organizerId;
      competition.participantType = 'club';
      competition.participantIds = [...participantIds];
      competition.format = format;
      competition.standings = standings;
      if (importedData.logo) competition.logo = importedData.logo;
      if (importedData.sourceUrl) competition.sourceUrl = importedData.sourceUrl;
    } else {
      const compSlug = (normalizeName(importedData.name || 'comp')).replace(/[^a-z0-9]/g, '').slice(0, 10);
      competition = {
        id: `comp_${compSlug || Date.now().toString(36)}`,
        name: importedData.name || 'Nova Competição',
        organizerType,
        organizerId,
        participantType: 'club',
        participantIds: [...participantIds],
        format,
        standings,
        manualOrder: {},
        round: { games: [] },
        logo: importedData.logo || '',
        sourceUrl: importedData.sourceUrl || ''
      };
      if (Array.isArray(catalog.competitions)) {
        catalog.competitions.push(competition);
      }
    }

    return {
      competition,
      createdTeamsCount,
      updatedTeamsCount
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
          category: 'principal', playerIds: [], externalIds: { flashscore: '', sofascore: externalId, scores365: '' }
        };
        next.teams.push(team);
      }
      if (!team.externalIds) team.externalIds = { flashscore: '', sofascore: '', scores365: '' };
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

  window.PlacarCatalogApply = {
    rosterForTeam, coachesForTeam, setPlayerLink, transferPlayer, setCoachLink, linkCounts, unlinkTeam,
    countriesInScope, eligibleTeamsForScope,
    playerSnapshot, applyTeamToGame, applyCompetitionToGame, searchTeams, findUniqueTeamByName,
    findTeamMatch, saveTeamFromGame, integrateCompetitionImport, teamsFromRoundFeed
  };
})();
