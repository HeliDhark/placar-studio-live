'use strict';

// Programa "Placar Studio Live.exe" (ícone na bandeja): compila com o csc do Windows, sobe o servidor escondido,
// segunda abertura não duplica, "--encerrar" fecha servidor e ícone, adota servidor já aberto e sai quando ele cai.
// Porta própria e dados temporários (nunca a 4567); PLACAR_NO_BROWSER=1 para não abrir o navegador.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const csc = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const skip = (process.platform !== 'win32' || !fs.existsSync(csc)) && 'sem csc.exe do Windows';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-programa-'));
const exe = path.join(work, 'Placar Studio Live.exe');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const children = [];
test.after(() => { for (const child of children) if (child.pid) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' }); try { fs.rmSync(work, { recursive: true, force: true }); } catch {} });

const environment = (port, dataRoot) => ({ ...process.env, PORT: String(port), PLACAR_ROOT: root, PLACAR_DATA_ROOT: dataRoot, PLACAR_NO_BROWSER: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DISCOVERY_PORT: String(port + 1) });
const alive = async port => { try { return (await fetch(`http://127.0.0.1:${port}/api/state`)).ok; } catch { return false; } };
const until = async (check, ms) => { for (let waited = 0; waited < ms; waited += 150) { if (await check()) return true; await wait(150); } return false; };
const running = child => child.exitCode === null && child.signalCode === null;
const launch = (env, args = []) => { const child = spawn(exe, args, { env, stdio: 'ignore' }); children.push(child); return child; };
const finished = child => new Promise(resolve => { if (!running(child)) resolve(child.exitCode); else child.once('exit', code => resolve(code)); });

test('compila o programa com o csc do Windows', { skip }, () => {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'launcher', 'compilar.ps1'), '-Saida', exe], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.ok(fs.existsSync(exe));
});

test('abre o servidor escondido, segunda abertura não duplica e --encerrar fecha tudo', { skip }, async () => {
  const port = 56600 + Math.floor(Math.random() * 300);
  const dataRoot = fs.mkdtempSync(path.join(work, 'dados-'));
  const env = environment(port, dataRoot);
  const tray = launch(env);
  assert.ok(await until(() => alive(port), 15000), 'servidor respondeu');
  const pid = fs.readFileSync(path.join(dataRoot, 'server.pid'), 'utf8').trim();

  const second = launch(env);
  assert.equal(await finished(second), 0, 'segunda abertura sai sozinha');
  assert.ok(running(tray), 'o primeiro continua na bandeja');
  assert.equal(fs.readFileSync(path.join(dataRoot, 'server.pid'), 'utf8').trim(), pid, 'não subiu outro servidor');

  const stop = launch(env, ['--encerrar']);
  assert.equal(await finished(stop), 0);
  assert.equal(await alive(port), false, 'servidor encerrado');
  assert.ok(await until(() => !running(tray), 5000), 'ícone da bandeja saiu');
});

test('adota servidor já aberto e sai da bandeja quando o servidor cai', { skip }, async () => {
  const port = 56900 + Math.floor(Math.random() * 300);
  const dataRoot = fs.mkdtempSync(path.join(work, 'dados-'));
  const env = environment(port, dataRoot);
  const server = spawn(path.join(root, 'runtime', 'node.exe'), ['server.js'], { cwd: root, env: { ...env, NO_OPEN: '1' }, stdio: 'ignore' });
  children.push(server);
  assert.ok(await until(() => alive(port), 15000));
  const tray = launch(env);
  await wait(2000);
  assert.ok(running(tray), 'ficou na bandeja');
  assert.equal(fs.readFileSync(path.join(dataRoot, 'server.pid'), 'utf8').trim(), String(server.pid), 'usou o servidor que já estava aberto');

  spawnSync('taskkill', ['/pid', String(server.pid), '/t', '/f'], { stdio: 'ignore' });
  assert.ok(await until(() => !running(tray), 8000), 'saiu quando o servidor caiu');
});
