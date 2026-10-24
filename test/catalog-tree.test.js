'use strict';

// Banco em árvore (Parte 2 da simplificação): lugares, times no país, competições no lugar e migração do Banco antigo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-arvore-'));
process.env.PLACAR_DATA_ROOT = dataRoot;
const { normalizeCatalog, migrateState, defaultCatalog, deepMerge } = require('../server');
const plain = value => JSON.parse(JSON.stringify(value));
const backups = () => fs.readdirSync(dataRoot).filter(name => name.startsWith('catalog-antes-da-arvore-'));

test('Banco novo: os 6 continentes no Mundo e nenhum time', () => {
  const catalog = plain(defaultCatalog());
  assert.equal(catalog.version, 2);
  assert.deepEqual(catalog.places.map(place => place.name), ['África', 'América do Norte e Central', 'América do Sul', 'Ásia', 'Europa', 'Oceania']);
  assert.ok(catalog.places.every(place => place.kind === 'continent' && place.parentId === 'world'));
  assert.deepEqual([catalog.teams.length, catalog.competitions.length], [0, 0]);
});

test('normalização: lugares, time no país, competição no lugar e categoria da lista', () => {
  const catalog = plain(normalizeCatalog({
    places: [
      { id: 'sul', kind: 'continent', name: 'América do Sul', parentId: 'qualquer' },
      { id: 'br', kind: 'country', name: 'Brasil', parentId: 'sul' },
      { id: 'perdido', kind: 'country', name: 'Sem continente', parentId: 'nao-existe' }
    ],
    teams: [
      { id: 'fla', name: 'Flamengo', placeId: 'br', category: 'principal' },
      { id: 'bra-f', name: 'Brasil', type: 'national', placeId: 'br', category: 'feminino' },
      { id: 'solto', name: 'Solto', placeId: 'sul', category: 'Feminina' },
      { id: 'boca', name: 'Boca', placeId: 'other' }
    ],
    competitions: [
      { id: 'brasileirao', name: 'Brasileirão', placeId: 'br', participantIds: ['fla', 'boca', 'fantasma'] },
      { id: 'copa-f', name: 'Copa Feminina', placeId: 'world', participantType: 'national', category: 'feminino', participantIds: ['bra-f', 'fla'] },
      { id: 'amistoso', name: 'Amistoso', placeId: 'nao-existe' }
    ],
    players: [{ id: 'p1', name: 'Arrascaeta', nationalityCountryId: 'br' }, { id: 'p2', name: 'X', nationalityCountryId: 'sul' }]
  }));
  const place = id => catalog.places.find(item => item.id === id);
  assert.equal(place('sul').parentId, 'world');
  assert.equal(place('br').parentId, 'sul');
  assert.equal(place('perdido').parentId, '', 'país sem continente fica sem pai');
  const team = id => catalog.teams.find(item => item.id === id);
  assert.deepEqual([team('fla').placeId, team('solto').placeId, team('boca').placeId], ['br', 'other', 'other'], 'time só mora em país (ou Outros)');
  assert.deepEqual([team('bra-f').category, team('solto').category], ['feminino', 'principal'], 'categoria fora da lista vira principal');
  assert.equal('countryId' in team('fla'), false);
  const competition = id => catalog.competitions.find(item => item.id === id);
  assert.deepEqual(competition('brasileirao').participantIds, ['fla', 'boca'], 'time de outro lugar continua; inexistente sai');
  assert.deepEqual(competition('copa-f').participantIds, ['bra-f'], 'competição de seleções só aceita seleções');
  assert.deepEqual([competition('copa-f').placeId, competition('copa-f').category, competition('amistoso').placeId], ['world', 'feminino', 'other']);
  assert.equal('guestIds' in competition('brasileirao') || 'organizerId' in competition('brasileirao'), false);
  assert.deepEqual(catalog.players.map(item => item.nationalityCountryId), ['br', ''], 'nacionalidade só aponta para país');
});

const oldState = () => ({
  match: {}, teams: {}, visual: {},
  catalog: { version: 1, continents: [{ id: 'sa', name: 'América do Sul' }], countries: [{ id: 'br', name: 'Brasil', continentId: 'sa' }], teams: [{ id: 'fla', name: 'Flamengo', countryId: 'br' }], competitions: [], players: [], coaches: [] }
});

test('migração: Banco antigo vai para o backup e o novo começa vazio; segunda carga não cria outro backup', () => {
  const value = oldState();
  migrateState(value);
  assert.equal(value.catalog.version, 2);
  assert.equal(value.catalog.teams.length, 0);
  assert.equal(value.catalog.places.length, 6);
  const files = backups();
  assert.equal(files.length, 1);
  const saved = JSON.parse(fs.readFileSync(path.join(dataRoot, files[0]), 'utf8'));
  assert.equal(saved.teams[0].name, 'Flamengo', 'backup tem o Banco antigo');
  migrateState(value);
  assert.equal(backups().length, 1, 'já migrado: não grava de novo');
});

test('migração: patch com o formato antigo não apaga o Banco novo; Banco antigo vazio não gera backup', () => {
  const value = { match: {}, teams: {}, visual: {}, catalog: normalizeCatalog({ places: [{ id: 'br', kind: 'country', name: 'Brasil', parentId: 'continent_america_sul' }, ...defaultCatalog().places], teams: [{ id: 'fla', name: 'Flamengo', placeId: 'br' }] }) };
  migrateState(value);
  deepMerge(value, { catalog: { version: 1, continents: [], countries: [], teams: [{ id: 'fla', name: 'Flamengo', placeId: 'br', countryId: 'x' }] } });
  migrateState(value);
  assert.equal(value.catalog.teams[0].placeId, 'br');
  assert.ok(value.catalog.places.some(place => place.id === 'br'));
  const before = backups().length;
  const empty = { match: {}, teams: {}, visual: {}, catalog: { version: 1, continents: [], teams: [] } };
  migrateState(empty);
  assert.equal(backups().length, before, 'nada para guardar');
  assert.equal(empty.catalog.places.length, 6);
});
