'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const port = 49200 + Math.floor(Math.random() * 500);
const origin = `http://127.0.0.1:${port}`;
const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-subs-fallback-'));
let child = null;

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

test.before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', PLACAR_DATA_ROOT: testDataDir, NO_WINDOWS_FEEDER: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await waitForServer();
});

test.after(() => {
  if (child && !child.killed) child.kill('SIGTERM');
  try { fs.rmSync(testDataDir, { recursive: true, force: true }); } catch {}
});

test('Substituições sem titular na prancheta tática (slot === -1) geram subShow para transmissão de TV', async () => {
  const MATCH_URL = 'https://www.sofascore.com/pt/football/match/red-bull-bragantino-jwKvKhGa-remo-2i0B6Zul/MkHXweB5#id:MkHXweB5';

  await jsonPost('/api/patch', {
    sofascore: { url: MATCH_URL, enabled: true }
  });

  // 1ª Leitura do SofaScore: conecta jogo e sincroniza estado inicial
  await jsonPost('/api/sofascore', {
    url: MATCH_URL,
    homeName: 'Remo',
    awayName: 'Red Bull Bragantino',
    homeExternalId: '2i0B6Zul',
    awayExternalId: 'jwKvKhGa',
    substitutions: []
  });

  const state1 = await json('/api/state');
  assert.equal(state1.sofascore.initialSubsSynced, true, 'Sincronização inicial de substituições concluída');

  // 2ª Leitura: Substituição ao vivo do Bragantino (visitante), onde os titulares NÃO estão na prancheta
  await jsonPost('/api/sofascore', {
    url: MATCH_URL,
    homeName: 'Remo',
    awayName: 'Red Bull Bragantino',
    homeExternalId: '2i0B6Zul',
    awayExternalId: 'jwKvKhGa',
    substitutions: [
      {
        key: 'away|66\'|pIRjHzEN|6HUilY58',
        side: 'away',
        minute: '66',
        outNumber: '11',
        outName: 'Helinho',
        outExternalId: 'pIRjHzEN',
        inNumber: '28',
        inName: 'Vitinho',
        inExternalId: '6HUilY58'
      }
    ]
  });

  const state2 = await json('/api/state');
  const subShow = state2.visual.subShow;
  assert.ok(subShow, 'state.visual.subShow DEVE ser gerado mesmo se slot === -1');
  assert.equal(subShow.side, 'away');
  assert.equal(subShow.pairs.length, 1);
  assert.equal(subShow.pairs[0].outName, 'Helinho');
  assert.equal(subShow.pairs[0].outNumber, '11');
  assert.equal(subShow.pairs[0].inName, 'Vitinho');
  assert.equal(subShow.pairs[0].inNumber, '28');

  // Confirma que a substituição também ficou registrada no subLog e subbedOff
  const awayLineup = state2.lineups.away;
  assert.ok(Array.isArray(awayLineup.subLog) && awayLineup.subLog.length === 1, 'subLog deve registrar o evento');
  assert.equal(awayLineup.subLog[0].pairs[0].slot, -1, 'slot deve ser -1 indicando fallback');
  assert.equal(awayLineup.subLog[0].pairs[0].out.name, 'Helinho');
  assert.equal(awayLineup.subLog[0].pairs[0].in.name, 'Vitinho');
  assert.ok(Array.isArray(awayLineup.subbedOff) && awayLineup.subbedOff.length === 1);
  assert.equal(awayLineup.subbedOff[0].name, 'Helinho');
});

test('Substituição dupla ao vivo gera subShow com 2 pares mesmo com starters vazios', async () => {
  const MATCH_URL = 'https://www.sofascore.com/pt/football/match/red-bull-bragantino-jwKvKhGa-remo-2i0B6Zul/MkHXweB5#id:MkHXweB5';

  await jsonPost('/api/sofascore', {
    url: MATCH_URL,
    homeName: 'Remo',
    awayName: 'Red Bull Bragantino',
    substitutions: [
      {
        key: 'away|87\'|subA',
        side: 'away',
        minute: '87',
        outNumber: '9',
        outName: 'Eduardo Sasha',
        inNumber: '19',
        inName: 'Thiago Borbas'
      },
      {
        key: 'away|87\'|subB',
        side: 'away',
        minute: '87',
        outNumber: '10',
        outName: 'Lincoln',
        inNumber: '22',
        inName: 'Gustavinho'
      }
    ]
  });

  const state = await json('/api/state');
  const subShow = state.visual.subShow;
  assert.ok(subShow, 'subShow foi gerado para a substituição dupla');
  assert.equal(subShow.side, 'away');
  assert.equal(subShow.pairs.length, 2);
  assert.equal(subShow.pairs[0].outName, 'Eduardo Sasha');
  assert.equal(subShow.pairs[0].inName, 'Thiago Borbas');
  assert.equal(subShow.pairs[1].outName, 'Lincoln');
  assert.equal(subShow.pairs[1].inName, 'Gustavinho');
});
