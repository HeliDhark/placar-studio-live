'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('default-state.json define settings.supersampling como false por padrão', () => {
  const defaultState = JSON.parse(fs.readFileSync(path.join(root, 'data', 'default-state.json'), 'utf8'));
  assert.ok(defaultState.settings, 'Objeto settings deve existir');
  assert.strictEqual(defaultState.settings.supersampling, false, 'supersampling padrão deve ser false');
});

test('server.js migrateState normaliza e preserva settings.supersampling', () => {
  const { migrateState } = require(path.join(root, 'server.js'));

  const state1 = { version: 15, games: { activeId: 'game_1', items: [{ id: 'game_1' }] }, visuals: { activeId: 'visual_1', items: [{ id: 'visual_1' }] } };
  migrateState(state1);
  assert.strictEqual(state1.settings.supersampling, false, 'Deve inicializar supersampling como false');

  const state2 = { version: 15, settings: { supersampling: true }, games: { activeId: 'game_1', items: [{ id: 'game_1' }] }, visuals: { activeId: 'visual_1', items: [{ id: 'visual_1' }] } };
  migrateState(state2);
  assert.strictEqual(state2.settings.supersampling, true, 'Deve preservar supersampling true');

  const state3 = { version: 15, settings: { supersampling: 'not-a-bool' }, games: { activeId: 'game_1', items: [{ id: 'game_1' }] }, visuals: { activeId: 'visual_1', items: [{ id: 'visual_1' }] } };
  migrateState(state3);
  assert.strictEqual(state3.settings.supersampling, false, 'Deve corrigir valor não booleano para false');
});

test('public/control.html possui os inputs vinculados a settings.supersampling', () => {
  const html = fs.readFileSync(path.join(root, 'public', 'control.html'), 'utf8');

  // Em Cenas do OBS -> Placar (visível para todos os modelos)
  const scoreboardSection = html.slice(html.indexOf('data-scene-panel-content="scoreboard"'), html.indexOf('data-scene-panel-content="background"'));
  assert.ok(scoreboardSection.includes('data-bind="settings.supersampling"'), 'Deve conter input data-bind="settings.supersampling" no painel do Placar em Cenas');

  // Em Ajustes -> Avançado
  const advancedSection = html.slice(html.indexOf('id="settingsAdvanced"'));
  assert.ok(advancedSection.includes('data-bind="settings.supersampling"'), 'Deve conter input data-bind="settings.supersampling" em settingsAdvanced');
  assert.ok(advancedSection.includes('Anti-serrilhado do placar (Super-Sampling 2×)'), 'Card de qualidade deve ter título claro');
});

test('supersampling global cobre overlay.js, common.js, tabelas, copas e CSS para todos os modelos atuais e futuros', () => {
  const commonCode = fs.readFileSync(path.join(root, 'public', 'js', 'common.js'), 'utf8');
  const overlayCode = fs.readFileSync(path.join(root, 'public', 'js', 'overlay.js'), 'utf8');
  const tableCode = fs.readFileSync(path.join(root, 'public', 'js', 'overlay-model3-table.js'), 'utf8');
  const cupCode = fs.readFileSync(path.join(root, 'public', 'js', 'overlay-model3-cup.js'), 'utf8');
  const overlayCss = fs.readFileSync(path.join(root, 'public', 'css', 'overlay.css'), 'utf8');

  assert.ok(commonCode.includes('function applyCanvasSupersampling'), 'common.js deve definir applyCanvasSupersampling');
  assert.ok(overlayCode.includes('function applyOverlaySupersampling'), 'overlay.js deve aplicar supersampling globalmente');
  assert.ok(overlayCode.includes("classList.toggle('is-supersampled'"), 'overlay.js deve alternar classe is-supersampled no #overlayRoot');
  assert.ok(tableCode.includes('setSupersampling('), 'overlay-model3-table.js deve suportar setSupersampling');
  assert.ok(cupCode.includes('setSupersampling('), 'overlay-model3-cup.js deve suportar setSupersampling');
  assert.ok(overlayCss.includes('#overlayRoot.is-supersampled'), 'overlay.css deve ter regras globais para #overlayRoot.is-supersampled');
});

