'use strict';

// Estádio e cidade dos times (SofaScore → Banco): cidade com o estado no Brasil, sem apagar o que foi digitado.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load() {
  const window = { PlacarRules: { normalizeName: s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim() } };
  const context = vm.createContext({ window, console });
  for (const file of ['sofascore-import.js', 'catalog-apply.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', file), 'utf8'), context);
  return window;
}

test('estádios: cidade do Brasil ganha o estado e o acento; de fora fica como veio', () => {
  const A = load().PlacarCatalogApply;
  assert.equal(A.cityWithState('Sao Paulo', 'Brazil'), 'São Paulo - SP');
  assert.equal(A.cityWithState('Belo Horizonte', ''), 'Belo Horizonte - MG');
  assert.equal(A.cityWithState('London', 'England'), 'London');
  assert.equal(A.cityWithState('Rio de Janeiro - RJ', 'Brazil'), 'Rio de Janeiro - RJ');
});

test('estádios: preenche só o que está vazio', () => {
  const A = load().PlacarCatalogApply;
  const catalog = { teams: [{ id: 'a', externalIds: { sofascore: '1' } }, { id: 'b', externalIds: { sofascore: '2' }, city: 'Minha cidade', stadium: 'Meu estádio' }] };
  const { catalog: next, changed } = A.applyVenues(catalog, [{ id: '1', stadium: 'Nubank Parque', city: 'Sao Paulo', country: 'Brazil' }, { id: '2', stadium: 'Maracanã', city: 'Rio de Janeiro', country: 'Brazil' }]);
  assert.equal(changed, 1);
  assert.deepEqual([next.teams[0].stadium, next.teams[0].city], ['Nubank Parque', 'São Paulo - SP']);
  assert.deepEqual([next.teams[1].stadium, next.teams[1].city], ['Meu estádio', 'Minha cidade']);
});

test('estádios: o time importado do SofaScore traz o local', () => {
  const window = load();
  const team = window.PlacarSofaScoreImport.normalizeTeam({ team: { id: 1963, name: 'Palmeiras', venue: { stadium: { name: 'Nubank Parque' }, city: { name: 'Sao Paulo' }, country: { name: 'Brazil' } } } });
  assert.deepEqual({ ...team.venue }, { stadium: 'Nubank Parque', city: 'Sao Paulo', country: 'Brazil' });
});
