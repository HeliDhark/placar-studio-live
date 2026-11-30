(function () {
  'use strict';

  // Vinhetas do Modelo SporTV em tela cheia: Melhores Momentos, Intervalo Campeão ou um texto livre de duas linhas. Medidas
  // quadro a quadro em D:\2026-11-30 13-49-53.mp4 (4,30–9,50); o fim da Intervalo Campeão em 13-52-39.mp4 (o começo dela
  // não aparece no vídeo: segue a Melhores Momentos). Botões do painel; o programa pode trocar a cena do OBS no meio dela.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const KINDS = { highlights: { lines: ['Melhores', 'Momentos'], color: '#2c0fb4' }, halftime: { lines: ['Intervalo', 'Campeão'], color: '#5a10c0' } };
  function vinhetaView(request, year) {
    const preset = KINDS[request && request.kind];
    const words = text(request && request.text).split(/\s+/).filter(Boolean);
    const cut = Math.ceil(words.length / 2);
    const lines = preset ? preset.lines : [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    if (!lines[0]) return null;
    return { lines, color: preset ? preset.color : KINDS.highlights.color, sport: `Futebol ${year}` };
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
    squares: [[40, 0], [130, 0.4], [270, 0.9]],
    slashL: px([[70, 141], [130, 139], [200, 117], [270, 92], [330, 83], [400, 82]]),
    slashR: px([[70, 154], [130, 156], [200, 156], [270, 130], [330, 102], [400, 96]]),
    bandL: px([[520, 300], [560, 262], [600, 218], [670, 158], [730, 91], [800, 28], [870, -60], [1000, -80]]),
    bandR: px([[520, 380], [600, 320], [730, 240], [800, 222], [870, 158], [930, 91], [1000, 28], [1070, -60]]),
    shrink: [[1070, 0], [1130, 1]],
    navyB: px([[1140, 240], [1200, 195], [1270, 157], [1330, 139], [1400, 129], [1470, 124], [1530, 121], [1600, 120]]),
    sportY: px([[1830, 150], [1930, 130], [2000, 111], [2070, 86], [2130, 70], [2200, 59], [2270, 52], [2330, 47], [2400, 45], [2470, 42], [2600, 40]]),
    square: [[2430, 0], [2470, 0.06], [2500, 0.2], [2530, 0.4], [2570, 0.65], [2600, 1]],
    word: [[2630, 7], [2730, 6], [2800, 2.9], [2900, 1.9], [2970, 1.38], [3000, 1.22], [3070, 1.12], [3130, 1.06], [3200, 1.03], [3400, 1]],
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
  const TOTAL_MS = 5200;
  const COVER_MS = 1200; // daqui até o fim a vinheta cobre a tela inteira: hora de trocar a cena do OBS

  window.PlacarSportvVinhetaRules = { vinhetaView, track, M, TOTAL_MS, COVER_MS };
  if (typeof document === 'undefined') return;

  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const box = (node, x, y, w, h) => { Object.assign(node.style, { left: `${x.toFixed(1)}px`, top: `${y.toFixed(1)}px`, width: `${Math.max(0, w).toFixed(1)}px`, height: `${Math.max(0, h).toFixed(1)}px` }); return node; };
  const now = () => performance.now();
  let el = null;
  let view = null;
  let start = 0;
  let raf = 0;
  let timer = 0;
  let memory = null;
  let frozen = null;
  let onChange = null;

  function build() {
    const root = document.getElementById('sportvVinhetaRoot');
    if (!root) return false;
    if (el) el.node.remove();
    el = { node: make('sptv-vn', root) };
    el.a = make('sptv-vn-scene', el.node);
    el.cyan = make('sptv-vn-scene is-cyan', el.a);
    el.squares = make('sptv-vn-scene', el.a);
    [['#e7e7ea', 0], ['#5a10c0', 360], ['#07041c', 720]].forEach(([color, y]) => { box(make('', el.squares), 1520, y, 400, 360).style.background = color; });
    el.logo = box(make('sptv-vn-logo', el.a), 664, 486, 552, 110);
    el.band = make('sptv-vn-band', el.a);
    el.logoIn = box(make('sptv-vn-logo is-white', el.band), 664, 486, 552, 110);
    el.slash = make('sptv-vn-slash', el.a);
    el.b = make('sptv-vn-scene is-grey', el.node);
    el.navyB = make('sptv-vn-navy is-dark', el.b);
    el.boxB = make('sptv-vn-box', el.b);
    el.logoB = make('sptv-vn-logo', el.boxB);
    el.c = make('sptv-vn-scene is-white', el.node);
    el.blue = box(make('sptv-vn-clip', el.c), 960, 0, 960, 1080);
    el.blue.style.background = '#2c0fb4';
    el.outlines = Array.from({ length: 7 }, () => { const node = make('sptv-vn-outline', el.blue); node.textContent = view.sport; return node; });
    el.blocks = ['#07041c', '#5a10c0', '#46d3e4'].map((color, i) => { const node = box(make('', el.c), i * 381, 344, 382, 384); node.style.background = color; return node; });
    el.sport = make('sptv-vn-sport', el.c);
    el.sport.textContent = view.sport;
    el.d = make('sptv-vn-scene', el.node);
    el.d.style.background = view.color;
    el.boxD = make('sptv-vn-navy', el.d);
    el.foot = make('sptv-vn-navy', el.d);
    el.bar = make('sptv-vn-cyan', el.d);
    el.word = box(make('sptv-vn-word', el.d), 528, 292, 864, 496);
    view.lines.forEach((value, i) => { const line = make('', el.word); line.textContent = value; box(line, i ? -16 : 34, i * 248, 900, 248); });
    const squeeze = () => { if (el) [...el.word.children].forEach(line => { line.style.transform = `scale(${Math.min(1, 900 / line.scrollWidth).toFixed(3)},1.06)`; }); };
    squeeze();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(squeeze);
    return true;
  }
  function paint(t) {
    const at = key => track(M[key], t);
    el.a.style.display = t < 1070 ? '' : 'none';
    el.b.style.display = t >= 1070 && t < 1830 ? '' : 'none';
    el.c.style.display = t >= 1830 && t < 2630 ? '' : 'none';
    el.d.style.display = t >= 2630 ? '' : 'none';
    if (t < 1070) {
      el.cyan.style.opacity = at('cyan').toFixed(3);
      el.squares.style.opacity = at('squares').toFixed(3);
      [...el.squares.children].forEach((node, i) => { node.style.visibility = t < [470, 400, 330][i] ? '' : 'hidden'; });
      const l = at('slashL');
      const r = at('slashR');
      box(el.slash, l, 486, t > 70 && t < 400 ? r - l : 0, 96);
      el.logo.style.clipPath = t < 400 ? `inset(0 0 0 ${Math.max(0, Math.min(552, l - 664)).toFixed(0)}px)` : '';
      el.logo.style.opacity = t < 200 ? '0' : '1';
      const bl = at('bandL');
      const br = at('bandR');
      el.band.style.clipPath = `polygon(${(bl + 233).toFixed(0)}px 0,${(br + 233).toFixed(0)}px 0,${(br - 233).toFixed(0)}px 1080px,${(bl - 233).toFixed(0)}px 1080px)`;
    } else if (t < 1830) {
      const k = at('shrink');
      box(el.boxB, 432 * k, 240 * k, 1920 - 864 * k, 1080 - 480 * k);
      box(el.logoB, 664 - 432 * k, 486 - 240 * k, 552, 110);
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
      const shown = t < 2860 && t > 2780 ? 1 : 1;
      el.word.style.opacity = String(shown);
      el.word.style.transform = `translateX(${at('textX').toFixed(1)}px) scale(${at('word').toFixed(3)})`;
    }
    el.node.style.opacity = t > 4950 ? at('out').toFixed(3) : '1';
  }
  function frame() {
    if (!el) return;
    const t = frozen === null ? now() - start : frozen;
    if (frozen === null && t >= TOTAL_MS) { end(); return; }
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
    const id = Number((request || {}).id) || 0;
    if (memory === null || !state.active) { memory = id; if (el && !state.active) end(); return; }
    if (!id || id === memory) return;
    memory = id;
    if (request.action !== 'show') { end(); return; }
    const fresh = vinhetaView(request, new Date().getFullYear());
    if (!fresh) return;
    view = fresh;
    if (!build()) { view = null; return; }
    if (window.PlacarSportvSound && request.sound !== false) window.PlacarSportvSound.vinheta();
    start = now();
    frame();
    loop();
  }

  window.PlacarSportvVinheta = { update, stop: end, busy: () => Boolean(el), freeze: t => { frozen = t; frame(); if (t === null) loop(); }, debug: () => ({ on: Boolean(el) }) };
})();
