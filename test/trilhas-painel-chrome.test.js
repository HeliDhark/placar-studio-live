'use strict';

// Trilhas de gol no painel: Banco (geral, padrão, do time), Preparar (escolha por lado), Ao vivo (▶, ■, volumes, mudo) e Cenas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 58200 + Math.floor(Math.random() * 300);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-trilhas-painel-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-trilhas-painel-perfil-'));
const audioDir = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-trilhas-audio-'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const call = async (pathname, body) => (await fetch(`${origin}${pathname}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
let server;
let browser;
let page;
const killTree = child => {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else child.kill();
};
test.after(() => {
  if (page) page.ws.close();
  killTree(browser);
  killTree(server);
  for (const folder of [profile, dataRoot, audioDir]) { try { fs.rmSync(folder, { recursive: true, force: true }); } catch {} }
});

// WAV mínimo de 20 s (silêncio, 8 kHz mono 8 bits): longo o bastante para continuar tocando durante o teste.
function wav() {
  const rate = 8000;
  const data = Buffer.alloc(rate * 20, 128);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate, 28); head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
const audioFile = name => { const file = path.join(audioDir, name); fs.writeFileSync(file, wav()); return file; };

const connect = async url => {
  const ws = new WebSocket(url);
  await new Promise(resolve => ws.once('open', resolve));
  let id = 0;
  const pending = new Map();
  ws.on('message', message => { const data = JSON.parse(message); if (pending.has(data.id)) { pending.get(data.id)(data.result); pending.delete(data.id); } });
  const cdp = (method, params = {}) => new Promise(resolve => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  return { ws, cdp, run: async expression => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value };
};

// Escolhe o arquivo no <input type=file> como o usuário faria (o evento change sai do próprio navegador).
async function chooseFile(selector, file) {
  const root = await page.cdp('DOM.getDocument', { depth: 0 });
  const node = await page.cdp('DOM.querySelector', { nodeId: root.root.nodeId, selector });
  assert.ok(node.nodeId, `${selector} existe`);
  await page.cdp('DOM.setFileInputFiles', { files: [file], nodeId: node.nodeId });
}
const click = selector => page.run(`document.querySelector('${selector}').click()`);
const setValue = (selector, value, eventName = 'change') => page.run(`(() => { const el = document.querySelector('${selector}'); el.value = '${value}'; el.dispatchEvent(new Event('${eventName}', { bubbles: true })); })()`);
const openPage = async name => { await click(`[data-page-target="${name}"]`); await wait(400); };
const debug = () => page.run('window.PlacarTracks.debug()');
// Vale também para elementos fixos (offsetParent nulo).
const visible = selector => page.run(`(() => { const el = document.querySelector('${selector}'); return Boolean(el && !el.hidden && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0); })()`);
const status = async url => (await fetch(`${origin}${url}`)).status;
const reload = async () => { await page.cdp('Page.reload'); await wait(2800); await page.run('window.confirm = () => true'); };

let generalId;
let generalFile;
let teamFile;

test('prepara servidor, navegador e painel', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {} await wait(100); }
  const state = await call('/api/state');
  await call('/api/patch', { catalog: { ...state.catalog, teams: [{ id: 'team_um', name: 'Time Um', abbr: 'TUM', type: 'club', placeId: 'other' }] } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--autoplay-policy=no-user-gesture-required', '--no-first-run', '--window-size=1600,900', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
  let target = null;
  for (let attempt = 0; attempt < 60 && !target; attempt += 1) { try { target = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {} await wait(100); }
  page = await connect(target.webSocketDebuggerUrl);
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(3000);
  await page.run('window.confirm = () => true');
  assert.equal(await page.run('typeof window.PlacarTrackPanel'), 'object', 'módulo das trilhas do painel carregado');
});

test('Banco: enviar trilha geral, marcar padrão, trilha do time', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  await openPage('library');
  // Arquivo que não é áudio: erro claro e nada gravado.
  const bad = path.join(audioDir, 'texto.txt');
  fs.writeFileSync(bad, 'isto não é áudio');
  await chooseFile('#catalogTrackFile', bad);
  await wait(800);
  assert.equal((await call('/api/state')).catalog.tracks.length, 0, 'arquivo que não é áudio não entra no Banco');
  assert.match(await page.run("document.querySelector('#toast').textContent"), /.+/, 'aviso de erro à vista');

  // Geral, com acento e espaço no nome.
  await chooseFile('#catalogTrackFile', audioFile('Gol Épico.wav'));
  await wait(1200);
  let state = await call('/api/state');
  assert.equal(state.catalog.tracks.length, 1);
  assert.equal(state.catalog.tracks[0].name, 'Gol Épico');
  generalId = state.catalog.tracks[0].id;
  generalFile = state.catalog.tracks[0].file;
  assert.match(await page.run("document.querySelector('#catalogTrackList').textContent"), /Gol Épico/, 'aparece na lista com o nome');

  // Padrão.
  await click('#catalogTrackList [data-track-default]');
  await wait(1000);
  state = await call('/api/state');
  assert.equal(state.catalog.defaultTrackId, generalId);

  // Ouvir.
  await click('#catalogTrackList [data-track-play]');
  await wait(800);
  let playing = await debug();
  assert.equal(playing.playing, true, 'ouvir toca no painel');
  assert.ok(playing.src.endsWith(generalFile));
  await page.run('window.PlacarTracks.stop()');

  // Trilha do time: abre o time pela árvore, envia, ouve.
  await click('[data-place="other"]');
  await wait(300);
  await click('[data-open-team="team_um"]');
  await wait(500);
  await chooseFile('#catalogTeamTrackFile', audioFile('Time Um.wav'));
  await wait(1200);
  state = await call('/api/state');
  const team = state.catalog.teams.find(item => item.id === 'team_um');
  assert.ok(team.goalTrack && team.goalTrack.file, 'goalTrack gravado no time');
  teamFile = team.goalTrack.file;
  assert.equal(await status(`/trilhas/${teamFile}`), 200);
  await click('#catalogTeamTrackPlay');
  await wait(800);
  playing = await debug();
  assert.equal(playing.playing, true);
  assert.ok(playing.src.endsWith(teamFile), 'tocou a trilha do time');
  await page.run('window.PlacarTracks.stop()');

  // Salvar o time não pode perder a trilha.
  await click('#catalogTeamSaveBtn');
  await wait(1000);
  assert.equal((await call('/api/state')).catalog.teams.find(item => item.id === 'team_um').goalTrack.file, teamFile, 'salvar o time mantém a trilha');

  // Remover a trilha do time: some do time e o arquivo é apagado.
  await click('#catalogTeamTrackClear');
  await wait(1200);
  state = await call('/api/state');
  assert.equal(state.catalog.teams.find(item => item.id === 'team_um').goalTrack, undefined);
  assert.equal(await status(`/trilhas/${teamFile}`), 404, 'arquivo da trilha do time apagado');

  // Remover a geral: some da lista, do padrão e do disco.
  await click('#catalogTrackList [data-track-remove]');
  await wait(1200);
  state = await call('/api/state');
  assert.equal(state.catalog.tracks.length, 0);
  assert.equal(state.catalog.defaultTrackId, '');
  assert.equal(await status(`/trilhas/${generalFile}`), 404);
  assert.doesNotMatch(await page.run("document.querySelector('#catalogTrackList').textContent"), /Gol Épico/);
});

test('Banco: excluir time apaga a trilha dele', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  await openPage('library');
  await click('[data-place="other"]');
  await wait(300);
  await click('[data-open-team="team_um"]');
  await wait(500);
  await chooseFile('#catalogTeamTrackFile', audioFile('Time Um 2.wav'));
  await wait(1200);
  const file = (await call('/api/state')).catalog.teams.find(item => item.id === 'team_um').goalTrack.file;
  assert.equal(await status(`/trilhas/${file}`), 200);
  await click('[data-catalog-delete="teams"]');
  await wait(1500);
  const state = await call('/api/state');
  assert.equal(state.catalog.teams.some(item => item.id === 'team_um'), false, 'time excluído');
  assert.equal(await status(`/trilhas/${file}`), 404, 'sem arquivo órfão');
});

