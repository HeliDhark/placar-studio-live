(function () {
  'use strict';

  // Tabelas do Modelo 3 (mini de 10 linhas e completa de 20), num canvas próprio em tela cheia: a mini convive com o
  // placar. Linhas a mais que o recorte somem; cada linha é achada pela altura da camada (ou da caixa em que está presa).
  const { drawScene } = window.PlacarModel3Render;
  const timelines = window.PlacarModel3Timelines || {};
  const PROJECTS = { mini: 'miniTabela', full: 'tabela' };
  const TIMES = { mini: { inEnd: 1720, outFrom: 12950, rest: 6000 }, full: { inEnd: 2049, outFrom: null, rest: 1900 } };
  const FADE_MS = 400;
  const NEUTRAL = '#ff545356';
  // Largura do nome: na mini 280; na completa o nome tem que parar antes da caixa dos pontos (nome grande comprime).
  const NAME_WIDTH = { mini: 280, full: 222 };
  const ZONE_COLORS = ['#ff17bc4b', '#ff1cbd8f', '#ff0c70b3', '#ff545356', '#ff605f61', '#ffb6001b'];
  const TITLES = ['BRASILEIRÃO', 'NOME DO CAMPEONATO'];
  const ARROW_UP = '#24b801';
  const ARROW_DOWN = '#e8141c';
  const BADGE_GAP = 6;
  const MINI_TITLE_WIDTH = 136;
  const LIME = '#ffcdfe92';
  const MINI_RIGHT = 410;
  // Título curto da mini (como "BRASILEIRÃO" na Globo): sem "CAMPEONATO" na frente e sem o " · AO VIVO".
  const SHORT_TITLES = { 'CAMPEONATO BRASILEIRO': 'BRASILEIRÃO', 'BRASILEIRO SÉRIE A': 'BRASILEIRÃO', 'CAMPEONATO BRASILEIRO SÉRIE A': 'BRASILEIRÃO' };
  const miniTitle = title => {
    const parts = String(title || '').split(' · ').filter(part => part !== 'AO VIVO');
    parts[0] = SHORT_TITLES[parts[0]] || parts[0].replace(/^CAMPEONATO\s+/, '');
    return parts.join(' · ');
  };
  // Completa: o projeto do pacote é parado (camadas de 16 a 2048 ms). A cena fica num instante fixo e a entrada é uma
  // cortina: título e cabeçalho primeiro, depois as linhas uma a uma (como a chave da copa).
  const FULL_SCENE_MS = 1000;
  const FULL_IN = { background: 500, first: 300, step: 60, row: 450 };
  const FULL_X = [140, 770];
  const FULL_ROW_HALF = 24;
  const ease = t => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
  const fullInEnd = count => (count ? FULL_IN.first + (count - 1) * FULL_IN.step + FULL_IN.row : FULL_IN.background);
  const inEndOf = (kind, rows) => (kind === 'full' ? fullInEnd((rows || []).length) : TIMES.mini.inEnd);

  let element = null;
  let supersamplingEnabled = false;
  let scale = 1;
  let run = null;
  let frame = 0;
  let timer = 0;

  const valueAt = (keys, ms) => { if (!keys || !keys.length) return null; let value = keys[0].v; for (const key of keys) if (key.t <= ms) value = key.v; return value; };
  const hex = color => /^#[0-9a-f]{6}$/i.test(color || '') ? `#ff${color.slice(1)}` : color;

  // Mapa de linhas de cada projeto: linha (0…) de cada camada pela altura no repouso; x local para os números.
  const layouts = {};
  function layout(kind) {
    if (layouts[kind]) return layouts[kind];
    const scene = timelines[PROJECTS[kind]];
    if (!scene) return null;
    const rest = TIMES[kind].rest;
    const byId = new Map(scene.layers.map(layer => [layer.id, layer]));
    const anchorOf = layer => (layer.parent && byId.get(layer.parent)) || layer;
    const yOf = layer => (valueAt(anchorOf(layer).tracks.location, rest) || [0, 0])[1];
    // Linhas = alturas das caixas de nome (completa: caixas pretas; mini: painéis escuros).
    const rowColor = kind === 'full' ? '#ff000000' : '#ff161616';
    const rows = [...new Set(scene.layers.filter(layer => layer.kind === 'shape' && String(layer.fill && layer.fill.color).toLowerCase() === rowColor).map(layer => Math.round(yOf(layer))))].sort((a, b) => a - b);
    const rowOf = new Map();
    scene.layers.forEach(layer => {
      const y = yOf(layer);
      const index = rows.findIndex(rowY => Math.abs(rowY - y) <= 12);
      if (index >= 0 && !TITLES.includes(String(layer.text && layer.text.content || '').trim())) rowOf.set(layer, index);
    });
    layouts[kind] = { scene, rows, rowOf, parentOf: layer => layer.parent && byId.get(layer.parent) };
    return layouts[kind];
  }

  // Classificação ao vivo: selo "▲N"/"▼N" (branco sobre verde/vermelho) logo à direita do fim de cada linha.
  function drawBadges(ctx, marks, rows) {
    Object.entries(marks).forEach(([index, mark]) => {
      const entry = rows[index];
      if (!entry || !entry.delta) return;
      const height = Math.max(14, mark.half * 2 - 6);
      const width = height * 2.1;
      const x = mark.right + BADGE_GAP;
      const y = mark.y - height / 2;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = entry.delta > 0 ? ARROW_UP : ARROW_DOWN;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, width, height, 4);
      else ctx.rect(x, y, width, height);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.round(height * 0.62)}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${entry.delta > 0 ? '▲' : '▼'}${Math.abs(entry.delta)}`, x + width / 2, mark.y + 1);
      ctx.restore();
    });
  }

  function makeBind(kind, data, rows, marks = {}) {
    const map = layout(kind);
    const fonts = (window.PlacarModel3 && window.PlacarModel3.fontHooks) || {};
    const row = layer => (map.rowOf.has(layer) ? map.rowOf.get(layer) : -1);
    const item = layer => rows[row(layer)] || null;
    const x = layer => (valueAt(layer.tracks.location, TIMES[kind].rest) || [0])[0];
    const parentColor = layer => { const parent = map.parentOf(layer); return parent ? String(parent.fill && parent.fill.color).toLowerCase() : ''; };
    const colorOf = layer => String(layer.fill && layer.fill.color || '').toLowerCase();
    // Mini como na transmissão da Globo: só a coluna P (a caixa branca do J, o número e o cabeçalho J somem).
    const miniJ = layer => kind === 'mini' && ((layer.kind === 'shape' && colorOf(layer) === '#ffffffff' && row(layer) >= 0)
      || (layer.kind === 'text' && ['00', 'J'].includes(String(layer.text.content).trim()) && x(layer) >= 410));
    return {
      text(layer, original) {
        const content = String(original || '').trim();
        if (TITLES.includes(content)) return kind === 'mini' ? miniTitle(data.title) : data.title;
        const entry = item(layer);
        if (!entry) return original;
        if (content === 'CLU') return entry.abbr;
        if (content === 'NOME DO TIME') return String(entry.name || '').toLocaleUpperCase('pt-BR');
        if (/^\d+$/.test(content) && content !== '00') return String(entry.position);
        if (content === '00') {
          if (kind === 'mini') return String(x(layer) < 410 ? entry.p : entry.j);
          if (parentColor(layer) === '#ff000000') return String(entry.p);
          const at = x(layer);
          return String(at < -45 ? entry.j : at < 0 ? entry.w : at < 48 ? entry.sg : entry.gf);
        }
        return original;
      },
      hidden: layer => (row(layer) >= 0 && !item(layer)) || miniJ(layer),
      fill(layer, original, context) {
        const color = String(original || '').toLowerCase();
        const entry = item(layer);
        // Mini: pontos em branco e a sigla dos times do jogo em verde-limão (como na transmissão).
        if (kind === 'mini' && entry && layer.kind === 'text') {
          const content = String(layer.text.content).trim();
          if (content === '00') return '#ffffffff';
          if (content === 'CLU' && entry.inGame) return LIME;
        }
        // Fim da linha (painel escuro na mini; caixa J/V/SG/GP na completa): onde o selo ao vivo encosta.
        if (entry && context && color === (kind === 'mini' ? '#ff161616' : '#ffe3dee4')) {
          const m = context.getTransform();
          const [w, h] = layer.size || [100, 100];
          marks[row(layer)] = { right: m.e + Math.abs(m.a) * w, y: m.f, half: Math.abs(m.d) * h };
        }
        if (entry && ZONE_COLORS.includes(color)) return entry.color ? hex(entry.color) : NEUTRAL;
        return original;
      },
      // Vaga garantida: o número continua centralizado na caixa e a bolinha fica à direita dele.
      drawn(layer, content, context, x, width) {
        const original = String(layer.text && layer.text.content || '').trim();
        const entry = item(layer);
        if (!entry || !entry.guaranteed || !/^\d+$/.test(original) || original === '00') return;
        context.save();
        context.textAlign = 'left';
        const match = String(context.font).match(/(\d+(?:\.\d+)?)px/);
        // Mesma linha de base do número (o render centraliza pela altura das maiúsculas).
        const capHeight = context.measureText('H').actualBoundingBoxAscent || (match ? Number(match[1]) : 20) * 0.7;
        context.fillText('•', x + width / 2 + (match ? Number(match[1]) : 20) * 0.08, capHeight / 2);
        context.restore();
      },
      fitWidth(layer, content, context) {
        const original = String(layer.text && layer.text.content || '').trim();
        // Título da mini (com " · GRUPO A" ou " · AO VIVO") encolhe para caber na barra.
        if (kind === 'mini' && TITLES.includes(original)) return MINI_TITLE_WIDTH / (Math.abs(context.getTransform().a) || 1);
        if (original !== 'NOME DO TIME') return 0;
        return NAME_WIDTH[kind] / (Math.abs(context.getTransform().a) || 1);
      },
      font: fonts.font,
      weight: fonts.weight
    };
  }

  // Completa: cada parte (fundo, linha 1, linha 2…) com a sua cortina; as outras camadas ficam escondidas nessa passada.
  function paintFull(ctx, map, data, rows, ms, marks) {
    const base = makeBind('full', data, rows, marks);
    const parts = [{ row: -1, start: 0, duration: FULL_IN.background }, ...rows.map((_, row) => ({ row, start: FULL_IN.first + row * FULL_IN.step, duration: FULL_IN.row }))];
    parts.forEach(part => {
      const progress = ease((ms - part.start) / part.duration);
      if (progress <= 0) return;
      ctx.save();
      if (progress < 1) {
        ctx.beginPath();
        if (part.row < 0) ctx.rect(0, 0, 1920 * progress, 1080);
        else {
          const y = map.rows[part.row];
          ctx.rect(FULL_X[0], y - FULL_ROW_HALF, (FULL_X[1] - FULL_X[0]) * progress, FULL_ROW_HALF * 2);
        }
        ctx.clip();
      }
      const bind = { ...base, hidden: layer => (part.row < 0 ? map.rowOf.has(layer) : map.rowOf.get(layer) !== part.row) || base.hidden(layer) };
      drawScene(ctx, map.scene, FULL_SCENE_MS, bind);
      ctx.restore();
    });
  }

  function paint(ctx, kind, data, rows, ms, marks) {
    const map = layout(kind);
    if (kind === 'full') paintFull(ctx, map, data, rows, ms, marks);
    else {
      // Sem a coluna J, o cabeçalho azul termina junto com as linhas (corte no fim do painel dos pontos).
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, MINI_RIGHT, 1080);
      ctx.clip();
      drawScene(ctx, map.scene, ms, makeBind(kind, data, rows, marks));
      ctx.restore();
    }
  }

  function currentMs() {
    if (!run) return 0;
    const segment = run.segment;
    if (!segment) return run.ms;
    return Math.min(segment.to, segment.from + (performance.now() - segment.startedAt) / scale);
  }

  function draw() {
    if (!element) return;
    const ctx = element.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, element.width || 1920, element.height || 1080);
    if (!run) return;
    const map = layout(run.kind);
    if (!map) return;
    ctx.save();
    if (run.fade) ctx.globalAlpha = Math.max(0, 1 - (performance.now() - run.fade.startedAt) / (FADE_MS * scale));
    const rows = run.snapshot.pages[run.page] || [];
    const marks = {};
    // Todos os grupos: cada página com o título do seu grupo.
    const title = (run.snapshot.pageTitles || [])[run.page] || run.snapshot.title;
    paint(ctx, run.kind, { ...run.snapshot, title }, rows, currentMs(), marks);
    if (run.phase === 'hold') drawBadges(ctx, marks, rows);
    ctx.restore();
  }

  function loop() {
    frame = 0;
    if (!run) return;
    draw();
    tick();
    if (run && (run.segment || run.fade)) frame = requestAnimationFrame(loop);
  }

  function tick() {
    if (!run) return;
    if (run.fade) {
      if (performance.now() - run.fade.startedAt >= FADE_MS * scale) { const then = run.fade.then; run.fade = null; then(); }
      return;
    }
    if (!run.segment || currentMs() < run.segment.to) return;
    const segment = run.segment;
    run.ms = segment.to;
    run.segment = null;
    if (segment.then) segment.then();
    draw();
  }

  function wake(delay) {
    clearTimeout(timer);
    timer = setTimeout(() => { if (run) { tick(); if (run && (run.segment || run.fade) && !frame) frame = requestAnimationFrame(loop); } }, delay);
    if (!frame) frame = requestAnimationFrame(loop);
  }

  function play(from, to, phase, then) {
    run.phase = phase;
    run.ms = from;
    run.segment = { from, to, startedAt: performance.now(), then };
    wake((to - from) * scale + 20);
    draw();
  }

  function fadeOut(then) {
    run.phase = 'out';
    run.fade = { startedAt: performance.now(), then };
    wake(FADE_MS * scale + 20);
    draw();
  }

  function finish() {
    const done = run && run.onDone;
    run = null;
    clearTimeout(timer);
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    draw();
    if (done) done();
  }

  // Saída da página atual; depois a próxima página entra ou termina.
  function leave() {
    if (!run) return;
    const next = () => {
      if (!run) return;
      if (!run.stopping && run.page < run.snapshot.pages.length - 1) { run.page += 1; enter(); }
      else finish();
    };
    const times = TIMES[run.kind];
    if (times.outFrom != null) play(times.outFrom, layout(run.kind).scene.duration, 'out', next);
    else fadeOut(next);
  }

  function atHold() {
    if (!run) return;
    run.phase = 'hold';
    run.ms = inEndOf(run.kind, run.snapshot.pages[run.page]);
    if (run.stopping) return leave();
    draw();
    const lastPage = run.page >= run.snapshot.pages.length - 1;
    if (run.fixed && lastPage) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (run && run.phase === 'hold') leave(); }, run.seconds * 1000 * scale);
  }

  function enter() { play(0, inEndOf(run.kind, run.snapshot.pages[run.page]), 'in', atHold); }

  function start(snapshot, options = {}, onDone) {
    if (run) finish();
    if (!snapshot || !snapshot.pages || !snapshot.pages.length || !layout(snapshot.kind)) { if (onDone) onDone(); return; }
    run = { kind: snapshot.kind, snapshot, page: 0, seconds: Number(options.seconds) || 8, fixed: Boolean(options.fixed), onDone, ms: 0, segment: null, fade: null, phase: null, stopping: false };
    if (options.instant) { run.page = snapshot.pages.length - 1; return atHold(); }
    enter();
  }

  // Retirar: entrando, sai logo depois da entrada; parada, toca a saída. animated = false some na hora.
  function stop(animated = true) {
    if (!run) return;
    if (!animated) return finish();
    run.stopping = true;
    if (run.phase === 'hold') leave();
  }

  window.PlacarModel3Table = {
    mount(root) {
      if (element) return;
      element = document.createElement('canvas');
      element.width = 1920;
      element.height = 1080;
      element.className = 'model3-table-canvas';
      root.appendChild(element);
      if (supersamplingEnabled && window.Placar && window.Placar.applyCanvasSupersampling) {
        window.Placar.applyCanvasSupersampling(element, true);
      }
    },
    setSupersampling(enabled) {
      supersamplingEnabled = Boolean(enabled);
      if (element && window.Placar && window.Placar.applyCanvasSupersampling) {
        if (window.Placar.applyCanvasSupersampling(element, supersamplingEnabled) && run) draw();
      }
    },
    start, stop,
    timing: (snapshot, pageIndex = 0) => ({ inEnd: inEndOf(snapshot.kind, (snapshot.pages || [])[pageIndex]) }),
    active: () => Boolean(run),
    setTimeScale(value) { scale = Number(value) > 0 ? Number(value) : 1; },
    drawAt(snapshot, ms, pageIndex = 0) {
      if (!element || !snapshot || !layout(snapshot.kind)) return false;
      const ctx = element.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, element.width || 1920, element.height || 1080);
      const rows = snapshot.pages[pageIndex] || [];
      const marks = {};
      paint(ctx, snapshot.kind, snapshot, rows, ms, marks);
      drawBadges(ctx, marks, rows);
      return true;
    },
    debug: () => ({ active: Boolean(run), phase: run ? run.phase : null, page: run ? run.page : null, kind: run ? run.kind : null })
  };
})();
