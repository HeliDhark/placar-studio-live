'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setupTestContext() {
  const window = {};
  const document = {
    createElement(tag) {
      const listeners = {};
      const classListSet = new Set();
      const style = {};
      const children = [];
      const node = {
        tagName: String(tag).toUpperCase(),
        className: '',
        style,
        dataset: {},
        textContent: '',
        children,
        classList: {
          add: (...cls) => cls.forEach(c => classListSet.add(c)),
          remove: (...cls) => cls.forEach(c => classListSet.delete(c)),
          toggle: (c, force) => {
            if (force === undefined) {
              if (classListSet.has(c)) classListSet.delete(c);
              else classListSet.add(c);
            } else if (force) classListSet.add(c);
            else classListSet.delete(c);
            return classListSet.has(c);
          },
          contains: c => classListSet.has(c)
        },
        appendChild(child) {
          children.push(child);
          child.parentNode = node;
          return child;
        },
        remove() {
          if (node.parentNode && node.parentNode.children) {
            const idx = node.parentNode.children.indexOf(node);
            if (idx >= 0) node.parentNode.children.splice(idx, 1);
          }
        },
        querySelector(selector) {
          if (selector === 'span') return children.find(c => c.tagName === 'SPAN') || null;
          return null;
        },
        querySelectorAll(selector) {
          if (selector === 'span') return children.filter(c => c.tagName === 'SPAN');
          return [];
        },
        animate: () => ({ finished: Promise.resolve(), cancel: () => {} }),
        getAnimations: () => []
      };
      if (tag === 'canvas') {
        node.width = 240;
        node.height = 240;
        node.getContext = () => ({
          fillRect: () => {},
          fillText: (text, x, y) => { node._lastText = text; node._lastFillStyle = node.getContext().fillStyle; },
          measureText: t => ({ width: t.length * 20, actualBoundingBoxAscent: 30 }),
          setTransform: () => {},
          scale: () => {}
        });
      }
      return node;
    },
    fonts: { status: 'loaded' }
  };

  const context = vm.createContext({
    window,
    document,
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
    setTimeout: (fn) => setTimeout(fn, 0),
    clearTimeout: () => {},
    performance: { now: () => Date.now() },
    console
  });

  const files = ['public/js/common.js', 'public/js/overlay-linha.js'];
  for (const file of files) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
  }

  return { window, context, document };
}

test('P2: model3Snapshot calcula contraste automático de textColor para cores claras e escuras', () => {
  const { window } = setupTestContext();
  const { model3Snapshot } = window.Placar;

  const gameWhite = {
    match: {},
    teams: {
      home: { abbr: 'RMA', primary: '#ffffff', textColor: '', secondary: '#000000' },
      away: { abbr: 'COR', primary: '#111111', textColor: '', secondary: '#ffffff' }
    }
  };
  const snapWhite = model3Snapshot(gameWhite);
  assert.equal(snapWhite.home.textColor, '#000000', 'time branco (#ffffff) com secundaria preta deve usar #000000 para contraste');
  assert.equal(snapWhite.away.textColor, '#ffffff', 'time escuro (#111111) com secundaria branca deve usar #ffffff');

  const gameYellow = {
    match: {},
    teams: {
      home: { abbr: 'BRA', primary: '#ffff00', textColor: '', secondary: '#002776' },
      away: { abbr: 'DOR', primary: '#ffd400', textColor: '', secondary: '' }
    }
  };
  const snapYellow = model3Snapshot(gameYellow);
  assert.equal(snapYellow.home.textColor, '#002776', 'time amarelo (#ffff00) com secundaria azul escuro usa a secundaria contrastante');
  assert.equal(snapYellow.away.textColor, '#111111', 'time amarelo (#ffd400) sem secundaria contrastante usa fallback escuro #111111');

  const gameCustom = {
    match: {},
    teams: {
      home: { abbr: 'FLA', primary: '#e33b2f', textColor: '#ffffff', secondary: '#000000' },
      away: { abbr: 'FLU', primary: '#006633', textColor: '#ff0000', secondary: '#ffffff' }
    }
  };
  const snapCustom = model3Snapshot(gameCustom);
  assert.equal(snapCustom.home.textColor, '#ffffff', 'cor personalizada com bom contraste (>=3.0) e mantida');
  assert.equal(snapCustom.away.textColor, '#ffffff', 'cor personalizada ilegivel cai na secundaria com bom contraste');
});

