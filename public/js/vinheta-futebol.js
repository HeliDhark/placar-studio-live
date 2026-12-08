(function () {
  'use strict';

  // Vinheta "Futebol" do tema TV Globo do painel (pedido de 08/12): o VÍDEO ORIGINAL ("Boletim Futebol Globo 2026", 1080p60,
  // YouTube _9uUU8q8SyM) com o texto trocado. A partir do corte para a logo (1,35 s), a área do texto (FU TE BOL e o ano)
  // é coberta com o fundo verde medido no próprio vídeo; o pedaço da logo embaixo do texto é redesenhado com a logo
  // vetorial; e o texto novo entra por cima com o movimento medido quadro a quadro (chega da direita e se aperta até
  // ~1,9 s). "FU,TE,BOL" usa as letras contornadas do original; outro texto usa a League Spartan.
  // (A versão toda em código, com a bola em WebGL, foi recusada: "travada, a bola não está igual".)
  // Medidas em px de um quadro 1280×720.

  // ---- Regras puras (testadas) ----
  const CUT = 1.35;
  const END = 5.4;
  const ANCHOR = 154;
  const SPREAD = 0.274;
  const SPREAD_KEYS = [[1.35, 1], [1.366, 1], [1.4, 0.886], [1.433, 0.644], [1.466, 0.47], [1.5, 0.348], [1.533, 0.265], [1.566, 0.205], [1.6, 0.159], [1.633, 0.114], [1.666, 0.09], [1.7, 0.06], [1.733, 0.045], [1.766, 0.03], [1.8, 0.015], [1.866, 0]];
  const LOGO_KEYS = [[1.35, 72], [1.366, 69], [1.4, 44], [1.433, 28], [1.466, 18], [1.5, 10], [1.533, 5], [1.566, 2], [1.6, 0]];
  const BALL_KEYS = [[0.05, 266], [0.3, 264], [0.5, 259.5], [0.7, 254], [0.9, 247], [1.03, 236.5], [1.13, 227], [1.23, 217], [1.33, 200.5], [1.35, 196.5]];
  const LOGO = { cx: 486, cy: 358.5, r: 155 };
  const FINAL = [["F",634.67,108.67],["U",733.67,108.67],["T",628,253.67],["E",748.33,253.67],["B",635.33,399.33],["O",749,397.33],["L",900.33,399.33]];
  // Letras contornadas do quadro 4K (2,5 s): caminho em px 4K a partir do canto de cada letra (fill-rule evenodd).
  const GLYPHS = {"F":"M31.5 0.0L239.0 0.4L243.0 0.6L247.0 3.0L247.7 5.0L249.0 13.0L249.0 76.0L248.0 81.6L245.0 86.6L238.0 88.1L129.0 87.8L125.0 88.3L122.3 90.0L121.4 152.0L123.1 160.0L128.0 162.2L223.0 162.0L230.0 163.8L233.0 168.0L233.7 172.0L233.8 237.0L233.0 245.7L231.9 248.0L230.0 249.4L131.0 249.9L125.0 250.5L123.1 252.0L121.7 257.0L121.8 361.0L120.8 368.0L118.0 369.7L112.0 370.6L6.0 370.2L4.0 369.0L1.5 369.0L0.3 366.0L-0.2 8.0L1.0 2.7L5.0 0.5L31.5 0.0Z","U":"M120.4 0.0L122.0 -0.3L126.0 3.0L128.0 12.0L128.2 222.0L128.9 246.0L134.6 259.0L145.0 270.4L153.0 274.7L161.0 277.0L168.0 277.7L177.0 276.8L184.0 275.0L190.0 272.7L196.0 268.5L200.6 264.0L205.6 256.0L209.4 246.0L210.7 239.0L211.4 226.0L211.3 11.0L212.0 3.0L213.0 2.0L218.0 0.8L332.0 0.7L336.1 4.0L336.7 7.0L336.5 230.0L336.2 241.0L332.8 256.0L332.2 263.0L324.7 285.0L320.0 295.5L308.0 314.0L301.0 323.3L296.9 326.0L296.0 328.6L278.8 343.0L266.0 351.0L246.0 361.1L219.0 369.6L215.0 369.5L210.0 371.3L179.0 375.8L152.0 375.9L138.0 373.3L130.0 373.0L105.0 367.8L71.0 354.1L49.0 338.3L41.1 331.0L24.0 309.7L16.0 295.1L9.8 281.0L3.8 260.0L-0.4 220.0L0.0 5.5L3.0 1.9L6.0 0.7L119.0 1.0L120.4 0.0Z","T":"M5.0 0.0L304.0 -0.1L309.0 0.8L313.0 5.1L313.8 8.0L313.6 84.0L312.6 92.0L310.3 96.0L306.0 97.4L225.0 97.5L222.0 98.4L220.4 101.0L219.3 118.0L219.9 363.0L219.0 367.7L215.8 372.0L210.0 373.3L101.0 373.3L97.9 372.0L94.0 367.0L92.9 358.0L93.5 111.0L92.6 100.0L91.0 98.3L87.0 96.8L12.0 97.3L3.0 97.0L2.0 96.0L-0.2 88.0L-0.2 8.0L2.0 3.0L5.0 0.0Z","E":"M6.7 0.0L241.0 0.1L243.0 1.0L247.9 7.0L248.1 77.0L247.9 82.0L245.8 85.0L241.0 87.2L189.0 87.8L130.0 87.1L122.5 90.0L120.7 102.0L121.0 135.0L121.9 141.0L124.0 143.0L128.0 144.0L217.0 143.8L223.5 145.0L226.5 150.0L226.9 215.0L224.5 222.0L222.0 224.0L216.0 224.5L129.0 224.3L124.0 225.4L122.2 227.0L122.1 230.0L121.0 232.0L121.2 276.0L122.8 283.0L126.0 284.6L131.0 285.1L231.0 285.0L241.0 285.5L246.4 288.0L248.1 295.0L248.2 363.0L246.0 369.0L243.0 370.9L242.0 372.8L8.0 373.3L4.0 372.8L-0.1 369.0L-0.5 8.0L1.0 3.2L3.3 1.0L6.7 0.0Z","B":"M4.0 0.0L162.0 -0.3L196.0 3.0L209.0 7.5L217.4 9.0L225.0 11.6L241.0 19.0L254.7 28.0L263.1 35.0L271.0 43.8L271.6 46.0L276.0 51.4L280.0 60.0L283.8 74.0L284.4 99.0L283.7 107.0L279.5 118.0L279.0 122.0L271.0 136.0L257.0 150.6L245.0 159.1L237.0 163.4L229.0 166.2L221.4 171.0L221.2 172.0L221.5 174.0L225.0 175.5L225.5 177.0L239.0 179.3L255.5 186.0L271.1 195.0L273.0 197.8L281.0 204.0L289.0 212.6L298.0 227.6L303.1 243.0L304.3 258.0L303.9 273.0L302.0 285.0L298.0 298.0L291.8 310.0L286.0 316.8L285.0 320.3L267.0 338.1L245.0 351.2L226.2 359.0L210.3 364.0L192.0 368.0L178.0 369.8L155.0 371.4L17.0 371.5L8.0 371.2L1.0 368.7L-0.1 361.0L-0.2 21.0L0.4 8.0L2.0 2.6L4.0 0.0ZM118.5 73.0L126.0 72.4L142.0 74.3L150.0 76.5L158.0 80.4L164.1 86.0L168.5 92.0L170.6 96.0L172.6 104.0L172.7 115.0L170.7 124.0L168.7 128.0L163.9 134.0L155.0 140.6L151.0 142.5L141.0 144.9L123.0 145.9L118.0 145.1L116.6 144.0L115.4 81.0L116.2 76.0L118.5 73.0ZM118.1 219.0L122.0 218.0L131.0 218.1L150.0 220.2L162.0 224.4L171.0 231.7L174.5 236.0L178.6 244.0L180.5 251.0L180.3 266.0L177.7 274.0L174.0 281.0L172.0 283.8L164.0 290.3L153.0 295.6L135.0 299.2L121.0 299.2L118.0 298.4L116.6 297.0L115.3 292.0L115.9 226.0L116.6 221.0L118.1 219.0Z","O":"M192.0 0.0L226.0 1.3L233.0 3.5L244.0 5.0L248.0 6.8L262.0 9.0L272.0 13.6L278.2 15.0L281.0 17.1L295.0 23.3L313.0 33.8L324.9 42.0L342.4 57.0L362.3 81.0L370.4 93.0L380.6 113.0L390.0 138.5L391.3 147.0L394.0 156.0L396.4 189.0L395.1 217.0L393.0 230.0L385.0 258.0L379.0 273.2L370.0 288.8L357.0 308.0L341.0 325.6L333.1 333.0L316.2 346.0L301.0 354.4L295.5 359.0L286.0 362.0L274.0 368.0L267.0 369.4L264.0 371.3L254.8 374.0L231.0 379.3L220.0 380.0L214.0 381.4L197.0 382.3L188.0 382.0L158.7 378.0L140.0 373.9L128.0 370.0L108.0 361.7L90.0 352.0L74.5 342.0L60.0 330.0L48.0 318.0L37.9 306.0L23.9 285.0L15.8 269.0L5.8 242.0L3.5 228.0L1.8 223.0L-0.1 199.0L-0.1 179.0L1.9 158.0L6.0 139.0L12.0 121.0L19.9 103.0L28.9 88.0L40.0 72.6L50.1 61.0L64.0 48.0L81.0 34.9L101.0 23.1L118.8 15.0L141.0 7.5L149.0 6.8L158.0 3.6L172.0 1.1L192.0 0.0ZM187.0 108.0L201.0 107.4L213.0 108.3L224.0 110.5L225.6 112.0L239.0 117.4L246.0 122.1L257.7 132.0L267.2 144.0L275.5 161.0L279.7 179.0L279.7 203.0L277.6 213.0L271.3 230.0L261.7 245.0L248.0 259.0L236.0 266.1L222.0 271.4L205.0 274.6L195.0 274.7L178.0 272.6L171.0 270.8L162.0 267.4L148.0 258.9L136.0 247.2L127.0 234.7L119.3 216.0L116.2 199.0L116.0 185.0L119.0 164.7L124.9 151.0L134.7 136.0L144.0 126.4L160.0 115.5L164.8 114.0L168.0 111.9L187.0 108.0Z","L":"M29.0 0.0L114.0 -0.1L122.0 0.6L125.7 3.0L127.2 9.0L127.3 263.0L128.4 269.0L130.0 271.5L136.0 272.8L138.0 272.1L141.0 272.8L232.0 272.2L237.0 274.3L238.3 277.0L238.9 292.0L238.7 364.0L238.2 367.0L234.0 370.5L223.0 371.4L11.0 371.5L4.3 371.0L0.4 367.0L-0.4 364.0L-0.1 7.0L3.0 0.9L29.0 0.0Z"};
  function lerpKeys(keys, t) {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 0; i < keys.length - 1; i++) if (t < keys[i + 1][0]) { const k = (t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]); return keys[i][1] + (keys[i + 1][1] - keys[i][1]) * k; }
    return keys[keys.length - 1][1];
  }
  // Esquerda de cada letra no tempo t (as letras chegam afastadas de ANCHOR e se apertam).
  const letterLeft = (x, t) => ANCHOR + (x - ANCHOR) * (1 + SPREAD * lerpKeys(SPREAD_KEYS, t));
  const logoOffset = t => lerpKeys(LOGO_KEYS, t);
  const ballRadius = t => lerpKeys(BALL_KEYS, t);
  // O que aparece em cada momento.
  const scene = t => (t < 0.05 ? 'black' : t < CUT ? 'ball' : 'logo');

  window.PlacarVinhetaFutebolRules = { CUT, END, FINAL, GLYPHS, LOGO, lerpKeys, letterLeft, logoOffset, ballRadius, scene };
  if (typeof document === 'undefined') return;

  const VIDEO = 'assets/globo-futebol-2026.mp4';
  const CAP = 123;
  const TOPS = [108.67, 253.67, 398.67];
  const LEFT = 634;
  const WIDTH = { F: 82, U: 110, T: 103, E: 80, B: 98, O: 128, L: 78 };

  // Fundo da vinheta medido no próprio vídeo 1080p (3 s), fora do texto e da logo: grade 64×36, ampliada e suavizada.
  const FIELD = 'data:image/png;base64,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';
  function paintBackground(out) {
    return new Promise(r => { const im = new Image(); im.onload = () => { const bx = out.getContext('2d'); bx.filter = 'blur(26px)'; bx.drawImage(im, -60, -60, 2040, 1200); r(); }; im.onerror = r; im.src = FIELD; });
  }

  // Vídeo original da vinheta com o texto trocado. text: linhas separadas por vírgula (padrão FU,TE,BOL = letras do original).
  function create(host, { text = 'FU,TE,BOL' } = {}) {
    const lines = String(text).split(',').map(x => x.trim().toLocaleUpperCase('pt-BR')).filter(Boolean).slice(0, 3);
    const original = lines.join(',') === 'FU,TE,BOL';
    const canvas = document.createElement('canvas'); canvas.width = 1920; canvas.height = 1080;
    canvas.style.cssText = 'position:absolute;left:50%;top:50%;width:1920px;height:1080px;transform-origin:50% 50%;background:#000';
    const fit = () => { const sc = Math.max(host.clientWidth / 1920, host.clientHeight / 1080); canvas.style.transform = `translate(-50%,-50%) scale(${sc})`; };
    host.appendChild(canvas); fit(); window.addEventListener('resize', fit);
    const g = canvas.getContext('2d');
    const v = document.createElement('video'); v.src = VIDEO; v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.style.cssText = 'position:absolute;width:2px;height:2px;opacity:0;pointer-events:none'; host.appendChild(v);
    const bg = document.createElement('canvas'); bg.width = 1920; bg.height = 1080;
    const S = 1.5;
    // Logo vetorial em bitmap (desenhar SVG a cada quadro pesa).
    const logoSize = Math.round(LOGO.r / 465 * 1000 * S);
    const logo = document.createElement('canvas'); logo.width = logo.height = logoSize;
    const logoImg = new Image(); logoImg.src = 'assets/globo-logo.svg';
    const glyphs = {}; for (const [ch, d] of Object.entries(GLYPHS)) glyphs[ch] = new Path2D(d);
    let letters = null;
    if (typeof FontFace !== 'undefined' && !document.fonts.check("700 20px 'League Spartan'")) { try { const face = new FontFace('League Spartan', 'url(fonts/league-spartan-latin-700-normal.woff2)', { weight: '700' }); document.fonts.add(face); face.load().catch(() => {}); } catch {} }
    const font = `700 ${CAP / 0.7 * S}px 'League Spartan', 'Segoe UI', Arial, sans-serif`;
    function layout() {
      if (original) return FINAL.map(([ch, x, y]) => ({ ch, x, y, w: null }));
      g.font = font; const out = [];
      lines.forEach((line, i) => { let x = LEFT; for (const ch of line) { const w = g.measureText(ch).width / S; out.push({ ch, x, y: TOPS[i], w }); x += w + 2; } });
      return out;
    }
    function frame(t) {
      if (v.readyState >= 2) g.drawImage(v, 0, 0, 1920, 1080);
      if (t < CUT) return;
      if (!letters) letters = layout();
      const lcx = (LOGO.cx + logoOffset(t)) * S, lcy = LOGO.cy * S, lr = (LOGO.r + 2) * S;
      const left = Math.min(...FINAL.map(([, x]) => letterLeft(x, t))) - 20;
      const right = Math.max(...FINAL.map(([ch, x]) => letterLeft(x, t) + WIDTH[ch])) + 24;
      const box = [left * S, 98 * S, (Math.max(right, 1000) - left) * S, (650 - 98) * S];
      g.save(); g.beginPath(); g.rect(...box); g.clip(); g.beginPath(); g.rect(0, 0, 1920, 1080); g.arc(lcx, lcy, lr, 0, Math.PI * 2); g.clip('evenodd'); g.drawImage(bg, 0, 0); g.restore();
      g.save(); g.beginPath(); g.rect(...box); g.clip(); g.beginPath(); g.arc(lcx, lcy, lr, 0, Math.PI * 2); g.clip(); g.drawImage(logo, lcx - logoSize / 2, lcy - logoSize / 2); g.restore();
      g.fillStyle = '#f6f6f4'; g.font = font; g.textBaseline = 'alphabetic';
      for (const L of letters) {
        const x = letterLeft(L.x, t) * S, y = L.y * S;
        if (L.w === null) { g.save(); g.translate(x, y); g.scale(S / 3, S / 3); g.fill(glyphs[L.ch], 'evenodd'); g.restore(); }
        else g.fillText(L.ch, x, y + CAP * S);
      }
    }
    const ready = Promise.all([
      new Promise(r => { logoImg.onload = () => { logo.getContext('2d').drawImage(logoImg, 0, 0, logoSize, logoSize); r(); }; logoImg.onerror = r; }),
      new Promise(r => { if (v.readyState >= 3) r(); else { v.addEventListener('canplay', r, { once: true }); v.addEventListener('error', r, { once: true }); } }),
      paintBackground(bg),
      document.fonts && document.fonts.load ? document.fonts.load(font).catch(() => {}) : null
    ]);
    let raf = 0;
    return {
      ready,
      // Toca do começo; onEnd no fim do vídeo.
      start(onEnd, onStart) {
        ready.then(() => {
          v.currentTime = 0;
          v.play().catch(() => {});
          if (onStart) onStart();
          const loop = () => { frame(v.currentTime); if (v.ended || v.currentTime >= END) { if (onEnd) onEnd(); return; } raf = requestAnimationFrame(loop); };
          raf = requestAnimationFrame(loop);
        });
      },
      frame,
      destroy: () => { cancelAnimationFrame(raf); try { v.pause(); } catch {} window.removeEventListener('resize', fit); canvas.remove(); v.remove(); }
    };
  }

  window.PlacarVinhetaFutebol = { create, END };
})();
