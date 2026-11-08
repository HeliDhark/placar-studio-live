'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

const createMockDom = () => {
  const makeElem = tag => {
    const children = [];
    const styles = {};
    return {
      tagName: tag,
      children,
      style: styles,
      dataset: {},
      classList: { add() {}, remove() {}, toggle() {} },
      appendChild(child) { children.push(child); child.parentNode = this; return child; },
      removeChild(child) { const i = children.indexOf(child); if (i >= 0) children.splice(i, 1); },
      append(...items) {
        for (const item of items) {
          if (typeof item === 'string') children.push({ tagName: 'text', textContent: item, parentNode: this });
          else { children.push(item); item.parentNode = this; }
        }
      },
      querySelectorAll(selector) { return selector === 'span' ? children.filter(c => c.tagName === 'span') : []; },
      querySelector(selector) { return children.find(c => c.tagName === selector || (selector === '.geo-num' && c.tagName === 'span')) || null; },
      animate() { return { finished: Promise.resolve(), cancel() {} }; },
      getAnimations() { return []; },
      getBoundingClientRect() { return { width: 100, height: 40 }; },
      setAttribute() {}
    };
  };
  const document = {
    createElement: makeElem,
    createElementNS: (ns, tag) => makeElem(tag),
    fonts: { status: 'loaded' }
  };
  const window = {
    Placar: { formatClock: () => '10:00', displayClockSeconds: () => 600 },
    PlacarGeoGoal: {
      create: () => ({
        play: () => {},
        stop: () => {}
      })
    }
  };
  const context = vm.createContext({
    document,
    window,
    getComputedStyle: node => node.style || {},
    Date,
    Math,
    JSON,
    Number,
    String,
    Object,
    Array,
    Set,
    Map,
    Intl,
    setTimeout,
    clearTimeout,
    performance: { now: () => Date.now() }
  });
  return { document, window, context };
};

test('P1: linhaSnapshot e geoSnapshot propagam gameId', () => {
  const { window, context } = createMockDom();
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/common.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/overlay-linha.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/overlay-geometrico.js'), 'utf8'), context);

  const testGame = {
    id: 'game_42',
    match: { scoreHome: 2, scoreAway: 1, period: 'FIRST_HALF', clock: { seconds: 1200, running: false, mode: 'countup', displayMode: 'continuous' } },
    teams: { home: { abbr: 'FLA' }, away: { abbr: 'PAL' } }
  };

  const linhaSnap = window.PlacarLinhaRules.linhaSnapshot(testGame);
  assert.equal(linhaSnap.gameId, 'game_42');

  const geoSnap = window.PlacarGeometricoRules.geoSnapshot(testGame);
  assert.equal(geoSnap.gameId, 'game_42');
});

test('P1: overlay-linha setDigit restaura opacity e garante span mesmo quando valor é igual', () => {
  const { document, window, context } = createMockDom();
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/common.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/overlay-linha.js'), 'utf8'), context);

  const container = document.createElement('div');
  window.PlacarLinha.mount(container);

  // Render inicial com 0 a 0
  const game1 = { id: 'game_1', match: { scoreHome: 0, scoreAway: 0, period: 'FIRST_HALF', clock: { seconds: 0 } }, teams: { home: { abbr: 'A' }, away: { abbr: 'B' } } };
  window.PlacarLinha.render(window.PlacarLinhaRules.linhaSnapshot(game1), {}, true);

  const dbg1 = window.PlacarLinha.debug();
  assert.equal(dbg1.displayed.home, 0);
  assert.equal(dbg1.displayed.away, 0);

  // Simula o bug: dígito com opacity: '0' (ex: gol ou saída) e span perdido
  const stage = container.children[0];
  const bar = stage.children.find(c => c.children && c.children.some(k => k.children && k.children.some(d => d.classList)));
  const scoreBox = bar.children.find(c => String(c.className || '').includes('lp-score'));
  const homeDig = scoreBox.children[0];
  homeDig.style.opacity = '0';
  homeDig.children.length = 0; // span sumiu

  // Renderiza novamente o mesmo placar 0 a 0
  window.PlacarLinha.render(window.PlacarLinhaRules.linhaSnapshot(game1), {}, true);

  // setDigit deve ter restaurado a opacidade e recriado o span!
  assert.equal(homeDig.style.opacity, '1', 'Opacidade deve voltar a 1');
  assert.ok(homeDig.querySelector('span'), 'Span do número deve existir');
  assert.equal(homeDig.querySelector('span').textContent, '0');
});

