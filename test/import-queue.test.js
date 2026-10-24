'use strict';

// Importar pelo link: o painel pede, o alimentador do Windows busca no SofaScore e devolve; sem alimentador, aviso.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const port = 47100 + Math.floor(Math.random() * 800);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-importar-'));
let child;
const call = async (pathname, body) => {
  const response = await fetch(`${origin}${pathname}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
};

test.before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Servidor de teste não iniciou.');
});
test.after(() => { if (child) child.kill(); });

test('sem o alimentador do Windows ligado, o pedido volta com aviso', async () => {
  const answer = await call('/api/catalog/import', { kind: 'team', id: '1954' });
  assert.equal(answer.status, 409);
  assert.match(answer.body.message, /segundo plano/);
});

test('pedido → alimentador pega → andamento → resultado; pedido inválido recusado', async () => {
  await call('/api/patch', { windowsFeeder: { enabled: true } });
  assert.equal((await call('/api/catalog/import', { kind: 'time', id: '1954' })).status, 400);
  assert.equal((await call('/api/catalog/import', { kind: 'team', id: 'abc' })).status, 400);
  const created = await call('/api/catalog/import', { kind: 'competition', id: '325' });
  assert.equal(created.status, 200);
  const id = created.body.job.id;
  assert.equal(created.body.job.status, 'pending');
  const picked = await call('/api/windows-feeder/import-jobs');
  assert.deepEqual(picked.body.jobs.map(job => [job.id, job.kind, job.sofascoreId]), [[id, 'competition', '325']]);
  assert.deepEqual((await call('/api/windows-feeder/import-jobs')).body.jobs, [], 'pedido pego não é entregue de novo');
  await call('/api/windows-feeder/import-progress', { id, done: 12, total: 20 });
  let job = (await call(`/api/catalog/import/${id}`)).body.job;
  assert.deepEqual([job.status, job.done, job.total], ['running', 12, 20]);
  await call('/api/windows-feeder/import-result', { id, ok: true, data: { externalId: '325', teams: [{ externalId: '1954', name: 'Cruzeiro' }] } });
  job = (await call(`/api/catalog/import/${id}`)).body.job;
  assert.equal(job.status, 'done');
  assert.equal(job.result.teams[0].name, 'Cruzeiro');
  const failed = (await call('/api/catalog/import', { kind: 'team', id: '1' })).body.job.id;
  await call('/api/windows-feeder/import-jobs');
  await call('/api/windows-feeder/import-result', { id: failed, ok: false, message: 'SofaScore não respondeu' });
  job = (await call(`/api/catalog/import/${failed}`)).body.job;
  assert.deepEqual([job.status, job.message], ['error', 'SofaScore não respondeu']);
  assert.equal((await call('/api/catalog/import/nao-existe')).status, 404);
});
