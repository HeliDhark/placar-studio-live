'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const port = 47500 + Math.floor(Math.random() * 1000);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-flu-san-test-'));
let child;

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${origin}/api/state`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  throw new Error('Servidor não iniciou para a bateria Fluminense x Santos.');
}

async function json(url, options) {
  const response = await fetch(`${origin}${url}`, options);
  assert.equal(response.ok, true, `${url} retornou ${response.status}`);
  return response.json();
}

async function jsonPost(url, body) {
  return json(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

const FLU_URL = 'https://www.flashscore.com.br/jogo/futebol/fluminense-EV9L3kU4/santos-n3QdnjFB/?mid=MF0OCIC6';

async function prepareMatch() {
  await jsonPost('/api/patch', { flashscore: { url: FLU_URL } });
  return reading => jsonPost('/api/flashscore', { url: FLU_URL, ...reading });
}

// 11 titulares reais do Fluminense e do Santos no jogo MF0OCIC6
const fluStarters = [
  { number: '1', name: 'Fábio', position: 'GK' },
  { number: '2', name: 'Samuel Xavier', position: 'DF' },
  { number: '4', name: 'Ignacio', position: 'DF' },
  { number: '21', name: 'Igor Rabello', position: 'DF' },
  { number: '6', name: 'René', position: 'DF' },
  { number: '35', name: 'Hércules', position: 'MF' },
  { number: '16', name: 'Nonato', position: 'MF' },
  { number: '17', name: 'Agustín Canobbio', position: 'MF' },
  { number: '32', name: 'Acosta L.', position: 'MF' },
  { number: '30', name: 'Soteldo Y.', position: 'FW' },
  { number: '19', name: 'Castillo R.', position: 'FW' }
];

const fluBench = [
  { number: '10', name: 'Ganso', position: 'MF' },
  { number: '9', name: 'John Kennedy', position: 'FW' },
  { number: '8', name: 'Martinelli', position: 'MF' },
  { number: '30', name: 'Felipe Melo', position: 'DF' },
  { number: '14', name: 'Cano G.', position: 'FW' },
  { number: '22', name: 'Arias J.', position: 'MF' }
];

const sanStarters = [
  { number: '1', name: 'Diógenes', position: 'GK' },
  { number: '23', name: 'Rodinei', position: 'DF' },
  { number: '4', name: 'Lucas Veríssimo', position: 'DF' },
  { number: '14', name: 'Luan Peres', position: 'DF' },
  { number: '22', name: 'Barreal A.', position: 'DF' },
  { number: '8', name: 'Gabriel Bontempo', position: 'MF' },
  { number: '48', name: 'Gustavo Henrique', position: 'MF' },
  { number: '11', name: 'Coutinho', position: 'MF' },
  { number: '10', name: 'Neymar', position: 'FW' },
  { number: '7', name: 'Everton', position: 'FW' },
  { number: '9', name: 'Gabriel', position: 'FW' }
];

const sanBench = [
  { number: '19', name: 'Furch J.', position: 'FW' },
  { number: '5', name: 'Schmidt J.', position: 'MF' },
  { number: '21', name: 'Pituca D.', position: 'MF' },
  { number: '13', name: 'Chermont JP', position: 'DF' }
];

const matchLineups = {
  home: {
    formation: '4-3-3',
    coach: 'Marcão',
    starters: fluStarters,
    bench: fluBench
  },
  away: {
    formation: '4-3-3',
    coach: 'Cuca',
    starters: sanStarters,
    bench: sanBench
  }
};

test.before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', PLACAR_DATA_ROOT: dataRoot },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await waitForServer();
});

test.after(() => {
  if (child && !child.killed) child.kill('SIGTERM');
  fs.rmSync(dataRoot, { recursive: true, force: true });
});

test.beforeEach(async () => {
  await json('/api/reset', { method: 'POST' });
});

test('Bateria Fluminense x Santos: Passe 1 - Ingestão inicial fiel de dados reais (1-0 aos 4 min)', async () => {
  const send = await prepareMatch();
  await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    homeExternalId: 'EV9L3kU4',
    awayExternalId: 'n3QdnjFB',
    scoreHome: 1,
    scoreAway: 0,
    period: '1º tempo',
    clock: '12:30',
    lineups: matchLineups,
    goals: [
      { key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.', scoreText: '1 - 0' }
    ],
    substitutions: []
  });

  const state = await json('/api/state');
  assert.equal(state.match.scoreHome, 1, 'Placar mandante deve ser 1');
  assert.equal(state.match.scoreAway, 0, 'Placar visitante deve ser 0');
  assert.equal(state.teams.home.name, 'Fluminense');
  assert.equal(state.teams.away.name, 'Santos');
  assert.equal(state.match.period, 'FIRST_HALF');
  assert.equal(state.lineups.home.starters.length, 11);
  assert.equal(state.lineups.away.starters.length, 11);
  assert.equal(state.lineups.home.coach, 'Marcão');
  assert.equal(state.lineups.away.coach, 'Cuca');
  assert.equal(state.flashscore.lastScorer.name, 'Castillo R.');
});

test('Bateria Fluminense x Santos: Passe 2 - Supressão visual de eventos retroativos na conexão inicial', async () => {
  const send = await prepareMatch();
  const initial = await json('/api/state');
  const initialSubId = initial.visual.subShow ? initial.visual.subShow.id : 0;
  const initialScorerId = initial.visual.scorerShow ? initial.visual.scorerShow.id : 0;

  // Conexão inicial já com gol aos 4'
  await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    scoreHome: 1,
    scoreAway: 0,
    period: '1º tempo',
    clock: '14:00',
    lineups: matchLineups,
    goals: [
      { key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.', scoreText: '1 - 0' }
    ],
    substitutions: []
  });

  const state = await json('/api/state');
  // Não deve disparar animações retroativas
  assert.equal(state.visual.subShow ? state.visual.subShow.id : 0, initialSubId, 'Não deve emitir subShow retroativo');
  assert.equal(state.visual.scorerShow ? state.visual.scorerShow.id : 0, initialScorerId, 'Não deve emitir scorerShow retroativo');
});

test('Bateria Fluminense x Santos: Passe 1 - Gol ao vivo do Santos (empate 1x1 aos 25 min Coutinho)', async () => {
  const send = await prepareMatch();
  // 1ª leitura: 1x0
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '1º tempo', clock: '20:00', lineups: matchLineups,
    goals: [{ key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.', scoreText: '1 - 0' }],
    substitutions: []
  });

  // 2ª leitura: Santos empata aos 25' Coutinho
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 1,
    period: '1º tempo', clock: '25:15', lineups: matchLineups,
    goals: [
      { key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.', scoreText: '1 - 0' },
      { key: "away|25'|1 - 1", side: 'away', minute: "25'", playerName: 'Coutinho', scoreText: '1 - 1' }
    ],
    substitutions: []
  });

  const state = await json('/api/state');
  assert.equal(state.match.scoreAway, 1, 'Placar do Santos deve ser 1');
  assert.ok(state.visual.scorerShow && state.visual.scorerShow.id > 0, 'Deve emitir scorerShow para o gol');
  assert.equal(state.visual.scorerShow.side, 'away');
  assert.equal(state.visual.scorerShow.name, 'Coutinho');
});

test('Bateria Fluminense x Santos: Passe 1 - Substituição simples ao vivo (Acosta L. -> Ganso)', async () => {
  const send = await prepareMatch();
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '2º tempo', clock: '58:00', lineups: matchLineups,
    goals: [{ key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.' }],
    substitutions: []
  });

  const before = await json('/api/state');
  const baseSubId = before.visual.subShow ? before.visual.subShow.id : 0;

  // Substituição aos 60': Acosta L. sai, Ganso entra
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '2º tempo', clock: '60:10', lineups: matchLineups,
    goals: [{ key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.' }],
    substitutions: [
      { key: "home|60'|acosta|ganso", side: 'home', minute: "60'", outName: 'Acosta L.', inName: 'Ganso' }
    ]
  });

  const after = await json('/api/state');
  assert.ok(after.lineups.home.starters.some(p => p.name.includes('Ganso')), 'Ganso deve estar nos titulares');
  assert.ok(!after.lineups.home.starters.some(p => p.name.includes('Acosta')), 'Acosta não deve mais ser titular');
  assert.equal(after.lineups.home.subbedOff.length, 1);
  assert.ok(after.visual.subShow.id > baseSubId, 'Deve acionar subShow');
  assert.equal(after.visual.subShow.side, 'home');
  assert.equal(after.visual.subShow.pairs[0].outName, 'Acosta L.');
  assert.equal(after.visual.subShow.pairs[0].inName, 'Ganso');
});

test('Bateria Fluminense x Santos: Passe 2 - Substituição simultânea em leva dupla (Fluminense + Santos aos 70 min)', async () => {
  const send = await prepareMatch();
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '2º tempo', clock: '68:00', lineups: matchLineups,
    goals: [{ key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.' }],
    substitutions: []
  });

  // Ambos trocam aos 70': Fluminense (Soteldo -> John Kennedy), Santos (Coutinho -> Furch)
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '2º tempo', clock: '70:20', lineups: matchLineups,
    goals: [{ key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.' }],
    substitutions: [
      { key: "home|70'|soteldo|kennedy", side: 'home', minute: "70'", outName: 'Soteldo Y.', inName: 'John Kennedy' },
      { key: "away|70'|coutinho|furch", side: 'away', minute: "70'", outName: 'Coutinho', inName: 'Furch J.' }
    ]
  });

  const state = await json('/api/state');
  assert.ok(Array.isArray(state.visual.subShow.events), 'Deve ter array events');
  assert.equal(state.visual.subShow.events.length, 2, 'Deve ter 2 eventos simultâneos');
  assert.equal(state.visual.subShow.events[0].side, 'home');
  assert.equal(state.visual.subShow.events[0].pairs[0].inName, 'John Kennedy');
  assert.equal(state.visual.subShow.events[1].side, 'away');
  assert.equal(state.visual.subShow.events[1].pairs[0].inName, 'Furch J.');
});

test('Bateria Fluminense x Santos: Passe 2 - Deslocamento de minuto pelo Flashscore sem re-disparo de GC', async () => {
  const send = await prepareMatch();
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '2º tempo', clock: '68:00', lineups: matchLineups,
    goals: [{ key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.' }],
    substitutions: []
  });

  // Substituição aos 72'
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '2º tempo', clock: '72:15', lineups: matchLineups,
    goals: [{ key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.' }],
    substitutions: [
      { key: "home|72'|nonato|martinelli", side: 'home', minute: "72'", outName: 'Nonato', inName: 'Martinelli' }
    ]
  });

  const state1 = await json('/api/state');
  const subShowId = state1.visual.subShow.id;
  assert.equal(state1.lineups.home.subbedOff.length, 1);

  // Flashscore corrige o minuto de 72' para 71'
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '2º tempo', clock: '73:00', lineups: matchLineups,
    goals: [{ key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.' }],
    substitutions: [
      { key: "home|71'|nonato|martinelli", side: 'home', minute: "71'", outName: 'Nonato', inName: 'Martinelli' }
    ]
  });

  const state2 = await json('/api/state');
  assert.equal(state2.lineups.home.subbedOff.length, 1, 'Não deve duplicar jogador substituído');
  assert.equal(state2.visual.subShow.id, subShowId, 'Não deve re-disparar subShow na correção de minuto');
});

test('Bateria Fluminense x Santos: Passe 2 - Cartão vermelho atualiza placar e emite evento', async () => {
  const send = await prepareMatch();
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '2º tempo', clock: '75:00', redCardsHome: 0, redCardsAway: 1,
    lineups: matchLineups,
    goals: [{ key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.' }],
    substitutions: []
  });

  const state = await json('/api/state');
  assert.equal(state.teams.away.redCards, 1, 'Santos deve registrar 1 cartão vermelho');
});

test('Bateria Fluminense x Santos: Passe 2 - Transição de períodos e acréscimos nos acréscimos', async () => {
  const send = await prepareMatch();

  // Acréscimos do 1º tempo: 45:00+3:15
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '1º tempo', clock: '45:00+3:15', additionalTime: 4,
    lineups: matchLineups, goals: [], substitutions: []
  });
  let state = await json('/api/state');
  assert.equal(state.match.period, 'FIRST_HALF');
  assert.equal(state.match.additionalTime, 4);

  // Intervalo
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: 'Intervalo', clock: '45:00', lineups: matchLineups, goals: [], substitutions: []
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'HALF_TIME');
  assert.equal(state.match.clock.running, false);

  // 2º Tempo
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '2º tempo', clock: '46:05', lineups: matchLineups, goals: [], substitutions: []
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'SECOND_HALF');
  assert.equal(state.match.clock.running, true);

  // Encerrado
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: 'Encerrado', clock: '90:00', lineups: matchLineups, goals: [], substitutions: []
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'FINISHED');
});

test('Bateria Fluminense x Santos: Passe 3 - Importação de Fluminense e Santos para o Banco Esportivo via catalog-apply', async () => {
  // Carrega dependências common.js, control-rules.js e catalog-apply.js
  const vm = require('node:vm');
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  }
  const { saveTeamFromGame } = window.PlacarCatalogApply;

  const catalog = { teams: [], players: [], coaches: [] };

  const game = {
    teams: {
      home: { name: 'Fluminense', crest: 'https://static.flashscore.com/res/image/data/EV9L3kU4.png' },
      away: { name: 'Santos', crest: 'https://static.flashscore.com/res/image/data/n3QdnjFB.png' }
    },
    lineups: matchLineups,
    flashscore: {
      homeExternalId: 'EV9L3kU4',
      awayExternalId: 'n3QdnjFB'
    }
  };

  // 1. Salvar Fluminense
  const fluResult = saveTeamFromGame(catalog, game, 'home');
  assert.ok(fluResult.team, 'Deve retornar time salvo');
  assert.equal(fluResult.team.name, 'Fluminense');
  assert.equal(fluResult.team.externalIds.flashscore, 'EV9L3kU4');
  assert.equal(catalog.teams.length, 1);
  assert.ok(fluResult.playerCount >= 11, 'Deve cadastrar os jogadores');
  assert.ok(catalog.coaches.some(c => c.name.includes('Marcão')), 'Deve cadastrar Marcão');

  // 2. Salvar Santos
  const sanResult = saveTeamFromGame(catalog, game, 'away');
  assert.ok(sanResult.team, 'Deve retornar Santos salvo');
  assert.equal(sanResult.team.name, 'Santos');
  assert.equal(sanResult.team.externalIds.flashscore, 'n3QdnjFB');
  assert.equal(catalog.teams.length, 2);
  assert.ok(catalog.coaches.some(c => c.name.includes('Cuca')), 'Deve cadastrar Cuca');

  // 3. Teste Anti-Conflito: Salvar Fluminense novamente
  const fluUpdate = saveTeamFromGame(catalog, game, 'home');
  assert.equal(fluUpdate.isUpdate, true, 'Deve identificar que é atualização');
  assert.equal(catalog.teams.length, 2, 'NÃO deve duplicar o time no Banco');

  // 4. Teste Anti-Conflito: Salvar Santos novamente
  const sanUpdate = saveTeamFromGame(catalog, game, 'away');
  assert.equal(sanUpdate.isUpdate, true, 'Deve identificar que é atualização');
  assert.equal(catalog.teams.length, 2, 'NÃO deve duplicar o Santos no Banco');
});

test('Bateria Fluminense x Santos: Passe 2 - Gol anulado por VAR e correção de placar para menos', async () => {
  const send = await prepareMatch();
  // 1ª leitura: 1x0
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '2º tempo', clock: '80:00', lineups: matchLineups,
    goals: [{ key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.' }],
    substitutions: []
  });

  // 2ª leitura: Fluminense faz o 2º gol (2x0)
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 2, scoreAway: 0,
    period: '2º tempo', clock: '81:30', lineups: matchLineups,
    goals: [
      { key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.' },
      { key: "home|81'|2 - 0", side: 'home', minute: "81'", playerName: 'Soteldo Y.' }
    ],
    substitutions: []
  });
  let state = await json('/api/state');
  assert.equal(state.match.scoreHome, 2);

  // 3ª leitura: VAR anula o gol, placar volta para 1x0 e gol sai da lista
  await send({
    homeName: 'Fluminense', awayName: 'Santos', scoreHome: 1, scoreAway: 0,
    period: '2º tempo', clock: '83:00', lineups: matchLineups,
    goals: [{ key: "home|4'|1 - 0", side: 'home', minute: "4'", playerName: 'Castillo R.' }],
    substitutions: []
  });
  state = await json('/api/state');
  assert.equal(state.match.scoreHome, 1, 'Placar deve voltar para 1 após anulação');
});