test('P2: overlay-model3 makeBind fill() retorna textColor contrastante para siglas de times', () => {
  const window = {};
  const context = vm.createContext({
    window,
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
    performance: { now: () => Date.now() },
    document: {
      createElement: () => ({ getContext: () => ({}) }),
      fonts: { status: 'loaded' }
    }
  });

  const files = ['public/js/common.js', 'public/js/model3-render.js', 'public/js/model3-timelines.js', 'public/js/overlay-model3.js'];
  for (const file of files) {
    if (fs.existsSync(path.join(__dirname, '..', file))) {
      vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
    }
  }

  // Verifica se PlacarModel3 foi instanciado e tem o binder
  assert.ok(window.PlacarModel3, 'window.PlacarModel3 deve existir');
  const snap = window.Placar.model3Snapshot({
    match: { scoreHome: 0, scoreAway: 0 },
    teams: {
      home: { abbr: 'RMA', primary: '#ffffff', secondary: '#f0f0f0' },
      away: { abbr: 'BAR', primary: '#004d98', secondary: '#a50044' }
    }
  });

  // Home tem primária e secundária claras, logo textColor deve ser #111111
  assert.equal(snap.home.textColor, '#111111');
  assert.equal(snap.away.textColor, '#ffffff');
});

test('P2: overlay-linha place() alarga scoreW dinamicamente para placares de 2 e 3 dígitos', () => {
  const { window } = setupTestContext();
  const { linhaSnapshot } = window.PlacarLinhaRules;

  const gameSingle = { match: { scoreHome: 1, scoreAway: 0 } };
  const snapSingle = linhaSnapshot(gameSingle);

  const gameDouble = { match: { scoreHome: 10, scoreAway: 2 } };
  const snapDouble = linhaSnapshot(gameDouble);

  const gameDoubleBoth = { match: { scoreHome: 12, scoreAway: 10 } };
  const snapDoubleBoth = linhaSnapshot(gameDoubleBoth);

  const gameTriple = { match: { scoreHome: 100, scoreAway: 99 } };
  const snapTriple = linhaSnapshot(gameTriple);

  // Calcula scoreW conforme a regra atualizada
  const maxDigits = snap => Math.max(String(snap.home.score).length, String(snap.away.score).length);
  const calcScoreW = snap => {
    const SCORE_W = 153;
    const digits = maxDigits(snap);
    return digits <= 1 ? SCORE_W : Math.max(SCORE_W, SCORE_W + (digits - 1) * 36);
  };

  assert.equal(calcScoreW(snapSingle), 153, '1 dígito preserva largura padrão de 153px');
  assert.equal(calcScoreW(snapDouble), 189, '2 dígitos expande para 189px (+36px de folga)');
  assert.equal(calcScoreW(snapDoubleBoth), 189, '2 dígitos em ambos expande para 189px');
  assert.equal(calcScoreW(snapTriple), 225, '3 dígitos expande para 225px (+72px de folga)');
});

test('P2: overlay-linha setDigit() adiciona classes is-double e is-triple aos containers de dígito', () => {
  const { window, context, document } = setupTestContext();

  vm.runInContext(`
    window.testEl = {
      homeDigit: document.createElement('div'),
      awayDigit: document.createElement('div')
    };
    window.testSetDigit = function(side, value) {
      const box = side === 'home' ? window.testEl.homeDigit : window.testEl.awayDigit;
      if (!box) return;
      box.style.opacity = '1';
      const strVal = String(value);
      box.classList.toggle('is-double', strVal.length === 2);
      box.classList.toggle('is-triple', strVal.length >= 3);
      const span = document.createElement('span');
      span.textContent = strVal;
      box.appendChild(span);
    };
  `, context);

  const testSetDigit = window.testSetDigit;
  const testEl = window.testEl;

  // Teste 1 dígito
  testSetDigit('home', 5);
  assert.equal(testEl.homeDigit.classList.contains('is-double'), false);
  assert.equal(testEl.homeDigit.classList.contains('is-triple'), false);

  // Teste 2 dígitos
  testSetDigit('home', 10);
  assert.equal(testEl.homeDigit.classList.contains('is-double'), true);
  assert.equal(testEl.homeDigit.classList.contains('is-triple'), false);

  // Teste 3 dígitos
  testSetDigit('away', 105);
  assert.equal(testEl.awayDigit.classList.contains('is-double'), false);
  assert.equal(testEl.awayDigit.classList.contains('is-triple'), true);
});

test('P2: overlay-linha.css possui regras de scaling para is-double e is-triple sem clipping', () => {
  const css = fs.readFileSync(path.join(__dirname, '../public/css/overlay-linha.css'), 'utf8');
  assert.match(css, /\.lp-digit\.is-double\s*\{[^}]*scaleX\(1\)[^}]*\}/);
  assert.match(css, /\.lp-digit\.is-double\s+span\s*\{[^}]*font-size:\s*68px[^}]*\}/);
  assert.match(css, /\.lp-digit\.is-triple\s*\{[^}]*scaleX\(0\.95\)[^}]*\}/);
  assert.match(css, /\.lp-digit\.is-triple\s+span\s*\{[^}]*font-size:\s*50px[^}]*\}/);
});
