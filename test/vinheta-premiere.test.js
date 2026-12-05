'use strict';

// Vinheta Institucional Premiere 2026: título, trem de quadrados e duração medidos no ar (01/12, 27:33).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function rules() {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'sportv-premiere.js'), 'utf8'), vm.createContext({ window }));
  return window.PlacarPremiereVinhetaRules;
}

test('vinheta Premiere: título do ano, palavra gigante e 3,75 s', () => {
  const R = rules();
  const view = R.premiereView({}, 2026);
  assert.deepEqual([view.title, view.giant, view.total], ['Brasileirão 2026', 'Brasileirão', 3750]);
  assert.equal(R.premiereView({ text: 'Copa do Brasil 2026' }, 2026).giant, 'Copa');
});

test('vinheta Premiere: o trem ciano, azul-marinho e roxo anda uma coluna por passo', () => {
  const R = rules();
  const { cyan, navy, violet, blue } = R.C;
  assert.deepEqual(R.trainAt(960), [cyan, blue, blue]);
  assert.deepEqual(R.trainAt(1300), [violet, navy, cyan]);
  assert.deepEqual(R.trainAt(1630), [blue, blue, violet]);
});
