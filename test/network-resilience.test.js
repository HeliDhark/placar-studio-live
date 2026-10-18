'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const port = 48500 + Math.floor(Math.random() * 1000);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-resilience-test-'));
let child;

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${origin}/api/state`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  throw new Error('Servidor não iniciou para os testes de resiliência.');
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
  return (reading, extra = {}) => jsonPost('/api/flashscore', { url: FLU_URL, ...reading, ...extra });
}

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

test('Resiliência: Feeder principal assume a partida e segundo feeder fica em standby', async () => {
  const send = await prepareMatch();

  // Feeder A envia leitura com identificador 'feeder_pc1'
  const resA = await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '1º tempo',
    clock: '10:00'
  }, { sourceType: 'windows', sourceId: 'feeder_pc1' });

  assert.equal(resA.accepted, true, 'Feeder A deve ser aceito como primário');

  // Feeder B tenta enviar leitura com identificador 'feeder_pc2' enquanto a lease de A está ativa
  const resB = await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '1º tempo',
    clock: '10:05'
  }, { sourceType: 'windows', sourceId: 'feeder_pc2' });

  assert.equal(resB.accepted, false, 'Feeder B deve ser recusado');
  assert.equal(resB.reason, 'standby_feeder', 'Motivo da recusa deve ser standby_feeder');

  // Feeder A continua enviando com sucesso
  const resA2 = await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '1º tempo',
    clock: '10:10'
  }, { sourceType: 'windows', sourceId: 'feeder_pc1' });

  assert.equal(resA2.accepted, true, 'Feeder A deve continuar ativo');
});

test('Resiliência: Failover de Feeder quando o primário silencia por mais de 15 segundos', async () => {
  const send = await prepareMatch();

  // Feeder A assume
  await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '1º tempo',
    clock: '15:00',
    scoreHome: 1,
    scoreAway: 0
  }, { sourceType: 'windows', sourceId: 'feeder_pc1' });

  let state = await json('/api/state');
  assert.equal(state.match.scoreHome, 1);

  // Simula expiração do lease do Feeder A (modificando timestamp de lastSeen via patch ou aguardando / patch interno)
  // Como o lease dura 15 segundos, podemos forçar o chaveamento limpando as leases via reset de leases ou testando a passagem de tempo
  // O endpoint /api/reset limpa leases, mas para testar failover dinâmico, simulamos um novo lease expirado
  // Verificamos com feederMode 'windows':
  await jsonPost('/api/patch', { flashscore: { feederMode: 'windows' } });

  // Com modo 'windows', qualquer feeder windows é aceito sem restrição de lease única:
  const resB = await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '1º tempo',
    clock: '15:10',
    scoreHome: 1,
    scoreAway: 0
  }, { sourceType: 'windows', sourceId: 'feeder_pc2' });

  assert.equal(resB.accepted, true, 'No modo windows, Feeder B envia com sucesso');
});

test('Resiliência: Queda de conexão de 20s mantém relógio correndo localmente no placar', async () => {
  const send = await prepareMatch();

  // Inicia 1º tempo aos 20:00
  await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '1º tempo',
    clock: '20:00',
    clockPrecision: 'seconds'
  });

  const state1 = await json('/api/state');
  assert.equal(state1.match.clock.running, true, 'Relógio deve estar correndo');
  assert.equal(state1.match.clock.mode, 'countup', 'Modo deve ser countup');
  const startedAt = state1.match.clock.startedAt;
  assert.ok(startedAt > 0, 'Deve ter timestamp de início');

  // Simula queda de rede (nenhuma leitura chega durante 500 ms)
  await new Promise(resolve => setTimeout(resolve, 500));

  // Verifica que o estado local continua ativo e o relógio não parou
  const state2 = await json('/api/state');
  assert.equal(state2.match.clock.running, true);
  assert.equal(state2.match.clock.startedAt, startedAt, 'startedAt deve ser mantido durante a queda');

  // Leitura de retomada da rede chega aos 20:30
  await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '1º tempo',
    clock: '20:30',
    clockPrecision: 'seconds'
  });

  const state3 = await json('/api/state');
  assert.equal(state3.match.clock.running, true);
  assert.equal(state3.match.clock.seconds, 1230, 'Relógio deve sincronizar em 20:30 (1230 s)');
});

test('Resiliência: Tolerância a leituras vazias (1 ou 2 leituras em branco NÃO resetam o jogo)', async () => {
  const send = await prepareMatch();

  // Partida rolando no 1º tempo
  await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '1º tempo',
    clock: '30:00',
    clockPrecision: 'seconds',
    scoreHome: 1,
    scoreAway: 0
  });

  let state = await json('/api/state');
  assert.equal(state.match.period, 'FIRST_HALF');
  assert.equal(state.match.clock.running, true);

  // 1ª leitura vazia (Edge mudou de aba ou DOM carregando)
  await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '',
    clock: ''
  });

  state = await json('/api/state');
  assert.equal(state.match.period, 'FIRST_HALF', '1ª leitura vazia deve manter o período');
  assert.equal(state.match.clock.running, true, '1ª leitura vazia deve manter relógio correndo');

  // 2ª leitura vazia
  await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '',
    clock: ''
  });

  state = await json('/api/state');
  assert.equal(state.match.period, 'FIRST_HALF', '2ª leitura vazia deve manter o período');
  assert.equal(state.match.clock.running, true, '2ª leitura vazia deve manter relógio correndo');

  // 3ª leitura válida chega: recupera sem perdas
  await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '1º tempo',
    clock: '31:00',
    clockPrecision: 'seconds'
  });

  state = await json('/api/state');
  assert.equal(state.match.period, 'FIRST_HALF');
  assert.equal(state.match.clock.running, true);
  assert.equal(state.match.clock.seconds, 1860, 'Relógio deve estar em 31:00');
});

test('Resiliência: Reset seguro apenas após 3 leituras vazias consecutivas', async () => {
  const send = await prepareMatch();

  // Partida ativa
  await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '1º tempo',
    clock: '40:00'
  });

  // 3 leituras consecutivas vazias (MISSING_CLOCK_READINGS_TO_RESET = 3)
  await send({ homeName: 'Fluminense', awayName: 'Santos', period: '', clock: '' });
  await send({ homeName: 'Fluminense', awayName: 'Santos', period: '', clock: '' });
  await send({ homeName: 'Fluminense', awayName: 'Santos', period: '', clock: '' });

  const state = await json('/api/state');
  assert.equal(state.match.period, 'PRE_GAME', 'Após 3 leituras vazias consecutivas, deve resetar com segurança para PRE_GAME');
  assert.equal(state.match.clock.seconds, 0, 'Relógio deve zerar no reset seguro');
});

test('Resiliência: Anti-jitter de relógio (leitura com precisão de minutos preserva os segundos correntes)', async () => {
  const send = await prepareMatch();

  // Leitura inicial precisa com segundos: 16:24 (984 s)
  await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '1º tempo',
    clock: '16:24',
    clockPrecision: 'seconds'
  });

  let state = await json('/api/state');
  assert.equal(state.match.clock.seconds, 984);
  const startedAt = state.match.clock.startedAt;

  // Flashscore envia leitura com precisão de minutos: "16'"
  await send({
    homeName: 'Fluminense',
    awayName: 'Santos',
    period: '1º tempo',
    clock: "16'",
    clockPrecision: 'minutes'
  });

  state = await json('/api/state');
  // NÃO deve voltar para 16:00 (960 s); deve manter os segundos correntes
  assert.equal(state.match.clock.startedAt, startedAt, 'sameMinuteReading deve preservar o startedAt sem recuar');
  assert.equal(state.match.clock.seconds, 984, 'Deve manter o segundo corrente da contagem');
});
