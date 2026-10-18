'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const net = require('node:net');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');

const projectRoot = path.resolve(__dirname, '..');
const port = 48900 + Math.floor(Math.random() * 1000);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-catalog-test-'));
let childServer = null;

// Carrega regras de negócio e motor de catálogo no contexto vm
function loadCatalogApply() {
  const sandbox = { window: {}, Date, Math, JSON, Number, String, Object, Array, Set, Map };
  const context = vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  }
  return sandbox.window.PlacarCatalogApply;
}

const { findTeamMatch, saveTeamFromGame, applyTeamToGame, searchTeams } = loadCatalogApply();

// Helper de requisições HTTP JSON
async function json(url, options) {
  const response = await fetch(`${origin}${url}`, options);
  assert.equal(response.ok, true, `${url} retornou ${response.status}`);
  return response.json();
}

async function jsonPost(url, body) {
  return json(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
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

// Cliente CDP mínimo para automação direta do Chrome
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

// Avatares SVG para testes com fotos limpas e sem dependência externa
const AVATAR_FLU_PHOTO = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="64" fill="#006633"/>
  <circle cx="64" cy="48" r="24" fill="#ffffff"/>
  <path d="M28 104 C28 82, 44 74, 64 74 C84 74, 100 82, 100 104 Z" fill="#990000"/>
</svg>
`);

const AVATAR_SAN_PHOTO = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="64" fill="#000000"/>
  <circle cx="64" cy="48" r="24" fill="#ffffff"/>
  <path d="M28 104 C28 82, 44 74, 64 74 C84 74, 100 82, 100 104 Z" fill="#ffffff"/>
</svg>
`);

const CREST_FLU_SVG = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">
  <path d="M50 5 L90 20 L90 60 C90 80, 50 95, 50 95 C50 95, 10 80, 10 60 L10 20 Z" fill="#006633" stroke="#990000" stroke-width="4"/>
  <text x="50" y="55" font-size="22" font-family="sans-serif" font-weight="bold" fill="#ffffff" text-anchor="middle">FFC</text>
</svg>
`);

const CREST_SAN_SVG = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">
  <path d="M50 5 L90 20 L90 60 C90 80, 50 95, 50 95 C50 95, 10 80, 10 60 L10 20 Z" fill="#ffffff" stroke="#000000" stroke-width="4"/>
  <text x="50" y="55" font-size="22" font-family="sans-serif" font-weight="bold" fill="#000000" text-anchor="middle">SFC</text>
</svg>
`);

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

test.beforeEach(async () => {
  await json('/api/reset', { method: 'POST' });
});

