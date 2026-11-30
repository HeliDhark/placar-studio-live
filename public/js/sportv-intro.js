(function () {
  'use strict';

  // Pré-jogo do Modelo SporTV (mockup aprovado em 2026-11-30: imagens-sportv/mockups/sportv-prejogo.html): no pé da tela,
  // campeonato e fase, os dois times e a linha de baixo (AGORA + logos). Entra pelo botão Apresentação. Movimento medido
  // quadro a quadro na transmissão (D:\\2026-11-01 18-10-29.mp4: entrada 2:47,93, saída 3:54,90).

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  function track(points, t) {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i += 1) {
      if (t <= points[i][0]) { const [a, va] = points[i - 1]; const [b, vb] = points[i]; return va + ((vb - va) * (t - a)) / (b - a); }
    }
    return points[points.length - 1][1];
  }
  const M = {
    cyan: [[0, 100], [8, 122], [25, 124], [42, 142], [58, 157], [75, 178], [108, 186], [125, 193], [142, 199], [158, 203], [175, 207], [192, 210], [208, 214], [225, 216], [242, 219], [275, 223], [308, 226], [342, 228], [392, 230], [425, 230]],
    violet: [[30, 0], [42, 14], [58, 32], [75, 82], [108, 108], [125, 130], [142, 146], [158, 158], [175, 168], [192, 177], [208, 185], [225, 191], [242, 195], [275, 204], [308, 209], [342, 215], [392, 220], [442, 224], [492, 225], [525, 229], [608, 230]],
    gray: [[195, 0], [208, 16], [225, 29], [242, 46], [258, 69], [275, 93], [292, 115], [308, 131], [342, 158], [392, 181], [442, 195], [492, 199], [508, 208], [542, 214], [575, 216], [608, 219], [642, 221], [692, 224], [758, 227], [825, 230], [900, 231]],
    spin: [[326, 0], [342, 0.2], [358, 0.35], [375, 0.75], [392, 1]],
    boxH: [[927, 225], [942, 106], [958, 57], [975, 28], [992, 14], [1008, 6], [1025, 2], [1042, 0]],
    boxShift: [[942, 0], [958, 75], [975, 120], [992, 150], [1008, 175], [1025, 190]],
    crest: [[330, 0], [392, 3], [425, 12], [475, 31], [508, 52], [542, 70], [575, 83], [642, 96], [692, 103], [775, 111], [842, 117], [908, 121], [942, 121], [958, 161], [975, 221], [992, 277], [1008, 313], [1025, 335], [1042, 352], [1075, 376], [1108, 390], [1142, 399], [1175, 406], [1225, 414], [1275, 420], [1325, 423], [1400, 426], [1650, 428]],
    crestSize: [[942, 176], [1025, 162], [1108, 148], [1225, 138], [1400, 134]],
    crestPad: [[1030, 60], [1042, 30], [1075, 8], [1108, 3], [1142, 0]],
    bar: [[942, 0], [958, 62], [975, 200], [992, 222], [1008, 250], [1025, 300], [1042, 352], [1075, 390], [1108, 412], [1142, 425], [1175, 432], [1225, 440], [1275, 446], [1400, 450], [1500, 451]],
    top: [[958, 855], [992, 858], [1025, 864], [1058, 870], [1092, 873], [1142, 874], [1175, 877], [1225, 880], [1275, 882], [1325, 884], [1358, 884], [1392, 881], [1442, 880], [1475, 877], [1525, 875], [1560, 873], [1650, 872]],
    x: [[942, 3], [958, 9], [975, 14], [992, 22], [1008, 24], [1025, 29], [1058, 32], [1142, 34]],
    names: [[1045, 0], [1075, 0.05], [1108, 0.18], [1142, 0.26], [1208, 0.45], [1275, 0.74], [1375, 0.9], [1442, 1]],
    namesIn: [[1100, 14], [1275, 13], [1375, 9], [1475, 6], [1642, 2], [1900, 0]],
    violetBottom: [[1192, 957], [1208, 968], [1225, 979], [1275, 993], [1325, 1000], [1358, 1003]],
    now: [[1225, -20], [1275, -13], [1408, -8], [1475, -6], [1642, -3], [1900, 0]],
    title: [[1250, 880], [1275, 863], [1325, 845], [1358, 832], [1375, 824], [1392, 819], [1442, 815], [1458, 807], [1475, 803], [1508, 800], [1558, 797], [1642, 794]],
    titleText: [[1325, 850], [1375, 843], [1442, 838], [1500, 835], [1650, 833]],
    outY: [[25, 0], [42, 1], [92, 10], [108, 15], [142, 21], [158, 28], [175, 35], [192, 43], [208, 66], [242, 98], [258, 115], [292, 139], [310, 150]],
    outA: [[192, 1], [208, 0.6], [225, 0.52], [242, 0.4], [258, 0.3], [292, 0.15], [310, 0]],
    outLogos: [[80, 1], [92, 0.7], [108, 0.4], [125, 0.3], [142, 0.15], [158, 0]]
  };
  const ENTER_MS = 1950;
  const OUT_MS = 320;
  const LOGOS = { both: ['sportv', 'premiere'], sportv: ['sportv'], premiere: ['premiere'], none: [] };
  function introView(game, options) {
    const match = (game && game.match) || {};
    const teams = (game && game.teams) || {};
    const value = options || {};
    const side = (key, fallback) => ({ name: upper((teams[key] || {}).name) || upper((teams[key] || {}).abbr) || fallback, crest: text((teams[key] || {}).crest) });
    return {
      title: [upper(match.competition), upper(match.round)].filter(Boolean).join(' - '),
      home: side('home', 'CASA'), away: side('away', 'VISITANTE'),
      line: value.line === undefined ? 'AGORA' : upper(value.line),
      logos: value.logos === 'custom' ? (Array.isArray(value.custom) ? value.custom.filter(Boolean).slice(0, 2) : []) : LOGOS[value.logos] || LOGOS.both
    };
  }
  function introAt(t) { const out = {}; Object.keys(M).filter(key => !/^out/.test(key)).forEach(key => { out[key] = track(M[key], t); }); return out; }
  function outAt(t) { return { y: track(M.outY, t), alpha: track(M.outA, t), logos: track(M.outLogos, t), done: t >= OUT_MS }; }
  // Pedido do painel: o primeiro visto só marca (o fixo volta parado); ocupado, espera sem consumir.
  function introStep(memory, request, blocked) {
    const value = request || {};
    const id = Number(value.id) || 0;
    const show = value.action === 'show';
    if (memory === null) return { memory: id, action: show && value.fixed && id && !blocked ? 'show' : '', still: true };
    if (!id || id === memory || (show && blocked)) return { memory, action: '', still: false };
    return { memory: id, action: show ? 'show' : 'hide', still: false };
  }
  window.PlacarSportvIntroRules = { introView, introAt, outAt, introStep, ENTER_MS, OUT_MS };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const C = 962;
  const HALF = 451;
  const BAR_H = 73;
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const box = (node, x, y, w, h) => { const on = w > 0.2 && h > 0.2; node.style.display = on ? '' : 'none'; if (on) Object.assign(node.style, { left: `${x.toFixed(2)}px`, top: `${y.toFixed(2)}px`, width: `${w.toFixed(2)}px`, height: `${h.toFixed(2)}px` }); };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  let el = null;
  let view = null;
  let start = 0;
  let leaveAt = 0; // 0 = no ar
  let frozen = null;
  let memory = null;
  let gameId = null;
  let hideTimer = 0;
  let endTimer = 0;
  let raf = 0;
  let onChange = null;
  const now = () => performance.now();

  function squeeze(node, room) {
    const apply = () => { node.style.transform = ''; node.style.marginLeft = ''; const w = node.offsetWidth; if (w > room) { node.style.transform = `scaleX(${(room / w).toFixed(3)})`; // Texto maior que a caixa começa na esquerda dela (mesmo alinhado à direita): aperta a partir dali.
      if (node.dataset.align === 'center') node.style.marginLeft = '20px'; } };
    apply();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(apply);
  }
  function build() {
    const root = document.getElementById('sportvIntroRoot');
    if (!root) return false;
    root.textContent = '';
    const node = make('sptv-in', root);
    el = { node, quad: [], crest: {} };
    ['cyan', 'violet', 'gray'].forEach(color => [-1, 1].forEach(side => el.quad.push({ node: make(`sptv-in-${color}`, node), color, side })));
    el.barL = make('sptv-in-gray', node);
    el.barR = make('sptv-in-gray', node);
    el.x = make('sptv-in-x', node);
    el.xText = make('', el.x, 'span');
    el.xText.textContent = 'X';
    el.names = {};
    ['home', 'away'].forEach(side => {
      const wrap = make(`sptv-in-name is-${side}`, node);
      const span = make('', wrap, 'span');
      span.textContent = view[side].name;
      squeeze(span, 318);
      el.names[side] = wrap;
      const clip = make('sptv-in-clip', node);
      const img = make('', clip, 'img');
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      const src = view[side].crest;
      if (src) { img.onerror = () => { if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(src); } else img.style.visibility = 'hidden'; }; img.src = src; } else img.style.visibility = 'hidden';
      el.crest[side] = { clip, img };
    });
    el.thread = make('sptv-in-cyan', node);
    el.strip = make('sptv-in-strip', node);
    el.stripIn = make('sptv-in-strip-in', el.strip);
    if (view.line) { const line = make('', el.stripIn, 'span'); line.textContent = view.line; }
    el.logos = view.logos.map(name => { const own = name !== 'sportv' && name !== 'premiere'; const img = make(own ? 'is-custom' : `is-${name}`, el.stripIn, 'img'); img.alt = ''; img.src = own ? name : name === 'sportv' ? 'assets/sportv-logo.png' : 'assets/sportv-premiere.png'; return img; });
    el.title = make('sptv-in-title', node);
    el.titleText = make('', el.title, 'span');
    el.titleText.textContent = view.title;
    el.titleText.dataset.align = 'center';
    squeeze(el.titleText, 752);
    return true;
  }

  function draw(t, out) {
    const a = introAt(t);
    const quadOn = t < 1042;
    const shift = t > 942 ? a.boxShift : 0;
    el.quad.forEach(item => {
      const w = item.color === 'gray' && t < 200 ? 0 : a[item.color];
      box(item.node, item.side < 0 ? C - w - shift : C + 2 + shift, 890 - a.boxH / 2, quadOn && w > 2 ? w - 2 : 0, a.boxH);
      item.node.style.opacity = t < 25 ? '0.75' : '';
    });
    const bar = t > 942 ? a.bar : 0;
    const top = a.top;
    box(el.barL, C - bar, top, bar - a.x / 2, BAR_H);
    box(el.barR, C + a.x / 2, top, bar - a.x / 2, BAR_H);
    box(el.x, C - a.x / 2, top, bar ? a.x : 0, BAR_H);
    el.xText.style.opacity = t > 970 ? '1' : '0';
    el.xText.style.transform = `translateX(-50%) scaleX(${Math.min(1, a.x / 30).toFixed(3)})`;
    Object.assign(el.names.home.style, { left: `${(C - 450 + a.namesIn + 97).toFixed(2)}px`, top: `${top.toFixed(2)}px`, opacity: a.names.toFixed(3) });
    Object.assign(el.names.away.style, { left: `${(C + 29 - a.namesIn).toFixed(2)}px`, top: `${top.toFixed(2)}px`, opacity: a.names.toFixed(3) });
    // Escudos: giram saindo do meio, cada um na sua metade; depois correm para as pontas e a barra corta.
    const cy = t <= 927 ? 890 : t < 1042 ? 890 + (top + BAR_H / 2 - 890) * Math.min(1, (t - 927) / 115) : top + BAR_H / 2;
    [['home', -1], ['away', 1]].forEach(([side, s]) => {
      const { clip, img } = el.crest[side];
      const pad = a.crestPad;
      const [x, y, w, h] = t < 942 ? (s < 0 ? [480, 700, C - 480, 360] : [C, 700, 480, 360]) : t < 1030 ? [400, 700, 1120, 360] : [C - HALF, top - pad, HALF * 2, BAR_H + pad * 2];
      box(clip, x, y, t >= 326 ? w : 0, h);
      const size = a.crestSize;
      Object.assign(img.style, { left: `${(C + s * a.crest - size / 2 - x).toFixed(2)}px`, top: `${(cy - size / 2 - y).toFixed(2)}px`, width: `${size.toFixed(2)}px`, height: `${size.toFixed(2)}px`, transform: `scaleX(${a.spin.toFixed(3)})` });
    });
    box(el.thread, C - bar + 3, top + BAR_H + 3, t > 1130 ? bar * 2 - 6 : 0, 5);
    const stripTop = top + BAR_H + 10;
    const hasStrip = Boolean(view.line || view.logos.length);
    box(el.strip, C - 448, stripTop, hasStrip && t > 1192 ? 900 : 0, Math.max(0, a.violetBottom + 1 - stripTop));
    el.stripIn.style.top = `${a.now.toFixed(2)}px`;
    el.stripIn.style.opacity = Math.max(0, Math.min(1, (t - 1192) / 120)).toFixed(3);
    box(el.title, C - 400, a.title, view.title && t > 1250 ? 792 : 0, top - 2 - a.title);
    el.titleText.style.top = `${(a.titleText - 25 - a.title).toFixed(2)}px`;
    const o = out >= 0 ? outAt(out) : { y: 0, alpha: 1, logos: 1 };
    el.node.style.transform = o.y ? `translateY(${o.y.toFixed(2)}px)` : '';
    el.node.style.opacity = o.alpha.toFixed(3);
    el.logos.forEach(img => { img.style.opacity = o.logos.toFixed(3); });
  }
  function frame() {
    if (!el) return;
    if (frozen) { draw(frozen.t, frozen.out); return; }
    draw(now() - start, leaveAt ? now() - leaveAt : -1);
  }
  function loop() {
    cancelAnimationFrame(raf);
    const step = () => { if (!el) return; frame(); if (leaveAt || now() - start < ENTER_MS + 100) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
  }
  function end() {
    clearTimeout(hideTimer);
    clearTimeout(endTimer);
    cancelAnimationFrame(raf);
    if (el) el.node.remove();
    el = null;
    leaveAt = 0;
    if (onChange) onChange();
  }
  // O fim vem pelo tempo, não pelos quadros (o navegador pode atrasar o desenho).
  function hide(animated) {
    if (!el) return;
    if (!animated) { end(); return; }
    if (leaveAt) return;
    clearTimeout(hideTimer);
    leaveAt = now();
    endTimer = setTimeout(end, OUT_MS);
    loop();
  }
  function show(game, options, request, still) {
    if (el) { clearTimeout(hideTimer); clearTimeout(endTimer); cancelAnimationFrame(raf); el.node.remove(); el = null; }
    view = introView(game, options);
    gameId = game.id;
    leaveAt = 0;
    if (!build()) return;
    start = now() - (still ? ENTER_MS : 0);
    if (!request.fixed) hideTimer = setTimeout(() => hide(true), ENTER_MS + Math.max(1, Number(request.seconds) || 8) * 1000);
    frame();
    loop();
  }

  window.PlacarSportvIntro = {
    update(request, options, game, state) {
      onChange = state.onChange || onChange;
      if (!state.active || !game) { memory = Number((request || {}).id) || 0; if (el) end(); return; }
      if (el && game.id !== gameId) end();
      if (el && state.blocked) hide(false);
      const step = introStep(memory, request, state.blocked);
      memory = step.memory;
      if (step.action === 'hide') hide(true);
      else if (step.action === 'show') show(game, options, request, step.still);
      else if (el && !leaveAt) {
        // Correção com ela no ar (nome, campeonato, linha de baixo): redesenha parada.
        const next = introView(game, options);
        if (JSON.stringify(next) !== JSON.stringify(view)) { view = next; el.node.remove(); build(); frame(); loop(); }
      }
    },
    busy: () => Boolean(el),
    // Quadro fixo (testes e comparação com o vídeo).
    freeze(t, out = -1) { frozen = t === null ? null : { t, out }; frame(); if (t === null) loop(); },
    debug: () => ({ on: Boolean(el), leaving: Boolean(leaveAt), memory })
  };
})();
