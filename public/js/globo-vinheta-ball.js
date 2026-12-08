(function () {
  'use strict';

  const SECONDS_PER_FRAME = 1001 / 60000;
  // Medidas do vídeo de referência, em quadros 59,94 fps e px de um palco 1280×720.
  const RADIUS = [
    [2, 266.76], [6, 265.90], [14, 263.87], [22, 261.36], [30, 258.23],
    [38, 254.25], [46, 249.27], [54, 242.88], [62, 234.42], [68, 226.21],
    [72, 219.01], [76, 209.25], [78, 202.90], [80, 196.05]
  ];
  const SPIN = [
    [2, -.0249], [6, 0], [14, .0554], [22, .1184], [30, .1899],
    [38, .2729], [46, .3716], [54, .4931], [62, .6388], [66, .7362],
    [70, .869], [74, 1.068], [78, 1.339], [80, 1.49]
  ];
  const START = 2 * SECONDS_PER_FRAME;
  const CUT = 80 * SECONDS_PER_FRAME;
  const SIZE = 576;
  const LEFT = 350;
  const TOP = 69;

  // Interpolação cúbica monótona. Chega a cada medida sem mudar a velocidade de repente.
  function curve(keys, stop = false) {
    const slopes = keys.slice(1).map(([x, y], i) => (y - keys[i][1]) / (x - keys[i][0]));
    const tangents = keys.map((_, i) => {
      if (i === 0) return slopes[0];
      if (i === slopes.length) return stop ? 0 : slopes[i - 1];
      const a = slopes[i - 1], b = slopes[i];
      return a * b > 0 ? 2 * a * b / (a + b) : 0;
    });
    return function sample(frame) {
      if (frame <= keys[0][0]) return keys[0][1];
      for (let i = 1; i < keys.length; i++) {
        const [end, b] = keys[i];
        if (frame >= end) continue;
        const [start, a] = keys[i - 1];
        const length = end - start;
        const t = (frame - start) / length;
        const u = 1 - t;
        return (1 + 2 * t) * u * u * a + (3 - 2 * t) * t * t * b
          + u * t * length * (u * tangents[i - 1] - t * tangents[i]);
      }
      return keys[keys.length - 1][1];
    };
  }

  const radiusAt = curve(RADIUS);
  const spinAt = curve(SPIN);
  const radius = t => radiusAt(t / SECONDS_PER_FRAME);
  const spin = t => spinAt(t / SECONDS_PER_FRAME);

  const VERTEX = 'attribute vec2 p; varying vec2 uv; void main() { uv = p; gl_Position = vec4(p, 0.0, 1.0); }';

  // O cubemap guarda a normal dos gomos em RGB e a distância até a costura em A.
  // Ele é calculado uma única vez. Cada quadro consulta a superfície já pronta.
  const BAKE = [
    'precision highp float;',
    'varying vec2 uv;',
    'uniform vec3 axis, right, up;',
    'uniform vec4 faces[32];',
    'uniform float inset[32];',
    'float roundedEdge(float gap) {',
    '  float shoulder = (gap - 0.029) / 0.0135;',
    '  float panel = (gap - 0.048) / 0.033;',
    '  return exp(-26.24 * gap) - 0.037 * exp(-160.0 * gap)',
    '    + 0.110 * exp(-shoulder * shoulder) - 0.111 * exp(-panel * panel);',
    '}',
    'void main() {',
    '  vec3 q = normalize(axis + uv.x * right + uv.y * up);',
    '  float best = -2.0, second = -2.0, third = -2.0, apothem = 1.0;',
    '  vec3 center = vec3(0.0), face = vec3(0.0), neighbor = vec3(0.0), corner = vec3(0.0);',
    '  for (int i = 0; i < 32; i++) {',
    '    vec3 plane = faces[i].xyz * faces[i].w;',
    '    float d = dot(q, plane);',
    '    if (d > best) {',
    '      third = second; corner = neighbor; second = best; neighbor = face;',
    '      best = d; face = plane; center = faces[i].xyz; apothem = inset[i];',
    '    } else if (d > second) {',
    '      third = second; corner = neighbor; second = d; neighbor = plane;',
    '    } else if (d > third) { third = d; corner = plane; }',
    '  }',
    '  vec3 plane = q / dot(q, center) - center;',
    '  float span = min(1.0, length(plane) / apothem);',
    '  float gap = best - second;',
    // A curva fecha antes da costura. A inclinação máxima fica na borda acolchoada do gomo.
    '  vec3 radial = plane / max(0.001, length(plane));',
    '  vec3 edge = neighbor - face, nextEdge = corner - face;',
    '  edge = normalize(edge - q * dot(q, edge));',
    '  nextEdge = normalize(nextEdge - q * dot(q, nextEdge));',
    '  vec3 roll = roundedEdge(gap) * mix(radial, edge, 0.62)',
    '    + 0.35 * roundedEdge(best - third) * nextEdge;',
    '  vec3 n = normalize(q - 0.155 * pow(span, 4.77) * radial + 0.302 * roll);',
    '  gl_FragColor = vec4(0.5 + 0.5 * n, min(1.0, gap * 54.0));',
    '}'
  ].join('\n');

  const SHADE = [
    'precision highp float;',
    'uniform samplerCube surface;',
    'uniform vec2 center;',
    'uniform float radius, softness, shutter;',
    'uniform mat3 body, camera;',
    'uniform vec3 glow, toneLight, toneShadow, toneRim;',
    'uniform bool recolor;',
    'vec4 ballSurface(vec3 q) {',
    '  if (shutter < 0.005) return textureCube(surface, q);',
    '  vec3 sweep = min(shutter, 0.009) * camera[0];',
    '  return (textureCube(surface, q - sweep) + 2.0 * textureCube(surface, q) + textureCube(surface, q + sweep)) * 0.25;',
    '}',
    'float threads(vec2 uv) {',
    '  float warp = dot(uv, vec2(245.0, 148.0));',
    '  float weft = dot(uv, vec2(-167.0, 268.0));',
    '  return sin(warp + 0.46 * sin(weft) + 0.35 * sin(dot(uv, vec2(28.0, 17.0)))) * (0.74 + 0.26 * sin(weft));',
    '}',
    'void main() {',
    '  vec2 p = (gl_FragCoord.xy - center) / radius;',
    '  float rr = dot(p, p), r = sqrt(rr);',
    '  float edge = (r - 1.0) * radius / softness;',
    '  float distance = max(0.0, edge);',
    '  float halo = (0.20 * exp(-distance * 0.29) + 0.11 * exp(-distance * 0.085)) * (1.0 - smoothstep(9.0, 16.0, distance));',
    '  if (edge > 1.8) { gl_FragColor = vec4(glow * halo, halo); return; }',
    '  float a = 1.0 - smoothstep(-1.4, 1.6, edge);',
    '  float s = sqrt(max(0.0, 1.0 - rr));',
    '  float perspective = 0.09;',
    '  float ray = min(1.0, rr) / (1.0 - perspective * perspective);',
    '  float z = (ray * perspective + s) / (1.0 + ray * perspective * perspective);',
    '  vec3 n = normalize(vec3(p * (1.0 - perspective * z) / sqrt(1.0 - perspective * perspective), z));',
    '  vec3 q = body * n;',
    '  vec4 panel = ballSurface(q);',
    '  vec3 raised = normalize(camera * (2.0 * panel.rgb - 1.0));',
    '  vec3 light = vec3(0.770, 0.416, 0.484);',
    '  float diffuse = smoothstep(-0.204, 0.360, dot(raised, light));',
    // Preenchimento e rebatimento verde ajustados com amostras do vídeo.
    '  vec3 color = vec3(-.072, .434, -.085) + s * vec3(.281, -.080, .243)',
    '    + p.x * (vec3(-.282, -.216, -.336) + s * vec3(.240, .197, .329))',
    '    + p.y * (vec3(.020, -.025, -.001) - s * vec3(.084, .034, .047))',
    '    + p.x * p.x * vec3(.376, .177, .313) + p.y * p.y * vec3(.121, -.053, .078)',
    '    + p.x * p.y * vec3(.081, .063, .080)',
    '    + diffuse * vec3(.605, .504, .607);',
    // O reflexo principal tem o formato alongado da fonte. A luz de cima cobre vários gomos.
    '  vec2 offset = raised.xy - vec2(.302, .338);',
    '  vec2 softbox = vec2(dot(offset, vec2(.83, -.56)), dot(offset, vec2(.56, .83)));',
    '  float key = exp(-dot(softbox * softbox, vec2(39.0, 99.0))) * smoothstep(.20, .66, raised.z);',
    '  vec3 upperNormal = normalize(mix(n, raised, 0.758));',
    '  float upper = pow(max(dot(upperNormal, vec3(.295, .876, .381)), 0.0), 6.0);',
    '  float reflectedGreen = pow(max(dot(raised, vec3(-.861, .068, .504)), 0.0), 21.0);',
    '  color += key * vec3(.123, .091, .147) + upper * vec3(.220, .166, .254);',
    '  color += reflectedGreen * vec3(.062, .104, .040);',
    '  vec3 weight = pow(abs(q), vec3(8.0));',
    '  float cloth = dot(weight, vec3(threads(q.yz), threads(q.zx), threads(q.xy))) / (weight.x + weight.y + weight.z);',
    '  float tex = smoothstep(0.21, 0.53, s) * (1.0 - smoothstep(0.010, 0.033, shutter));',
    '  color += cloth * tex * (0.011 + 0.032 * (1.0 - diffuse));',
    // O vinco fica escuro onde a luz direta não chega. Nos gomos claros, a borda pega luz.
    '  float slope = dot(raised - n, light);',
    // Reforça a sombra entre os gomos do lado esquerdo e preserva o reflexo verde no contorno.
    '  float grazing = smoothstep(-.92, -.66, p.x) * (1.0 - smoothstep(-.46, -.05, p.x));',
    '  float groove = exp(-3.1 * panel.a) * (1.0 - smoothstep(0.04, 0.71, diffuse));',
    '  float shelteredSide = smoothstep(.012, .125, -slope) * (1.0 - diffuse * .84);',
    '  color -= groove * (0.76 + (0.95 + 2.40 * grazing) * shelteredSide) * vec3(.091, .098, .078);',
    '  float creaseEdge = exp(-2.1 * panel.a) * smoothstep(.008, .114, slope);',
    '  color += creaseEdge * smoothstep(.27, .88, diffuse) * vec3(.074, .068, .063);',
    '  float thread = 1.0 - smoothstep(0.045, 0.383, panel.a);',
    '  float stitch = 0.81 + 0.19 * sin(dot(q, vec3(141.0, 410.0, 527.0)));',
    '  color += vec3(.082, .079, .076) * thread * stitch * smoothstep(.58, .98, diffuse);',
    '  if (recolor) {',
    '    float luminosity = dot(clamp(color, 0.0, 1.0), vec3(.2126, .7152, .0722));',
    '    float tone = clamp((luminosity - .14) / .82, 0.0, 1.0);',
    '    vec3 shade = mix(toneShadow * (.72 + .28 * tone), toneLight, tone);',
    '    float rim = pow(1.0 - s, 2.3) * smoothstep(.15, .95, -p.y);',
    '    color = mix(shade, toneRim, rim * .78);',
    '  }',
    '  gl_FragColor = vec4(clamp(color, 0.0, 1.0) * a + glow * halo * (1.0 - a), a + halo * (1.0 - a));',
    '}'
  ].join('\n');

  const phi = (1 + Math.sqrt(5)) / 2;
  const signs = [-1, 1];
  const norm = v => {
    const length = Math.hypot(...v);
    return v.map(x => x / length);
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const transpose = m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
  // Quatérnio (w, x, y, z) medido pelas junções dos gomos no quadro 6.
  const [w, x, y, z] = norm([0.243976, 0.144616, 0.771004, -0.570188]);
  const rest = [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)
  ];

  function faceGeometry() {
    const pentagons = [], hexagons = [], vertices = [];
    for (const a of signs) for (const b of signs) {
      pentagons.push([0, a, b * phi], [a, b * phi, 0], [b * phi, 0, a]);
      hexagons.push([0, a * phi, b / phi], [a * phi, b / phi, 0], [b / phi, 0, a * phi]);
      for (const c of signs) hexagons.push([a, b, c]);
    }
    for (const [a, b, c] of [[0, 1, 3 * phi], [1, 2 + phi, 2 * phi], [phi, 2, 2 * phi + 1]]) {
      for (const v of [[a, b, c], [b, c, a], [c, a, b]]) {
        for (const i of signs) for (const j of signs) for (const k of signs) {
          vertices.push(norm([v[0] * i, v[1] * j, v[2] * k]));
        }
      }
    }
    const faces = [], inset = [];
    [...pentagons, ...hexagons].map(norm).forEach((center, i) => {
      const cos = Math.max(...vertices.map(v => dot(center, v)));
      faces.push(...center, 1 / cos);
      inset.push(Math.tan(Math.acos(cos)) * Math.cos(Math.PI / (i < 12 ? 5 : 6)));
    });
    return { faces: new Float32Array(faces), inset: new Float32Array(inset) };
  }

  function program(gl, fragment) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(s));
      }
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  function makeSurface(gl) {
    const bake = program(gl, BAKE);
    const fbo = gl.createFramebuffer();
    const texture = gl.createTexture();
    const { faces, inset } = faceGeometry();
    const side = Math.min(512, gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE));
    const directions = [
      [[1, 0, 0], [0, 0, -1], [0, -1, 0]],
      [[-1, 0, 0], [0, 0, 1], [0, -1, 0]],
      [[0, 1, 0], [1, 0, 0], [0, 0, 1]],
      [[0, -1, 0], [1, 0, 0], [0, 0, -1]],
      [[0, 0, 1], [1, 0, 0], [0, -1, 0]],
      [[0, 0, -1], [-1, 0, 0], [0, -1, 0]]
    ];
    gl.useProgram(bake);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, texture);
    gl.uniform4fv(gl.getUniformLocation(bake, 'faces[0]'), faces);
    gl.uniform1fv(gl.getUniformLocation(bake, 'inset[0]'), inset);
    const basis = ['axis', 'right', 'up'].map(name => gl.getUniformLocation(bake, name));
    gl.viewport(0, 0, side, side);
    for (let i = 0; i < 6; i++) {
      gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.RGBA, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    directions.forEach((direction, i) => {
      const face = gl.TEXTURE_CUBE_MAP_POSITIVE_X + i;
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, face, texture, 0);
      direction.forEach((axis, j) => gl.uniform3fv(basis[j], axis));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteProgram(bake);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    return texture;
  }

  function create(canvas, density) {
    const pixels = Math.round(SIZE * density);
    canvas.width = canvas.height = pixels;
    canvas.style.cssText = 'position:absolute;left:' + LEFT + 'px;top:' + TOP
      + 'px;width:' + SIZE + 'px;height:' + SIZE + 'px';
    const gl = canvas.getContext('webgl', { alpha: true, antialias: false, depth: false });
    if (!gl) throw new Error('A vinheta precisa de WebGL para desenhar a bola.');
    const vertices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const render = program(gl, SHADE);
    const texture = makeSurface(gl);
    const u = Object.fromEntries(['center', 'radius', 'softness', 'shutter', 'body', 'camera',
      'glow', 'toneLight', 'toneShadow', 'toneRim', 'recolor']
      .map(name => [name, gl.getUniformLocation(render, name)]));
    gl.useProgram(render);
    gl.viewport(0, 0, pixels, pixels);
    gl.clearColor(0, 0, 0, 0);
    gl.uniform1f(u.softness, 1.28 * pixels / SIZE);
    gl.uniform3f(u.glow, 0.76, 0.98, 0.64);
    const body = new Float32Array(9);
    const camera = new Float32Array(9);

    function draw(t) {
      // Centro medido praticamente fixo. O raio é que carrega o afastamento da bola.
      const f = t / SECONDS_PER_FRAME;
      const scale = pixels / SIZE;
      const r = radiusAt(f) * scale;
      const shift = Math.min(1, Math.max(0, (f - 8) / 72));
      const cx = (637.9 + 0.51 * shift - LEFT) * scale;
      const cy = (TOP + SIZE - 356.9 - 0.63 * shift) * scale;
      const a = spinAt(f), c = Math.cos(a), s = Math.sin(a);
      for (let i = 0; i < 3; i++) {
        const j = i * 3;
        body[j] = rest[j] * c - rest[j + 2] * s;
        body[j + 1] = rest[j + 1];
        body[j + 2] = rest[j] * s + rest[j + 2] * c;
      }
      camera.set(transpose(body));
      gl.uniformMatrix3fv(u.body, false, camera);
      gl.uniformMatrix3fv(u.camera, false, body);
      gl.uniform2f(u.center, cx, cy);
      gl.uniform1f(u.radius, r);
      gl.uniform1f(u.shutter, (spinAt(f + 0.62) - spinAt(f - 0.62)) * 0.5);
      gl.disable(gl.SCISSOR_TEST);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const margin = Math.ceil(r + 22 * scale);
      const left = Math.max(0, Math.floor(cx - margin));
      const bottom = Math.max(0, Math.floor(cy - margin));
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(left, bottom, Math.min(pixels - left, 2 * margin + 1),
        Math.min(pixels - bottom, 2 * margin + 1));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    return {
      draw,
      setPalette({ light, shadow, rim, halo }) {
        gl.uniform3fv(u.toneLight, light);
        gl.uniform3fv(u.toneShadow, shadow);
        gl.uniform3fv(u.toneRim, rim);
        gl.uniform3fv(u.glow, halo);
        gl.uniform1i(u.recolor, 1);
      },
      destroy() {
        gl.deleteTexture(texture);
        gl.deleteBuffer(vertices);
        gl.deleteProgram(render);
      }
    };
  }

  window.PlacarVinhetaFutebolBall = { create, radius, spin, curve, START, CUT, SECONDS_PER_FRAME };
})();
