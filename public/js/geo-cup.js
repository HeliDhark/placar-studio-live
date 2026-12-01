(function () {
  'use strict';

  // Copa do Modelo Geométrico (mockups aprovados): "confrontos" da fase em painéis em degrau (4 por página) e "chave"
  // das quartas à final em blocos pretos com ligações brancas. Mesmo pedido do painel do Modelo TV (visual.cupShow);
  // a chave começa na fase escolhida no painel ("Começar em"); sem escolha, na fase inicial da copa.

  // ---- Regras puras (testadas) ----
  const PAGE = 8;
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

  // Dia e hora do próximo jogo do confronto: "QUA · 12/11 · 21:30" (a volta com "VOLTA · " na frente).
  const WEEK = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
  const pad = value => String(value).padStart(2, '0');
  function whenText(pair) {
    if (!pair || !(Number(pair.startAt) > 0)) return '';
    const date = new Date(Number(pair.startAt) * 1000);
    const text = `${WEEK[date.getDay()]} · ${pad(date.getDate())}/${pad(date.getMonth() + 1)} · ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    return pair.nextLeg === 2 ? `VOLTA · ${text}` : text;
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
    return { kind: 'bracket', head: snapshot.title, rounds: snapshot.rounds };
  }

  // Chave desde a fase inicial da copa (16 avos, oitavas ou quartas) até a final; sem o 3º lugar.
  const ROUND_LABELS = { r64: '32 AVOS', r32: '16 AVOS', r16: 'OITAVAS', qf: 'QUARTAS', sf: 'SEMIFINAIS', final: 'FINAL' };
  function geoBracketSnapshot(competition, catalog, from = '') {
    const K = window.PlacarKnockout;
    if (!K || !competition || !competition.knockout || !competition.knockout.enabled) return null;
    const rounds = K.resolveKnockout(competition, catalog).phases.filter(phase => phase.key !== 'third').map(phase => ({
      key: phase.key, label: ROUND_LABELS[phase.key] || upper(phase.title),
      pairs: phase.ties.map(tie => ({
        id: tie.id, home: K.slotView(tie, 'home', phase.legs, catalog), away: K.slotView(tie, 'away', phase.legs, catalog),
        winner: tie.result.winnerId ? (tie.result.winnerId === tie.homeId ? 'home' : 'away') : ''
      }))
    }));
    const start = Math.max(0, rounds.findIndex(round => round.key === from));
    const shown = rounds.slice(start);
    return shown.length ? { kind: 'bracket', title: upper(competition.name), rounds: shown } : null;
  }

  window.PlacarGeoCupRules = { geoCupView, geoBracketSnapshot, scoreText, tieNote, whenText };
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
  // Linha de jogo (confrontos da copa e jogos da rodada, mockups aprovados em 2026-11-06): escudo + sigla da casa,
  // o centro (placar no quadrado preto; horário ou "×" na caixa branca) e sigla + escudo do visitante; embaixo, a
  // caixa branca com a nota (agregado, pênaltis, tempo de jogo, dia). lose: o lado apagado. live: faixa dos times.
  function gameRow(layer, opts) {
    const { x, y, w, h, home, away, center, centerWhite, note, lose, live, delay } = opts;
    const row = make('ggr-row', layer);
    Object.assign(row.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    const side = (team, right, dim) => {
      const node = make(`ggr-side${right ? ' is-right' : ''}${dim ? ' is-lose' : ''}`, row);
      node.style.gap = `${Math.round(h * 0.15)}px`;
      const size = Math.round(h * 0.62);
      if (team && team.crest) {
        const img = make('ggr-crest', node, 'img');
        img.src = imageUrl(team.crest);
        img.alt = '';
        Object.assign(img.style, { width: `${size}px`, height: `${size}px` });
        img.onerror = () => img.remove();
      }
      const abbr = make('ggr-abbr', node, 'span', team ? upper(team.abbr) : 'A DEFINIR');
      abbr.style.fontSize = `${Math.round(h * 0.5)}px`;
      if (!team) node.classList.add('is-empty');
    };
    side(home, false, lose === 'home');
    const mid = make(`ggr-center${centerWhite ? ' is-white' : ''}`, row, 'div', center);
    Object.assign(mid.style, { width: `${Math.round(h * 1.9)}px`, fontSize: `${Math.round(h * 0.56)}px` });
    side(away, true, lose === 'away');
    if (note) {
      const foot = make('ggr-note', layer, 'div', note);
      Object.assign(foot.style, { left: `${x}px`, top: `${y + h}px`, width: `${w}px` });
      play(foot, [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, (delay || 0) + 300);
    }
    if (live) {
      const strip = make('ggr-live', row);
      make('', strip, 'i');
      make('', strip, 'b').style.background = `linear-gradient(90deg, ${live.home} 50%, ${live.away} 50%)`;
    }
    play(row, fromLeft, 500, delay || 0);
    return row;
  }

  // Confrontos da fase: até 8 por página em duas colunas de 4 (a da direita um degrau abaixo). Jogado: placar no
  // quadrado preto e quem passou aceso; por vir: "×" na caixa branca e "A JOGAR".
  function phasePage(view, page) {
    const layer = make('gcu-page', stage);
    page.forEach((pair, index) => {
      const column = index < 4 ? 0 : 1;
      const row = index % 4;
      const played = Boolean(pair.home && pair.away && pair.home.score !== '' && pair.away.score !== '');
      gameRow(layer, {
        x: 120 + column * 860, y: 280 + row * 170 + (column ? 40 : 0), w: 820, h: 96,
        home: pair.home, away: pair.away,
        center: played ? `${pair.home.score} × ${pair.away.score}` : '×', centerWhite: !played,
        note: played ? [tieNote(pair), pair.nextLeg === 2 ? whenText(pair) : ''].filter(Boolean).join(' · ') : (whenText(pair) || 'A JOGAR'),
        lose: pair.winner === 'home' ? 'away' : pair.winner === 'away' ? 'home' : '',
        delay: 250 + index * 90
      });
    });
    return layer;
  }

  // Chave: quartas (4), semis (2) e final (1), ligações brancas retas.
  const QX = 160;
  const SX = 620;
  const FX = 1080;
  const BLOCK_H = 119;
  const QY = [310, 470, 690, 850];
  // Bloco de um confronto da chave (w, lh: largura e altura de cada linha, para a chave grande).
  function bracketBlock(layer, pair, x, y, delay, size) {
    const node = make('gcu-block', layer);
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
    if (size) { node.style.width = `${size.w}px`; node.style.setProperty('--lh', `${size.lh}px`); }
    const p = pair || { home: null, away: null, winner: '' };
    [['home', 'away'], ['away', 'home']].forEach(([side, other], index) => {
      if (index) make('gcu-sep', node);
      const line = teamLine(node, p[side], p.winner === other, 'gcu-bteam');
      line.lastChild.textContent = scoreText(p[side]);
    });
    const winner = p.winner && p[p.winner];
    make('gcu-bstrip', node).style.background = (winner && winner.primary) || '#333';
    play(node, fromLeft, 500, delay);
    return node;
  }
  function bracketWire(layer, x, y, w, h, delay, fromRight) {
    const node = make('gcu-wire', layer);
    Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    const hidden = w > h ? (fromRight ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)') : 'inset(0 0 100% 0)';
    play(node, [{ clipPath: hidden }, { clipPath: 'inset(0 0 0 0)' }], 350, delay);
  }

  // Chave grande (oitavas ou 16 avos): espelhada — metade dos confrontos de cada lado, a final no centro.
  const TOP = 300;
  const BOTTOM = 1050;
  function mirroredBracket(layer, rounds) {
    const final = rounds[rounds.length - 1];
    const sideRounds = rounds.slice(0, -1);
    const n = sideRounds.length;
    const firstPerSide = sideRounds[0].pairs.length / 2;
    const w = n >= 4 ? 176 : 220;
    const wf = w + 24;
    const x0 = 60;
    const g = (1920 - 2 * x0 - 2 * n * w - wf) / (2 * n);
    const pitch0 = (BOTTOM - TOP) / firstPerSide;
    const blockH = Math.min(119, pitch0 - 12);
    const lh = Math.floor((blockH - 7) / 2);
    const realH = lh * 2 + 7;
    const size = { w, lh };
    const centerY = (column, index) => TOP + (BOTTOM - TOP) / (firstPerSide / 2 ** column) * (index + 0.5);
    const delayOf = column => 250 + column * 350;
    sideRounds.forEach((round, column) => {
      const half = round.pairs.length / 2;
      [['left', round.pairs.slice(0, half)], ['right', round.pairs.slice(half)]].forEach(([side, pairs]) => {
        const x = side === 'left' ? x0 + column * (w + g) : 1920 - x0 - w - column * (w + g);
        const label = make('gcu-col', layer, 'div', round.label);
        label.style.left = `${x}px`;
        label.style.width = `${w}px`;
        if (side === 'right') label.style.textAlign = 'right';
        pairs.forEach((pair, index) => {
          const cy = centerY(column, index);
          bracketBlock(layer, pair, x, cy - realH / 2, delayOf(column) + index * 40, size);
          // Ligação até o confronto seguinte (pares se juntam no meio do vão).
          const edge = side === 'left' ? x + w : x;
          const mid = side === 'left' ? edge + g / 2 : edge - g / 2;
          const wireDelay = delayOf(column) + 300;
          if (column === n - 1) {
            // Semifinal: reta até a final, no centro.
            const fx = 960 + (side === 'left' ? -wf / 2 : wf / 2);
            bracketWire(layer, Math.min(edge, fx), cy, Math.abs(fx - edge), 3, wireDelay, side === 'right');
            return;
          }
          bracketWire(layer, Math.min(edge, mid), cy, g / 2, 3, wireDelay, side === 'right');
          if (index % 2 === 0) {
            const next = centerY(column, index + 1);
            bracketWire(layer, mid, cy, 3, next - cy + 3, wireDelay + 150);
            const target = centerY(column + 1, index / 2);
            const nextEdge = side === 'left' ? x + w + g : x - g;
            bracketWire(layer, Math.min(mid, nextEdge), target, g / 2, 3, wireDelay + 300, side === 'right');
          }
        });
      });
    });
    const finalLabel = make('gcu-col', layer, 'div', final.label);
    finalLabel.style.left = `${960 - wf / 2}px`;
    finalLabel.style.width = `${wf}px`;
    finalLabel.style.textAlign = 'center';
    bracketBlock(layer, final.pairs[0], 960 - wf / 2, (TOP + BOTTOM) / 2 - realH / 2, delayOf(n) + 200, { w: wf, lh });
  }

  function bracket(view) {
    const layer = make('gcu-page', stage);
    const rounds = view.rounds || [];
    if (rounds.length && rounds[0].pairs.length > 4) { mirroredBracket(layer, rounds); return layer; }
    const ties = { qf: (rounds[0] || {}).pairs || [], sf: (rounds[1] || {}).pairs || [], final: (rounds[2] || {}).pairs || [] };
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
    // Páginas: cada uma fica o tempo pedido; fixa para na última; o painel também troca (page).
    paging = { view, seconds, fixed: Boolean(options.fixed), index: -1, current: null };
    showPhasePage(0);
    return true;
  }

  let paging = null;
  function showPhasePage(index) {
    const p = paging;
    timers.forEach(clearTimeout);
    timers = [];
    if (p.current) { const old = p.current; play(old, [{ opacity: 1 }, { opacity: 0 }], 300, 0); setTimeout(() => old.remove(), 320); }
    p.index = index;
    p.current = phasePage(p.view, p.view.pages[index]);
    if (p.view.pages.length > 1) make('gcu-page-count', p.current, 'div', `PÁGINA ${index + 1} DE ${p.view.pages.length}`);
    if (index < p.view.pages.length - 1) later(p.seconds, () => showPhasePage(index + 1));
    else if (!p.fixed) later(p.seconds, () => stop(true));
  }

  // Página anterior/seguinte pelo painel (só nos confrontos com mais de uma página).
  function page(step) {
    if (!stage || !paging || paging.view.pages.length < 2) return;
    const next = Math.max(0, Math.min(paging.view.pages.length - 1, paging.index + step));
    if (next !== paging.index) showPhasePage(next);
  }

  function stop(animated = true) {
    timers.forEach(clearTimeout);
    timers = [];
    paging = null;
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
    const competition = K.liveKnockout(stored, game, catalog);
    return request.kind === 'phase' ? K.phaseSnapshot(competition, catalog, request.phase, request.tieIds || []) : geoBracketSnapshot(competition, catalog, request.from || '');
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

  window.PlacarGeoCup = { update, start, stop, page, busy: () => running, gameRow, play, fromLeft };
})();
