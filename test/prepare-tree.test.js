'use strict';

// Escolha em árvore no Preparar: lugares do Banco, competições do lugar com os times, e o lugar onde a árvore abre.
const test = require('node:test');
const assert = require('node:assert/strict');

global.window = {};
require('../public/js/common.js');
require('../public/js/control-rules.js');
require('../public/js/catalog-apply.js');
require('../public/js/prepare-tree.js');
const T = window.PlacarPrepareTree;

const catalog = {
  places: [
    { id: 'sul', kind: 'continent', name: 'América do Sul', parentId: 'world' },
    { id: 'br', kind: 'country', name: 'Brasil', parentId: 'sul' },
    { id: 'ar', kind: 'country', name: 'Argentina', parentId: 'sul' }
  ],
  teams: [
    { id: 'fla', name: 'Flamengo', placeId: 'br' },
    { id: 'pal', name: 'Palmeiras', placeId: 'br' },
    { id: 'cea', name: 'Ceará', placeId: 'br' },
    { id: 'boca', name: 'Boca Juniors', placeId: 'ar' },
    { id: 'solto', name: 'Time Solto', placeId: 'other' }
  ],
  competitions: [
    { id: 'serie-a', name: 'Brasileirão', placeId: 'br', participantIds: ['pal', 'fla', 'fantasma'] },
    { id: 'copa', name: 'Copa do Brasil', placeId: 'br', participantIds: ['fla'] },
    { id: 'liberta', name: 'Libertadores', placeId: 'sul', participantIds: ['fla', 'boca'] }
  ]
};

test('grupos do lugar: competições com os times (por nome) e os times que não estão em nenhuma', () => {
  const groups = T.teamGroups(catalog, 'br');
  assert.deepEqual(groups.map(group => [group.id, group.name, group.teams.map(team => team.id)]), [
    ['serie-a', 'Brasileirão', ['fla', 'pal']],
    ['copa', 'Copa do Brasil', ['fla']],
    ['', 'Times sem competição', ['cea']]
  ]);
  assert.deepEqual(T.teamGroups(catalog, 'sul').map(group => [group.id, group.teams.map(team => team.id)]), [['liberta', ['boca', 'fla']]], 'continente: times de qualquer país na competição dele');
  assert.deepEqual(T.teamGroups(catalog, 'other').map(group => group.teams.map(team => team.id)), [['solto']]);
  assert.deepEqual(T.teamGroups(catalog, 'world'), [], 'lugar vazio: nenhum grupo');
});

test('a árvore abre no lugar do time ou da competição deste jogo (sem escolha: o lugar com mais)', () => {
  assert.equal(T.startPlace(catalog, 'team', 'boca'), 'ar');
  assert.equal(T.startPlace(catalog, 'competition', 'liberta'), 'sul');
  assert.equal(T.startPlace(catalog, 'team', ''), 'br', 'sem escolha: o país com mais times');
  assert.equal(T.startPlace(catalog, 'team', 'apagado'), 'br');
  assert.equal(T.startPlace(catalog, 'competition', ''), 'br', 'sem escolha: o lugar com mais competições');
  assert.equal(T.startPlace({ places: [], teams: [], competitions: [] }, 'team', ''), 'world', 'Banco vazio: Mundo');
});

test('linhas da árvore: países só no continente do caminho, como no Banco', () => {
  assert.deepEqual(T.treeRows(catalog, 'br').map(row => [row.id, row.depth]), [['world', 0], ['sul', 1], ['ar', 2], ['br', 2], ['other', 0]]);
  assert.deepEqual(T.treeRows(catalog, 'world').map(row => row.id), ['world', 'sul', 'other']);
});
