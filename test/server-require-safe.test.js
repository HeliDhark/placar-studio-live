'use strict';

// Carregar o server.js num teste (sem rodar o programa) não pode mexer no data/state.json da pasta: na pasta
// principal ele é o placar de verdade do usuário.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const statePath = path.join(projectRoot, 'data', 'state.json');
const fingerprint = () => (fs.existsSync(statePath) ? crypto.createHash('sha1').update(fs.readFileSync(statePath)).digest('hex') : 'ausente');

test('require("server") não cria nem regrava o state.json da pasta', () => {
  const before = fingerprint();
  const env = { ...process.env };
  delete env.PLACAR_DATA_ROOT;
  const result = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(projectRoot, 'server.js'))})`], { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fingerprint(), before);
});
