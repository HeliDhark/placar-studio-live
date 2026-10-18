'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseScene } = require('../scripts/alight-para-timeline.js');

const plain = value => JSON.parse(JSON.stringify(value));

const fixture = `<?xml version='1.0' encoding='UTF-8' ?><!--
Created by Alight Motion
-->
<scene title="Teste" width="1920" height="1080" totalTime="1000" fps="30">
  <shape id="1" label="Bloco" startTime="0" endTime="1000" fillType="gradient" s=".rect">
    <transform lockAspectRatio="false">
      <location>
        <kf t="0.500000" v="10.000000,20.000000,0.000000" />
        <kf t="0.000000" v="0.000000,0.000000,0.000000" e="cubicBezier 0.42 0.0 0.0 1.0" />
      </location>
      <pivot value="-102.5,0.000000" />
      <scale value="0.5,0.25" />
    </transform>
    <fillColor value="#fff13eca" />
    <gradient type="linear" startColor="#ff012d93" endColor="#ff11113b" start="0.000000,0.000000" end="0.9,0.01" />
    <property name="size" type="vec2" value="100.000000,100.000000" />
  </shape>
  <text id="2" label="0 Copy 3" startTime="100" endTime="900" clippingMask="true" fillType="color" size="64.000000" font="imported?name=GlobotipoTexto-Bold.ttf" wrapWidth="696" align="right">
    <transform>
      <location value="5.0,6.0,0.0" />
    </transform>
    <content>CAS</content>
  </text>
  <embedScene id="3" label="Grupo 1" startTime="200" endTime="800" fillType="intrinsic">
    <transform>
      <location value="960.000000,540.000000,0.000000" />
    </transform>
    <scene title="" width="1920" height="1080" totalTime="600" fps="30">
      <shape id="4" label="Faixa" startTime="0" endTime="600" fillType="color" s=".rect">
        <transform>
          <scale>
            <kf t="1.000000" v="1.0,1.0" />
            <kf t="0.000000" v="0.0,1.0" />
          </scale>
        </transform>
        <fillColor value="#ff6a8cd2" />
      </shape>
    </scene>
  </embedScene>
  <embedScene id="6" label="Grupo 2" startTime="100" endTime="900" fillType="intrinsic" inTime="500">
    <scene title="" width="1920" height="1080" totalTime="1500" fps="30"></scene>
  </embedScene>
  <text id="8" startTime="0" endTime="1000" parent="1" size="18.0" font="imported?name=GlobotipoTexto-Bold.ttf" wrapWidth="84" align="center">
    <transform><location value="-2.0,-4.0,0.0" /></transform>
    <content>2</content>
  </text>
  <embedScene id="7" label="Grupo 1 Copy" startTime="0" endTime="1000" fillType="color" blending="exclude">
    <scene title="" width="1920" height="1080" totalTime="1000" fps="30"></scene>
  </embedScene>
  <shape id="5" label="Mascara" startTime="0" endTime="1000" fillType="color" s=".rect">
    <transform />
    <fillColor value="#ff5dbbec" />
    <effect id="com.alightcreative.effects.lift" locallyApplied="true">
      <property name="fill" type="float" value="0.000000" />
    </effect>
  </shape>
</scene>`;

test('parseScene lê a cena e as camadas na ordem do arquivo', () => {
  const scene = parseScene(fixture);
  assert.equal(scene.duration, 1000);
  assert.equal(scene.width, 1920);
  assert.deepEqual(scene.layers.map(layer => layer.kind), ['shape', 'text', 'group', 'group', 'text', 'group', 'shape']);
});

test('passos de uma propriedade ficam ordenados, em ms, com a curva', () => {
  const [shape] = parseScene(fixture).layers;
  assert.deepEqual(plain(shape.tracks.location), [
    { t: 0, v: [0, 0, 0], e: [0.42, 0, 0, 1] },
    { t: 500, v: [10, 20, 0], e: null }
  ]);
  assert.deepEqual(plain(shape.tracks.scale), [{ t: 0, v: [0.5, 0.25], e: null }]);
  assert.deepEqual(plain(shape.pivot), [-102.5, 0]);
  assert.deepEqual(plain(shape.size), [100, 100]);
  assert.equal(shape.fill.type, 'gradient');
  assert.equal(shape.fill.from, '#ff012d93');
  assert.equal(shape.fill.to, '#ff11113b');
  assert.deepEqual(plain(shape.fill.end), [0.9, 0.01]);
});

