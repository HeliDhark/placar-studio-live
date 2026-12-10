'use strict';

// Modelo de placar único (10/12/2026): um modelo para todas as cenas, plano B e tema do painel seguindo o modelo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const B = require('../public/js/board-model');
const plain = value => JSON.parse(JSON.stringify(value));
const scene = (id, template, enabled = true) => ({ id, name: id, modules: { scoreboard: { enabled, template } } });
const state = (visual = {}, items = [scene('v1', 'soma'), scene('v2', 'sportv')]) => ({ visual, visuals: { items } });

test('modelos: os cinco, nomes, temas e limpeza', () => {
  assert.deepEqual(B.MODELS.map(item => item.id), ['tv', 'sportv', 'geometrico', 'soma', 'linha']);
  assert.deepEqual(B.MODELS.map(item => item.label), ['TV Globo', 'SporTV', 'Geométrico', 'Soma', 'Linha']);
  assert.deepEqual(['tv', 'sportv', 'geometrico', 'soma', 'linha'].map(B.themeOf), ['globo', 'sportv', 'padrao', 'padrao', 'padrao']);
  assert.equal(B.cleanModel('soma'), 'soma');
  assert.equal(B.cleanModel('brasileirao'), '');
});

test('estado antigo sem modelo guardado: começa igual à primeira cena com placar ligado (nada muda no ar)', () => {
  assert.equal(B.defaultModel(state()), 'soma');
  assert.equal(B.defaultModel(state({}, [scene('v1', 'linha', false), scene('v2', 'geometrico')])), 'geometrico');
  assert.equal(B.defaultModel(state({}, [])), 'tv');
  assert.equal(B.boardModel(state({ boardModel: 'sportv' })), 'sportv');
  assert.equal(B.boardModel(state({ boardModel: 'xx' })), 'soma');
});

test('plano B limpo: só modelos válidos, sem repetir e sem o modelo no ar', () => {
  assert.deepEqual(plain(B.cleanFallback(['soma', 'sportv', 'soma', 'xx', 'tv'], 'tv')), ['soma', 'sportv']);
  assert.deepEqual(plain(B.cleanFallback('nada', 'tv')), []);
});

test('o que cada modelo tem (até a tabela completa) e de onde vem a arte', () => {
  assert.equal(B.modelHas('soma', 'tableShow'), true);
  assert.equal(B.modelHas('soma', 'rankingShow'), false);
  assert.equal(B.modelHas('sportv', 'rankingShow'), true);
  assert.equal(B.modelHas('geometrico', 'splitShow'), false);
  assert.equal(B.modelHas('tv', 'vinhetaShow', 'globoTwo'), true);
  assert.equal(B.modelHas('sportv', 'vinhetaShow', 'globoOne'), false);
  assert.equal(B.modelHas('sportv', 'vinhetaShow', 'halftime'), true);
  assert.equal(B.modelHas('tv', 'vinhetaShow', 'highlights'), false);
  const soma = state({ boardModel: 'soma', boardFallback: ['geometrico', 'sportv'] });
  assert.deepEqual(plain(B.resolveArt(soma, 'tableShow')), { model: 'soma', via: false });
  assert.deepEqual(plain(B.resolveArt(soma, 'rankingShow')), { model: 'sportv', via: true });
  assert.equal(B.resolveArt(state({ boardModel: 'soma' }), 'rankingShow'), null, 'sem plano B: não aparece');
  assert.equal(B.resolveArt(state({ boardModel: 'soma', boardFallback: ['geometrico'] }), 'rankingShow'), null, 'nenhum da lista tem');
});

test('plano B no ar: cada modelo da lista só recebe o que o modelo no ar não tem e nenhum anterior cobre', () => {
  const plan = plain(B.fallbackPlan(state({ boardModel: 'soma', boardFallback: ['tv', 'sportv'] })));
  assert.deepEqual(plan, [{ model: 'tv', keys: ['vinhetaShow:globoOne', 'vinhetaShow:globoTwo'] }, { model: 'sportv', keys: ['rankingShow', 'splitShow', 'vinhetaShow:highlights', 'vinhetaShow:halftime', 'vinhetaShow:premiere', 'vinhetaShow:institutional', 'vinhetaShow:custom'] }]);
  assert.deepEqual(plain(B.fallbackPlan(state({ boardModel: 'sportv', boardFallback: ['tv'] }))), [{ model: 'tv', keys: ['vinhetaShow:globoOne', 'vinhetaShow:globoTwo'] }]);
  assert.deepEqual(plain(B.fallbackPlan(state({ boardModel: 'soma' }))), []);
});

test('toda cena desenha com o modelo no ar; o modelo antigo fica guardado; links com tema próprio não mudam', () => {
  const raw = state({ boardModel: 'linha' });
  raw.artLinks = [{ id: 'l1', theme: 'sportv', so: ['tabelas'] }];
  const view = B.withBoardModel(raw);
  assert.deepEqual(view.visuals.items.map(item => item.modules.scoreboard.template), ['linha', 'linha']);
  assert.deepEqual(raw.visuals.items.map(item => item.modules.scoreboard.template), ['soma', 'sportv'], 'o original não muda');
  assert.equal(view.artLinks[0].theme, 'sportv');
});

test('servidor guarda o modelo e o plano B limpos', () => {
  const server = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  assert.match(server, /value\.visual\.boardModel = BoardModel\.cleanModel\(value\.visual\.boardModel\) \|\| BoardModel\.defaultModel\(value\)/);
  assert.match(server, /value\.visual\.boardFallback = BoardModel\.cleanFallback\(value\.visual\.boardFallback, value\.visual\.boardModel\)/);
});