test('P1: overlay-linha hideImmediate desativa a barra e limpa o estado síncrono', () => {
  const { document, window, context } = createMockDom();
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/common.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/overlay-linha.js'), 'utf8'), context);

  const container = document.createElement('div');
  window.PlacarLinha.mount(container);
  const game = { id: 'g1', match: { scoreHome: 1, scoreAway: 0, period: 'FIRST_HALF', clock: { seconds: 100 } } };
  window.PlacarLinha.render(window.PlacarLinhaRules.linhaSnapshot(game), {}, true);

  assert.equal(window.PlacarLinha.debug().shown, true);
  window.PlacarLinha.hide(true);
  assert.equal(window.PlacarLinha.debug().shown, false);
});

test('P1: overlay-geometrico goal() respeita placar aberto (mantém aberto sem animação de faixa) e enfileira em phase !== idle', () => {
  const { document, window, context } = createMockDom();
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/common.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/overlay-linha.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/overlay-geometrico.js'), 'utf8'), context);

  const container = document.createElement('div');
  window.PlacarGeometrico.mount(container);
  const game = { id: 'g1', match: { scoreHome: 0, scoreAway: 0, period: 'FIRST_HALF', clock: { seconds: 100 } }, teams: { home: { abbr: 'FLA' }, away: { abbr: 'VAS' } } };
  window.PlacarGeometrico.render(window.PlacarGeometricoRules.geoSnapshot(game), {}, true, { still: true });

  // Placar aberto: só troca o número, mantém aberto e em repouso
  window.PlacarGeometrico.setOpen(true, true);
  assert.equal(window.PlacarGeometrico.debug().opened, true);

  window.PlacarGeometrico.goal('home');
  assert.equal(window.PlacarGeometrico.debug().opened, true);
  assert.equal(window.PlacarGeometrico.debug().phase, 'idle');
});

test('P1: overlay-model3 deactivate() cancela loops de animação e timers', () => {
  const content = fs.readFileSync(path.join(root, 'public/js/overlay-model3.js'), 'utf8');
  assert.match(content, /cancelAnimationFrame\(statFrame\)/, 'statFrame deve ser cancelado em deactivate');
  assert.match(content, /cancelAnimationFrame\(growFrame\)/, 'growFrame deve ser cancelado em deactivate');
  assert.match(content, /clearTimeout\(statTimer\)/, 'statTimer deve ser cancelado em deactivate');
  assert.match(content, /clearTimeout\(growTimer\)/, 'growTimer deve ser cancelado em deactivate');
  assert.match(content, /stat = null/, 'stat deve ser resetado em deactivate');
});

test('P1: overlay.js isola eventos por jogo e desativa modelos anteriores síncronamente', () => {
  const content = fs.readFileSync(path.join(root, 'public/js/overlay.js'), 'utf8');
  assert.match(content, /lastEventByGame = new Map\(\)/, 'Deve rastrear acontecimentos por jogo');
  assert.match(content, /lastScoreboardTemplate/, 'Deve rastrear troca de template');
  assert.match(content, /PlacarGeometrico\.hide\(true\)/, 'Deve desativar o Geométrico imediatamente na troca');
  assert.match(content, /leaveLinha\(visual, game, true\)/, 'Deve desativar o Linha imediatamente na troca');
});

test('P1: server.js garante cleanup síncrono em SIGINT e SIGTERM e remove tmp em atomicWrite', () => {
  const content = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert.match(content, /process\.on\('SIGINT', async \(\) => \{\s*cleanup\(\);/, 'SIGINT deve rodar cleanup síncrono');
  assert.match(content, /process\.on\('SIGTERM', async \(\) => \{\s*cleanup\(\);/, 'SIGTERM deve rodar cleanup síncrono');
  assert.match(content, /finally \{\s*try \{\s*fs\.unlinkSync\(temporary\);/, 'atomicWrite deve garantir unlink no finally');
});
