'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const readerCode = fs.readFileSync(path.join(projectRoot, 'windows-feeder', 'reader.js'), 'utf8');

function createDuelMock(homeName, awayName) {
  const homeNode = {
    className: 'duelParticipant__home',
    querySelector: sel => ({ textContent: homeName, getAttribute: () => null })
  };
  const awayNode = {
    className: 'duelParticipant__away',
    querySelector: sel => ({ textContent: awayName, getAttribute: () => null })
  };
  const scoreNode = {
    className: 'detailScore__wrapper',
    children: [{ textContent: '0' }, { textContent: '-' }, { textContent: '2' }],
    textContent: '0 - 2'
  };

  return {
    className: 'duelParticipant',
    querySelector: sel => {
      if (sel.includes('home')) return homeNode;
      if (sel.includes('away')) return awayNode;
      if (sel.includes('detailScore__wrapper')) return scoreNode;
      if (sel.includes('detailStatus') || sel.includes('detailScore__status')) return { textContent: 'Encerrado' };
      return null;
    }
  };
}

function createStatsDOMFixtureModern() {
  const statRows = [
    { name: 'Gols esperados (xG)', home: '0.07', away: '0.44' },
    { name: 'Posse de bola', home: '61%', away: '39%' },
    { name: 'Total de finalizações', home: '2', away: '4' },
    { name: 'Finalizações no alvo', home: '0', away: '2' },
    { name: 'Chances claras', home: '0', away: '2' },
    { name: 'Escanteios', home: '3', away: '3' },
    { name: 'Passes', home: '81%(211/262)', away: '(129/170)76%' },
    { name: 'Cartões amarelos', home: '1', away: '1' },
    { name: 'Impedimentos', home: '0', away: '0' },
    { name: 'Faltas', home: '7', away: '6' },
    { name: 'Defesas do goleiro', home: '0', away: '0' }
  ];

  const wclElements = statRows.map(r => {
    const homeValEl = { textContent: r.home, className: 'wcl-value_Ywp3J' };
    const nameEl = { textContent: r.name, className: 'wcl-simple-text-01', getAttribute: attr => attr === 'data-testid' ? 'wcl-simple-text-01' : null };
    const awayValEl = { textContent: r.away, className: 'wcl-value_Ywp3J' };

    const labelRowEl = {
      className: 'wcl-labelRow_42JBQ',
      children: [
        { textContent: r.home, querySelector: () => homeValEl },
        { textContent: r.name, querySelector: () => nameEl },
        { textContent: r.away, querySelector: () => awayValEl }
      ],
      querySelector: sel => {
        if (sel.includes('awayValue') || sel.includes('away')) return awayValEl;
        if (sel.includes('name') || sel.includes('simple-text')) return nameEl;
        if (sel.includes('home') || sel.includes('value_')) return homeValEl;
        return null;
      }
    };

    return {
      className: 'wcl-statistics_vZTGP wcl-small_Gp-ip',
      getAttribute: attr => attr === 'data-testid' ? 'wcl-statistics' : null,
      querySelector: sel => {
        if (sel.includes('labelRow')) return labelRowEl;
        if (sel.includes('simple-text')) return nameEl;
        if (sel.includes('awayValue') || sel.includes('away')) return awayValEl;
        if (sel.includes('value_')) return homeValEl;
        return null;
      },
      querySelectorAll: sel => {
        if (sel.includes('value_')) return [homeValEl, awayValEl];
        return [];
      }
    };
  });

  const duel = createDuelMock('Vasco', 'Boca Juniors');

  return {
    title: 'VAS 0-2 BOC | Vasco da Gama x Boca Juniors 21/10/2026 | Futebol - Flashscore | Jogo',
    location: { href: 'https://www.flashscore.com.br/jogo/futebol/boca-juniors-hMrWAFH0/vasco-2RABlYFn/?mid=0K5K2xoI' },
    document: {
      title: 'VAS 0-2 BOC | Vasco da Gama x Boca Juniors 21/10/2026 | Futebol - Flashscore | Jogo',
      querySelector: sel => {
        if (sel.includes('duelParticipant')) return duel;
        return null;
      },
      querySelectorAll: sel => {
        if (sel.includes('wcl-statistics') || sel.includes('statistics')) return wclElements;
        return [];
      }
    }
  };
}

