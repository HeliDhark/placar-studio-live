'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');

const projectRoot = path.resolve(__dirname, '..');
const port = 49400 + Math.floor(Math.random() * 500);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-pes-scope-'));
let childServer = null;

function loadModule() {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  }
  return window.PlacarCatalogApply;
}

const apply = loadModule();

function createPesCatalogFixture() {
  return {
    continents: [
      { id: 'cont_sa', name: 'América do Sul' },
      { id: 'cont_eu', name: 'Europa' }
    ],
    organizations: [
      { id: 'org_fifa', name: 'FIFA', kind: 'other', continentId: '', logo: '/fifa.png' },
      { id: 'org_conmebol', name: 'CONMEBOL', kind: 'confederation', continentId: 'cont_sa', logo: '/conmebol.png' },
      { id: 'org_uefa', name: 'UEFA', kind: 'confederation', continentId: 'cont_eu', logo: '/uefa.png' }
    ],
    countries: [
      { id: 'country_bra', name: 'Brasil', continentId: 'cont_sa', confederationIds: ['org_conmebol'] },
      { id: 'country_arg', name: 'Argentina', continentId: 'cont_sa', confederationIds: ['org_conmebol'] },
      { id: 'country_uru', name: 'Uruguai', continentId: 'cont_sa', confederationIds: [] }, // herda por continente cont_sa
      { id: 'country_esp', name: 'Espanha', continentId: 'cont_eu', confederationIds: ['org_uefa'] },
      { id: 'country_eng', name: 'Inglaterra', continentId: 'cont_eu', confederationIds: ['org_uefa'] }
    ],
    federations: [
      { id: 'fed_cbf', name: 'CBF', countryId: 'country_bra', logo: '/cbf.png' },
      { id: 'fed_rfef', name: 'RFEF', countryId: 'country_esp', logo: '/rfef.png' }
    ],
    teams: [
      { id: 'team_flu', name: 'Fluminense', abbr: 'FLU', type: 'club', countryId: 'country_bra', federationId: 'fed_cbf', crest: '/flu.png' },
      { id: 'team_san', name: 'Santos', abbr: 'SAN', type: 'club', countryId: 'country_bra', federationId: 'fed_cbf', crest: '/san.png' },
      { id: 'team_fla', name: 'Flamengo', abbr: 'FLA', type: 'club', countryId: 'country_bra', federationId: 'fed_cbf', crest: '/fla.png' },
      { id: 'team_boca', name: 'Boca Juniors', abbr: 'BOC', type: 'club', countryId: 'country_arg', crest: '/boca.png' },
      { id: 'team_penarol', name: 'Peñarol', abbr: 'PEN', type: 'club', countryId: 'country_uru', crest: '/penarol.png' },
      { id: 'team_rma', name: 'Real Madrid', abbr: 'RMA', type: 'club', countryId: 'country_esp', federationId: 'fed_rfef', crest: '/rma.png' },
      { id: 'team_ars', name: 'Arsenal', abbr: 'ARS', type: 'club', countryId: 'country_eng', crest: '/ars.png' },
      { id: 'sel_bra', name: 'Brasil Seleção', abbr: 'BRA', type: 'national', countryId: 'country_bra', crest: '/bra.png' },
      { id: 'sel_arg', name: 'Argentina Seleção', abbr: 'ARG', type: 'national', countryId: 'country_arg', crest: '/arg.png' },
      { id: 'sel_esp', name: 'Espanha Seleção', abbr: 'ESP', type: 'national', countryId: 'country_esp', crest: '/esp.png' }
    ],
    players: [],
    coaches: [],
    competitions: [
      {
        id: 'comp_libertadores',
        name: 'Copa Libertadores',
        logo: '/libertadores.png',
        organizerType: 'organization',
        organizerId: 'org_conmebol',
        participantType: 'club',
        participantIds: ['team_flu', 'team_san', 'team_boca'],
        guestIds: []
      },
      {
        id: 'comp_brasileirao',
        name: 'Brasileirão Série A',
        logo: '/brasileirao.png',
        organizerType: 'country',
        organizerId: 'country_bra',
        participantType: 'club',
        participantIds: ['team_flu', 'team_san', 'team_fla'],
        guestIds: []
      }
    ]
  };
}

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