test('texto guarda conteúdo, fonte, alinhamento e recorte', () => {
  const text = parseScene(fixture).layers[1];
  assert.equal(text.clip, true);
  assert.equal(text.start, 100);
  assert.deepEqual(plain(text.text), { content: 'CAS', font: 'GlobotipoTexto-Bold.ttf', size: 64, wrap: 696, align: 'right' });
  assert.deepEqual(plain(text.tracks.location), [{ t: 100, v: [5, 6, 0], e: null }]);
});

test('grupo aninhado tem tempos relativos à própria cena', () => {
  const group = parseScene(fixture).layers[2];
  assert.equal(group.start, 200);
  assert.equal(group.scene.duration, 600);
  const child = group.scene.layers[0];
  assert.deepEqual(plain(child.tracks.scale), [{ t: 0, v: [0, 1], e: null }, { t: 600, v: [1, 1], e: null }]);
});

test('grupo guarda o deslocamento de tempo (inTime) e o modo exclude vira recorte', () => {
  const layers = parseScene(fixture).layers;
  assert.equal(layers[3].offset, 500);
  assert.equal(layers[2].offset, 0);
  assert.equal(layers[5].cut, true);
  assert.equal(Boolean(layers[3].cut), false);
});

test('camada com efeito lift de preenchimento zero vira máscara', () => {
  const layers = parseScene(fixture).layers;
  assert.equal(layers[6].matte, true);
  assert.equal(layers[4].parent, '1');
  assert.equal(layers[1].parent, undefined);
  assert.equal(layers[0].matte, false);
});

// Renderizador: partes puras (curvas, interpolação, ajuste de fonte).
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
function loadRender() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public/js/model3-render.js'), 'utf8'), { window, Math, Number, String, Object, Array });
  return window.PlacarModel3Render;
}

test('cubicBezier respeita as pontas e acelera como a curva do pacote', () => {
  const ease = loadRender().cubicBezier(0.42, 0, 0, 1);
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  assert.ok(ease(0.5) > 0.5);
  const linear = loadRender().cubicBezier(0, 0, 1, 1);
  assert.ok(Math.abs(linear(0.3) - 0.3) < 0.01);
});

test('valueAt segura as pontas e interpola entre passos', () => {
  const { valueAt } = loadRender();
  const track = [{ t: 0, v: [0], e: null }, { t: 100, v: [10], e: null }];
  assert.deepEqual(plain(valueAt(track, 50)), [5]);
  assert.deepEqual(plain(valueAt(track, -10)), [0]);
  assert.deepEqual(plain(valueAt(track, 200)), [10]);
  const eased = [{ t: 0, v: [0], e: null }, { t: 100, v: [10], e: [0.42, 0, 0, 1] }];
  assert.ok(valueAt(eased, 50)[0] > 5);
  const easedOnStart = [{ t: 0, v: [0], e: [0.42, 0, 0, 1] }, { t: 100, v: [10], e: null }];
  assert.deepEqual(plain(valueAt(easedOnStart, 50)), [5]);
  const colors = [{ t: 0, v: '#ff000000', e: null }, { t: 100, v: '#ffffffff', e: null }];
  assert.equal(valueAt(colors, 50), '#ff000000');
  assert.equal(valueAt(colors, 100), '#ffffffff');
  assert.equal(valueAt(undefined, 10), undefined);
});

test('fitFontSize devolve o maior corpo que cabe', () => {
  const { fitFontSize } = loadRender();
  const ctx = { font: '', measureText(text) { const size = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)[1]); return { width: text.length * size * 0.5 }; } };
  assert.equal(fitFontSize(ctx, 'CAS', 'X', 12, 1000), 12);
  const size = fitFontSize(ctx, 'ATLÉTICO MINEIRO', 'X', 40, 100);
  assert.ok(size <= 40 && 'ATLÉTICO MINEIRO'.length * size * 0.5 <= 100);
  assert.ok(size > 10);
});

test('texto é centralizado pela altura das maiúsculas, não pela caixa da fonte', () => {
  const { drawScene } = loadRender();
  const calls = [];
  const ctx = {
    font: '', textAlign: '', textBaseline: '', fillStyle: '', globalAlpha: 1,
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, beginPath() {}, rect() {}, fill() {}, clip() {},
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    measureText: text => ({ width: text.length * 10, actualBoundingBoxAscent: 20, actualBoundingBoxDescent: 0 }),
    fillText(text, x, y) { calls.push({ text, x, y, baseline: this.textBaseline }); }
  };
  const scene = { width: 1920, height: 1080, duration: 100, layers: [
    { kind: 'text', start: 0, end: 100, clip: false, matte: false, pivot: [0, 0], size: [100, 100], fill: { type: 'color' }, tracks: {},
      text: { content: '26:10', font: 'x.ttf', size: 10, wrap: 100, align: 'center' } }
  ] };
  drawScene(ctx, scene, 50, {});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].baseline, 'alphabetic');
  assert.equal(calls[0].y, 10);
});

