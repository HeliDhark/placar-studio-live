(function () {
  'use strict';

  // Copas no Modelo 3: a chave do pacote (quartas → final) e a lista de confrontos de uma fase, num canvas próprio em
  // tela cheia. O projeto do pacote é parado; a entrada é uma cortina por confronto (recorte que cresce de fora para
  // dentro), no espírito das linhas da tabela. A lista é montada com as peças da chave (bloco do mandante e o espelhado).
  const { drawScene } = window.PlacarModel3Render;
  const timelines = window.PlacarModel3Timelines || {};
  const PROJECT = 'mataMata';
  const STATIC_MS = 1000;
  const BG_IN = 500;
  const FIRST = 300;
  const STEP = 90;
  const SLOT_IN = 450;
  const FADE_MS = 400;
  // Retângulo do bloco do time na cena dele (escudo até os pênaltis; os tamanhos do pacote são metades: escudo de 74 px).
  const SLOT_RECT = { x0: 96, y0: 812, x1: 316, y1: 890 };
  // Lista: blocos 10% maiores que na chave, linhas centralizadas na altura do painel (middle).
  const LIST = { scale: 1.1, gap: 14, middle: 565, rowStep: 92, perColumn: 8, columns: [520, 1400], single: 960 };
  const COLUMN_LABELS = ['QUARTAS', 'SEMIFINAL', 'FINAL'];
  // Linhas da chave: entram com o confronto para onde levam.
  const LINES = { 'Grupo 2': 'sf_1', 'Grupo 2 Copy': 'sf_2', 'Grupo 1': 'final_1', 'Grupo 1 Copy': 'final_1' };
  const GAMES = [[/^Jogo (\d) \(Quartas\)$/, 'qf'], [/^Jogo (\d) \(Semi\)$/, 'sf'], [/^Jogo final$/, 'final']];

  let element = null;
  let supersamplingEnabled = false;
  let scale = 1;
  let run = null;
  let frame = 0;
  let timer = 0;
  const images = new Map();
  const crests = new Map();

  const valueAt = (keys, ms) => { if (!keys || !keys.length) return null; let value = keys[0].v; for (const key of keys) if (key.t <= ms) value = key.v; return value; };
  const hex = color => /^#[0-9a-f]{6}$/i.test(color || '') ? `#ff${color.slice(1)}` : color;
  const ease = t => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
  const copy = value => JSON.parse(JSON.stringify(value));

  // Ponto da cena de dentro de um grupo levado à cena de fora (mesma conta do desenho).
  function groupPoint(group, point, outer = { width: 1920, height: 1080 }) {
    const inner = group.scene || outer;
    const location = valueAt(group.tracks.location, STATIC_MS) || [outer.width / 2, outer.height / 2];
    const factor = valueAt(group.tracks.scale, STATIC_MS) || [1, 1];
    const pivot = group.pivot || [0, 0];
    const sx = factor[0];
    const sy = factor[1] === undefined ? factor[0] : factor[1];
    return [location[0] + pivot[0] + sx * (point[0] - inner.width / 2 - pivot[0]), location[1] + pivot[1] + sy * (point[1] - inner.height / 2 - pivot[1])];
  }

  // Retângulo do bloco na tela, pela cadeia de grupos (de fora para dentro); cresce de fora para o centro.
  function slotRect(chain) {
    const corners = [[SLOT_RECT.x0, SLOT_RECT.y0], [SLOT_RECT.x1, SLOT_RECT.y1]].map(point => chain.slice().reverse().reduce((p, group) => groupPoint(group, p), point));
    const x0 = Math.min(corners[0][0], corners[1][0]);
    const x1 = Math.max(corners[0][0], corners[1][0]);
    const y0 = Math.min(corners[0][1], corners[1][1]);
    const y1 = Math.max(corners[0][1], corners[1][1]);
    return { x0, y0, x1, y1, dir: (x0 + x1) / 2 < 960 ? 'ltr' : 'rtl' };
  }

  // Liga cada camada de dentro de um bloco ao confronto e ao lado.
  function markSlots(group, key, targets) {
    (group.scene ? group.scene.layers : []).forEach(child => {
      const side = child.label === 'Time Casa' ? 'home' : child.label === 'Time Fora' ? 'away' : null;
      if (!side) return;
      (child.scene ? child.scene.layers : []).forEach(layer => targets.set(layer, { key, side }));
    });
  }

  const layouts = new Map();
  function bracketLayout() {
    if (layouts.has('bracket')) return layouts.get('bracket');
    const scene = timelines[PROJECT];
    if (!scene) return null;
    const targets = new Map();
    const games = [];
    const lines = [];
    const background = [];
    scene.layers.forEach(layer => {
      const game = GAMES.map(([pattern, phase]) => { const match = pattern.exec(layer.label || ''); return match ? `${phase}_${match[1] || 1}` : null; }).find(Boolean);
      if (game) { games.push({ key: game, layer }); markSlots(layer, game, targets); return; }
      if (layer.kind === 'group' && LINES[layer.label]) { lines.push({ key: LINES[layer.label], layer }); return; }
      background.push(layer);
    });
    const order = ['qf_1', 'qf_2', 'qf_3', 'qf_4', 'sf_1', 'sf_2', 'final_1'];
    const elements = [{ key: 'background', start: 0, duration: BG_IN, layers: background, rects: [{ x0: 0, y0: 0, x1: 1920, y1: 1080, dir: 'ltr' }] }];
    order.forEach((key, index) => {
      const game = games.find(item => item.key === key);
      if (!game) return;
      const slots = (game.layer.scene ? game.layer.scene.layers : []).filter(child => child.label === 'Time Casa' || child.label === 'Time Fora');
      const own = lines.filter(item => item.key === key);
      elements.push({
        key, start: FIRST + index * STEP, duration: SLOT_IN, layers: [...own.map(item => item.layer), game.layer],
        rects: [
          ...slots.sort((a, b) => (a.label === 'Time Casa' ? -1 : 1) - (b.label === 'Time Casa' ? -1 : 1)).map(child => slotRect([game.layer, child])),
          ...own.map(item => (/Copy$/.test(item.layer.label) ? { x0: 960, y0: 0, x1: 1920, y1: 1080, dir: 'rtl' } : { x0: 0, y0: 0, x1: 960, y1: 1080, dir: 'ltr' }))
        ]
      });
    });
    const result = { scene, targets, elements };
    layouts.set('bracket', result);
    return result;
  }

  // Lista: fundo da chave (sem rótulos de coluna, linhas e jogos) e, por confronto, o bloco do mandante e o espelhado.
  function phaseLayout(count) {
    const cacheKey = `phase:${count}`;
    if (layouts.has(cacheKey)) return layouts.get(cacheKey);
    const base = timelines[PROJECT];
    if (!base) return null;
    const isGame = layer => GAMES.some(([pattern]) => pattern.test(layer.label || ''));
    const background = base.layers.filter(layer => !isGame(layer) && !(layer.kind === 'group' && LINES[layer.label])
      && !(layer.kind === 'text' && COLUMN_LABELS.includes(String(layer.text.content || '').trim())));
    const left = base.layers.find(layer => layer.label === 'Jogo 1 (Quartas)');
    const right = base.layers.find(layer => layer.label === 'Jogo 3 (Quartas)');
    const targets = new Map();
    const elements = [{ key: 'background', start: 0, duration: BG_IN, layers: background, rects: [{ x0: 0, y0: 0, x1: 1920, y1: 1080, dir: 'ltr' }] }];
    const columns = count > LIST.perColumn ? LIST.columns : [LIST.single];
    // Bloco "Time Casa" do jogo de origem, na escala da lista, com a borda indicada no ponto pedido.
    const place = (source, row, edgeX, centerY, side, alignRight) => {
      const clone = copy(source);
      clone.scene.layers = clone.scene.layers.filter(child => child.label === 'Time Casa');
      const flip = ((valueAt(source.tracks.scale, STATIC_MS) || [1])[0] < 0) ? -1 : 1;
      clone.tracks.scale = [{ t: 0, v: [flip * LIST.scale, LIST.scale] }];
      const rect = slotRect([clone, clone.scene.layers[0]]);
      const location = valueAt(clone.tracks.location, STATIC_MS) || [960, 540];
      const dx = (alignRight ? edgeX - rect.x1 : edgeX - rect.x0);
      const dy = centerY - (rect.y0 + rect.y1) / 2;
      clone.tracks.location = [{ t: 0, v: [location[0] + dx, location[1] + dy, 0] }];
      clone.scene.layers[0].scene.layers.forEach(layer => targets.set(layer, { key: row, side }));
      return { clone, rect: { x0: rect.x0 + dx, y0: rect.y0 + dy, x1: rect.x1 + dx, y1: rect.y1 + dy, dir: side === 'home' ? 'ltr' : 'rtl' } };
    };
    for (let row = 0; row < count; row += 1) {
      const centerX = columns[Math.floor(row / LIST.perColumn)] || columns[columns.length - 1];
      const rows = Math.min(count, LIST.perColumn);
      const centerY = LIST.middle - ((rows - 1) * LIST.rowStep) / 2 + (row % LIST.perColumn) * LIST.rowStep;
      const home = place(left, row, centerX - LIST.gap / 2, centerY, 'home', true);
      const away = place(right, row, centerX + LIST.gap / 2, centerY, 'away', false);
      elements.push({ key: row, start: FIRST + row * STEP, duration: SLOT_IN, layers: [home.clone, away.clone], rects: [home.rect, away.rect] });
    }
    const result = { scene: { ...base, layers: [...background, ...elements.slice(1).flatMap(item => item.layers)] }, targets, elements };
    layouts.set(cacheKey, result);
    return result;
  }

  function layoutOf(snapshot, pageIndex = 0) {
    if (!snapshot) return null;
    if (snapshot.kind === 'bracket') return bracketLayout();
    return phaseLayout(((snapshot.pages || [])[pageIndex] || []).length);
  }

  function imageFor(src) {
    if (!src) return null;
    if (!images.has(src)) {
      const image = new Image();
      const entry = { image, ok: false };
      image.onload = () => { entry.ok = true; if (run) draw(); };
      image.onerror = () => { entry.ok = false; };
      image.src = src;
      images.set(src, entry);
    }
    const entry = images.get(src);
    return entry.ok ? entry.image : null;
  }

  // Sem escudo (ou carregando): a sigla do time no lugar, como na apresentação.
  function crestFallback(abbr) {
    if (crests.has(abbr)) return crests.get(abbr);
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 480;
    const g = canvas.getContext('2d');
    g.scale(2, 2);
    g.fillStyle = '#ffffff';
    g.font = 'bold 96px "Segoe UI", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(abbr, 120, 124);
    crests.set(abbr, canvas);
    return canvas;
  }

  function makeBind(snapshot, map, pageIndex) {
    const fonts = (window.PlacarModel3 && window.PlacarModel3.fontHooks) || {};
    const pairs = new Map();
    if (snapshot.kind === 'bracket') Object.values(snapshot.ties || {}).forEach(list => list.forEach(item => pairs.set(item.id, item)));
    else ((snapshot.pages || [])[pageIndex] || []).forEach((item, row) => pairs.set(row, item));
    const target = layer => map.targets.get(layer) || null;
    const view = layer => { const place = target(layer); const item = place && pairs.get(place.key); return item ? item[place.side] : null; };
    const value = (layer, original) => {
      const content = String(original || '').trim();
      if (content === 'NOME DA COPA') return snapshot.title;
      if (content === 'QUARTAS DE FINAL') return snapshot.phaseTitle;
      if (!target(layer)) return original;
      const slot = view(layer);
      if (!slot) return '';
      if (content === 'CAS' || content === 'FOR') return slot.abbr;
      if (layer.label === 'Placar Agregado') return slot.aggregate;
      if (layer.label === 'Pênaltis') return slot.penalties;
      if (content === '0') return slot.score;
      return original;
    };
    return {
      text: (layer, original) => value(layer, original),
      hidden(layer) {
        if (!target(layer)) return false;
        if (layer.label === 'Escudo') return !view(layer);
        if (layer.kind === 'text') return !String(value(layer, layer.text.content) || '').trim();
        return false;
      },
      image(layer) {
        if (layer.label !== 'Escudo') return null;
        const slot = view(layer);
        return slot ? imageFor(slot.crest) || crestFallback(slot.abbr) : null;
      },
      // Bloco da sigla (degradê do pacote): nas cores do time.
      gradient(layer, from, to) {
        const slot = view(layer);
        const colors = window.Placar && window.Placar.model3TeamColors;
        if (!slot || !colors || String(from || '').toLowerCase() !== '#ff1d2964') return [from, to];
        const team = colors(slot.primary);
        return [hex(team.light), hex(team.dark)];
      },
      font: fonts.font,
      weight: fonts.weight
    };
  }

  function timing(snapshot, pageIndex = 0) {
    const map = layoutOf(snapshot, pageIndex);
    if (!map) return { inEnd: 0 };
    return { inEnd: Math.max(...map.elements.map(item => item.start + item.duration)) };
  }

  // Desenho por elemento: recorte pela parte já revelada de cada retângulo (cortina) e só as camadas dele.
  function paint(ctx, snapshot, ms, pageIndex) {
    const map = layoutOf(snapshot, pageIndex);
    if (!map) return;
    const bind = makeBind(snapshot, map, pageIndex);
    map.elements.forEach(item => {
      const progress = ease((ms - item.start) / item.duration);
      if (progress <= 0) return;
      ctx.save();
      if (progress < 1) {
        ctx.beginPath();
        item.rects.forEach(rect => {
          const pad = 4;
          const width = (rect.x1 - rect.x0 + pad * 2) * progress;
          const x = rect.dir === 'rtl' ? rect.x1 + pad - width : rect.x0 - pad;
          ctx.rect(x, rect.y0 - pad, width, rect.y1 - rect.y0 + pad * 2);
        });
        ctx.clip();
      }
      drawScene(ctx, { ...map.scene, layers: item.layers }, STATIC_MS, bind);
      ctx.restore();
    });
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
    ctx.save();
    if (run.fade) ctx.globalAlpha = Math.max(0, 1 - (performance.now() - run.fade.startedAt) / (FADE_MS * scale));
    paint(ctx, run.snapshot, currentMs(), run.page);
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

  // Esmaece a página atual; depois a próxima entra ou termina.
  function leave() {
    if (!run) return;
    fadeOut(() => {
      if (!run) return;
      if (!run.stopping && run.page < run.pages - 1) { run.page += 1; enter(); }
      else finish();
    });
  }

  function atHold() {
    if (!run) return;
    run.phase = 'hold';
    run.ms = timing(run.snapshot, run.page).inEnd;
    if (run.stopping) return leave();
    draw();
    if (run.fixed && run.page >= run.pages - 1) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (run && run.phase === 'hold') leave(); }, run.seconds * 1000 * scale);
  }

  function enter() { play(0, timing(run.snapshot, run.page).inEnd, 'in', atHold); }

  function start(snapshot, options = {}, onDone) {
    if (run) finish();
    if (!snapshot || !layoutOf(snapshot)) { if (onDone) onDone(); return; }
    const pages = snapshot.kind === 'bracket' ? 1 : (snapshot.pages || []).length;
    if (!pages) { if (onDone) onDone(); return; }
    run = { kind: snapshot.kind, snapshot, page: 0, pages, seconds: Number(options.seconds) || 10, fixed: Boolean(options.fixed), onDone, ms: 0, segment: null, fade: null, phase: null, stopping: false };
    if (options.instant) { run.page = pages - 1; return atHold(); }
    enter();
  }

  // Retirar: entrando, sai logo depois da entrada; parada, esmaece. animated = false some na hora.
  function stop(animated = true) {
    if (!run) return;
    if (!animated) return finish();
    run.stopping = true;
    if (run.phase === 'hold') leave();
  }

  window.PlacarModel3Cup = {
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
    start, stop, timing,
    active: () => Boolean(run),
    setTimeScale(value) { scale = Number(value) > 0 ? Number(value) : 1; },
    layoutFor: (snapshot, pageIndex = 0) => { const map = layoutOf(snapshot, pageIndex); return { elements: map ? map.elements.map(({ key, start, rects }) => ({ key: typeof key === 'number' ? `row_${key}` : key, start, rects })) : [] }; },
    drawAt(snapshot, ms, pageIndex = 0) {
      if (!element || !layoutOf(snapshot, pageIndex)) return false;
      const ctx = element.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, element.width || 1920, element.height || 1080);
      paint(ctx, snapshot, ms, pageIndex);
      return true;
    },
    debug: () => ({ active: Boolean(run), phase: run ? run.phase : null, page: run ? run.page : null, kind: run ? run.kind : null })
  };
})();
