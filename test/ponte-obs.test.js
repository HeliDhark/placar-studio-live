'use strict';

// Ponte do OBS para o painel de fora: o que passa, o que é escondido, a entrada protegida e a conversa com o OBS (de
// mentira). Nada usa a porta 4567 nem o OBS de verdade.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { create, refusal, cleanReply, cleanUrl, authString, CLOSE } = require('../obs-bridge');
const { createAuthenticatedGateway } = require('../remote-panel-tunnel');

const root = path.resolve(__dirname, '..');
const options = { port: 4567, replays: ['D:\\replays\\r1.mkv'] };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('chave de transmissão, comandos perigosos e arquivos não passam', () => {
  ['GetStreamServiceSettings', 'SetStreamServiceSettings', 'StartStream', 'StopStream', 'SetRecordDirectory', 'GetRecordDirectory', 'SaveSourceScreenshot', 'GetProfileParameter', 'SetProfileParameter', 'CallVendorRequest', 'OpenSourceProjector', 'RemoveInput', 'RemoveScene', 'SetCurrentSceneCollection', 'GetPersistentData', 'constructor', '']
    .forEach(type => assert.notEqual(refusal(type, {}, options), '', type));
  assert.equal(refusal('SetCurrentProgramScene', { sceneName: 'A' }, options), '');
});

test('fontes: só as do próprio placar e replays conhecidos', () => {
  const browser = url => refusal('CreateInput', { inputKind: 'browser_source', inputSettings: { url, width: 1 } }, options);
  assert.equal(browser('http://127.0.0.1:4567/vinheta.html'), '');
  assert.equal(browser('http://localhost:4567/overlay.html?link=a'), '');
  ['file:///C:/x.html', 'http://127.0.0.1:4567/api/state', 'http://127.0.0.1:9999/overlay.html', 'https://site.com/overlay.html', 'http://127.0.0.1:4567@site.com/overlay.html', ''].forEach(url => assert.notEqual(browser(url), '', url));
  assert.notEqual(refusal('CreateInput', { inputKind: 'browser_source', inputSettings: { url: 'http://127.0.0.1:4567/overlay.html', local_file: 'C:/x' } }, options), '');
  assert.notEqual(refusal('CreateInput', { inputKind: 'image_source', inputSettings: { file: 'C:/x.png' } }, options), '');
  const media = local_file => refusal('CreateInput', { inputKind: 'ffmpeg_source', inputSettings: { local_file } }, options);
  assert.equal(media('D:\\replays\\r1.mkv'), '');
  assert.notEqual(media('D:\\outro.mkv'), '');
  assert.notEqual(refusal('CreateInput', { inputKind: 'ffmpeg_source', inputSettings: { local_file: 'C:/senha.txt' } }, { port: 1, replays: ['C:/senha.txt'] }), '');
  assert.notEqual(refusal('SetInputSettings', { inputSettings: { url: 'https://site.com' }, overlay: true }, options), '');
  assert.notEqual(refusal('SetInputSettings', { inputSettings: { css: '' }, overlay: false }, options), '');
  assert.equal(refusal('SetInputSettings', { inputSettings: { css: 'a', reroute_audio: true }, overlay: true }, options), '');
  assert.notEqual(refusal('CreateSourceFilter', { filterKind: 'mask_filter', filterSettings: {} }, options), '');
  assert.notEqual(refusal('SetSourceFilterSettings', { filterSettings: { image_path: 'C:/x.png' } }, options), '');
});

test('o recorte do placar (o filtro que o painel cria) passa', () => {
  const vm = require('node:vm');
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'public/js/obs-remover.js'), 'utf8'), { window, document: undefined, crypto: globalThis.crypto, TextEncoder, btoa });
  const filterSettings = JSON.parse(JSON.stringify(window.PlacarObsRemoverRules.filterSettings({ x: 1, y: 1, w: 10, h: 10, dx: 0, dy: 0, radius: 1, soft: 1, mode: 0 }, 'shader')));
  assert.equal(refusal('CreateSourceFilter', { filterKind: 'shader_filter', filterSettings }, options), '');
});

