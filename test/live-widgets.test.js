'use strict';

// Cena live: regras do campo ao vivo, do QR e do valor; LivePix pelo servidor (com um LivePix falso local).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { spawn, spawnSync } = require('node:child_process');

const window = {};
const context = vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Map });
for (const file of ['public/vendor/qrcode.js', 'public/js/live-widgets.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
}
window.qrcode = context.qrcode;
const rules = window.PlacarLiveWidgetsRules;

test('regras: número do jogo no link, endereço do rastreador, valor em reais e altura 16:9', () => {
  assert.equal(rules.trackerEventId('https://www.sofascore.com/pt/football/match/sassuolo-fiorentina/TdbsTfb#id:16285070'), '16285070');
  assert.equal(rules.trackerEventId('https://www.sofascore.com/pt/football/match/x/y'), '');
  assert.equal(rules.trackerUrl('16285070'), 'https://www.sofascore.com/api/v1/event/16285070/live-match-tracker/pt/invert-teams/false');
  assert.equal(rules.formatAmount(1000, 'BRL'), 'R$ 10,00');
  assert.equal(rules.formatAmount(123456, 'BRL'), 'R$ 1.234,56');
  assert.equal(rules.fieldHeight(640), 40 + 360);
});

test('campo: só carrega com o jogo em andamento (antes do início o SofaScore ainda não entregou o campo)', () => {
  const g = period => ({ match: { period } });
  assert.equal(rules.fieldReady(g('PRE_GAME')), false);
  assert.equal(rules.fieldReady(g('WARMUP')), false);
  assert.equal(rules.fieldReady(g('')), false);
  assert.equal(rules.fieldReady(null), false);
  ['FIRST_HALF', 'HALF_TIME', 'SECOND_HALF', 'EXTRA_FIRST', 'PENALTIES', 'FINISHED'].forEach(period => assert.equal(rules.fieldReady(g(period)), true, period));
});

test('QR: matriz quadrada do link; com logo usa correção alta (mais módulos)', () => {
  const plain = rules.qrMatrix('https://livepix.gg/samengo', false);
  const logo = rules.qrMatrix('https://livepix.gg/samengo', true);
  assert.ok(plain.length >= 21 && plain.every(row => row.length === plain.length));
  assert.ok(logo.length >= plain.length);
  assert.equal(plain[0][0], true, 'canto do localizador é escuro');
  assert.equal(rules.qrMatrix('', false), null);
});

// ---- LivePix pelo servidor ----
const port = 62100 + Math.floor(Math.random() * 300);
const fakePort = port + 400;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-livepix-'));
let server = null;
let fake = null;
const messages = [];
let tokenCalls = 0;

test.after(() => {
  if (server && server.pid) spawnSync('taskkill', ['/pid', String(server.pid), '/t', '/f'], { stdio: 'ignore' });
  if (fake) fake.close();
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
});

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const json = async (pathname, body) => (await fetch(`${origin}${pathname}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();

test('LivePix: chaves fora do estado; primeira leitura não toca; doação nova vira alerta; moderada não aparece', async () => {
  fake = http.createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      if (req.url.startsWith('/oauth2/token')) {
        tokenCalls += 1;
        const body = new URLSearchParams(raw);
        const ok = body.get('client_id') === 'cliente' && body.get('client_secret') === 'segredo' && body.get('grant_type') === 'client_credentials';
        res.writeHead(ok ? 200 : 401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(ok ? { access_token: 'tok', expires_in: 3600 } : { error: 'invalid_client' }));
      }
      if (req.url.startsWith('/v2/messages')) {
        res.writeHead(req.headers.authorization === 'Bearer tok' ? 200 : 401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ data: [...messages].reverse() }));
      }
      res.writeHead(404); res.end();
    });
  }).listen(fakePort);
  messages.push({ id: 'm1', username: 'Antigo', message: 'já estava', amount: 500, currency: 'BRL', flagged: false });
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1),
      LIVEPIX_OAUTH_URL: `http://127.0.0.1:${fakePort}/oauth2/token`, LIVEPIX_API_URL: `http://127.0.0.1:${fakePort}/v2`, LIVEPIX_POLL_MS: '600' },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {}
    await wait(100);
  }
  assert.equal((await json('/api/livepix')).configured, false);
  const saved = await json('/api/livepix', { clientId: 'cliente', clientSecret: 'segredo', enabled: true });
  assert.equal(saved.ok, true);
  assert.equal(saved.configured, true);
  assert.equal(saved.clientSecret, undefined, 'o segredo não volta para o painel');
  await wait(1500);
  const state = await json('/api/state');
  assert.ok(!JSON.stringify(state).includes('segredo'), 'o segredo não vai para o estado');
  assert.equal(state.visual.donationShow.id, 0, 'a doação que já existia não toca');

  messages.push({ id: 'm2', username: 'Moderada', message: 'xxx', amount: 100, currency: 'BRL', flagged: true });
  messages.push({ id: 'm3', username: 'Torcedor', message: 'Vai, Mengão!', amount: 2500, currency: 'BRL', flagged: false });
  await wait(1500);
  const after = (await json('/api/state')).visual.donationShow;
  assert.deepEqual([after.action, after.name, after.message, after.amount, after.currency], ['show', 'Torcedor', 'Vai, Mengão!', 2500, 'BRL']);
  assert.ok(tokenCalls <= 2, `token reaproveitado (${tokenCalls})`);

  const status = await json('/api/livepix');
  assert.equal(status.lastError, '');
  assert.ok(status.lastCheck > 0);

  await json('/api/livepix', { clientSecret: 'errado', enabled: true });
  await wait(1500);
  assert.match((await json('/api/livepix')).lastError, /recusou/);

  const tested = await json('/api/livepix/test', {});
  assert.equal(tested.ok, true);
  assert.equal((await json('/api/state')).visual.donationShow.name, 'Torcedor de teste');
});

test('proxy de imagens guarda a imagem: a segunda vez sai da pasta, mesmo sem a origem no ar', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a9a30000000049454e44ae426082', 'hex');
  let hits = 0;
  const origin2 = http.createServer((req, res) => { hits += 1; res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(png); }).listen(fakePort + 1);
  await wait(200);
  const url = `${origin}/api/image-proxy?url=${encodeURIComponent(`http://127.0.0.1:${fakePort + 1}/foto.png`)}`;
  const first = await fetch(url);
  assert.equal(first.status, 200);
  assert.deepEqual(Buffer.from(await first.arrayBuffer()), png);
  await new Promise(resolve => origin2.close(resolve));
  const second = await fetch(url);
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await second.arrayBuffer()), png);
  assert.equal(hits, 1, 'a origem foi chamada uma vez só');
  assert.ok(fs.readdirSync(path.join(dataRoot, 'image-cache')).some(name => name.endsWith('.img')));
});
