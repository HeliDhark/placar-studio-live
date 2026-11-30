(function () {
  'use strict';

  // Escalação do Modelo SporTV (mockup aprovado em 2026-11-30: imagens-sportv/mockups/sportv-escalacao-1/-2.png), copiada da
  // transmissão (D:\2026-11-01 18-10-29.mp4, 16:42–17:16): uma linha por vez com as fotos (na troca o campo rola: a linha
  // nova desce de cima), o campo inteiro com o técnico e os titulares ao lado, depois titulares e reservas; no fim as duas
  // listas abrem para os lados. "Quadro tático" começa direto no campo.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const CARD_NAME = 17;
  const LIST_NAME = 24;
  const shortName = name => { const P = window.Placar || {}; return P.shortPlayerName ? P.shortPlayerName(name) : name; };
  // Nome inteiro quando cabe; senão o curto.
  const fitName = (name, limit) => upper(text(name).length <= limit ? name : shortName(name));
  const person = player => ({ number: text(player.number), card: fitName(player.name, CARD_NAME), list: fitName(player.name, LIST_NAME), photo: text(player.photo), captain: Boolean(player.captain) });

  function sportvLineupSnapshot(game, side, module = {}) {
    const base = window.Placar.model3LineupSnapshot(game, side, module);
    if (!base.lines.length) return null;
    return {
      name: base.name, crest: base.crest, formation: base.formation,
      lines: base.lines.map(line => line.map(person)),
      bench: base.bench.map(person),
      coach: base.coach ? upper(base.coach.name) : ''
    };
  }
  // Telas de cada time, na ordem: as linhas (só na sequência), o campo com os titulares e as reservas (se houver).
  function lineupSteps(snapshots, presentation) {
    return snapshots.flatMap((snap, team) => [
      ...(presentation === 'sequence' ? snap.lines.map((_, line) => ({ team, kind: 'line', line })) : []),
      { team, kind: 'field' },
      ...(snap.bench.length ? [{ team, kind: 'lists' }] : [])
    ]);
  }
  // Cartões de uma linha: escala e centro x de cada um (linha de 5 encolhe um pouco; seis ou mais, o que couber).
  function cardRow(count) {
    const step = { 1: 0, 2: 480, 3: 431, 4: 399, 5: 316 }[count] || 1560 / count;
    const scale = count <= 4 ? 1 : Math.min(0.88, (step - 14) / 308);
    return { scale, xs: Array.from({ length: count }, (_, i) => 960 + (i - (count - 1) / 2) * step) };
  }
  // Lugar de cada jogador no campo de 643 × 886 (canto do quadrado de 118 × 130).
  function fieldSpots(lines) {
    const n = lines.length;
    const four = [721, 495, 270, 28];
    return lines.map((line, index) => {
      const y = n === 4 ? four[index] : n === 1 ? 721 : 721 - (index * 693) / (n - 1);
      const step = { 1: 0, 2: 230, 3: 182, 4: 160 }[line.length] || 124;
      return line.map((_, i) => ({ x: Math.round(321.5 + (i - (line.length - 1) / 2) * step - 61), y: Math.round(y) }));
    });
  }
  // Linhas das listas: 64 px com passo 69 (no ar); se passar do pé da tela, encolhem por igual.
  function listRow(count, top) {
    const step = Math.min(69, (1011 - top + 5) / Math.max(1, count));
    return { step, height: Math.max(20, step - 5) };
  }

  window.PlacarSportvLineupRules = { sportvLineupSnapshot, lineupSteps, cardRow, fieldSpots, listRow, fitName };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const ease = t => { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3); };
  const inout = t => { t = Math.max(0, Math.min(1, t)); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  const span = (t, a, b) => ease((t - a) / (b - a));
  const spanIO = (t, a, b) => inout((t - a) / (b - a));
  const mix = (a, b, k) => a + (b - a) * k;
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const box = (node, x, y, w, h) => { Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  const HEADER = { x: 166, y: 117, w: 1588, h: 107 };
  const PANEL = { x: 166, y: 258, w: 1588, h: 499 };
  const WORLD = 620;
  const FIELD_X = 390;
  const LIST_X = 1048;
  const PAN = -582;
  const BENCH_X = 966;
  const LIST_W = 484;
  const HOLD = { line: 4500, field: 5200, lists: 5200 };
  const OUT_MS = 320;
  const FADE_MS = 260;

  function image(parent, src, onFail) {
    const img = make('', parent, 'img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    const fail = () => { img.style.display = 'none'; if (onFail) onFail(); };
    if (!src) { fail(); return img; }
    img.onerror = () => { if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(src); } else fail(); };
    img.src = src;
    return img;
  }
  // Texto numa linha; o que não cabe aperta na largura.
  function label(parent, className, value, x, y, w, h, size) {
    const node = box(make(className, parent), x, y, w, h);
    Object.assign(node.style, { lineHeight: `${h}px`, fontSize: `${size}px` });
    const inner = make('', node, 'span');
    inner.textContent = value;
    const squeeze = () => { inner.style.transform = ''; inner.style.transformOrigin = ''; if (inner.scrollWidth > w) { inner.style.transformOrigin = '0 50%'; inner.style.transform = `scaleX(${(w / inner.scrollWidth).toFixed(3)})`; } };
    squeeze();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(squeeze);
    return node;
  }
  function captain(parent, x, y, size, dark) {
    const node = box(make(`sptv-lu-cap${dark ? ' is-dark' : ''}`, parent), x, y, size, size);
    Object.assign(node.style, { lineHeight: `${size}px`, fontSize: `${Math.round(size * 0.72)}px` });
    node.textContent = 'C';
  }

  let root = null;
  let el = null;
  let snaps = [];
  let steps = [];
  let index = 0;
  let stepStart = 0;
  let leaveAt = 0; // saída de um time (para o próximo ou para o fim)
  let closing = ''; // '' | 'sides' | 'fade'
  let auto = true;
  let done = null;
  let raf = 0;
  const now = () => performance.now();

  function buildCard(parent, player, x, scale) {
    const card = box(make('sptv-lu-card', parent), x - 154, 88, 308, 344);
    card.style.transform = scale === 1 ? '' : `scale(${scale.toFixed(3)})`;
    const photo = box(make('sptv-lu-photo', card), 0, 0, 308, 294);
    const big = label(card, 'sptv-lu-big', player.number, 10, 60, 288, 180, 150);
    const number = label(card, 'sptv-lu-number', player.number, 0, 222, 308, 64, 56);
    const noPhoto = () => { big.style.display = ''; number.style.display = 'none'; };
    big.style.display = 'none';
    image(photo, player.photo, noPhoto);
    const bar = box(make('sptv-lu-bar', card), 0, 294, 308, 50);
    label(bar, 'sptv-lu-name', player.card, player.captain ? 46 : 8, 0, player.captain ? 216 : 292, 50, 32);
    if (player.captain) captain(card, 264, 302, 34, false);
  }

  // O "mundo" das linhas: cada linha ocupa 620 px; o campo é contínuo (área embaixo, círculo no meio, área em cima).
  function buildLines(snap) {
    el.lines = make('sptv-lu-lines', el.stage);
    el.header = make('sptv-lu-header', el.lines);
    el.headIn = make('sptv-lu-headin', el.header);
    const crest = box(make('sptv-lu-crest', el.headIn), 0, 0, 145, 107);
    image(crest, snap.crest);
    label(el.headIn, 'sptv-lu-team', snap.name, 164, 0, 1000, 107, 64);
    label(el.headIn, 'sptv-lu-formation', snap.formation, 1164, 0, 350, 107, 43);
    el.panel = make('sptv-lu-panel', el.lines);
    el.world = make('sptv-lu-world', el.panel);
    const n = snap.lines.length;
    const top = line => (n - 1 - line) * WORLD;
    const art = (x, y, w, h, round) => { const node = box(make('sptv-lu-art', el.world), x, y, w, h); if (round) node.style.borderRadius = '50%'; };
    art(448, top(0) + 154, 691, 342, false);
    box(make('sptv-lu-artline', el.world), 0, top(0) + 489, 1588, 10);
    if (n > 2) {
      const below = Math.floor((n - 1) / 2);
      const center = top(below) - 60;
      art(534, center - 260, 520, 520, true);
      box(make('sptv-lu-artline', el.world), 0, center - 3, 1588, 7);
    }
    if (n > 1) art(448, top(n - 1) - 330, 691, 560, false);
    snap.lines.forEach((line, i) => {
      const row = box(make('sptv-lu-row', el.world), 0, top(i), 1588, 499);
      const place = cardRow(line.length);
      line.forEach((player, at) => buildCard(row, player, place.xs[at] - PANEL.x, place.scale));
    });
  }

  function buildField(snap) {
    el.field = box(make('sptv-lu-field', el.stage), FIELD_X, 77, 643, 934);
    label(el.field, 'sptv-lu-scheme', snap.formation, 0, 0, 136, 39, 24);
    const coach = box(make('sptv-lu-dark', el.field), 136, 0, 507, 39);
    if (snap.coach) label(coach, 'sptv-lu-coach', `TÉCNICO:  ${snap.coach}`, 14, 0, 479, 39, 20);
    const pitch = box(make('sptv-lu-pitch', el.field), 0, 48, 643, 886);
    const art = (x, y, w, h, round) => { const node = box(make('sptv-lu-art is-thin', pitch), x, y, w, h); if (round) node.style.borderRadius = '50%'; };
    art(0, 0, 643, 886);
    box(make('sptv-lu-artline', pitch), 0, 440, 643, 5);
    art(218, 340, 206, 206, true);
    art(184, 745, 276, 141);
    art(184, 0, 276, 137);
    const spots = fieldSpots(snap.lines);
    snap.lines.forEach((line, i) => line.forEach((player, at) => {
      const spot = spots[i][at];
      const token = box(make('sptv-lu-token', pitch), spot.x, spot.y, 122, 130);
      const photo = box(make('sptv-lu-photo', token), 2, 0, 118, 98);
      const bar = box(make('sptv-lu-bar', token), 0, 98, 122, 32);
      const number = label(bar, 'sptv-lu-number', player.number, 0, 0, 122, 32, 28);
      const big = label(token, 'sptv-lu-big', player.number, 6, 4, 110, 88, 52);
      const name = label(bar, 'sptv-lu-name', upper(player.card), 4, 0, 114, 32, 20);
      big.style.display = 'none';
      name.style.display = 'none';
      image(photo, player.photo, () => { big.style.display = ''; name.style.display = ''; number.style.display = 'none'; });
      if (player.captain) captain(token, 108, 84, 24, false);
    }));
  }

  function buildList(title, x, players, snap) {
    const list = box(make('sptv-lu-list', el.stage), x, 77, LIST_W, 934);
    const head = box(make('sptv-lu-dark', list), 0, 0, LIST_W, 39);
    label(head, 'sptv-lu-title', title, 20, 0, 440, 39, 22);
    const body = make('sptv-lu-body', list);
    let top = 51;
    const parts = [];
    if (snap) {
      top = 179;
      const team = box(make('sptv-lu-cell', body), 0, 48, LIST_W, 125);
      const crest = box(make('sptv-lu-crest', team), 0, 0, 115, 125);
      image(crest, snap.crest);
      label(team, 'sptv-lu-team', snap.name, 138, 0, 330, 125, 36);
      parts.push({ node: team, y: 48 });
    }
    const size = listRow(players.length, 77 + top);
    const k = Math.min(1, size.height / 64);
    players.forEach((player, i) => {
      const row = box(make('sptv-lu-cell', body), 0, top + i * size.step, LIST_W, size.height);
      const number = box(make('sptv-lu-cellnum', row), 0, 0, 64, size.height);
      label(number, 'sptv-lu-number', player.number, 2, 0, 60, size.height, Math.round(35 * k));
      label(row, 'sptv-lu-rowname', player.list, 82, 0, player.captain ? 270 : 390, size.height, Math.round(34 * k));
      if (player.captain) captain(row, LIST_W - 116, (size.height - 38 * k) / 2, Math.round(38 * k), true);
      parts.push({ node: row, y: top + i * size.step });
    });
    const height = top + players.length * size.step;
    return { list, head, body, parts, height };
  }

  function buildTeam(team) {
    if (el && el.stage) el.stage.remove();
    const snap = snaps[team];
    el = { stage: make('sptv-lu', root), team };
    if (steps.some(step => step.team === team && step.kind === 'line')) buildLines(snap);
    buildField(snap);
    el.starters = buildList('TITULARES', LIST_X, snap.lines.flat(), snap);
    el.bench = snap.bench.length ? buildList('RESERVAS', BENCH_X, snap.bench, null) : null;
  }

  // Lista descendo: o título abre para o lado e as linhas saem empilhadas de trás dele.
  function unfold(parts, t, from) {
    const head = span(t, from, from + 260);
    parts.head.style.clipPath = head >= 1 ? '' : `inset(0 ${((1 - head) * 100).toFixed(1)}% 0 0)`;
    const open = span(t, from + 180, from + 700);
    parts.body.style.clipPath = open >= 1 ? '' : `inset(44px 0 ${Math.max(0, 934 - 44 - (parts.height - 44) * open).toFixed(1)}px 0)`;
    parts.parts.forEach(part => { part.node.style.transform = open >= 1 ? '' : `translateY(${((open - 1) * (part.y - 44) * 0.5).toFixed(1)}px)`; });
    parts.body.style.opacity = t >= from + 180 ? '1' : '0';
  }

  function frame(at) {
    if (!el || !steps[index]) return;
    const step = steps[index];
    const prev = index > 0 && steps[index - 1].team === step.team ? steps[index - 1] : null;
    const t = at - stepStart;
    const snap = snaps[step.team];
    // Linhas.
    if (el.lines) {
      const toField = step.kind === 'field' && prev && prev.kind === 'line' && t < 260;
      el.lines.style.display = step.kind === 'line' || toField ? '' : 'none';
      if (step.kind === 'line') {
        const open = prev ? 1 : span(t, 0, 620);
        box(el.header, HEADER.x, mix(440, HEADER.y, open), HEADER.w, mix(24, HEADER.h, open));
        box(el.panel, PANEL.x, mix(464, PANEL.y, open), PANEL.w, mix(20, PANEL.h, open));
        el.headIn.style.opacity = prev ? '1' : String(span(t, 350, 700));
        const n = snap.lines.length;
        const pos = line => -(n - 1 - line) * WORLD;
        const y = prev ? mix(pos(prev.line), pos(step.line), spanIO(t, 0, 800)) : pos(step.line) + (1 - span(t, 120, 700)) * 120;
        el.world.style.transform = `translateY(${y.toFixed(1)}px)`;
        el.lines.style.transform = '';
        el.lines.style.opacity = '1';
      } else if (toField) {
        const k = span(t, 0, 260);
        el.lines.style.transform = `scale(${mix(1, 0.7, k).toFixed(3)})`;
        el.lines.style.opacity = '1';
      }
    }
    // Campo e titulares.
    const fieldOn = step.kind === 'field' || (step.kind === 'lists' && t < 650);
    el.field.style.display = fieldOn ? '' : 'none';
    const startersOn = step.kind === 'field' || step.kind === 'lists';
    el.starters.list.style.display = startersOn ? '' : 'none';
    if (el.bench) el.bench.list.style.display = step.kind === 'lists' ? '' : 'none';
    let pan = 0;
    if (step.kind === 'field') {
      // Corte, como no ar: o painel encolhe e o campo já aparece grande, encolhendo.
      const from = prev ? 260 : 0;
      const k = span(t, from, from + 560);
      const centered = 960 - 321.5 - FIELD_X;
      el.field.style.transform = `translateX(${(centered * (1 - k)).toFixed(1)}px) scale(${mix(prev ? 1.42 : 1.12, 1, k).toFixed(4)})`;
      el.field.style.opacity = prev ? (t >= from ? '1' : '0') : String(span(t, 0, 160));
      el.field.style.clipPath = k >= 1 ? '' : `inset(0 0 ${((1 - k) * 34).toFixed(1)}% 0)`;
      unfold(el.starters, t, from + 380);
    } else if (step.kind === 'lists') {
      pan = PAN * spanIO(t, 0, 620);
      el.field.style.transform = '';
      el.field.style.opacity = '1';
      el.field.style.clipPath = '';
      unfold(el.starters, 99999, 0);
      unfold(el.bench, t, 380);
    }
    // Saída: as listas (ou o campo e a lista) abrem para os lados; no meio das linhas, apaga.
    let out = 0;
    if (closing) {
      const k = (at - leaveAt) / (closing === 'sides' ? OUT_MS : FADE_MS);
      if (k >= 1) { finishLeave(); return; }
      if (closing === 'sides') out = k * k;
      else el.stage.style.opacity = String(Math.max(0, 1 - k));
    }
    el.field.style.left = `${FIELD_X + pan - 1100 * out}px`;
    const leftList = step.kind === 'lists';
    el.starters.list.style.left = `${LIST_X + pan + (leftList ? -1000 : 1000) * out}px`;
    if (el.bench) el.bench.list.style.left = `${BENCH_X + 1000 * out}px`;
    if (!closing && auto && t >= HOLD[step.kind]) advance();
  }

  function leave(kind) {
    if (closing) return;
    closing = kind;
    leaveAt = now();
  }
  let afterLeave = null;
  function finishLeave() {
    closing = '';
    const next = afterLeave;
    afterLeave = null;
    if (next) { next(); return; }
    end();
  }
  function end() {
    cancelAnimationFrame(raf);
    if (el && el.stage) el.stage.remove();
    const finish = done;
    el = null;
    steps = [];
    snaps = [];
    done = null;
    closing = '';
    if (finish) finish();
  }

  // Próxima tela (Avançar do painel, ou o tempo da tela): no fim do time, sai para o próximo ou termina.
  function advance() {
    if (!el || closing) return;
    const next = steps[index + 1];
    if (next && next.team === steps[index].team) { index += 1; stepStart = now(); return; }
    if (next) afterLeave = () => { index += 1; buildTeam(next.team); stepStart = now() + 250; };
    leave(steps[index].kind === 'line' ? 'fade' : 'sides');
  }

  function loop() {
    cancelAnimationFrame(raf);
    const tick = at => { frame(at); if (el) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
  }

  function start(snapshots, options, onDone) {
    if (el) { const keep = done; done = null; end(); done = keep; }
    root = document.getElementById('sportvLineupRoot');
    if (!root || !snapshots.length) { if (onDone) onDone(); return; }
    snaps = snapshots;
    steps = lineupSteps(snapshots, options.presentation);
    index = 0;
    auto = options.auto !== false;
    done = onDone || null;
    afterLeave = null;
    closing = '';
    buildTeam(0);
    stepStart = now();
    frame(stepStart);
    loop();
  }
  function stop(animated) {
    if (!el) return;
    if (!animated) { end(); return; }
    afterLeave = null;
    leave(steps[index].kind === 'line' ? 'fade' : 'sides');
  }

  // ---- Módulo de escalação da cena (o mesmo dos outros modelos) ----
  let seeded = false;
  let playId = null;
  let advanceId = 0;
  let gameId = null;
  const sidesFor = mode => (mode === 'both' ? ['home', 'away'] : [mode === 'away' ? 'away' : 'home']);

  function update(module = {}, game = null, active = false, onChange = null) {
    if (el && (!active || !game || game.id !== gameId)) stop(false);
    // Primeira leitura ou cena em outro modelo: só anota (não toca depois).
    if (!active || !seeded) {
      seeded = true;
      playId = module.playId;
      advanceId = module.advanceId || 0;
      return;
    }
    if (module.enabled !== true || !game) { if (el) stop(true); return; }
    if (module.playId !== playId) {
      playId = module.playId;
      advanceId = module.advanceId || 0;
      const snapshots = sidesFor(module.mode).map(side => sportvLineupSnapshot(game, side, module)).filter(Boolean);
      if (!snapshots.length) { if (el) stop(false); return; }
      gameId = game.id;
      start(snapshots, { presentation: module.presentation === 'sequence' ? 'sequence' : 'board', auto: module.auto !== false }, onChange);
      if (onChange) onChange();
      return;
    }
    if (!el) return;
    if ((module.auto !== false) !== auto) { auto = module.auto !== false; if (auto && !closing) stepStart = Math.max(stepStart, now() - HOLD[steps[index].kind] + 1500); }
    if ((module.advanceId || 0) !== advanceId) {
      advanceId = module.advanceId || 0;
      advance();
    }
  }

  window.PlacarSportvLineup = {
    update, stop, advance,
    busy: () => Boolean(el),
    debug: () => ({ running: Boolean(el), index, total: steps.length, step: steps[index] ? { ...steps[index] } : null, closing, auto })
  };
})();
