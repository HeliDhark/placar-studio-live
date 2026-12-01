(function () {
  'use strict';

  // Tabela do Modelo SporTV (mockup aprovado em 2026-11-30: imagens-sportv/mockups/sportv-tabela-3.png). Completa: até 10
  // linhas por tela, no meio. Mini: o mesmo desenho no canto, no lugar do placar. Lugar e movimentos medidos quadro a quadro
  // no ar (D:\2026-11-30 13-40-22.mp4: entrada 15,05; troca de página 45,53; saída 88,40).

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
  // Título: "BRASILEIRÃO - 37ª RODADA" (o campeonato e o maior número de jogos), ou o grupo; ao vivo avisa.
  const shortName = name => text(name).replace(/^CAMPEONATO BRASILEIRO/i, 'BRASILEIRÃO');
  function titleOf(pageTitle, round, live) {
    const parts = text(pageTitle).split(' · ').filter(part => part !== 'AO VIVO');
    const name = shortName(parts[0]);
    const tail = parts.length > 1 ? parts[parts.length - 1] : live ? 'AO VIVO' : round > 0 ? `${round}ª RODADA` : '';
    return [name, tail, live && tail !== 'AO VIVO' ? 'AO VIVO' : ''].filter(Boolean).join(' - ');
  }
  function sportvTableSnapshot(snapshot, game, live = false) {
    if (!snapshot || !Array.isArray(snapshot.pages) || !snapshot.pages.length) return null;
    const teams = (game && game.teams) || {};
    const playing = snapshot.highlightTeams === false ? new Set() : new Set([teams.home && teams.home.catalogTeamId, teams.away && teams.away.catalogTeamId].filter(Boolean));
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
  // ---- Movimentos (1 = a tela toda aberta, do topo do cabeçalho ao pé da última linha) ----
  // Abre de um risco no meio e as linhas saem umas de trás das outras, na mesma curva da lista de reservas da escalação
  // (pedido do usuário em 2026-11-30: a cópia quadro a quadro do vídeo trazia os trechos parados dele).
  const ENTER_MS = 1050;
  const OUT_MS = 520;
  const SWAP_FADE = 85; // os números trocam por fusão
  const SWAP_MS = 400; // e o título rola para cima e volta de baixo
  const MIDDLE = 0.576;
  const glide = t => (t <= 0 ? 0 : t >= 900 ? 1 : (1 - Math.exp(-t / 135)) / (1 - Math.exp(-900 / 135)));
  const rest = (i, count) => (count > 1 ? 0.154 + (0.802 * i) / (count - 1) : 0.55);
  function enterAt(t, count) {
    const top = glide(t - 70);
    const bottom = glide(t);
    return { top: MIDDLE * (1 - top), bottom: MIDDLE + (1 - MIDDLE) * bottom, moved: Array.from({ length: count }, (_, i) => (MIDDLE - rest(i, count)) * (1 - glide(t - 60 - 9 * (count - 1 - i)))) };
  }
  function leaveAtShape(t, count) {
    const k = Math.pow(Math.max(0, Math.min(1, t / OUT_MS)), 3);
    return { top: MIDDLE * k, bottom: MIDDLE + (1 - MIDDLE) * (1 - k), moved: Array.from({ length: count }, (_, i) => (MIDDLE - rest(i, count)) * k) };
  }
  // Título na troca de página: quanto subiu (0 a 1 saindo por cima; depois vem de baixo, 1 a 0).
  function titleRoll(t) {
    if (t <= 0 || t >= SWAP_MS) return 0;
    if (t < 110) return -t / 110;
    const k = (t - 110) / (SWAP_MS - 110);
    return Math.pow(1 - k, 3);
  }

  window.PlacarSportvTableRules = { zoneColor, split, titleOf, sportvTableSnapshot, tableStep, enterAt, leaveAtShape, titleRoll, ENTER_MS, OUT_MS, SWAP_MS };
  if (typeof document === 'undefined') return;

  // ---- Desenho (medidas do print, em 1920 × 1080) ----
  const FULL = { x: 440, y: 208, head: 73, first: 80, step: 59.3, h: 56, pos: 82, name: 84, nameW: 434, p: 518, pW: 94, left: 612, cols: [636, 735, 833, 931], colW: [93, 93, 93, 93] };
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

  function fitTitle() {
    if (!el) return;
    el.title.style.transform = '';
    if (el.title.scrollWidth > 462) el.title.style.transform = `scaleX(${(462 / el.title.scrollWidth).toFixed(3)})`;
  }
  function buildRows(fade = false) {
    const data = snap.pages[page];
    if (el.old) { el.old.remove(); el.old = null; }
    if (fade) {
      el.old = el.body;
      el.oldTitle = el.title.textContent;
      el.body = make('sptv-tb-body', el.view);
    } else {
      el.body.textContent = '';
      el.title.textContent = data.title;
      fitTitle();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitTitle);
    }
    // Recorte com salto de posições (ao redor do jogo): um respiro entre os blocos.
    let gaps = 0;
    el.rows = data.rows.map((row, i) => {
      if (row.gap && i) gaps += 16;
      const y = FULL.first + i * FULL.step + gaps;
      const node = box(make(`sptv-tb-row${row.playing ? ' is-playing' : ''}`, el.body), 0, Math.round(y), 1000, FULL.h);
      node.style.zIndex = String(data.rows.length - i);
      const pos = label(box(make('sptv-tb-dark', node), 0, 0, FULL.pos, FULL.h), 'sptv-tb-pos', String(row.position), 0, 0, 80, 57, 37);
      pos.style.color = row.color;
      const name = box(make('sptv-tb-name', node), FULL.name, 0, FULL.nameW, FULL.h);
      label(name, 'sptv-tb-team', row.name, 26, 0, row.delta ? 345 : 385, 56, 37);
      if (row.delta) make(`sptv-tb-delta ${row.delta > 0 ? 'is-up' : 'is-down'}`, name);
      label(box(make('sptv-tb-cyan', node), FULL.p, 0, FULL.pW, FULL.h), 'sptv-tb-points', String(row.p), 0, 0, FULL.pW, 56, 37);
      if (snap.kind === 'full') row.stats.forEach((value, k) => label(box(make('sptv-tb-dark', node), FULL.cols[k], 0, FULL.colW[k], FULL.h), 'sptv-tb-num', String(value), 0, 0, 93, 57, 35));
      return { node, y };
    });
  }
  function build() {
    const root = document.getElementById('sportvTableRoot');
    if (!root) return false;
    if (el) el.node.remove();
    const full = snap.kind === 'full';
    el = { node: make('sptv-tb', root), rows: [], old: null, oldTitle: '' };
    el.view = box(make('sptv-tb-view', el.node), 0, 0, 1100, 900);
    const place = full ? FULL : MINI;
    Object.assign(el.node.style, { left: `${place.x}px`, top: `${place.y}px`, transform: full ? '' : `scale(${MINI.scale})` });
    el.body = make('sptv-tb-body', el.view);
    el.head = box(make('sptv-tb-head', el.view), 0, 0, FULL.left, FULL.head);
    el.titleBox = box(make('sptv-tb-titlebox', box(make('sptv-tb-titleclip', el.head), 0, 0, 510, FULL.head)), 0, 0, 510, FULL.head);
    el.title = make('sptv-tb-title', el.titleBox, 'span');
    label(el.head, 'sptv-tb-col', 'P', 518, 0, 94, 72, 37);
    el.colHeads = full ? HEADS.map((name, k) => { const cell = box(make('sptv-tb-head', el.view), FULL.cols[k], 0, FULL.colW[k], FULL.head); label(cell, 'sptv-tb-col', name, 0, 0, 93, 74, 37); return cell; }) : [];
    buildRows();
    return true;
  }
  // Um quadro: a janela (topo e pé) e cada linha; o cabeçalho anda com o topo e cobre as linhas.
  function paint(shape, roll = 0) {
    const last = el.rows[el.rows.length - 1];
    const height = last ? last.y + FULL.h + 2 : FULL.head;
    const top = shape.top * height;
    const bottom = shape.bottom * height;
    el.node.style.visibility = bottom - top > 0.5 ? '' : 'hidden';
    el.view.style.clipPath = `inset(${Math.max(0, top).toFixed(1)}px 0 ${Math.max(0, 900 - bottom).toFixed(1)}px 0)`;
    // O cabeçalho cresce até encostar na primeira linha.
    const first = el.rows[0];
    const headHeight = first ? Math.max(0, Math.min(FULL.head, first.y + FULL.h / 2 + shape.moved[0] * height - top - 23)) : FULL.head;
    [el.head, ...el.colHeads].forEach(cell => { cell.style.height = `${headHeight.toFixed(1)}px`; cell.style.transform = top > 0.2 ? `translateY(${top.toFixed(1)}px)` : ''; });
    el.titleBox.style.transform = roll ? `translateY(${(roll * 60).toFixed(1)}px)` : '';
    el.rows.forEach((row, i) => { const move = shape.moved[i] * height; row.node.style.transform = Math.abs(move) > 0.2 ? `translateY(${move.toFixed(1)}px)` : ''; });
  }
  // O título sai de baixo da emenda quando o cabeçalho já abriu, e volta para ela na saída.
  const titleIn = t => 1 - glide(t - 190);
  const titleOut = t => Math.pow(Math.max(0, Math.min(1, (t - 120) / 260)), 2);
  const still = () => ({ top: 0, bottom: 1.2, moved: el.rows.map(() => 0) });
  function frame() {
    if (!el) return;
    const at = now();
    const count = el.rows.length;
    const t = frozen ? frozen.t : at - start;
    if (frozen && frozen.out >= 0) { paint(leaveAtShape(frozen.out, count), titleOut(frozen.out)); return; }
    if (leaveAt) {
      const out = at - leaveAt;
      if (out >= OUT_MS) { end(); return; }
      paint(leaveAtShape(out, count), titleOut(out));
      return;
    }
    if (swapAt) {
      const passed = at - swapAt;
      if (page !== swapTo) { page = swapTo; buildRows(true); schedule(SWAP_MS); }
      const k = Math.min(1, passed / SWAP_FADE);
      el.rows.forEach(row => { row.node.style.opacity = k >= 1 ? '' : k.toFixed(3); });
      if (k >= 1 && el.old) { el.old.remove(); el.old = null; }
      // O título velho sobe com o texto velho; o novo vem de baixo.
      el.title.textContent = passed < 110 ? el.oldTitle : snap.pages[page].title;
      fitTitle();
      paint(still(), titleRoll(passed));
      if (passed >= SWAP_MS) { swapAt = 0; moving = false; }
      return;
    }
    if (t < 0) { el.node.style.visibility = 'hidden'; return; }
    paint(t >= ENTER_MS ? still() : enterAt(t, count), titleIn(t));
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
    el.old = null;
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
    // Outra tela cheia saindo: o pedido espera a vez.
    if (state.defer && !el) return;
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
        swapAt = 0;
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
