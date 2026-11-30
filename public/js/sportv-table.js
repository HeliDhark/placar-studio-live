(function () {
  'use strict';

  // Tabela do Modelo SporTV (mockup aprovado em 2026-11-30: imagens-sportv/mockups/sportv-tabela-3.png), medida num print
  // do ar (37ª rodada). Completa: até 10 linhas por tela, no meio. Mini: o mesmo desenho no canto, no lugar do placar.
  // O print não mostra movimento: a entrada e a saída são PROVISÓRIAS (barra do meio + linhas como a lista da escalação).

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const PER_PAGE = 10;
  const COLORS = { green: '#16f516', cyan: '#1fe9fa', yellow: '#fff500', red: '#f5183f', white: '#ffffff' };
  // Cor da posição: pelo nome da zona (como no ar); zona com outro nome fica com a cor do Banco, clareada se for escura.
  function zoneColor(color, zones) {
    const hex = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '';
    const zone = hex && (zones || []).find(item => item.color === hex);
    const name = text(zone && zone.name).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (/rebaix|descens|elimin/.test(name)) return COLORS.red;
    if (/\bpre\b|^pre-|play-?off|repescagem/.test(name)) return COLORS.cyan;
    if (/sul-?americana|conference|liga europa/.test(name)) return COLORS.yellow;
    if (/libertadores|oitavas|acesso|classific|campe|champions|promo|semi|quartas/.test(name)) return COLORS.green;
    if (!hex) return COLORS.white;
    let rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    for (let i = 0; i < 12 && 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2] < 120; i += 1) rgb = rgb.map(v => Math.round(v + (255 - v) * 0.18));
    return '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');
  }
  // Páginas de até 10 linhas, do mesmo tamanho (18 = 9 + 9), sem uma quase vazia no fim.
  function split(rows) {
    if (rows.length <= PER_PAGE) return [rows];
    const size = Math.ceil(rows.length / Math.ceil(rows.length / PER_PAGE));
    return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
  }
  // Título: o grupo, ou a rodada (o maior número de jogos); ao vivo avisa.
  function titleOf(pageTitle, round, live) {
    const parts = text(pageTitle).split(' · ').filter(part => part !== 'AO VIVO');
    const base = parts.length > 1 ? parts[parts.length - 1] : live ? '' : round > 0 ? `${round}ª RODADA` : 'CLASSIFICAÇÃO';
    return [base, live ? 'AO VIVO' : ''].filter(Boolean).join(' · ');
  }
  function sportvTableSnapshot(snapshot, game, live = false) {
    if (!snapshot || !Array.isArray(snapshot.pages) || !snapshot.pages.length) return null;
    const teams = (game && game.teams) || {};
    const playing = new Set([teams.home && teams.home.catalogTeamId, teams.away && teams.away.catalogTeamId].filter(Boolean));
    const round = Math.max(0, ...snapshot.pages.flat().map(row => Number(row.j) || 0));
    const pages = snapshot.pages.flatMap((rows, i) => split(rows).map(part => ({
      title: titleOf((snapshot.pageTitles || [])[i] || snapshot.title, round, live),
      rows: part.map(row => ({
        position: row.position, name: text(row.name) || text(row.abbr), color: zoneColor(row.color, snapshot.zones),
        p: row.p, stats: [row.j, row.w, row.sg, row.gf].map(value => (Number.isFinite(Number(value)) ? Math.round(Number(value)) : 0)),
        gap: Boolean(row.gap), playing: live && playing.has(row.teamId), delta: live ? Math.sign(Number(row.delta) || 0) : 0
      }))
    })));
    return { kind: snapshot.kind === 'full' ? 'full' : 'mini', pages };
  }
  // Pedido do painel: a primeira leitura só anota (a fixa ainda no ar volta parada); bloqueada, o pedido é gasto.
  function tableStep(memory, request, blocked) {
    const id = Number((request || {}).id) || 0;
    const show = Boolean(request && request.action === 'show');
    if (memory === null) return { memory: id, action: show && request.fixed && id && !blocked ? 'still' : '' };
    if (!id || id === memory) return { memory, action: '' };
    if (!show) return { memory: id, action: 'hide' };
    return { memory: id, action: blocked ? '' : 'show' };
  }
  // Movimento provisório: abertura do meio (0 a 1) e deslocamento de cada linha saindo de trás do título.
  const OPEN_MS = 340;
  const ROWS_AT = 240;
  const ROWS_MS = 800;
  const FOLD_MS = 240;
  const CLOSE_MS = 200;
  const OUT_MS = FOLD_MS + CLOSE_MS;
  const ENTER_MS = ROWS_AT + ROWS_MS;
  const clamp = value => Math.max(0, Math.min(1, value));
  const openAt = t => 1 - Math.pow(1 - clamp(t / OPEN_MS), 3);
  const closeAt = t => 1 - Math.pow(clamp((t - FOLD_MS) / CLOSE_MS), 2);
  // Quanto da lista está aberto na linha i (0 atrás do título, 1 no lugar).
  const rowIn = (t, i) => { const k = clamp((t - ROWS_AT - 13 * Math.max(0, i - 2)) / 560); return 1 - Math.pow(1 - k, 4); };
  const rowOut = t => 1 - Math.pow(clamp(t / FOLD_MS), 2);

  window.PlacarSportvTableRules = { zoneColor, split, titleOf, sportvTableSnapshot, tableStep, openAt, closeAt, rowIn, rowOut, ENTER_MS, OUT_MS };
  if (typeof document === 'undefined') return;

  // ---- Desenho (medidas do print, em 1920 × 1080) ----
  const FULL = { x: 459, y: 203, head: 72, first: 75.6, step: 57.82, h: 55, pos: 83, name: 84, nameW: 419, p: 503, pW: 94, left: 597, cols: [619, 716, 812, 908], colW: [92, 92, 91, 91] };
  const MINI = { x: 89, y: 138, scale: 0.66 };
  const HEADS = ['J', 'V', 'SG', 'GP'];
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const box = (node, x, y, w, h) => { Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }); return node; };
  const now = () => performance.now();
  let el = null;
  let snap = null;
  let page = 0;
  let start = 0;
  let leaveAt = 0;
  let swapAt = 0; // a página está dobrando para dar lugar a outra
  let swapTo = 0;
  let moving = false;
  let raf = 0;
  let timer = 0;
  let pageTimer = 0;
  let request = {};
  let gameId = null;
  let memory = null;
  let frozen = null;
  let onChange = null;

  function label(parent, className, value, x, y, w, h, size) {
    const node = box(make(className, parent), x, y, w, h);
    Object.assign(node.style, { lineHeight: `${h}px`, fontSize: `${size}px` });
    const inner = make('', node, 'span');
    inner.textContent = value;
    const squeeze = () => { inner.style.transform = ''; if (inner.scrollWidth > w) inner.style.transform = `scaleX(${(w / inner.scrollWidth).toFixed(3)})`; };
    squeeze();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(squeeze);
    return node;
  }

  function buildRows() {
    el.body.textContent = '';
    const data = snap.pages[page];
    el.title.textContent = data.title;
    // Título comprido (grupo, ao vivo) aperta na largura.
    el.title.style.transform = '';
    const fit = () => { if (el && el.title.scrollWidth > 450) el.title.style.transform = `scaleX(${(450 / el.title.scrollWidth).toFixed(3)})`; };
    fit();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    // Recorte com salto de posições (ao redor do jogo): um respiro entre os blocos.
    let gaps = 0;
    el.rows = data.rows.map((row, i) => {
      if (row.gap && i) gaps += 16;
      const y = FULL.first + i * FULL.step + gaps;
      const node = box(make(`sptv-tb-row${row.playing ? ' is-playing' : ''}`, el.body), 0, Math.round(y), 1000, FULL.h);
      node.style.zIndex = String(data.rows.length - i);
      const pos = label(box(make('sptv-tb-dark', node), 0, 0, FULL.pos, FULL.h), 'sptv-tb-pos', String(row.position), 0, 0, 82, 56, 37);
      pos.style.color = row.color;
      const name = box(make('sptv-tb-name', node), FULL.name, 0, FULL.nameW, FULL.h);
      label(name, 'sptv-tb-team', row.name, 24, 0, row.delta ? 340 : 375, 54, 37);
      if (row.delta) make(`sptv-tb-delta ${row.delta > 0 ? 'is-up' : 'is-down'}`, name);
      label(box(make('sptv-tb-cyan', node), FULL.p, 0, FULL.pW, FULL.h), 'sptv-tb-points', String(row.p), 0, 0, FULL.pW, 54, 37);
      if (snap.kind === 'full') row.stats.forEach((value, k) => label(box(make('sptv-tb-dark', node), FULL.cols[k], 0, FULL.colW[k], FULL.h), 'sptv-tb-num', String(value), 0, 0, 89, 56, 35));
      return { node, y };
    });
  }
  function build() {
    const root = document.getElementById('sportvTableRoot');
    if (!root) return false;
    if (el) el.node.remove();
    const full = snap.kind === 'full';
    el = { node: make('sptv-tb', root), rows: [] };
    const place = full ? FULL : MINI;
    Object.assign(el.node.style, { left: `${place.x}px`, top: `${place.y}px`, transform: full ? '' : `scale(${MINI.scale})` });
    el.body = make('sptv-tb-body', el.node);
    el.head = box(make('sptv-tb-head', el.node), 0, 0, FULL.left, FULL.head);
    el.title = make('sptv-tb-title', el.head, 'span');
    label(el.head, 'sptv-tb-col', 'P', 506, 0, 94, 72, 37);
    el.colHeads = full ? HEADS.map((name, k) => { const cell = box(make('sptv-tb-head', el.node), FULL.cols[k], 0, FULL.colW[k], FULL.head); label(cell, 'sptv-tb-col', name, 0, 0, 90, 74, 37); return cell; }) : [];
    buildRows();
    return true;
  }
  // Um quadro: open = cabeçalho aberto do meio; rows(i) = linha i no lugar.
  function paint(open, rows) {
    const clip = value => (value >= 1 ? '' : `inset(0 ${((1 - value) * 50).toFixed(2)}%)`);
    el.head.style.clipPath = clip(open);
    el.colHeads.forEach(cell => { cell.style.clipPath = clip(open); });
    el.node.style.visibility = open > 0 ? '' : 'hidden';
    el.rows.forEach((row, i) => {
      const k = rows(i);
      row.node.style.transform = k >= 1 ? '' : `translateY(${((k - 1) * (row.y + 10)).toFixed(1)}px)`;
      row.node.style.visibility = k > 0.02 ? '' : 'hidden';
    });
  }
  function frame() {
    if (!el) return;
    const at = now();
    const t = frozen ? frozen.t : at - start;
    if (frozen && frozen.out >= 0) { paint(closeAt(frozen.out), () => rowOut(frozen.out)); return; }
    if (leaveAt) {
      const out = at - leaveAt;
      if (out >= OUT_MS) { end(); return; }
      paint(closeAt(out), () => rowOut(out));
      return;
    }
    if (swapAt) {
      const out = at - swapAt;
      if (out < FOLD_MS) { paint(1, () => rowOut(out)); return; }
      swapAt = 0;
      page = swapTo;
      start = at - ROWS_AT;
      buildRows();
      schedule(ROWS_MS);
      paint(1, i => rowIn(ROWS_AT, i));
      return;
    }
    paint(openAt(t), i => rowIn(t, i));
    if (!frozen && t > ENTER_MS) moving = false;
  }
  // Os tempos vêm do relógio (o navegador pode parar de pedir quadros).
  function run() {
    moving = true;
    cancelAnimationFrame(raf);
    clearInterval(timer);
    const step = () => { if (!el || !moving) return; frame(); raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    timer = setInterval(() => { if (!el || !moving) clearInterval(timer); else frame(); }, 80);
  }
  // Cada página fica `seconds`; a última sai (ou fica, se fixa).
  function schedule(wait) {
    clearTimeout(pageTimer);
    const last = page >= snap.pages.length - 1;
    if (last && request.fixed) return;
    pageTimer = setTimeout(() => { if (page < snap.pages.length - 1) go(page + 1); else hide(true); }, wait + Math.max(1, Number(request.seconds) || 8) * 1000);
  }
  function go(index) {
    if (!el || leaveAt || index < 0 || index >= snap.pages.length || index === page) return;
    swapTo = index;
    swapAt = now();
    clearTimeout(pageTimer);
    run();
  }
  function end() {
    clearTimeout(pageTimer);
    clearInterval(timer);
    cancelAnimationFrame(raf);
    if (el) el.node.remove();
    const was = Boolean(el);
    el = null;
    snap = null;
    leaveAt = 0;
    swapAt = 0;
    moving = false;
    frozen = null;
    if (was && onChange) onChange();
  }
  function hide(animated) {
    if (!el) return;
    if (!animated) { end(); return; }
    if (leaveAt) return;
    clearTimeout(pageTimer);
    swapAt = 0;
    leaveAt = now();
    run();
  }
  const read = (game, state) => {
    const S = window.PlacarStandings;
    const wanted = request.groupId === 'grid' ? { ...request, groupId: 'all' } : request;
    return sportvTableSnapshot(S ? S.tableSnapshot(state.catalog, wanted, game, state.liveRounds || {}, { detail: true }) : null, game, Boolean(request.live));
  };
  function show(game, state, still) {
    const next = read(game, state);
    if (!next) return;
    const replaced = Boolean(el);
    if (el) { clearTimeout(pageTimer); el.node.remove(); el = null; }
    snap = next;
    page = 0;
    gameId = game.id;
    leaveAt = 0;
    swapAt = 0;
    if (!build()) { snap = null; return; }
    // O placar sai antes; a mini espera ele sair inteiro, porque entra no mesmo canto.
    const wait = !state.covered || replaced || still ? 0 : snap.kind === 'mini' ? 1500 : 450;
    start = still ? now() - ENTER_MS - 1 : now() + wait;
    schedule(still ? 0 : ENTER_MS + wait);
    frame();
    run();
    if (onChange) onChange();
  }

  // Cada atualização do overlay. state: { active, blocked, covered (placar no ar), catalog, liveRounds, onChange }
  function update(nextRequest, game, state) {
    onChange = state.onChange || onChange;
    if (!state.active || !game) { memory = Number((nextRequest || {}).id) || 0; if (el) end(); return; }
    if (el && (game.id !== gameId || state.blocked)) end();
    const step = tableStep(memory, nextRequest, state.blocked);
    memory = step.memory;
    if (step.action === 'hide') hide(true);
    else if (step.action) { request = nextRequest; show(game, state, step.action === 'still'); }
    else if (el && !leaveAt) {
      // Número novo com a tabela no ar (ao vivo, correção no Banco): troca os dados parada, sem mexer na página.
      const next = read(game, state);
      if (next && JSON.stringify(next) !== JSON.stringify(snap)) {
        snap = next;
        page = Math.min(page, snap.pages.length - 1);
        swapTo = Math.min(swapTo, snap.pages.length - 1);
        buildRows();
        frame();
      }
    }
  }

  window.PlacarSportvTable = {
    update, hide,
    busy: () => Boolean(el),
    page: step => go(page + (Number(step) < 0 ? -1 : 1)),
    freeze: (t, out = -1) => { frozen = t === null ? null : { t, out }; frame(); if (t === null) run(); },
    debug: () => ({ on: Boolean(el), kind: snap ? snap.kind : null, page: snap ? page + 1 : 0, pages: snap ? snap.pages.length : 0, leaving: Boolean(leaveAt), memory })
  };
})();
