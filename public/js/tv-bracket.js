(function () {
  'use strict';

  // Chave completa do Modelo TV (das oitavas à final), tela cheia em DOM: quadro escuro translúcido, faixa azul com o
  // nome da copa e o filete verde-limão, rótulos das fases, times com escudo e os placares de ida e volta (volta na
  // caixinha), eliminados apagados, linhas verde-limão e a final num quadro no centro. Lado esquerdo: oitavas 1–4,
  // quartas 1–2 e semi 1; o direito é o espelho (oitavas 5–8, quartas 3–4 e semi 2).
  if (typeof document === 'undefined') return;

  const ENTRY_MS = 1900;
  const EXIT_MS = 300;
  const SLOT_IN = 400;
  const SLOT_W = 150;
  const TITLE_ROOM = 1700;
  const R16_Y = i => 262 + i * 86;
  const QF_Y = k => (R16_Y(k * 2) + R16_Y(k * 2 + 1)) / 2;
  const SF_Y = k => (QF_Y(k * 2) + QF_Y(k * 2 + 1)) / 2;
  const FINAL_Y = (SF_Y(0) + SF_Y(1)) / 2;
  // Borda de fora de cada coluna (esquerda: começo do bloco; direita: fim do bloco) e início das entradas.
  const COLUMNS = {
    r16: { left: 140, right: 1780, y: R16_Y, start: 400 },
    qf: { left: 395, right: 1525, y: QF_Y, start: 900 },
    sf: { left: 630, right: 1290, y: SF_Y, start: 1250 }
  };
  const LABELS = [['OITAVAS', 210], ['QUARTAS', 470], ['SEMIFINAL', 700], ['FINAL', 960], ['SEMIFINAL', 1220], ['QUARTAS', 1450], ['OITAVAS', 1710]];
  const FINAL_BOX = { x: 880, y: FINAL_Y - 60, w: 160, h: 120, start: 1450 };

  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const clamp01 = v => Math.max(0, Math.min(1, v));
  // Curva do pacote da Globo, cubic-bezier(.42,0,0,1).
  const ease = t => {
    t = clamp01(t);
    if (t === 0 || t === 1) return t;
    let lo = 0, hi = 1, u = t;
    for (let i = 0; i < 30; i += 1) {
      u = (lo + hi) / 2;
      const x = 3 * (1 - u) * (1 - u) * u * 0.42 + u * u * u;
      if (x < t) lo = u; else hi = u;
    }
    return 3 * (1 - u) * u * u + u * u * u;
  };
  const span = (ms, from, to) => ease((ms - from) / (to - from));

  const make = (className, parent, tag = 'div') => {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  function textFont() {
    try {
      const hooks = window.PlacarModel3 && window.PlacarModel3.fontHooks;
      const family = hooks && hooks.font({ text: { font: 'texto' } });
      return family ? `"${family}", "Segoe UI", Arial, sans-serif` : '';
    } catch { return ''; }
  }

  let box = null;
  let refs = null;
  let onDone = null;
  let rafId = 0;
  let entryTimer = null;
  let holdTimer = null;
  let exitTimer = null;

  // Escudo do time (sem escudo ou imagem quebrada: a sigla num círculo).
  function crestNode(team, parent) {
    const fallback = () => {
      const badge = make('tvb-badge', null);
      badge.textContent = team.abbr;
      return badge;
    };
    if (!team.crest) return parent.appendChild(fallback());
    const img = make('tvb-crest', parent, 'img');
    img.alt = '';
    img.onerror = () => img.replaceWith(fallback());
    img.src = team.crest;
    return img;
  }

  // Bloco de um time: escudo, gols da ida e, com a volta jogada, os da volta na caixinha; pênaltis pequenos.
  function slotNode(team, x, y, right) {
    const slot = make(`tvb-slot${right ? ' is-right' : ''}${team && team.lost ? ' is-lost' : ''}`, refs.layer);
    slot.style.left = `${right ? x - SLOT_W : x}px`;
    slot.style.top = `${y - 22}px`;
    if (!team) { make('tvb-empty', slot); return slot; }
    crestNode(team, slot);
    make('tvb-goals', slot, 'span').textContent = team.leg1;
    if (team.leg2 !== '') make('tvb-leg2', slot, 'span').textContent = team.leg2;
    if (team.penalties !== '') make('tvb-pens', slot, 'span').textContent = `(${team.penalties})`;
    return slot;
  }

  function line(d, start) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('pathLength', '1');
    refs.svg.appendChild(path);
    refs.lines.push({ node: path, start });
  }

  // Colchete que junta dois blocos (y0, y1) e leva ao próximo; na direita, espelhado.
  function bracket(x, y0, y1, reach, right, start) {
    const s = right ? -1 : 1;
    const mid = (y0 + y1) / 2;
    line(`M${x} ${y0} H${x + 30 * s} V${y1} H${x} M${x + 30 * s} ${mid} H${x + reach * s}`, start);
  }

  function build(snap) {
    const root = document.getElementById('overlayRoot') || document.body;
    box = make('tvb-box', root);
    const family = textFont();
    if (family) box.style.fontFamily = family;
    const frame = make('tvb-frame', box);
    const title = make('tvb-title', box);
    const label = make('tvb-title-text', title, 'span');
    make('tvb-title-name', label, 'b').textContent = snap.title;
    make('tvb-title-kind', label, 'span').textContent = 'CHAVEAMENTO';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'tvb-lines');
    svg.setAttribute('width', '1920');
    svg.setAttribute('height', '1080');
    box.appendChild(svg);
    refs = { frame, title, label, svg, layer: make('tvb-layer', box), labels: [], slots: [], lines: [], final: null };
    LABELS.forEach(([text, x]) => {
      const node = make('tvb-phase', refs.layer);
      node.style.left = `${x}px`;
      node.textContent = text;
      refs.labels.push(node);
    });
    const rounds = snap.rounds;
    // Cada coluna: metade dos confrontos de cada lado, de cima para baixo (mandante em cima).
    [['r16', 4], ['qf', 2], ['sf', 1]].forEach(([key, half]) => {
      const column = COLUMNS[key];
      rounds[key].forEach((tie, index) => {
        const right = index >= half;
        const local = index % half;
        const x = right ? column.right : column.left;
        const at = column.start + local * 60;
        refs.slots.push({ node: slotNode(tie.home, x, column.y(local * 2), right), start: at, right });
        refs.slots.push({ node: slotNode(tie.away, x, column.y(local * 2 + 1), right), start: at, right });
      });
    });
    // Linhas: oitavas → quartas → semi → final.
    [0, 1, 2, 3].forEach(k => {
      bracket(300, R16_Y(k * 2), R16_Y(k * 2 + 1), 60, false, 700 + k * 60);
      bracket(1620, R16_Y(k * 2), R16_Y(k * 2 + 1), 60, true, 700 + k * 60);
    });
    [[0, 1], [2, 3]].forEach(([a], k) => {
      bracket(555, QF_Y(a), QF_Y(a + 1), 60, false, 1100 + k * 60);
      bracket(1365, QF_Y(a), QF_Y(a + 1), 60, true, 1100 + k * 60);
    });
    bracket(790, SF_Y(0), SF_Y(1), 90, false, 1400);
    bracket(1130, SF_Y(0), SF_Y(1), 90, true, 1400);
    refs.final = finalNode(rounds.final[0]);
  }

  // Final: o vencedor da semi 1 (lado esquerdo) à esquerda e o da semi 2 à direita.
  function finalNode(tie) {
    const node = make('tvb-final', refs.layer);
    Object.assign(node.style, { left: `${FINAL_BOX.x}px`, top: `${FINAL_BOX.y}px`, width: `${FINAL_BOX.w}px`, height: `${FINAL_BOX.h}px` });
    [tie && tie.home, tie && tie.away].forEach(team => {
      const cell = make(`tvb-final-team${team && team.lost ? ' is-lost' : ''}`, node);
      if (!team) return;
      crestNode(team, cell);
      const score = make('tvb-final-score', cell);
      make('tvb-goals', score, 'span').textContent = team.leg1;
      if (team.leg2 !== '') make('tvb-leg2', score, 'span').textContent = team.leg2;
      if (team.penalties !== '') make('tvb-pens', score, 'span').textContent = `(${team.penalties})`;
    });
    return node;
  }

  // Entrada: quadro acende, faixa abre do centro, rótulos; depois as colunas de fora para dentro, cada bloco chegando
  // do lado de fora, as linhas se desenhando até a próxima fase e, por último, o quadro da final.
  function applyEntry(ms) {
    if (!refs) return;
    const done = ms >= ENTRY_MS;
    const set = (node, opacity, transform) => {
      node.style.opacity = done ? '1' : String(opacity);
      node.style.transform = done || !transform ? '' : transform;
    };
    set(refs.frame, span(ms, 0, 400));
    const t = span(ms, 100, 550);
    refs.title.style.clipPath = done || t >= 1 ? '' : `inset(0 ${(50 * (1 - t)).toFixed(2)}% 0 ${(50 * (1 - t)).toFixed(2)}%)`;
    refs.labels.forEach(node => set(node, span(ms, 300, 700)));
    refs.slots.forEach(({ node, start, right }) => {
      const p = span(ms, start, start + SLOT_IN);
      set(node, p, p >= 1 ? '' : `translateX(${((right ? 24 : -24) * (1 - p)).toFixed(1)}px)`);
    });
    refs.lines.forEach(({ node, start }) => {
      const p = done ? 1 : span(ms, start, start + 350);
      node.style.strokeDasharray = p >= 1 ? '' : '1';
      node.style.strokeDashoffset = p >= 1 ? '' : String(1 - p);
    });
    const f = span(ms, FINAL_BOX.start, FINAL_BOX.start + 400);
    set(refs.final, f, f >= 1 ? '' : `scale(${(0.9 + 0.1 * f).toFixed(3)})`);
  }

  function squeeze() {
    refs.label.style.transform = '';
    if (refs.label.scrollWidth > TITLE_ROOM) refs.label.style.transform = `scaleX(${(TITLE_ROOM / refs.label.scrollWidth).toFixed(4)})`;
  }

  function clearHandles() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    clearTimeout(entryTimer);
    clearTimeout(holdTimer);
    entryTimer = holdTimer = null;
  }

  function start(snap, options = {}, done) {
    if (!snap || snap.kind !== 'full' || !snap.rounds) { if (done) done(); return false; }
    stop(false);
    onDone = done || null;
    build(snap);
    squeeze();
    const hold = () => {
      if (!options.fixed) holdTimer = setTimeout(() => stop(true), Math.max(1, Number(options.seconds) || 10) * 1000);
    };
    if (options.instant) { applyEntry(ENTRY_MS); hold(); return true; }
    const t0 = now();
    const mine = box;
    const finish = () => {
      if (box !== mine) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      clearTimeout(entryTimer);
      entryTimer = null;
      applyEntry(ENTRY_MS);
      hold();
    };
    const tick = ts => {
      if (box !== mine) return;
      const ms = (ts || now()) - t0;
      if (ms >= ENTRY_MS) { finish(); return; }
      applyEntry(ms);
      rafId = requestAnimationFrame(tick);
    };
    applyEntry(0);
    rafId = requestAnimationFrame(tick);
    entryTimer = setTimeout(finish, ENTRY_MS + 80);
    return true;
  }

  // Retirar: esmaece e só então avisa (o placar volta); animated = false some na hora.
  function stop(animated = true) {
    if (!box) return;
    clearHandles();
    const old = box;
    const done = onDone;
    box = null;
    refs = null;
    onDone = null;
    const end = () => { old.remove(); if (done) done(); };
    if (!animated) { clearTimeout(exitTimer); end(); return; }
    old.style.transition = `opacity ${EXIT_MS}ms ease-in`;
    old.style.opacity = '0';
    exitTimer = setTimeout(end, EXIT_MS);
  }

  window.PlacarTvBracket = {
    start,
    stop,
    active: () => Boolean(box),
    debug: () => ({ active: Boolean(box), slots: refs ? refs.slots.length : 0, lines: refs ? refs.lines.length : 0 }),
    setProgress: ms => { if (rafId) cancelAnimationFrame(rafId); rafId = 0; clearTimeout(entryTimer); applyEntry(ms); }
  };
})();
