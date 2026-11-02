'use strict';

// GC de nome e GC de entrevista com até 3 pessoas: posição automática (1 = esquerda; 2 = esquerda e direita;
// 3 = esquerda, centro e direita) ou escolhida (também para uma pessoa só, como centralizado).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'tv-texts.js'), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Map }));
const rules = window.PlacarTvTextsRules;
const plain = value => JSON.parse(JSON.stringify(value));

test('gcSlots: automática por quantidade; escolhida fica; automática ocupa o que sobra', () => {
  assert.deepEqual(plain(rules.gcSlots(['auto'])), ['left']);
  assert.deepEqual(plain(rules.gcSlots(['auto', 'auto'])), ['left', 'right']);
  assert.deepEqual(plain(rules.gcSlots(['auto', 'auto', 'auto'])), ['left', 'center', 'right']);
  assert.deepEqual(plain(rules.gcSlots(['center'])), ['center']);
  assert.deepEqual(plain(rules.gcSlots(['right', 'auto'])), ['right', 'left']);
  assert.deepEqual(plain(rules.gcSlots(['auto', 'left', 'auto'])), ['center', 'left', 'right']);
});

test('gcShift: esquerda fica; direita espelha a margem; centro no meio da tela', () => {
  assert.equal(rules.gcShift('left', 172, 700), 0);
  assert.equal(rules.gcShift('right', 172, 700), 1920 - 172 - 700);
  assert.equal(rules.gcShift('center', 172, 700), 960 - (172 + 700) / 2);
});

test('gcBoxMax: a caixa encolhe para caberem lado a lado', () => {
  assert.equal(rules.gcBoxMax(1, 172, 224, 1200), 1200);
  const two = rules.gcBoxMax(2, 172, 224, 1200);
  const three = rules.gcBoxMax(3, 172, 224, 1200);
  assert.ok(2 * (two + 52) + 40 <= 1920 - 2 * 172, String(two));
  assert.ok(3 * (three + 52) + 2 * 40 <= 1920 - 2 * 172, String(three));
});

test('snapshots: até 3 pessoas (sem nome ficam de fora); pedido antigo vira uma pessoa', () => {
  const game = { teams: { home: { crest: 'casa.png', abbr: 'TEN' }, away: { crest: 'fora.png', abbr: 'AND' } } };
  const many = rules.interviewSnapshot({ people: [
    { name: 'Dani Martín', role: 'Goleiro', side: 'home' },
    { name: '', role: 'x' },
    { name: 'Carles Manso', role: 'Técnico', side: 'away', position: 'center' },
    { name: 'C', side: 'home' }, { name: 'D', side: 'home' }
  ] }, game);
  assert.deepEqual(plain(many.people.map(p => [p.name, p.role, p.crest, p.position])), [
    ['DANI MARTÍN', 'GOLEIRO', 'casa.png', 'auto'], ['CARLES MANSO', 'TÉCNICO', 'fora.png', 'center'], ['C', '', 'casa.png', 'auto']
  ]);
  assert.equal(many.name, 'DANI MARTÍN');
  // O servidor manda "people: []" no pedido antigo: vale a pessoa dos campos de sempre.
  assert.equal(rules.nameSnapshot({ name: 'Ana Ribeiro', line: 'Repórter', people: [] }).name, 'ANA RIBEIRO');
  const old = rules.interviewSnapshot({ name: 'Sosa', role: 'Meia', side: 'away', position: 'right', people: [] }, game);
  assert.deepEqual(plain(old.people.map(p => [p.name, p.abbr, p.position])), [['SOSA', 'AND', 'right']]);
  const names = rules.nameSnapshot({ people: [{ name: 'Ana', line: 'Repórter' }, { name: 'Bia', line: 'Comentarista', position: 'right' }] });
  assert.deepEqual(plain(names.people.map(p => [p.name, p.line, p.position])), [['ANA', 'REPÓRTER', 'auto'], ['BIA', 'COMENTARISTA', 'right']]);
  assert.equal(names.name, 'ANA');
});
