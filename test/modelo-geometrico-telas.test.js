'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createContext() {
  const window = {};
  const context = vm.createContext({
    window,
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Object,
    Array,
    Set,
    Map,
    Intl,
    setTimeout,
    clearTimeout
  });
  return { window, context };
}

test('Geométrico Telas: geoIntroSnapshot extrai dados sem cidades/estados e com cores corretas', () => {
  const { window, context } = createContext();
  const geoRulesJs = fs.readFileSync(path.join(__dirname, '../public/js/overlay-geometrico.js'), 'utf8');
  vm.runInContext(geoRulesJs, context);

  const geoIntroJs = fs.readFileSync(path.join(__dirname, '../public/js/geo-intro.js'), 'utf8');
  vm.runInContext(geoIntroJs, context);

  const { geoIntroSnapshot } = window.PlacarGeoIntroRules;
  assert.equal(typeof geoIntroSnapshot, 'function', 'deve exportar geoIntroSnapshot');

  const game = {
    id: 'game_1',
    match: {
      competition: 'Campeonato Brasileiro',
      round: 'Rodada 15',
      stadium: 'Maracanã',
      date: '26/04/2025',
      time: '16:00'
    },
    teams: {
      home: { name: 'Flamengo', abbr: 'FLA', primary: '#c3281e', city: 'Rio de Janeiro - RJ' },
      away: { name: 'Palmeiras', abbr: 'PAL', primary: '#006437', city: 'São Paulo - SP' }
    }
  };

  const snap = geoIntroSnapshot(game);
  assert.equal(snap.competition, 'CAMPEONATO BRASILEIRO');
  assert.equal(snap.round, 'RODADA 15');
  assert.equal(snap.stadium, 'MARACANÃ');
  assert.equal(snap.time, '16:00');
  assert.equal(snap.home.name, 'FLAMENGO');
  assert.equal(snap.away.name, 'PALMEIRAS');
  assert.equal(snap.home.primary, '#c3281e');
  assert.equal(snap.away.primary, '#006437');
  // Garante que city/estado NÃO é exibido
  assert.equal(snap.home.city, undefined, 'não deve expor estado/cidade para a casa');
  assert.equal(snap.away.city, undefined, 'não deve expor estado/cidade para o visitante');
  assert.equal(typeof snap.home.secondary, 'string', 'deve expor secondary para a casa');
  assert.equal(typeof snap.away.secondary, 'string', 'deve expor secondary para o visitante');
  assert.notEqual(snap.home.primary.toLowerCase(), snap.home.secondary.toLowerCase(), 'cores das listras da casa devem ser contrastantes');
  assert.notEqual(snap.away.primary.toLowerCase(), snap.away.secondary.toLowerCase(), 'cores das listras do visitante devem ser contrastantes');
  assert.equal(snap.competitionLogo, '', 'deve expor competitionLogo vazio por padrão');

  const gameWithLogo = {
    ...game,
    match: { ...game.match, competitionLogo: '/assets/liberta.png' },
    teams: {
      home: { name: 'Flamengo', abbr: 'FLA', primary: '#c3281e', secondary: '#c3281e' },
      away: { name: 'Boca Juniors', abbr: 'CABJ', primary: '#003399', secondary: '#ffcc00' }
    }
  };
  const snapLogo = geoIntroSnapshot(gameWithLogo);
  assert.equal(snapLogo.competitionLogo, '/assets/liberta.png');
  assert.notEqual(snapLogo.home.primary.toLowerCase(), snapLogo.home.secondary.toLowerCase(), 'quando secondary == primary, deve gerar cor contrastante automática');
  assert.equal(snapLogo.away.secondary, '#ffcc00');
});

test('Geométrico Telas: geoTableSnapshot suporta tabela cheia e mini tabela com pilar vertical', () => {
  const { window, context } = createContext();
  const geoRulesJs = fs.readFileSync(path.join(__dirname, '../public/js/overlay-geometrico.js'), 'utf8');
  vm.runInContext(geoRulesJs, context);

  const geoTableJs = fs.readFileSync(path.join(__dirname, '../public/js/geo-table.js'), 'utf8');
  vm.runInContext(geoTableJs, context);

  const { geoTableSnapshot } = window.PlacarGeoTableRules;
  assert.equal(typeof geoTableSnapshot, 'function', 'deve exportar geoTableSnapshot');

  const rawSnapshot = {
    kind: 'full',
    group: '',
    pages: [[
      { position: 1, name: 'Botafogo', abbr: 'BFR', primary: '#ffffff', p: 64, j: 30, w: 19, d: 7, l: 4, sg: 24, teamId: 't1' },
      { position: 2, name: 'Palmeiras', abbr: 'SEP', primary: '#006437', p: 61, j: 30, w: 18, d: 7, l: 5, sg: 21, teamId: 't2' },
      { position: 4, name: 'Flamengo', abbr: 'CRF', primary: '#c3281e', p: 58, j: 30, w: 16, d: 10, l: 4, sg: 18, teamId: 't4' },
      { position: 17, name: 'Corinthians', abbr: 'COR', primary: '#ffffff', p: 32, j: 30, w: 7, d: 11, l: 12, sg: -8, teamId: 't17' }
    ]],
    zones: [
      { name: 'Libertadores', from: 1, to: 4, color: '#17bc4b' },
      { name: 'Rebaixamento', from: 17, to: 20, color: '#b6001b' }
    ]
  };

  const game = {
    id: 'game_1',
    teams: {
      home: { catalogTeamId: 't4' },
      away: { catalogTeamId: 't2' }
    }
  };

  const snap = geoTableSnapshot(rawSnapshot, game);
  assert.equal(snap.kind, 'full');
  assert.equal(snap.pages.length, 1);
  const rows = snap.pages[0];
  assert.equal(rows.length, 4);

  // Botafogo (1º, G4)
  assert.equal(rows[0].position, 1);
  assert.equal(rows[0].zoneType, 'g4');
  assert.equal(rows[0].live, false);

  // Palmeiras (2º, G4, time do jogo ao vivo)
  assert.equal(rows[1].position, 2);
  assert.equal(rows[1].zoneType, 'g4');
  assert.equal(rows[1].live, true, 'Palmeiras está jogando a partida atual');

  // Flamengo (4º, G4, time do jogo ao vivo)
  assert.equal(rows[2].position, 4);
  assert.equal(rows[2].zoneType, 'g4');
  assert.equal(rows[2].live, true, 'Flamengo está jogando a partida atual');

  // Corinthians (17º, Z4, saldo negativo formatado)
  assert.equal(rows[3].position, 17);
  assert.equal(rows[3].zoneType, 'z4');
  assert.equal(rows[3].sg, '-8');
});

test('Geométrico Telas: overlay.html inclui geo-intro.js e geo-table.js', () => {
  const overlayHtml = fs.readFileSync(path.join(__dirname, '../public/overlay.html'), 'utf8');
  assert.match(overlayHtml, /src="js\/geo-intro\.js/i, 'overlay.html deve carregar geo-intro.js');
  assert.match(overlayHtml, /src="js\/geo-table\.js/i, 'overlay.html deve carregar geo-table.js');
});

test('Geométrico Telas: overlay.js despacha introShow e tableShow no template geometrico', () => {
  const overlayJs = fs.readFileSync(path.join(__dirname, '../public/js/overlay.js'), 'utf8');
  assert.match(overlayJs, /window\.PlacarGeoIntro/, 'overlay.js deve referenciar PlacarGeoIntro');
  assert.match(overlayJs, /window\.PlacarGeoTable/, 'overlay.js deve referenciar PlacarGeoTable');
});