test('Bateria 3 - Cenário 1: Importação de Clubes com Identificadores Multi-Alimentador e Fotos', async () => {
  const catalog = { teams: [], players: [], coaches: [] };

  const game = {
    teams: {
      home: {
        name: 'Fluminense',
        abbr: 'FLU',
        crest: CREST_FLU_SVG,
        primary: '#006633',
        secondary: '#990000',
        textColor: '#ffffff',
        externalId: 'EV9L3kU4',
        externalIds: { flashscore: 'EV9L3kU4', sofascore: '' }
      },
      away: {
        name: 'Santos',
        abbr: 'SAN',
        crest: CREST_SAN_SVG,
        primary: '#000000',
        secondary: '#ffffff',
        textColor: '#ffffff',
        externalId: 'n3QdnjFB',
        externalIds: { flashscore: 'n3QdnjFB', sofascore: '1968' }
      }
    },
    lineups: {
      home: {
        coach: 'Marcão',
        coachPhoto: AVATAR_FLU_PHOTO,
        formation: '4-3-3',
        starters: [
          { number: '1', name: 'Fábio', position: 'GK', photo: AVATAR_FLU_PHOTO, externalId: 'p_fabio_1' },
          { number: '17', name: 'Agustín Canobbio', position: 'MF', photo: AVATAR_FLU_PHOTO, externalId: 'p_canobbio_17' },
          { number: '19', name: 'Castillo R.', position: 'FW', photo: AVATAR_FLU_PHOTO, externalId: 'p_castillo_19' }
        ],
        bench: [
          { number: '10', name: 'Ganso', position: 'MF', photo: AVATAR_FLU_PHOTO, externalId: 'p_ganso_10' }
        ]
      },
      away: {
        coach: 'Cuca',
        coachPhoto: AVATAR_SAN_PHOTO,
        formation: '4-3-3',
        starters: [
          { number: '1', name: 'Diógenes', position: 'GK', photo: AVATAR_SAN_PHOTO, externalId: 'p_diogenes_1' },
          { number: '11', name: 'Coutinho', position: 'MF', photo: AVATAR_SAN_PHOTO, externalId: 'p_coutinho_11' },
          { number: '10', name: 'Neymar', position: 'FW', photo: AVATAR_SAN_PHOTO, externalId: 'p_neymar_10' }
        ],
        bench: [
          { number: '19', name: 'Furch J.', position: 'FW', photo: AVATAR_SAN_PHOTO, externalId: 'p_furch_19' }
        ]
      }
    },
    flashscore: {
      homeExternalId: 'EV9L3kU4',
      awayExternalId: 'n3QdnjFB'
    }
  };

  // Salva Fluminense no banco esportivo
  const resHome = saveTeamFromGame(catalog, game, 'home');
  assert.ok(resHome && resHome.team, 'Fluminense salvo no Banco');
  assert.equal(resHome.isUpdate, false, 'Primeira importação deve ser criação');
  assert.equal(resHome.team.name, 'Fluminense');
  assert.equal(resHome.team.externalIds.flashscore, 'EV9L3kU4');
  assert.equal(resHome.playerCount, 4);

  // Salva Santos no banco esportivo (com ID SofaScore e Flashscore)
  const resAway = saveTeamFromGame(catalog, game, 'away');
  assert.ok(resAway && resAway.team, 'Santos salvo no Banco');
  assert.equal(resAway.isUpdate, false);
  assert.equal(resAway.team.name, 'Santos');
  assert.equal(resAway.team.externalIds.flashscore, 'n3QdnjFB');
  assert.equal(resAway.team.externalIds.sofascore, '1968');
  assert.equal(resAway.playerCount, 4);

  // Confirma catálogo com exatamente 2 times, 8 jogadores e 2 técnicos
  assert.equal(catalog.teams.length, 2);
  assert.equal(catalog.players.length, 8);
  assert.equal(catalog.coaches.length, 2);

  // Confirma que os atletas possuem fotos e memberships vinculadas
  const canobbio = catalog.players.find(p => p.name === 'Agustín Canobbio');
  assert.ok(canobbio && canobbio.photo, 'Canobbio possui foto');
  assert.equal(canobbio.memberships[0].teamId, resHome.team.id);
  assert.equal(canobbio.memberships[0].photo, AVATAR_FLU_PHOTO);

  const coutinho = catalog.players.find(p => p.name === 'Coutinho');
  assert.ok(coutinho && coutinho.photo, 'Coutinho possui foto');
  assert.equal(coutinho.memberships[0].teamId, resAway.team.id);

  // Confirma técnicos
  const marcao = catalog.coaches.find(c => c.name === 'Marcão');
  assert.ok(marcao && marcao.photo, 'Técnico Marcão possui foto');
  const cuca = catalog.coaches.find(c => c.name === 'Cuca');
  assert.ok(cuca && cuca.photo, 'Técnico Cuca possui foto');
});

test('Bateria 3 - Cenário 2: Anti-Conflito por Identificador Flashscore (Prevenção de Duplicatas)', async () => {
  const catalog = { teams: [], players: [], coaches: [] };

  const game = {
    teams: {
      home: {
        name: 'Fluminense',
        externalId: 'EV9L3kU4',
        externalIds: { flashscore: 'EV9L3kU4' }
      }
    },
    lineups: {
      home: {
        coach: 'Marcão',
        starters: [{ number: '1', name: 'Fábio', position: 'GK' }],
        bench: []
      }
    },
    flashscore: { homeExternalId: 'EV9L3kU4' }
  };

  // 1ª importação: cria o clube
  const first = saveTeamFromGame(catalog, game, 'home');
  assert.equal(first.isUpdate, false);
  assert.equal(catalog.teams.length, 1);

  // 2ª importação (mesmo clube, mesmo Flashscore ID com atualização de técnico ou elenco)
  const second = saveTeamFromGame(catalog, game, 'home');
  assert.equal(second.isUpdate, true, 'Detectou o clube pré-existente e acionou atualização');
  assert.equal(catalog.teams.length, 1, 'Não duplicou o clube no Banco');
  assert.equal(catalog.teams[0].id, first.team.id, 'Preservou o ID interno do clube');
});

