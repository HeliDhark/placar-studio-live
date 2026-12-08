(function () {
  'use strict';

  // Institucional da Globo (pedido de 08/12): a vinheta "Boletim Futebol Globo" refeita em código pelo GPT
  // (imagens-tema-globo/vinheta-em-codigo/vinheta-selecao.*), aqui só a parte que desenha — sem o editor.
  // Duas animações: "unica" (uma cor, a do Boletim Futebol, 5,40 s) e "troca" (duas cores: bola → símbolo na paleta
  // azul/violeta → cartela, 4,521 s, a do Boletim Seleção). Cartela: título em até 3 linhas, linha menor e ano opcionais.
  // Depende de globo-vinheta-ball.js (PlacarVinhetaFutebolBall) e globo-vinheta-rules.js (PlacarVinhetaFutebolRules).
  // Fontes em fonts/globo-vinheta/*.css (Rubik, Montserrat, Nunito, League Spartan, Globotipo, Bajazzo demo).

  // ---- Regras puras (testadas) ----
  const COLORS = {
    bTL: '#337300', bTR: '#f4df03', bBL: '#008146', bBR: '#02bfd3', bMid: '#34a600',
    ballLight: '#e8fcf7', ballShadow: '#399d9b', ballRim: '#52c718', ballHalo: '#a3f6bd',
    sTL: '#701cff', sTR: '#40eaf0', sBL: '#304adf', sBR: '#009deb', sMid: '#156de5',
    sMetal: '#f6f1f7', sBevel: '#35b2c5', sWindowLeft: '#3ca9ed', sWindowRight: '#5b36ec', sShadow: '#08174d',
    tTL: '#337400', tTR: '#f5dc00', tBL: '#006847', tBR: '#00c5df', tMid: '#48ab0d',
    tMetal: '#f5f2ff', tBevel: '#00a7f3', tWindowLeft: '#88b900', tWindowRight: '#00c0cb', tShadow: '#093c21',
    titleColor: '#ffffff', subtitleColor: '#f5faf6', yearColor: '#eee819'
  };
  const PALETTES = {
    'Seleção': {},
    'Verde e ouro': {
      bTL: '#18421f', bTR: '#f4c434', bBL: '#105143', bBR: '#84b757', bMid: '#498a39',
      ballLight: '#fff7db', ballShadow: '#a18b41', ballRim: '#70bc49', ballHalo: '#e5e99a',
      sTL: '#154c44', sTR: '#d3a43b', sBL: '#0d352c', sBR: '#548a42', sMid: '#557841',
      sBevel: '#80ac50', sWindowLeft: '#338f5a', sWindowRight: '#deb02e', sShadow: '#0c261e',
      tTL: '#243d1e', tTR: '#f7ca3a', tBL: '#124536', tBR: '#71a352', tMid: '#508b44',
      tBevel: '#80ba51', tWindowLeft: '#bd9619', tWindowRight: '#438e5a', yearColor: '#ffd35c'
    },
    'Azul noturno': {
      bTL: '#131a5c', bTR: '#73a9f8', bBL: '#133459', bBR: '#68cee0', bMid: '#254d99',
      ballLight: '#ecf7ff', ballShadow: '#5964b0', ballRim: '#358ac7', ballHalo: '#97d3ff',
      sTL: '#421da1', sTR: '#619aed', sBL: '#222864', sBR: '#2faac2', sMid: '#423fa2',
      sBevel: '#6988d5', sWindowLeft: '#399ccc', sWindowRight: '#6546c8', sShadow: '#080c35',
      tTL: '#15264a', tTR: '#577de3', tBL: '#102139', tBR: '#2aaabf', tMid: '#245681',
      tBevel: '#468fbd', tWindowLeft: '#3b689e', tWindowRight: '#2ebfcd', yearColor: '#a4eff1'
    }
  };
  const FONTS = {
    rubik: { name: 'Rubik', family: '"Rubik"', black: 900 },
    nunito: { name: 'Nunito', family: '"Nunito"', black: 1000 },
    spartan: { name: 'League Spartan', family: '"League Spartan"', black: 900 },
    montserrat: { name: 'Montserrat', family: '"Montserrat"', black: 900 },
    'bajazzo-xbd': { name: 'Bajazzo ExtraBold (Demo)', family: '"Bajazzo Demo ExtraBold", "Nunito"', black: 800 },
    'bajazzo-light': { name: 'Bajazzo Light (Demo)', family: '"Bajazzo Demo Light", "Nunito"', black: 300 },
    'globotipo-web-bold': { name: 'Globotipo Web Bold', family: '"Globotipo Web Bold"', black: 400 },
    'globotipo-web-semibold': { name: 'Globotipo Web Semibold', family: '"Globotipo Web Semibold"', black: 400 },
    'globotipo-web-regular': { name: 'Globotipo Web Regular', family: '"Globotipo Web Regular"', black: 400 },
    'globotipo-web-light': { name: 'Globotipo Web Light', family: '"Globotipo Web Light"', black: 400 },
    'globotipo-texto-274': { name: 'Globotipo Texto Bold (274)', family: '"Globotipo Texto Bold (274)"', black: 400 },
    'globotipo-texto-276': { name: 'Globotipo Texto Bold (276)', family: '"Globotipo Texto Bold (276)"', black: 400 },
    'globotipo-corporativa': { name: 'Globotipo Corporativa', family: '"Globotipo Corporativa"', black: 400 }
  };
  const ALIGNMENTS = { esquerda: 0, centro: 0.5, direita: 1 };
  // Padrão pedido pelo usuário: só FUTEBOL (sem linha menor e sem ano).
  const DEFAULTS = {
    lines: 'FU\nTE\nBOL', caption: '', edition: '', showCaption: false,
    headlineFont: 'rubik', captionFont: 'montserrat', editionFont: 'montserrat', alignment: 'esquerda', colors: {}
  };
  const TIMING = {
    unica: { cut: 1.335, titleStart: 1.335, duration: 5.4, settled: 2.0 },
    troca: { cut: 1.42, titleStart: 2.035, duration: 4.521, settled: 2.65 }
  };
  // Ajustes guardados → ajustes limpos (o servidor usa a mesma regra).
  function cleanConfig(raw) {
    const value = raw && typeof raw === 'object' ? raw : {};
    const text = (key, max) => (typeof value[key] === 'string' ? value[key].replace(/\r/g, '').slice(0, max) : DEFAULTS[key]);
    const colors = {};
    const saved = value.colors && typeof value.colors === 'object' ? value.colors : {};
    Object.keys(COLORS).forEach(key => { if (/^#[0-9a-f]{6}$/i.test(saved[key] || '')) colors[key] = String(saved[key]).toLowerCase(); });
    return {
      lines: text('lines', 60), caption: text('caption', 42), edition: text('edition', 12),
      showCaption: typeof value.showCaption === 'boolean' ? value.showCaption : DEFAULTS.showCaption,
      headlineFont: Object.hasOwn(FONTS, value.headlineFont) ? value.headlineFont : DEFAULTS.headlineFont,
      captionFont: Object.hasOwn(FONTS, value.captionFont) ? value.captionFont : DEFAULTS.captionFont,
      editionFont: Object.hasOwn(FONTS, value.editionFont) ? value.editionFont : DEFAULTS.editionFont,
      alignment: Object.hasOwn(ALIGNMENTS, value.alignment) ? value.alignment : DEFAULTS.alignment,
      colors
    };
  }
  // Tipo pedido na Mesa → animação.
  const animationOf = kind => (kind === 'globoOne' ? 'unica' : kind === 'globoTwo' ? 'troca' : '');
  // Tempos para a Mesa trocar a cena do OBS escondida: a vinheta cobre a tela do começo ao fim.
  const coverTimes = animation => { const t = TIMING[animation] || TIMING.troca; return { cut: Math.round(t.cut * 1000), total: Math.round(t.duration * 1000) }; };

  const rules = { COLORS, PALETTES, FONTS, ALIGNMENTS, DEFAULTS, TIMING, cleanConfig, animationOf, coverTimes };
  if (typeof module !== 'undefined' && module.exports) module.exports = rules;
  if (typeof window !== 'undefined') window.PlacarGloboVinhetaRules = rules;
  if (typeof document === 'undefined') return;

  const SVGNS = 'http://www.w3.org/2000/svg';
  const WIDTH = 1280;
  const HEADLINE_SIZE = 145;
  const HEADLINE_GAP = 20;
  const TEXT_LEFT = 632;
  const TEXT_HEIGHT_LIMIT = 620;
  const TITLE_CENTER_Y = 361;
  const APERTURE = [
    [[178, 270], [500, 232], [822, 270]], [[822, 270], [870, 275.5], [874.5, 315]],
    [[874.5, 315], [895.5, 500], [874.5, 685]], [[874.5, 685], [870, 725.5], [822, 731]],
    [[822, 731], [500, 765], [178, 731]], [[178, 731], [130, 725.5], [125.5, 685]],
    [[125.5, 685], [104.5, 500], [125.5, 315]], [[125.5, 315], [130, 275.5], [178, 270]]
  ];
  const frontOutline = 'M178 270 ' + APERTURE.map(([, b, c]) => 'Q' + b.join(' ') + ' ' + c.join(' ')).join(' ') + ' Z';
  const outlinePoints = APERTURE.flatMap(([a, b, c]) => Array.from({ length: 10 }, (_, i) => {
    const t = i / 10, u = 1 - t;
    const x = (u * u * a[0] + 2 * u * t * b[0] + t * t * c[0] - 500) / 465;
    const y = (u * u * a[1] + 2 * u * t * b[1] + t * t * c[1] - 500) / 465;
    return [x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))];
  }));
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  let serial = 0;

  // Monta a vinheta dentro de host (posicionado). config: ajustes (cleanConfig); animation: 'unica' | 'troca'.
  function create(host, config = {}, { animation = 'troca', fit = 'cover' } = {}) {
    const ballApi = window.PlacarVinhetaFutebolBall;
    const football = window.PlacarVinhetaFutebolRules;
    let settings = cleanConfig(config);
    let colors = { ...COLORS, ...settings.colors };
    let lastTime = 0;
    const mode = TIMING[animation] ? animation : 'troca';
    const single = mode === 'unica';
    const timing = single
      ? { cut: football.CUT, titleStart: football.CUT, duration: football.END, settled: 120 * ballApi.SECONDS_PER_FRAME }
      : TIMING.troca;
    const id = 'gv' + (++serial);
    const stage = document.createElement('div');
    stage.style.cssText = 'position:absolute;left:0;top:0;width:1280px;height:720px;overflow:hidden;transform-origin:0 0;background:#000';
    stage.innerHTML = `<div data-part="background" style="position:absolute;inset:0"></div><canvas data-part="ball" style="position:absolute"></canvas>
      <svg data-part="art" viewBox="0 0 1280 720" style="position:absolute;inset:0;width:100%;height:100%;overflow:hidden">
        <defs>
          <clipPath id="${id}-outline"><circle cx="500" cy="500" r="465"/></clipPath>
          <clipPath id="${id}-aperture"><path data-part="aperture-clip"/></clipPath>
          <radialGradient id="${id}-metal" cx="68%" cy="22%" r="80%"><stop stop-color="var(--metal)"/><stop offset=".46" stop-color="color-mix(in srgb, var(--metal) 85%, var(--bevel))"/><stop offset=".78" stop-color="color-mix(in srgb, var(--metal) 42%, var(--bevel))"/><stop offset="1" stop-color="var(--bevel)"/></radialGradient>
          <linearGradient id="${id}-screen" x1="5%" y1="36%" x2="92%" y2="70%"><stop stop-color="var(--screen-left)"/><stop offset="1" stop-color="var(--screen-right)"/></linearGradient>
          <radialGradient id="${id}-pearl" cx="67%" cy="25%" r="80%"><stop stop-color="var(--metal)"/><stop offset=".38" stop-color="color-mix(in srgb, var(--metal) 84%, var(--bevel))"/><stop offset=".76" stop-color="color-mix(in srgb, var(--metal) 35%, var(--bevel))"/><stop offset="1" stop-color="color-mix(in srgb, var(--screen-left) 45%, var(--bevel))"/></radialGradient>
          <filter id="${id}-soft" x="-80%" y="-100%" width="260%" height="300%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="31"/></filter>
        </defs>
        <ellipse data-part="shadow" cx="0" cy="0" rx="165" ry="84" fill="var(--shadow)" filter="url(#${id}-soft)"/>
        <g data-part="title"><g data-part="headlines" fill="var(--title-color)"><text></text><text></text><text></text></g>
          <text data-part="subtitle" y="549" fill="var(--subtitle-color)"></text><text data-part="year" y="635" fill="var(--year-color)"></text></g>
        <g data-part="globe" clip-path="url(#${id}-outline)"><circle cx="500" cy="500" r="465" fill="url(#${id}-metal)"/><path data-part="aperture" fill="url(#${id}-screen)"/>
          <circle data-part="pearl" cy="500" r="197.15" fill="url(#${id}-pearl)" clip-path="url(#${id}-aperture)"/></g>
      </svg>`;
    host.appendChild(stage);
    const part = name => stage.querySelector(`[data-part="${name}"]`);
    const background = part('background'), canvas = part('ball'), art = part('art'), globe = part('globe');
    const shadow = part('shadow'), title = part('title'), aperture = part('aperture'), apertureClip = part('aperture-clip');
    const pearl = part('pearl'), headlines = [...part('headlines').children], subtitle = part('subtitle'), year = part('year');
    const fitStage = () => {
      const w = host.clientWidth || 1920, h = host.clientHeight || 1080;
      const scale = fit === 'contain' ? Math.min(w / 1280, h / 720) : Math.max(w / 1280, h / 720);
      stage.style.transform = `translate(${(w - 1280 * scale) / 2}px, ${(h - 720 * scale) / 2}px) scale(${scale})`;
    };
    fitStage();
    window.addEventListener('resize', fitStage);
    // A prévia do editor muda de tamanho sem a janela mudar.
    const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(fitStage) : null;
    if (watcher) watcher.observe(host);
    let renderer = null;
    try { renderer = ballApi.create(canvas, Math.min(1.5, Math.max(1, window.devicePixelRatio || 1))); } catch { renderer = null; }
    if (!renderer) canvas.style.cssText = 'position:absolute;left:378px;top:93px;width:520px;height:520px;border-radius:50%;background:radial-gradient(circle at 66% 30%,' + colors.ballLight + ',' + colors.ballShadow + ' 75%,' + colors.ballRim + ')';

    let lastAngle;
    function globeAngle(angle) {
      if (lastAngle === angle) return;
      lastAngle = angle;
      const sin = Math.sin(angle), cos = Math.cos(angle);
      const path = angle < 0.001 ? frontOutline : outlinePoints.map(([x, y, z], i) => {
        const front = z * cos - x * sin;
        const projected = front < 0 ? Math.sqrt(1 - y * y) : x * cos + z * sin;
        return (i ? 'L' : 'M') + (500 + projected * 465).toFixed(2) + ' ' + (500 + y * 465).toFixed(2);
      }).join(' ') + ' Z';
      aperture.setAttribute('d', path);
      apertureClip.setAttribute('d', path);
      pearl.setAttribute('cx', 500 + 300 * sin);
    }
    const curve = ballApi.curve;
    const orient = curve([[1.42, 0.51], [1.49, 0.34], [1.59, 0.13], [1.8, 0.024], [2.035, 0]], true);
    const symbolSize = curve([[1.42, 184], [1.58, 170], [1.97, 157], [2.035, 155.1]], true);
    const symbolX = curve([[1.42, 643], [1.58, 643], [1.97, 626], [2.035, 625]], true);
    const titleX = curve([[2.035, 568], [2.086, 535], [2.124, 509], [2.38, 489], [2.64, 486]], true);
    const titleSlide = curve([[2.035, 1], [2.124, 0.54], [2.25, 0.23], [2.4, 0.10], [2.65, 0]], true);
    function placeGlobe(x, y, r, angle, blue) {
      globe.setAttribute('transform', `translate(${x} ${y}) scale(${r / 465}) translate(-500 -500)`);
      shadow.setAttribute('transform', `translate(${x - 78} ${y + 108}) rotate(-42)`);
      shadow.setAttribute('opacity', blue ? '.54' : '.62');
      globeAngle(angle);
    }
    let scene, titleTime, painted;
    function paintPalette(cue) {
      const p = single ? 't' : ({ ball: 'b', symbol: 's', title: 't' })[cue];
      background.style.background = [
        `radial-gradient(ellipse at 100% 0%, ${colors[p + 'TR']}, transparent 65%)`,
        `radial-gradient(ellipse at 108% 116%, ${colors[p + 'BR']} 5%, transparent 66%)`,
        `radial-gradient(ellipse at 40% 24%, ${colors[p + 'Mid']}, transparent 68%)`,
        `linear-gradient(154deg, ${colors[p + 'TL']}, ${colors[p + 'BL']} 72%)`
      ].join(',');
      if (cue === 'ball') {
        if (renderer && renderer.setPalette) renderer.setPalette({ light: rgb(colors.ballLight), shadow: rgb(colors.ballShadow), rim: rgb(colors.ballRim), halo: rgb(colors.ballHalo) });
      } else {
        for (const [name, key] of [['metal', 'Metal'], ['bevel', 'Bevel'], ['screen-left', 'WindowLeft'], ['screen-right', 'WindowRight'], ['shadow', 'Shadow']]) art.style.setProperty('--' + name, colors[p + key]);
      }
      for (const [name, key] of [['title', 'titleColor'], ['subtitle', 'subtitleColor'], ['year', 'yearColor']]) art.style.setProperty('--' + name + '-color', colors[key]);
      painted = cue;
    }
    // Texto da cartela (medido pelo contorno visível dos glifos).
    const measure = document.createElement('canvas').getContext('2d');
    let rows = [];
    function setText() {
      const font = FONTS[settings.headlineFont];
      const lines = settings.lines.split('\n', 3).map(line => line.trim());
      while (lines.length && !lines[lines.length - 1]) lines.pop();
      while (lines.length && !lines[0]) lines.shift();
      rows = [];
      headlines.forEach((node, i) => {
        node.textContent = lines[i] || '';
        node.style.fontFamily = font.family;
        node.style.fontWeight = font.black;
        node.style.display = i < lines.length ? '' : 'none';
        if (i < lines.length) rows.push({ node, size: HEADLINE_SIZE, gap: HEADLINE_GAP, tracking: 0, widthFactor: 0.93 });
      });
      const caption = settings.showCaption ? settings.caption.trim() : '';
      for (const [node, value, key, size, tracking, gap] of [[subtitle, caption, 'captionFont', 44, 15.6, 14], [year, settings.edition.trim(), 'editionFont', 86, 58, 24]]) {
        node.textContent = value;
        node.style.fontFamily = FONTS[settings[key]].family;
        node.style.fontWeight = 300;
        node.style.display = value ? '' : 'none';
        node.setAttribute('letter-spacing', tracking);
        if (value) rows.push({ node, size, gap, tracking, widthFactor: 1 });
      }
    }
    function fitWidth(node, factor) {
      node.removeAttribute('textLength');
      const natural = node.getComputedTextLength();
      const width = Math.min(610, natural * factor);
      if (!natural || width >= natural) return 1;
      node.setAttribute('lengthAdjust', 'spacingAndGlyphs');
      node.setAttribute('textLength', width);
      return width / natural;
    }
    function fitText() {
      if (!rows.length) return;
      const gaps = rows.slice(1).reduce((total, row) => total + row.gap, 0);
      const measureRows = scale => rows.map(({ node, size, tracking }) => {
        measure.font = node.style.fontWeight + ' ' + (size * scale) + 'px ' + node.style.fontFamily;
        measure.letterSpacing = tracking + 'px';
        return measure.measureText(node.textContent || 'H');
      });
      const height = metrics => metrics.reduce((total, row) => total + row.actualBoundingBoxAscent + row.actualBoundingBoxDescent, 0);
      let scale = 1;
      let metrics = measureRows(scale);
      let ink = height(metrics);
      if (ink + gaps > TEXT_HEIGHT_LIMIT) { scale = (TEXT_HEIGHT_LIMIT - gaps - 4) / ink; metrics = measureRows(scale); ink = height(metrics); }
      const center = single ? football.LOGO.cy : TITLE_CENTER_Y;
      let top = center - (ink + gaps) / 2;
      const placements = rows.map(({ node, size, gap, widthFactor }, i) => {
        if (i) top += gap;
        const m = metrics[i];
        node.setAttribute('font-size', size * scale);
        const squeeze = fitWidth(node, widthFactor);
        node.setAttribute('y', top + m.actualBoundingBoxAscent);
        top += m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
        return { node, left: m.actualBoundingBoxLeft * squeeze, width: node.textContent ? (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) * squeeze : 0 };
      });
      const column = Math.max(...placements.map(row => row.width));
      const align = ALIGNMENTS[settings.alignment];
      placements.forEach(({ node, left, width }) => node.setAttribute('x', TEXT_LEFT + left + (column - width) * align));
    }

    function frame(t) {
      const time = Math.max(0, Math.min(timing.duration, t));
      lastTime = time;
      const black = single && football.scene(time) === 'black';
      const cue = black ? 'black' : time < timing.cut ? 'ball' : time < timing.titleStart ? 'symbol' : 'title';
      if (cue !== scene) {
        background.style.visibility = black ? 'hidden' : '';
        canvas.style.display = cue === 'ball' ? '' : 'none';
        art.style.display = black || cue === 'ball' ? 'none' : '';
        title.style.display = cue === 'title' ? '' : 'none';
        scene = cue;
        titleTime = undefined;
        if (cue === 'title') fitText();
      }
      if (!black && painted !== cue) paintPalette(cue);
      if (cue === 'ball') {
        if (renderer) renderer.draw(time * ballApi.CUT / timing.cut);
      } else if (cue === 'symbol') {
        placeGlobe(symbolX(time), 361, symbolSize(time), orient(time), true);
      } else if (cue === 'title' && titleTime !== Math.min(timing.settled, time)) {
        titleTime = Math.min(timing.settled, time);
        let shifts, small;
        if (single) {
          const { cx, cy, r } = football.LOGO;
          placeGlobe(rows.length ? cx + football.logoOffset(titleTime) : WIDTH / 2, cy, r, 0, false);
          shifts = [632, 748, 900].map(x => football.letterLeft(x, titleTime) - x);
          small = shifts[1];
        } else {
          placeGlobe(rows.length ? titleX(titleTime) : WIDTH / 2, TITLE_CENTER_Y, 155.1, 0, false);
          const slide = titleSlide(titleTime);
          shifts = [45 * slide, 95 * slide, 148 * slide];
          small = 104 * slide;
        }
        headlines.forEach((line, i) => line.setAttribute('transform', `translate(${shifts[i]} 0)`));
        subtitle.setAttribute('transform', `translate(${small} 0)`);
        year.setAttribute('transform', `translate(${small} 0)`);
      }
    }

    setText();
    const loadFonts = () => Promise.all([['headlineFont', true], ['captionFont', false], ['editionFont', false]].map(([key, bold]) => { const font = FONTS[settings[key]]; return document.fonts ? document.fonts.load((bold ? font.black : 300) + ' 48px ' + font.family).catch(() => {}) : null; }));
    const ready = loadFonts().then(() => { if (renderer) renderer.draw(0.86); setText(); scene = undefined; frame(0); return true; });
    let raf = 0;
    let stopped = false;
    return {
      ready,
      duration: timing.duration,
      frame,
      // Toca do começo. onStart no primeiro quadro; onEnd no fim.
      start(onEnd, onStart, from = 0) {
        ready.then(() => {
          if (stopped) return;
          cancelAnimationFrame(raf);
          let began = null;
          const tick = now => {
            if (stopped) return;
            if (began === null) { began = now; if (onStart) onStart(); }
            const t = from + (now - began) / 1000;
            frame(t);
            if (t >= timing.duration) { if (onEnd) onEnd(); return; }
            raf = requestAnimationFrame(tick);
          };
          raf = requestAnimationFrame(tick);
        });
      },
      // Parar de tocar (fica no quadro atual).
      stop() { cancelAnimationFrame(raf); raf = 0; },
      // Troca os ajustes sem recriar (prévia do editor).
      set(next) {
        settings = cleanConfig(next);
        colors = { ...COLORS, ...settings.colors };
        setText();
        painted = null; scene = undefined; titleTime = undefined;
        frame(lastTime);
        // Fonte nova: mede de novo quando ela chegar.
        loadFonts().then(() => { if (stopped) return; setText(); painted = null; scene = undefined; titleTime = undefined; frame(lastTime); });
      },
      time: () => lastTime,
      destroy() {
        stopped = true; cancelAnimationFrame(raf); window.removeEventListener('resize', fitStage); if (watcher) watcher.disconnect();
        try { const gl = canvas.getContext('webgl'); const lose = gl && gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); } catch {}
        stage.remove();
      }
    };
  }

  // Tocador para o placar no ar e para a fonte "Vinheta" do OBS: segue o pedido da Mesa (visual.vinhetaShow).
  function createPlayer() {
    let memory = null;
    let current = null;
    let layer = null;
    function end() {
      if (current) { current.film.destroy(); try { current.audio.pause(); } catch {} current = null; }
      if (layer) { layer.remove(); layer = null; }
    }
    function update(request, state = {}) {
      const id = Number((request || {}).id) || 0;
      const animation = animationOf((request || {}).kind);
      if (memory === null) { memory = id; return; }
      if (!id || id === memory) return;
      memory = id;
      if (request.action !== 'show' || !animation || !state.active) { end(); return; }
      end();
      layer = document.createElement('div');
      layer.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:hidden;background:#000;pointer-events:none';
      document.body.appendChild(layer);
      const film = create(layer, state.config || {}, { animation });
      const audio = new Audio('assets/globo-vinheta.m4a');
      audio.volume = Math.max(0, Math.min(1, Number(state.volume) || 0));
      audio.muted = request.sound === false || audio.volume === 0;
      const mine = { film, audio };
      current = mine;
      film.start(() => {
        if (current !== mine) return;
        // Some num instante no fim (a cena do OBS já trocou embaixo).
        const fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' });
        fade.onfinish = () => { if (current === mine) end(); };
      }, () => { audio.play().catch(() => {}); if (state.onStart) state.onStart(id); });
    }
    return { update, end, busy: () => Boolean(current) };
  }

  window.PlacarGloboVinheta = { create, createPlayer };
})();