test('texto pode ser deslocado pela ligação e informa onde foi desenhado', () => {
  const { drawScene } = loadRender();
  const calls = [];
  const drawn = [];
  const ctx = {
    font: '', textAlign: '', textBaseline: '', fillStyle: '', globalAlpha: 1,
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, beginPath() {}, rect() {}, fill() {}, clip() {},
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    measureText: text => ({ width: text.length * 10, actualBoundingBoxAscent: 20, actualBoundingBoxDescent: 0 }),
    fillText(text, x) { calls.push({ text, x }); }
  };
  const scene = { width: 1920, height: 1080, duration: 100, layers: [
    { kind: 'text', start: 0, end: 100, clip: false, matte: false, pivot: [0, 0], size: [100, 100], fill: { type: 'color' }, tracks: {},
      text: { content: 'CAS', font: 'x.ttf', size: 10, wrap: 100, align: 'right' } }
  ] };
  drawScene(ctx, scene, 50, {
    shiftX: (layer, content, context, width) => (width === 30 ? -12 : 0),
    drawn: (layer, content, context, x, width) => drawn.push({ content, x, width })
  });
  assert.equal(calls[0].x, 50 - 12);
  assert.deepEqual(plain(drawn), [{ content: 'CAS', x: 38, width: 30 }]);
});

test('fitFontSize mede com o mesmo peso usado no desenho', () => {
  const { fitFontSize } = loadRender();
  const ctx = { font: '', measureText(text) { const size = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)[1]); return { width: text.length * size * (/bold/.test(this.font) ? 0.6 : 0.5) }; } };
  const size = fitFontSize(ctx, 'ABCDEFGHIJ', 'X', 40, 120, 'bold ');
  assert.ok(10 * size * 0.6 <= 120, `largura em negrito ${10 * size * 0.6}`);
});

test('grupo é centralizado pelo tamanho da própria cena, não da tela', () => {
  const { drawScene } = loadRender();
  // Contexto que acompanha a matriz de translação/escala para saber onde as camadas caem na tela.
  let m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const stack = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '',
    save() { stack.push({ ...m }); }, restore() { m = stack.pop(); },
    translate(x, y) { m = { ...m, e: m.e + m.a * x + m.c * y, f: m.f + m.b * x + m.d * y }; },
    scale(x, y) { m = { ...m, a: m.a * x, b: m.b * x, c: m.c * y, d: m.d * y }; },
    rotate() {}, beginPath() {}, rect() {}, fill() {}, clip() {},
    getTransform: () => ({ ...m }), setTransform() {}, moveTo() {}, lineTo() {}, closePath() {}
  };
  const child = { kind: 'shape', start: 0, end: 100, clip: false, matte: false, pivot: [0, 0], size: [10, 10], fill: { type: 'color', color: '#ffffffff' },
    tracks: { location: [{ t: 0, v: [100, 50, 0], e: null }] } };
  const group = { kind: 'group', start: 0, end: 100, clip: false, matte: false, pivot: [0, 0], size: [100, 100], fill: { type: 'color', color: '#ff000000' },
    tracks: { location: [{ t: 0, v: [900, 540, 0], e: null }] }, scene: { width: 2000, height: 1080, duration: 100, layers: [child] } };
  const centers = [];
  const outlines = drawScene(ctx, { width: 1920, height: 1080, duration: 100, layers: [group] }, 50, {
    fill: (layer, original, context) => { centers.push(context.getTransform().e); return original; }
  });
  assert.equal(outlines.length, 1);
  assert.deepEqual(centers, [900 - 1000 + 100]);
});

test('conversor inclui a versão do gol com jogador', () => {
  const { projects } = require('../scripts/alight-para-timeline.js');
  assert.equal(projects.golJogadorCasa, 'GC de Gol (JC + CAS) - Pacote Gráfico Globo 2025.xml');
  assert.equal(projects.golJogadorFora, 'GC de Gol (JG + FOR) - Pacote Gráfico Globo 2025.xml');
});