function createStatsDOMFixtureLegacyEN() {
  const statRows = [
    { category: 'Ball Possession', home: '55%', away: '45%' },
    { category: 'Goal Attempts', home: '10', away: '8' },
    { category: 'Shots on Goal', home: '4', away: '3' },
    { category: 'Corner Kicks', home: '5', away: '2' },
    { category: 'Offsides', home: '2', away: '1' },
    { category: 'Fouls', home: '12', away: '14' },
    { category: 'Yellow Cards', home: '3', away: '2' },
    { category: 'Goalkeeper Saves', home: '2', away: '4' }
  ];

  const statElements = statRows.map(r => {
    const homeEl = { textContent: r.home, className: 'stat__homeValue' };
    const catEl = { textContent: r.category, className: 'stat__categoryName' };
    const awayEl = { textContent: r.away, className: 'stat__awayValue' };

    return {
      className: 'stat__row',
      getAttribute: () => null,
      querySelector: sel => {
        if (sel.includes('homeValue')) return homeEl;
        if (sel.includes('category') || sel.includes('Category')) return catEl;
        if (sel.includes('awayValue')) return awayEl;
        return null;
      },
      querySelectorAll: () => []
    };
  });

  const duel = createDuelMock('Arsenal', 'Chelsea');

  return {
    title: 'Match | Flashscore',
    location: { href: 'https://www.flashscore.com/match/xyz123/' },
    document: {
      title: 'Match | Flashscore',
      querySelector: sel => {
        if (sel.includes('duelParticipant')) return duel;
        return null;
      },
      querySelectorAll: sel => {
        if (sel.includes('stat__row') || sel.includes('statistics')) return statElements;
        return [];
      }
    }
  };
}

test('Flashscore Feeder Reader: extrai estatísticas modernas (wcl-statistics em PT-BR)', () => {
  const fixture = createStatsDOMFixtureModern();
  const context = {
    window: {},
    document: fixture.document,
    location: fixture.location,
    Date,
    Math,
    RegExp,
    Array,
    Object,
    Number,
    String,
    Boolean,
    console
  };
  vm.createContext(context);
  vm.runInContext(readerCode, context);

  assert.equal(typeof context.window.PlacarStudioWindowsReader, 'function');
  const payload = context.window.PlacarStudioWindowsReader();
  assert.ok(payload, 'Deveria retornar payload');
  assert.ok(payload.stats, 'Payload deveria conter objeto stats');
  const stats = JSON.parse(JSON.stringify(payload.stats));

  // Conferência das 8 estatísticas normalizadas
  assert.deepEqual(stats.possession, { home: 61, away: 39 });
  assert.deepEqual(stats.shots, { home: 2, away: 4 });
  assert.deepEqual(stats.shotsOnTarget, { home: 0, away: 2 });
  assert.deepEqual(stats.corners, { home: 3, away: 3 });
  assert.deepEqual(stats.fouls, { home: 7, away: 6 });
  assert.deepEqual(stats.offsides, { home: 0, away: 0 });
  assert.deepEqual(stats.yellowCards, { home: 1, away: 1 });
  assert.deepEqual(stats.saves, { home: 0, away: 0 });

  // Categorias extras não mapeadas não devem poluir
  assert.equal(stats['Gols esperados (xG)'], undefined);
  assert.equal(stats['Passes'], undefined);
});

test('Flashscore Feeder Reader: extrai estatísticas legado em inglês', () => {
  const fixture = createStatsDOMFixtureLegacyEN();
  const context = {
    window: {},
    document: fixture.document,
    location: fixture.location,
    Date,
    Math,
    RegExp,
    Array,
    Object,
    Number,
    String,
    Boolean,
    console
  };
  vm.createContext(context);
  vm.runInContext(readerCode, context);

  assert.equal(typeof context.window.PlacarStudioWindowsReader, 'function');
  const payload = context.window.PlacarStudioWindowsReader();
  assert.ok(payload, 'Deveria retornar payload');
  assert.ok(payload.stats, 'Payload deveria conter objeto stats');
  const stats = JSON.parse(JSON.stringify(payload.stats));

  assert.deepEqual(stats.possession, { home: 55, away: 45 });
  assert.deepEqual(stats.shots, { home: 10, away: 8 });
  assert.deepEqual(stats.shotsOnTarget, { home: 4, away: 3 });
  assert.deepEqual(stats.corners, { home: 5, away: 2 });
  assert.deepEqual(stats.offsides, { home: 2, away: 1 });
  assert.deepEqual(stats.fouls, { home: 12, away: 14 });
  assert.deepEqual(stats.yellowCards, { home: 3, away: 2 });
  assert.deepEqual(stats.saves, { home: 2, away: 4 });
});
