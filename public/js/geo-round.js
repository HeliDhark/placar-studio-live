(function () {
  'use strict';

  // Jogos da rodada do Modelo Geométrico (mockup aprovado em 2026-11-06): os jogos da rodada da competição em duas
  // colunas de 5 (a da direita um degrau abaixo), 10 por página. Ao vivo: placar e o minuto; encerrado: placar e
  // "ENCERRADO" (quem perdeu apagado); por vir: horário na caixa branca e o dia embaixo. O jogo da transmissão ganha
  // a faixa branca + cor dos times. Fonte: a rodada do SofaScore (liveRounds[...].feed) ou os jogos digitados.

  // ---- Regras puras (testadas) ----
  const PAGE = 10;
  const DAYS = ['DOMINGO', 'SEGUNDA', 'TERÇA', 'QUARTA', 'QUINTA', 'SEXTA', 'SÁBADO'];
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const two = n => String(n).padStart(2, '0');
  const lift = color => (window.PlacarLinhaRules && window.PlacarLinhaRules.liftBlack ? window.PlacarLinhaRules.liftBlack(color) : color);

  function geoRoundView(catalog, liveRounds, competitionId, game, selection) {
    const competition = ((catalog && catalog.competitions) || []).find(item => item.id === competitionId);
    const live = (liveRounds || {})[competitionId] || {};
    const feed = selection ? window.PlacarRealGames.selectedRound(catalog, competition, live, selection)
      : live.feed && live.feed.enabled !== false && Array.isArray(live.feed.games) && live.feed.games.length ? live.feed : null;
    const manual = !feed && window.Placar && window.Placar.resolveManualRound ? window.Placar.resolveManualRound(competition, live) : null;
    const list = feed ? feed.games : (manual ? manual.games : (Array.isArray(live.games) ? live.games : []));
    if (!competition || !list.length) return null;
    const teams = (catalog && catalog.teams) || [];
    const teamOf = (id, abbr, name) => {
      const found = id && teams.find(team => team.id === id);
      return { abbr: upper((found && found.abbr) || abbr || (found && found.name) || name).slice(0, 4), crest: (found && found.crest) || '', primary: (found && found.primary) || '#555555' };
    };
    const broadcast = side => game && game.teams && game.teams[side] && game.teams[side].catalogTeamId;
    const rows = list.map(item => {
      const home = teamOf(item.homeId, item.homeAbbr, item.homeName);
      const away = teamOf(item.awayId, item.awayAbbr, item.awayName);
      const hasScore = !selection || (item.homeScore != null && item.awayScore != null);
      const score = hasScore ? `${Number(item.homeScore) || 0} × ${Number(item.awayScore) || 0}` : '×';
      const isBroadcast = Boolean(item.homeId && item.homeId === broadcast('home') && item.awayId === broadcast('away') && (!selection || window.PlacarRealGames.broadcastEvent(game, item.eventId)));
      const row = { home, away, live: isBroadcast ? { home: lift(home.primary), away: lift(away.primary) } : null };
      const extra = [
        item.homeAgg !== null && item.homeAgg !== undefined && item.awayAgg !== null && item.awayAgg !== undefined ? `AGREGADO ${item.homeAgg} × ${item.awayAgg}` : '',
        item.homePen !== null && item.homePen !== undefined && item.awayPen !== null && item.awayPen !== undefined ? `PÊNALTIS ${item.homePen} × ${item.awayPen}` : ''
      ].filter(Boolean);
      if (item.status === 'live') return { ...row, center: score, centerWhite: false, note: [item.minute !== null && item.minute !== undefined ? `AO VIVO · ${item.minute}'` : 'AO VIVO', ...extra].join(' · '), lose: '' };
      if (item.status === 'finished') {
        const byScore = !hasScore ? '' : item.homeScore > item.awayScore ? 'away' : item.awayScore > item.homeScore ? 'home' : '';
        const lose = item.winner === 'home' ? 'away' : item.winner === 'away' ? 'home' : (extra.length ? '' : byScore);
        return { ...row, center: score, centerWhite: false, note: extra.length ? extra.join(' · ') : 'ENCERRADO', lose };
      }
      if (item.status === 'postponed' || item.status === 'cancelled') return { ...row, center: '×', centerWhite: true, note: item.status === 'postponed' ? 'ADIADO' : 'CANCELADO', lose: '' };
      const start = Number(item.startAt) > 0 ? new Date(Number(item.startAt) * 1000) : null;
      return { ...row, center: start ? `${two(start.getHours())}:${two(start.getMinutes())}` : '×', centerWhite: true, note: start ? `${DAYS[start.getDay()]} · ${two(start.getDate())}/${two(start.getMonth() + 1)}` : 'A JOGAR', lose: '' };
    });
    const pages = [];
    for (let index = 0; index < rows.length; index += PAGE) pages.push(rows.slice(index, index + PAGE));
    const roundNum = (feed && feed.round) || (manual && manual.round) || 0;
    const round = roundNum ? `RODADA ${roundNum}` : '';
    return { head: [upper(competition.name), round, upper(feed && feed.stage)].filter(Boolean).join(' · '), pages };
  }

  window.PlacarGeoRoundRules = { geoRoundView };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const EXIT_MS = 450;
  const make = (className, parent, tag = 'div', content = '') => { const node = document.createElement(tag); node.className = className; if (content) node.textContent = content; if (parent) parent.appendChild(node); return node; };
  let stage = null;
  let view = null;
  let pageIndex = 0;
  let current = null;
  let timers = [];
  let options = {};
  let doneHandler = null;
  let seeded = false;
  let lastId = 0;
  let gameId = null;
  const cup = () => window.PlacarGeoCup;

  function drawPage(index) {
    const C = cup();
    if (current) { const old = current; C.play(old, [{ opacity: 1 }, { opacity: 0 }], 300, 0); setTimeout(() => old.remove(), 320); }
    pageIndex = index;
    current = make('gcu-page', stage);
    view.pages[index].forEach((row, i) => {
      const column = i < 5 ? 0 : 1;
      C.gameRow(current, { ...row, x: 120 + column * 860, y: 270 + (i % 5) * 136 + (column ? 30 : 0), w: 820, h: 80, delay: 200 + i * 70 });
    });
    if (view.pages.length > 1) make('gcu-page-count', current, 'div', `PÁGINA ${index + 1} DE ${view.pages.length}`);
  }

  // Troca automática pelo tempo (fixa: para na última); o painel também troca (page).
  function schedule() {
    timers.forEach(clearTimeout);
    timers = [];
    const ms = Math.max(4, Number(options.seconds) || 10) * 1000;
    if (pageIndex < view.pages.length - 1) timers.push(setTimeout(() => { drawPage(pageIndex + 1); schedule(); }, ms));
    else if (!options.fixed) timers.push(setTimeout(() => stop(true), ms));
  }

  function start(next, opts = {}, onDone) {
    stop(false);
    if (!next || !next.pages.length) return false;
    view = next;
    options = opts;
    doneHandler = onDone || null;
    const root = document.getElementById('overlayRoot') || document.body;
    stage = make('geo-cup-stage geo-round-stage', root);
    const C = cup();
    C.play(make('gcu-bg', stage), [{ opacity: 0 }, { opacity: 1 }], 300, 0);
    const head = make('gcu-head', stage);
    make('', head, 'span', view.head);
    const title = make('gcu-title', stage, 'div', 'JOGOS DA RODADA');
    C.play(title, C.fromLeft, 500, 100);
    C.play(head, C.fromLeft, 500, 600);
    current = null;
    drawPage(0);
    schedule();
    return true;
  }

  function page(step) {
    if (!stage || !view || view.pages.length < 2) return;
    const next = Math.max(0, Math.min(view.pages.length - 1, pageIndex + step));
    if (next === pageIndex) return;
    drawPage(next);
    schedule();
  }

  function stop(animated = true) {
    timers.forEach(clearTimeout);
    timers = [];
    if (!stage) return;
    const leaving = stage;
    stage = null;
    current = null;
    const done = doneHandler;
    doneHandler = null;
    if (!animated) { leaving.remove(); if (done) done(); return; }
    cup().play(leaving, [{ opacity: 1 }, { opacity: 0 }], EXIT_MS, 0);
    setTimeout(() => { leaving.remove(); if (done) done(); }, EXIT_MS + 30);
  }

  // Pedido do painel (visual.roundShow); active: a cena está no Modelo Geométrico. onDone: o placar volta.
  function update(request = {}, game = null, active = false, state = {}, onDone = null) {
    if (stage && (!active || !game || game.id !== gameId)) stop(false);
    if (!active) { lastId = request.id || lastId; seeded = true; return; }
    const go = instant => {
      if (!game || !window.PlacarGeoCup) return;
      const competitionId = request.competitionId || (game.match && game.match.catalogCompetitionId) || '';
      if (start(geoRoundView(state.catalog, state.liveRounds, competitionId, game, request.upcoming || request.calendarRound), { seconds: request.seconds, fixed: Boolean(request.fixed), instant }, onDone)) gameId = game.id;
    };
    if (!seeded) {
      seeded = true;
      lastId = request.id || 0;
      if (request.action === 'show' && request.fixed && request.id) go(true);
      return;
    }
    if (!request.id || request.id === lastId) return;
    lastId = request.id;
    if (request.action !== 'show') return stop(true);
    go(false);
  }

  window.PlacarGeoRound = { update, page, stop, busy: () => Boolean(stage) };
})();