test('segmentTime percorre trechos em sequência e para no fim do último', () => {
  const { segmentTime } = loadRender();
  const segments = [[0, 1550], [3800, 5000]];
  assert.equal(segmentTime(segments, 0), 0);
  assert.equal(segmentTime(segments, 1500), 1500);
  assert.equal(segmentTime(segments, 1550), 3800);
  assert.equal(segmentTime(segments, 1600), 3850);
  assert.equal(segmentTime(segments, 99999), 5000);
});

test('camada recortada some quando a camada de baixo já saiu de cena', () => {
  const { drawScene } = loadRender();
  const drawn = [];
  const ctx = {
    font: '', textAlign: '', textBaseline: '', fillStyle: '', globalAlpha: 1,
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, beginPath() {}, rect() {}, fill() {}, clip() {},
    moveTo() {}, lineTo() {}, closePath() {}, setTransform() {},
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    measureText: text => ({ width: text.length * 10, actualBoundingBoxAscent: 20 }),
    fillText(text) { drawn.push(text); }
  };
  const shape = (start, end) => ({ kind: 'shape', start, end, clip: false, matte: false, pivot: [0, 0], size: [10, 10], fill: { type: 'color', color: '#ffffffff' }, tracks: {} });
  const text = { kind: 'text', start: 0, end: 100, clip: true, matte: false, pivot: [0, 0], size: [100, 100], fill: { type: 'color' }, tracks: {},
    text: { content: 'NOME', font: 'x.ttf', size: 10, wrap: 100, align: 'center' } };
  drawScene(ctx, { width: 1920, height: 1080, duration: 100, layers: [shape(0, 100), shape(0, 40), text] }, 80, {});
  assert.deepEqual(drawn, []);
  drawScene(ctx, { width: 1920, height: 1080, duration: 100, layers: [shape(0, 100), shape(0, 40), text] }, 20, {});
  assert.deepEqual(drawn, ['NOME']);
});

test('grupo com deslocamento desenha a própria cena adiantada; camada de recorte apaga o que está embaixo', () => {
  const { drawScene } = loadRender();
  const seen = [];
  const state = { op: 'source-over' };
  const stack = [];
  const ctx = new Proxy({}, {
    get: (target, name) => name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : name === 'save' ? () => stack.push(state.op) : name === 'restore' ? () => { state.op = stack.pop(); } : name === 'globalCompositeOperation' ? state.op : () => {},
    set: (target, name, value) => { if (name === 'globalCompositeOperation') state.op = value; return true; }
  });
  // Filho só existe de 550 a 2000 na cena do grupo: aos 200 ms só aparece com o deslocamento de 500.
  const child = id => ({ id, kind: 'shape', start: 550, end: 2000, clip: false, matte: false, pivot: [0, 0], size: [10, 10], fill: { type: 'color', color: '#ffffffff' }, tracks: {} });
  const group = (id, extra) => ({ kind: 'group', start: 100, end: 900, clip: false, matte: false, pivot: [0, 0], size: [100, 100], fill: { type: 'color', color: '#ff000000' },
    tracks: {}, scene: { width: 1920, height: 1080, duration: 2000, layers: [child(id)] }, ...extra });
  drawScene(ctx, { width: 1920, height: 1080, duration: 1000, layers: [group('a', { offset: 500 }), group('b', {}), group('c', { offset: 500, cut: true })] }, 200, {
    fill: (layer, original) => { seen.push(layer.id + ':' + state.op); return original; }
  });
  assert.deepEqual(seen, ['a:source-over', 'c:destination-out']);
  assert.equal(state.op, 'source-over');
});

