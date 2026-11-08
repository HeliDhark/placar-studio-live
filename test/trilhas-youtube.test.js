'use strict';

// Trilhas do YouTube: link aceito, instalação do yt-dlp (servidor local de mentira, nada vai ao GitHub) e o download
// com um "yt-dlp" de mentira (script .js). Nenhum teste acessa o YouTube nem a porta 4567.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const YoutubeTracks = require('../youtube-tracks');

const projectRoot = path.resolve(__dirname, '..');
const port = 43000 + Math.floor(Math.random() * 1000);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-youtube-test-'));
const fakeExe = path.join(dataRoot, 'ferramentas', 'fake-yt-dlp.js');
const argsLog = path.join(dataRoot, 'args.json');
let child;
let release;

// O "yt-dlp" de mentira: o ID do vídeo decide o que acontece. Vai pelo servidor de "release" (como o GitHub).
const FAKE = `'use strict';
const fs = require('fs');
const args = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(argsLog)}, JSON.stringify(args));
const url = args[args.length - 1];
const out = args[args.indexOf('-o') + 1];
if (url.endsWith('ERRERRERRER')) { process.stderr.write('ERROR: [youtube] ERRERRERRER: Private video. Sign in if you have access\\n'); process.exit(1); }
if (url.endsWith('LONGLONGLON')) process.exit(0);
fs.writeFileSync(out.replace('%(ext)s', 'm4a'), Buffer.alloc(2048, 1));
process.stdout.write('Hino do Vasco – Ação ao vivo\\n');
` + '// ' + 'x'.repeat(1200) + '\n';

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 75));
  }
  throw new Error('Servidor não iniciou para os testes.');
}
const post = async (url, body) => {
  const response = await fetch(`${origin}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  return { status: response.status, data: await response.json() };
};

test.before(async () => {
  release = http.createServer((req, res) => {
    if (req.url === '/latest') { res.writeHead(302, { Location: '/files/yt-dlp.exe' }); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    res.end(FAKE);
  });
  await new Promise(resolve => release.listen(0, '127.0.0.1', resolve));
  child = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1),
      PLACAR_YTDLP: fakeExe, PLACAR_YTDLP_URL: `http://127.0.0.1:${release.address().port}/latest` },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await waitForServer();
});

test.after(() => {
  if (child && !child.killed) child.kill('SIGTERM');
  if (release) release.close();
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
});

