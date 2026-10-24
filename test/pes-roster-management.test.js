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
const port = 49200 + Math.floor(Math.random() * 700);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-pes-roster-'));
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

test('PES: Elenco Fechado, Exclusividade de Clube e Transferência no Google Chrome (CDP)', async t => {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (!fs.existsSync(chromePath)) {
    t.skip('Google Chrome não encontrado em Program Files');
    return;
  }

  // Semente inicial: Flamengo (com Arrascaeta) e Fluminense (com Cano)
  const initialCatalog = {
    places: [
      { id: 'continent_america_sul', kind: 'continent', name: 'América do Sul', parentId: 'world' },
      { id: 'country_bra', kind: 'country', name: 'Brasil', parentId: 'continent_america_sul' }
    ],
    competitions: [],
    coaches: [],
    teams: [
      {
        id: 'team_fla',
        name: 'Flamengo',
        abbr: 'FLA',
        type: 'club',
        placeId: 'country_bra',
        crest: '/fla.png',
        playerIds: ['player_arrascaeta'],
        defaultStarterIds: ['player_arrascaeta']
      },
      {
        id: 'team_flu',
        name: 'Fluminense',
        abbr: 'FLU',
        type: 'club',
        placeId: 'country_bra',
        crest: '/flu.png',
        playerIds: ['player_cano'],
        defaultStarterIds: ['player_cano']
      }
    ],
    players: [
      {
        id: 'player_arrascaeta',
        name: 'Arrascaeta',
        position: 'MF',
        number: '14',
        memberships: [{ teamId: 'team_fla', number: '14', position: 'MF' }]
      },
      {
        id: 'player_cano',
        name: 'Cano Germán',
        position: 'FW',
        number: '14',
        memberships: [{ teamId: 'team_flu', number: '14', position: 'FW' }]
      }
    ]
  };

  await fetch(`${origin}/api/patch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ catalog: initialCatalog })
  });

  const chromeDebugPort = await freePort();
  const chromeProfile = path.join(os.tmpdir(), `chrome-pes-profile-${Date.now()}`);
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

    // Aguarda o painel carregar os scripts e inicializar
    for (let i = 0; i < 50; i++) {
      const evalRes = await client.call('Runtime.evaluate', {
        expression: 'Boolean(window.PlacarControl && window.PlacarControl.getState() && window.PlacarCatalog && window.PlacarCatalog.catalogData())',
        returnByValue: true
      });
      if (evalRes && evalRes.result && evalRes.result.value) break;
      await new Promise(r => setTimeout(r, 100));
    }

    // 1. Abre Banco Esportivo → América do Sul → Brasil → Fluminense
    const fluInspect = await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          document.querySelector('[data-page-target="library"]')?.click();
          document.querySelector('[data-place="continent_america_sul"]')?.click();
          document.querySelector('[data-place="country_bra"]')?.click();
          const optsBefore = [...document.querySelectorAll('#catalogPlaceClubs [data-open-team]')].map(chip => chip.dataset.openTeam);
          document.querySelector('[data-open-team="team_flu"]')?.click();

          const rosterRows = [...document.querySelectorAll('#catalogTeamRoster .catalog-roster-row')].map(r => r.textContent.trim());
          const hasArrascaeta = rosterRows.some(text => text.includes('Arrascaeta'));
          const hasCano = rosterRows.some(text => text.includes('Cano Germán'));
          const addOptions = [...document.querySelectorAll('#catalogTeamAddPlayerSelect option')].map(opt => ({ id: opt.value, label: opt.textContent.trim() }));

          return {
            optsBefore,
            teamSelectVal: document.getElementById('catalogTeamName')?.value === 'Fluminense' ? 'team_flu' : '',
            previewSrc: document.getElementById('catalogTeamCrestPreview')?.getAttribute('src'),
            rosterRows,
            hasArrascaeta,
            hasCano,
            addOptions
          };
        })()
      `,
      returnByValue: true
    });

    console.log('DEBUG fluInspect:', fluInspect.result.value);

    // ASSERTIVA CRUCIAL DO USUÁRIO:
    // Arrascaeta (do Flamengo) NÃO PODE APARECER no elenco do Fluminense!
    assert.equal(fluInspect.result.value.hasArrascaeta, false, 'Arrascaeta NÃO aparece na lista do Fluminense!');
    assert.equal(fluInspect.result.value.hasCano, true, 'Cano Germán aparece no elenco do Fluminense');

    // Verifica que Arrascaeta está disponível no seletor de transferência com o selo do seu clube atual
    const arrascaetaOption = fluInspect.result.value.addOptions.find(opt => opt.id === 'player_arrascaeta');
    assert.ok(arrascaetaOption, 'Arrascaeta aparece no seletor para adicionar/transferir');
    assert.ok(arrascaetaOption.label.includes('Flamengo'), 'Indica claramente que o atleta pertence ao Flamengo');

    // 2. Executa a transferência de Arrascaeta do Flamengo para o Fluminense
    const transferRes = await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          // Sobrescreve confirm para auto-aceitar transferência no teste
          window.confirm = () => true;

          const addSelect = document.getElementById('catalogTeamAddPlayerSelect');
          addSelect.value = 'player_arrascaeta';

          const addBtn = document.getElementById('catalogTeamAddPlayerBtn');
          addBtn.click();

          const rosterInputs = [...document.querySelectorAll('#catalogTeamRoster .roster-member')].map(i => i.value);

          // Clica em Salvar time (Atualizar time)
          const saveBtn = document.getElementById('catalogTeamSaveBtn');
          saveBtn.click();

          return {
            rosterInputs,
            toast: document.getElementById('toast')?.textContent,
            toastError: document.getElementById('toast')?.classList.contains('error')
          };
        })()
      `,
      returnByValue: true
    });

    console.log('DEBUG transferRes:', transferRes.result.value);

    await new Promise(r => setTimeout(r, 900));

    // 3. Verifica no estado do servidor se a exclusividade de clube do PES funcionou:
    // Fluminense agora tem Cano E Arrascaeta; Flamengo NÃO TEM MAIS Arrascaeta!
    const stateRes = await (await fetch(`${origin}/api/state`)).json();
    const updatedFlu = stateRes.catalog.teams.find(t => t.id === 'team_flu');
    const updatedFla = stateRes.catalog.teams.find(t => t.id === 'team_fla');
    const updatedArrascaeta = stateRes.catalog.players.find(p => p.id === 'player_arrascaeta');

    assert.ok(updatedFlu.playerIds.includes('player_arrascaeta'), 'Fluminense agora possui Arrascaeta');
    assert.ok(updatedFlu.playerIds.includes('player_cano'), 'Fluminense continua com Cano');
    assert.ok(!updatedFla.playerIds.includes('player_arrascaeta'), 'Flamengo perdeu o atleta (exclusividade de clube PES)');
    assert.equal(updatedArrascaeta.memberships.length, 1, 'Arrascaeta possui apenas 1 vínculo de clube');
    assert.equal(updatedArrascaeta.memberships[0].teamId, 'team_flu', 'Vínculo do atleta agora aponta para o Fluminense');

    // 4. Captura screenshot real no Google Chrome do elenco do Fluminense organizado no estilo PES
    await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          const saveBtn = document.getElementById('catalogTeamSaveBtn');
          if (saveBtn) saveBtn.scrollIntoView({ behavior: 'instant', block: 'center' });
        })()
      `
    });

    const screenshot = await client.call('Page.captureScreenshot', { format: 'png' });
    assert.ok(screenshot.data, 'Screenshot capturado');

    const artifactPath = path.join(os.tmpdir(), 'chrome-pes-roster-management.png');
    fs.writeFileSync(artifactPath, Buffer.from(screenshot.data, 'base64'));
    assert.ok(fs.existsSync(artifactPath), 'Screenshot gravado no artifact directory');

    // 5. Testa a ação de dispensar o jogador do elenco (transformando em Sem Clube)
    await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          const removeBtn = document.querySelector('[data-player-id="player_arrascaeta"]');
          if (removeBtn) removeBtn.click();

          const saveBtn = document.getElementById('catalogTeamSaveBtn');
          saveBtn.click();
        })()
      `
    });

    await new Promise(r => setTimeout(r, 900));

    const afterDispense = await (await fetch(`${origin}/api/state`)).json();
    const fluAfter = afterDispense.catalog.teams.find(t => t.id === 'team_flu');
    const arrascaetaAfter = afterDispense.catalog.players.find(p => p.id === 'player_arrascaeta');

    assert.ok(!fluAfter.playerIds.includes('player_arrascaeta'), 'Arrascaeta dispensado do Fluminense');
    assert.ok(arrascaetaAfter, 'Atleta NÃO foi deletado do banco esportivo geral');
    assert.equal(arrascaetaAfter.memberships.length, 0, 'Atleta ficou como Sem Clube');

    client.close();
  } finally {
    chromeProc.kill();
    try { fs.rmSync(chromeProfile, { recursive: true, force: true }); } catch {}
  }
});