test('Preparar: escolha por lado', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  // Uma geral (X) e dois times no Banco, montados direto no servidor.
  const sent = await (await fetch(`${origin}/api/tracks`, { method: 'POST', headers: { 'X-Track-Name': encodeURIComponent('Trilha X'), 'X-Track-Ext': 'wav' }, body: wav() })).json();
  generalId = sent.id;
  generalFile = sent.file;
  const own = await (await fetch(`${origin}/api/tracks`, { method: 'POST', headers: { 'X-Track-Name': encodeURIComponent('Do Time B'), 'X-Track-Ext': 'wav' }, body: wav() })).json();
  const state = await call('/api/state');
  await call('/api/patch', { catalog: { ...state.catalog, tracks: [{ id: sent.id, name: 'Trilha X', file: sent.file }], defaultTrackId: sent.id, teams: [{ id: 'team_a', name: 'Time A', abbr: 'TAA', type: 'club', placeId: 'other' }, { id: 'team_b', name: 'Time B', abbr: 'TBB', type: 'club', placeId: 'other', goalTrack: { id: own.id, file: own.file } }] } });
  await wait(900);
  await openPage('prepare');
  await click('[data-prepare-step="teams"]');
  await wait(300);
  await setValue('#trackModeHome', 'none');
  // Pausa de gente: com o PC ocupado, trocar duas vezes no mesmo instante perdia a segunda (a tela redesenhava com a
  // resposta da primeira antes de a segunda sair).
  await wait(600);
  await setValue('#trackModeHome', 'team');
  await setValue('#trackModeAway', 'general');
  await wait(300);
  assert.ok(await visible('#trackGeneralAway'), 'lista de trilhas gerais à vista');
  assert.equal(await visible('#trackGeneralHome'), false);
  await setValue('#trackGeneralAway', generalId);
  await wait(1000);
  const game = (await call('/api/state')).games.items[0];
  assert.deepEqual(game.teams.home.trackChoice, { mode: 'team', trackId: '', teamId: '' });
  assert.deepEqual(game.teams.away.trackChoice, { mode: 'general', trackId: generalId, teamId: '' });
  // De outro time.
  await setValue('#trackModeHome', 'other');
  await wait(300);
  assert.ok(await visible('#trackOtherHome'));
  await setValue('#trackOtherHome', 'team_b');
  await wait(1000);
  assert.deepEqual((await call('/api/state')).games.items[0].teams.home.trackChoice, { mode: 'other', trackId: '', teamId: 'team_b' });
  await setValue('#trackModeHome', 'team');
  await wait(800);
});

