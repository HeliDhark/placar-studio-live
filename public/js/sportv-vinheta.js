(function () {
  'use strict';

  // Vinhetas do Modelo SporTV em tela cheia: Melhores Momentos, Intervalo Campeão ou um texto livre de duas linhas. Medidas
  // quadro a quadro em D:\2026-11-30 13-49-53.mp4 (4,30–9,50); o fim da Intervalo Campeão em 13-52-39.mp4 (o começo dela
  // não aparece no vídeo: segue a Melhores Momentos). Botões do painel; o programa pode trocar a cena do OBS no meio dela.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  // Cores e letras gigantes medidas em cada vídeo. giant: posição da palavra ampliada (x da origem, y da linha de base,
  // corte à esquerda); strips: os dois riscos do degrau anterior (a palavra ainda maior).
  const KINDS = {
    highlights: {
      lines: ['Melhores', 'Momentos'], color: '#2c0fb4', squares: ['#e7e7ea', '#5a10c0', '#07041c'], band: '#5a10c0', outline: '#1f0a96', blocks: ['#07041c', '#5a10c0', '#46d3e4'], box: '#0a0548', cyan: '#46d3e4', ground: '#70e0e8', grey: '#e7e7ea', white: '#f2f2f4', dark: '#07041c', red: '#e02a3c', hold: 0,
      text: { x: [46, -8], y: 24, pitch: 224, sx: 1.035, sy: 1.04, shift: 1 }, hide: [450, 380, 310],
      giant: { x: -3218, y: 882, cut: 0 }, strips: [[[0, 0], [456, 0], [300, 1080], [0, 1080]], [[1629, 0], [1920, 0], [1920, 1080], [1458, 1080]]]
    },
    halftime: {
      lines: ['Intervalo', 'Campeão'], color: '#6800ef', squares: ['#fbfdf8', '#2f03e4', '#08003a'], band: '#2f03e4', outline: '#3c00a4', blocks: ['#06013a', '#2f03e4', '#15e1ef'], box: '#030b6b', cyan: '#15e1ef', ground: '#67f1f5', grey: '#f2f2f2', white: '#fbfbf8', dark: '#06013a', red: '#fa072c', hold: 1913, fast: true,
      text: { x: [64, 44], y: 0, pitch: 230, sx: 1.034, sy: 1.05, shift: 0.867 }, hide: [430, 363, 297],
      giant: { x: -3116, y: 642, cut: 107 }, strips: [[[0, 0], [174, 0], [4, 1080], [0, 1080]], [[1338, 0], [1920, 0], [1920, 1080], [1170, 1080]]]
    }
  };
  // Institucional: 242 quadros a 30 por segundo; cobre a tela inteira até a faixa final (quadro 232).
  const INSTITUTIONAL_MS = 8067;
  const GIANT = 8.28;
  // back: texto de fundo escolhido no painel (vazio = "Futebol <ano>").
  function vinhetaView(request, year, back = '') {
    if (request && request.kind === 'institutional') return { institutional: true, hold: 0, total: INSTITUTIONAL_MS };
    // Institucional Premiere 2026 (sportv-premiere.js): 3,75 s, sem trilha própria.
    if (request && request.kind === 'premiere') return window.PlacarPremiereVinhetaRules ? { ...window.PlacarPremiereVinhetaRules.premiereView(request, year), hold: 0 } : null;
    const preset = KINDS[request && request.kind];
    const words = text(request && request.text).split(/\s+/).filter(Boolean);
    const cut = Math.ceil(words.length / 2);
    const lines = preset ? preset.lines : [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    if (!lines[0]) return null;
    return { ...(preset || KINDS.highlights), lines, sport: text(back) || `Futebol ${year}` };
  }
  function track(points, t) {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i += 1) {
      const [t1, v1] = points[i];
      if (t <= t1) { const [t0, v0] = points[i - 1]; return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0); }
    }
    return points[points.length - 1][1];
  }
  const px = list => list.map(([t, v]) => [t, v * 8]); // medidas feitas em 240 × 135
  const M = {
    cyan: [[0, 0], [70, 0.2], [130, 0.35], [200, 0.5], [270, 0.65], [330, 0.8], [400, 0.95], [470, 1]],
    // Intervalo Campeão: o fundo fecha mais rápido (videoplayback.mp4, 0,267–0,433).
    cyanFast: [[0, 0.08], [33, 0.25], [67, 0.5], [100, 0.72], [133, 0.9], [167, 1]],
    slashLFast: [[133, 1200], [167, 1110], [200, 930], [233, 780], [267, 738], [300, 702], [333, 666], [367, 630], [400, 630]],
    slashRFast: [[133, 1210], [167, 1248], [200, 1254], [233, 1170], [267, 1044], [300, 930], [333, 810], [367, 732], [400, 640]],
    squares: [[40, 0], [130, 0.4], [270, 0.9]],
    slashL: px([[70, 141], [130, 139], [200, 117], [270, 92], [330, 83], [400, 82]]),
    slashR: px([[70, 154], [130, 156], [200, 156], [270, 130], [330, 102], [400, 96]]),
    bandL: px([[520, 300], [560, 262], [600, 218], [670, 158], [730, 91], [800, 28], [870, -60], [1000, -80]]),
    bandR: px([[520, 380], [600, 320], [730, 240], [800, 222], [870, 158], [930, 91], [1000, 28], [1070, -60]]),
    shrink: [[1070, 0], [1130, 1]],
    navyB: px([[1140, 240], [1200, 195], [1270, 157], [1330, 139], [1400, 129], [1470, 124], [1530, 121], [1600, 120]]),
    sportY: px([[1830, 150], [1930, 130], [2000, 111], [2070, 86], [2130, 70], [2200, 59], [2270, 52], [2330, 47], [2400, 45], [2470, 42], [2600, 40]]),
    square: [[2430, 0], [2470, 0.06], [2500, 0.2], [2530, 0.4], [2570, 0.65], [2600, 1]],
    word: [[2967, 1.38], [3000, 1.22], [3070, 1.12], [3130, 1.06], [3200, 1.03], [3400, 1]],
    boxL: px([[2630, 60], [2800, 57], [3000, 55], [3200, 54], [3560, 53], [3600, 47], [3630, 31], [3670, 8], [3690, 0]]),
    boxR: px([[2630, 180], [2800, 182], [3000, 185], [3560, 185], [3600, 179], [3630, 164], [3670, 149], [3700, 139], [3730, 133], [3770, 129], [3800, 125], [3830, 123], [3870, 121], [3900, 120], [4000, 118]]),
    boxT: px([[2630, 33], [3000, 31], [3560, 30.5], [3630, 30], [3670, 25], [3700, 16], [3730, 0]]),
    boxB: px([[2630, 102], [3000, 104], [3560, 104.5]]),
    textX: px([[3680, 0], [3700, 1], [3730, 7], [3770, 21], [3800, 31], [3830, 37], [3870, 40], [3900, 43], [4000, 47], [4200, 48]]),
    barL: px([[3600, 240], [3630, 209], [3670, 143], [3700, 63], [3730, 1], [3740, 0]]),
    barR: px([[3730, 240], [3770, 197], [3800, 163], [3830, 135], [3870, 113], [3900, 95], [3930, 79], [4000, 54], [4070, 35], [4130, 22], [4200, 12], [4270, 6], [4330, 2], [4400, 0]]),
    footL: px([[3940, 240], [4000, 221], [4070, 190], [4130, 168], [4200, 151], [4270, 140], [4330, 131], [4400, 125], [4670, 118]]),
    out: [[4950, 1], [5000, 0.75], [5070, 0.45], [5130, 0.2], [5200, 0]]
  };
  // Letras gigantes em dois degraus: riscos, depois a palavra ampliada; daí em diante ela assenta.
  const STRIPS_MS = 2630;
  const GIANT_MS = 2795;
  const WORD_MS = 2962;
  const TOTAL_MS = 5200;
  const WAIT_MS = 8000; // tela do placar escondida: espera aparecer até aqui; depois desiste (sem som)
  const LOAD_MS = 1500; // espera máxima pela trilha e pelas fontes
  const SOUND_MS = 300; // espera máxima pelo começo do som
  const COVER_MS = 1200; // daqui até o fim a vinheta cobre a tela inteira: hora de trocar a cena do OBS

  window.PlacarSportvVinhetaRules = { vinhetaView, track, M, KINDS, TOTAL_MS, COVER_MS, WAIT_MS };
  if (typeof document === 'undefined') return;

  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const box = (node, x, y, w, h) => { Object.assign(node.style, { left: `${x.toFixed(1)}px`, top: `${y.toFixed(1)}px`, width: `${Math.max(0, w).toFixed(1)}px`, height: `${Math.max(0, h).toFixed(1)}px` }); return node; };
  const now = () => performance.now();
  const FONTS = { italic: "'SporTV Gol'", plain: "'SporTV Pop'" };
  let el = null;
  let view = null;
  let start = 0;
  let raf = 0;
  let timer = 0;
  let memory = null;
  let frozen = null;
  let onChange = null;
  let turn = 0;
  let prepared = false;

  function build() {
    const root = document.getElementById('sportvVinhetaRoot');
    if (!root) return false;
    if (el) el.node.remove();
    el = { node: make('sptv-vn', root) };
    if (view.premiere) {
      el.paint = window.PlacarPremiereVinheta.build(el.node, view);
      return true;
    }
    if (view.institutional) {
      const canvas = make('', el.node, 'canvas');
      Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '1920px', height: '1080px' });
      el.paint = window.PlacarInstitucional.painter(canvas, { config: view.config, fonts: FONTS, size: { w: 1920, h: 1080 } });
      return true;
    }
    el.a = make('sptv-vn-scene', el.node);
    el.cyan = make('sptv-vn-scene is-cyan', el.a);
    el.cyan.style.background = view.ground;
    el.squares = make('sptv-vn-scene', el.a);
    view.squares.forEach((color, i) => { box(make('', el.squares), 1520, i * 360, 400, 360).style.background = color; });
    el.logo = box(make('sptv-vn-logo', el.a), 562, 468, 760, 152);
    el.mark = box(make('sptv-vn-mark', el.a), 664, 486, 552, 110);
    el.band = make('sptv-vn-band', el.a);
    el.band.style.background = view.band;
    el.logoIn = box(make('sptv-vn-logo is-white', el.band), 524, 460, 836, 167);
    el.slash = make('sptv-vn-slash', el.a);
    el.slash.style.background = view.red;
    el.b = make('sptv-vn-scene is-grey', el.node);
    el.b.style.background = view.grey;
    el.navyB = make('sptv-vn-navy is-dark', el.b);
    el.navyB.style.background = view.dark;
    el.boxB = make('sptv-vn-box', el.b);
    el.boxB.style.background = view.ground;
    el.logoB = make('sptv-vn-logo', el.boxB);
    el.markB = make('sptv-vn-mark', el.boxB);
    el.c = make('sptv-vn-scene is-white', el.node);
    el.c.style.background = view.white;
    el.blue = box(make('sptv-vn-clip', el.c), 960, 0, 960, 1080);
    el.blue.style.background = view.color;
    el.outlines = Array.from({ length: 7 }, () => { const node = make('sptv-vn-outline', el.blue); node.textContent = view.sport; node.style.webkitTextStrokeColor = view.outline; return node; });
    el.blocks = view.blocks.map((color, i) => { const node = box(make('', el.c), i * 381, 344, 382, 384); node.style.background = color; return node; });
    el.sport = make('sptv-vn-sport', el.c);
    el.sport.textContent = view.sport;
    el.sport.style.color = view.dark;
    // Texto de fundo comprido (painel): aperta para caber na metade direita (cerca de 960 px).
    const fitSport = () => [el.sport, ...el.outlines].forEach(node => {
      Object.assign(node.style, { transform: '', whiteSpace: 'nowrap' });
      const k = Math.min(1, 960 / Math.max(1, node.scrollWidth));
      if (k < 1) Object.assign(node.style, { transformOrigin: '0 50%', transform: `scaleX(${k.toFixed(3)})` });
    });
    fitSport();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitSport);
    el.d = make('sptv-vn-scene', el.node);
    el.d.style.background = view.color;
    el.boxD = make('sptv-vn-navy', el.d);
    el.foot = make('sptv-vn-navy', el.d);
    [el.boxD, el.foot].forEach(node => { node.style.background = view.box; });
    el.bar = make('sptv-vn-cyan', el.d);
    el.bar.style.background = view.cyan;
    el.strips = make('sptv-vn-scene', el.d);
    view.strips.forEach(points => { const strip = make('sptv-vn-scene', el.strips); strip.style.background = view.cyan; strip.style.clipPath = `polygon(${points.map(([x, y]) => `${x}px ${y}px`).join(',')})`; });
    el.giant = make('sptv-vn-scene', el.d);
    el.giant.style.clipPath = `inset(0 0 0 ${view.giant.cut}px)`;
    const giant = make('sptv-vn-word', el.giant);
    Object.assign(giant.style, { color: view.cyan, transformOrigin: '0 0', transform: `matrix(${GIANT},0,0,${GIANT},${view.giant.x - 34 * GIANT},${view.giant.y - 209.3 * GIANT})` });
    el.word = box(make('sptv-vn-word', el.d), 528, 292, 864, 496);
    el.word.style.color = view.cyan;
    const place = (parent, xs, pitch) => view.lines.forEach((value, i) => { const line = make('', parent); line.textContent = value; box(line, xs[i], i * pitch, 900, 248); });
    place(el.word, view.text.x, view.text.pitch);
    place(giant, [34, 34 + view.text.x[1] - view.text.x[0]], view.text.pitch + 2);
    // Texto livre comprido: aperta na largura.
    const squeeze = () => { if (el) [[el.word, view.text.sx, view.text.sy], [giant, 1, 1.06]].forEach(([parent, sx, sy]) => [...parent.children].forEach(line => { const k = Math.min(1, 900 / line.scrollWidth); line.dataset.scale = `scale(${(k * sx).toFixed(3)},${sy})`; line.style.transform = line.dataset.scale; })); };
    squeeze();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(squeeze);
    return true;
  }
  function paint(t) {
    if (view.premiere) { el.paint.paint(t); return; }
    if (view.institutional) { el.paint.paint((t / 1000) * 30); return; }
    const at = key => track(M[key], t);
    el.a.style.display = t < 1070 ? '' : 'none';
    el.b.style.display = t >= 1070 && t < 1830 ? '' : 'none';
    el.c.style.display = t >= 1830 && t < 2630 ? '' : 'none';
    el.d.style.display = t >= 2630 ? '' : 'none';
    if (t < 1070) {
      const cyan = at(view.fast ? 'cyanFast' : 'cyan');
      el.cyan.style.opacity = cyan.toFixed(3);
      el.squares.style.opacity = (view.fast ? cyan : at('squares')).toFixed(3);
      el.mark.style.visibility = t >= 560 ? '' : 'hidden';
      [...el.squares.children].forEach((node, i) => { node.style.visibility = t < view.hide[i] ? '' : 'hidden'; });
      const l = at(view.fast ? 'slashLFast' : 'slashL');
      const r = at(view.fast ? 'slashRFast' : 'slashR');
      box(el.slash, l, 496, t > (view.fast ? 140 : 70) && t < 400 ? Math.max(0, r - l) : 0, 96);
      el.logo.style.clipPath = t < 400 ? `inset(0 0 0 ${Math.max(0, Math.min(760, r - 562)).toFixed(0)}px)` : '';
      el.logo.style.opacity = t < (view.fast ? 260 : 200) ? '0' : '1';
      const bl = at('bandL');
      const br = at('bandR');
      el.band.style.clipPath = `polygon(${(bl + 233).toFixed(0)}px 0,${(br + 233).toFixed(0)}px 0,${(br - 233).toFixed(0)}px 1080px,${(bl - 233).toFixed(0)}px 1080px)`;
    } else if (t < 1830) {
      const k = at('shrink');
      box(el.boxB, 432 * k, 240 * k, 1920 - 864 * k, 1080 - 480 * k);
      box(el.logoB, 562 - 432 * k, 468 - 240 * k, 760, 152);
      box(el.markB, 664 - 432 * k, 486 - 240 * k, 552, 110);
      box(el.navyB, at('navyB'), 0, 1920 - at('navyB'), 1080);
    } else if (t < 2630) {
      const y = at('sportY');
      el.outlines.forEach((node, i) => { node.style.top = `${(y + (i - 2) * 240 - 108).toFixed(1)}px`; });
      el.sport.style.top = `${(y - 108).toFixed(1)}px`;
      el.sport.style.opacity = t > 1900 ? '1' : '0';
      [[1850, 2350], [1980, 2490], [2180, 9999]].forEach(([a, b], i) => { el.blocks[i].style.visibility = t >= a && t < b ? '' : 'hidden'; });
      const grow = at('square');
      box(el.blocks[2], 762 - 74 * grow, 344 - 80 * grow, 386 + 150 * grow, 384 + 150 * grow);
    } else {
      box(el.boxD, at('boxL'), at('boxT'), at('boxR') - at('boxL'), at('boxB') - at('boxT'));
      box(el.bar, at('barL'), 0, at('barR') - at('barL'), 240);
      box(el.foot, at('footL'), 836, 1920 - at('footL'), 244);
      el.strips.style.display = t >= STRIPS_MS && t < GIANT_MS ? '' : 'none';
      el.giant.style.display = t >= GIANT_MS && t < WORD_MS ? '' : 'none';
      el.word.style.opacity = t >= WORD_MS ? '1' : '0';
      el.word.style.transform = `translateY(${view.text.y}px) scale(${at('word').toFixed(3)})`;
      // A linha de baixo anda um instante depois da de cima.
      [...el.word.children].forEach((line, i) => { line.style.transform = `translateX(${(track(M.textX, t - i * 35) * view.text.shift).toFixed(1)}px) ${line.dataset.scale || ''}`; });
    }
    el.node.style.opacity = t - view.hold > 4950 ? track(M.out, t - view.hold).toFixed(3) : '1';
  }
  function frame() {
    if (!el) return;
    const t = frozen === null ? now() - start : frozen;
    if (frozen === null && t >= (view.total || TOTAL_MS) + view.hold) { end(); return; }
    paint(Math.max(0, t));
  }
  function loop() {
    cancelAnimationFrame(raf);
    clearInterval(timer);
    const step = () => { if (!el) return; frame(); if (el) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    timer = setInterval(() => { if (!el) clearInterval(timer); else frame(); }, 100);
  }
  function end() {
    turn += 1;
    clearInterval(timer);
    cancelAnimationFrame(raf);
    const was = Boolean(el);
    if (was && window.PlacarSportvSound) window.PlacarSportvSound.vinheta(true);
    if (el) el.node.remove();
    el = null;
    view = null;
    frozen = null;
    if (was && onChange) onChange();
  }
  // Pedido do painel (visual.vinhetaShow). A primeira leitura só anota: recarregar a fonte não toca de novo.
  function update(request, state) {
    onChange = state.onChange || onChange;
    if (state.active) prepare();
    const id = Number((request || {}).id) || 0;
    if (memory === null || !state.active) { memory = id; if (el && !state.active) end(); return; }
    if (!id || id === memory) return;
    memory = id;
    if (request.action !== 'show') { end(); return; }
    const fresh = vinhetaView(request, new Date().getFullYear(), state.back);
    if (!fresh) return;
    if (fresh.institutional) {
      if (!window.PlacarInstitucional) return;
      const asked = id;
      window.PlacarInstitucional.prepare(state.institutional, FONTS).then(config => {
        if (memory !== asked) return;
        view = { ...fresh, config };
        if (!build()) { view = null; return; }
        begin(request, state.onStart);
      });
      return;
    }
    view = fresh;
    if (!build()) { view = null; return; }
    begin(request, state.onStart);
  }

  // Fontes, logo e trilha já carregadas antes da primeira vinheta.
  function prepare() {
    if (window.PlacarSportvSound && window.PlacarSportvSound.prepare) window.PlacarSportvSound.prepare();
    if (prepared) return;
    prepared = true;
    new Image().src = 'assets/sportv-logo-hd.png';
    if (document.fonts && document.fonts.load) document.fonts.load("700 278px 'SporTV Tabela'").catch(() => {});
  }
  // Som e imagem juntos: só começa com a trilha e as fontes prontas e com a tela do placar desenhando. Numa aba escondida
  // ou numa fonte fora da cena o navegador não desenha nada: espera ela aparecer, sem tocar o som sozinho.
  function begin(request, onStart) {
    turn += 1;
    const mine = turn;
    const asked = now();
    const sound = window.PlacarSportvSound;
    const withSound = Boolean(sound && sound.vinhetaReady && request.sound !== false && !view.premiere);
    el.node.style.visibility = 'hidden';
    setTimeout(() => { if (mine === turn && el && el.node.style.visibility === 'hidden') end(); }, WAIT_MS + LOAD_MS);
    const go = async () => {
      if (mine !== turn || !el) return;
      const fonts = !document.fonts || document.fonts.check("700 278px 'SporTV Tabela'");
      const ready = fonts && (!withSound || sound.vinhetaReady(view.institutional ? 'institutional' : ''));
      if (document.hidden || (!ready && now() - asked < LOAD_MS)) {
        if (now() - asked > WAIT_MS) { end(); return; }
        requestAnimationFrame(go);
        return;
      }
      if (withSound) await Promise.race([sound.vinheta(false, view.institutional ? 'institutional' : ''), new Promise(resolve => setTimeout(resolve, SOUND_MS))]);
      if (mine !== turn || !el) return;
      start = now();
      el.node.style.visibility = '';
      frame();
      loop();
      if (onStart) onStart(Number(request.id) || 0);
    };
    requestAnimationFrame(go);
  }

  window.PlacarSportvVinheta = { update, stop: end, busy: () => Boolean(el), freeze: t => { frozen = t; frame(); if (t === null) loop(); }, debug: () => ({ on: Boolean(el), waiting: Boolean(el && el.node.style.visibility === 'hidden') }) };
})();
