'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');

function createFlashscoreLeagueFixture() {
  const textElem = text => ({ textContent: text, innerText: text, getAttribute: () => null });
  const linkElem = (text, href) => ({ textContent: text, innerText: text, href, getAttribute: attr => attr === 'href' ? href : null });
  const imgElem = (src, alt = '') => ({ src, currentSrc: src, alt, getAttribute: attr => attr === 'src' ? src : (attr === 'alt' ? alt : null) });

  const rows = [
    { rank: '1', name: 'Botafogo', slug: 'botafogo', id: 'x7Lp79dF', j: '30', w: '18', d: '7', l: '5', g: '48:26', pts: '61', zone: 'Fase de grupos da Libertadores' },
    { rank: '2', name: 'Palmeiras', slug: 'palmeiras', id: 'r1Zg9gJk', j: '30', w: '18', d: '6', l: '6', g: '51:23', pts: '60', zone: 'Fase de grupos da Libertadores' },
    { rank: '3', name: 'Flamengo', slug: 'flamengo', id: '4jcj2zMd', j: '29', w: '15', d: '6', l: '8', g: '45:32', pts: '51', zone: 'Fase de grupos da Libertadores' },
    { rank: '16', name: 'Fluminense', slug: 'fluminense', id: 'EV9L3kU4', j: '29', w: '8', d: '6', l: '15', g: '23:36', pts: '30', zone: '' },
    { rank: '17', name: 'Corinthians', slug: 'corinthians', id: 'n3QdnjFB', j: '30', w: '6', d: '11', l: '13', g: '29:41', pts: '29', zone: 'Rebaixamento' }
  ];

  const rowElements = rows.map(r => {
    const rankEl = {
      textContent: r.rank,
      innerText: r.rank,
      className: 'tableCellRank',
      title: r.zone,
      getAttribute: attr => attr === 'title' ? r.zone : null
    };
    const teamLink = linkElem(r.name, `/equipe/${r.slug}/${r.id}/`);
    const teamImg = imgElem(`https://static.flashscore.com/res/image/data/${r.id}.png`, r.name);
    teamImg.className = 'tableCellParticipant__image';

    const participantEl = {
      className: 'tableCellParticipant',
      querySelector: sel => {
        if (sel.includes('__name') || sel.includes('participantName')) return teamLink;
        if (sel.includes('__image') || sel.includes('img')) return teamImg;
        if (sel.includes('a')) return teamLink;
        return null;
      },
      querySelectorAll: sel => sel.includes('a') ? [teamLink] : (sel.includes('img') ? [teamImg] : [])
    };

    const cells = [
      rankEl,
      participantEl,
      textElem(r.j),
      textElem(r.w),
      textElem(r.d),
      textElem(r.l),
      textElem(r.g),
      textElem(String(Number(r.pts) - 10)), // GD / SG
      Object.assign(textElem(r.pts), { className: 'table__cell--points' })
    ];

    return {
      className: 'ui-table__row table__row',
      querySelector: sel => {
        if (sel.includes('tableCellRank') || sel.includes('--rank')) return rankEl;
        if (sel.includes('tableCellParticipant') || sel.includes('--participant')) return participantEl;
        if (sel.includes('--points') || sel.includes('tableCellPoints')) return cells[8];
        return null;
      },
      querySelectorAll: sel => {
        if (sel.includes('.table__cell--value') || sel.includes('.tableCell--value') || sel === 'div.table__cell') {
          return cells.slice(2, 8);
        }
        if (sel.includes('.table__cell') || sel.includes('.tableCell')) return cells;
        return [];
      }
    };
  });

  const tableContainer = {
    className: 'ui-table tableWrapper',
    querySelectorAll: sel => {
      if (sel.includes('.ui-table__row') || sel.includes('.table__row')) return rowElements;
      return [];
    }
  };

  const breadcrumbs = [
    linkElem('Futebol', '/futebol/'),
    linkElem('Brasil', '/futebol/brasil/'),
    linkElem('Brasileirão Betano', '/futebol/brasil/brasileirao-betano/')
  ];

  return {
    title: 'Tabela Brasileirão Betano 2026 - Futebol/Brasil',
    location: { href: 'https://www.flashscore.com.br/futebol/brasil/brasileirao-betano/classificacao/' },
    querySelector: sel => {
      if (sel.includes('.heading__name') || sel.includes('.heading__title')) return textElem('Brasileirão Betano');
      if (sel.includes('.heading__logo')) return imgElem('https://static.flashscore.com/res/image/data/brasileirao.png', 'Brasileirão Betano');
      if (sel.includes('.tournamentHeader__country')) return textElem('Brasil');
      if (sel.includes('.ui-table') || sel.includes('.tableWrapper') || sel.includes('#tournament-table')) return tableContainer;
      return null;
    },
    querySelectorAll: sel => {
      if (sel.includes('breadcrumb') || sel.includes('.breadcrumb a')) return breadcrumbs;
      if (sel.includes('.ui-table') || sel.includes('.tableWrapper')) return [tableContainer];
      return [];
    }
  };
}