test('Ao vivo: ▶ Casa, ■ e volumes', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  // Acontecimento antigo (anterior à abertura do painel) não toca ao carregar.
  await call('/api/patch', { visual: { trackShow: { id: 900, action: 'play', side: 'home' } } });
  await wait(300);
  await reload();
  assert.equal((await debug()).playing, false, 'nada toca ao abrir o painel');
  await openPage('live');
  await page.run("(() => { try { localStorage.removeItem('placar.trackMuted'); } catch {} })()");

  // Volume do painel (0–100) guardado no navegador.
  await setValue('#trackVolumePanel', '30', 'input');
  assert.equal(await page.run("localStorage.getItem('placar.trackVolumePanel')"), '30');

  await click('#trackPlayHome');
  await wait(1800);
  const state = await call('/api/state');
  assert.equal(state.visual.trackShow.action, 'play');
  assert.equal(state.visual.trackShow.side, 'home');
  const playing = await debug();
  assert.equal(playing.playing, true, 'painel tocou');
  assert.ok(playing.src.endsWith(generalFile), 'tocou a trilha padrão (time sem trilha)');
  assert.ok(Math.abs(playing.volume - 0.3) < 0.01, `volume do painel (${playing.volume})`);

  await click('#trackStop');
  await wait(1800);
  assert.equal((await call('/api/state')).visual.trackShow.action, 'stop');
  assert.equal((await debug()).playing, false, 'parou');

  // Mudo: o pedido existe, mas o painel não toca.
  await click('#trackMute');
  assert.equal(await page.run("localStorage.getItem('placar.trackMuted')"), 'true');
  assert.equal(await page.run("document.querySelector('#trackMute').getAttribute('aria-pressed')"), 'true');
  await click('#trackPlayAway');
  await wait(1800);
  assert.equal((await call('/api/state')).visual.trackShow.side, 'away');
  assert.equal((await debug()).playing, false, 'mudo não toca');
  await click('#trackMute');

  // Volume do OBS.
  await setValue('#trackVolumeObs', '55', 'input');
  await wait(900);
  assert.equal((await call('/api/state')).visual.trackVolume, 55);
  await click('#trackStop');
  await wait(900);
});

