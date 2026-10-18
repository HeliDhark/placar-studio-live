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
      return { teamId: item.teamId, name: team.name || '', abbr: team.abbr || '', crest: team.crest || '', w: number(item.w), d: number(item.d), l: number(item.l), gf: number(item.gf), ga: number(item.ga) };
    });
  }

  function standingsTable(competition, catalog, groupId = 'main', round = null) {
    if (!competition) return [];
    const zones = ((competition.format || {}).zones) || [];
    const official = order(baseRows(competition, catalog, groupId), competition, groupId);
    const officialPosition = new Map(official.map(item => [item.teamId, item.position]));
    const rows = round ? order(withRound(baseRows(competition, catalog, groupId), round, groupId), competition, groupId) : official;
    return rows.map(item => {
      const zone = zones.find(entry => entry.from <= item.position && item.position <= entry.to) || null;
      return { ...item, j: item.w + item.d + item.l, sg: item.gf - item.ga, zone: zone ? { name: zone.name, color: zone.color } : null, delta: round ? officialPosition.get(item.teamId) - item.position : 0 };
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

  window.PlacarStandings = { TEMPLATES, TIEBREAKERS, applyTemplate, standingsTable, tableSlice, closeRound };
})();
