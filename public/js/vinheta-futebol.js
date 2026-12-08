(function () {
  'use strict';

  // Vinheta "Futebol" em código (tema TV Globo do painel; pedido de 08/12): refeita a partir da vinheta "Boletim Futebol
  // Globo 2026" em 4K (YouTube _9uUU8q8SyM), medida quadro a quadro, só com FUTEBOL (sem o ano).
  //   0–0,05 s preto · bola 3D (WebGL: 12 pentágonos + 20 hexágonos estufados, costura, trama) encolhendo e girando ·
  //   1,35 s corte seco · logo (assets/globo-logo.svg) e F-U-T-E-B-O-L em vetor chegando da direita e se apertando
  //   até ~1,9 s · parado até 5,4 s.
  // Medidas em px de um quadro 1280×720 (o palco é 1920×1080 e cobre a tela).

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

  const BG = 'data:image/png;base64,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';
  const SVGNS = 'http://www.w3.org/2000/svg';

  // ---- Bola (WebGL): gomos do icosaedro truncado, orientação e giro medidos no vídeo ----
  function makeBall(canvas) {
  // Bola da vinheta em WebGL: esfera com os gomos da bola clássica (12 pentágonos + 20 hexágonos), estufados, com a
  // costura, textura fina de tecido e a luz medida no vídeo (brilho no alto à direita, verde na borda de baixo à esquerda).
    
    const gl = canvas.getContext('webgl', { premultipliedAlpha: false, alpha: true, antialias: true });
    if (!gl) return () => {};
    const PHI = (1 + Math.sqrt(5)) / 2;
    const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
    const perms = (list, signsIdx) => list;
    // Centros dos pentágonos (vértices do icosaedro) e dos hexágonos (vértices do dodecaedro).
    const penta = [];
    for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) { penta.push([0, s1, s2 * PHI], [s1, s2 * PHI, 0], [s2 * PHI, 0, s1]); }
    const hexa = [];
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) hexa.push([a, b, c]);
    for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) { hexa.push([0, s1 * PHI, s2 / PHI], [s1 * PHI, s2 / PHI, 0], [s2 / PHI, 0, s1 * PHI]); }
    // Vértices da bola (icosaedro truncado) para medir o tamanho de cada gomo.
    const verts = [];
    const cyc = v => [v, [v[1], v[2], v[0]], [v[2], v[0], v[1]]];
    const signs = v => { const out = []; for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) out.push([v[0] * a, v[1] * b, v[2] * c]); return out; };
    for (const base of [[0, 1, 3 * PHI], [1, 2 + PHI, 2 * PHI], [PHI, 2, 2 * PHI + 1]]) cyc(base).forEach(v => signs(v).forEach(s => verts.push(norm(s))));
    const centers = [...penta, ...hexa].map(norm);
    const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
    // Cada gomo é um plano: o ponto da esfera pertence ao gomo cujo plano o raio do centro atravessa primeiro (maior dot/cos R).
    const radii = centers.map(c => 1 / Math.cos(Math.min(...verts.map(v => angle(c, v)))));
    const inner = centers.map((c, i) => { const R = Math.min(...verts.map(v => angle(c, v))); return Math.tan(R) * Math.cos(Math.PI / (i < 12 ? 5 : 6)); });
  
    const vs = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }';
    const fs = `precision highp float;
    uniform vec2 uC; uniform float uR; uniform mat3 uRot; uniform mat3 uRotT; uniform vec3 uDbg;
    uniform vec3 uCenters[32]; uniform float uRad[32]; uniform float uIn[32];
    void main(){
      vec2 p = (gl_FragCoord.xy - uC) / uR;
      float r = length(p);
      float aa = 9.0 / uR;
      float alpha = 1.0 - smoothstep(1.0 - aa, 1.0, r);
      if (alpha <= 0.0) discard;
      float z = sqrt(max(0.0, 1.0 - r * r));
      vec3 n = vec3(p, z);
      vec3 q = uRot * n;
      float best = -1e9; float second = -1e9; vec3 bc = vec3(0.0); float bin = 1.0;
      for (int i = 0; i < 32; i++) {
        float a = dot(q, uCenters[i]) * uRad[i];
        if (a > best) { second = best; best = a; bc = uCenters[i]; bin = uIn[i]; } else if (a > second) { second = a; }
      }
      float seam = (best - second) * 6.0;
      // Gomo estufado: no plano do gomo, a distância ao centro (0 no meio, 1 na borda) tomba a normal para fora.
      vec3 onPlane = q / dot(q, bc) - bc;
      float dist = length(onPlane) / bin;
      vec3 tdir = length(onPlane) > 1e-5 ? normalize(onPlane) : vec3(0.0);
      vec3 qn = normalize(q + tdir * 0.42 * pow(min(dist, 1.0), 2.6));
      vec3 nv = normalize(uRotT * qn);
      // Luz: principal no alto à direita, de frente; ambiente; verde na borda de baixo à esquerda.
      vec3 L = normalize(vec3(0.35, 0.45, 0.82));
      float dif = max(dot(nv, L), 0.0);
      vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
      float spec = pow(max(dot(nv, H), 0.0), 26.0);
      vec3 albedo = vec3(0.87, 0.93, 0.85);
      // Luz de preenchimento pela esquerda (o lado esquerdo também fica claro).
      float fill = max(dot(nv, normalize(vec3(-0.7, 0.2, 0.6))), 0.0);
      vec3 col = albedo * (0.66 + 0.34 * dif + 0.16 * fill);
      // Embaixo fica mais escuro e esverdeado (o chão verde rebatendo).
      col *= mix(vec3(0.70, 0.84, 0.64), vec3(1.0), smoothstep(-0.95, 0.1, nv.y));
      float rim = pow(1.0 - max(nv.z, 0.0), 2.6) * smoothstep(0.0, -0.8, nv.y + nv.x * 0.3);
      col += vec3(0.20, 0.55, 0.12) * rim * 0.6;
      col += vec3(1.0) * spec * 0.16;
      // Brilho especular concentrado (reflexo da luz principal) e o brilho de borda à direita (fresnel).
      float hot = pow(max(dot(nv, H), 0.0), 140.0);
      col += vec3(1.0, 1.0, 0.98) * hot * 0.38;
      float fres = pow(1.0 - max(nv.z, 0.0), 3.0);
      col += vec3(0.92, 1.0, 0.9) * fres * smoothstep(-0.2, 0.7, nv.x + nv.y * 0.3) * 0.22;
      // Tecido: trama bem fina.
      // Trama fina do tecido (some perto da borda, onde ficaria serrilhada).
      float fq = uR * 1.25;
      float weave = sin(dot(qn, vec3(fq, fq * 0.55, 0.0))) * sin(dot(qn, vec3(-fq * 0.5, fq, fq * 0.3)));
      col *= 1.0 + weave * 0.012 * smoothstep(0.45, 0.85, n.z);
      // Costura: vinco escuro com o fio claro no meio.
      float groove = 1.0 - smoothstep(0.0, 0.1, seam);
      float thread = 1.0 - smoothstep(0.0, 0.022, seam);
      col *= 1.0 - groove * groove * 0.2;
      // Fio da costura: claro, em pontinhos.
      float stitch = 0.6 + 0.4 * sin((q.x * 37.0 + q.y * 53.0 + q.z * 41.0) * 9.0);
      col = mix(col, vec3(0.97, 1.0, 0.96), thread * 0.9 * stitch);
      if (uDbg.x > -5.0 && dot(q, normalize(uDbg)) > 0.985) col = vec3(1.0, 0.0, 0.0);
      gl_FragColor = vec4(col, alpha);
    }`;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog); gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = name => gl.getUniformLocation(prog, name);
    gl.uniform3fv(U('uCenters'), new Float32Array(centers.flat()));
    gl.uniform1fv(U('uRad'), new Float32Array(radii));
    gl.uniform1fv(U('uIn'), new Float32Array(inner));
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  
    // Rotação: matriz de um eixo e um ângulo (Rodrigues), depois uma orientação inicial.
    const rot = (axis, a) => { const [x, y, z] = norm(axis); const c = Math.cos(a), s = Math.sin(a), k = 1 - c; return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k]; };
    const mul = (a, b) => { const o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]); return o; };
    const tr = m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
    const BASE = mul(rot([1, 0.2, 0], 0.55), rot([0, 1, 0.3], 0.35));
    // Raio medido pelo contorno inteiro (720p).
    const BALL_KEYS = [[0.05, 266], [0.3, 264], [0.5, 259.5], [0.7, 254], [0.9, 247], [1.03, 236.5], [1.13, 227], [1.23, 217], [1.33, 200.5], [1.35, 196.5]];
    const lerp = (keys, t) => { if (t <= keys[0][0]) return keys[0][1]; for (let i = 0; i < keys.length - 1; i++) if (t < keys[i + 1][0]) { const k = (t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]); return keys[i][1] + (keys[i + 1][1] - keys[i][1]) * k; } return keys[keys.length - 1][1]; };
    // Rotação medida no vídeo: quaternions em alguns tempos, interpolados (slerp).
    const slerp = (a, b, k) => { let d = a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]; if (d < 0) { b = b.map(x => -x); d = -d; } if (d > 0.9995) return norm(a.map((x, i) => x + (b[i] - x) * k)); const th = Math.acos(d), s0 = Math.sin((1 - k) * th) / Math.sin(th), s1 = Math.sin(k * th) / Math.sin(th); return a.map((x, i) => x * s0 + b[i] * s1); };
    const qmat = q => { const [w, x, y, z] = q; return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]; };
    const qAt = (keys, t) => { if (t <= keys[0][0]) { const k = (t - keys[0][0]) / (keys[1][0] - keys[0][0]); return qmat(slerp(keys[0][1], keys[1][1], k)); } for (let i = 0; i < keys.length - 1; i++) if (t <= keys[i + 1][0]) return qmat(slerp(keys[i][1], keys[i + 1][1], (t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]))); const n = keys.length; return qmat(slerp(keys[n - 2][1], keys[n - 1][1], (t - keys[n - 2][0]) / (keys[n - 1][0] - keys[n - 2][0]))); };
    // Giro medido (rad, em volta do eixo vertical da tela): mais rápido no começo, quase para no fim.
    const SPIN = [[0.1, 0], [0.9, 0.448], [1.3, 0.5], [1.35, 0.505]];
    const spinAt = t => (t < 0.1 ? 0.56 * (t - 0.1) : lerp(SPIN, t));
    const BALL = { Q0: [0.23552, 0.15008, 0.77398, -0.5683], SPEED: 0.56, AXIS: [0, 1, 0] };
    return (t, show) => {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      if (!show) return;
      const S = canvas.width / 1280;
      const k = Math.max(0, Math.min(1, (t - 0.05) / 1.3));
      const cx = (642 - 3 * k) * S;
      const cy = (355 + 2 * k) * S;
      gl.uniform2f(U('uC'), cx, canvas.height - cy);
      gl.uniform1f(U('uR'), lerp(BALL_KEYS, t) * S);
      // A matriz leva da vista para o corpo da bola (gira com o tempo).
      // Orientação medida (gomos marcados no quadro de 0,1 s) e o giro medido (≈ 32°/s em volta do eixo vertical da tela).
      const M = mul(qmat(BALL.Q0), rot(BALL.AXIS, spinAt(t)));
      gl.uniformMatrix3fv(U('uRot'), false, new Float32Array(tr(M)));
      gl.uniformMatrix3fv(U('uRotT'), false, new Float32Array(M));
      gl.uniform3fv(U('uDbg'), new Float32Array(null || [-9, 0, 0]));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
  
  }

  // Monta o palco 1920×1080 dentro de host (cobrindo a tela) e devolve frame(t).
  function create(host) {
    const stage = document.createElement('div');
    stage.style.cssText = 'position:absolute;left:50%;top:50%;width:1920px;height:1080px;overflow:hidden;background:#000;transform-origin:50% 50%';
    const fit = () => { const s = Math.max(host.clientWidth / 1920, host.clientHeight / 1080); stage.style.transform = `translate(-50%,-50%) scale(${s})`; };
    const bg = new Image(); bg.src = BG; bg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;filter:blur(18px);transform:scale(1.06);image-rendering:auto';
    const canvas = document.createElement('canvas'); canvas.width = 1920; canvas.height = 1080; canvas.style.cssText = 'position:absolute;inset:0;width:1920px;height:1080px;filter:blur(0.8px) drop-shadow(0 0 8px rgba(225,255,215,.28)) drop-shadow(0 0 22px rgba(170,240,150,.16))';
    const logo = new Image(); logo.src = 'assets/globo-logo.svg'; logo.style.cssText = 'position:absolute;display:block';
    const svg = document.createElementNS(SVGNS, 'svg'); svg.setAttribute('viewBox', '0 0 1920 1080'); svg.style.cssText = 'position:absolute;inset:0;width:1920px;height:1080px;overflow:visible';
    svg.innerHTML = '<g fill="#f6f6f4" fill-rule="evenodd"></g>';
    const group = svg.querySelector('g');
    const glyphs = FINAL.map(([ch]) => { const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', GLYPHS[ch]); group.appendChild(p); return p; });
    stage.append(bg, canvas, logo, svg);
    host.appendChild(stage);
    fit();
    window.addEventListener('resize', fit);
    const ball = makeBall(canvas);
    const S = 1.5;
    function frame(t) {
      const now = scene(t);
      bg.style.opacity = now === 'black' ? 0 : 1;
      ball(t, now === 'ball');
      const showLogo = now === 'logo';
      logo.style.display = svg.style.display = showLogo ? '' : 'none';
      if (!showLogo) return;
      const size = LOGO.r / 465 * 1000 * S;
      logo.style.width = logo.style.height = size + 'px';
      logo.style.left = ((LOGO.cx + logoOffset(t)) * S - size / 2) + 'px';
      logo.style.top = (LOGO.cy * S - size / 2) + 'px';
      FINAL.forEach(([, x, y], i) => glyphs[i].setAttribute('transform', 'translate(' + (letterLeft(x, t) * S).toFixed(2) + ' ' + (y * S).toFixed(2) + ') scale(' + S / 3 + ')'));
    }
    frame(0);
    return { frame, destroy: () => { window.removeEventListener('resize', fit); stage.remove(); } };
  }

  window.PlacarVinhetaFutebol = { create, END };
})();