test('Cenas: chave Tocar trilhas nesta cena', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  await openPage('scenes');
  assert.equal(await page.run("document.querySelector('#visualPlayTracks').checked"), true, 'cena 1 começa ligada');
  await page.run("document.querySelector('#visualPlayTracks').click()");
  await wait(1000);
  assert.equal((await call('/api/state')).visuals.items[0].playTracks, false);
  await page.run("document.querySelector('#visualPlayTracks').click()");
  await wait(1000);
  assert.equal((await call('/api/state')).visuals.items[0].playTracks, true);
  const before = (await call('/api/state')).visuals.items.length;
  await click('#duplicateVisual');
  await wait(1200);
  const scenes = (await call('/api/state')).visuals;
  assert.equal(scenes.items.length, before + 1);
  const copy = scenes.items.find(item => item.id === scenes.activeId);
  assert.equal(copy.playTracks, false, 'cópia nasce com as trilhas desligadas');
  assert.equal(scenes.items[0].playTracks, true, 'original continua ligada');
  assert.equal(await page.run("document.querySelector('#visualPlayTracks').checked"), false, 'chave mostra a cena em edição');
});

test('trocar de jogo não toca gol antigo ao voltar', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  await openPage('live');
  await page.run("(() => { window.__plays = []; window.__playOriginal = window.PlacarTrackPanel.play; window.PlacarTrackPanel.play = url => { window.__plays.push(url); return Promise.resolve(true); }; })()");
  const state = await call('/api/state');
  const first = state.games.items[0];
  const second = JSON.parse(JSON.stringify(first));
  second.id = 'game_outro';
  second.name = 'Outro jogo';
  await call('/api/patch', { games: { ...state.games, items: [first, second] } });
  await wait(1200);
  const goalIn = async (id) => {
    const current = await call('/api/state');
    await call('/api/patch', { games: { ...current.games, items: current.games.items.map(game => (game.id === id ? { ...game, match: { ...game.match, scoreHome: (game.match.scoreHome || 0) + 1 } } : game)) } });
  };
  // Troca para B, sai um gol em A (fora de vista) e volta para A: o gol de A é antigo, não toca.
  await call('/api/patch', { games: { activeId: 'game_outro' } });
  await wait(1500);
  await goalIn(first.id);
  await wait(1500);
  await call('/api/patch', { games: { activeId: first.id } });
  await wait(1800);
  assert.deepEqual(await page.run('window.__plays'), [], 'nada tocou ao voltar para o jogo');
  // Um gol novo no jogo em edição continua tocando.
  await goalIn(first.id);
  await wait(1800);
  assert.equal((await page.run('window.__plays')).length, 1, 'gol novo no jogo em edição toca');
  await page.run('window.PlacarTrackPanel.play = window.__playOriginal');
  const after = await call('/api/state');
  await call('/api/patch', { games: { ...after.games, activeId: first.id, items: after.games.items.filter(game => game.id === first.id) } });
});

test('aviso de som bloqueado', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  await openPage('live');
  assert.equal(await visible('#trackSoundNotice'), false, 'sem aviso no começo');
  // Parar logo depois de tocar (AbortError) ou arquivo que não carrega não é som barrado: sem aviso.
  const url = `/trilhas/${generalFile}`;
  assert.equal(await page.run(`(async () => { const pending = window.PlacarTrackPanel.play('${url}'); window.PlacarTrackPanel.stop(); await pending; return document.querySelector('#trackSoundNotice').hidden; })()`), true, 'stop() logo após play() não mostra o aviso');
  assert.equal(await page.run("(async () => { await window.PlacarTrackPanel.play('/trilhas/nao-existe.wav'); return document.querySelector('#trackSoundNotice').hidden; })()"), true, 'arquivo ausente não mostra o aviso');
  // O navegador barra o som de verdade (NotAllowedError): aviso.
  await page.run("(() => { window.__nativePlay = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('barrado', 'NotAllowedError')); })()");
  await click('#trackPlayAway');
  await wait(1800);
  await page.run('HTMLMediaElement.prototype.play = window.__nativePlay');
  assert.ok(await visible('#trackSoundNotice'), 'aviso à vista');
  assert.match(await page.run("document.querySelector('#trackSoundNotice').textContent"), /Clique para ativar o som/);
  await click('#trackSoundNotice');
  await wait(300);
  assert.equal(await visible('#trackSoundNotice'), false, 'some depois do clique');
});
