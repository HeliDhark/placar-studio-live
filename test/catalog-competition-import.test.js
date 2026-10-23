'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');

function loadCatalogApply() {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  }
  return window.PlacarCatalogApply;
}

test('integrateCompetitionImport: cadastra novos clubes, vincula ao país do escopo PES e preenche tabela', () => {
  const apply = loadCatalogApply();
  assert.ok(typeof apply.integrateCompetitionImport === 'function', 'Função integrateCompetitionImport deve existir');

  const catalog = {
    continents: [{ id: 'cont_sa', name: 'América do Sul' }],
    organizations: [{ id: 'org_conmebol', name: 'CONMEBOL', continentId: 'cont_sa' }],
    countries: [{ id: 'country_bra', name: 'Brasil', continentId: 'cont_sa', confederationIds: ['org_conmebol'] }],
    federations: [{ id: 'fed_cbf', name: 'CBF', countryId: 'country_bra' }],
    teams: [
      // Flamengo já existe no catálogo
      { id: 'team_fla', name: 'Flamengo', abbr: 'FLA', type: 'club', countryId: 'country_bra', crest: '/fla.png', externalId: '4jcj2zMd', playerIds: ['p1'] }
    ],
    players: [{ id: 'p1', name: 'Arrascaeta', memberships: [{ teamId: 'team_fla' }] }],
    competitions: []
  };

  const importedData = {
    name: 'Brasileirão Betano 2026',
    country: 'Brasil',
    logo: '/brasileirao.png',
    sourceUrl: 'https://flashscore.com.br/futebol/brasil/brasileirao-betano/classificacao/',
    hasGroups: false,
    groups: [],
    tables: {
      main: [
        { position: 1, name: 'Botafogo', externalId: 'x7Lp79dF', crest: '/bota.png', j: 10, w: 7, d: 2, l: 1, gf: 20, ga: 8, sg: 12, pts: 23, zone: 'Libertadores' },
        { position: 2, name: 'Flamengo', externalId: '4jcj2zMd', crest: '/fla.png', j: 10, w: 6, d: 3, l: 1, gf: 18, ga: 9, sg: 9, pts: 21, zone: 'Libertadores' },
        { position: 3, name: 'Palmeiras', externalId: 'r1Zg9gJk', crest: '/pal.png', j: 10, w: 6, d: 2, l: 2, gf: 17, ga: 10, sg: 7, pts: 20, zone: 'Libertadores' }
      ]
    }
  };

  const result = apply.integrateCompetitionImport(catalog, importedData);

  // 1. Confirma que Flamengo não foi duplicado
  const flamengos = catalog.teams.filter(t => t.name === 'Flamengo');
  assert.equal(flamengos.length, 1, 'Flamengo não deve ser duplicado');
  assert.equal(flamengos[0].id, 'team_fla');
  assert.deepEqual(flamengos[0].playerIds, ['p1'], 'Elenco original do Flamengo deve ser preservado');

  // 2. Confirma que Botafogo e Palmeiras foram criados com o escopo do Brasil/CBF
  const botafogo = catalog.teams.find(t => t.externalId === 'x7Lp79dF');
  assert.ok(botafogo, 'Botafogo deve ter sido criado');
  assert.equal(botafogo.name, 'Botafogo');
  assert.equal(botafogo.countryId, 'country_bra', 'Botafogo deve estar vinculado ao Brasil');
  assert.equal(botafogo.federationId, 'fed_cbf', 'Botafogo deve estar vinculado à CBF');
  assert.equal(botafogo.crest, '/bota.png');

  const palmeiras = catalog.teams.find(t => t.externalId === 'r1Zg9gJk');
  assert.ok(palmeiras, 'Palmeiras deve ter sido criado');
  assert.equal(palmeiras.countryId, 'country_bra');

  // 3. Confirma dados da competição e participantes
  const comp = result.competition;
  assert.equal(comp.name, 'Brasileirão Betano 2026');
  assert.equal(comp.organizerType, 'country');
  assert.equal(comp.organizerId, 'country_bra');
  assert.equal(comp.participantType, 'club');
  assert.equal(comp.participantIds.length, 3);
  assert.ok(comp.participantIds.includes('team_fla'));
  assert.ok(comp.participantIds.includes(botafogo.id));
  assert.ok(comp.participantIds.includes(palmeiras.id));

  // 4. Confirma preenchimento da tabela de classificação
  const plain = val => JSON.parse(JSON.stringify(val));
  assert.ok(comp.standings.main, 'Tabela principal deve existir');
  assert.equal(comp.standings.main.length, 3);
  assert.deepEqual(plain(comp.standings.main[0]), {
    teamId: botafogo.id,
    w: 7,
    d: 2,
    l: 1,
    gf: 20,
    ga: 8
  });
  assert.deepEqual(plain(comp.standings.main[1]), {
    teamId: 'team_fla',
    w: 6,
    d: 3,
    l: 1,
    gf: 18,
    ga: 9
  });
});
