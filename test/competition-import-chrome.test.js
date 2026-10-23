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
const port = 49700 + Math.floor(Math.random() * 200);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-competition-chrome-'));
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
          console.error('CDP parse error:', err);
        }
      });
    });
  }

  call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    if (this.socket) {
      try { this.socket.close(); } catch {}
    }
  }
}

function findChromeOrEdge() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

test('Validação Visual no Chrome (CDP): Importação de Competição, Clubes e Tabela Flashscore', async (t) => {
  const chromePath = findChromeOrEdge();
  if (!chromePath) {
    t.skip('Chrome ou Edge não encontrado para execução do teste CDP');
    return;
  }

  // 1. Inicia servidor em ambiente temporário
  childServer = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', PLACAR_DATA_ROOT: dataRoot },
    stdio: 'ignore'
  });
  await waitForServer();

  try {
    // 2. Prepara catálogo base com escopo PES
    const baseCatalog = {
      continents: [{ id: 'cont_sa', name: 'América do Sul' }],
      organizations: [{ id: 'org_conmebol', name: 'CONMEBOL', kind: 'confederation', continentId: 'cont_sa' }],
      countries: [{ id: 'country_bra', name: 'Brasil', continentId: 'cont_sa', confederationIds: ['org_conmebol'] }],
      federations: [{ id: 'fed_cbf', name: 'CBF', countryId: 'country_bra' }],
      teams: [
        { id: 'team_fla', name: 'Flamengo', abbr: 'FLA', type: 'club', countryId: 'country_bra', crest: '/fla.png', externalId: '4jcj2zMd', playerIds: ['p1'], defaultStarterIds: ['p1'] }
      ],
      players: [
        { id: 'p1', name: 'Arrascaeta', nationalityCountryId: 'country_uru', memberships: [{ teamId: 'team_fla', number: '14', position: 'MF' }] }
      ],
      coaches: [],
      competitions: []
    };

    await fetch(`${origin}/api/patch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ catalog: baseCatalog })
    });

    const chromeDebugPort = await freePort();
    const chromeProfile = path.join(os.tmpdir(), `chrome-comp-import-${Date.now()}`);
    fs.mkdirSync(chromeProfile, { recursive: true });

    const chromeProc = spawn(chromePath, [
      '--headless=new',
      `--remote-debugging-port=${chromeDebugPort}`,
      `--user-data-dir=${chromeProfile}`,
      '--no-first-run',
      '--disable-gpu',
      '--mute-audio',
      '--window-size=1440,900',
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
      assert.ok(versionOk, 'Chrome CDP ativo');

      const controlUrl = `${origin}/control.html`;
      const tabTarget = await (await fetch(`http://127.0.0.1:${chromeDebugPort}/json/new?${encodeURIComponent(controlUrl)}`, { method: 'PUT' })).json();
      assert.ok(tabTarget.webSocketDebuggerUrl, 'Aba do painel criada');

      const client = new CdpClient(tabTarget.webSocketDebuggerUrl);
      await client.connect();

      await client.call('Runtime.enable');
      await client.call('Page.enable');
      await client.call('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false
      });

      // Aguarda carregamento do painel de controle
      for (let i = 0; i < 40; i++) {
        const ready = await client.call('Runtime.evaluate', {
          expression: `Boolean(document.querySelector('[data-page-target="library"]'))`,
          returnByValue: true
        });
        if (ready.result && ready.result.value) break;
        await new Promise(r => setTimeout(r, 100));
      }

      // Navega para Biblioteca -> Competições
      for (let i = 0; i < 20; i++) {
        const nav = await client.call('Runtime.evaluate', {
          expression: `
            (() => {
              const libBtn = document.querySelector('[data-page-target="library"]');
              if (libBtn) libBtn.click();
              const compBtn = document.querySelector('[data-catalog-tab="competitions"]');
              if (compBtn) compBtn.click();
              return {
                libraryActive: document.querySelector('[data-page="library"]')?.classList.contains('active'),
                competitionsActive: document.querySelector('[data-catalog-panel="competitions"]')?.classList.contains('active')
              };
            })()
          `,
          returnByValue: true
        });
        if (nav.result && nav.result.value && nav.result.value.competitionsActive) break;
        await new Promise(r => setTimeout(r, 100));
      }

      // Injeta mock do preview da competição no Flashscore para teste rápido e estável
      await client.call('Runtime.evaluate', {
        expression: `
          (() => {
            const originalRequest = window.Placar.api.request;
            window.Placar.api.request = async (endpoint, opts) => {
              if (endpoint === '/api/catalog/flashscore-competition-preview') {
                return {
                  ok: true,
                  competition: {
                    name: 'Brasileirão Betano 2026',
                    country: 'Brasil',
                    logo: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="%2317bc4b"/><text x="32" y="38" font-size="20" text-anchor="middle" fill="white">BRA</text></svg>',
                    sourceUrl: 'https://www.flashscore.com.br/futebol/brasil/brasileirao-betano/classificacao/',
                    hasGroups: false,
                    groups: [],
                    tables: {
                      main: [
                        { position: 1, name: 'Botafogo', externalId: 'x7Lp79dF', crest: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="14" fill="%23000"/><text x="16" y="22" font-size="14" text-anchor="middle" fill="white">★</text></svg>', j: 30, w: 18, d: 7, l: 5, gf: 48, ga: 26, sg: 22, pts: 61, zone: 'Libertadores' },
                        { position: 2, name: 'Palmeiras', externalId: 'r1Zg9gJk', crest: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="14" fill="%23006437"/><text x="16" y="22" font-size="12" text-anchor="middle" fill="white">PAL</text></svg>', j: 30, w: 18, d: 6, l: 6, gf: 51, ga: 23, sg: 28, pts: 60, zone: 'Libertadores' },
                        { position: 3, name: 'Flamengo', externalId: '4jcj2zMd', crest: '/fla.png', j: 29, w: 15, d: 6, l: 8, gf: 45, ga: 32, sg: 13, pts: 51, zone: 'Libertadores' },
                        { position: 4, name: 'Fortaleza', externalId: 'zX7p99dF', crest: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="14" fill="%23002b66"/><text x="16" y="22" font-size="12" text-anchor="middle" fill="white">FOR</text></svg>', j: 29, w: 14, d: 7, l: 8, gf: 39, ga: 30, sg: 9, pts: 49, zone: 'Libertadores' }
                      ]
                    }
                  }
                };
              }
              return originalRequest(endpoint, opts);
            };
          })()
        `
      });

      // Preenche o campo da URL e clica em Importar Competição
      const triggerRes = await client.call('Runtime.evaluate', {
        expression: `
          (() => {
            const urlInput = document.getElementById('catalogCompetitionFlashscoreUrl');
            const importBtn = document.getElementById('catalogCompetitionFlashscoreImport');
            if (!urlInput || !importBtn) return { error: 'Campos não encontrados' };
            urlInput.value = 'https://www.flashscore.com.br/futebol/brasil/brasileirao-betano/classificacao/';
            importBtn.click();
            return { clicked: true };
          })()
        `,
        returnByValue: true
      });
      assert.ok(triggerRes.result?.value?.clicked, 'Botão de importação acionado');

      // Aguarda a importação concluir e o status atualizar
      let statusOk = false;
      let finalStatusText = '';
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 100));
        const statusRes = await client.call('Runtime.evaluate', {
          expression: `
            (() => {
              const el = document.getElementById('catalogCompetitionFlashscoreStatus');
              return el ? el.textContent : '';
            })()
          `,
          returnByValue: true
        });
        finalStatusText = statusRes.result?.value || '';
        if (finalStatusText.includes('importada com sucesso')) {
          statusOk = true;
          break;
        }
      }
      assert.ok(statusOk, `Status de sucesso esperado, obteve: "${finalStatusText}"`);

      // Inspeciona os campos da competição e tabela preenchida
      const inspectRes = await client.call('Runtime.evaluate', {
        expression: `
          (() => {
            const name = document.getElementById('catalogCompetitionName').value;
            const organizerType = document.getElementById('catalogCompetitionOrganizerType').value;
            const organizer = document.getElementById('catalogCompetitionOrganizer').value;
            const checkedParticipants = [...document.querySelectorAll('#catalogCompetitionParticipants input:checked')].map(i => i.value);
            const standingsRows = [...document.querySelectorAll('#catalogStandings .standings-row:not(.standings-head)')].map(row => {
              const teamName = row.querySelector('.standings-team')?.textContent.trim();
              const pos = row.querySelector('.standings-pos')?.textContent.trim();
              return { pos, teamName };
            });
            return { name, organizerType, organizer, checkedParticipants, standingsRowCount: standingsRows.length, standingsRows };
          })()
        `,
        returnByValue: true
      });

      const data = inspectRes.result?.value;
      assert.equal(data.name, 'Brasileirão Betano 2026', 'Nome da competição deve ser preenchido');
      assert.equal(data.organizerType, 'country', 'Organizado por país');
      assert.equal(data.organizerId || data.organizer, 'country_bra', 'País deve ser Brasil');
      assert.ok(data.checkedParticipants.length >= 4, 'Pelo menos 4 clubes marcados');
      assert.equal(data.standingsRowCount, 4, '4 clubes devem estar na tabela');

      // Verifica dados no servidor via /api/state
      const stateRes = await (await fetch(`${origin}/api/state`)).json();
      const updatedCatalog = stateRes.catalog;
      assert.ok(updatedCatalog.teams.some(t => t.name === 'Botafogo'), 'Botafogo deve ter sido criado');
      assert.ok(updatedCatalog.teams.some(t => t.name === 'Palmeiras'), 'Palmeiras deve ter sido criado');
      assert.ok(updatedCatalog.teams.some(t => t.name === 'Fortaleza'), 'Fortaleza deve ter sido criado');

      // Flamengo original preservado
      const flaTeam = updatedCatalog.teams.find(t => t.name === 'Flamengo');
      assert.equal(flaTeam.id, 'team_fla');
      assert.deepEqual(flaTeam.playerIds, ['p1'], 'Elenco do Flamengo intacto');

      // 4. Captura screenshot comprobatório 1 (cabeçalho e formulário)
      const screenshotRes = await client.call('Page.captureScreenshot', { format: 'png' });
      const buffer = Buffer.from(screenshotRes.data, 'base64');
      const artifactDir = 'C:\\Users\\Hugo\\.gemini\\antigravity\\brain\\c3948e25-9f42-402f-a7b4-28a411eb45d1';
      const screenshotPath = path.join(artifactDir, 'chrome-competition-import-flashscore.png');
      fs.writeFileSync(screenshotPath, buffer);
      assert.ok(fs.existsSync(screenshotPath), 'Screenshot salvo no disco');
      assert.ok(fs.statSync(screenshotPath).size > 10000, 'Screenshot tem tamanho válido (>10KB)');

      // 5. Rola até a tabela de classificação e captura screenshot comprobatório 2
      await client.call('Runtime.evaluate', {
        expression: `
          (() => {
            const table = document.getElementById('catalogStandings');
            if (table) table.scrollIntoView({ behavior: 'instant', block: 'center' });
          })()
        `
      });
      await new Promise(r => setTimeout(r, 200));

      const screenshotRes2 = await client.call('Page.captureScreenshot', { format: 'png' });
      const buffer2 = Buffer.from(screenshotRes2.data, 'base64');
      const screenshotPath2 = path.join(artifactDir, 'chrome-competition-import-standings.png');
      fs.writeFileSync(screenshotPath2, buffer2);
      assert.ok(fs.existsSync(screenshotPath2), 'Screenshot da tabela salvo no disco');
      assert.ok(fs.statSync(screenshotPath2).size > 10000, 'Screenshot da tabela tem tamanho válido (>10KB)');

      client.close();
    } finally {
      try { if (chromeProc && chromeProc.pid) spawn('taskkill', ['/pid', String(chromeProc.pid), '/f', '/t'], { stdio: 'ignore' }); } catch {}
      try { fs.rmSync(chromeProfile, { recursive: true, force: true }); } catch {}
    }
  } finally {
    try { if (childServer && childServer.pid) spawn('taskkill', ['/pid', String(childServer.pid), '/f', '/t'], { stdio: 'ignore' }); } catch {}
    try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
  }
});