test('Bateria 3 - Cenário 3: Anti-Conflito e Fusão Multi-Alimentador por ID SofaScore / Flashscore', async () => {
  const catalog = { teams: [], players: [], coaches: [] };

  // Clube pré-existente cadastrado originalmente via SofaScore (ex.: Arsenal com SofaScore ID 42)
  const preExistingArsenal = {
    id: 'team_arsenal_legacy',
    name: 'Arsenal',
    abbr: 'ARS',
    type: 'club',
    externalIds: { sofascore: '42', flashscore: '' },
    externalId: '',
    playerIds: [],
    defaultStarterIds: [],
    coachIds: []
  };
  catalog.teams.push(preExistingArsenal);

  // Agora o usuário puxa o Arsenal pelo link do Flashscore (Flashscore ID 4f1OWSFi)
  const flashscoreArsenalGame = {
    teams: {
      away: {
        name: 'Arsenal',
        abbr: 'ARS',
        crest: 'https://static.flashscore.com/res/image/data/arsenal.png',
        externalId: 'arsenal-4f1OWSFi',
        externalIds: { flashscore: 'arsenal-4f1OWSFi', sofascore: '' }
      }
    },
    lineups: {
      away: {
        coach: 'Mikel Arteta',
        starters: [
          { number: '7', name: 'Saka', position: 'FW' }
        ],
        bench: []
      }
    },
    flashscore: { awayExternalId: 'arsenal-4f1OWSFi' }
  };

  const match = findTeamMatch(catalog, {
    name: 'Arsenal',
    flashscoreId: 'arsenal-4f1OWSFi',
    sofascoreId: ''
  });
  assert.ok(match, 'Localizou Arsenal existente pelo nome compatível');
  assert.equal(match.id, 'team_arsenal_legacy');

  const result = saveTeamFromGame(catalog, flashscoreArsenalGame, 'away');
  assert.equal(result.isUpdate, true);
  assert.equal(catalog.teams.length, 1, 'Arsenal NÃO foi duplicado no Banco');

  // Confirma fusão dos identificadores de ambos os alimentadores
  const savedArsenal = catalog.teams[0];
  assert.equal(savedArsenal.externalIds.sofascore, '42', 'Manteve o ID do SofaScore');
  assert.equal(savedArsenal.externalIds.flashscore, 'arsenal-4f1OWSFi', 'Incorporou o ID do Flashscore');
  assert.equal(savedArsenal.coachIds.length, 1);
});

test('Bateria 3 - Cenário 4: Atualização Idempotente com Enriquecimento de Fotos', async () => {
  const catalog = { teams: [], players: [], coaches: [] };

  // Jogador inicialmente importado sem foto
  const gameInitial = {
    teams: {
      home: { name: 'Fluminense', externalId: 'EV9L3kU4' }
    },
    lineups: {
      home: {
        coach: 'Marcão',
        starters: [{ number: '19', name: 'Castillo R.', position: 'FW', photo: '' }],
        bench: []
      }
    },
    flashscore: { homeExternalId: 'EV9L3kU4' }
  };

  saveTeamFromGame(catalog, gameInitial, 'home');
  const initialPlayer = catalog.players.find(p => p.name === 'Castillo R.');
  assert.equal(initialPlayer.photo, '');

  // Leitura subsequente do alimentador agora traz a foto oficial
  const gameWithPhoto = {
    teams: {
      home: { name: 'Fluminense', externalId: 'EV9L3kU4' }
    },
    lineups: {
      home: {
        coach: 'Marcão',
        starters: [{ number: '19', name: 'Castillo R.', position: 'FW', photo: AVATAR_FLU_PHOTO }],
        bench: []
      }
    },
    flashscore: { homeExternalId: 'EV9L3kU4' }
  };

  saveTeamFromGame(catalog, gameWithPhoto, 'home');
  const updatedPlayer = catalog.players.find(p => p.name === 'Castillo R.');
  assert.equal(updatedPlayer.photo, AVATAR_FLU_PHOTO, 'Foto foi enriquecida com sucesso');
  assert.equal(updatedPlayer.memberships[0].photo, AVATAR_FLU_PHOTO);

  // Leitura subsequente com campo vazio NÃO apaga a foto já conquistada
  const gameEmptyPhoto = {
    teams: {
      home: { name: 'Fluminense', externalId: 'EV9L3kU4' }
    },
    lineups: {
      home: {
        coach: 'Marcão',
        starters: [{ number: '19', name: 'Castillo R.', position: 'FW', photo: '' }],
        bench: []
      }
    },
    flashscore: { homeExternalId: 'EV9L3kU4' }
  };

  saveTeamFromGame(catalog, gameEmptyPhoto, 'home');
  const preservedPlayer = catalog.players.find(p => p.name === 'Castillo R.');
  assert.equal(preservedPlayer.photo, AVATAR_FLU_PHOTO, 'Foto existente foi preservada');
});