test('camada com pai herda o transform completo do pai (posição e escala)', () => {
  const { drawScene } = loadRender();
  let m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const stack = [];
  const ctx = new Proxy({}, {
    get: (target, name) => ({
      save: () => stack.push({ ...m }), restore: () => { m = stack.pop(); },
      translate: (x, y) => { m = { ...m, e: m.e + m.a * x + m.c * y, f: m.f + m.b * x + m.d * y }; },
      scale: (x, y) => { m = { ...m, a: m.a * x, b: m.b * x, c: m.c * y, d: m.d * y }; },
      getTransform: () => ({ ...m })
    })[name] || (() => {}),
    set: () => true
  });
  const card = { id: 'p', kind: 'shape', start: 0, end: 100, clip: false, matte: false, pivot: [0, 0], size: [100, 100], fill: { type: 'color', color: '#fffa1600' },
    tracks: { location: [{ t: 0, v: [488, 122, 0], e: null }], scale: [{ t: 0, v: [0.1, 0.2], e: null }] } };
  const count = { id: 'c', parent: 'p', kind: 'shape', start: 0, end: 100, clip: false, matte: false, pivot: [0, 0], size: [10, 10], fill: { type: 'color', color: '#ffffffff' },
    tracks: { location: [{ t: 0, v: [-20, -10, 0], e: null }], scale: [{ t: 0, v: [5, 5], e: null }] } };
  const seen = {};
  drawScene(ctx, { width: 1920, height: 1080, duration: 100, layers: [card, count] }, 50, {
    fill: (layer, original, context) => { const t = context.getTransform(); seen[layer.id] = [t.e, t.f, t.a, t.d].map(v => Math.round(v * 100) / 100); return original; }
  });
  assert.deepEqual(seen.c, [486, 120, 0.5, 1]);
});

test('ligação pode escolher o peso e a altura das maiúsculas do texto (cronômetro)', () => {
  const { drawScene } = loadRender();
  const fonts = [];
  const ctx = {
    font: '', textAlign: '', textBaseline: '', fillStyle: '', globalAlpha: 1,
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, beginPath() {}, rect() {}, fill() {}, clip() {},
    moveTo() {}, lineTo() {}, closePath() {}, setTransform() {},
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    // Maiúscula com 70% do corpo, como numa fonte comum.
    measureText(text) { const size = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)[1]); return { width: text.length * size * 0.5, actualBoundingBoxAscent: size * 0.7 }; },
    fillText() { fonts.push(this.font); }
  };
  const text = { kind: 'text', start: 0, end: 100, clip: false, matte: false, pivot: [0, 0], size: [100, 100], fill: { type: 'color' }, tracks: {},
    text: { content: '03:37', font: 'globotipo-variable.ttf', size: 10, wrap: 300, align: 'center' } };
  drawScene(ctx, { width: 1920, height: 1080, duration: 100, layers: [text] }, 50, {
    font: () => '"Segoe UI", Arial', weight: () => '', capHeight: () => 25
  });
  assert.equal(fonts[0].startsWith('bold'), false);
  assert.match(fonts[0], /^35\.7\d*px/);
});

test('preenchimento selado alarga só para os lados (meio pixel de tela), sem engrossar para cima nem para baixo', () => {
  const { drawScene } = loadRender();
  const rects = [];
  let strokes = 0;
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 0,
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, beginPath() {}, fill() {}, clip() {},
    rect(...args) { rects.push(args); }, stroke() { strokes += 1; },
    getTransform: () => ({ a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }), setTransform() {}, moveTo() {}, lineTo() {}, closePath() {}
  };
  const shape = color => ({ kind: 'shape', start: 0, end: 100, clip: false, matte: false, pivot: [0, 0], size: [10, 10], fill: { type: 'color', color }, tracks: {} });
  const paint = { seal: true };
  drawScene(ctx, { width: 1920, height: 1080, duration: 100, layers: [shape('#ff6a8cd2'), shape('#ffffffff')] }, 50, {
    fill: (layer, original) => original === '#ff6a8cd2' ? paint : original
  });
  // Escala 2: meio pixel de tela = 0,25 local de cada lado; a altura (−10 a 10) não muda.
  assert.deepEqual(rects, [[-10, -10, 20, 20], [-10.25, -10, 20.5, 20], [-10, -10, 20, 20]]);
  assert.equal(strokes, 0);
});

test('círculo com contorno: conversor guarda o tipo e o traço', () => {
  const scene = parseScene(`<scene title="t" width="1920" height="1080" totalTime="100" fps="30">
    <shape id="9" label="Círculo 1" startTime="0" endTime="100" fillType="none" s=".circle">
      <transform><location value="382.0,112.0,0.0" /><scale value="0.14,0.14" /></transform>
      <fillColor value="#fff990b9" />
      <path-stroke direction="centered" end-size="1.5"><color value="#ffffffff" /><size value="1.500000" /></path-stroke>
    </shape>
    <shape id="10" label="Bloco" startTime="0" endTime="100" fillType="color" s=".rect"><fillColor value="#ff00b140" /></shape>
    <shape id="11" label="Acerto" startTime="0" endTime="100" fillType="color" s=".circle"><fillColor value="#ff00b140" />
      <path-stroke direction="centered" enabled="false" end-size="1.5"><color value="#ffffffff" /><size value="1.5" /></path-stroke></shape>
  </scene>`);
  const [ring, block, hit] = scene.layers;
  assert.equal(hit.stroke, undefined);
  assert.equal(ring.shape, 'circle');
  assert.deepEqual(plain(ring.stroke), { color: '#ffffffff', size: 1.5 });
  assert.equal(ring.fill.type, 'none');
  assert.equal(block.shape, 'rect');
  assert.equal(block.stroke, undefined);
});