test('overlay-model3.js implementa e exporta setSupersampling com redimensionamento de canvas e transformações', () => {
  const code = fs.readFileSync(path.join(root, 'public', 'js', 'overlay-model3.js'), 'utf8');

  assert.ok(code.includes('setSupersampling: applySupersampling'), 'Deve exportar setSupersampling');
  assert.ok(code.includes('supersampling: () => supersamplingEnabled'), 'Deve exportar getter supersampling');
  assert.ok(code.includes('1920 * currentDpr'), 'Deve multiplicar a resolução interna pelo DPR');
  assert.ok(code.includes('1080 * currentDpr'), 'Deve multiplicar a resolução interna pelo DPR');

  // Simulação mínima em ambiente headless simulando DOM
  let width = 1920;
  let height = 1080;
  let styleWidth = '';
  let styleHeight = '';
  let currentMatrix = [1, 0, 0, 1, 0, 0];

  const fakeCtx = {
    getTransform() {
      return { a: currentMatrix[0], b: currentMatrix[1], c: currentMatrix[2], d: currentMatrix[3], e: currentMatrix[4], f: currentMatrix[5] };
    },
    setTransform(a, b, c, d, e, f) {
      if (arguments.length === 6) currentMatrix = [a, b, c, d, e, f];
      else if (arguments.length === 1) currentMatrix = [a.a, a.b, a.c, a.d, a.e, a.f];
    },
    clearRect() {}
  };

  const fakeCanvas = {
    get width() { return width; },
    set width(v) { width = v; },
    get height() { return height; },
    set height(v) { height = v; },
    style: {
      get width() { return styleWidth; },
      set width(v) { styleWidth = v; },
      get height() { return styleHeight; },
      set height(v) { styleHeight = v; }
    },
    getContext() { return fakeCtx; }
  };

  // Testando o conceito da função de supersampling
  let supersamplingEnabled = false;
  let currentDpr = 1;
  const rawGetTransform = fakeCtx.getTransform;
  const rawSetTransform = fakeCtx.setTransform;

  function applySupersampling(enabled) {
    supersamplingEnabled = Boolean(enabled);
    const targetDpr = supersamplingEnabled ? 2 : 1;
    if (targetDpr === currentDpr) return;
    currentDpr = targetDpr;

    fakeCanvas.width = 1920 * currentDpr;
    fakeCanvas.height = 1080 * currentDpr;
    fakeCanvas.style.width = '1920px';
    fakeCanvas.style.height = '1080px';

    if (currentDpr === 1) {
      fakeCtx.getTransform = rawGetTransform;
      fakeCtx.setTransform = rawSetTransform;
      rawSetTransform.call(fakeCtx, 1, 0, 0, 1, 0, 0);
    } else {
      fakeCtx.getTransform = function () {
        const m = rawGetTransform.call(this);
        return {
          a: m.a / currentDpr, b: m.b / currentDpr, c: m.c / currentDpr,
          d: m.d / currentDpr, e: m.e / currentDpr, f: m.f / currentDpr
        };
      };
      fakeCtx.setTransform = function (a, b, c1, d, e, f) {
        if (arguments.length === 6) {
          return rawSetTransform.call(this, a * currentDpr, b * currentDpr, c1 * currentDpr, d * currentDpr, e * currentDpr, f * currentDpr);
        }
        if (arguments.length === 1 && arguments[0]) {
          const m = arguments[0];
          return rawSetTransform.call(this, m.a * currentDpr, m.b * currentDpr, m.c * currentDpr, m.d * currentDpr, m.e * currentDpr, m.f * currentDpr);
        }
      };
      fakeCtx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }

  // Ativar 2x
  applySupersampling(true);
  assert.strictEqual(fakeCanvas.width, 3840);
  assert.strictEqual(fakeCanvas.height, 2160);
  assert.strictEqual(fakeCanvas.style.width, '1920px');
  assert.strictEqual(fakeCanvas.style.height, '1080px');
  assert.deepStrictEqual(currentMatrix, [2, 0, 0, 2, 0, 0], 'Matriz nativa deve ter escala 2x');
  assert.strictEqual(fakeCtx.getTransform().a, 1, 'getTransform lógico deve reportar escala 1x');

  // Testar setTransform com 6 argumentos
  fakeCtx.setTransform(0.5, 0, 0, 0.5, 100, 50);
  assert.deepStrictEqual(currentMatrix, [1, 0, 0, 1, 200, 100]);
  assert.strictEqual(fakeCtx.getTransform().a, 0.5);
  assert.strictEqual(fakeCtx.getTransform().e, 100);

  // Desativar (voltar para 1x)
  applySupersampling(false);
  assert.strictEqual(fakeCanvas.width, 1920);
  assert.strictEqual(fakeCanvas.height, 1080);
  assert.deepStrictEqual(currentMatrix, [1, 0, 0, 1, 0, 0], 'Matriz nativa volta para 1x');
  assert.strictEqual(fakeCtx.getTransform().a, 1);
});
