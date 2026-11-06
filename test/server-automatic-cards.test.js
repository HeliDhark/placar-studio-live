'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { newGame, applyAutomaticCards } = require('../server');

test('applyAutomaticCards: sincronização e disparo automático de cartões amarelos e vermelhos', () => {
  const game = newGame('game_cards_test', 'Jogo Teste Cartões');
  game.teams.home.name = 'Flamengo';
  game.teams.away.name = 'Grêmio';
  game.teams.home.redCards = 0;
  game.teams.away.redCards = 0;
  game.sofascore.sync.cardAuto = true;

  // 1. Primeira leitura: não deve disparar cartões antigos ocorridos antes da conexão
  const initialPayload = {
    cards: [
      { key: "home|20'|yellow|p1", side: 'home', minute: "20'", cardType: 'yellow', type: 'yellow', playerName: 'Gerson' },
      { key: "away|35'|yellow|p2", side: 'away', minute: "35'", cardType: 'yellow', type: 'yellow', playerName: 'Kannemann' }
    ]
  };

  const changedOnFirst = applyAutomaticCards(game, initialPayload, true);
  assert.equal(changedOnFirst, false, 'Primeira leitura não deve disparar GC de cartões prévios');
  assert.equal(game.sofascore.initialCardsSynced, true, 'Deve marcar initialCardsSynced como true');
  assert.equal(game.sofascore.seenCardKeys.length, 2, 'Deve lembrar as 2 chaves de cartões prévios');

  // 2. Leitura ao vivo: novo cartão amarelo para a casa
  const liveYellowPayload = {
    cards: [
      ...initialPayload.cards,
      { key: "home|55'|yellow|p3", side: 'home', minute: "55'", cardType: 'yellow', type: 'yellow', playerName: 'Arrascaeta' }
    ]
  };

  const changedYellow = applyAutomaticCards(game, liveYellowPayload, false);
  assert.equal(changedYellow, true, 'Novo cartão ao vivo deve disparar evento');
  assert.equal(game.sofascore.seenCardKeys.length, 3);

  // 3. Leitura ao vivo: novo cartão vermelho direto
  const liveRedPayload = {
    cards: [
      ...liveYellowPayload.cards,
      { key: "away|68'|red|p4", side: 'away', minute: "68'", cardType: 'red', type: 'red', playerName: 'Geromel' }
    ]
  };

  const changedRed = applyAutomaticCards(game, liveRedPayload, false);
  assert.equal(changedRed, true, 'Cartão vermelho ao vivo deve disparar evento');
  assert.equal(game.sofascore.seenCardKeys.length, 4);

  // 4. Leitura ao vivo: segundo cartão amarelo (segundoAmarelo / secondYellow)
  const liveSecondYellowPayload = {
    cards: [
      ...liveRedPayload.cards,
      { key: "home|82'|secondYellow|p1", side: 'home', minute: "82'", cardType: 'secondYellow', type: 'secondYellow', playerName: 'Gerson' }
    ]
  };

  const changedSecondYellow = applyAutomaticCards(game, liveSecondYellowPayload, false);
  assert.equal(changedSecondYellow, true, 'Segundo cartão amarelo deve disparar evento');

  // 5. Quando sync.cardAuto está desativado: não dispara evento visual, mas registra em seenCardKeys
  game.sofascore.sync.cardAuto = false;
  const liveDisabledPayload = {
    cards: [
      ...liveSecondYellowPayload.cards,
      { key: "away|89'|yellow|p5", side: 'away', minute: "89'", cardType: 'yellow', type: 'yellow', playerName: 'Villasanti' }
    ]
  };

  const changedDisabled = applyAutomaticCards(game, liveDisabledPayload, false);
  assert.equal(changedDisabled, false, 'Com cardAuto desativado, não deve disparar GC');
  assert.equal(game.sofascore.seenCardKeys.length, 6, 'Deve memorizar a chave para não acumular backlog');
});

test('applyAutomaticCards: cartões vistos na versão antiga (chave com minuto) não tocam de novo, nem o vermelho', () => {
  const game = newGame('game_cards_legacy', 'Jogo Teste Cartões antigos');
  game.sofascore.sync.cardAuto = true;
  game.sofascore.initialCardsSynced = true;
  game.sofascore.seenCardKeys = ['sofa_card_77_home_30', 'sofa_card_78_away_50'];
  const payload = { cards: [
    { id: '77', key: 'sofa_card_77_home_31', side: 'home', minute: 31, cardType: 'yellow', playerName: 'Gerson' },
    { id: '78', key: 'sofa_card_78_away_50', side: 'away', minute: 50, cardType: 'red', playerName: 'Geromel' }
  ] };
  assert.equal(applyAutomaticCards(game, payload, false), false);
});
