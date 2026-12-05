(function () {
  'use strict';

  // Importar pelo link: os dados crus do SofaScore (API do site) viram um time com elenco e técnico, ou uma competição
  // com a temporada atual, os times e a classificação. Usado no alimentador do Windows e no painel.
  const POSITIONS = { G: 'GK', D: 'DF', M: 'MF', F: 'FW' };
  const clean = value => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  const color = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');
  const count = value => Math.max(0, Math.floor(Number(value) || 0));

  // País pelo código do SofaScore ("BR" → "Brasil"); sem código, fica o nome que veio.
  function country(source) {
    const code = clean(source && source.alpha2).toUpperCase();
    let name = clean(source && source.name);
    if (code.length === 2) {
      try { name = new Intl.DisplayNames(['pt-BR'], { type: 'region' }).of(code) || name; } catch {}
    }
    return { code: code.length === 2 ? code : '', name };
  }

  function category(team) {
    if (team.gender === 'F') return 'feminino';
    const age = String(team.name || '').match(/\bU-?(23|20|17|15)\b/i);
    return age ? `sub-${age[1]}` : 'principal';
  }

  // Estádio e cidade do clube (team.venue no SofaScore); o estado não vem, sai da cidade no Banco.
  function venueOf(team) {
    const venue = (team && team.venue) || {};
    return {
      stadium: clean((venue.stadium && venue.stadium.name) || venue.name),
      city: clean(venue.city && venue.city.name),
      country: clean((venue.country && venue.country.name) || (team && team.country && team.country.name))
    };
  }

  function normalizeTeam(teamJson, playersJson) {
    const team = (teamJson && teamJson.team) || {};
    const colors = team.teamColors || {};
    const manager = team.manager || null;
    const players = (playersJson && Array.isArray(playersJson.players) ? playersJson.players : [])
      .map(item => (item && item.player) || null).filter(player => player && player.id && player.name)
      .map(player => ({
        externalId: String(player.id), name: clean(player.name),
        number: clean(player.jerseyNumber || player.shirtNumber || ''), position: POSITIONS[player.position] || 'MF'
      }));
    return {
      externalId: team.id ? String(team.id) : '', name: clean(team.name),
      abbr: clean(team.nameCode || team.shortName || team.name).toUpperCase().slice(0, 8),
      national: team.national === true, category: category(team),
      colors: { primary: color(colors.primary), secondary: color(colors.secondary), text: color(colors.text) },
      country: country(team.country || (team.category && team.category.country) || team.category),
      coach: manager && manager.id && manager.name ? { externalId: String(manager.id), name: clean(manager.name) } : null,
      venue: venueOf(team),
      players
    };
  }

  function normalizeCompetition(tournamentJson, seasonsJson, teamsJson, standingsJson) {
    const tournament = (tournamentJson && tournamentJson.uniqueTournament) || {};
    const season = (seasonsJson && Array.isArray(seasonsJson.seasons) ? seasonsJson.seasons : [])[0] || {};
    const teams = (teamsJson && Array.isArray(teamsJson.teams) ? teamsJson.teams : []).filter(team => team && team.id && team.name)
      .map(team => ({ externalId: String(team.id), name: clean(team.name), abbr: clean(team.nameCode || team.name).toUpperCase().slice(0, 8), national: team.national === true, country: country(team.country) }));
    const tables = standingsJson && Array.isArray(standingsJson.standings) ? standingsJson.standings : [];
    const table = tables.length === 1 ? tables[0] : null;
    const readRows = rows => (Array.isArray(rows) ? rows : []).filter(row => row && row.team && row.team.id).map(row => ({
      position: count(row.position), externalId: String(row.team.id), name: clean(row.team.name), abbr: clean(row.team.nameCode || row.team.name).toUpperCase().slice(0, 8),
      matches: count(row.matches), wins: count(row.wins), draws: count(row.draws), losses: count(row.losses), scoresFor: count(row.scoresFor), scoresAgainst: count(row.scoresAgainst)
    }));
    const standings = table ? readRows(table.rows) : [];
    // Várias tabelas = grupos (Libertadores: "Group A"…"Group H"), cada um com a sua classificação.
    const groups = tables.length > 1 ? tables.map(item => ({ name: clean((item.tournament && item.tournament.groupName) || item.name), rows: readRows(item.rows) })) : null;
    return {
      externalId: tournament.id ? String(tournament.id) : '', name: clean(tournament.name),
      country: country(tournament.category), seasonId: season.id ? String(season.id) : '', seasonName: clean(season.name),
      teams, standings, ...(groups ? { groups } : {})
    };
  }

  // Link do time no SofaScore (…/team/football/cruzeiro/1954) ou só o número.
  function teamIdFromLink(value) {
    const text = clean(value);
    if (/^\d+$/.test(text)) return text;
    const match = text.match(/sofascore\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:team|time)\/[^/]+\/[^/]+\/(\d+)/i);
    return match ? match[1] : '';
  }

  // Link da competição (…/tournament/football/brazil/brasileirao-serie-a/325) ou só o número.
  function tournamentIdFromLink(value) {
    const text = clean(value);
    if (/^\d+$/.test(text)) return text;
    const match = text.match(/sofascore\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:tournament|torneio)\/[^/]+\/[^/]+\/[^/]+\/(\d+)/i);
    return match ? match[1] : '';
  }

  // Chave da copa (/cuptrees): a árvore que tem Final; fases contadas da final para trás pelo número de confrontos
  // (1, 2, 4, 8, 16, 32); a disputa de 3º lugar é pulada e a primeira rodada que não bate encerra.
  const CUP_PHASES = [['final', 1], ['sf', 2], ['qf', 4], ['r16', 8], ['r32', 16], ['r64', 32]];
  function cupPhaseRounds(treesJson) {
    const trees = treesJson && Array.isArray(treesJson.cupTrees) ? treesJson.cupTrees : [];
    const tree = trees.find(item => (item.rounds || []).some(round => round.type === 1));
    if (!tree) return [];
    const rounds = [...tree.rounds].filter(round => !/3rd|third|terceiro/i.test(round.description || '')).sort((a, b) => a.order - b.order);
    const found = [];
    for (let at = rounds.length - 1, step = 0; at >= 0 && step < CUP_PHASES.length; at -= 1, step += 1) {
      if ((rounds[at].blocks || []).length !== CUP_PHASES[step][1]) break;
      found.unshift({ key: CUP_PHASES[step][0], round: rounds[at] });
    }
    return found;
  }

  // Confrontos de cada fase na orientação do Banco: mandante = quem mandou a ida. Gols da perna sem os pênaltis (o
  // SofaScore soma as cobranças no placar do jogo); só jogos encerrados. Sem o detalhe dos jogos, jogo único usa o
  // resultado do bloco e ida e volta ficam vazias; vencedor e pênaltis vêm do bloco.
  function normalizeCupTree(treesJson, eventsById = {}) {
    const trees = treesJson && Array.isArray(treesJson.cupTrees) ? treesJson.cupTrees : [];
    const tree = trees.find(item => (item.rounds || []).some(round => round.type === 1)) || {};
    const eventOf = id => { const data = eventsById && eventsById[id]; return (data && (data.event || data)) || null; };
    const teamOf = (team, eventTeam) => (team && team.id ? {
      externalId: String(team.id), name: clean(team.name), abbr: clean(team.nameCode || team.name).toUpperCase().slice(0, 8),
      colors: { primary: color((team.teamColors || {}).primary), secondary: color((team.teamColors || {}).secondary), text: color((team.teamColors || {}).text) },
      country: country((eventTeam && eventTeam.country) || team.country)
    } : null);
    const pens = text => { const match = String(text == null ? '' : text).match(/\((\d+)\)/); return match ? count(match[1]) : null; };
    const phases = cupPhaseRounds(treesJson).map(({ key, round }) => {
      const blocks = [...(round.blocks || [])].sort((a, b) => a.order - b.order);
      const legCounts = blocks.map(block => (block.events || []).length).filter(Boolean);
      const legs = legCounts.length ? Math.min(2, Math.max(...legCounts)) : null;
      const ties = blocks.map(block => {
        const parts = [...(block.participants || [])].sort((a, b) => a.order - b.order).map(item => item.team).filter(team => team && team.id);
        const events = (block.events || []).map(eventOf).filter(Boolean).sort((a, b) => (a.startTimestamp || 0) - (b.startTimestamp || 0));
        const firstHost = events[0] && events[0].homeTeam && events[0].homeTeam.id;
        const flip = parts.length === 2 && firstHost === parts[1].id;
        const [homeTeam, awayTeam] = flip ? [parts[1], parts[0]] : [parts[0], parts[1]];
        const eventTeam = id => { for (const event of events) for (const side of [event.homeTeam, event.awayTeam]) if (side && side.id === id) return side; return null; };
        const home = teamOf(homeTeam, homeTeam && eventTeam(homeTeam.id));
        const away = teamOf(awayTeam, awayTeam && eventTeam(awayTeam.id));
        let penalties = null;
        const played = events.filter(event => event.status && event.status.type === 'finished' && event.homeScore && Number.isFinite(event.homeScore.current))
          .map(event => {
            const score = side => count(side.current) - count(side.penalties);
            const atHome = !home || String(event.homeTeam.id) === home.externalId;
            const [h, a] = [event.homeScore, event.awayScore || {}];
            if (Number.isFinite(h.penalties) || Number.isFinite(a.penalties)) penalties = atHome ? { home: count(h.penalties), away: count(a.penalties) } : { home: count(a.penalties), away: count(h.penalties) };
            return atHome ? { home: score(h), away: score(a) } : { home: score(a), away: score(h) };
          });
        let leg1 = played[0] || null;
        const leg2 = played[1] || null;
        const finished = block.finished === true && parts.length === 2;
        if (finished && !penalties && pens(block.homeTeamScore) !== null) {
          const [p1, p2] = [pens(block.homeTeamScore), pens(block.awayTeamScore)];
          penalties = flip ? { home: p2, away: p1 } : { home: p1, away: p2 };
        }
        if (finished && !events.length && legs === 1 && /^\d+:\d+$/.test(block.result || '')) {
          const [g1, g2] = block.result.split(':').map(count);
          leg1 = flip ? { home: g2, away: g1 } : { home: g1, away: g2 };
        }
        const winner = finished ? (block.participants || []).find(item => item.winner && item.team && item.team.id) : null;
        const nextIndex = finished ? -1 : events.findIndex(event => !(event.status && event.status.type === 'finished'));
        const startAt = nextIndex >= 0 ? Math.max(0, Math.floor(Number(events[nextIndex].startTimestamp) || 0)) : 0;
        return { home, away, leg1, leg2, penalties, winnerExternalId: winner ? String(winner.team.id) : '', startAt, nextLeg: startAt ? nextIndex + 1 : 0 };
      });
      return { key, legs, ties };
    });
    return { name: clean(tree.name), phases };
  }

  const api = { normalizeTeam, normalizeCompetition, teamIdFromLink, tournamentIdFromLink, country, cupPhaseRounds, normalizeCupTree };
  if (typeof window !== 'undefined') window.PlacarSofaScoreImport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
