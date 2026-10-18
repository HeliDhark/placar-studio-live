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
const port = 49100 + Math.floor(Math.random() * 800);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-ui-e2e-'));
let childServer = null;

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${origin}/api/state`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  throw new Error('Servidor de teste não iniciou a tempo.');
}

function freePort() {
  return new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.unref();
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const address = socket.address();
      socket.close(() => resolve(address.port));
    });
  });
}

class CdpClient {
  constructor(url) {
    this.url = url;
    this.nextId = 1;
    this.pending = new Map();
    this.socket = null;
  }

  async connect() {
    this.socket = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.socket.once('open', resolve);
      this.socket.once('error', reject);
    });
    this.socket.on('message', data => {
      let message;
      try { message = JSON.parse(String(data)); } catch { return; }
      if (!message.id || !this.pending.has(message.id)) return;
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message || 'Falha no CDP'));
      else pending.resolve(message.result || {});
    });
    this.socket.on('close', () => {
      for (const pending of this.pending.values()) pending.reject(new Error('Aba CDP fechada'));
      this.pending.clear();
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
  childServer = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', PLACAR_DATA_ROOT: dataRoot },
    stdio: 'ignore'
  });
  await waitForServer();
});

test.after(() => {
  if (childServer) childServer.kill();
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
});

test('Bateria 4 - End-to-End no Google Chrome: Painel do Banco Esportivo e Atualização de Time por Link', async t => {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (!fs.existsSync(chromePath)) {
    t.skip('Google Chrome não encontrado em Program Files');
    return;
  }

  const chromeDebugPort = await freePort();
  const chromeProfile = path.join(os.tmpdir(), `chrome-ui-profile-${Date.now()}`);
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
    // 1. Aguarda inicialização do Chrome
    let versionOk = false;
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 100));
      try {
        const res = await fetch(`http://127.0.0.1:${chromeDebugPort}/json/version`);
        if (res.ok) { versionOk = true; break; }
      } catch {}
    }
    assert.ok(versionOk, 'Chrome CDP ativo');

    // 2. Inicializa catálogo com países para permitir salvar clubes ANTES de carregar o painel
    await fetch(`${origin}/api/patch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        catalog: {
          countries: [
            { id: 'country_eng', name: 'Inglaterra' },
            { id: 'country_bra', name: 'Brasil' }
          ]
        }
      })
    });

    // 3. Abre control.html no Chrome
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

    // Aguarda o painel carregar os scripts e inicializar completamente
    let panelReady = false;
    for (let i = 0; i < 50; i++) {
      const evalRes = await client.call('Runtime.evaluate', {
        expression: 'Boolean(window.PlacarControl && window.PlacarControl.getState() && window.PlacarCatalog && window.PlacarCatalog.catalogData())',
        returnByValue: true
      });
      if (evalRes && evalRes.result && evalRes.result.value) {
        panelReady = true;
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(panelReady, 'Painel de controle carregado no Chrome');

    // 4. Executa interação real no painel: navega para Banco Esportivo -> Times
    const setupUi = await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          // Clica no menu lateral: Banco esportivo
          const navBtn = document.querySelector('[data-page-target="library"]');
          if (navBtn) navBtn.click();

          // Clica na aba: 3. Times e seleções
          const tabBtn = document.querySelector('[data-catalog-tab="teams"]');
          if (tabBtn) tabBtn.click();

          // Insere o link do SofaScore do Arsenal no campo de importação
          const inputUrl = document.getElementById('catalogTeamImportUrl');
          if (inputUrl) {
            inputUrl.value = 'https://www.sofascore.com/team/football/arsenal/42';
            inputUrl.dispatchEvent(new Event('input', { bubbles: true }));
          }

          // Clica no botão "Puxar informações"
          const pullBtn = document.getElementById('catalogTeamImportPull');
          if (pullBtn) pullBtn.click();

          return {
            pageActive: document.querySelector('.page[data-page="library"]')?.classList.contains('active'),
            tabActive: document.querySelector('[data-catalog-tab="teams"]')?.classList.contains('active'),
            urlFilled: inputUrl?.value,
            saveBtnText: document.getElementById('catalogTeamSaveBtn')?.textContent
          };
        })()
      `,
      returnByValue: true
    });

    assert.equal(setupUi.result.value.pageActive, true, 'Página do Banco Esportivo ativada');
    assert.equal(setupUi.result.value.tabActive, true, 'Aba de Times e seleções ativada');

    // Aguarda o processamento de pullTeamImport no Chrome
    await new Promise(r => setTimeout(r, 500));

    // 5. Inspeciona o estado dos campos do time após importar pelo SofaScore
    const sofaState = await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          // Garante país selecionado
          const countrySelect = document.getElementById('catalogTeamCountry');
          if (countrySelect) {
            countrySelect.value = 'country_eng';
            countrySelect.dispatchEvent(new Event('change', { bubbles: true }));
          }

          return {
            teamName: document.getElementById('catalogTeamName')?.value,
            sofaId: document.getElementById('catalogTeamIdSofascore')?.value,
            countryVal: countrySelect?.value,
            optionsCount: countrySelect?.options?.length,
            saveBtnText: document.getElementById('catalogTeamSaveBtn')?.textContent
          };
        })()
      `,
      returnByValue: true
    });

    assert.equal(sofaState.result.value.teamName, 'Arsenal', 'Nome preenchido como Arsenal');
    assert.equal(sofaState.result.value.sofaId, '42', 'ID do SofaScore preenchido como 42');
    assert.equal(sofaState.result.value.countryVal, 'country_eng', 'País selecionado como Inglaterra');
    assert.equal(sofaState.result.value.saveBtnText, 'Salvar time', 'Botão está como Salvar time para novo clube');

    // 6. Clica em "Salvar time" para gravar no Banco Esportivo
    const saveOutcome = await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          const saveBtn = document.getElementById('catalogTeamSaveBtn');
          if (saveBtn) saveBtn.click();
          return {
            toast: document.getElementById('toast')?.textContent,
            toastError: document.getElementById('toast')?.classList.contains('error')
          };
        })()
      `,
      returnByValue: true
    });

    // Aguarda propagação do patch e renderização
    await new Promise(r => setTimeout(r, 1000));

    // 7. Agora simula o usuário em "Novo time" digitando o link/ID do Flashscore para o mesmo time (Arsenal ID 4f1OWSFi)
    const updateCheck = await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          // Clica em "Novo time" para desmarcar o clube atual
          const newBtn = document.querySelector('[data-catalog-new="teams"]');
          if (newBtn) newBtn.click();

          // Digita o nome Arsenal
          const nameInput = document.getElementById('catalogTeamName');
          if (nameInput) {
            nameInput.value = 'Arsenal';
            nameInput.dispatchEvent(new Event('input', { bubbles: true }));
          }

          // Preenche o ID Flashscore diretamente no campo
          const fsInput = document.getElementById('catalogTeamIdFlashscore');
          if (fsInput) {
            fsInput.value = 'arsenal-4f1OWSFi';
            fsInput.dispatchEvent(new Event('input', { bubbles: true }));
          }

          // Rola até o botão de salvar para garantir que ele apareça na captura
          const saveBtn = document.getElementById('catalogTeamSaveBtn');
          if (saveBtn) saveBtn.scrollIntoView({ behavior: 'instant', block: 'center' });

          return {
            name: nameInput?.value,
            fsId: fsInput?.value,
            saveBtnText: document.getElementById('catalogTeamSaveBtn')?.textContent
          };
        })()
      `,
      returnByValue: true
    });

    assert.equal(updateCheck.result.value.name, 'Arsenal');
    assert.equal(updateCheck.result.value.fsId, 'arsenal-4f1OWSFi');
    assert.equal(updateCheck.result.value.saveBtnText, 'Atualizar time', 'O botão mudou dinamicamente para "Atualizar time" evitando duplicatas!');

    // 8. Captura screenshot real do Painel de Controle no Google Chrome
    const controlScreenshot = await client.call('Page.captureScreenshot', { format: 'png' });
    assert.ok(controlScreenshot.data, 'Screenshot do painel capturado');

    const controlArtifactPath = path.join('C:\\Users\\Hugo\\.gemini\\antigravity\\brain\\c3948e25-9f42-402f-a7b4-28a411eb45d1', 'chrome-control-panel-update-team.png');
    fs.writeFileSync(controlArtifactPath, Buffer.from(controlScreenshot.data, 'base64'));
    assert.ok(fs.existsSync(controlArtifactPath), 'Screenshot do painel gravado');

    // 9. Agora valida a cena do Modelo 3 TV no Chrome com escudos e GC
    const CREST_FLU_SVG = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="30" fill="%23006633"/><text x="32" y="38" font-size="16" text-anchor="middle" fill="white">FLU</text></svg>';
    const CREST_ARS_SVG = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="30" fill="%23db0007"/><text x="32" y="38" font-size="16" text-anchor="middle" fill="white">ARS</text></svg>';

    await fetch(`${origin}/api/patch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        match: { competition: 'Torneio Internacional' },
        teams: {
          home: { name: 'Fluminense', abbr: 'FLU', score: 2, crest: CREST_FLU_SVG, colors: { dark: '#006633', light: '#990000' } },
          away: { name: 'Arsenal', abbr: 'ARS', score: 1, crest: CREST_ARS_SVG, colors: { dark: '#db0007', light: '#ffffff' } }
        }
      })
    });

    const overlayUrl = `${origin}/overlay.html`;
    await client.call('Page.navigate', { url: overlayUrl });

    let overlayLoaded = false;
    for (let i = 0; i < 50; i++) {
      const evalRes = await client.call('Runtime.evaluate', {
        expression: 'Boolean(window.PlacarModel3 && document.getElementById("model3Root"))',
        returnByValue: true
      });
      if (evalRes && evalRes.result && evalRes.result.value) {
        overlayLoaded = true;
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(overlayLoaded, 'Overlay carregado no Chrome');

    // Renderiza a cena do Modelo 3 TV com o Arsenal e Fluminense com os escudos
    await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          const root = document.getElementById('model3Root');
          if (root) window.PlacarModel3.mount(root);

          window.PlacarModel3.render({
            home: {
              name: 'Fluminense',
              abbr: 'FLU',
              score: 2,
              crest: ${JSON.stringify(CREST_FLU_SVG)},
              colors: { dark: '#006633', light: '#990000' }
            },
            away: {
              name: 'Arsenal',
              abbr: 'ARS',
              score: 1,
              crest: ${JSON.stringify(CREST_ARS_SVG)},
              colors: { dark: '#db0007', light: '#ffffff' }
            },
            clock: '90:00',
            period: 'FIM'
          }, { template: 'tv' });

          window.PlacarModel3.show();

          // Exibe GC de substituição para mostrar a sincronia visual completa
          window.PlacarModel3.playSubstitution('away', {
            playerOut: { number: '7', name: 'Saka B.' },
            playerIn: { number: '19', name: 'Trossard L.' }
          });
        })()
      `
    });

    await new Promise(r => setTimeout(r, 1200));

    // Captura screenshot da cena final no Chrome
    const overlayScreenshot = await client.call('Page.captureScreenshot', { format: 'png' });
    assert.ok(overlayScreenshot.data, 'Screenshot do overlay capturado');

    const overlayArtifactPath = path.join('C:\\Users\\Hugo\\.gemini\\antigravity\\brain\\c3948e25-9f42-402f-a7b4-28a411eb45d1', 'chrome-model3-final-match.png');
    fs.writeFileSync(overlayArtifactPath, Buffer.from(overlayScreenshot.data, 'base64'));
    assert.ok(fs.existsSync(overlayArtifactPath), 'Screenshot do overlay gravado');

    client.close();
  } finally {
    chromeProc.kill();
    try { fs.rmSync(chromeProfile, { recursive: true, force: true }); } catch {}
  }
});
