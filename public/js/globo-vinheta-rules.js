(function () {
  'use strict';

  const ball = window.PlacarVinhetaFutebolBall;
  const { CUT, START, SECONDS_PER_FRAME, curve } = ball;
  const END = 5.4;
  const WIDTH = 1280;
  const HEIGHT = 720;
  const TITLE_REST = 120 * SECONDS_PER_FRAME;
  const TAIL = 323 * SECONDS_PER_FRAME;
  const LOGO = { cx: 486.6, cy: 358.77, r: 155.1 };
  const SIZE = LOGO.r * 1000 / 465;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const FINAL = [
    ['F', 634.67, 108.67], ['U', 733.67, 108.67], ['T', 628, 253.67], ['E', 748.33, 253.67],
    ['B', 635.33, 399.33], ['O', 749, 397.33], ['L', 900.33, 399.33]
  ];
  const GLYPHS = {"F":"M31.5 0.0L239.0 0.4L243.0 0.6L247.0 3.0L247.7 5.0L249.0 13.0L249.0 76.0L248.0 81.6L245.0 86.6L238.0 88.1L129.0 87.8L125.0 88.3L122.3 90.0L121.4 152.0L123.1 160.0L128.0 162.2L223.0 162.0L230.0 163.8L233.0 168.0L233.7 172.0L233.8 237.0L233.0 245.7L231.9 248.0L230.0 249.4L131.0 249.9L125.0 250.5L123.1 252.0L121.7 257.0L121.8 361.0L120.8 368.0L118.0 369.7L112.0 370.6L6.0 370.2L4.0 369.0L1.5 369.0L0.3 366.0L-0.2 8.0L1.0 2.7L5.0 0.5L31.5 0.0Z","U":"M120.4 0.0L122.0 -0.3L126.0 3.0L128.0 12.0L128.2 222.0L128.9 246.0L134.6 259.0L145.0 270.4L153.0 274.7L161.0 277.0L168.0 277.7L177.0 276.8L184.0 275.0L190.0 272.7L196.0 268.5L200.6 264.0L205.6 256.0L209.4 246.0L210.7 239.0L211.4 226.0L211.3 11.0L212.0 3.0L213.0 2.0L218.0 0.8L332.0 0.7L336.1 4.0L336.7 7.0L336.5 230.0L336.2 241.0L332.8 256.0L332.2 263.0L324.7 285.0L320.0 295.5L308.0 314.0L301.0 323.3L296.9 326.0L296.0 328.6L278.8 343.0L266.0 351.0L246.0 361.1L219.0 369.6L215.0 369.5L210.0 371.3L179.0 375.8L152.0 375.9L138.0 373.3L130.0 373.0L105.0 367.8L71.0 354.1L49.0 338.3L41.1 331.0L24.0 309.7L16.0 295.1L9.8 281.0L3.8 260.0L-0.4 220.0L0.0 5.5L3.0 1.9L6.0 0.7L119.0 1.0L120.4 0.0Z","T":"M5.0 0.0L304.0 -0.1L309.0 0.8L313.0 5.1L313.8 8.0L313.6 84.0L312.6 92.0L310.3 96.0L306.0 97.4L225.0 97.5L222.0 98.4L220.4 101.0L219.3 118.0L219.9 363.0L219.0 367.7L215.8 372.0L210.0 373.3L101.0 373.3L97.9 372.0L94.0 367.0L92.9 358.0L93.5 111.0L92.6 100.0L91.0 98.3L87.0 96.8L12.0 97.3L3.0 97.0L2.0 96.0L-0.2 88.0L-0.2 8.0L2.0 3.0L5.0 0.0Z","E":"M6.7 0.0L241.0 0.1L243.0 1.0L247.9 7.0L248.1 77.0L247.9 82.0L245.8 85.0L241.0 87.2L189.0 87.8L130.0 87.1L122.5 90.0L120.7 102.0L121.0 135.0L121.9 141.0L124.0 143.0L128.0 144.0L217.0 143.8L223.5 145.0L226.5 150.0L226.9 215.0L224.5 222.0L222.0 224.0L216.0 224.5L129.0 224.3L124.0 225.4L122.2 227.0L122.1 230.0L121.0 232.0L121.2 276.0L122.8 283.0L126.0 284.6L131.0 285.1L231.0 285.0L241.0 285.5L246.4 288.0L248.1 295.0L248.2 363.0L246.0 369.0L243.0 370.9L242.0 372.8L8.0 373.3L4.0 372.8L-0.1 369.0L-0.5 8.0L1.0 3.2L3.3 1.0L6.7 0.0Z","B":"M4.0 0.0L162.0 -0.3L196.0 3.0L209.0 7.5L217.4 9.0L225.0 11.6L241.0 19.0L254.7 28.0L263.1 35.0L271.0 43.8L271.6 46.0L276.0 51.4L280.0 60.0L283.8 74.0L284.4 99.0L283.7 107.0L279.5 118.0L279.0 122.0L271.0 136.0L257.0 150.6L245.0 159.1L237.0 163.4L229.0 166.2L221.4 171.0L221.2 172.0L221.5 174.0L225.0 175.5L225.5 177.0L239.0 179.3L255.5 186.0L271.1 195.0L273.0 197.8L281.0 204.0L289.0 212.6L298.0 227.6L303.1 243.0L304.3 258.0L303.9 273.0L302.0 285.0L298.0 298.0L291.8 310.0L286.0 316.8L285.0 320.3L267.0 338.1L245.0 351.2L226.2 359.0L210.3 364.0L192.0 368.0L178.0 369.8L155.0 371.4L17.0 371.5L8.0 371.2L1.0 368.7L-0.1 361.0L-0.2 21.0L0.4 8.0L2.0 2.6L4.0 0.0ZM118.5 73.0L126.0 72.4L142.0 74.3L150.0 76.5L158.0 80.4L164.1 86.0L168.5 92.0L170.6 96.0L172.6 104.0L172.7 115.0L170.7 124.0L168.7 128.0L163.9 134.0L155.0 140.6L151.0 142.5L141.0 144.9L123.0 145.9L118.0 145.1L116.6 144.0L115.4 81.0L116.2 76.0L118.5 73.0ZM118.1 219.0L122.0 218.0L131.0 218.1L150.0 220.2L162.0 224.4L171.0 231.7L174.5 236.0L178.6 244.0L180.5 251.0L180.3 266.0L177.7 274.0L174.0 281.0L172.0 283.8L164.0 290.3L153.0 295.6L135.0 299.2L121.0 299.2L118.0 298.4L116.6 297.0L115.3 292.0L115.9 226.0L116.6 221.0L118.1 219.0Z","O":"M192.0 0.0L226.0 1.3L233.0 3.5L244.0 5.0L248.0 6.8L262.0 9.0L272.0 13.6L278.2 15.0L281.0 17.1L295.0 23.3L313.0 33.8L324.9 42.0L342.4 57.0L362.3 81.0L370.4 93.0L380.6 113.0L390.0 138.5L391.3 147.0L394.0 156.0L396.4 189.0L395.1 217.0L393.0 230.0L385.0 258.0L379.0 273.2L370.0 288.8L357.0 308.0L341.0 325.6L333.1 333.0L316.2 346.0L301.0 354.4L295.5 359.0L286.0 362.0L274.0 368.0L267.0 369.4L264.0 371.3L254.8 374.0L231.0 379.3L220.0 380.0L214.0 381.4L197.0 382.3L188.0 382.0L158.7 378.0L140.0 373.9L128.0 370.0L108.0 361.7L90.0 352.0L74.5 342.0L60.0 330.0L48.0 318.0L37.9 306.0L23.9 285.0L15.8 269.0L5.8 242.0L3.5 228.0L1.8 223.0L-0.1 199.0L-0.1 179.0L1.9 158.0L6.0 139.0L12.0 121.0L19.9 103.0L28.9 88.0L40.0 72.6L50.1 61.0L64.0 48.0L81.0 34.9L101.0 23.1L118.8 15.0L141.0 7.5L149.0 6.8L158.0 3.6L172.0 1.1L192.0 0.0ZM187.0 108.0L201.0 107.4L213.0 108.3L224.0 110.5L225.6 112.0L239.0 117.4L246.0 122.1L257.7 132.0L267.2 144.0L275.5 161.0L279.7 179.0L279.7 203.0L277.6 213.0L271.3 230.0L261.7 245.0L248.0 259.0L236.0 266.1L222.0 271.4L205.0 274.6L195.0 274.7L178.0 272.6L171.0 270.8L162.0 267.4L148.0 258.9L136.0 247.2L127.0 234.7L119.3 216.0L116.2 199.0L116.0 185.0L119.0 164.7L124.9 151.0L134.7 136.0L144.0 126.4L160.0 115.5L164.8 114.0L168.0 111.9L187.0 108.0Z","L":"M29.0 0.0L114.0 -0.1L122.0 0.6L125.7 3.0L127.2 9.0L127.3 263.0L128.4 269.0L130.0 271.5L136.0 272.8L138.0 272.1L141.0 272.8L232.0 272.2L237.0 274.3L238.3 277.0L238.9 292.0L238.7 364.0L238.2 367.0L234.0 370.5L223.0 371.4L11.0 371.5L4.3 371.0L0.4 367.0L-0.4 364.0L-0.1 7.0L3.0 0.9L29.0 0.0Z"};
  const logoShift = curve([
    [80, 69.53], [82, 43.80], [84, 28.34], [86, 17.86], [88, 10.53], [90, 5.55],
    [92, 2.29], [94, .54], [96, 0]
  ], true);
  // Deslocamento horizontal, em px, de cada coluna do letreiro nos quadros da referência.
  const COLUMN_KEYS = [
    [80, 132, 168.5, 205], [82, 116.75, 152, 187], [84, 85.25, 116.5, 150],
    [86, 61.25, 86.5, 114], [88, 46.25, 66, 89], [90, 35.75, 51.75, 71],
    [92, 27.25, 40.75, 57], [94, 21.25, 32.25, 46], [96, 16, 25.5, 37],
    [98, 12, 19.75, 30], [100, 8.75, 15.25, 23], [102, 6.25, 11.25, 19],
    [104, 4, 8.5, 14], [106, 2.75, 6, 11], [108, 1.5, 3.75, 8],
    [110, .75, 2, 6], [112, .25, 1, 3], [114, .1, .5, 2.5], [120, 0, 0, 0]
  ];
  const letterShift = [1, 2, 3].map(column => curve(COLUMN_KEYS.map(row => [row[0], row[column]]), true));
  const logoOffset = t => logoShift(t / SECONDS_PER_FRAME);
  const letterLeft = (x, t) => x + letterShift[x < 690 ? 0 : x < 830 ? 1 : 2](t / SECONDS_PER_FRAME);
  const scene = t => t < START || t >= TAIL ? 'black' : t < CUT ? 'ball' : 'logo';
  window.PlacarVinhetaFutebolRules = { CUT, START, TAIL, END, FINAL, GLYPHS, LOGO, letterLeft, logoOffset,
    ballRadius: ball.radius, spin: ball.spin, scene };

  // Ajuste das cores RGB fora da bola, da logo e do texto no vídeo 1080p.
  // Cada termo multiplica x^i * y^j, com i + j <= 4 e coordenadas de 0 a 1.
  const BALL_BG = [
    [23.94, 136.47, 10.88], [8.68, -6.49, -33.0], [-105.23, -34.6, 124.34],
    [186.96, 15.03, -137.41], [-94.28, 4.76, 56.22], [21.39, 41.11, -22.26],
    [29.69, -3.49, 69.98], [-84.25, 36.46, -36.09], [34.22, -26.08, -20.74],
    [24.8, 122.22, 83.23], [-34.77, 45.38, -76.68], [82.69, 4.05, 65.49],
    [60.3, -114.85, -71.88], [-39.09, -29.4, 57.88], [-40.8, 25.53, 12.93],
  ];
  const TITLE_BG = [
    [20.71, 133.88, 7.67], [39.8, -2.3, -2.47], [-242.53, -39.85, 5.96],
    [396.3, -14.38, 29.19], [-196.44, 31.58, -18.66], [16.85, -4.98, 9.98],
    [29.3, -37.13, -26.96], [-103.32, 70.97, 150.24], [54.32, -47.9, -153.81],
    [8.3, 301.02, -36.28], [-48.56, 111.92, -59.25], [98.55, 13.55, 126.36],
    [175.13, -286.15, 102.03], [-51.33, -74.33, 56.38], [-112.82, 72.02, -70.64],
  ];
  function background() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 72;
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    const ctx = canvas.getContext('2d');
    const build = coefficients => {
      const image = ctx.createImageData(128, 72);
      let offset = 0;
      for (let y = 0; y < 72; y++) for (let x = 0; x < 128; x++) {
        const u = (x + .5) / 128, v = (y + .5) / 72;
        let r = 0, g = 0, b = 0, k = 0;
        for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4 - i; j++) {
          const [cr, cg, cb] = coefficients[k++];
          const term = u ** i * v ** j;
          r += cr * term; g += cg * term; b += cb * term;
        }
        image.data[offset++] = r;
        image.data[offset++] = g;
        image.data[offset++] = b;
        image.data[offset++] = 255;
      }
      return image;
    };
    const colors = { ball: build(BALL_BG), logo: build(TITLE_BG) };
    return { canvas, paint: cue => ctx.putImageData(colors[cue], 0, 0) };
  }

  function create(host, { logoSrc = 'assets/globo-logo.svg', fit = 'cover' } = {}) {
    const stage = document.createElement('div');
    stage.style.cssText = 'position:absolute;left:50%;top:50%;width:1280px;height:720px;overflow:hidden;transform-origin:50% 50%';
    const scale = () => Math[fit === 'contain' ? 'min' : 'max'](host.clientWidth / WIDTH, host.clientHeight / HEIGHT);
    const resize = () => { stage.style.transform = 'translate(-50%,-50%) scale(' + scale() + ')'; };

    const bg = background();
    const canvas = document.createElement('canvas');
    canvas.id = 'ball';
    const renderer = ball.create(canvas, Math.min(1.5, Math.max(1, scale() * window.devicePixelRatio)));
    const logo = new Image();
    logo.alt = '';
    logo.style.cssText = 'position:absolute;left:' + (LOGO.cx - SIZE / 2) + 'px;top:' + (LOGO.cy - SIZE / 2)
      + 'px;width:' + SIZE + 'px;height:' + SIZE + 'px';
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 1280 720');
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;fill:#f8f8f5;fill-rule:evenodd';
    const glyphs = FINAL.map(([ch]) => {
      const path = document.createElementNS(SVGNS, 'path');
      path.setAttribute('d', GLYPHS[ch]);
      svg.appendChild(path);
      return path;
    });
    stage.append(bg.canvas, canvas, logo, svg);
    host.appendChild(stage);
    resize();
    window.addEventListener('resize', resize);
    logo.src = logoSrc;
    const ready = logo.decode();

    let previousCue, previousTime;
    function frame(t) {
      const cue = scene(t);
      if (cue !== previousCue) {
        bg.canvas.hidden = cue === 'black';
        canvas.hidden = cue !== 'ball';
        logo.hidden = cue !== 'logo';
        svg.style.display = cue === 'logo' ? '' : 'none';
        if (cue !== 'black') bg.paint(cue);
        previousCue = cue;
        previousTime = undefined;
      }
      if (cue === 'ball') {
        renderer.draw(t);
      } else if (cue === 'logo') {
        const position = Math.min(t, TITLE_REST);
        if (position === previousTime) return;
        previousTime = position;
        logo.style.transform = 'translateX(' + logoOffset(position) + 'px)';
        FINAL.forEach(([, x, y], i) => {
          glyphs[i].setAttribute('transform', 'translate(' + letterLeft(x, position) + ' ' + y + ') scale(0.3333333333)');
        });
      }
    }

    let raf = 0, hold = 0, run = 0, destroyed = false;
    function cancel() {
      run++;
      cancelAnimationFrame(raf);
      clearTimeout(hold);
    }

    function start(onEnd = () => {}, onStart = () => {}) {
      cancel();
      const playback = run;
      frame(0);
      return ready.then(() => {
        if (destroyed || playback !== run) return;
        raf = requestAnimationFrame(begin => {
          if (destroyed || playback !== run) return;
          const startTime = performance.now();
          const endTime = startTime + END * 1000;
          onStart();
          const tick = now => {
            if (destroyed || playback !== run) return;
            const t = (now - begin) / 1000;
            frame(Math.min(t, END));
            if (t < TITLE_REST) {
              raf = requestAnimationFrame(tick);
            } else {
              hold = setTimeout(() => {
                frame(TAIL);
                hold = setTimeout(onEnd, Math.max(0, endTime - performance.now()));
              }, Math.max(0, startTime + TAIL * 1000 - performance.now()));
            }
          };
          tick(begin);
        });
      });
    }

    frame(0);
    return { ready, start, frame, destroy() {
      if (destroyed) return;
      destroyed = true;
      cancel();
      window.removeEventListener('resize', resize);
      renderer.destroy();
      stage.remove();
    } };
  }

  window.PlacarVinhetaFutebol = { create, END };
})();