test('Bateria 3 - Cenário 5: Renderização Real no Google Chrome via CDP (com Fotos Importadas e Captura)', async t => {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (!fs.existsSync(chromePath)) {
    t.skip('Google Chrome não encontrado');
    return;
  }

  const chromeDebugPort = await freePort();
  const chromeProfile = path.join(os.tmpdir(), `chrome-photos-profile-${Date.now()}`);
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
    assert.ok(versionOk, 'Chrome respondeu via CDP');

    const overlayUrl = `${origin}/overlay.html`;
    const tabTarget = await (await fetch(`http://127.0.0.1:${chromeDebugPort}/json/new?${encodeURIComponent(overlayUrl)}`, { method: 'PUT' })).json();
    assert.ok(tabTarget.webSocketDebuggerUrl, 'Aba criada');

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
    assert.ok(overlayReady, 'Overlay carregado no Chrome');

    // Monta a cena do Modelo 3 TV com os escudos e dispara o GC de autor do gol com a foto do jogador
    await client.call('Runtime.evaluate', {
      expression: `
        (() => {
          const root = document.getElementById('model3Root');
          if (root) window.PlacarModel3.mount(root);

          window.PlacarModel3.render({
            home: {
              name: 'Fluminense',
              abbr: 'FLU',
              score: 1,
              crest: ${JSON.stringify(CREST_FLU_SVG)},
              colors: { dark: '#006633', light: '#990000' }
            },
            away: {
              name: 'Santos',
              abbr: 'SAN',
              score: 0,
              crest: ${JSON.stringify(CREST_SAN_SVG)},
              colors: { dark: '#000000', light: '#ffffff' }
            },
            clock: '04:15',
            period: '1T'
          }, { template: 'tv' });

          window.PlacarModel3.show();

          // Dispara autor do gol (Castillo R.) com a foto importada do banco
          window.PlacarModel3.playScorer('home', {
            number: '19',
            name: 'Castillo R.',
            photo: ${JSON.stringify(AVATAR_FLU_PHOTO)}
          });
        })()
      `
    });

    // Aguarda a entrada da faixa do autor com a foto no Chrome
    await new Promise(r => setTimeout(r, 1200));

    // Captura screenshot da cena renderizada no Google Chrome
    const screenshot = await client.call('Page.captureScreenshot', { format: 'png' });
    assert.ok(screenshot.data, 'Screenshot com fotos capturado pelo Chrome');

    const artifactPath = path.join('C:\\Users\\Hugo\\.gemini\\antigravity\\brain\\c3948e25-9f42-402f-a7b4-28a411eb45d1', 'chrome-model3-imported-photos.png');
    fs.writeFileSync(artifactPath, Buffer.from(screenshot.data, 'base64'));
    assert.ok(fs.existsSync(artifactPath), 'Arquivo gravado no diretório de artefatos');

    client.close();
  } finally {
    chromeProc.kill();
    try { fs.rmSync(chromeProfile, { recursive: true, force: true }); } catch {}
  }
});
