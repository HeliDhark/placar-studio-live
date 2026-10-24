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
      players
    };
  }

  function normalizeCompetition(tournamentJson, seasonsJson, teamsJson, standingsJson) {
    const tournament = (tournamentJson && tournamentJson.uniqueTournament) || {};
    const season = (seasonsJson && Array.isArray(seasonsJson.seasons) ? seasonsJson.seasons : [])[0] || {};
    const teams = (teamsJson && Array.isArray(teamsJson.teams) ? teamsJson.teams : []).filter(team => team && team.id && team.name)
      .map(team => ({ externalId: String(team.id), name: clean(team.name), abbr: clean(team.nameCode || team.name).toUpperCase().slice(0, 8), national: team.national === true, country: country(team.country) }));
    const table = standingsJson && Array.isArray(standingsJson.standings) && standingsJson.standings.length === 1 ? standingsJson.standings[0] : null;
    const standings = (table && Array.isArray(table.rows) ? table.rows : []).filter(row => row && row.team && row.team.id).map(row => ({
      position: count(row.position), externalId: String(row.team.id), name: clean(row.team.name), abbr: clean(row.team.nameCode || row.team.name).toUpperCase().slice(0, 8),
      matches: count(row.matches), wins: count(row.wins), draws: count(row.draws), losses: count(row.losses), scoresFor: count(row.scoresFor), scoresAgainst: count(row.scoresAgainst)
    }));
    return {
      externalId: tournament.id ? String(tournament.id) : '', name: clean(tournament.name),
      country: country(tournament.category), seasonId: season.id ? String(season.id) : '', seasonName: clean(season.name),
      teams, standings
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

  const api = { normalizeTeam, normalizeCompetition, teamIdFromLink, tournamentIdFromLink, country };
  if (typeof window !== 'undefined') window.PlacarSofaScoreImport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
