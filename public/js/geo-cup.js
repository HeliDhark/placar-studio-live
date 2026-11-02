(function () {
  'use strict';

  // Copa do Modelo Geométrico (mockups aprovados): "confrontos" da fase em painéis em degrau (4 por página) e "chave"
  // das quartas à final em blocos pretos com ligações brancas. Mesmo pedido do painel do Modelo TV (visual.cupShow);
  // a chave completa (desde as oitavas) vira a chave das quartas aqui.

  // ---- Regras puras (testadas) ----
  const PAGE = 4;
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  // Número do bloco: agregado quando há, senão o placar do último jogo; pênaltis entre parênteses.
  const scoreText = slot => (slot ? `${slot.aggregate || slot.score}${slot.penalties ? ` (${slot.penalties})` : ''}` : '');
  // Linha de baixo do confronto: agregado e pênaltis por extenso (só o que existe).
  function tieNote(pair) {
    const h = pair.home;
    const a = pair.away;
    if (!h || !a) return '';
    const parts = [];
    if (h.aggregate !== '' && a.aggregate !== '') parts.push(`AGREGADO ${h.aggregate} × ${a.aggregate}`);
    if (h.penalties !== '' && a.penalties !== '') parts.push(`PÊNALTIS ${h.penalties} × ${a.penalties}`);
    return parts.join(' · ');
  }

  // snapshot: PlacarKnockout.phaseSnapshot ou bracketSnapshot.
  function geoCupView(snapshot) {
    if (!snapshot) return null;
    if (snapshot.kind === 'phase') {
      const pairs = [].concat(...snapshot.pages);
      const pages = [];
      for (let index = 0; index < pairs.length; index += PAGE) pages.push(pairs.slice(index, index + PAGE));
      return { kind: 'phase', head: [snapshot.title, snapshot.phaseTitle].filter(Boolean).join(' · '), pages };
    }
    return { kind: 'bracket', head: snapshot.title, ties: snapshot.ties };
  }

  window.PlacarGeoCupRules = { geoCupView, scoreText, tieNote };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const EASE = 'cubic-bezier(.42,0,0,1)';
  const EXIT_MS = 450;
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  const make = (className, parent, tag = 'div', content = '') => { const node = document.createElement(tag); node.className = className; if (content) node.textContent = content; if (parent) parent.appendChild(node); return node; };
  const play = (node, frames, duration, delay) => node.animate(frames, { duration, delay, easing: EASE, fill: 'both' });
  const fromLeft = [{ transform: 'translateX(-100%)', clipPath: 'inset(0 0 0 100%)' }, { transform: 'none', clipPath: 'inset(0 0 0 0)' }];
  let stage = null;
  let timers = [];
  let doneHandler = null;
  let running = false;
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));

  function crest(parent, slot) {
    if (slot && slot.crest) { const img = make('gcu-crest', parent, 'img'); img.src = imageUrl(slot.crest); img.alt = ''; }
    else make('gcu-crest is-empty', parent);
  }

  function teamLine(parent, slot, lose, className) {
    const line = make(`${className}${lose ? ' is-lose' : ''}`, parent);
    crest(line, slot);
    make('gcu-abbr', line, 'span', slot ? upper(slot.abbr) : 'A DEFINIR');
    if (!slot) line.classList.add('is-empty');
    make('gcu-score', line, 'span', slot ? (slot.aggregate || slot.score) : '');
    return line;
  }

  function header(view, titleText) {
    const head = make('gcu-head', stage);
    make('', head, 'span', view.head);
    const title = make('gcu-title', stage, 'div', titleText);
    return [head, title];
  }

  // Uma página de confrontos: até 4 painéis, sobe/desce alternado, centrados.
  function phasePage(view, page) {
    const layer = make('gcu-page', stage);
    const W = 390;
    const GAP = 6;
    const x0 = 960 - (page.length * W + (page.length - 1) * GAP) / 2;
    page.forEach((pair, index) => {
      const card = make('gcu-card', layer);
      card.style.left = `${x0 + index * (W + GAP)}px`;
      card.style.top = `${index % 2 ? 360 : 300}px`;
      const panel = make('gcu-panel', card);
      const winner = pair.winner && pair[pair.winner];
      teamLine(panel, pair.home, pair.winner === 'away', 'gcu-team');
      make('gcu-sep', panel);
      teamLine(panel, pair.away, pair.winner === 'home', 'gcu-team');
      if (winner) {
        const tag = make('gcu-tag', panel, 'div', `CLASSIFICADO · ${upper(winner.name || winner.abbr)}`);
        tag.style.background = winner.primary || '#fff';
      }
      const note = tieNote(pair);
      if (note) make('gcu-note', panel, 'div', note);
      const strip = make('gcu-strip', card);
      const color = (winner && winner.primary) || '#555';
      strip.style.background = index % 2 ? `linear-gradient(90deg,#000 50%,${color} 50%)` : `linear-gradient(90deg,${color} 50%,#000 50%)`;
      play(card, [{ clipPath: index % 2 ? 'inset(100% 0 0 0)' : 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], 550, 250 + index * 110);
    });
    return layer;
  }

  // Chave: quartas (4), semis (2) e final (1), ligações brancas retas.
  const QX = 160;
  const SX = 620;
  const FX = 1080;
  const BLOCK_H = 119;
  const QY = [310, 470, 690, 850];
  function bracket(view) {
    const layer = make('gcu-page', stage);
    const SY = [(QY[0] + QY[1]) / 2, (QY[2] + QY[3]) / 2];
    const FY = (SY[0] + SY[1]) / 2;
    [['QUARTAS', QX], ['SEMIFINAIS', SX], ['FINAL', FX]].forEach(([label, x]) => { const col = make('gcu-col', layer, 'div', label); col.style.left = `${x}px`; });
    const block = (pair, x, y, delay) => {
      const node = make('gcu-block', layer);
      node.style.left = `${x}px`;
      node.style.top = `${y}px`;
      const p = pair || { home: null, away: null, winner: '' };
      [['home', 'away'], ['away', 'home']].forEach(([side, other], index) => {
        if (index) make('gcu-sep', node);
        const line = teamLine(node, p[side], p.winner === other, 'gcu-bteam');
        line.lastChild.textContent = scoreText(p[side]);
      });
      const winner = p.winner && p[p.winner];
      make('gcu-bstrip', node).style.background = (winner && winner.primary) || '#333';
      play(node, fromLeft, 500, delay);
    };
    const wire = (x, y, w, h, delay) => {
      const node = make('gcu-wire', layer);
      Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
      play(node, [{ clipPath: w > h ? 'inset(0 100% 0 0)' : 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, delay);
    };
    const join = (xa, ya, yb, xb, yc, delay) => {
      const mid = xa + 300 + 80;
      wire(xa + 300, ya + BLOCK_H / 2, 80, 3, delay);
      wire(xa + 300, yb + BLOCK_H / 2, 80, 3, delay);
      wire(mid, ya + BLOCK_H / 2, 3, yb - ya + 3, delay + 150);
      wire(mid, yc + BLOCK_H / 2, xb - mid, 3, delay + 300);
    };
    const ties = view.ties;
    QY.forEach((y, index) => block(ties.qf[index], QX, y, 250 + index * 90));
    join(QX, QY[0], QY[1], SX, SY[0], 700);
    join(QX, QY[2], QY[3], SX, SY[1], 700);
    SY.forEach((y, index) => block(ties.sf[index], SX, y, 1050 + index * 90));
    join(SX, SY[0], SY[1], FX, FY, 1350);
    block(ties.final[0], FX, FY, 1700);
    return layer;
  }

  function start(snapshot, options = {}, onDone) {
    stop(false);
    const view = geoCupView(snapshot);
    if (!view || (view.kind === 'phase' && !view.pages.length)) return false;
    doneHandler = onDone;
    running = true;
    const root = document.getElementById('overlayRoot') || document.body;
    stage = make('geo-cup-stage', root);
    play(make('gcu-bg', stage), [{ opacity: 0 }, { opacity: 1 }], 300, 0);
    const [head, title] = header(view, view.kind === 'phase' ? 'CONFRONTOS' : 'CHAVE');
    play(title, fromLeft, 500, 100);
    play(head, fromLeft, 500, 600);
    const seconds = Math.max(4, Number(options.seconds) || 10) * 1000;
    if (view.kind === 'bracket') {
      bracket(view);
      if (!options.fixed) later(seconds, () => stop(true));
      return true;
    }
    // Páginas: cada uma fica o tempo pedido; fixa para na última.
    let current = phasePage(view, view.pages[0]);
    view.pages.slice(1).forEach((page, index) => later(seconds * (index + 1), () => {
      const old = current;
      play(old, [{ opacity: 1 }, { opacity: 0 }], 300, 0);
      setTimeout(() => old.remove(), 320);
      current = phasePage(view, page);
    }));
    if (!options.fixed) later(seconds * view.pages.length, () => stop(true));
    return true;
  }

  function stop(animated = true) {
    timers.forEach(clearTimeout);
    timers = [];
    if (!stage) return;
    const leaving = stage;
    stage = null;
    running = false;
    const done = doneHandler;
    doneHandler = null;
    if (!animated) { leaving.remove(); if (done) done(); return; }
    play(leaving, [{ opacity: 1 }, { opacity: 0 }], EXIT_MS, 0);
    setTimeout(() => { leaving.remove(); if (done) done(); }, EXIT_MS + 30);
  }

  // Pedido do painel (visual.cupShow); active: a cena está no Modelo Geométrico. onDone: o placar volta.
  let seeded = false;
  let lastId = 0;
  let gameId = null;
  function snapshotFor(request, catalog, game) {
    const K = window.PlacarKnockout;
    const stored = ((catalog && catalog.competitions) || []).find(item => item.id === request.competitionId);
    if (!K || !stored) return null;
    const competition = K.liveKnockout(stored, game);
    return request.kind === 'phase' ? K.phaseSnapshot(competition, catalog, request.phase, request.tieIds || []) : K.bracketSnapshot(competition, catalog);
  }
  function update(request = {}, game = null, active = false, state = {}, onDone = null) {
    if (running && (!active || !game || game.id !== gameId)) stop(false);
    if (!active) { lastId = request.id || lastId; seeded = true; return; }
    const go = instant => {
      if (!game) return;
      if (start(snapshotFor(request, state.catalog, game), { seconds: request.seconds, fixed: Boolean(request.fixed), instant }, onDone)) gameId = game.id;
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

  window.PlacarGeoCup = { update, start, stop, busy: () => running };
})();
