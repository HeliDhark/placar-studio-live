(function () {
  'use strict';

  // Telas e peças do Modelo Soma no ar: três canais (tela grande, pé e canto), a escalação e o letreiro. Os retratos e o
  // desenho vêm de soma-views.js; aqui ficam os pedidos do painel, a fila e os movimentos: nas telas grandes o + nasce no
  // meio, gira e vira o ×, o painel abre para os lados e a faixa azul fecha.

  // ---- Regras puras (testadas) ----
  const OUT_MS = 380;
  const OPEN = { full: 1250, foot: 900, corner: 900 };
  // Pedido novo? Na primeira leitura só volta o que estava fixo no ar.
  function changedRequest(first, previous, request, key) {
    const id = Number((request || {}).id) || 0;
    if (first) return Boolean(id && request.action === 'show' && (request.fixed || key === 'countdownShow'));
    return Boolean(id) && id !== previous;
  }
  const isGrid = request => request.groupId === 'grid';
  const isMini = request => request.kind !== 'full' && request.style !== 'columns' && !isGrid(request);
  // Quem lê cada pedido em cada canal. Devolve o retrato ou null (não é deste canal, ou não há dados).
  const READ = {
    full: {
      introShow: (req, ctx, V) => V.introView(ctx.game),
      tableShow: (req, ctx, V) => (isGrid(req) ? V.groupsView(req, ctx.game, ctx.catalog, ctx.liveRounds) : isMini(req) ? null : V.tableView(req, ctx.game, ctx.catalog, ctx.liveRounds)),
      roundShow: (req, ctx, V) => V.roundView(req, ctx.game, ctx.catalog, ctx.liveRounds),
      halfStatsShow: (req, ctx, V) => V.statsView(req, ctx.game),
      h2hShow: (req, ctx, V) => V.h2hView(req, ctx.game),
      scorersShow: (req, ctx, V) => (req.kind === 'corner' ? null : V.scorersView(req, ctx.game, ctx.catalog)),
      cupShow: (req, ctx, V) => V.cupView(req, ctx.game, ctx.catalog),
      countdownShow: (req, ctx, V) => (!req.pos || req.pos === 'center' ? V.countdownView(req, ctx.game) : null)
    },
    foot: {
      nameShow: (req, ctx, V) => V.nameView(req, ctx.game),
      interviewShow: (req, ctx, V) => V.interviewView(req, ctx.game),
      textShow: (req, ctx, V) => V.newsView(req, ctx.game),
      officialsShow: (req, ctx, V) => V.officialsView(ctx.game),
      venueShow: (req, ctx, V) => V.venueView(ctx.venueGame(ctx.game, req)),
      crowdShow: (req, ctx, V) => V.crowdView(req, ctx.game),
      matchupShow: (req, ctx, V) => V.matchupView(req, ctx.catalog),
      resultShow: (req, ctx, V) => V.resultView(req, ctx.game, ctx.catalog),
      lowScoreShow: (req, ctx, V) => V.lowView(ctx.game, ctx.events)
    },
    corner: {
      tableShow: (req, ctx, V) => (isMini(req) ? V.tableView(req, ctx.game, ctx.catalog, ctx.liveRounds) : null),
      motmShow: (req, ctx, V) => V.motmView(req, ctx.game),
      scorersShow: (req, ctx, V) => (req.kind === 'corner' ? V.scorersView(req, ctx.game, ctx.catalog) : null),
      pollShow: (req, ctx, V) => V.pollView(req),
      nextShow: (req, ctx, V) => V.nextView(req, ctx.catalog),
      promoShow: (req, ctx, V) => V.promoView(req),
      countdownShow: (req, ctx, V) => (req.pos && req.pos !== 'center' ? V.countdownView(req, ctx.game) : null)
    }
  };
  const LABELS = { introShow: 'Apresentação', tableShow: 'Tabela', roundShow: 'Jogos da rodada', halfStatsShow: 'Estatísticas do jogo', h2hShow: 'Confronto direto', scorersShow: 'Artilharia', cupShow: 'Copa', countdownShow: 'Contagem', nameShow: 'Nome', interviewShow: 'Entrevista', textShow: 'Texto', officialsShow: 'Arbitragem', venueShow: 'Clima e público', crowdShow: 'Público', matchupShow: 'Próximo jogo', resultShow: 'Resultado', lowScoreShow: 'Placar embaixo', motmShow: 'Melhor em campo', pollShow: 'Enquete', nextShow: 'Próximos jogos', promoShow: 'Promo' };

  window.PlacarSomaArtRules = { changedRequest, READ, LABELS, OUT_MS, OPEN };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const V = () => window.PlacarSomaViews;
  const now = () => performance.now();
  const make = (className, parent) => { const node = document.createElement('div'); node.className = className; parent.appendChild(node); return node; };
  const host = () => document.getElementById('somaArtRoot');
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  let ctx = { game: null, catalog: {}, liveRounds: {}, events: [], venueGame: game => game };
  let changed = null;
  const notify = () => { if (changed) setTimeout(() => changed && changed(), 0); };

  function dress(node) {
    node.querySelectorAll('img[data-src]').forEach(img => {
      const src = img.dataset.src;
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => { if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(src); } else img.style.visibility = 'hidden'; };
      img.src = src;
    });
    const squeeze = () => node.querySelectorAll('.sm-fit').forEach(box => {
      const inner = box.firstElementChild;
      if (!inner) return;
      inner.style.transform = '';
      const style = getComputedStyle(box);
      const room = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (room > 0 && inner.offsetWidth > room) inner.style.transform = `scaleX(${(room / inner.offsetWidth).toFixed(4)})`;
    });
    squeeze();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (node.isConnected) squeeze(); });
  }
  const EASE = 'cubic-bezier(.2,.75,.2,1)';
  const play = (node, frames, duration, delay = 0, easing = EASE) => node.animate(frames, { duration, delay, easing, fill: 'backwards' });
  const CLIP = {
    full: [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0 0 0)' }],
    foot: [{ clipPath: 'inset(-80px 100% -80px 0)' }, { clipPath: 'inset(-80px 0 -80px 0)' }],
    corner: [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }]
  };
  // Entrada: sinal no meio (telas grandes), painel abrindo, título subindo, linhas em sequência, barras e a faixa azul.
  function enter(node, channel, options = {}) {
    const base = options.inner ? 0 : channel === 'full' ? 430 : 60;
    if (!options.inner) {
      if (channel === 'full') {
        const sign = make('sm-sign', node);
        sign.innerHTML = '<svg viewBox="0 0 72 72" width="150" height="150"><path d="M27 8h18v19h19v18H45v19H27V45H8V27h19z" fill="none" stroke="#fff" stroke-width="6"/></svg>';
        play(sign, [{ transform: 'scale(0) rotate(0deg)', opacity: 0 }, { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: 0.42 }, { transform: 'scale(1) rotate(45deg)', opacity: 1, offset: 0.85 }, { transform: 'scale(1.25) rotate(45deg)', opacity: 0 }], 640, 0, 'ease-out');
        setTimeout(() => sign.remove(), 640);
      }
      node.querySelectorAll('.sm-pn,.sm-cn,.sm-ft,.sm-low,.sm-topic').forEach(part => play(part, CLIP[part.classList.contains('sm-low') ? 'full' : channel], 520, base + (part.classList.contains('sm-topic') ? 260 : 0)));
      node.querySelectorAll('.sm-ph > b,.sm-ph > em').forEach((part, i) => play(part, [{ transform: 'translateY(70px)' }, { transform: 'none' }], 420, base + 260 + i * 70));
      node.querySelectorAll('.sm-band').forEach(part => play(part, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], 460, base + 360));
      node.querySelectorAll('.sm-lowtab,.sm-ft > h5,.sm-ft > h6').forEach(part => play(part, [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0)' }], 300, base + 620));
      node.querySelectorAll('.sm-mid .sm-x').forEach(part => play(part, [{ transform: 'rotate(-135deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], 460, base + 240));
    }
    node.querySelectorAll('[data-in]').forEach(part => play(part, [{ opacity: 0, transform: 'translateX(-36px)' }, { opacity: 1, transform: 'none' }], 380, base + 260 + Number(part.dataset.in) * 45));
    node.querySelectorAll('[data-grow]').forEach((part, i) => play(part, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], 620, base + 480 + i * 60));
  }
  function exit(node, channel) {
    node.getAnimations({ subtree: true }).forEach(animation => animation.finish());
    node.querySelectorAll('.sm-pn,.sm-cn,.sm-ft,.sm-low,.sm-topic').forEach(part => part.animate([...CLIP[part.classList.contains('sm-low') ? 'full' : channel]].reverse(), { duration: OUT_MS, easing: 'cubic-bezier(.7,0,.8,.3)', fill: 'forwards' }));
    node.querySelectorAll('.sm-bracket,.sm-lowtab,.sm-goals').forEach(part => part.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OUT_MS * 0.6, fill: 'forwards' }));
  }
  function clocks(piece) {
    const tick = () => {
      const target = piece.node.querySelector('[data-clock]');
      if (!target || piece.leaving) return;
      const left = piece.view.endsAt - Date.now();
      if (left <= 0) { piece.channel.hide(true); return; }
      const value = window.PlacarGeoCountdownRules.formatCountdown(left);
      if (target.dataset.value !== value) { target.dataset.value = value; target.innerHTML = value.split(':').map(part => `<b>${part}</b>`).join('<span>:</span>'); }
      piece.clock = setTimeout(tick, 200);
    };
    tick();
  }

  // ---- Canais ----
  function createChannel(name) {
    let memory = null;
    let piece = null; // { node, view, key, request, page, gameId, leaving, timer, clock, start }
    let waiting = null;
    const channel = { hide, update, busy: () => Boolean(piece), page: step => go((piece ? piece.page : 0) + step), view: () => piece, show };
    function destroy() {
      if (!piece) return;
      clearTimeout(piece.timer);
      clearTimeout(piece.clock);
      piece.node.remove();
      piece = null;
      notify();
    }
    function hide(animated) {
      if (!piece) return;
      if (!animated) { waiting = null; destroy(); return; }
      if (piece.leaving) return;
      const leaving = piece;
      leaving.leaving = true;
      clearTimeout(leaving.timer);
      exit(leaving.node, name);
      leaving.timer = setTimeout(() => { if (piece !== leaving) return; destroy(); const next = waiting; waiting = null; if (next) next(); }, OUT_MS);
    }
    function schedule(extra) {
      const own = piece;
      clearTimeout(own.timer);
      const last = !own.view.pages || own.page >= own.view.pages.length - 1;
      if (own.view.endsAt || (last && own.request.fixed)) return;
      own.timer = setTimeout(() => { if (piece !== own) return; if (last) hide(true); else go(own.page + 1); }, extra + Math.max(1, Number(own.request.seconds) || 10) * 1000);
    }
    function draw(animate, inner) {
      piece.node.className = `sm-box is-${name} is-${piece.view.kind}${piece.view.pos ? ` at-${piece.view.pos}` : ''}`;
      piece.node.innerHTML = V().html(piece.view, piece.page);
      dress(piece.node);
      if (animate) enter(piece.node, name, { inner });
      clearTimeout(piece.clock);
      if (piece.view.endsAt) clocks(piece);
    }
    function go(index) {
      if (!piece || piece.leaving || !piece.view.pages || index < 0 || index >= piece.view.pages.length || index === piece.page) return;
      piece.page = index;
      draw(true, true);
      schedule(600);
    }
    // wait: o placar sai antes da tela grande entrar.
    function show(view, key, request, options = {}) {
      const begin = () => {
        const parent = host();
        if (!parent || !ctx.game) return;
        piece = { channel, node: make('sm-box', parent), view, key, request, page: 0, gameId: ctx.game.id, leaving: false, timer: 0, clock: 0 };
        const own = piece;
        const start = () => { if (piece !== own || own.leaving) return; own.node.style.visibility = ''; draw(!options.still); schedule(options.still ? 0 : OPEN[name]); };
        if (options.wait) { own.node.style.visibility = 'hidden'; own.timer = setTimeout(start, options.wait); } else start();
        notify();
      };
      if (piece) { waiting = begin; hide(true); if (!piece) begin(); } else begin();
    }
    function update(requests, state) {
      const reads = READ[name];
      const ids = Object.fromEntries(Object.keys(reads).map(key => [key, Number((requests[key] || {}).id) || 0]));
      if (!state.active || !ctx.game) { memory = ids; waiting = null; if (piece) destroy(); return; }
      if (piece && (piece.gameId !== ctx.game.id || state.blocked)) { waiting = null; destroy(); }
      const first = memory === null;
      const previous = memory || {};
      memory = ids;
      let asked = false;
      Object.keys(reads).filter(key => changedRequest(first, previous[key], requests[key], key)).sort((a, b) => ids[a] - ids[b]).forEach(key => {
        const request = requests[key];
        if (request.action !== 'show') { if (piece && piece.key === key) { waiting = null; hide(true); } return; }
        if (state.blocked) return;
        const view = reads[key](request, ctx, V());
        // Outra forma da mesma arte (ex.: a tabela completa virou a mini): este canal libera a vez.
        if (!view) { if (piece && piece.key === key) { waiting = null; hide(false); } return; }
        asked = true;
        show(view, key, request, { still: first, wait: !first && name === 'full' && state.covered && !piece ? 450 : 0 });
      });
      // Números mudando com a peça no ar: redesenha parada.
      if (!asked && piece && !piece.leaving && piece.node.style.visibility !== 'hidden' && !piece.view.endsAt && reads[piece.key]) {
        const fresh = reads[piece.key](piece.request, ctx, V());
        if (fresh && JSON.stringify(fresh) !== JSON.stringify(piece.view)) { piece.view = fresh; piece.page = Math.min(piece.page, fresh.pages ? fresh.pages.length - 1 : 0); draw(false); }
      }
    }
    return channel;
  }
  const full = createChannel('full');
  const foot = createChannel('foot');
  const corner = createChannel('corner');

  // ---- Escalação (módulo da cena) ----
  const HOLD = { line: 3800, field: 8500, lists: 8500 };
  let seeded = false;
  let playId = null;
  let advanceId = 0;
  let line = null; // { node, steps, snaps, colors, index, gameId, auto, timer, done, leaving }
  function lineupEnd() {
    if (!line) return;
    clearTimeout(line.timer);
    line.node.remove();
    const done = line.done;
    line = null;
    if (done) done();
    notify();
  }
  function lineupStop(animated) {
    if (!line) return;
    if (!animated) { lineupEnd(); return; }
    if (line.leaving) return;
    line.leaving = true;
    clearTimeout(line.timer);
    exit(line.node, 'full');
    line.timer = setTimeout(lineupEnd, OUT_MS);
  }
  function lineupDraw(previous) {
    const step = line.steps[line.index];
    line.node.className = `sm-box is-full is-lineup is-${step.kind}`;
    line.node.innerHTML = V().lineupHtml(line.snaps[step.team], step, line.colors[step.team]);
    dress(line.node);
    // Mesma tela (outra linha do mesmo time): o painel fica e só os jogadores entram.
    enter(line.node, 'full', { inner: Boolean(previous && previous.team === step.team && previous.kind === step.kind) });
    clearTimeout(line.timer);
    if (line.auto) line.timer = setTimeout(lineupAdvance, HOLD[step.kind]);
  }
  function lineupAdvance() {
    if (!line || line.leaving) return;
    const previous = line.steps[line.index];
    if (line.index >= line.steps.length - 1) { lineupStop(true); return; }
    line.index += 1;
    lineupDraw(previous);
  }
  function lineup(module = {}, game = null, active = false, onDone = null) {
    if (line && (!active || !game || game.id !== line.gameId)) lineupStop(false);
    if (!active || !seeded) { seeded = true; playId = module.playId; advanceId = module.advanceId || 0; return; }
    if (module.enabled !== true || !game) { if (line) lineupStop(true); return; }
    if (module.playId !== playId) {
      playId = module.playId;
      advanceId = module.advanceId || 0;
      const R = window.PlacarSportvLineupRules;
      const sides = module.mode === 'both' ? ['home', 'away'] : [module.mode === 'away' ? 'away' : 'home'];
      const ready = sides.map(key => ({ snap: R.sportvLineupSnapshot(game, key, module), color: ((game.teams || {})[key] || {}).primary || '' })).filter(item => item.snap);
      if (line) lineupEnd();
      const parent = host();
      if (!ready.length || !parent) return;
      full.hide(false);
      const snaps = ready.map(item => item.snap);
      line = { node: make('sm-box', parent), steps: R.lineupSteps(snaps, module.presentation === 'sequence' ? 'sequence' : 'board'), snaps, colors: ready.map(item => item.color), index: 0, gameId: game.id, auto: module.auto !== false, timer: 0, done: onDone, leaving: false };
      line.timer = setTimeout(() => { if (line) lineupDraw(null); }, 450);
      if (onDone) onDone();
      notify();
      return;
    }
    if (!line) return;
    if ((module.auto !== false) !== line.auto) { line.auto = module.auto !== false; clearTimeout(line.timer); if (line.auto) line.timer = setTimeout(lineupAdvance, 1500); }
    if ((module.advanceId || 0) !== advanceId) { advanceId = module.advanceId || 0; lineupAdvance(); }
  }

  // ---- Letreiro ----
  let ticker = null; // { node, strip, x, width, last, key, scores, goals, raf }
  function tickerStep() {
    if (!ticker) return;
    const at = now();
    ticker.x -= (Math.min(200, at - ticker.last) / 1000) * 95;
    ticker.last = at;
    if (ticker.x < -ticker.width) ticker.x += ticker.width;
    ticker.strip.style.transform = `translate3d(${ticker.x.toFixed(2)}px,0,0)`;
    ticker.raf = requestAnimationFrame(tickerStep);
  }
  function tickerUpdate(request, active, blocked) {
    const R = window.PlacarGeoTickerRules;
    const id = (request && request.competitionId) || (ctx.game && ctx.game.match && ctx.game.match.catalogCompetitionId) || '';
    const view = active && !blocked && request && request.enabled && R && ctx.game ? R.tickerView(ctx.catalog, ctx.liveRounds, id, ctx.game) : null;
    if (!view) { if (ticker) { cancelAnimationFrame(ticker.raf); ticker.node.remove(); ticker = null; } return; }
    const E = V().esc;
    if (!ticker) {
      const node = make('sm-tk', host());
      node.innerHTML = '<b class="sm-tkh">OUTROS JOGOS</b><div class="sm-tkw"><div class="sm-tks"></div></div><u class="sm-band"></u>';
      ticker = { node, strip: node.querySelector('.sm-tks'), x: 1500, width: 1, last: now(), key: '', scores: null, goals: new Map(), raf: 0 };
      play(node, [{ transform: 'translateY(130px)' }, { transform: 'none' }], 450);
      ticker.raf = requestAnimationFrame(tickerStep);
    }
    R.newGoals(ticker.scores, view.games).forEach(eventId => ticker.goals.set(eventId, Date.now() + 12000));
    ticker.scores = new Map(view.games.map(item => [item.eventId, item.homeScore + item.awayScore]));
    const games = view.games.map(item => ({ ...item, goal: (ticker.goals.get(item.eventId) || 0) > Date.now() }));
    const key = JSON.stringify(games);
    if (key === ticker.key) return;
    ticker.key = key;
    const one = games.map(item => `<span class="${item.goal ? 'is-on' : ''}">${item.home.crest ? `<img data-src="${E(item.home.crest)}" alt="">` : ''}<b>${E(item.home.abbr)} ${item.status === 'live' || item.status === 'finished' ? `${item.homeScore} × ${item.awayScore}` : '×'} ${E(item.away.abbr)}</b>${item.away.crest ? `<img data-src="${E(item.away.crest)}" alt="">` : ''}<em>${E(item.goal ? 'GOL!' : item.tag)}</em></span>`).join('');
    ticker.strip.innerHTML = one;
    ticker.width = Math.max(1, ticker.strip.scrollWidth);
    ticker.strip.innerHTML = one.repeat(1 + Math.ceil(1900 / ticker.width));
    dress(ticker.node);
  }

  // ---- Overlay ----
  // state: { active, game, catalog, liveRounds, events, venueGame, shown, autoPeriod, barBusy (faixa de escalação), onChange }
  function update(visual, state) {
    ctx = { game: state.game || null, catalog: state.catalog || {}, liveRounds: state.liveRounds || {}, events: state.events || [], venueGame: state.venueGame || (game => game) };
    changed = state.onChange || changed;
    const active = Boolean(state.active);
    const blocked = Boolean(line);
    full.update(visual, { active, blocked, covered: Boolean(state.shown) });
    const top = blocked || full.busy();
    foot.update(visual, { active, blocked: top || Boolean(state.barBusy) });
    corner.update(visual, { active, blocked: top });
    // Placar embaixo automático no intervalo e no fim.
    const period = active && !top ? state.autoPeriod : '';
    if (period === 'HALF_TIME' || period === 'FINISHED') {
      foot.show(V().lowView(ctx.game, ctx.events), 'lowScoreShow', { action: 'show', seconds: Number((visual.lowScoreShow || {}).seconds) || 10, fixed: false });
    }
    tickerUpdate(visual.tickerShow, active, top || foot.busy() || Boolean(state.barBusy));
  }
  // Aviso de mudança de posição: a mini só com os times do jogo.
  function position(request) {
    if (!ctx.game || line || full.busy()) return;
    const view = V().tableView(request, ctx.game, ctx.catalog, ctx.liveRounds);
    if (view) corner.show(view, 'tableShow', request);
  }
  const low = () => { const piece = foot.view(); return Boolean(piece && piece.key === 'lowScoreShow'); };
  function onAir() {
    const list = [full, foot, corner].map(channel => channel.view()).filter(Boolean).map(piece => [LABELS[piece.key] || 'Arte', piece.key]);
    if (line) list.push(['Escalação', '']);
    if (ticker) list.push(['Letreiro', 'tickerShow']);
    return list;
  }
  window.PlacarSomaArt = {
    update, lineup, position, onAir,
    busy: () => Boolean(line) || full.busy(),
    coversScoreboard: () => Boolean(line) || full.busy() || low(),
    footBusy: () => foot.busy(),
    page: step => full.page(Number(step) < 0 ? -1 : 1),
    debug: () => ({ full: full.view() ? full.view().view.kind : null, foot: foot.view() ? foot.view().view.kind : null, corner: corner.view() ? corner.view().view.kind : null, page: full.view() ? full.view().page : 0, lineup: line ? { ...line.steps[line.index] } : null, ticker: Boolean(ticker) })
  };
})();