test('círculo é desenhado como elipse; contorno com ~2 px de tela mesmo sem preenchimento; escala extra da ligação', () => {
  const { drawScene } = loadRender();
  const calls = [];
  let m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const stack = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 0,
    save() { stack.push({ ...m }); }, restore() { m = stack.pop(); },
    translate(x, y) { m = { ...m, e: m.e + m.a * x, f: m.f + m.d * y }; },
    scale(x, y) { m = { ...m, a: m.a * x, d: m.d * y }; }, rotate() {},
    beginPath() {}, rect() { calls.push('rect'); }, ellipse(x, y, rx, ry) { calls.push(`ellipse ${rx}`); },
    fill() { calls.push('fill'); }, stroke() { calls.push(`stroke ${this.strokeStyle} ${Math.round(this.lineWidth * 1000) / 1000}`); }, clip() {},
    getTransform: () => ({ ...m }), setTransform() {}, moveTo() {}, lineTo() {}, closePath() {}
  };
  const ring = { id: 'r', kind: 'shape', shape: 'circle', stroke: { color: '#ffffffff', size: 1.5 }, start: 0, end: 100, clip: false, matte: false, pivot: [0, 0],
    size: [100, 100], fill: { type: 'none' }, tracks: { scale: [{ t: 0, v: [0.14, 0.14], e: null }] } };
  drawScene(ctx, { width: 1920, height: 1080, duration: 100, layers: [ring] }, 50, { scale: () => 0.5 });
  // 2 px de tela ÷ (0,14 × 0,5) de escala.
  assert.deepEqual(calls, ['ellipse 100', 'stroke rgba(255,255,255,1.000) 28.571']);
});

test('ligação pode encurtar um retângulo pela direita (caixa dos pênaltis alternados)', () => {
  const { drawScene } = loadRender();
  const rects = [];
  const ctx = new Proxy({}, { get: (target, name) => name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : name === 'rect' ? (...args) => rects.push(args) : () => {}, set: () => true });
  const box = { kind: 'shape', start: 0, end: 100, clip: false, matte: false, pivot: [0, 0], size: [100, 20], fill: { type: 'color', color: '#ff161616' }, tracks: {} };
  drawScene(ctx, { width: 1920, height: 1080, duration: 100, layers: [box] }, 50, { extent: () => [-100, -40] });
  assert.deepEqual(rects, [[-100, -20, 60, 40]]);
});

test('ligação pode mudar a extensão vertical de um retângulo (caixa do relógio mais baixa)', () => {
  const { drawScene } = loadRender();
  const rects = [];
  const ctx = new Proxy({}, { get: (target, name) => name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : name === 'rect' ? (...args) => rects.push(args) : () => {}, set: () => true });
  const box = { kind: 'shape', start: 0, end: 100, clip: false, matte: false, pivot: [0, 0], size: [50, 22], fill: { type: 'color', color: '#ff161616' }, tracks: {} };
  drawScene(ctx, { width: 1920, height: 1080, duration: 100, layers: [box] }, 50, { extentY: () => [-21, 19] });
  assert.deepEqual(rects, [[-50, -21, 100, 40]]);
});

test('conversor inclui a escalação', () => {
  const { projects } = require('../scripts/alight-para-timeline.js');
  assert.equal(projects.escalacao, 'Escalação - Pacote Gráfico Globo 2025.xml');
});

test('pivô gravado como quadro-chave é lido (painel da escalação)', () => {
  const scene = parseScene(`<scene title="t" width="1920" height="1080" totalTime="100" fps="30">
    <shape id="1" label="Painel" startTime="0" endTime="100" fillType="color" s=".rect">
      <transform><location value="324.7,395.2,0.0" /><pivot><kf t="0.99" v="-100.36,-268.01" /></pivot></transform>
      <fillColor value="#ff161616" />
    </shape>
  </scene>`);
  assert.deepEqual(plain(scene.layers[0].pivot), [-100.36, -268.01]);
});