test('respostas: o link do LivePix e as opções das outras fontes não saem', () => {
  const reply = cleanReply('GetInputSettings', { inputKind: 'browser_source', inputSettings: { url: 'https://widget.livepix.gg/embed/SEGREDO', css: 'a', local_file: 'C:/x', key: 'k' } }, 4567);
  assert.deepEqual(reply, { inputKind: 'browser_source', inputSettings: { css: 'a', url: 'https://widget.livepix.gg/oculto' } });
  assert.equal(cleanReply('GetInputSettings', { inputSettings: { url: 'http://127.0.0.1:4567/overlay.html?visual=a' } }, 4567).inputSettings.url, 'http://127.0.0.1:4567/overlay.html?visual=a');
  assert.deepEqual(cleanReply('GetSceneList', { scenes: [1] }, 4567), { scenes: [1] });
});

test('endereço do OBS e senha', () => {
  assert.equal(cleanUrl(''), 'ws://127.0.0.1:4455');
  assert.equal(cleanUrl('ws://192.168.0.5:4455/x?y'), 'ws://192.168.0.5:4455');
  ['http://a', 'wss://a', 'ws://a:b@c', 'nada'].forEach(url => assert.equal(cleanUrl(url), '', url));
});

// OBS de mentira com senha.
function fakeObs(password, onRequest) {
  const server = new WebSocket.Server({ port: 0, host: '127.0.0.1' });
  const sockets = [];
  server.on('connection', ws => {
    sockets.push(ws);
    ws.send(JSON.stringify({ op: 0, d: { obsWebSocketVersion: '5', rpcVersion: 1, authentication: { salt: 'S', challenge: 'C' } } }));
    ws.on('message', raw => {
      const data = JSON.parse(raw);
      if (data.op === 1) { if (data.d.authentication !== authString(password, 'S', 'C')) ws.close(4009); else ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } })); }
      if (data.op === 6) ws.send(JSON.stringify({ op: 7, d: { requestType: data.d.requestType, requestId: data.d.requestId, requestStatus: { result: true }, responseData: onRequest(data.d) } }));
    });
  });
  return new Promise(resolve => server.on('listening', () => resolve({ port: server.address().port, sockets, close: () => { server.clients.forEach(ws => ws.terminate()); server.close(); } })));
}
async function open(password = 'certa') {
  const seen = [];
  const obs = await fakeObs('certa', request => { seen.push(request.requestType); return request.requestType === 'GetInputSettings' ? { inputSettings: { url: 'https://widget.livepix.gg/SEGREDO' } } : { ok: 1 }; });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-ponte-'));
  const bridge = create({ folder, port: 4567, replays: () => [] });
  bridge.save({ enabled: true, url: `ws://127.0.0.1:${obs.port}`, password });
  const origin = http.createServer((req, res) => res.end('ok'));
  await new Promise(resolve => origin.listen(0, '127.0.0.1', resolve));
  const token = 'b'.repeat(43);
  const gateway = createAuthenticatedGateway({ originPort: origin.address().port, token, onUpgrade: bridge.handleUpgrade, onClose: bridge.closeAll });
  const port = await gateway.listen();
  const connect = (headers = {}, pathname = '/obs-bridge') => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${pathname}`, { headers: { cookie: `placar_operator=${token}`, origin: 'https://meu.trycloudflare.com', host: 'meu.trycloudflare.com', ...headers } });
    const messages = [];
    ws.on('message', raw => { const data = JSON.parse(raw); messages.push(data); if (data.op === 0) ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, eventSubscriptions: 1 } })); });
    const closed = new Promise(resolve => { ws.on('close', code => resolve(code)); ws.on('error', error => resolve(String(error.message))); });
    return { ws, messages, closed };
  };
  return { seen, obs, folder, bridge, connect, gateway, async end() { obs.close(); await gateway.close(); await new Promise(resolve => origin.close(resolve)); } };
}

test('entrada: sem a chave, sem origem, de outro site ou noutro caminho, não abre', async () => {
  const world = await open();
  try {
    for (const [headers, pathname] of [[{ cookie: '' }], [{ cookie: 'placar_operator=errada' }], [{ origin: 'https://outro.com' }], [{ origin: '' }], [{}, '/outra'], [{ cookie: '' }, `/obs-bridge?token=${'b'.repeat(43)}`]]) {
      assert.match(String(await world.connect(headers, pathname).closed), /403|404/, JSON.stringify([headers, pathname]));
    }
    assert.equal(world.obs.sockets.length, 0);
  } finally { await world.end(); }
});

test('conversa: a senha fica no servidor, o pedido passa, o perigoso é recusado sem chegar ao OBS', async () => {
  const world = await open();
  try {
    const { ws, messages } = world.connect();
    await wait(300);
    assert.equal(messages[0].op, 0);
    assert.equal(messages[0].d.authentication, undefined);
    assert.ok(messages.some(item => item.op === 2));
    const ask = (requestType, requestId, requestData = {}) => ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
    ask('GetSceneList', 'a');
    ask('GetStreamServiceSettings', 'b');
    ask('GetInputSettings', 'c', { inputName: 'LivePix' });
    ws.send(JSON.stringify({ op: 8, d: { requests: [{ requestType: 'GetStreamServiceSettings' }] } }));
    ws.send('isto não é json');
    await wait(300);
    const reply = id => messages.find(item => item.op === 7 && item.d.requestId === id).d;
    assert.equal(reply('a').requestStatus.result, true);
    assert.equal(reply('b').requestStatus.result, false);
    assert.equal(reply('c').responseData.inputSettings.url, 'https://widget.livepix.gg/oculto');
    assert.deepEqual(world.seen, ['GetSceneList', 'GetInputSettings']);
    assert.doesNotMatch(JSON.stringify(messages), /certa|SEGREDO/);
    // Medidores: no máximo 4 por segundo; mudança de perfil não sai; replay salvo fica conhecido.
    for (let i = 0; i < 10; i += 1) world.obs.sockets[0].send(JSON.stringify({ op: 5, d: { eventType: 'InputVolumeMeters', eventData: {} } }));
    world.obs.sockets[0].send(JSON.stringify({ op: 5, d: { eventType: 'CurrentProfileChanged', eventData: {} } }));
    world.obs.sockets[0].send(JSON.stringify({ op: 5, d: { eventType: 'ReplayBufferSaved', eventData: { savedReplayPath: 'D:/r/novo.mkv' } } }));
    await wait(200);
    const events = messages.filter(item => item.op === 5).map(item => item.d.eventType);
    assert.equal(events.filter(type => type === 'InputVolumeMeters').length, 1);
    assert.ok(!events.includes('CurrentProfileChanged'));
    assert.deepEqual(world.bridge.filterReplays([{ path: 'D:/r/novo.mkv' }, { path: 'C:/Users/filme.mkv' }]), [{ path: 'D:/r/novo.mkv' }]);
    ws.close();
  } finally { await world.end(); }
});

test('motivos: ponte desligada, senha errada e OBS fechado; desligar derruba e apaga a senha', async () => {
  const wrong = await open('errada');
  try { assert.equal(await wrong.connect().closed, CLOSE.password); } finally { await wrong.end(); }
  const world = await open();
  try {
    const first = world.connect();
    await wait(300);
    world.bridge.save({ enabled: false });
    assert.equal(await first.closed, CLOSE.off);
    assert.doesNotMatch(fs.readFileSync(path.join(world.folder, 'obs-bridge.json'), 'utf8'), /certa/);
    assert.equal(await world.connect().closed, CLOSE.off);
    world.obs.close();
    world.bridge.save({ enabled: true, url: `ws://127.0.0.1:${world.obs.port}`, password: 'certa' });
    await wait(100);
    assert.equal(await world.connect().closed, CLOSE.unreachable);
  } finally { await world.end(); }
});

test('fechar o link derruba os painéis de fora', async () => {
  const world = await open();
  const { closed } = world.connect();
  await wait(300);
  await world.end();
  assert.equal(await Promise.race([closed, wait(2000).then(() => 'aberto')]) !== 'aberto', true);
});

test('servidor: ligar a ponte só no computador do placar; o pacote leva o arquivo, sem a senha', () => {
  const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert.match(server, /PACKAGE_FILES = \[[^\]]*'obs-bridge\.js'/);
  assert.match(server, /'POST' \|\| !isLoopback\(req\) \|\| fromTunnel\(req\) \|\| !localAccess\(req, url\.pathname\)\) return sendJson\(res, 403, \{ ok: false, message: 'Só no computador do placar/);
  // Pedido do usuário (2026-12-02): quem está no link usa os mesmos controles (botões e LivePix inclusive).
  assert.doesNotMatch(server, /botoes[\s\S]{0,120}fromTunnel\(req\)/);
  assert.doesNotMatch(server, /addFile\([^)]*obs-bridge\.json/);
  assert.match(server, /if \(fromTunnel\(req\) && safeObject\(patch\.mesa\)/);
});
