'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { namesCompatible, findBestPlayerMatch } = require('../server');

test('namesCompatible: comparação de nomes e prevenção de falsos positivos', () => {
  // 1. Casos idênticos (exatos)
  assert.equal(namesCompatible('Gabriel', 'Gabriel'), true, 'Nomes idênticos devem casar');
  assert.equal(namesCompatible('Pedro', 'Pedro'), true, 'Pedro idêntico deve casar');
  assert.equal(namesCompatible('João Pedro', 'Joao Pedro'), true, 'Acentos ignorados no exato');

  // 2. Monônimos NÃO devem casar com nomes compostos diferentes (Bugs do Santos e Flamengo!)
  assert.equal(namesCompatible('Gabriel', 'Gabriel Bontempo'), false, '"Gabriel" NÃO deve casar com "Gabriel Bontempo"');
  assert.equal(namesCompatible('Gabriel', 'Gabriel Menino'), false, '"Gabriel" NÃO deve casar com "Gabriel Menino"');
  assert.equal(namesCompatible('Gabriel', 'Gabriel Brazão'), false, '"Gabriel" NÃO deve casar com "Gabriel Brazão"');

  assert.equal(namesCompatible('Pedro', 'João Pedro'), false, '"Pedro" NÃO deve casar com "João Pedro" (goleiro)');
  assert.equal(namesCompatible('Pedro', 'Pedro Assis'), false, '"Pedro" NÃO deve casar com "Pedro Assis"');

  // 3. Abreviações válidas com iniciais (formato comum do Flashscore)
  assert.equal(namesCompatible('G. Barbosa', 'Gabriel Barbosa'), true, '"G. Barbosa" casa com "Gabriel Barbosa"');
  assert.equal(namesCompatible('G. Bontempo', 'Gabriel Bontempo'), true, '"G. Bontempo" casa com "Gabriel Bontempo"');
  assert.equal(namesCompatible('G. Barbosa', 'Gabriel Bontempo'), false, '"G. Barbosa" NÃO deve casar com "Gabriel Bontempo"');
  assert.equal(namesCompatible('J. Pedro', 'João Pedro'), true, '"J. Pedro" casa com "João Pedro"');
  assert.equal(namesCompatible('J. Pedro', 'Pedro'), false, '"J. Pedro" NÃO deve casar com "Pedro"');
  assert.equal(namesCompatible('B. Henrique', 'Bruno Henrique'), true, '"B. Henrique" casa com "Bruno Henrique"');

  // 4. Nomes compostos com múltiplos tokens
  assert.equal(namesCompatible('Pedro Guilherme', 'Pedro Guilherme Abreu dos Santos'), true, 'Composto longo');
  assert.equal(namesCompatible('De Arrascaeta', 'Giorgian De Arrascaeta'), true, 'Sobrenome composto');
});

test('findBestPlayerMatch: seleção precisa no elenco e priorização de exatos e externalId', () => {
  const santosRoster = [
    { id: 'p_brazao', name: 'Gabriel Brazão', externalId: 'ext_brazao' },
    { id: 'p_bontempo', name: 'Gabriel Bontempo', externalId: 'ext_bontempo' },
    { id: 'p_menino', name: 'Gabriel Menino', externalId: 'ext_menino' },
    { id: 'p_gabriel', name: 'Gabriel', externalId: 'ext_gabriel' }
  ];

  // Cenário 1: No jogo do Santos, quando "Gabriel" faz o gol, deve selecionar Gabriel, NUNCA Gabriel Bontempo!
  const matchedGabriel = findBestPlayerMatch('Gabriel', '', '', santosRoster);
  assert.ok(matchedGabriel, 'Deve encontrar um jogador');
  assert.equal(matchedGabriel.id, 'p_gabriel', 'Deve selecionar "Gabriel", e NÃO "Gabriel Bontempo"');
  assert.equal(matchedGabriel.name, 'Gabriel');

  // Cenário 2: Se vier com externalId, deve respeitar imediatamente
  const matchedById = findBestPlayerMatch('G. Bontempo', 'ext_bontempo', '', santosRoster);
  assert.equal(matchedById.id, 'p_bontempo');

  // Cenário 3: No Flamengo, quando "Pedro" sai na substituição, NUNCA deve pegar "João Pedro"
  const flamengoRoster = [
    { id: 'p_joao_pedro', name: 'João Pedro', number: '1', position: 'GK', externalId: 'ext_jp' },
    { id: 'p_pedro_assis', name: 'Pedro Assis', number: '39', position: 'MF', externalId: 'ext_pa' },
    { id: 'p_pedro', name: 'Pedro', number: '9', position: 'FW', externalId: 'ext_pedro' }
  ];

  const matchedPedro = findBestPlayerMatch('Pedro', 'ext_pedro', '', flamengoRoster);
  assert.equal(matchedPedro.id, 'p_pedro', 'Deve selecionar "Pedro" pelo externalId');

  // Mesmo se vier apenas o nome "Pedro" sem ID externo:
  const matchedPedroByName = findBestPlayerMatch('Pedro', '', '', flamengoRoster);
  assert.equal(matchedPedroByName.id, 'p_pedro', 'Deve selecionar "Pedro" pelo match exato, e NUNCA "João Pedro"');

  // Cenário 4: Se o jogador procurado for "Pedro" e no time só houver "João Pedro" e "Pedro Assis" (sem match exato):
  const rosterWithoutPedro = [
    { id: 'p_joao_pedro', name: 'João Pedro', number: '1', position: 'GK' },
    { id: 'p_pedro_assis', name: 'Pedro Assis', number: '39', position: 'MF' }
  ];
  const unmatched = findBestPlayerMatch('Pedro', '', '', rosterWithoutPedro);
  assert.equal(unmatched, null, 'Não deve chutar nem substituir arbitrariamente por João Pedro');
});
