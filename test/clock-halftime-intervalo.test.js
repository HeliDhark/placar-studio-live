'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');

const projectRoot = path.resolve(__dirname, '..');
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-ht-test-'));
let port;
let origin;
let childServer = null;

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.listen(0, '127.0.0.1', () => {
    const p = server.address().port;
    server.close(() => resolve(p));
  });
  server.on('error', reject);
});

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${origin}/api/state`);
      if (res.ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Servidor não subiu');
}

test.before(async () => {
  port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  childServer = spawn(process.execPath, [path.join(projectRoot, 'server.js')], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), PLACAR_DATA_DIR: dataRoot },
    stdio: 'ignore'
  });
  await waitForServer();
});

test.after(() => {
  if (childServer) {
    try { childServer.kill(); } catch {}
  }
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
});

test('período HALF_TIME e EXTRA_INTERVAL possuem rótulos adequados e relógio vazio no Modelo 3', async () => {
  const res = await fetch(`${origin}/api/state`);
  assert.ok(res.ok);

  const commonCode = fs.readFileSync(path.join(projectRoot, 'public/js/common.js'), 'utf8');
  assert.match(commonCode, /HALF_TIME:\s*'INTERVALO'/);
  assert.match(commonCode, /EXTRA_INTERVAL:\s*'INT PRORROGAÇÃO'/);
  assert.match(commonCode, /\['HALF_TIME',\s*'EXTRA_INTERVAL'.*?\]\.includes\(match\.period\)[\s\S]*?return\s*\{\s*clock:\s*'',/);
});

test('model3-render.js e overlay-model3.js evitam recorte parcial ("INT" -> "ERVALO") durante animações', () => {
  const renderCode = fs.readFileSync(path.join(projectRoot, 'public/js/model3-render.js'), 'utf8');
  assert.match(renderCode, /bind\.clip\s*\?\s*bind\.clip\(layer\)\s*:\s*layer\.clip/);

  const model3Code = fs.readFileSync(path.join(projectRoot, 'public/js/overlay-model3.js'), 'utf8');
  assert.match(model3Code, /clip\(layer\)[\s\S]*?isSingleBar\(data\.period\)[\s\S]*?1T/);
  assert.match(model3Code, /isSingleBar\(data\.period\)[\s\S]*?#ff979b9d/);
});

test('overlay.js e overlay-model3.js tratam INTERVALO como barra unificada e centralizada', () => {
  const overlayCode = fs.readFileSync(path.join(projectRoot, 'public/js/overlay.js'), 'utf8');
  assert.match(overlayCode, /const\s+contextOnly\s*=\s*\[['"]PRE_GAME['"],\s*['"]WARMUP['"],\s*['"]HALF_TIME['"],\s*['"]EXTRA_INTERVAL['"],\s*['"]PENALTY_WAIT['"],\s*['"]PENALTIES['"].*\]\.includes\(match\.period\);/);

  const model3Code = fs.readFileSync(path.join(projectRoot, 'public/js/overlay-model3.js'), 'utf8');
  assert.match(model3Code, /isSingleBar\(data\.period\)[\s\S]*?\/\s*retângulo 3\$\/i\.test/);
  assert.match(model3Code, /isSingleBar\(data\.period\)[\s\S]*?return\s*\[localLeft,\s*localRight\]/);
  assert.match(model3Code, /isSingleBar\(content\)[\s\S]*?\(centers\.home\s*\+\s*centers\.away\)\s*\/\s*2/);
});

test('Chrome Headless: renderização do intervalo no Modelo 3 exibe INTERVALO centralizado e sem erros', async () => {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (!fs.existsSync(chromePath)) return;

  // Atualiza estado do jogo para HALF_TIME
  await fetch(`${origin}/api/patch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      match: {
        period: 'HALF_TIME',
        clock: { seconds: 45 * 60, running: false, startedAt: null }
      },
      visuals: {
        items: [{
          id: 'visual_1',
          modules: {
            lineup: { enabled: false },
            scoreboard: { enabled: true, template: 'tv' }
          }
        }]
      }
    })
  });

  const chromeDebugPort = await freePort();
  const chromeProfile = path.join(os.tmpdir(), `chrome-test-ht-val-${Date.now()}`);
  fs.mkdirSync(chromeProfile, { recursive: true });

  const chromeProc = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${chromeDebugPort}`,
    `--user-data-dir=${chromeProfile}`,
    '--no-first-run',
    '--disable-gpu',
    '--mute-audio',
    '--window-size=1920,1080',
    'about:blank'
  ], { windowsHide: true });

  const exceptions = [];

  try {
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 100));
      try {
        const res = await fetch(`http://127.0.0.1:${chromeDebugPort}/json/version`);
        if (res.ok) break;
      } catch {}
    }

    const target = await (await fetch(`http://127.0.0.1:${chromeDebugPort}/json/new?${encodeURIComponent(origin + '/overlay.html?visual=visual_1')}`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    let nextId = 1;
    const pending = new Map();
    ws.on('message', d => {
      const m = JSON.parse(d.toString());
      if (m.method === 'Runtime.exceptionThrown') {
        exceptions.push(m.params.exceptionDetails?.text + ' ' + (m.params.exceptionDetails?.exception?.description || ''));
      }
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m.result);
        pending.delete(m.id);
      }
    });
    await new Promise(r => ws.on('open', r));
    const call = (method, params = {}) => {
      const id = nextId++;
      return new Promise(resolve => {
        pending.set(id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
    };
    await call('Runtime.enable');
    await new Promise(r => setTimeout(r, 5500));

    const evalResult = await call('Runtime.evaluate', {
      expression: `
        (() => {
          const debug = window.PlacarModel3 ? window.PlacarModel3.debug() : null;
          return {
            snapshotPeriod: debug?.snapshot?.period,
            snapshotClock: debug?.snapshot?.clock,
            domPeriod: document.getElementById('periodLabel')?.textContent
          };
        })()
      `,
      returnByValue: true
    });

    assert.equal(exceptions.length, 0, `Nenhuma exceção lançada no overlay: ${exceptions.join('; ')}`);
    assert.equal(evalResult.result?.value?.snapshotPeriod, 'INTERVALO');
    assert.equal(evalResult.result?.value?.snapshotClock, '');
    assert.equal(evalResult.result?.value?.domPeriod, 'INTERVALO');

    ws.close();
  } finally {
    try { chromeProc.kill(); } catch {}
    try { fs.rmSync(chromeProfile, { recursive: true, force: true }); } catch {}
  }
});
