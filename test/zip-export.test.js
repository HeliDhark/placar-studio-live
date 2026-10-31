'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough, Writable } = require('node:stream');
const { createZipStream } = require('../zip-export');
const { readZip } = require('./zip-reader');

async function zipToBuffer(entries) {
  const output = new PassThrough();
  const chunks = [];
  output.on('data', chunk => chunks.push(chunk));
  await createZipStream(entries, output);
  return Buffer.concat(chunks);
}

test('zip com buffer e arquivo grande', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-zip-test-'));
  try {
    const big = crypto.randomBytes(3 * 1024 * 1024);
    const bigPath = path.join(dir, 'grande.bin');
    fs.writeFileSync(bigPath, big);
    const files = readZip(await zipToBuffer([
      { name: 'a/ola.txt', data: Buffer.from('olá') },
      { name: 'b/grande.bin', path: bigPath }
    ]));
    assert.deepEqual([...files.keys()], ['a/ola.txt', 'b/grande.bin']);
    assert.equal(files.get('a/ola.txt').toString('utf8'), 'olá');
    assert.ok(files.get('b/grande.bin').equals(big));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('nome com acento', async () => {
  const name = 'Placar-Studio-Live/trilhas/Gol Flamengo ção.mp3';
  const files = readZip(await zipToBuffer([{ name, data: Buffer.from([1, 2, 3]) }]));
  assert.deepEqual([...files.keys()], [name]);
});

test('arquivo inexistente rejeita', async () => {
  await assert.rejects(zipToBuffer([{ name: 'x', path: path.join(os.tmpdir(), 'nao-existe-placar-zip.bin') }]));
});


test('download cancelado no meio encerra e solta o arquivo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-zip-test-'));
  try {
    const bigPath = path.join(dir, 'grande.bin');
    fs.writeFileSync(bigPath, crypto.randomBytes(4 * 1024 * 1024));
    // Saída que nunca escoa, como um navegador parado; depois é fechada.
    const output = new Writable({ highWaterMark: 1024, write() {} });
    const zipping = createZipStream([{ name: 'a.bin', path: bigPath }, { name: 'b.txt', data: Buffer.from('x') }], output);
    setTimeout(() => output.destroy(), 100);
    const outcome = await Promise.race([
      zipping.then(() => 'terminou', () => 'rejeitou'),
      new Promise(resolve => setTimeout(() => resolve('pendurado'), 3000))
    ]);
    assert.equal(outcome, 'rejeitou');
    fs.renameSync(bigPath, `${bigPath}.movido`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
