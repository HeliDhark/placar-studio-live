(function () {
  'use strict';

  // Vinheta Institucional: a abertura do tema SporTV (recriada quadro a quadro, 30 por segundo, da "Vinheta curta do
  // Brasileirão Série A (2021)"), com imagens, nome, textos e cores que a pessoa pode trocar. Usada na abertura do tema
  // (painel, sempre no padrão) e como vinheta (tela do placar e fonte só da vinheta).

  // ---- Regras puras (testadas) ----
  const END = 232; // a partir daqui a faixa inclinada abre o painel
  const TOTAL = 242;
  const FPS = 30;
  const DEFAULTS = {
    startImage: '', endImage: '', name: '', word: 'sportv', rows: 'sportv', outline: 'Campeão',
    colors: { white: '#eff7ec', navy: '#0a003f', cyan: '#1cffee', red: '#e1002a', blue: '#1800f2', purple: '#6300f3' }
  };
  const clean = (value, size) => String(value === undefined || value === null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, size);
  // Escolhas da pessoa por cima do padrão: texto vazio volta ao padrão; cor só #rrggbb.
  function options(value) {
    const from = value && typeof value === 'object' ? value : {};
    const colors = from.colors && typeof from.colors === 'object' ? from.colors : {};
    return {
      startImage: String(from.startImage || ''), endImage: String(from.endImage || ''), name: clean(from.name, 20),
      word: clean(from.word, 14) || DEFAULTS.word, rows: clean(from.rows, 14) || DEFAULTS.rows, outline: clean(from.outline, 18) || DEFAULTS.outline,
      colors: Object.fromEntries(Object.entries(DEFAULTS.colors).map(([key, color]) => [key, /^#[0-9a-f]{6}$/i.test(colors[key]) ? colors[key] : color]))
    };
  }
  // Pedaços dos degraus: até 4 grupos de letras (sportv = sp, or, t, v).
  function chunks(word) {
    if (word === 'sportv') return ['sp', 'or', 't', 'v'];
    const letters = [...word];
    const size = Math.max(1, Math.ceil(letters.length / 4));
    return Array.from({ length: Math.ceil(letters.length / size) }, (_, index) => letters.slice(index * size, (index + 1) * size).join(''));
  }
  function track(points, f) {
    if (f <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i += 1) {
      const [f1, v1] = points[i];
      if (f <= f1) { const [f0, v0] = points[i - 1]; return v0 + ((v1 - v0) * (f - f0)) / (f1 - f0); }
    }
    return points[points.length - 1][1];
  }
  // Ponto da borda inclinada na última linha (y = 1080) em cada quadro.
  const M = {
    slashL: [[26, 1079], [27, 873], [28, 757], [29, 693], [30, 638], [31, 636], [32, 627], [33, 620]],
    slashR: [[26, 1215], [27, 1174], [28, 1048], [29, 905], [30, 767], [31, 762], [32, 695], [33, 600]],
    spread: [[30, 14], [33, 11], [34, 5.6], [36, 3], [38, 1.6], [40, 0.2], [43, 0]],
    cyanIn: [[35, 1960], [36, 1800], [37, 1747], [38, 1695], [39, 1589], [40, 1537], [41, 1484], [42, 1383], [43, 1283], [44, 1182], [45, 1081], [46, 981], [47, 975], [48, 880], [49, 171], [50, 165], [51, -700]],
    navyIn: [[52, 2500], [53, 1209], [54, 501], [55, 495], [56, -210], [57, -900]],
    word: [[71, 1.378], [72, 1.202], [73, 1.149], [74, 1.112], [75, 1.084], [76, 1.064], [77, 1.047], [78, 1.035], [80, 1.026], [81, 1.02], [82, 1.014], [83, 1.005], [84, 1]],
    boxL: [[112, 481], [114, 479], [116, 477], [118, 473], [119, 468], [120, 464], [121, 460], [122, 455], [123, 447], [124, 436], [125, 420]],
    boxT: [[112, 345], [116, 344], [118, 343], [119, 341], [120, 339], [121, 337], [122, 335], [123, 332], [124, 327], [125, 321]],
    stagger: [[128, 78], [129, 76], [131, 66], [134, 48], [137, 33], [140, 18], [143, 6], [146, 0]],
    grow: [[128, 1], [131, 1.02], [134, 1.06], [139, 1.12], [143, 1.18], [147, 1.22]],
    outline: [[158, 0.9], [165, 1], [167, 1.042], [169, 1.069], [177, 1.18], [183, 1.26]],
    purpleOut: [[175, 2100], [176, 1799], [177, 1513], [178, 1227], [179, 943], [180, 370], [181, 83], [182, -203], [183, -600]],
    logo: [[193, 934], [194, 834], [195, 789], [196, 763], [197, 743], [198, 733], [200, 720], [202, 707], [204, 695], [210, 685], [240, 680]],
    frame: [[195, 0], [196, 23], [197, 30], [198, 37], [200, 42], [201, 47], [202, 50], [204, 56], [206, 58]],
    open: [[232, 2500], [241, -700]]
  };
  // Que parte da abertura está na tela.
  const PARTS = [['mark', 0], ['name', 24], ['cyan', 36], ['half', 58], ['giant', 64], ['word', 71], ['letters', 90], ['box', 112], ['rows', 128], ['rowsBig', 148], ['halfBack', 154], ['outline', 158], ['cut', 186], ['logoBig', 189], ['logo', 193]];
  const partAt = f => PARTS.reduce((found, part) => (f >= part[1] ? part[0] : found), 'mark');
  // Letras que já apareceram no contorno (quadros 93 a 108).
  const lettersAt = f => (f < 93 ? 0 : f < 96 ? 1 : f < 100 ? 3 : f < 105 ? 4 : f < 108 ? 5 : 6);

  window.PlacarInstitucionalRules = { track, M, PARTS, partAt, lettersAt, options, chunks, DEFAULTS, TOTAL, END, FPS };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const MARK = 'M-144.5 -135.6Q-152.2 -126.2 -157.6 -115.4Q-163.0 -104.5 -165.6 -93.8Q-168.2 -83.0 -167.9 -63.6Q-167.5 -44.2 -164.8 -33.4Q-162.0 -22.5 -158.5 -15.2Q-155.0 -8.0 -148.9 -0.4Q-142.8 7.2 -135.8 13.0Q-128.8 18.8 -116.1 25.1Q-103.5 31.5 -89.6 35.6Q-75.8 39.8 -57.2 42.8Q-38.8 45.8 1.8 49.9Q42.2 54.0 47.1 56.2Q52.0 58.5 54.2 60.6Q56.5 62.8 59.5 71.2L62.5 79.8L116.0 79.2L169.5 78.8L169.0 65.5Q168.5 52.2 164.6 37.5Q160.8 22.8 153.8 11.2Q146.8 -0.2 135.5 -9.9Q124.2 -19.5 112.4 -25.5Q100.5 -31.5 82.9 -36.5Q65.2 -41.5 9.2 -47.6Q-46.8 -53.8 -52.4 -56.4L-58.0 -59.0L-60.4 -63.0Q-62.8 -67.0 -62.8 -70.4Q-62.8 -73.8 -61.6 -76.2L-60.5 -78.8L-55.0 -82.2L-49.5 -85.8L24.2 -86.2L98.0 -86.8L117.8 -131.6L137.5 -176.5L137.2 -177.9L137.0 -179.2L42.9 -179.5Q-51.2 -179.8 -60.8 -178.5Q-70.2 -177.2 -84.2 -173.1Q-98.2 -169.0 -108.0 -164.1Q-117.8 -159.2 -127.2 -152.1Q-136.8 -145.0 -144.5 -135.6Z';
  const LETTERS = [[3, 224], [239, 492], [514, 769], [800, 952], [974, 1122], [1134, 1395]];
  const SKEW = 0.427; // 23° das faixas do SporTV
  const FAR = 6000;
  const image = new Image();
  const tinted = new Map();
  // O logo (branco, com transparência) em outra cor; o traço debaixo do S pode sair em vermelho.
  function logo(color, markColor) {
    const key = `${color}${markColor}`;
    if (tinted.has(key)) return tinted.get(key);
    const node = document.createElement('canvas');
    node.width = 1400;
    node.height = 392;
    const g = node.getContext('2d');
    g.drawImage(image, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, 1400, 392);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = markColor;
    g.fillRect(0, 246, 152, 70);
    tinted.set(key, node);
    return node;
  }
  // fonts: { italic, plain } (o painel e a tela do OBS têm nomes diferentes); size: tamanho fixo (tela do OBS) ou a janela.
  function painter(canvas, { config, fonts, size }) {
    const C = { ...config.colors, line: config.colors.blue };
    const ITALIC = fonts.italic;
    const pictures = { start: config.pictures && config.pictures.start, end: config.pictures && config.pictures.end };
    const g = canvas.getContext('2d');
    let view = { l: 0, t: 0, r: 1920, b: 1080 };
    const fit = () => {
      const ratio = size ? 1 : Math.min(2, window.devicePixelRatio || 1);
      const w = size ? size.w : canvas.clientWidth || window.innerWidth;
      const h = size ? size.h : canvas.clientHeight || window.innerHeight;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      // Cabe inteira; em pé (celular) aproxima o meio, porque as faixas e os fundos passam das bordas.
      const scale = Math.max(Math.min(w / 1920, h / 1080), Math.min(w / 1100, h / 1080));
      view = { l: 960 - w / 2 / scale, r: 960 + w / 2 / scale, t: 540 - h / 2 / scale, b: 540 + h / 2 / scale };
      g.setTransform(scale * ratio, 0, 0, scale * ratio, (w / 2 - 960 * scale) * ratio, (h / 2 - 540 * scale) * ratio);
    };
    fit();
    const fill = color => { g.fillStyle = color; g.fillRect(view.l - 2, view.t - 2, view.r - view.l + 4, view.b - view.t + 4); };
    // Tudo à direita (ou à esquerda) da borda inclinada que passa por (x, 1080).
    function side(x, right, skew = SKEW) {
      const at = y => x + (1080 - y) * skew;
      g.beginPath();
      g.moveTo(at(-FAR), -FAR);
      g.lineTo(at(FAR), FAR);
      g.lineTo(right ? FAR * 2 : -FAR * 2, FAR);
      g.lineTo(right ? FAR * 2 : -FAR * 2, -FAR);
      g.closePath();
    }
    function clipped(path, draw) { g.save(); path(); g.clip(); draw(); g.restore(); }
    // Imagem da pessoa no lugar do S: mesma altura, sem deformar.
    function picture(img, x, y, w, hMax) {
      const k = Math.min(w / img.naturalWidth, hMax / img.naturalHeight);
      g.drawImage(img, x - (img.naturalWidth * k) / 2, y - (img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
    }
    function mark(x, y, k, color, red = C.red) {
      if (pictures.start) { picture(pictures.start, x, y, 620 * k, 360 * k); return; }
      g.save();
      g.translate(x, y);
      g.scale(k, k);
      g.fillStyle = color;
      g.fill(new Path2D(MARK));
      g.fillStyle = red;
      g.beginPath();
      [[-128.5, 86], [51, 86], [15.5, 179], [-168.5, 179]].forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
      g.fill();
      g.restore();
    }
    // Logo com largura dada, centrado em (x, y); spread afasta as letras para a esquerda.
    function name(x, y, width, color, markColor, spread = 0, from = -FAR) {
      if (config.name) {
        // Nome digitado no lugar do logo: mesma entrada, letra a letra.
        g.font = `700 120px ${fonts.plain}`;
        g.textBaseline = 'alphabetic';
        g.textAlign = 'left';
        const letters = [...config.name];
        const widths = letters.map(letter => g.measureText(letter).width);
        const full = widths.reduce((sum, value) => sum + value, 0);
        const k = Math.min(width / full, width / 400);
        let left = x - (full * k) / 2;
        g.fillStyle = color;
        letters.forEach((letter, i) => {
          const at = left - (letters.length - 1 - i) * spread;
          if (at >= from) { g.save(); g.translate(at, y); g.scale(k, k); g.fillText(letter, 0, 42); g.restore(); }
          left += widths[i] * k;
        });
        return;
      }
      const k = width / 1392;
      const source = logo(color, markColor);
      LETTERS.forEach(([a, b], i) => {
        const left = x - width / 2 + (a - 5) * k - (5 - i) * spread;
        if (left >= from) g.drawImage(source, a - 2, 0, b - a + 4, 392, left, y - 196 * k, (b - a + 4) * k, 392 * k);
      });
    }
    // Texto em itálico do pacote, medido uma vez e encaixado numa largura.
    function text(value, x, y, width, { color, stroke, line = 2, size = 300, base = 'middle', letter } = {}) {
      g.font = `700 ${size}px ${ITALIC}`;
      g.textBaseline = 'alphabetic';
      g.textAlign = 'left';
      const full = g.measureText(letter || value).width;
      // Palavra curta não estoura a altura: a letra vai até 1,35 vez a do padrão.
      const k = Math.min(width / full, (width / g.measureText('sportv').width) * 1.35);
      g.save();
      g.translate(x, y);
      g.scale(k, k);
      const own = g.measureText(value).width;
      const box = g.measureText('o');
      const down = base === 'middle' ? box.actualBoundingBoxAscent / 2 : 0;
      if (color) { g.fillStyle = color; g.fillText(value, -own / 2, down); }
      if (stroke) { g.strokeStyle = stroke; g.lineWidth = line / k; g.lineJoin = 'miter'; g.miterLimit = 3; g.strokeText(value, -own / 2, down); }
      g.restore();
    }
    // Linhas de "sportv" em degraus: cheia no meio, contornos em cima e embaixo.
    function rows(f, zoom) {
      fill(C.cyan);
      const drop = f >= 148 ? 0 : track(M.stagger, f);
      const groups = chunks(config.rows);
      g.font = `700 100px ${ITALIC}`;
      const size = 650 * zoom * Math.min(1.2, g.measureText('sportv').width / g.measureText(config.rows).width);
      g.font = `700 ${size}px ${ITALIC}`;
      g.textBaseline = 'alphabetic';
      g.textAlign = 'left';
      const widths = groups.map(value => g.measureText(value).width);
      const total = widths.reduce((sum, value) => sum + value, 0);
      const pitch = size * 0.86;
      const gap = size * 0.1;
      for (let row = -Math.ceil(540 / pitch) - 1; row <= Math.ceil(540 / pitch) + 1; row += 1) {
        const solid = row === 0;
        const copies = solid ? [0] : [-2, -1, 0, 1, 2];
        copies.forEach(copy => {
          let x = 960 - total / 2 + copy * (total + gap) + (solid ? 0 : row * 26 - 14);
          groups.forEach((value, i) => {
            const y = 540 + size * 0.27 + row * pitch + (i % 2 ? drop : -drop) * zoom;
            if (solid) { g.fillStyle = C.navy; g.fillText(value, x, y); }
            else { g.strokeStyle = C.navy; g.lineWidth = 3; g.strokeText(value, x, y); }
            x += widths[i];
          });
        });
      }
    }
    const inset = pad => { g.fillRect(view.l + pad, view.t + pad, view.r - view.l - pad * 2, view.b - view.t - pad * 2); };
    function paint(f) {
      g.globalCompositeOperation = 'source-over';
      const part = partAt(f);
      const step = Math.floor(f);
      if (part === 'mark') { fill(C.white); mark(960, 526, step < 13 ? 0.622 : 1, C.navy); }
      else if (part === 'name') {
        fill(C.navy);
        if (step >= 26) {
          const l = track(M.slashL, f);
          const r = track(M.slashR, f);
          const width = 523;
          // Cada letra aparece inteira depois que a faixa vermelha passa.
          if (step >= 28) name(960, 525, width, '#fff', '#fff', track(M.spread, f), step < 33 ? r + 20 : -FAR);
          if (r > l) { g.fillStyle = C.red; g.beginPath(); [[l + 40, 479], [r + 40, 479], [r, 572], [l, 572]].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.fill(); }
        }
      } else if (part === 'cyan') {
        fill(C.navy);
        if (step < 53) {
          name(960, 525, 523, '#fff', step < 39 ? '#fff' : C.red, track(M.spread, f));
          clipped(() => side(track(M.cyanIn, f), true), () => { fill(C.cyan); name(960, 525, 575, C.navy, C.red); });
        } else clipped(() => side(track(M.navyIn, f), false), () => { fill(C.cyan); name(960, 525, 575, C.navy, C.red); });
      } else if (part === 'half' || part === 'halfBack') {
        const back = part === 'halfBack';
        fill(back ? C.cyan : C.navy);
        g.fillStyle = back ? C.navy : C.cyan;
        side(873, false, 0.1575);
        g.fill();
      } else if (part === 'giant') { fill(C.navy); text(config.word, 1010, 560, 6100, { color: C.cyan, letter: 'sportv' }); }
      else if (part === 'word') {
        const dark = step < 74;
        fill(dark ? C.navy : C.cyan);
        text(config.word, 963, 540, 865 * track(M.word, f), { color: dark ? C.cyan : C.navy });
      } else if (part === 'letters' || part === 'box') {
        fill(C.navy);
        const l = part === 'letters' ? 482 : track(M.boxL, f);
        const t = part === 'letters' ? 346 : track(M.boxT, f);
        g.fillStyle = C.cyan;
        if (step >= 126) g.fillRect(128, 201, 1667, 737);
        else g.fillRect(l, t, 1921 - l * 2, 1114 - t * 2);
        if (part === 'letters') {
          const all = [...config.word];
          const count = Math.ceil((lettersAt(step) / 6) * all.length);
          if (step >= 109) text(config.word, 960, 543, 1430, { color: C.blue });
          else if (count) text(all.slice(0, count).join(''), 960, 543, 1430, { stroke: C.line, line: 3, letter: config.word });
        } else if (step < 124) mark(960, 558, 0.622, C.navy);
      } else if (part === 'rows') rows(f, track(M.grow, f));
      else if (part === 'rowsBig') rows(148, 1.85);
      else if (part === 'outline') {
        const bg = step < 165 ? C.blue : step < 170 ? C.navy : C.purple;
        const draw = () => text(config.outline, 951, 560, 1180 * track(M.outline, f), { stroke: C.cyan, line: 2.5 });
        fill(bg);
        if (step < 176) draw();
        else {
          fill(C.navy);
          text(config.outline, 960, 570, 1640 + (f - 178) * 40, { stroke: C.blue, line: 5 });
          clipped(() => side(track(M.purpleOut, f), false), () => { fill(C.purple); draw(); });
        }
      } else if (part === 'cut') { fill(C.blue); g.fillStyle = C.cyan; g.beginPath(); [[-FAR, 487 + FAR * 0.3345], [1456, 0], [1456, -FAR], [1694, -FAR], [1694, 0], [1694 + FAR * 0.47, FAR], [-FAR, FAR * 2]].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.fill(); }
      else if (part === 'logoBig') { fill(C.cyan); mark(pictures.start ? 960 : 860, pictures.start ? 540 : 470, 4.6, C.blue); }
      else {
        const pad = track(M.frame, f);
        fill(C.navy);
        g.fillStyle = C.cyan;
        inset(pad);
        if (pictures.end) picture(pictures.end, 960, 540, track(M.logo, f) * 1.15, 620);
        else name(960, 540, track(M.logo, f), C.blue, C.red);
        if (f >= END) { g.globalCompositeOperation = 'destination-out'; side(track(M.open, f), true); g.fillStyle = '#000'; g.fill(); }
      }
    }
    return { paint, fit };
  }
  // Imagens e fontes prontas antes de começar; devolve as opções com as imagens carregadas.
  const load = src => new Promise(resolve => { if (!src) { resolve(null); return; } const node = new Image(); node.onload = () => resolve(node.naturalWidth ? node : null); node.onerror = () => resolve(null); node.src = src; });
  async function prepare(value, fonts) {
    const config = options(value);
    const logoReady = image.complete && image.naturalWidth ? null : new Promise(resolve => { image.onload = resolve; image.onerror = resolve; image.src = 'assets/sportv-logo-hd.png'; });
    const [start, end] = await Promise.all([load(config.startImage), load(config.endImage), logoReady, ...[fonts.italic, fonts.plain].map(font => (document.fonts && document.fonts.load ? document.fonts.load(`700 100px ${font}`).catch(() => {}) : null))]);
    return { ...config, pictures: { start, end } };
  }
  window.PlacarInstitucional = { painter, prepare };
})();