test('conversor inclui as informações', () => {
  const { projects } = require('../scripts/alight-para-timeline.js');
  assert.equal(projects.informacoes, 'Informações - Pacote Gráfico Globo 2025.xml');
  assert.equal(projects.informacoesPct, 'Informações (Porcentagem) - Pacote Gráfico Globo 2025.xml');
});

test('ligação pode deslocar uma camada em pixels de tela (linha do relógio com acréscimo)', () => {
  const { drawScene } = loadRender();
  let m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const stack = [];
  const seen = [];
  const ctx = new Proxy({}, {
    get: (target, name) => ({
      save: () => stack.push({ ...m }), restore: () => { m = stack.pop(); },
      translate: (x, y) => { m = { ...m, e: m.e + m.a * x, f: m.f + m.d * y }; },
      scale: (x, y) => { m = { ...m, a: m.a * x, d: m.d * y }; },
      getTransform: () => ({ ...m })
    })[name] || (() => {}),
    set: () => true
  });
  const box = { id: 'b', kind: 'shape', start: 0, end: 100, clip: false, matte: false, pivot: [0, 0], size: [10, 10], fill: { type: 'color', color: '#ffffffff' },
    tracks: { location: [{ t: 0, v: [400, 60, 0], e: null }], scale: [{ t: 0, v: [2, 2], e: null }] } };
  drawScene(ctx, { width: 1920, height: 1080, duration: 100, layers: [box] }, 50, {
    offset: layer => layer.id === 'b' ? [-3, 0] : null,
    fill: (layer, original, context) => { seen.push(context.getTransform().e); return original; }
  });
  assert.deepEqual(seen, [397]);
});

test('conversor inclui os cartões', () => {
  const { projects } = require('../scripts/alight-para-timeline.js');
  assert.equal(projects.cartaoAmarelo, 'Cartão Amarelo - Pacote Gráfico Globo 2025.xml');
  assert.equal(projects.cartaoVermelho, 'Cartão Vermelho - Pacote Gráfico Globo 2025.xml');
});

test('conversor inclui a apresentação dos times', () => {
  const { projects } = require('../scripts/alight-para-timeline.js');
  assert.equal(projects.apresentacao, 'Apresentação dos times - Pacote Gráfico Globo 2025.xml');
});

test('conversor inclui a soma dos placares', () => {
  const { projects } = require('../scripts/alight-para-timeline.js');
  assert.equal(projects.soma, 'Soma dos Placares - Pacote Gráfico Globo 2025.xml');
});

test('conversor inclui as tabelas (mini e completa)', () => {
  const { projects } = require('../scripts/alight-para-timeline.js');
  assert.equal(projects.miniTabela, 'Mini tabela de classificação (de 1 a 10) - Pacote Gráfico Globo 2025.xml');
  assert.equal(projects.tabela, 'Tabela (Campeonato + PNG) - Pacote Gráfico Globo 2025.xml');
});

test('conversor inclui a substituição', () => {
  const { projects } = require('../scripts/alight-para-timeline.js');
  assert.equal(projects.substituicao, 'Substituição - Pacote Gráfico Globo 2025.xml');
});

test('conversor lê o triângulo (pontos p1, p2, p3) e o desenho traça o polígono', () => {
  const xml = `<scene title="t" width="1920" height="1080" totalTime="100"><shape id="1" label="Triângulo" startTime="0" endTime="100" fillType="color" s=".triangle"><transform><location value="0,0,0" /></transform><fillColor value="#ff68e52c" /><property name="p1" type="vec2" value="-41.000000,-49.000000" /><property name="p2" type="vec2" value="1.363956,-111.834427" /><property name="p3" type="vec2" value="41.000000,-49.000000" /></shape></scene>`;
  const layer = parseScene(xml).layers[0];
  assert.equal(layer.shape, 'polygon');
  assert.deepEqual(layer.points, [[-41, -49], [1.363956, -111.834427], [41, -49]]);
  const { drawScene } = loadRender();
  const calls = [];
  const ctx = new Proxy({ globalAlpha: 1 }, { get: (target, name) => name in target ? target[name]
    : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : (...args) => calls.push([name, ...args]), set: (target, name, value) => { target[name] = value; return true; } });
  drawScene(ctx, { width: 1920, height: 1080, duration: 100, layers: [layer] }, 50, {});
  assert.deepEqual(calls.filter(([name]) => ['moveTo', 'lineTo', 'rect'].includes(name)), [['moveTo', -41, -49], ['lineTo', 1.363956, -111.834427], ['lineTo', 41, -49]]);
  assert.ok(calls.some(([name]) => name === 'closePath'));
});

