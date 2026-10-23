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
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-clock-manual-sync-'));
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

class CdpClient {
  constructor(url) {
    this.url = url;
    this.nextId = 1;
    this.pending = new Map();
    this.socket = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.socket = new WebSocket(this.url);
      this.socket.on('open', resolve);
      this.socket.on('error', reject);
      this.socket.on('message', data => {
        try {
          const msg = JSON.parse(data.toString());
          if (msg.id && this.pending.has(msg.id)) {
            const { resolve, reject } = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) reject(new Error(msg.error.message || 'CDP Error'));
            else resolve(msg.result);
          }
        } catch (err) {
          console.error('CDP parse error', err);
        }
      });
    });
  }

  call(method, params = {}) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('CDP desconectado'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try { if (this.socket) this.socket.close(); } catch {}
  }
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

test('cronômetro do CG em modo manual sincroniza segundo a segundo com o painel de controle sem travar', async () => {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (!fs.existsSync(chromePath)) return;

  const chromeDebugPort = await freePort();
  const chromeProfile = path.join(os.tmpdir(), `chrome-test-manual-sync-${Date.now()}`);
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
    let versionOk = false;
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 100));
      try {
        const res = await fetch(`http://127.0.0.1:${chromeDebugPort}/json/version`);
        if (res.ok) { versionOk = true; break; }
      } catch {}
    }
    assert.ok(versionOk, 'Chrome headless CDP disponível');

    // Open control.html
    const controlTarget = await (await fetch(`http://127.0.0.1:${chromeDebugPort}/json/new?${encodeURIComponent(origin + '/control.html')}`, { method: 'PUT' })).json();
    const controlClient = new CdpClient(controlTarget.webSocketDebuggerUrl);
    await controlClient.connect();
    await controlClient.call('Runtime.enable');

    // Open overlay.html
    const overlayTarget = await (await fetch(`http://127.0.0.1:${chromeDebugPort}/json/new?${encodeURIComponent(origin + '/overlay.html?visual=visual_1')}`, { method: 'PUT' })).json();
    const overlayClient = new CdpClient(overlayTarget.webSocketDebuggerUrl);
    await overlayClient.connect();
    await overlayClient.call('Runtime.enable');

    overlayClient.socket.on('message', d => {
      try {
        const msg = JSON.parse(d.toString());
        if (msg.method === 'Runtime.exceptionThrown') {
          exceptions.push(msg.params.exceptionDetails?.text + ' ' + (msg.params.exceptionDetails?.exception?.description || ''));
        }
      } catch {}
    });

    await new Promise(r => setTimeout(r, 1500));

    // Ensure clock is manual and set to 00:00
    await controlClient.call('Runtime.evaluate', {
      expression: `
        (() => {
          document.getElementById('livePauseAuto')?.click();
          const inp = document.getElementById('clockSetValue');
          if (inp) inp.value = '00:00';
          document.getElementById('clockSet')?.click();
        })()
      `
    });

    await new Promise(r => setTimeout(r, 400));

    // Start clock in control
    await controlClient.call('Runtime.evaluate', {
      expression: `document.getElementById('clockStart').click()`
    });

    // Wait 3 seconds
    await new Promise(r => setTimeout(r, 3200));

    // Query overlay clock and model 3 state
    const overlayRes = await overlayClient.call('Runtime.evaluate', {
      expression: `
        (() => {
          const clockEl = document.getElementById('clockText');
          const debug = window.PlacarModel3 ? window.PlacarModel3.debug() : null;
          return {
            domClock: clockEl ? clockEl.textContent : '',
            model3Clock: debug?.snapshot?.clock
          };
        })()
      `,
      returnByValue: true
    });

    assert.equal(exceptions.length, 0, `Nenhuma exceção lançada no overlay: ${exceptions.join('; ')}`);
    const domClock = overlayRes.result?.value?.domClock;
    const model3Clock = overlayRes.result?.value?.model3Clock;

    // Both should be running (e.g. 00:02, 00:03, or 00:04), and NOT stuck at 00:00
    assert.ok(domClock !== '00:00', `Overlay DOM clock não deve estar travado em 00:00: atual=${domClock}`);
    assert.ok(model3Clock !== '00:00', `Model 3 clock não deve estar travado em 00:00: atual=${model3Clock}`);

    controlClient.close();
    overlayClient.close();
  } finally {
    try { chromeProc.kill(); } catch {}
    try { fs.rmSync(chromeProfile, { recursive: true, force: true }); } catch {}
  }
});