test('competition-reader: extrai corretamente torneio de liga única (Brasileirão)', () => {
  const document = createFlashscoreLeagueFixture();
  const window = {};
  const context = vm.createContext({
    document,
    window,
    location: document.location,
    URL,
    Date,
    String,
    Number,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    JSON
  });

  const readerPath = path.join(projectRoot, 'windows-feeder', 'competition-reader.js');
  vm.runInContext(fs.readFileSync(readerPath, 'utf8'), context);

  const parsed = window.PlacarStudioCompetitionReader();
  assert.ok(parsed, 'Leitor retornou objeto');
  assert.equal(parsed.name, 'Brasileirão Betano');
  assert.equal(parsed.country, 'Brasil');
  assert.equal(parsed.logo, 'https://static.flashscore.com/res/image/data/brasileirao.png');
  assert.equal(parsed.hasGroups, false);
  assert.equal(parsed.tables.main.length, 5);

  const firstTeam = parsed.tables.main[0];
  assert.equal(firstTeam.position, 1);
  assert.equal(firstTeam.name, 'Botafogo');
  assert.equal(firstTeam.externalId, 'x7Lp79dF');
  assert.equal(firstTeam.j, 30);
  assert.equal(firstTeam.w, 18);
  assert.equal(firstTeam.d, 7);
  assert.equal(firstTeam.l, 5);
  assert.equal(firstTeam.gf, 48);
  assert.equal(firstTeam.ga, 26);
  assert.equal(firstTeam.sg, 22);
  assert.equal(firstTeam.pts, 61);
  assert.equal(firstTeam.crest, 'https://static.flashscore.com/res/image/data/x7Lp79dF.png');

  const relegated = parsed.tables.main[4];
  assert.equal(relegated.name, 'Corinthians');
  assert.equal(relegated.position, 17);
  assert.equal(relegated.pts, 29);
});

test('competition-reader: extrai corretamente torneio com múltiplos grupos (Libertadores)', () => {
  const textElem = text => ({ textContent: text, innerText: text, getAttribute: () => null });
  const linkElem = (text, href) => ({ textContent: text, innerText: text, href, getAttribute: attr => attr === 'href' ? href : null });
  const imgElem = (src, alt = '') => ({ src, currentSrc: src, alt, getAttribute: attr => attr === 'src' ? src : (attr === 'alt' ? alt : null) });

  const makeRow = (rank, name, id, pts) => {
    const rankEl = { textContent: rank, innerText: rank, className: 'tableCellRank', getAttribute: () => null };
    const teamLink = linkElem(name, `/equipe/${name.toLowerCase()}/${id}/`);
    const teamImg = imgElem(`/${id}.png`, name);
    const participantEl = {
      querySelector: sel => sel.includes('img') ? teamImg : teamLink,
      querySelectorAll: sel => sel.includes('img') ? [teamImg] : [teamLink]
    };
    const ptsEl = Object.assign(textElem(String(pts)), { className: 'table__cell--points' });
    const values = [textElem('6'), textElem('4'), textElem('1'), textElem('1'), textElem('10:4'), textElem('+6')];
    return {
      querySelector: sel => {
        if (sel.includes('Rank')) return rankEl;
        if (sel.includes('Participant')) return participantEl;
        if (sel.includes('points')) return ptsEl;
        return null;
      },
      querySelectorAll: () => values
    };
  };

  const groupA = {
    querySelector: sel => sel.includes('header') || sel.includes('h3') ? textElem('Grupo A') : null,
    querySelectorAll: sel => sel.includes('row') ? [makeRow('1', 'Fluminense', 'EV9L3kU4', 13), makeRow('2', 'Colo-Colo', 'colo', 10)] : []
  };

  const groupB = {
    querySelector: sel => sel.includes('header') || sel.includes('h3') ? textElem('Grupo B') : null,
    querySelectorAll: sel => sel.includes('row') ? [makeRow('1', 'São Paulo', 'spfc', 12), makeRow('2', 'Talleres', 'tall', 9)] : []
  };

  const document = {
    title: 'Copa Libertadores 2026 - Futebol/América do Sul',
    location: { href: 'https://www.flashscore.com.br/futebol/america-do-sul/copa-libertadores/classificacao/' },
    querySelector: sel => {
      if (sel.includes('heading__name')) return textElem('Copa Libertadores');
      if (sel.includes('tournamentHeader__country')) return textElem('América do Sul');
      return null;
    },
    querySelectorAll: sel => {
      if (sel.includes('breadcrumb')) return [linkElem('América do Sul', '/futebol/america-do-sul/')];
      if (sel.includes('.ui-table')) return [groupA, groupB];
      return [];
    }
  };

  const window = {};
  const context = vm.createContext({ document, window, location: document.location, URL, Date, String, Number, Boolean, Array, Object, Map, Set, JSON });
  vm.runInContext(fs.readFileSync(path.join(projectRoot, 'windows-feeder', 'competition-reader.js'), 'utf8'), context);

  const parsed = window.PlacarStudioCompetitionReader();
  assert.equal(parsed.name, 'Copa Libertadores');
  assert.equal(parsed.country, 'América do Sul');
  assert.equal(parsed.hasGroups, true);
  assert.equal(parsed.groups.length, 2);
  assert.equal(parsed.groups[0].name, 'Grupo A');
  assert.equal(parsed.groups[1].name, 'Grupo B');
  assert.equal(parsed.tables.grupo_1.length, 2);
  assert.equal(parsed.tables.grupo_1[0].name, 'Fluminense');
  assert.equal(parsed.tables.grupo_1[0].pts, 13);
  assert.equal(parsed.tables.grupo_2[0].name, 'São Paulo');
});
