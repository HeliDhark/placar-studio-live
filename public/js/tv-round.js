(function () {
  'use strict';

  // Jogos da rodada do Modelo TV (aprovado em 2026-11-08, no desenho da caixa "outros jogos" da Globo): cabeçalho
  // azul-marinho com a competição e a rodada; uma linha escura translúcida por jogo com os nomes inteiros encostados no
  // placar (gols em verde-limão com o tracinho no meio, "x" verde-limão a jogar) e a situação numa caixa à direita
  // (azul-marinho; ao vivo em verde-limão). Jogo de outro dia leva o dia embaixo da situação. 8 por página.
  // Fonte: a rodada do SofaScore (liveRounds[...].feed) ou os jogos digitados, como no Geométrico.

  // ---- Regras puras (testadas) ----
  const PAGE = 8;
  const DAYS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const two = n => String(n).padStart(2, '0');
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  function tvRoundView(catalog, liveRounds, competitionId, game, now = Date.now(), selection) {
    const competition = ((catalog && catalog.competitions) || []).find(item => item.id === competitionId);
    const live = (liveRounds || {})[competitionId] || {};
    const feed = selection ? window.PlacarRealGames.selectedRound(catalog, competition, live, selection)
      : live.feed && live.feed.enabled !== false && Array.isArray(live.feed.games) && live.feed.games.length ? live.feed : null;
    const manual = !feed && window.Placar && window.Placar.resolveManualRound ? window.Placar.resolveManualRound(competition, live) : null;
    const list = feed ? feed.games : (manual ? manual.games : (Array.isArray(live.games) ? live.games : []));
    if (!competition || !list.length) return null;
    const teams = (catalog && catalog.teams) || [];
    const nameOf = (id, name, abbr) => {
      const found = id && teams.find(team => team.id === id);
      return upper((found && found.name) || name || (found && found.abbr) || abbr);
    };
    const today = new Date(now);
    const rows = list.map(item => {
      const start = Number(item.startAt) > 0 ? new Date(Number(item.startAt) * 1000) : null;
      const day = start && !sameDay(start, today) ? `${DAYS[start.getDay()]} · ${two(start.getDate())}/${two(start.getMonth() + 1)}` : '';
      const row = { home: nameOf(item.homeId, item.homeName, item.homeAbbr), away: nameOf(item.awayId, item.awayName, item.awayAbbr), day };
      const scored = !selection || (item.homeScore != null && item.awayScore != null);
      const score = { homeScore: scored ? Number(item.homeScore) || 0 : null, awayScore: scored ? Number(item.awayScore) || 0 : null };
      if (item.status === 'live') return { ...row, ...score, state: 'live', tag: item.minute !== null && item.minute !== undefined && item.minute !== '' ? `${item.minute}'` : 'AO VIVO', day: '' };
      if (item.status === 'finished') return { ...row, ...score, state: 'finished', tag: 'FIM' };
      if (item.status === 'postponed' || item.status === 'cancelled') return { ...row, state: 'scheduled', day: '', homeScore: null, awayScore: null, tag: item.status === 'postponed' ? 'ADIADO' : 'CANCELADO' };
      return { ...row, state: 'scheduled', homeScore: null, awayScore: null, tag: start ? `${two(start.getHours())}:${two(start.getMinutes())}` : 'A DEFINIR' };
    });
    const pages = [];
    for (let index = 0; index < rows.length; index += PAGE) pages.push(rows.slice(index, index + PAGE));
    const roundNum = (feed && feed.round) || (manual && manual.round) || 0;
    return { title: upper(competition.name), round: [roundNum ? `RODADA ${roundNum}` : '', upper(feed && feed.stage)].filter(Boolean).join(' · '), pages };
  }

  window.PlacarTvRoundRules = { tvRoundView, PAGE };
  if (typeof document === 'undefined') return;

  // ---- Desenho (1920×1080) ----
  const W = 1100;
  const LEFT = (1920 - W) / 2;
  const HEAD = 60;
  const ROW = 70;
  const GAP = 8;
  const TAG_W = 162;
  const EXIT_MS = 400;
  const make = (className, parent, text = '') => { const node = document.createElement('div'); node.className = className; if (text) node.textContent = text; if (parent) parent.appendChild(node); return node; };
  const play = (node, frames, duration, delay) => (node.animate ? node.animate(frames, { duration, delay, easing: 'cubic-bezier(.42,0,0,1)', fill: 'both' }) : null);

  let stage = null;
  let page = null;
  let view = null;
  let pageIndex = 0;
  let timers = [];
  let options = {};
  let doneHandler = null;
  let seeded = false;
  let lastId = 0;
  let gameId = null;

  // Bloco centralizado na altura conforme o número de linhas da página.
  const topOf = count => Math.round((1080 - (HEAD + GAP + count * (ROW + GAP) - GAP)) / 2);

  function drawPage(index) {
    if (page) { const old = page; play(old, [{ opacity: 1 }, { opacity: 0 }], 250, 0); setTimeout(() => old.remove(), 270); }
    pageIndex = index;
    const rows = view.pages[index];
    const top = topOf(view.pages[0].length);
    page = make('tvr-page', stage);
    rows.forEach((row, i) => {
      const y = top + HEAD + GAP + i * (ROW + GAP);
      const line = make('tvr-row', page);
      Object.assign(line.style, { left: `${LEFT}px`, top: `${y}px`, width: `${W - TAG_W - GAP}px`, height: `${ROW}px` });
      const mid = (W - TAG_W - GAP) / 2;
      const home = make('tvr-name is-home', line, row.home);
      home.style.width = `${mid - 70}px`;
      const away = make('tvr-name is-away', line, row.away);
      Object.assign(away.style, { left: `${mid + 70}px`, width: `${mid - 70}px` });
      if (row.homeScore === null) Object.assign(make('tvr-x', line, 'x').style, { left: `${mid - 30}px` });
      else {
        Object.assign(make('tvr-goal', line, String(row.homeScore)).style, { left: `${mid - 56}px` });
        Object.assign(make('tvr-sep', line).style, { left: `${mid - 1}px` });
        Object.assign(make('tvr-goal', line, String(row.awayScore)).style, { left: `${mid + 6}px` });
      }
      const tag = make(`tvr-tag is-${row.state}${row.day ? ' has-day' : ''}`, page);
      Object.assign(tag.style, { left: `${LEFT + W - TAG_W}px`, top: `${y}px`, width: `${TAG_W}px`, height: `${ROW}px` });
      make('tvr-tag-main', tag, row.tag);
      if (row.day) make('tvr-tag-day', tag, row.day);
      // Nome comprido encolhe para caber antes do placar.
      [home, away].forEach(node => { for (let size = 30; node.scrollWidth > node.clientWidth && size > 20; size -= 1) node.style.fontSize = `${size}px`; });
      play(line, [{ opacity: 0, transform: 'translateX(-40px)' }, { opacity: 1, transform: 'none' }], 450, 150 + i * 60);
      play(tag, [{ opacity: 0, transform: 'translateX(40px)' }, { opacity: 1, transform: 'none' }], 450, 200 + i * 60);
    });
    if (view.pages.length > 1) {
      const count = make('tvr-count', page, `${index + 1}/${view.pages.length}`);
      Object.assign(count.style, { left: `${LEFT + W - TAG_W}px`, top: `${top}px`, width: `${TAG_W}px`, height: `${HEAD}px` });
    }
  }

  function schedule() {
    timers.forEach(clearTimeout);
    timers = [];
    const ms = Math.max(4, Number(options.seconds) || 10) * 1000;
    if (pageIndex < view.pages.length - 1) timers.push(setTimeout(() => { drawPage(pageIndex + 1); schedule(); }, ms));
    else if (!options.fixed) timers.push(setTimeout(() => stop(true), ms));
  }

  function build() {
    const root = document.getElementById('overlayRoot') || document.body;
    stage = make('tvr-stage', root);
    const top = topOf(view.pages[0].length);
    const head = make('tvr-head', stage);
    Object.assign(head.style, { left: `${LEFT}px`, top: `${top}px`, width: `${W}px`, height: `${HEAD}px` });
    make('tvr-title', head, view.title);
    if (view.round) make('tvr-round', head, view.round);
    play(head, [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0 0 0)' }], 450, 0);
    page = null;
    drawPage(0);
    schedule();
  }

  // O placar do Modelo TV sai antes (como na tabela completa) e volta no fim.
  function start(next, opts = {}, onDone) {
    stop(false);
    if (!next || !next.pages.length) return false;
    view = next;
    options = opts;
    doneHandler = onDone || null;
    const model3 = window.PlacarModel3;
    const go = () => { if (view !== next) return; if (model3) model3.suspend(true); build(); };
    if (model3 && !opts.instant) model3.hide(go);
    else go();
    return true;
  }

  function stop(animated = true) {
    timers.forEach(clearTimeout);
    timers = [];
    const wasRunning = Boolean(view);
    view = null;
    page = null;
    const leaving = stage;
    stage = null;
    const done = doneHandler;
    doneHandler = null;
    const finish = () => {
      if (leaving) leaving.remove();
      if (wasRunning && window.PlacarModel3) window.PlacarModel3.suspend(false);
      if (wasRunning && done) done();
    };
    if (!animated || !leaving) { finish(); return; }
    play(leaving, [{ opacity: 1 }, { opacity: 0 }], EXIT_MS, 0);
    setTimeout(finish, EXIT_MS + 30);
  }

  function turn(step) {
    if (!stage || !view || view.pages.length < 2) return;
    const next = Math.max(0, Math.min(view.pages.length - 1, pageIndex + step));
    if (next === pageIndex) return;
    drawPage(next);
    schedule();
  }

  // Pedido do painel (visual.roundShow, o mesmo do Geométrico); active: a cena está no Modelo TV.
  function update(request = {}, game = null, active = false, state = {}, onDone = null) {
    if (view && (!active || !game || game.id !== gameId)) stop(false);
    if (!active) { lastId = request.id || lastId; seeded = true; return; }
    const go = instant => {
      if (!game) return;
      const competitionId = request.competitionId || (game.match && game.match.catalogCompetitionId) || '';
      if (start(tvRoundView(state.catalog, state.liveRounds, competitionId, game, Date.now(), request.upcoming || request.calendarRound), { seconds: request.seconds, fixed: Boolean(request.fixed), instant }, onDone)) gameId = game.id;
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

  window.PlacarTvRound = { update, start, stop, page: turn, busy: () => Boolean(view) };
})();