test('aceita só links do YouTube e tira o ID do vídeo', () => {
  assert.equal(YoutubeTracks.youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123&t=12'), 'dQw4w9WgXcQ');
  assert.equal(YoutubeTracks.youtubeId('https://youtu.be/dQw4w9WgXcQ?si=abc'), 'dQw4w9WgXcQ');
  assert.equal(YoutubeTracks.youtubeId('https://m.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(YoutubeTracks.youtubeId('https://music.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(YoutubeTracks.youtubeId('  https://youtube.com/live/dQw4w9WgXcQ  '), 'dQw4w9WgXcQ');
  assert.equal(YoutubeTracks.youtubeId('https://vimeo.com/watch?v=dQw4w9WgXcQ'), '');
  assert.equal(YoutubeTracks.youtubeId('https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ'), '');
  assert.equal(YoutubeTracks.youtubeId('https://www.youtube.com/watch?v=--rm -rf'), '');
  assert.equal(YoutubeTracks.youtubeId('https://www.youtube.com/playlist?list=PL123'), '');
  assert.equal(YoutubeTracks.youtubeId('file:///C:/x'), '');
  assert.equal(YoutubeTracks.youtubeId(''), '');
});

test('erros do yt-dlp viram mensagens em português', () => {
  assert.equal(YoutubeTracks.friendlyError('ERROR: [youtube] abc: Private video'), 'Esse vídeo é privado.');
  assert.equal(YoutubeTracks.friendlyError('ERROR: [youtube] abc: Video unavailable'), 'Esse vídeo não está disponível.');
  assert.match(YoutubeTracks.friendlyError('ERROR: algo novo'), /^O yt-dlp não conseguiu: algo novo/);
  assert.equal(YoutubeTracks.friendlyError(''), 'O yt-dlp não conseguiu baixar esse vídeo.');
});

test('link inválido é recusado antes de tudo', async () => {
  const { status, data } = await post('/api/tracks/youtube', { url: 'https://vimeo.com/123' });
  assert.equal(status, 400);
  assert.equal(data.ok, false);
});

test('sem o yt-dlp pede para instalar; a instalação segue o redirecionamento e baixa o arquivo', async () => {
  assert.equal((await (await fetch(`${origin}/api/tracks/youtube`)).json()).installed, false);
  const first = await post('/api/tracks/youtube', { url: 'https://youtu.be/AAAAAAAAAAA' });
  assert.equal(first.status, 409);
  assert.equal(first.data.needInstall, true);
  const install = await post('/api/tracks/youtube/install');
  assert.equal(install.data.ok, true, install.data.message);
  assert.equal(fs.readFileSync(fakeExe, 'utf8'), FAKE);
  assert.equal(fs.existsSync(fakeExe + '.part'), false);
  assert.equal((await (await fetch(`${origin}/api/tracks/youtube`)).json()).installed, true);
});

test('baixa o áudio M4A com o título do vídeo e serve a trilha', async () => {
  const { status, data } = await post('/api/tracks/youtube', { url: 'https://www.youtube.com/watch?v=AAAAAAAAAAA&list=PLx' });
  assert.equal(status, 200, data.message);
  assert.match(data.id, /^trk_[0-9a-f]{12}$/);
  assert.equal(data.file, `${data.id}.m4a`);
  assert.equal(data.name, 'Hino do Vasco – Ação ao vivo');
  assert.equal(fs.statSync(path.join(dataRoot, 'trilhas', data.file)).size, 2048);
  const args = JSON.parse(fs.readFileSync(argsLog, 'utf8'));
  assert.equal(args[args.length - 1], 'https://www.youtube.com/watch?v=AAAAAAAAAAA');
  assert.ok(args.includes('--no-playlist'));
  assert.ok(args.includes('--ignore-config'));
  assert.equal(args[args.indexOf('-f') + 1], 'bestaudio[ext=m4a]/140');
  assert.match(args[args.indexOf('--match-filters') + 1], /duration<=600/);
  const served = await fetch(`${origin}/trilhas/${data.file}`);
  assert.equal(served.status, 200);
});

test('vídeo longo (filtrado) e vídeo privado dão mensagem e não deixam arquivo', async () => {
  const before = fs.readdirSync(path.join(dataRoot, 'trilhas')).length;
  const long = await post('/api/tracks/youtube', { url: 'https://youtu.be/LONGLONGLON' });
  assert.equal(long.status, 422);
  assert.match(long.data.message, /10 minutos/);
  assert.equal(long.data.canUpdate, false);
  const priv = await post('/api/tracks/youtube', { url: 'https://youtu.be/ERRERRERRER' });
  assert.equal(priv.status, 422);
  assert.equal(priv.data.message, 'Esse vídeo é privado.');
  assert.equal(priv.data.canUpdate, true);
  assert.equal(fs.readdirSync(path.join(dataRoot, 'trilhas')).length, before);
});

test('o Exportar pacote leva o youtube-tracks.js mas não o yt-dlp', () => {
  const source = fs.readFileSync(path.join(projectRoot, 'server.js'), 'utf8');
  assert.match(source, /PACKAGE_FILES = \[[^\]]*'youtube-tracks\.js'/);
  assert.doesNotMatch(source, /addFolder\([^)]*ferramentas/);
});

test('yt-dlp: mensagens certas (robô/excesso ≠ idade; "webpage" não é idade) e o runtime do node vai junto', () => {
  assert.equal(YoutubeTracks.friendlyError("ERROR: [youtube] abc: Sign in to confirm you’re not a bot. Use --cookies"), 'O YouTube barrou o download por excesso de pedidos. Espere alguns minutos e tente de novo.');
  assert.equal(YoutubeTracks.friendlyError('ERROR: [youtube] abc: Sign in to confirm your age. This video may be inappropriate for some users.'), 'O YouTube pede login para esse vídeo (restrição de idade).');
  assert.match(YoutubeTracks.friendlyError('ERROR: [youtube] abc: Unable to download webpage'), /^O yt-dlp não conseguiu: Unable to download webpage/, '"webpage" tem "age" mas não é idade');
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../server.js'), 'utf8');
  assert.match(src, /downloadAudio\(\{ exe: ytdlpPath\(\), videoId, outDir: tracksRoot, id, jsRuntime: process\.execPath \}\)/);
});
