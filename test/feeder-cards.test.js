'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');

function createCardFeedDOMFixture() {
  const textElem = text => ({ textContent: text, innerText: text, getAttribute: () => null });
  const linkElem = (text, href) => ({ textContent: text, innerText: text, href, getAttribute: attr => attr === 'href' ? href : null });

  const rows = [
    // 1. Cartão amarelo para o mandante aos 25'
    {
      side: 'homeParticipant',
      minute: "25'",
      cardClass: 'yellowCard-ico',
      player: 'Gerson',
      playerId: 'Wj82kd12',
      playerHref: '/jogador/gerson/Wj82kd12/'
    },
    // 2. Cartão amarelo para o visitante aos 40'
    {
      side: 'awayParticipant',
      minute: "40'",
      cardClass: 'yellowCard-ico',
      player: 'L. Suarez',
      playerId: 'K92mzk19',
      playerHref: '/jogador/suarez-luis/K92mzk19/'
    },
    // 3. Cartão vermelho direto para o mandante aos 70'
    {
      side: 'homeParticipant',
      minute: "70'",
      cardClass: 'redCard-ico',
      player: 'Felipe Melo',
      playerId: 'X01mal55',
      playerHref: '/jogador/felipe-melo/X01mal55/'
    },
    // 4. Segundo cartão amarelo (vermelho) para o visitante aos 85'
    {
      side: 'awayParticipant',
      minute: "85'",
      cardClass: 'yellowRedCard-ico',
      player: 'Pulgar E.',
      playerId: 'P912kk31',
      playerHref: '/jogador/pulgar-erick/P912kk31/'
    }
  ];

  const rowElements = rows.map(r => {
    const timeEl = { textContent: r.minute, className: 'smv__timeBox' };
    const cardEl = { className: `${r.cardClass} smv__card` };
    const playerLink = linkElem(r.player, r.playerHref);
    playerLink.className = 'smv__playerName';

    return {
      className: `smv__participantRow ${r.side}`,
      getAttribute: attr => attr === 'data-side' ? (r.side.includes('home') ? 'home' : 'away') : null,
      querySelector: sel => {
        if (sel.includes('timeBox') || sel.includes('incidentTime')) return timeEl;
        if (sel.includes('yellowCard') && r.cardClass === 'yellowCard-ico') return cardEl;
        if (sel.includes('redCard') && r.cardClass === 'redCard-ico') return cardEl;
        if ((sel.includes('yellowRed') || sel.includes('yellow-red')) && r.cardClass === 'yellowRedCard-ico') return cardEl;
        if (sel.includes('card') || sel.includes('Card')) return cardEl;
        if (sel.includes('subDown') || sel.includes('substitution') || sel.includes('soccer')) return null;
        if (sel.includes('playerName') || sel.includes('jogador')) return playerLink;
        return null;
      },
      querySelectorAll: sel => {
        if (sel.includes('playerName') || sel.includes('jogador')) return [playerLink];
        return [];
      },
      textContent: `${r.minute} ${r.player}`
    };
  });

  const makeTeamBlock = teamName => ({
    querySelector: sel => {
      if (sel.includes('participantName')) return { textContent: teamName };
      return null;
    }
  });

  const duel = {
    className: 'duelParticipant',
    querySelector: sel => {
      if (sel.includes('duelParticipant__home')) return makeTeamBlock('Flamengo');
      if (sel.includes('duelParticipant__away')) return makeTeamBlock('Grêmio');
      return null;
    },
    querySelectorAll: () => []
  };

  return {
    title: 'Flamengo x Grêmio Ao Vivo',
    location: { href: 'https://www.flashscore.com.br/jogo/futebol/flamengo-gremio/?mid=fla-gre' },
    document: {
      title: 'Flamengo x Grêmio Ao Vivo',
      body: { textContent: '' },
      querySelector: sel => {
        if (sel.includes('duelParticipant')) return duel;
        if (sel.includes('smv__verticalSections') || sel.includes('verticalSections')) return {};
        return null;
      },
      querySelectorAll: sel => {
        if (sel.includes('participantRow')) return rowElements;
        return [];
      }
    }
  };
}

test('windows-feeder/reader.js: extrai lances individuais de cartões amarelos e vermelhos (cardIncidentsData)', () => {
  const fixture = createCardFeedDOMFixture();
  const context = vm.createContext({
    window: {},
    document: fixture.document,
    location: fixture.location,
    clean: val => String(val || '').trim(),
    Date,
    String,
    Number,
    Boolean,
    Set,
    Map,
    Array
  });

  const readerCode = fs.readFileSync(path.join(projectRoot, 'windows-feeder/reader.js'), 'utf8');
  vm.runInContext(readerCode, context);

  assert.ok(typeof context.window.PlacarStudioWindowsReader === 'function', 'PlacarStudioWindowsReader deve existir');
  const result = context.window.PlacarStudioWindowsReader();
  assert.ok(result, 'Leitura deve retornar objeto');
  assert.ok(Array.isArray(result.cards), 'Deve retornar array de cartões (cards)');
  assert.equal(result.cards.length, 4, 'Deve extrair 4 cartões da página');

  // 1. Amarelo Gerson (home, 25')
  assert.equal(result.cards[0].side, 'home');
  assert.equal(result.cards[0].minute, "25'");
  assert.equal(result.cards[0].cardType, 'yellow');
  assert.equal(result.cards[0].playerName, 'Gerson');
  assert.equal(result.cards[0].playerExternalId, 'Wj82kd12');

  // 2. Amarelo L. Suarez (away, 40')
  assert.equal(result.cards[1].side, 'away');
  assert.equal(result.cards[1].minute, "40'");
  assert.equal(result.cards[1].cardType, 'yellow');
  assert.equal(result.cards[1].playerName, 'L. Suarez');
  assert.equal(result.cards[1].playerExternalId, 'K92mzk19');

  // 3. Vermelho direto Felipe Melo (home, 70')
  assert.equal(result.cards[2].side, 'home');
  assert.equal(result.cards[2].minute, "70'");
  assert.equal(result.cards[2].cardType, 'red');
  assert.equal(result.cards[2].playerName, 'Felipe Melo');
  assert.equal(result.cards[2].playerExternalId, 'X01mal55');

  // 4. Segundo amarelo Pulgar (away, 85')
  assert.equal(result.cards[3].side, 'away');
  assert.equal(result.cards[3].minute, "85'");
  assert.equal(result.cards[3].cardType, 'secondYellow');
  assert.equal(result.cards[3].playerName, 'Pulgar E.');
  assert.equal(result.cards[3].playerExternalId, 'P912kk31');
});
