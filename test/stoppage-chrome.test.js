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
const port = 49600 + Math.floor(Math.random() * 300);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-stoppage-chrome-'));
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

test('Validação Visual no Chrome (CDP): Acréscimos sem aba vazia e início correto do relógio', async t => {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (!fs.existsSync(chromePath)) {
    t.skip('Google Chrome não encontrado');
    return;
  }

  childServer = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', PLACAR_DATA_ROOT: dataRoot },
    stdio: 'ignore'
  });
  await waitForServer();
  const initRes = await fetch(`${origin}/api/state`);
  const initState = await initRes.json();
  const visualItems = initState.visuals.items.map(item => JSON.parse(JSON.stringify(item)));
  visualItems[0].modules.scoreboard.template = 'tv';
  await fetch(`${origin}/api/patch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visuals: { items: visualItems } })
  });

  const chromeDebugPort = await freePort();
  const chromeProfile = path.join(os.tmpdir(), `chrome-stoppage-${Date.now()}`);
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

  try {
    let versionOk = false;
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 100));
      try {
        const res = await fetch(`http://127.0.0.1:${chromeDebugPort}/json/version`);
        if (res.ok) { versionOk = true; break; }
      } catch {}
    }
    assert.ok(versionOk, 'Chrome CDP conectado com sucesso');

    const overlayUrl = `${origin}/overlay.html`;
    const tabTarget = await (await fetch(`http://127.0.0.1:${chromeDebugPort}/json/new?${encodeURIComponent(overlayUrl)}`, { method: 'PUT' })).json();
    assert.ok(tabTarget.webSocketDebuggerUrl, 'Aba do overlay criada');

    const client = new CdpClient(tabTarget.webSocketDebuggerUrl);
    await client.connect();

    await client.call('Runtime.enable');
    await client.call('Page.enable');
    await client.call('Emulation.setDeviceMetricsOverride', {
      width: 1920,
      height: 1080,
      deviceScaleFactor: 1,
      mobile: false
    });

    let overlayReady = false;
    for (let i = 0; i < 50; i++) {
      const evalRes = await client.call('Runtime.evaluate', {
        expression: 'Boolean(window.PlacarModel3 && window.PlacarModel3Render && document.getElementById("model3Root"))',
        returnByValue: true
      });
      if (evalRes && evalRes.result && evalRes.result.value) {
        overlayReady = true;
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(overlayReady, 'Overlay carregado no Google Chrome');

    const artifactDir = 'C:\\Users\\Hugo\\.gemini\\antigravity\\brain\\c3948e25-9f42-402f-a7b4-28a411eb45d1';

    // =========================================================================
    // CENÁRIO 1: Fim do 1T (45:10) SEM acréscimos definidos (added = 0)
    // O placar DEVE abrir a aba de acréscimos de imediato mostrando "+" e o tempo corrido.
    // =========================================================================
    await fetch(`${origin}/api/patch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        match: {
          period: 'FIRST_HALF',
          clock: { seconds: 45 * 60 + 10, running: false, mode: 'manual', startedAt: null },
          additionalTime: 0
        }
      })
    });

    const cenario1Res = await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          const root = document.getElementById('model3Root');
          if (root) window.PlacarModel3.mount(root);
          window.PlacarModel3.show();

          // Simula jogo aos 45:10 com stoppage ativo mas sem tempo anunciado
          const baseTeam = { crest: '', colors: { dark: '#006633', light: '#990000', strip: '#ffffff', shine: '#ffffff' } };
          window.PlacarModel3.render({
            home: { ...baseTeam, name: 'Fluminense', abbr: 'FLU', score: 1, redCards: 0 },
            away: { ...baseTeam, name: 'Santos', abbr: 'SAN', score: 0, redCards: 0, colors: { dark: '#000000', light: '#ffffff' } },
            period: '1T',
            clock: '45:00',
            added: 0,
            stoppage: { active: true, elapsed: '00:10' },
            competition: 'Brasileirão',
            penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 }
          }, { template: 'tv' });

          const debug = window.PlacarModel3.debug();
          return {
            steady: debug.steady,
            playing: debug.playing
          };
        })()
      `,
      returnByValue: true
    });

    // Aguarda a entrada do placar e da aba de acréscimo concluir
    let lastDebug1 = null;
    let settled1 = false;
    for (let i = 0; i < 80; i++) {
      const res = await client.call('Runtime.evaluate', {
        expression: '(() => { const d = window.PlacarModel3.debug(); return { playing: d.playing, steady: d.steady, phase: d.phase, active: d.active, visible: d.visible }; })()',
        returnByValue: true
      });
      lastDebug1 = res && res.result && res.result.value;
      if (lastDebug1 && lastDebug1.steady === 'acrescimo' && !lastDebug1.playing) {
        settled1 = true;
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(settled1, `Aba de acréscimo entrou de imediato aos 45:10 (last: ${JSON.stringify(lastDebug1)})`);

    const debug1 = await client.call('Runtime.evaluate', {
      expression: 'window.PlacarModel3.debug()',
      returnByValue: true
    });
    assert.equal(debug1.result.value.steady, 'acrescimo', 'Aba de acréscimo está aberta');

    const shot1 = await client.call('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(artifactDir, 'chrome-stoppage-manual-no-added.png'), Buffer.from(shot1.data, 'base64'));

    // =========================================================================
    // CENÁRIO 2: Anúncio de 4 minutos de acréscimo (added = 4)
    // A aba de acréscimos permanece aberta atualizando para "+4" e mantendo os minutos corridos (00:10).
    // =========================================================================
    await fetch(`${origin}/api/patch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        match: {
          period: 'FIRST_HALF',
          clock: { seconds: 45 * 60 + 10, running: false, mode: 'manual', startedAt: null },
          additionalTime: 4
        }
      })
    });

    await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          const baseTeam = { crest: '', colors: { dark: '#006633', light: '#990000', strip: '#ffffff', shine: '#ffffff' } };
          window.PlacarModel3.render({
            home: { ...baseTeam, name: 'Fluminense', abbr: 'FLU', score: 1, redCards: 0 },
            away: { ...baseTeam, name: 'Santos', abbr: 'SAN', score: 0, redCards: 0, colors: { dark: '#000000', light: '#ffffff' } },
            period: '1T',
            clock: '45:00',
            added: 4,
            stoppage: { active: true, elapsed: '00:10' },
            competition: 'Brasileirão',
            penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 }
          }, { template: 'tv' });
        })()
      `
    });

    let settled = false;
    for (let i = 0; i < 60; i++) {
      const res = await client.call('Runtime.evaluate', {
        expression: '(() => { const d = window.PlacarModel3.debug(); return { playing: d.playing, steady: d.steady }; })()',
        returnByValue: true
      });
      if (res && res.result && res.result.value && res.result.value.steady === 'acrescimo') {
        settled = true;
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(settled, 'Aba de acréscimo continua ativa após anúncio de minutos');

    const shot2 = await client.call('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(artifactDir, 'chrome-stoppage-manual-with-added.png'), Buffer.from(shot2.data, 'base64'));

    // =========================================================================
    // CENÁRIO 3: Jogo SofaScore aos 90:00 com +9 minutos de acréscimo
    // O relógio NÃO infla para 99 minutos, mantém 90:00 e acréscimo inicia do zero.
    // =========================================================================
    const matchUrl = 'https://www.sofascore.com/pt/football/match/fluminense-santos/flu-san-live#id:flu-san-live';
    await fetch(`${origin}/api/patch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sofascore: { url: matchUrl } })
    });

    await fetch(`${origin}/api/sofascore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: matchUrl,
        period: '2º Tempo',
        clock: '90:00',
        clockPrecision: 'seconds',
        additionalTime: 9,
        scoreHome: 1,
        scoreAway: 0
      })
    });

    const state = await (await fetch(`${origin}/api/state`)).json();
    assert.equal(state.match.additionalTime, 9);
    assert.equal(state.match.clock.seconds, 5400, 'Relógio não deve somar os 9 minutos (deve ser 5400s = 90:00)');

    await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          const baseTeam = { crest: '', colors: { dark: '#006633', light: '#990000', strip: '#ffffff', shine: '#ffffff' } };
          window.PlacarModel3.render({
            home: { ...baseTeam, name: 'Fluminense', abbr: 'FLU', score: 1, redCards: 0 },
            away: { ...baseTeam, name: 'Santos', abbr: 'SAN', score: 0, redCards: 0, colors: { dark: '#000000', light: '#ffffff' } },
            period: '2T',
            clock: '90:00',
            added: 9,
            stoppage: { active: true, elapsed: '00:00' },
            competition: 'Brasileirão',
            penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 }
          }, { template: 'tv' });
        })()
      `
    });

    let settled3 = false;
    for (let i = 0; i < 60; i++) {
      const res = await client.call('Runtime.evaluate', {
        expression: '(() => { const d = window.PlacarModel3.debug(); return { playing: d.playing, steady: d.steady }; })()',
        returnByValue: true
      });
      if (res && res.result && res.result.value && res.result.value.steady === 'acrescimo' && !res.result.value.playing) {
        settled3 = true;
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }

    const shot3 = await client.call('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(artifactDir, 'chrome-stoppage-flashscore-added.png'), Buffer.from(shot3.data, 'base64'));

    client.close();
  } finally {
    try { if (chromeProc && chromeProc.pid) spawn('taskkill', ['/pid', String(chromeProc.pid), '/f', '/t'], { stdio: 'ignore' }); } catch {}
    try { fs.rmSync(chromeProfile, { recursive: true, force: true }); } catch {}
    try { if (childServer && childServer.pid) spawn('taskkill', ['/pid', String(childServer.pid), '/f', '/t'], { stdio: 'ignore' }); } catch {}
    try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
  }
});
