'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const net = require('node:net');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');

const projectRoot = path.resolve(__dirname, '..');
const port = 48800 + Math.floor(Math.random() * 1000);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-subs-extreme-'));
let childServer = null;

// Carrega regras de negócio no contexto vm
function loadRules() {
  const sandbox = { window: {}, Date, Math, JSON, Number, String, Object, Array, Set, Map };
  const context = vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/control-rules.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  }
  return sandbox.window.PlacarRules;
}

const rules = loadRules();

// Helper de requisições HTTP JSON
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

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${origin}/api/state`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  throw new Error('Servidor de teste não iniciou a tempo.');
}

function freePort() {
  return new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.unref();
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const address = socket.address();
      socket.close(() => resolve(address.port));
    });
  });
}

// Cliente CDP mínimo para automação direta do Chrome
class CdpClient {
  constructor(url) {
    this.url = url;
    this.nextId = 1;
    this.pending = new Map();
    this.socket = null;
  }

  async connect() {
    this.socket = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.socket.once('open', resolve);
      this.socket.once('error', reject);
    });
    this.socket.on('message', data => {
      let message;
      try { message = JSON.parse(String(data)); } catch { return; }
      if (!message.id || !this.pending.has(message.id)) return;
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message || 'Falha no CDP'));
      else pending.resolve(message.result || {});
    });
    this.socket.on('close', () => {
      for (const pending of this.pending.values()) pending.reject(new Error('Aba CDP fechada'));
      this.pending.clear();
    });
  }

  call(method, params = {}) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('CDP desconectado'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try { if (this.socket) this.socket.close(); } catch {}
  }
}

const MATCH_URL = 'https://www.sofascore.com/pt/football/match/fluminense-EV9L3kU4-santos-n3QdnjFB/MF0OCIC6#id:MF0OCIC6';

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
  { number: '2', name: 'Luan Peres', position: 'DF' },
  { number: '33', name: 'Barreal A.', position: 'DF' },
  { number: '8', name: 'Gabriel Bontempo', position: 'MF' },
  { number: '6', name: 'Gustavo Henrique', position: 'MF' },
  { number: '11', name: 'Coutinho', position: 'MF' },
  { number: '10', name: 'Neymar', position: 'FW' },
  { number: '7', name: 'Everton', position: 'FW' },
  { number: '9', name: 'Gabriel', position: 'FW' }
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
    bench: []
  }
};

test.before(async () => {
  childServer = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', PLACAR_DATA_ROOT: dataRoot },
    stdio: 'ignore'
  });
  await waitForServer();
});

test.after(() => {
  if (childServer) childServer.kill();
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
});

test.beforeEach(async () => {
  await json('/api/reset', { method: 'POST' });
});

test('Bateria 2 - Cenário 1: Reserva não listado que entra no jogo (criação dinâmica sem crash)', async () => {
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL } });

  const initialPayload = {
    url: MATCH_URL,
    homeName: 'Fluminense',
    awayName: 'Santos',
    homeExternalId: 'EV9L3kU4',
    awayExternalId: 'n3QdnjFB',
    scoreHome: 1,
    scoreAway: 0,
    period: '1º tempo',
    clock: '12:30',
    lineups: matchLineups,
    substitutions: []
  };

  await jsonPost('/api/sofascore', initialPayload);

  // Agora envia uma substituição onde o atleta que entra NÃO consta no banco ('99' 'Atleta Revelação')
  // Substitui Acosta L. (slot 8)
  const unlistedSubPayload = {
    url: MATCH_URL,
    homeName: 'Fluminense',
    awayName: 'Santos',
    homeExternalId: 'EV9L3kU4',
    awayExternalId: 'n3QdnjFB',
    substitutions: [
      {
        key: 'sub_flu_unlisted_55',
        side: 'home',
        minute: '55',
        outNumber: '32',
        outName: 'Acosta L.',
        inNumber: '99',
        inName: 'Atleta Revelação'
      }
    ]
  };

  await jsonPost('/api/sofascore', unlistedSubPayload);

  const state = await json('/api/state');
  const homeLineup = state.lineups.home;

  // Verifica que o titular na vaga do Acosta L. (slot 8) agora é o atleta revelação
  assert.equal(homeLineup.starters[8].name, 'Atleta Revelação');
  assert.equal(homeLineup.starters[8].number, '99');
  assert.equal(homeLineup.starters[8].position, 'MF', 'Herdou a posição do titular substituído');

  // O banco de reservas NÃO deve ter sido corrompido nem ter tido atletas removidos indevidamente
  assert.equal(homeLineup.bench.length, fluBench.length, 'O banco manteve seus 6 reservas originais intactos');
  assert.equal(homeLineup.bench[0].name, 'Ganso');

  // O atleta substituído foi para subbedOff
  assert.equal(homeLineup.subbedOff.length, 1);
  assert.equal(homeLineup.subbedOff[0].name, 'Acosta L.');

  // O registro no subLog tem benchIndex: -1 (pois veio de fora do banco)
  assert.equal(homeLineup.subLog.length, 1);
  assert.equal(homeLineup.subLog[0].pairs[0].slot, 8);
  assert.equal(homeLineup.subLog[0].pairs[0].benchIndex, -1);
  assert.equal(homeLineup.subLog[0].pairs[0].out.name, 'Acosta L.');
  assert.equal(homeLineup.subLog[0].pairs[0].in.name, 'Atleta Revelação');
});

test('Bateria 2 - Cenário 2: Desfazer substituição de reserva não listado', async () => {
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL } });

  await jsonPost('/api/sofascore', {
    url: MATCH_URL,
    homeName: 'Fluminense',
    awayName: 'Santos',
    homeExternalId: 'EV9L3kU4',
    awayExternalId: 'n3QdnjFB',
    lineups: matchLineups,
    substitutions: []
  });

  await jsonPost('/api/sofascore', {
    url: MATCH_URL,
    homeName: 'Fluminense',
    awayName: 'Santos',
    homeExternalId: 'EV9L3kU4',
    awayExternalId: 'n3QdnjFB',
    substitutions: [
      {
        key: 'sub_flu_unlisted_55',
        side: 'home',
        minute: '55',
        outNumber: '32',
        outName: 'Acosta L.',
        inNumber: '99',
        inName: 'Atleta Revelação'
      }
    ]
  });

  const state = await json('/api/state');
  const homeLineup = state.lineups.home;

  // Executa regras de desfazer
  const undone = rules.undoSubstitutions(homeLineup);
  assert.ok(undone, 'undoSubstitutions retornou lineup revertido');

  // Titular original voltou para sua posição (slot 8)
  assert.equal(undone.starters[8].name, 'Acosta L.');
  assert.equal(undone.starters[8].number, '32');

  // Reserva não listado NÃO foi inserido no banco
  assert.equal(undone.bench.length, fluBench.length);
  assert.equal(undone.bench[0].name, 'Ganso');

  // SubbedOff e subLog limpos
  assert.equal(undone.subbedOff.length, 0);
  assert.equal(undone.subLog.length, 0);

  // Aplica o patch no servidor para sincronizar
  await jsonPost('/api/patch', {
    lineups: {
      home: {
        starters: undone.starters,
        bench: undone.bench,
        subbedOff: undone.subbedOff,
        subLog: undone.subLog
      }
    }
  });

  const stateAfter = await json('/api/state');
  assert.equal(stateAfter.lineups.home.starters[8].name, 'Acosta L.');
});

test('Bateria 2 - Cenário 3: Substituição tripla simultânea pelo alimentador (mesmo payload)', async () => {
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL } });

  await jsonPost('/api/sofascore', {
    url: MATCH_URL,
    homeName: 'Fluminense',
    awayName: 'Santos',
    homeExternalId: 'EV9L3kU4',
    awayExternalId: 'n3QdnjFB',
    lineups: matchLineups,
    substitutions: []
  });

  // Envia substituição tripla simultânea na mesma parada técnica (aos 65')
  // 1: Acosta L. (slot 8) -> Ganso (banco 0)
  // 2: Nonato (slot 6) -> Martinelli (banco 2)
  // 3: Castillo R. (slot 10) -> Cano G. (banco 4)
  const tripleSubPayload = {
    url: MATCH_URL,
    homeName: 'Fluminense',
    awayName: 'Santos',
    homeExternalId: 'EV9L3kU4',
    awayExternalId: 'n3QdnjFB',
    substitutions: [
      {
        key: 'sub_flu_65_1',
        side: 'home',
        minute: '65',
        outNumber: '32',
        outName: 'Acosta L.',
        inNumber: '10',
        inName: 'Ganso'
      },
      {
        key: 'sub_flu_65_2',
        side: 'home',
        minute: '65',
        outNumber: '16',
        outName: 'Nonato',
        inNumber: '8',
        inName: 'Martinelli'
      },
      {
        key: 'sub_flu_65_3',
        side: 'home',
        minute: '65',
        outNumber: '19',
        outName: 'Castillo R.',
        inNumber: '14',
        inName: 'Cano G.'
      }
    ]
  };

  await jsonPost('/api/sofascore', tripleSubPayload);

  const state = await json('/api/state');
  const homeLineup = state.lineups.home;

  // Confirma os 3 novos titulares nos seus respectivos slots
  assert.equal(homeLineup.starters[8].name, 'Ganso');
  assert.equal(homeLineup.starters[8].number, '10');
  assert.equal(homeLineup.starters[6].name, 'Martinelli');
  assert.equal(homeLineup.starters[6].number, '8');
  assert.equal(homeLineup.starters[10].name, 'Cano G.');
  assert.equal(homeLineup.starters[10].number, '14');

  // Confirma que os 3 reservas foram removidos do banco (sobraram 3)
  assert.equal(homeLineup.bench.length, 3);
  const remainingBench = homeLineup.bench.map(p => p.name);
  assert.ok(!remainingBench.includes('Ganso'));
  assert.ok(!remainingBench.includes('Martinelli'));
  assert.ok(!remainingBench.includes('Cano G.'));
  assert.ok(remainingBench.includes('John Kennedy'));

  // Confirma que os 3 titulares saíram para subbedOff
  assert.equal(homeLineup.subbedOff.length, 3);
  const offNames = homeLineup.subbedOff.map(p => p.name);
  assert.ok(offNames.includes('Acosta L.'));
  assert.ok(offNames.includes('Nonato'));
  assert.ok(offNames.includes('Castillo R.'));

  // Confirma que subLog gravou a leva atômica com 3 pares
  assert.equal(homeLineup.subLog.length, 1);
  assert.equal(homeLineup.subLog[0].pairs.length, 3);

  // Confirma evento visual subShow gerado com os 3 pares ordenados
  const subShow = state.visual.subShow;
  assert.ok(subShow, 'subShow foi gerado');
  assert.equal(subShow.side, 'home');
  assert.equal(subShow.pairs.length, 3);
  assert.equal(subShow.pairs[0].inName, 'Ganso');
  assert.equal(subShow.pairs[1].inName, 'Martinelli');
  assert.equal(subShow.pairs[2].inName, 'Cano G.');
});

test('Bateria 2 - Cenário 4: Desfazer substituição tripla simultânea', async () => {
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL } });

  await jsonPost('/api/sofascore', {
    url: MATCH_URL,
    homeName: 'Fluminense',
    awayName: 'Santos',
    homeExternalId: 'EV9L3kU4',
    awayExternalId: 'n3QdnjFB',
    lineups: matchLineups,
    substitutions: []
  });

  await jsonPost('/api/sofascore', {
    url: MATCH_URL,
    homeName: 'Fluminense',
    awayName: 'Santos',
    homeExternalId: 'EV9L3kU4',
    awayExternalId: 'n3QdnjFB',
    substitutions: [
      {
        key: 'sub_flu_65_1',
        side: 'home',
        minute: '65',
        outNumber: '32',
        outName: 'Acosta L.',
        inNumber: '10',
        inName: 'Ganso'
      },
      {
        key: 'sub_flu_65_2',
        side: 'home',
        minute: '65',
        outNumber: '16',
        outName: 'Nonato',
        inNumber: '8',
        inName: 'Martinelli'
      },
      {
        key: 'sub_flu_65_3',
        side: 'home',
        minute: '65',
        outNumber: '19',
        outName: 'Castillo R.',
        inNumber: '14',
        inName: 'Cano G.'
      }
    ]
  });

  const state = await json('/api/state');
  const homeLineup = state.lineups.home;

  const undone = rules.undoSubstitutions(homeLineup);
  assert.ok(undone, 'undoSubstitutions reverteu a leva tripla');

  // Todos os 3 titulares originais voltam aos seus respectivos slots
  assert.equal(undone.starters[8].name, 'Acosta L.');
  assert.equal(undone.starters[6].name, 'Nonato');
  assert.equal(undone.starters[10].name, 'Castillo R.');

  // Todos os 3 reservas retornam ao banco
  assert.equal(undone.bench.length, fluBench.length);
  const benchNames = undone.bench.map(p => p.name);
  assert.ok(benchNames.includes('Ganso'));
  assert.ok(benchNames.includes('Martinelli'));
  assert.ok(benchNames.includes('Cano G.'));

  // SubbedOff e subLog limpos
  assert.equal(undone.subbedOff.length, 0);
  assert.equal(undone.subLog.length, 0);
});

test('Bateria 2 - Cenário 4b: voltar de Manual para SofaScore relê o time e refaz a troca', async () => {
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL } });
  const base = { url: MATCH_URL, homeName: 'Fluminense', awayName: 'Santos', homeExternalId: 'EV9L3kU4', awayExternalId: 'n3QdnjFB' };
  await jsonPost('/api/sofascore', { ...base, lineups: matchLineups, substitutions: [] });
  await jsonPost('/api/sofascore', { ...base, substitutions: [{ key: 'sub_ganso_60', side: 'home', minute: '60', outNumber: '32', outName: 'Acosta L.', inNumber: '10', inName: 'Ganso' }] });
  let home = (await json('/api/state')).lineups.home;
  assert.equal(home.starters[8].name, 'Ganso');

  // Operador edita à mão (vira Manual) e depois volta para "SofaScore automático" (como o Preparar faz).
  home.starters[2] = { ...home.starters[2], name: 'Nome Errado' };
  await jsonPost('/api/patch', { lineups: { home: { ...home, source: 'manual' } } });
  home = (await json('/api/state')).lineups.home;
  await jsonPost('/api/patch', { lineups: { home: { ...rules.rearmFeedSubs(home), source: 'sofascore' } } });
  await jsonPost('/api/sofascore', { ...base, lineups: matchLineups, substitutions: [] });

  home = (await json('/api/state')).lineups.home;
  assert.equal(home.starters[2].name, fluStarters[2].name, 'o time veio de novo do SofaScore');
  assert.equal(home.starters[8].name, 'Ganso', 'a troca foi refeita');
  assert.ok(!home.bench.some(player => player.name === 'Ganso'), 'Ganso saiu do banco');
});

test('Bateria 2 - Cenário 4d: a troca do SofaScore leva o minuto do lance (não o do relógio quando chegou)', async () => {
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL } });
  const base = { url: MATCH_URL, homeName: 'Fluminense', awayName: 'Santos', homeExternalId: 'EV9L3kU4', awayExternalId: 'n3QdnjFB' };
  await jsonPost('/api/sofascore', { ...base, lineups: matchLineups, substitutions: [] });
  await jsonPost('/api/sofascore', { ...base, substitutions: [{ key: 'sub_min_55', side: 'home', minute: '55', outNumber: '32', outName: 'Acosta L.', inNumber: '10', inName: 'Ganso' }, { key: 'sub_min_90', side: 'home', minute: '90+2', outNumber: '30', outName: 'Soteldo Y.', inNumber: '9', inName: 'John Kennedy' }] });
  const state = await json('/api/state');
  const pairs = state.visual.subShow.events.flatMap(event => event.pairs);
  assert.deepEqual(pairs.map(pair => pair.minute), ["55'", "90+2'"]);
  const last = state.events.items.filter(item => item.type === 'sub').pop();
  assert.deepEqual(last.data.events.flatMap(event => event.pairs).map(pair => pair.minute), ["55'", "90+2'"]);
  const game = state.games.items.find(item => item.id === state.games.activeId);
  assert.deepEqual(game.sofascore.subList.map(sub => [sub.inName, sub.minute]), [['Ganso', "55'"], ['John Kennedy', "90+2'"]]);
});

test('Bateria 2 - Cenário 4e: lista de gols do SofaScore guardada já na primeira leitura (autor e minuto)', async () => {
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL } });
  const base = { url: MATCH_URL, homeName: 'Fluminense', awayName: 'Santos', homeExternalId: 'EV9L3kU4', awayExternalId: 'n3QdnjFB' };
  await jsonPost('/api/sofascore', { ...base, scoreHome: 1, scoreAway: 0, lineups: matchLineups, substitutions: [], goals: [{ key: 'g1', side: 'home', minute: 38, playerName: 'Ganso', number: '10' }] });
  const state = await json('/api/state');
  const game = state.games.items.find(item => item.id === state.games.activeId);
  assert.deepEqual(game.sofascore.goalList.map(goal => [goal.side, goal.name, goal.minute]), [['home', 'Ganso', "38'"]]);
});

test('Bateria 2 - Cenário 4f: trocas chegam da mais nova para a mais antiga — quem entrou e depois saiu não fica em dois lugares', async () => {
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL } });
  const base = { url: MATCH_URL, homeName: 'Fluminense', awayName: 'Santos', homeExternalId: 'EV9L3kU4', awayExternalId: 'n3QdnjFB' };
  await jsonPost('/api/sofascore', { ...base, lineups: matchLineups, substitutions: [] });
  // Como o SofaScore manda: 77' (Ganso sai) antes de 46' (Ganso entra no lugar de Acosta).
  await jsonPost('/api/sofascore', { ...base, substitutions: [
    { key: 'sub_77', side: 'home', minute: 77, outNumber: '10', outName: 'Ganso', inNumber: '9', inName: 'John Kennedy' },
    { key: 'sub_46', side: 'home', minute: 46, outNumber: '32', outName: 'Acosta L.', inNumber: '10', inName: 'Ganso' }
  ] });
  const home = (await json('/api/state')).lineups.home;
  const names = home.starters.map(player => player.name);
  assert.ok(names.includes('John Kennedy'), JSON.stringify(names));
  assert.ok(!names.includes('Ganso') && !names.includes('Acosta L.'), JSON.stringify(names));
  assert.deepEqual(home.subbedOff.map(player => player.name), ['Acosta L.', 'Ganso']);
});

test('Bateria 2 - Cenário 4g: relógio correndo não pula com a leitura do SofaScore (diferença pequena); acerto grande corrige', async () => {
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL } });
  const base = { url: MATCH_URL, homeName: 'Fluminense', awayName: 'Santos', homeExternalId: 'EV9L3kU4', awayExternalId: 'n3QdnjFB', period: '1º tempo' };
  await jsonPost('/api/sofascore', { ...base, clock: '20:00' });
  await jsonPost('/api/sofascore', { ...base, clock: '20:00' });
  const first = (await json('/api/state')).match.clock;
  assert.equal(first.running, true);
  await new Promise(resolve => setTimeout(resolve, 1300));
  // Leitura um segundo "adiantada" (o SofaScore mostra segundos inteiros): o relógio segue contando sozinho.
  await jsonPost('/api/sofascore', { ...base, clock: '20:02' });
  const kept = (await json('/api/state')).match.clock;
  assert.deepEqual([kept.seconds, kept.startedAt], [first.seconds, first.startedAt], 'não reinicia por 1 segundo');
  // Diferença grande (acerto de verdade): corrige.
  await jsonPost('/api/sofascore', { ...base, clock: '25:00' });
  const fixed = (await json('/api/state')).match.clock;
  assert.equal(fixed.seconds, 25 * 60);
});

test('Bateria 2 - Cenário 4h: foto do Banco tem prioridade sobre a do SofaScore', async () => {
  const state = await json('/api/state');
  const photo = 'data:image/png;base64,iVBORw0KGgo=';
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL }, catalog: { ...state.catalog,
    teams: [...(state.catalog.teams || []), { id: 'flu', name: 'Fluminense', type: 'club', placeId: 'other', externalId: 'EV9L3kU4', externalIds: { sofascore: 'EV9L3kU4' }, playerIds: ['ganso'] }],
    players: [...(state.catalog.players || []), { id: 'ganso', name: 'Ganso', number: '10', position: 'MF', photo, memberships: [{ teamId: 'flu', number: '10', position: 'MF', photo: '' }] }] } });
  const base = { url: MATCH_URL, homeName: 'Fluminense', awayName: 'Santos', homeExternalId: 'EV9L3kU4', awayExternalId: 'n3QdnjFB' };
  const proxied = '/api/image-proxy?url=https%3A%2F%2Fimg.sofascore.com%2Fapi%2Fv1%2Fplayer%2F1%2Fimage';
  const lineups = { home: { ...matchLineups.home, bench: matchLineups.home.bench.map(player => ({ ...player, photo: proxied })) }, away: matchLineups.away };
  await jsonPost('/api/sofascore', { ...base, lineups, substitutions: [] });
  const home = (await json('/api/state')).lineups.home;
  assert.equal(home.bench.find(player => player.name === 'Ganso').photo, photo, 'a do Banco vale');
  assert.equal(home.bench.find(player => player.name === 'John Kennedy').photo, proxied, 'sem foto no Banco, a do SofaScore');
});

test('Bateria 2 - Cenário 4c: máximo de reservas (começa em 12; aumentar deixa entrar mais na próxima leitura)', async () => {
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL } });
  const base = { url: MATCH_URL, homeName: 'Fluminense', awayName: 'Santos', homeExternalId: 'EV9L3kU4', awayExternalId: 'n3QdnjFB' };
  const bigBench = Array.from({ length: 15 }, (_, index) => ({ number: String(40 + index), name: `Reserva ${index + 1}`, position: 'MF' }));
  const lineups = { home: { ...matchLineups.home, bench: bigBench }, away: matchLineups.away };
  await jsonPost('/api/sofascore', { ...base, lineups, substitutions: [] });
  let home = (await json('/api/state')).lineups.home;
  assert.equal(home.benchMax, 12);
  assert.equal(home.bench.length, 12);
  await jsonPost('/api/patch', { lineups: { home: { ...home, benchMax: 15 } } });
  await jsonPost('/api/sofascore', { ...base, lineups, substitutions: [] });
  home = (await json('/api/state')).lineups.home;
  assert.equal(home.benchMax, 15);
  assert.equal(home.bench.length, 15);
});

test('Bateria 2 - Cenário 5: Verificação visual e renderização real no Google Chrome (CDP)', async t => {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (!fs.existsSync(chromePath)) {
    t.skip('Google Chrome não encontrado em Program Files');
    return;
  }

  const chromeDebugPort = await freePort();
  const chromeProfile = path.join(os.tmpdir(), `chrome-test-profile-${Date.now()}`);
  fs.mkdirSync(chromeProfile, { recursive: true });

  const chromeProc = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${chromeDebugPort}`,
    `--user-data-dir=${chromeProfile}`,
    '--no-first-run',
    '--disable-gpu',
    '--mute-audio',
    '--window-size=1920,1080',
    'about:blank'
  ], { windowsHide: true });

  try {
    // Aguarda Chrome iniciar
    let versionOk = false;
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 100));
      try {
        const res = await fetch(`http://127.0.0.1:${chromeDebugPort}/json/version`);
        if (res.ok) { versionOk = true; break; }
      } catch {}
    }
    assert.ok(versionOk, 'Chrome respondeu via CDP');

    // Abre aba no overlay.html
    const overlayUrl = `${origin}/overlay.html`;
    const tabTarget = await (await fetch(`http://127.0.0.1:${chromeDebugPort}/json/new?${encodeURIComponent(overlayUrl)}`, { method: 'PUT' })).json();
    assert.ok(tabTarget.webSocketDebuggerUrl, 'Aba criada com debugger URL');

    const client = new CdpClient(tabTarget.webSocketDebuggerUrl);
    await client.connect();

    await client.call('Runtime.enable');
    await client.call('Page.enable');
    await client.call('Emulation.setDeviceMetricsOverride', {
      width: 1920,
      height: 1080,
      deviceScaleFactor: 1,
      mobile: false
    });

    // Aguarda o script do overlay carregar
    let overlayReady = false;
    for (let i = 0; i < 50; i++) {
      const evalRes = await client.call('Runtime.evaluate', {
        expression: 'Boolean(window.PlacarModel3 && window.PlacarModel3Render && document.getElementById("model3Root"))',
        returnByValue: true
      });
      if (evalRes && evalRes.result && evalRes.result.value) {
        overlayReady = true;
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(overlayReady, 'Overlay e PlacarModel3 carregados no Chrome');

    // Inicializa Modelo 3 TV no Chrome e testa dimensionamento de nomes longos
    const evalSetup = await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          const root = document.getElementById('model3Root');
          if (root) window.PlacarModel3.mount(root);

          // Ativa o modelo 3 com placar fechado visível
          window.PlacarModel3.render({
            home: { name: 'Fluminense', abbr: 'FLU', score: 1, crest: '', colors: { dark: '#006633', light: '#990000' } },
            away: { name: 'Santos', abbr: 'SAN', score: 0, crest: '', colors: { dark: '#000000', light: '#ffffff' } },
            clock: '65:00',
            period: '2T'
          }, { template: 'tv' });

          // Testa a função de escala fitFontSize com os nomes longos reais
          const { fitFontSize } = window.PlacarModel3Render;
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          const baseSize = 24;
          const maxWidth = 250; // SUB_NAME_WIDTH
          const family = '"Segoe UI", Arial, sans-serif';

          const names = [
            '17 AGUSTÍN CANOBBIO',
            '8 GABRIEL BONTEMPO',
            '4 LUCAS VERÍSSIMO',
            '21 PEDRO HENRIQUE DE OLIVEIRA SILVA'
          ];

          const results = names.map(text => {
            const size = fitFontSize(ctx, text, family, baseSize, maxWidth, 'bold ');
            ctx.font = 'bold ' + size + 'px ' + family;
            const measuredWidth = ctx.measureText(text).width;
            return {
              text,
              originalSize: baseSize,
              fittedSize: size,
              measuredWidth,
              fitsWithinBoundary: measuredWidth <= maxWidth + 0.1
            };
          });

          return results;
        })()
      `,
      returnByValue: true
    });

    const fontMetrics = evalSetup.result.value;
    assert.ok(Array.isArray(fontMetrics) && fontMetrics.length === 4);
    for (const metric of fontMetrics) {
      assert.ok(metric.fitsWithinBoundary, `Nome "${metric.text}" coube na largura máxima (${metric.measuredWidth} <= 250)`);
      if (metric.text.length > 20) {
        assert.ok(metric.fittedSize < metric.originalSize, `Nome longo "${metric.text}" teve fonte reduzida (${metric.fittedSize} < 24)`);
      }
    }

    // Agora simula o enfileiramento da substituição tripla na cena do Chrome
    await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          // Mostra o placar e dispara substituição tripla
          window.PlacarModel3.show();
          window.PlacarModel3.playSubstitution('home', [
            { outNumber: '32', outName: 'Acosta L.', inNumber: '17', inName: 'Agustín Canobbio' },
            { outNumber: '16', outName: 'Nonato', inNumber: '8', inName: 'Gabriel Bontempo' },
            { outNumber: '19', outName: 'Castillo R.', inNumber: '4', inName: 'Lucas Veríssimo' }
          ]);
        })()
      `
    });

    // Inspeciona estado da fila no Chrome
    const queueDebug = await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          const debug = window.PlacarModel3.debug();
          return {
            playing: debug.playing,
            goalsRemaining: debug.goals
          };
        })()
      `,
      returnByValue: true
    });

    // Como 'show()' iniciou 'entrando', a substituição tripla aguarda na fila como um GC só (3 barras empilhadas, 1.0.92)
    assert.equal(queueDebug.result.value.goalsRemaining, 1, 'Os 3 pares da substituição tripla aguardam num GC só');

    // Agora forçamos o final da transição para que a primeira substituição comece imediatamente
    await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          // Toca a substituição diretamente
          window.PlacarModel3.play('substituicao', {
            sub: { side: 'home', sub: { outNumber: '32', outName: 'Acosta L.', inNumber: '17', inName: 'Agustín Canobbio' } }
          });
        })()
      `
    });

    const activeDebug = await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          const debug = window.PlacarModel3.debug();
          return {
            playing: debug.playing,
            sub: debug.sub
          };
        })()
      `,
      returnByValue: true
    });

    assert.equal(activeDebug.result.value.playing, 'substituicao', 'A animação de substituição está tocando no Chrome');
    assert.equal(activeDebug.result.value.sub.side, 'home');
    assert.equal(activeDebug.result.value.sub.inName, 'Agustín Canobbio');

    // Aguarda 1 segundo da animação no Chrome para atingir quadro representativo
    await new Promise(r => setTimeout(r, 1000));

    // Captura screenshot real no Google Chrome via CDP
    const screenshot = await client.call('Page.captureScreenshot', { format: 'png' });
    assert.ok(screenshot.data, 'Screenshot capturado pelo Chrome');

    const artifactPath = path.join(os.tmpdir(), 'chrome-model3-subs-extreme.png');
    fs.writeFileSync(artifactPath, Buffer.from(screenshot.data, 'base64'));
    assert.ok(fs.existsSync(artifactPath), 'Arquivo do screenshot gravado no diretório de artefatos');

    client.close();
  } finally {
    chromeProc.kill();
    try { fs.rmSync(chromeProfile, { recursive: true, force: true }); } catch {}
  }
});

test('Bateria 2 - Cenário 4i: gol contra do SofaScore — gol do time beneficiado, autor procurado no outro time e marcado', async () => {
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL }, match: { scoreHome: 0, scoreAway: 0 } });
  const base = { url: MATCH_URL, homeName: 'Fluminense', awayName: 'Santos', homeExternalId: 'EV9L3kU4', awayExternalId: 'n3QdnjFB' };
  await jsonPost('/api/sofascore', { ...base, scoreHome: 0, scoreAway: 0, lineups: matchLineups, substitutions: [], goals: [] });
  await jsonPost('/api/sofascore', { ...base, scoreHome: 1, scoreAway: 0, lineups: matchLineups, substitutions: [], goals: [{ key: 'og1', side: 'home', minute: 20, playerName: 'Rodinei', type: 'ownGoal' }] });
  const state = await json('/api/state');
  const game = state.games.items.find(item => item.id === state.games.activeId);
  assert.deepEqual(game.sofascore.goalList.map(goal => [goal.side, goal.name, goal.number, goal.ownGoal]), [['home', 'Rodinei', '23', true]]);
  assert.deepEqual([state.visual.scorerShow.side, state.visual.scorerShow.name, state.visual.scorerShow.number, state.visual.scorerShow.ownGoal], ['home', 'Rodinei', '23', true]);
});

test('Bateria 2 - Cenário 4j: cartões — minuto corrigido não duplica, amarelo virando vermelho toca o vermelho, vermelho no banco não conta', async () => {
  await jsonPost('/api/patch', { sofascore: { url: MATCH_URL }, match: { scoreHome: 0, scoreAway: 0 } });
  const base = { url: MATCH_URL, homeName: 'Fluminense', awayName: 'Santos', homeExternalId: 'EV9L3kU4', awayExternalId: 'n3QdnjFB', scoreHome: 0, scoreAway: 0, lineups: matchLineups, substitutions: [], goals: [] };
  const card = (id, minute, cardType, name, number, side = 'away') => ({ id, key: `sofa_card_${id}_${side}_${minute}`, side, minute, playerName: name, number, cardType, hasPlayer: true });
  // Primeira leitura: Rodinei já com amarelo (chave do formato antigo, com o minuto).
  await jsonPost('/api/sofascore', { ...base, cards: [card('c1', 30, 'yellow', 'Rodinei', '23')], redCardsHome: 0, redCardsAway: 0 });
  const cardsShown = async () => (await json('/api/state')).events.items.filter(item => item.type === 'card');
  const before = (await cardsShown()).length;

  // O SofaScore corrige o minuto (30 → 32): não é cartão novo.
  await jsonPost('/api/sofascore', { ...base, cards: [card('c1', 32, 'yellow', 'Rodinei', '23')], redCardsHome: 0, redCardsAway: 0 });
  assert.equal((await cardsShown()).length, before, 'minuto corrigido não toca de novo');

  // VAR: o mesmo lance vira vermelho direto → toca o vermelho e o amarelo sai da conta do jogador.
  await jsonPost('/api/sofascore', { ...base, cards: [card('c1', 32, 'red', 'Rodinei', '23')], redCardsHome: 0, redCardsAway: 1 });
  let state = await json('/api/state');
  const last = state.events.items.filter(item => item.type === 'card').pop();
  assert.deepEqual([last.data.type, last.data.name], ['red', 'Rodinei']);
  assert.equal(state.lineups.away.starters.find(player => player.name === 'Rodinei').yellowCards, 0, 'amarelo convertido não fica');
  assert.equal(state.teams.away.redCards, 1);
  // A leitura seguinte (mesmo vermelho) não toca outra vez.
  await jsonPost('/api/sofascore', { ...base, cards: [card('c1', 32, 'red', 'Rodinei', '23')], redCardsHome: 0, redCardsAway: 1 });
  assert.equal((await cardsShown()).length, before + 1);
});