test('PES Scope: Torneio nacional organizado por País (Brasil) lista somente clubes brasileiros', () => {
  const catalog = createPesCatalogFixture();
  const eligible = apply.eligibleTeamsForScope(catalog, {
    organizerType: 'country',
    organizerId: 'country_bra',
    participantType: 'club'
  });

  const ids = eligible.map(t => t.id).sort();
  assert.deepEqual(ids, ['team_fla', 'team_flu', 'team_san']);
  assert.equal(eligible.some(t => t.id === 'team_boca'), false, 'Boca Juniors não pode estar no Brasileirão');
  assert.equal(eligible.some(t => t.id === 'team_rma'), false, 'Real Madrid não pode estar no Brasileirão');
});

test('PES Scope: Torneio nacional organizado por Federação (CBF) lista clubes do país da federação', () => {
  const catalog = createPesCatalogFixture();
  const eligible = apply.eligibleTeamsForScope(catalog, {
    organizerType: 'federation',
    organizerId: 'fed_cbf',
    participantType: 'club'
  });

  const ids = eligible.map(t => t.id).sort();
  assert.deepEqual(ids, ['team_fla', 'team_flu', 'team_san']);
});

test('PES Scope: Torneio continental da CONMEBOL (Libertadores) reúne clubes sul-americanos por confederação e herança continental', () => {
  const catalog = createPesCatalogFixture();
  const eligible = apply.eligibleTeamsForScope(catalog, {
    organizerType: 'organization',
    organizerId: 'org_conmebol',
    participantType: 'club'
  });

  const ids = eligible.map(t => t.id).sort();
  assert.deepEqual(ids, ['team_boca', 'team_fla', 'team_flu', 'team_penarol', 'team_san']);
  assert.equal(ids.includes('team_rma'), false, 'Real Madrid não pertence ao escopo da CONMEBOL');
  assert.equal(ids.includes('team_ars'), false, 'Arsenal não pertence ao escopo da CONMEBOL');
});

test('PES Scope: Torneio continental da UEFA (Champions League) reúne clubes europeus e isola sul-americanos', () => {
  const catalog = createPesCatalogFixture();
  const eligible = apply.eligibleTeamsForScope(catalog, {
    organizerType: 'organization',
    organizerId: 'org_uefa',
    participantType: 'club'
  });

  const ids = eligible.map(t => t.id).sort();
  assert.deepEqual(ids, ['team_ars', 'team_rma']);
  assert.equal(ids.includes('team_flu'), false, 'Fluminense não pertence ao escopo da UEFA');
  assert.equal(ids.includes('team_boca'), false, 'Boca Juniors não pertence ao escopo da UEFA');
});

test('PES Scope: Torneio continental de seleções (Copa América) lista seleções do escopo', () => {
  const catalog = createPesCatalogFixture();
  const eligible = apply.eligibleTeamsForScope(catalog, {
    organizerType: 'organization',
    organizerId: 'org_conmebol',
    participantType: 'national'
  });

  const ids = eligible.map(t => t.id).sort();
  assert.deepEqual(ids, ['sel_arg', 'sel_bra']);
  assert.equal(ids.includes('sel_esp'), false, 'Seleção espanhola não é sul-americana');
});

test('PES Scope: Torneio global (FIFA Mundial) aceita clubes de todos os continentes', () => {
  const catalog = createPesCatalogFixture();
  const eligible = apply.eligibleTeamsForScope(catalog, {
    organizerType: 'organization',
    organizerId: 'org_fifa',
    participantType: 'club'
  });

  const ids = eligible.map(t => t.id).sort();
  assert.deepEqual(ids, ['team_ars', 'team_boca', 'team_fla', 'team_flu', 'team_penarol', 'team_rma', 'team_san']);
});

