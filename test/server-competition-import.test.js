'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
  normalizeFlashscoreCompetitionUrl,
  sanitizeCompetitionImport
} = require('../server');

test('normalizeFlashscoreCompetitionUrl: normaliza links válidos do Flashscore', () => {
  assert.equal(
    normalizeFlashscoreCompetitionUrl('https://www.flashscore.com.br/futebol/brasil/brasileirao-betano/classificacao/'),
    'https://www.flashscore.com.br/futebol/brasil/brasileirao-betano/classificacao/'
  );
  assert.equal(
    normalizeFlashscoreCompetitionUrl('https://www.flashscore.com/football/brazil/serie-a/standings/'),
    'https://www.flashscore.com.br/football/brazil/serie-a/standings/'
  );
  assert.equal(
    normalizeFlashscoreCompetitionUrl('https://www.flashscore.es/futbol/espana/laliga/'),
    'https://www.flashscore.com.br/futbol/espana/laliga/classificacao/'
  );
  // Rejeita links inválidos ou de outro domínio
  assert.equal(normalizeFlashscoreCompetitionUrl('https://globoesporte.globo.com/tabela'), '');
  assert.equal(normalizeFlashscoreCompetitionUrl(''), '');
  assert.equal(normalizeFlashscoreCompetitionUrl(null), '');
});

test('sanitizeCompetitionImport: sanitiza e valida payload de campeonato', () => {
  const raw = {
    name: '  Brasileirão Betano 2026  ',
    country: ' Brasil ',
    logo: 'https://static.flashscore.com/logo.png',
    hasGroups: false,
    groups: [],
    tables: {
      main: [
        { position: 1, name: 'Palmeiras', externalId: 'r1Zg9gJk', crest: '/pal.png', j: 10, w: 7, d: 2, l: 1, gf: 20, ga: 8, sg: 12, pts: 23, zone: 'Libertadores' },
        { position: 2, name: 'Fluminense', externalId: 'EV9L3kU4', crest: '/flu.png', j: 10, w: 6, d: 3, l: 1, gf: 18, ga: 9, sg: 9, pts: 21, zone: 'Libertadores' }
      ]
    }
  };

  const sanitized = sanitizeCompetitionImport(raw, 'https://flashscore.com/br');
  assert.equal(sanitized.ready, true);
  assert.equal(sanitized.name, 'Brasileirão Betano 2026');
  assert.equal(sanitized.country, 'Brasil');
  assert.equal(sanitized.tables.main.length, 2);
  assert.equal(sanitized.tables.main[0].name, 'Palmeiras');
  assert.equal(sanitized.tables.main[0].pts, 23);
  assert.equal(sanitized.tables.main[1].sg, 9);
});

test('sanitizeCompetitionImport: lança erro se a tabela estiver vazia', () => {
  assert.throws(() => {
    sanitizeCompetitionImport({ name: 'Vazio', tables: { main: [] } }, 'url');
  }, /Nenhum clube participante foi encontrado/);
});