test('máscara do pacote (blending="mask"): a forma recorta só as camadas de baixo e não aparece', () => {
  const xml = `<scene title="t" width="1920" height="1080" totalTime="100"><shape id="1" label="Baixo" startTime="0" endTime="100" fillType="color" s=".rect"><transform><location value="0,0,0" /></transform><fillColor value="#ffb6d4f4" /></shape><shape id="2" label="Janela" startTime="0" endTime="100" fillType="color" blending="mask" s=".rect"><transform><location value="0,0,0" /><scale value="0.5,0.5" /></transform><fillColor value="#ffcdfe92" /></shape><shape id="3" label="Cima" startTime="0" endTime="100" fillType="color" s=".rect"><transform><location value="0,0,0" /></transform><fillColor value="#ff000000" /></shape></scene>`;
  const scene = parseScene(xml);
  assert.equal(scene.layers[1].mask, true);
  const { drawScene } = loadRender();
  const calls = [];
  const ctx = new Proxy({ globalAlpha: 1 }, { get: (target, name) => name in target ? target[name]
    : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : (...args) => calls.push([name, target.fillStyle]), set: (target, name, value) => { target[name] = value; return true; } });
  drawScene(ctx, scene, 50, {});
  const fills = calls.filter(([name]) => name === 'fill').map(([, style]) => style);
  assert.equal(fills.length, 2, 'a janela não é pintada');
  assert.ok(!fills.some(style => /205,254,146/.test(style)), 'sem o verde da janela');
  const firstFill = calls.findIndex(([name]) => name === 'fill');
  assert.ok(calls.slice(0, firstFill).some(([name]) => name === 'clip'), 'a camada de baixo é recortada pela janela');
  const lastFill = calls.map(([name]) => name).lastIndexOf('fill');
  const restores = calls.slice(firstFill, lastFill).filter(([name]) => name === 'clip').length;
  assert.equal(restores, 0, 'a camada de cima não é recortada');
});

test('a ligação pode dar um tempo próprio a uma camada (selo do VAR parado)', () => {
  const { drawScene } = loadRender();
  const seen = [];
  const layer = label => ({ label, kind: 'shape', start: 0, end: 5000, clip: false, matte: false, pivot: [0, 0], size: [100, 100], fill: { type: 'color', color: '#ffffffff' },
    tracks: { location: [{ t: 0, v: [0, 0, 0], e: null }, { t: 1000, v: [100, 0, 0], e: null }] } });
  const ctx = new Proxy({ globalAlpha: 1 }, { get: (target, name) => name in target ? target[name]
    : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : name === 'save' ? () => { target.fresh = true; } : name === 'translate' ? x => { if (target.fresh) seen.push(Math.round(x)); target.fresh = false; } : () => {}, set: (target, name, value) => { target[name] = value; return true; } });
  drawScene(ctx, { width: 1920, height: 1080, duration: 5000, layers: [layer('Escudo'), layer('Faixa')] }, 1500, { layerTime: (item, ms) => item.label === 'Escudo' ? 0 : ms });
  assert.deepEqual(seen, [0, 100], 'posição de cada camada (primeira translação depois do save)');
});

test('projeto do mata-mata convertido nas linhas do tempo', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const box = { window: {} };
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public/js/model3-timelines.js'), 'utf8'), box);
  const scene = box.window.PlacarModel3Timelines.mataMata;
  assert.ok(scene && scene.layers.length === 21);
});

test('golJogadorFora usa 00 NOME como placeholder e não deixa texto fixo de referência (10 LUIS FELIPE)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const box = { window: {} };
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public/js/model3-timelines.js'), 'utf8'), box);
  const timelines = box.window.PlacarModel3Timelines;
  const awayGoal = timelines.golJogadorFora;
  assert.ok(awayGoal, 'linha do tempo golJogadorFora deve existir');
  const texts = [];
  const collect = obj => {
    if (!obj) return;
    if (obj.text && obj.text.content) texts.push(obj.text.content);
    if (obj.layers) obj.layers.forEach(collect);
    if (obj.scene) collect(obj.scene);
  };
  collect(awayGoal);
  assert.ok(texts.includes('00 NOME'), 'golJogadorFora deve ter a camada de texto "00 NOME"');
  assert.ok(!texts.includes('10 LUIS FELIPE'), 'golJogadorFora não deve ter o texto de exemplo "10 LUIS FELIPE"');
});