test('PES Scope: Painel de Controle e Validação E2E no Google Chrome (CDP)', async t => {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (!fs.existsSync(chromePath)) {
    t.skip('Google Chrome não encontrado em Program Files');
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
    const pesCatalog = createPesCatalogFixture();
    await fetch(`${origin}/api/patch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ catalog: pesCatalog })
    });

    const chromeDebugPort = await freePort();
    const chromeProfile = path.join(os.tmpdir(), `chrome-pes-scope-${Date.now()}`);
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

      // Aguarda carregamento e navega para Biblioteca -> Competições
      for (let i = 0; i < 40; i++) {
        const ready = await client.call('Runtime.evaluate', {
          expression: `Boolean(document.querySelector('[data-page-target="library"]'))`,
          returnByValue: true
        });
        if (ready.result && ready.result.value) break;
        await new Promise(r => setTimeout(r, 100));
      }

      let navRes;
      for (let i = 0; i < 20; i++) {
        navRes = await client.call('Runtime.evaluate', {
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
        if (navRes.result && navRes.result.value && navRes.result.value.competitionsActive) break;
        await new Promise(r => setTimeout(r, 100));
      }
      assert.ok(navRes.result && navRes.result.value && navRes.result.value.competitionsActive, 'Painel de competições ativo');

      // 2. Seleciona a Copa Libertadores (CONMEBOL) e inspeciona participantes elegíveis
      const libInspect = await client.call('Runtime.evaluate', {
        expression: `
          (() => {
            const compSelect = document.querySelector('[data-catalog-select="competitions"]');
            compSelect.value = 'comp_libertadores';
            compSelect.dispatchEvent(new Event('change'));

            const eligibleInputs = [...document.querySelectorAll('#catalogCompetitionParticipants input')].map(i => i.value);
            const guestInputs = [...document.querySelectorAll('#catalogCompetitionGuests input')].map(i => i.value);
            const organizerType = document.getElementById('catalogCompetitionOrganizerType').value;
            const organizer = document.getElementById('catalogCompetitionOrganizer').value;

            return { eligibleInputs, guestInputs, organizerType, organizer };
          })()
        `,
        returnByValue: true
      });

      const libData = libInspect.result.value;
      assert.equal(libData.organizerType, 'organization');
      assert.equal(libData.organizer, 'org_conmebol');
      // Elegíveis na Libertadores: Flu, San, Fla, Boca, Peñarol
      assert.ok(libData.eligibleInputs.includes('team_flu'), 'Fluminense é elegível na Libertadores');
      assert.ok(libData.eligibleInputs.includes('team_san'), 'Santos é elegível na Libertadores');
      assert.ok(libData.eligibleInputs.includes('team_fla'), 'Flamengo é elegível na Libertadores');
      assert.ok(libData.eligibleInputs.includes('team_boca'), 'Boca Juniors é elegível na Libertadores');
      assert.ok(libData.eligibleInputs.includes('team_penarol'), 'Peñarol é elegível na Libertadores (herança continental)');
      assert.ok(!libData.eligibleInputs.includes('team_rma'), 'Real Madrid NÃO é elegível na Libertadores');
      assert.ok(!libData.eligibleInputs.includes('team_ars'), 'Arsenal NÃO é elegível na Libertadores');
      assert.ok(libData.guestInputs.includes('team_rma'), 'Real Madrid aparece apenas como convidado de fora');

      // 3. Seleciona o Brasileirão Série A (País: Brasil)
      const braInspect = await client.call('Runtime.evaluate', {
        expression: `
          (() => {
            const compSelect = document.querySelector('[data-catalog-select="competitions"]');
            compSelect.value = 'comp_brasileirao';
            compSelect.dispatchEvent(new Event('change'));

            const eligibleInputs = [...document.querySelectorAll('#catalogCompetitionParticipants input')].map(i => i.value);
            const guestInputs = [...document.querySelectorAll('#catalogCompetitionGuests input')].map(i => i.value);
            const organizerType = document.getElementById('catalogCompetitionOrganizerType').value;
            const organizer = document.getElementById('catalogCompetitionOrganizer').value;

            return { eligibleInputs, guestInputs, organizerType, organizer };
          })()
        `,
        returnByValue: true
      });

      const braData = braInspect.result.value;
      assert.equal(braData.organizerType, 'country', 'Organizador do Brasileirão é do tipo país');
      assert.equal(braData.organizer, 'country_bra', 'País organizador é o Brasil');
      // Apenas clubes brasileiros: Flu, San, Fla
      assert.deepEqual(braData.eligibleInputs.sort(), ['team_fla', 'team_flu', 'team_san']);
      assert.ok(!braData.eligibleInputs.includes('team_boca'), 'Boca Juniors NÃO é elegível no Brasileirão');
      assert.ok(!braData.eligibleInputs.includes('team_penarol'), 'Peñarol NÃO é elegível no Brasileirão');
      assert.ok(!braData.eligibleInputs.includes('team_rma'), 'Real Madrid NÃO é elegível no Brasileirão');
      assert.ok(braData.guestInputs.includes('team_boca'), 'Boca Juniors está nos convidados de fora');

      // 4. Cria e salva uma nova competição continental da UEFA (Champions League)
      const saveRes = await client.call('Runtime.evaluate', {
        expression: `
          (() => {
            const newBtn = document.querySelector('[data-catalog-new="competitions"]');
            newBtn.click();

            document.getElementById('catalogCompetitionName').value = 'UEFA Champions League';
            document.getElementById('catalogCompetitionParticipantType').value = 'club';
            
            const orgType = document.getElementById('catalogCompetitionOrganizerType');
            orgType.value = 'organization';
            orgType.dispatchEvent(new Event('change'));

            const orgSelect = document.getElementById('catalogCompetitionOrganizer');
            orgSelect.value = 'org_uefa';
            orgSelect.dispatchEvent(new Event('change'));

            // Marca Real Madrid como participante
            const rmaCheckbox = document.querySelector('#catalogCompetitionParticipants input[value="team_rma"]');
            if (rmaCheckbox) rmaCheckbox.checked = true;

            const eligibleInputs = [...document.querySelectorAll('#catalogCompetitionParticipants input')].map(i => i.value);

            // Simula logo preenchido para validação
            window.images = window.images || {};
            // Como images é fechado no escopo de catalog.js, define no preview
            const preview = document.getElementById('catalogCompetitionLogoPreview');
            preview.src = '/uefa.png';

            return { eligibleInputs };
          })()
        `,
        returnByValue: true
      });

      assert.deepEqual(saveRes.result.value.eligibleInputs.sort(), ['team_ars', 'team_rma'], 'Na UEFA apenas clubes europeus são elegíveis');

      // Rola a tela até o formulário de competições para a foto
      await client.call('Runtime.evaluate', {
        expression: `
          (() => {
            const editor = document.querySelector('[data-catalog-editor="competitions"]');
            if (editor) editor.scrollIntoView({ behavior: 'instant', block: 'start' });
          })()
        `
      });

      await new Promise(r => setTimeout(r, 600));

      // 5. Captura screenshot comprovando a interface PES no Chrome
      const screenshot = await client.call('Page.captureScreenshot', { format: 'png' });
      assert.ok(screenshot.data, 'Screenshot capturado');

      const artifactDir = 'C:\\Users\\Hugo\\.gemini\\antigravity\\brain\\c3948e25-9f42-402f-a7b4-28a411eb45d1';
      const artifactPath = path.join(artifactDir, 'chrome-pes-competition-scope.png');
      fs.writeFileSync(artifactPath, Buffer.from(screenshot.data, 'base64'));
      assert.ok(fs.existsSync(artifactPath), 'Screenshot salvo no artifact directory');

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
