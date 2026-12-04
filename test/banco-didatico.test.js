'use strict';

// Banco didático: selos do time no cartão do lugar (catalog-team-view.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load() {
  const window = {
    // O placar troca a cor do texto quando ela não dá leitura; aqui basta simular essa troca.
    Placar: { teamContrastColor: (primary, text) => (primary === text ? '#111111' : text) },
    PlacarCatalogApply: {
      rosterForTeam: (catalog, team) => catalog.players.filter(player => (team.playerIds || []).includes(player.id)),
      coachesForTeam: (catalog, team) => catalog.coaches.filter(coach => (team.coachIds || []).includes(coach.id))
    }
  };
  const context = vm.createContext({ window, document: {}, console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'catalog-team-view.js'), 'utf8'), context);
  return window.PlacarTeamView;
}

const catalog = { players: [{ id: 'p1' }, { id: 'p2' }], coaches: [{ id: 'c1' }] };

test('banco didático: time completo fica Pronto', () => {
  const view = load();
  const state = view.status(catalog, { id: 'fla', crest: 'x.png', primary: '#ff0000', textColor: '#000000', playerIds: ['p1', 'p2'], coachIds: ['c1'] });
  assert.equal(state.ready, true);
  assert.deepEqual([...state.missing], []);
  assert.equal(state.roster, 2);
});

test('banco didático: sem escudo, elenco e técnico aparecem como faltando', () => {
  const view = load();
  const state = view.status(catalog, { id: 'jac', primary: '#890009', textColor: '#ffffff' });
  assert.equal(state.ready, false);
  assert.deepEqual([...state.missing], ['Sem escudo', 'Sem elenco', 'Sem técnico']);
});

test('banco didático: seleção com bandeira em escudo não pede escudo', () => {
  const view = load();
  const state = view.status(catalog, { id: 'bra', type: 'national', primary: '#ffcc00', textColor: '#003399', playerIds: ['p1'], coachIds: ['c1'] });
  assert.equal(state.ready, true);
});

test('banco didático: texto ilegível é só aviso (o placar troca sozinho), não deixa o time incompleto', () => {
  const view = load();
  const state = view.status(catalog, { id: 'san', crest: 's.png', primary: '#ffffff', textColor: '#ffffff', playerIds: ['p1'], coachIds: ['c1'] });
  assert.equal(state.ready, true);
  assert.deepEqual([...state.info], ['Texto ajustado sozinho']);
  assert.equal(state.text, '#111111');
});
