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
  assert.deepEqual(scene.layers.map(layer => layer.kind), ['shape', 'text', 'group', 'shape']);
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

test('camada com efeito lift de preenchimento zero vira máscara', () => {
  const layers = parseScene(fixture).layers;
  assert.equal(layers[3].matte, true);
  assert.equal(layers[0].matte, false);
});
