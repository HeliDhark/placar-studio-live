'use strict';

// Regras do Banco em árvore (sem DOM): filhos, caminho, times que uma competição do lugar pode escolher, exclusão.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map });
for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js']) {
  vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
}
const apply = window.PlacarCatalogApply;
const ids = list => JSON.parse(JSON.stringify(list)).map(item => item.id);

function catalog() {
  return {
    places: [
      { id: 'sul', kind: 'continent', name: 'América do Sul', parentId: 'world' },
      { id: 'europa', kind: 'continent', name: 'Europa', parentId: 'world' },
      { id: 'br', kind: 'country', name: 'Brasil', parentId: 'sul' },
      { id: 'ar', kind: 'country', name: 'Argentina', parentId: 'sul' },
      { id: 'es', kind: 'country', name: 'Espanha', parentId: 'europa' }
    ],
    teams: [
      { id: 'fla', name: 'Flamengo', type: 'club', placeId: 'br', category: 'principal' },
      { id: 'boca', name: 'Boca Juniors', type: 'club', placeId: 'ar', category: 'principal' },
      { id: 'rma', name: 'Real Madrid', type: 'club', placeId: 'es', category: 'principal' },
      { id: 'sel-br', name: 'Brasil', type: 'national', placeId: 'br', category: 'principal' },
      { id: 'sel-br-f', name: 'Brasil Feminino', type: 'national', placeId: 'br', category: 'feminino' },
      { id: 'sel-es-f', name: 'Espanha Feminino', type: 'national', placeId: 'es', category: 'feminino' },
      { id: 'avulso', name: 'Avulso FC', type: 'club', placeId: 'other', category: 'principal' }
    ],
    competitions: [
      { id: 'brasileirao', name: 'Brasileirão', placeId: 'br' },
      { id: 'copa-br', name: 'Copa do Brasil', placeId: 'br' },
      { id: 'liberta', name: 'Libertadores', placeId: 'sul' }
    ]
  };
}

test('árvore: continentes no Mundo, países no continente (em ordem de nome) e caminho até o lugar', () => {
  const data = catalog();
  assert.deepEqual(ids(apply.placeChildren(data, 'world')), ['sul', 'europa']);
  assert.deepEqual(ids(apply.placeChildren(data, 'sul')), ['ar', 'br'], 'Argentina antes de Brasil');
  assert.deepEqual(JSON.parse(JSON.stringify(apply.placePath(data, 'br'))).map(item => item.name), ['Mundo', 'América do Sul', 'Brasil']);
  assert.equal(apply.findPlace(data, 'other').name, 'Outros');
});

test('times de um lugar: país, continente, Mundo (seleções por categoria), Outros e times de outros lugares', () => {
  const data = catalog();
  assert.deepEqual(ids(apply.teamsForPlace(data, 'br', { participantType: 'club' })), ['fla']);
  assert.deepEqual(ids(apply.teamsForPlace(data, 'sul', { participantType: 'club' })), ['boca', 'fla'], 'Libertadores: times dos países da América do Sul');
  assert.deepEqual(ids(apply.teamsForPlace(data, 'world', { participantType: 'national', category: 'feminino' })), ['sel-br-f', 'sel-es-f'], 'Copa feminina: só seleções femininas');
  assert.deepEqual(ids(apply.teamsForPlace(data, 'other', { participantType: 'club' })), ['avulso', 'boca', 'fla', 'rma'], 'Outros: qualquer lugar');
  assert.deepEqual(ids(apply.teamsForPlace(data, 'br', { participantType: 'club', outside: true })), ['avulso', 'boca', 'fla', 'rma'], 'avançado: times de outros lugares');
});

test('competições do lugar e exclusão só de lugar vazio', () => {
  const data = catalog();
  assert.deepEqual(ids(apply.competitionsForPlace(data, 'br')), ['brasileirao', 'copa-br']);
  assert.deepEqual(JSON.parse(JSON.stringify(apply.placeUsage(data, 'br'))), { children: 0, teams: 3, competitions: 2 });
  assert.deepEqual(JSON.parse(JSON.stringify(apply.placeUsage(data, 'sul'))), { children: 2, teams: 0, competitions: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(apply.placeUsage(data, 'europa'))), { children: 1, teams: 0, competitions: 0 });
});

test('times que faltam (Ao vivo) nascem no país da competição; competição fora de país manda para Outros', () => {
  const data = catalog();
  const unknown = [{ externalId: '1954', name: 'Cruzeiro', abbr: 'CRU', colors: { primary: '#0033cc', secondary: '#0033cc', text: '#ffffff' } }];
  const next = apply.teamsFromRoundFeed(data, 'brasileirao', unknown);
  assert.equal(next.teams.find(team => team.name === 'Cruzeiro').placeId, 'br');
  const other = apply.teamsFromRoundFeed(data, 'liberta', [{ externalId: '1', name: 'Nacional', abbr: 'NAC' }]);
  assert.equal(other.teams.find(team => team.name === 'Nacional').placeId, 'other');
});
