'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const serverFile = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');

test('Bug 1: Preservação da posição (x, y, scale) ao trocar o modelo do placar', () => {
  const scenesJs = fs.readFileSync(path.join(__dirname, '../public/js/scenes.js'), 'utf8');
  // Verifica que o evento de troca de template não sobrescreve x, y, scale com zeros
  assert.doesNotMatch(scenesJs, /visual\.modules\.scoreboard,\s*\{[^}]*x:\s*0,\s*y:\s*0,\s*scale:\s*1[^}]*\}/, 'não deve resetar x, y e scale para 0 e 1 ao trocar template');
  assert.match(scenesJs, /visual\.modules\.scoreboard\.template\s*=\s*\['linha',\s*'geometrico',\s*'soma',\s*'sportv'\]\.includes/, 'deve apenas alterar o campo template');
});

test('Bug 2: Acréscimo limpo e não travado no Modelo 3', () => {
  const window = {};
  const context = vm.createContext({
    window,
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
    clearTimeout,
    performance: { now: () => 1000 }
  });

  const commonJs = fs.readFileSync(path.join(__dirname, '../public/js/common.js'), 'utf8');
  vm.runInContext(commonJs, context);
  const { model3Clock, model3Snapshot } = window.Placar;

  // Cenário 1: Jogo aos 46 minutos (passou de 45), mas sem acréscimo cadastrado (additionalTime = 0)
  const matchNoAdded = {
    period: 'FIRST_HALF',
    additionalTime: 0,
    clock: { seconds: 46 * 60, running: false, mode: 'countup', displayMode: 'continuous' }
  };
  const clockResultNoAdded = model3Clock(matchNoAdded, 1000);
  // Pedido do usuário (2026-10-30): a caixa entra aos 45:00 mesmo sem os minutos anunciados, com o relógio parado.
  assert.equal(clockResultNoAdded.stoppage.active, true, 'sem acréscimo anunciado a caixa entra do mesmo jeito');
  assert.equal(clockResultNoAdded.clock, '45:00', 'relógio para no fim do tempo regulamentar');

  // Cenário 2: Jogo aos 46 minutos com acréscimo de 3 minutos
  const matchWithAdded = {
    period: 'FIRST_HALF',
    additionalTime: 3,
    clock: { seconds: 46 * 60, running: false, mode: 'countup', displayMode: 'continuous' }
  };
  const clockResultWithAdded = model3Clock(matchWithAdded, 1000);
  assert.equal(clockResultWithAdded.stoppage.active, true, 'com acréscimo (>0) e tempo excedido, stoppage.active é verdadeiro');
  assert.equal(clockResultWithAdded.clock, '45:00', 'relógio principal congela no tempo regulamentar');
  assert.equal(clockResultWithAdded.stoppage.elapsed, '01:00', 'tempo corrido do acréscimo conta os segundos além do regulamentar');

  // Cenário 3: snapshot propaga gameId
  const game1 = { id: 'game_1', match: matchWithAdded, teams: {} };
  const snap1 = model3Snapshot(game1, 1000);
  assert.equal(snap1.gameId, 'game_1', 'model3Snapshot deve expor gameId');
  assert.equal(snap1.added, 3);

  // Cenário 4: Limpando o acréscimo (additionalTime = 0)
  const gameCleared = { id: 'game_1', match: matchNoAdded, teams: {} };
  const snapCleared = model3Snapshot(gameCleared, 1000);
  assert.equal(snapCleared.added, 0, 'added deve ser 0 quando additionalTime for 0');
  assert.equal(snapCleared.stoppage.active, true, 'sem minutos anunciados a caixa continua (+ 00:00)');
});

test('Bug 3: Notação de minutos em SofaScore não adianta cronômetro em 1 minuto', () => {
  // Extrai a função parseClockReading do server.js para testar isoladamente
  const context = vm.createContext({
    cleanText: (v, max) => String(v || '').slice(0, max).trim(),
    Math,
    Number,
    String
  });

  const extractParseClock = `
    ${serverFile.slice(serverFile.indexOf('function parseClockReading('), serverFile.indexOf('function parseClock('))}
  `;
  vm.runInContext(extractParseClock, context);
  const parseClockReading = context.parseClockReading;

  // 1' (início do jogo) -> deve ser 00:00 (0s), não 01:00 (60s)
  const r1 = parseClockReading("1'", 'minutes');
  assert.equal(r1.seconds, 0, "1' deve começar em 00:00 (0s)");
  assert.equal(r1.precision, 'minutes');

  // 46' (início do segundo tempo) -> deve ser 45:00 (2700s), não 46:00 (2760s)
  const r46 = parseClockReading("46'", 'minutes');
  assert.equal(r46.seconds, 45 * 60, "46' deve começar em 45:00 (2700s)");

  // 91' (início dos acréscimos do segundo tempo) -> deve ser 90:00 (5400s), não 91:00 (5460s)
  const r91 = parseClockReading("91'", 'minutes');
  assert.equal(r91.seconds, 90 * 60, "91' deve começar em 90:00 (5400s)");

  // Relógio com segundos exatos não deve ser afetado pela regra de minutos
  const rExact = parseClockReading("45:12");
  assert.equal(rExact.seconds, 45 * 60 + 12, "45:12 deve ser exatamente 2712s");
  assert.equal(rExact.precision, 'seconds');

  const rZero = parseClockReading("00:00");
  assert.equal(rZero.seconds, 0, "00:00 deve ser 0s");
});

test('Feature: Botão de resetar posição do placar (x: 0, y: 0, scale: 1)', () => {
  const controlHtml = fs.readFileSync(path.join(__dirname, '../public/control.html'), 'utf8');
  const scenesJs = fs.readFileSync(path.join(__dirname, '../public/js/scenes.js'), 'utf8');

  // Verifica elementos no HTML do painel
  assert.match(controlHtml, /id="resetScoreboardPosition"/, 'deve possuir o botão #resetScoreboardPosition no cabeçalho do card');
  assert.match(controlHtml, /id="resetScoreboardPositionPrecise"/, 'deve possuir o botão #resetScoreboardPositionPrecise no detalhe de ajuste fino');

  // Verifica handler no scenes.js
  assert.match(scenesJs, /function resetScoreboardPosition\(\)/, 'deve declarar a função resetScoreboardPosition');
  assert.match(scenesJs, /visual\.modules\.scoreboard\.x\s*=\s*0/, 'deve resetar x para 0');
  assert.match(scenesJs, /visual\.modules\.scoreboard\.y\s*=\s*0/, 'deve resetar y para 0');
  assert.match(scenesJs, /visual\.modules\.scoreboard\.scale\s*=\s*1/, 'deve resetar scale para 1');
  assert.match(scenesJs, /\$\('#resetScoreboardPosition'\)/, 'deve selecionar o botão principal');
  assert.match(scenesJs, /\$\('#resetScoreboardPositionPrecise'\)/, 'deve selecionar o botão secundário');
  assert.match(scenesJs, /resetScoreboardBtn\.addEventListener\('click',\s*resetScoreboardPosition\)/, 'deve conectar o listener no botão principal');
  assert.match(scenesJs, /resetScoreboardPreciseBtn\.addEventListener\('click',\s*resetScoreboardPosition\)/, 'deve conectar o listener no botão secundário');
});
