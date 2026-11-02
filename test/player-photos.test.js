'use strict';

// Fotos dos jogadores e do técnico pelo SofaScore: o endereço sai do ID (proxy de imagens, como o escudo).
// Na importação e no botão "Buscar fotos"; foto já posta à mão nunca é trocada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, encodeURIComponent });
for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js']) {
  vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
}
const apply = window.PlacarCatalogApply;
const proxy = (kind, id) => `/api/image-proxy?url=${encodeURIComponent(`https://img.sofascore.com/api/v1/${kind}/${id}/image`)}`;

test('endereço da foto do SofaScore pelo proxy', () => {
  assert.equal(apply.sofaPhoto('player', '840219'), proxy('player', '840219'));
  assert.equal(apply.sofaPhoto('manager', '77'), proxy('manager', '77'));
  assert.equal(apply.sofaPhoto('player', ''), '');
});

test('importar time: jogadores e técnico novos já vêm com foto; foto posta à mão fica', () => {
  const catalog = {
    places: [{ id: 'br', kind: 'country', name: 'Brasil', parentId: 'sul' }],
    teams: [{ id: 'cap', name: 'Athletico', placeId: 'br', externalId: '1967', externalIds: { sofascore: '1967' }, playerIds: ['m'], defaultStarterIds: [], coachIds: [] }],
    players: [{ id: 'm', name: 'Manual', number: '7', photo: '/media/manual.png', externalId: '5', sourceProvider: 'sofascore', memberships: [{ teamId: 'cap', number: '7', position: 'MF', photo: '' }] }],
    coaches: [], competitions: []
  };
  const data = { externalId: '1967', name: 'Athletico', players: [{ externalId: '1', name: 'Ana', number: '9' }, { externalId: '5', name: 'Manual', number: '7' }], coach: { externalId: '77', name: 'Técnico' } };
  const { catalog: next } = apply.importTeam(catalog, data, 'br');
  assert.equal(next.players.find(player => player.name === 'Ana').photo, proxy('player', '1'));
  assert.equal(next.players.find(player => player.id === 'm').photo, '/media/manual.png');
  assert.equal(next.coaches.find(coach => coach.name === 'Técnico').photo, proxy('manager', '77'));
});

test('buscar fotos num time já salvo: preenche quem tem ID do SofaScore e está sem foto', () => {
  const catalog = {
    places: [],
    teams: [{ id: 'cap', name: 'Athletico', playerIds: ['a', 'b', 'c'], coachIds: ['t'] }, { id: 'out', name: 'Outro', playerIds: ['d'], coachIds: [] }],
    players: [
      { id: 'a', name: 'Ana', photo: '', externalId: '1', sourceProvider: 'sofascore', memberships: [{ teamId: 'cap', number: '9', photo: '' }] },
      { id: 'b', name: 'Bia', photo: '/media/b.png', externalId: '2', sourceProvider: 'sofascore', memberships: [{ teamId: 'cap', number: '8', photo: '' }] },
      { id: 'c', name: 'Cadu', photo: '', externalId: '', sourceProvider: '', memberships: [{ teamId: 'cap', number: '7', photo: '' }] },
      { id: 'd', name: 'Davi', photo: '', externalId: '4', sourceProvider: 'sofascore', memberships: [{ teamId: 'out', number: '1', photo: '' }] }
    ],
    coaches: [{ id: 't', name: 'Técnico', photo: '', externalId: '77', sourceProvider: 'sofascore', teamIds: ['cap'] }],
    competitions: []
  };
  const { catalog: next, count } = apply.fillSofaPhotos(catalog, 'cap');
  assert.equal(count, 2);
  const photo = id => next.players.find(player => player.id === id).photo;
  assert.equal(photo('a'), proxy('player', '1'));
  assert.equal(photo('b'), '/media/b.png');
  assert.equal(photo('c'), '');
  assert.equal(photo('d'), '', 'jogador de outro time não muda');
  assert.equal(next.coaches[0].photo, proxy('manager', '77'));
  assert.equal(catalog.players[0].photo, '', 'não mexe no Banco original');
  assert.equal(apply.fillSofaPhotos(next, 'cap').count, 0, 'segunda vez não acha nada');
});
