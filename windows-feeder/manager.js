'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn, spawnSync } = require('child_process');
const WebSocket = require('ws');

const root = path.resolve(__dirname, '..');
const serverUrl = String(process.env.PLACAR_SERVER_URL || 'http://127.0.0.1:4567').replace(/\/+$/, '');
const sofascoreReaderSource = fs.readFileSync(path.join(__dirname, 'sofascore-reader.js'), 'utf8');
const SofaScoreImport = require('../public/js/sofascore-import');
const Reader = require('./sofascore-reader');
const { belongsToSeason, positiveId, readSeasonCalendar } = require('./season-calendar');
const profilePath = path.join(root, 'data', 'windows-feeder-profile');
// Registro do alimentador (data/windows-feeder.log): passos da chave da copa e erros das leituras de competição. Passou
// de 500 KB, o atual vira .old e começa outro.
const logPath = path.join(root, 'data', 'windows-feeder.log');
function feederLog(message) {
  try {
    if (fs.existsSync(logPath) && fs.statSync(logPath).size > 500 * 1024) fs.renameSync(logPath, `${logPath}.old`);
    const stamp = new Date().toLocaleString('pt-BR');
    fs.appendFileSync(logPath, `[${stamp}] ${message}\n`);
  } catch {}
}
const READ_INTERVAL_MS = 400;
const SYNC_INTERVAL_MS = 2000;
const REPORT_INTERVAL_MS = 2000;
const tabs = new Map();
let edgeProcess = null;
let edgeOpening = null;
let visibleEdge = false;
let verificationTab = '';
let manualWindowClosed = false;
let debugPort = 0;
let stopping = false;
let importBusy = false;
let lastImportCheckAt = 0;
const IMPORT_CHECK_MS = 1500;
const IMPORT_TEAM_PAUSE_MS = 350;

function edgeCandidates(env = process.env) {
  const values = [];
  const append = (base, ...parts) => { if (base) values.push(path.join(base, ...parts)); };
  append(env['PROGRAMFILES(X86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe');
  append(env.PROGRAMFILES, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
  append(env.LOCALAPPDATA, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
  append(env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe');
  append(env['PROGRAMFILES(X86)'], 'Google', 'Chrome', 'Application', 'chrome.exe');
  append(env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe');
  return [...new Set(values)];
}

function findEdgeExecutable(env = process.env, exists = fs.existsSync) {
  return edgeCandidates(env).find(candidate => exists(candidate)) || '';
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

async function jsonRequest(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
  const text = await response.text();
  const value = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(value.message || `HTTP ${response.status}`);
  return value;
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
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
      if (message.error) pending.reject(new Error(message.error.message || 'Falha no Edge.'));
      else pending.resolve(message.result || {});
    });
    this.socket.on('close', () => {
      for (const pending of this.pending.values()) pending.reject(new Error('A aba do Edge foi fechada.'));
      this.pending.clear();
    });
  }

  call(method, params = {}) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('A aba do Edge não está conectada.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try { if (this.socket) this.socket.close(); } catch {}
  }

  isOpen() {
    return Boolean(this.socket && this.socket.readyState === WebSocket.OPEN);
  }
}

async function waitForEdge() {
  let lastError = null;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try { return await jsonRequest(`http://127.0.0.1:${debugPort}/json/version`); }
    catch (error) { lastError = error; await wait(250); }
  }
  throw lastError || new Error('O Microsoft Edge não iniciou.');
}

// Versão instalada do navegador (nome da pasta ao lado do executável, ex.: 130.0.2849.68).
function browserVersion(executable, readdir = fs.readdirSync) {
  try {
    const versions = readdir(path.dirname(executable)).filter(name => /^\d+\.\d+\.\d+\.\d+$/.test(name));
    versions.sort((a, b) => Number(b.split('.')[0]) - Number(a.split('.')[0]));
    if (versions[0]) return versions[0];
  } catch {}
  return '130.0.0.0';
}

// O modo invisível se apresenta como "HeadlessChrome", e o SofaScore bloqueia esse navegador
// ("Access denied. Verification failed"). Usamos a identificação de um Edge/Chrome comum.
function desktopUserAgent(executable) {
  const version = browserVersion(executable);
  const major = version.split('.')[0];
  const base = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
  return /chrome\.exe$/i.test(executable) ? base : `${base} Edg/${version}`;
}

// Edge órfão: um gerente anterior morreu (ex.: servidor reiniciado) sem fechar o navegador invisível. Ele continua
// segurando a pasta de perfil, e o Edge novo com a mesma pasta não abre a porta de depuração ("fetch failed").
// Só o processo principal que usa a pasta do alimentador conta; o Edge comum do usuário fica de fora.
function orphanEdgePids(processes, profile = profilePath) {
  const folder = String(profile || '').toLowerCase();
  return (Array.isArray(processes) ? processes : [])
    .filter(item => {
      const command = String((item && item.CommandLine) || '').toLowerCase();
      return command.includes(folder) && command.includes('--remote-debugging-port') && !command.includes('--type=');
    })
    .map(item => Number(item.ProcessId))
    .filter(Number.isFinite);
}

function closeOrphanEdges() {
  if (process.platform !== 'win32') return;
  try {
    const query = spawnSync('powershell.exe', ['-NoProfile', '-Command',
      "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"],
    { encoding: 'utf8', windowsHide: true, timeout: 15000 });
    const parsed = JSON.parse(query.stdout || '[]');
    for (const pid of orphanEdgePids(Array.isArray(parsed) ? parsed : [parsed])) {
      spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 15000 });
    }
  } catch {}
}

// Edge mais leve (04/12/2026: o alimentador chegava a ~1,9 GB): sem extensões, sem baixar imagens (escudos e fotos
// vêm por link, montado pelo ID) e sem os servidores de anúncio e rastreio da página. O desafio do Cloudflare e o
// reCAPTCHA continuam liberados, senão o SofaScore não abre.
const AD_HOSTS = ['doubleclick.net', 'googlesyndication.com', 'googletagservices.com', 'google-analytics.com', 'googletagmanager.com',
  'adservice.google.com', 'amazon-adsystem.com', 'criteo.com', 'criteo.net', 'taboola.com', 'outbrain.com', 'adnxs.com',
  'rubiconproject.com', 'pubmatic.com', 'casalemedia.com', 'openx.net', 'scorecardresearch.com', 'quantserve.com', 'moatads.com'];
const LIGHT_FLAGS = [
  '--disable-extensions', '--disable-component-extensions-with-background-pages',
  '--blink-settings=imagesEnabled=false',
  `--host-resolver-rules=${AD_HOSTS.map(host => `MAP ${host} ~NOTFOUND, MAP *.${host} ~NOTFOUND`).join(', ')}`
];

function edgeArguments(executable, port, profile, visible) {
  const base = [
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--remote-debugging-address=127.0.0.1', '--no-first-run', '--mute-audio'
  ];
  if (visible) return [...base, '--new-window', 'about:blank'];
  return [
    ...base, '--headless=new', `--user-agent=${desktopUserAgent(executable)}`,
    '--disk-cache-size=20971520', '--media-cache-size=1048576',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--disable-blink-features=AutomationControlled',
    '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling',
    '--window-size=1280,900', ...LIGHT_FLAGS, 'about:blank'
  ];
}

async function startEdge() {
  const executable = findEdgeExecutable();
  if (!executable) throw new Error('Microsoft Edge não encontrado neste Windows.');
  fs.mkdirSync(profilePath, { recursive: true });
  closeOrphanEdges();
  debugPort = await freePort();
  const visible = visibleEdge;
  const child = spawn(executable, edgeArguments(executable, debugPort, profilePath, visible), {
    windowsHide: !visible, stdio: 'ignore'
  });
  edgeProcess = child;
  child.once('exit', () => {
    if (edgeProcess !== child) return;
    edgeProcess = null;
    if (visible) manualWindowClosed = true;
  });
  try {
    await Promise.race([waitForEdge(), new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', () => reject(new Error('O navegador do alimentador foi fechado antes de iniciar.')));
    })]);
  } catch (error) {
    if (edgeProcess === child) {
      edgeProcess = null;
      child.kill();
    }
    throw error;
  }
}

async function ensureEdge() {
  if (edgeOpening) return edgeOpening;
  if (edgeProcess && edgeProcess.exitCode === null) return;
  if (manualWindowClosed) throw new Error('A janela do SofaScore foi fechada. Use Reiniciar alimentadores para abrir outra.');
  edgeOpening = startEdge().finally(() => { edgeOpening = null; });
  return edgeOpening;
}

async function openVerificationWindow() {
  const child = edgeProcess;
  const tab = tabs.get(verificationTab);
  visibleEdge = true;
  if (!child) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  if (tab?.client?.isOpen()) {
    await Promise.race([tab.client.call('Browser.close').catch(() => {}), wait(1200)]);
  }
  await Promise.race([exited, wait(1200)]);
  if (edgeProcess === child) {
    child.kill();
    await Promise.race([exited, wait(2000)]);
  }
  for (const item of tabs.values()) item.client?.close();
  tabs.clear();
  if (competitionTab) {
    competitionTab.client?.close();
    competitionTab = null;
  }
}

function isSofaScore(assignmentOrTab) {
  if (!assignmentOrTab) return false;
  if (assignmentOrTab.provider === 'sofascore') return true;
  const url = String(assignmentOrTab.url || '').toLowerCase();
  return url.includes('sofascore.com');
}

function assignmentKey(assignment) {
  if (!assignment) return '';
  return assignment.id || `${assignment.gameId}:sofascore`;
}

async function createTab(assignment) {
  await ensureEdge();
  const target = await jsonRequest(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(assignment.url)}`, { method: 'PUT' });
  const client = new CdpClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.call('Runtime.enable');
  await client.call('Page.enable');
  await client.call('Page.addScriptToEvaluateOnNewDocument', { source: sofascoreReaderSource });
  await client.call('Runtime.evaluate', { expression: sofascoreReaderSource });
  const key = assignmentKey(assignment);
  const tab = {
    key,
    gameId: assignment.gameId,
    targetId: target.id,
    client,
    url: assignment.url,
    urlRevision: assignment.urlRevision,
    provider: 'sofascore',
    status: 'loading',
    message: '',
    lastSent: '',
    lastSentAt: 0
  };
  tabs.set(key, tab);
  return tab;
}

async function closeTab(tab) {
  if (!tab) return;
  // Aba que falhou ao abrir fica registrada sem conexão: só sai da lista (para ser aberta de novo).
  if (tab.client) tab.client.close();
  tabs.delete(tab.key || tab.gameId);
  if (!tab.targetId) return;
  try { await jsonRequest(`http://127.0.0.1:${debugPort}/json/close/${tab.targetId}`); } catch {}
}

// Só o SofaScore alimenta: atribuição de outro site é ignorada.
async function synchronizeTabs(allAssignments) {
  const assignments = (allAssignments || []).filter(isSofaScore);
  const wanted = new Map(assignments.map(assignment => [assignmentKey(assignment), assignment]));
  for (const tab of [...tabs.values()]) {
    const key = tab.key || assignmentKey(tab);
    if (!wanted.has(key)) await closeTab(tab);
  }
  for (const assignment of assignments) {
    const key = assignmentKey(assignment);
    let tab = tabs.get(key);
    if (tab && (!tab.client || !tab.client.isOpen())) {
      await closeTab(tab);
      tab = null;
    }
    if (!tab) {
      try { tab = await createTab(assignment); }
      catch (error) {
        tabs.set(key, { key, gameId: assignment.gameId, url: assignment.url, urlRevision: assignment.urlRevision, provider: 'sofascore', status: 'error', message: error.message, client: null, targetId: '' });
        continue;
      }
    }
    if ((tab.cupTournamentId || '') !== (assignment.cupTournamentId || '')) feederLog(`aba do jogo ${assignment.gameId}: chave da copa ${assignment.cupTournamentId ? 'ligada (torneio ' + assignment.cupTournamentId + ')' : 'desligada'}`);
    tab.cupTournamentId = assignment.cupTournamentId || '';
    if (tab.client && (tab.urlRevision !== assignment.urlRevision || tab.url !== assignment.url)) {
      tab.url = assignment.url;
      tab.urlRevision = assignment.urlRevision;
      tab.status = 'loading';
      tab.message = '';
      await tab.client.call('Page.navigate', { url: assignment.url });
    }
  }
}

const CHALLENGE_WAIT_MS = 15000;

async function recoverSofaScoreChallenge(tab, now = Date.now(), visible = false) {
  const probe = await tab.client.call('Runtime.evaluate', {
    expression: '({ href: location.href, text: (document.body && document.body.innerText || "").slice(0, 200) })',
    returnByValue: true
  });
  const page = probe.result?.value || {};
  if (!/\/captcha/i.test(page.href || '') &&
      !/access denied|verification failed|verifying you are human|verify you are human/i.test(page.text || '')) {
    tab.challengeSince = 0;
    return false;
  }
  if (visible) {
    tab.message = 'Conclua a verificação na janela do SofaScore e deixe a janela aberta.';
    return false;
  }
  if (!tab.challengeSince) tab.challengeSince = now;
  tab.message = 'Preparando a janela para verificar o SofaScore.';
  return now - tab.challengeSince >= CHALLENGE_WAIT_MS;
}

async function readTab(tab) {
  if (!tab.client) return;
  try {
    const result = await tab.client.call('Runtime.evaluate', {
      expression: 'window.PlacarStudioSofaScoreReader ? window.PlacarStudioSofaScoreReader() : null',
      returnByValue: true, awaitPromise: true
    });
    const payload = result.result && result.result.value;
    if (!payload) {
      tab.status = 'loading';
      tab.message = 'Aguardando os dados do jogo';
      if (await recoverSofaScoreChallenge(tab, Date.now(), visibleEdge) && !verificationTab) {
        verificationTab = tab.key;
      }
      return;
    }
    tab.challengeSince = 0;
    payload.targetGameId = tab.gameId;
    payload.sourceType = 'windows';
    const token = JSON.stringify({ ...payload, readAt: 0 });
    if (token !== tab.lastSent || Date.now() - tab.lastSentAt >= 5000) {
      const response = await jsonRequest(`${serverUrl}/api/sofascore`, { method: 'POST', body: JSON.stringify(payload) });
      tab.status = response.accepted ? 'feeding' : response.reason === 'standby_feeder' ? 'standby' : 'waiting';
      tab.message = response.accepted ? 'Jogo atualizado' : String(response.reason || 'Aguardando');
      tab.lastSent = token;
      tab.lastSentAt = Date.now();
    } else {
      tab.status = 'feeding';
      tab.message = 'Monitorando o jogo';
    }
  } catch (error) {
    tab.status = 'error';
    tab.message = error.message;
  }
}

// Importar pelo link: abre o sofascore.com numa aba própria e lê, de dentro dela, as páginas do time e da competição
// (os dados vêm dentro da página e ela passa mesmo quando a API do site está bloqueada pela verificação do
// Cloudflare); a API fica de reserva. Time: dados e elenco. Competição: temporada atual, times (cada um com elenco,
// um por vez) e classificação. Andamento e resultado voltam para o servidor.
async function fetchInTab(client, apiPath, reportHttpError = false) {
  const expression = `(async () => {
    let httpStatus = 0;
    for (const base of ['', 'https://api.sofascore.com']) {
      try {
        const response = await fetch(base + ${JSON.stringify(apiPath)});
        if (response.ok) return await response.json();
        httpStatus ||= response.status;
      } catch (error) {}
    }
    return ${reportHttpError === true} && httpStatus ? { feederHttpError: httpStatus } : null;
  })()`;
  const result = await client.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  const value = result.result?.value;
  if (reportHttpError && value?.feederHttpError) throw new Error(`O SofaScore respondeu com HTTP ${value.feederHttpError}. Tente atualizar novamente mais tarde.`);
  return value || null;
}

// Dados de uma página do SofaScore (o nome no link não importa, só o número).
async function pagePropsInTab(client, pagePath) {
  const expression = `(async () => {
    try {
      const html = await (await fetch(${JSON.stringify(pagePath)})).text();
      const start = html.indexOf('id="__NEXT_DATA__"');
      if (start < 0) return null;
      const open = html.indexOf('>', start) + 1;
      const data = JSON.parse(html.slice(open, html.indexOf('</script>', open)));
      return (data.props && data.props.pageProps) || null;
    } catch (error) { return null; }
  })()`;
  const result = await client.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  return (result.result && result.result.value) || null;
}

async function importTeam(client, id) {
  const page = await pagePropsInTab(client, `/team/football/time/${id}`);
  if (page && page.teamDetails && page.teamDetails.id) return SofaScoreImport.normalizeTeam({ team: page.teamDetails }, page.players);
  const [team, players] = await Promise.all([fetchInTab(client, `/api/v1/team/${id}`), fetchInTab(client, `/api/v1/team/${id}/players`)]);
  if (!team || !team.team) return null;
  return SofaScoreImport.normalizeTeam(team, players);
}

// Competição pela página (temporadas e classificação; os times vêm das linhas da tabela) ou pela API.
async function importCompetitionBase(client, id, pinnedSeasonId) {
  const page = !pinnedSeasonId && await pagePropsInTab(client, `/tournament/football/pais/torneio/${id}`);
  if (page && page.uniqueTournament && Array.isArray(page.seasons) && page.seasons.length) {
    const tables = Array.isArray(page.standings) ? page.standings : [];
    const seen = new Set();
    const teams = tables.flatMap(table => (table.rows || []).map(row => row.team)).filter(team => team && team.id && !seen.has(team.id) && seen.add(team.id));
    let teamsJson = { teams };
    if (!teams.length) teamsJson = await fetchInTab(client, `/api/v1/unique-tournament/${id}/season/${page.seasons[0].id}/teams`);
    return { competition: SofaScoreImport.normalizeCompetition({ uniqueTournament: page.uniqueTournament }, { seasons: page.seasons }, teamsJson, { standings: tables }), currentRoster: true };
  }
  const [tournament, seasons] = await Promise.all([fetchInTab(client, `/api/v1/unique-tournament/${id}`), fetchInTab(client, `/api/v1/unique-tournament/${id}/seasons`)]);
  const season = selectImportSeason(seasons, pinnedSeasonId);
  if (!tournament || !season || (pinnedSeasonId && String(tournament.uniqueTournament?.id) !== String(id))) return null;
  let [teams, standings] = await Promise.all([
    fetchInTab(client, `/api/v1/unique-tournament/${id}/season/${season.id}/teams`),
    fetchInTab(client, `/api/v1/unique-tournament/${id}/season/${season.id}/standings/total`)
  ]);
  if (pinnedSeasonId && !teams?.teams?.length && Array.isArray(standings?.standings)) {
    const byId = new Map();
    for (const table of standings.standings) {
      for (const row of table.rows || []) if (row.team?.id) byId.set(row.team.id, row.team);
    }
    teams = { teams: [...byId.values()] };
  }
  return { competition: SofaScoreImport.normalizeCompetition(tournament, { seasons: [season] }, teams, standings),
    currentRoster: season === seasons.seasons[0] };
}

function selectImportSeason(payload, pinnedSeasonId) {
  if (!Array.isArray(payload?.seasons)) return null;
  return pinnedSeasonId ? payload.seasons.find(season => String(season?.id) === String(pinnedSeasonId)) : payload.seasons[0];
}

// Chave da copa: só a API tem a árvore (a página só diz que existe). Temporada pela página (ou API); detalhe de cada
// jogo das fases do mata-mata, com pausa; jogos encerrados ficam guardados e não são pedidos de novo, jogos marcados
// para longe são pedidos só quando chegarem perto.
const CUP_FEED_MS = 120000;
const CUP_EVENT_PAUSE_MS = 250;
const CUP_SOON_MS = 10 * 60 * 1000;
const cupFeeds = new Map();

async function cupSeason(client, id) {
  const page = await pagePropsInTab(client, `/tournament/football/pais/torneio/${id}`);
  if (page && Array.isArray(page.seasons) && page.seasons[0]) return String(page.seasons[0].id);
  const seasons = await fetchInTab(client, `/api/v1/unique-tournament/${id}/seasons`);
  return seasons && Array.isArray(seasons.seasons) && seasons.seasons[0] ? String(seasons.seasons[0].id) : '';
}

// A temporada guardada não devolveu nada: pergunta a atual (no máximo a cada 10 min por torneio). '' = continua a mesma.
const seasonAsked = new Map();
async function freshSeason(client, id, known, now = Date.now()) {
  if (now - (seasonAsked.get(id) || 0) < 600000) return '';
  seasonAsked.set(id, now);
  const fresh = await cupSeason(client, id);
  if (!fresh || fresh === String(known)) return '';
  feederLog(`torneio ${id}: temporada ${known} sem dados, trocada por ${fresh}`);
  return fresh;
}

const slimEvent = event => ({
  id: event.id, startTimestamp: event.startTimestamp, status: { type: (event.status || {}).type },
  homeTeam: { id: (event.homeTeam || {}).id, country: (event.homeTeam || {}).country }, awayTeam: { id: (event.awayTeam || {}).id, country: (event.awayTeam || {}).country },
  homeScore: { current: (event.homeScore || {}).current, penalties: (event.homeScore || {}).penalties },
  awayScore: { current: (event.awayScore || {}).current, penalties: (event.awayScore || {}).penalties }
});

async function readCupTree(client, id, feed, onProgress) {
  if (!feed.seasonId && !feed.pinnedSeason) feed.seasonId = await cupSeason(client, id);
  if (!feed.seasonId) { feederLog(`chave ${id}: o SofaScore não devolveu a temporada`); return null; }
  let trees = await fetchInTab(client, `/api/v1/unique-tournament/${id}/season/${feed.seasonId}/cuptrees`);
  if (!feed.pinnedSeason && (!trees || !Array.isArray(trees.cupTrees))) {
    const fresh = await freshSeason(client, id, feed.seasonId);
    if (fresh) { feed.seasonId = fresh; trees = await fetchInTab(client, `/api/v1/unique-tournament/${id}/season/${fresh}/cuptrees`); }
  }
  if (!trees || !Array.isArray(trees.cupTrees)) { feederLog(`chave ${id}: cuptrees vazio (temporada ${feed.seasonId})`); return null; }
  const phases = SofaScoreImport.cupPhaseRounds(trees);
  if (!phases.length) feederLog(`chave ${id}: nenhuma fase reconhecida (${trees.cupTrees.map(tree => (tree.rounds || []).map(round => `${round.description}:${(round.blocks || []).length}`).join(',')).join(' | ')})`);
  const ids = phases.flatMap(({ round }) => (round.blocks || []).flatMap(block => block.events || []));
  const now = Date.now();
  const wanted = ids.filter(eventId => {
    const known = feed.events.get(eventId);
    return !known || (known.status.type !== 'finished' && (Number(known.startTimestamp) || 0) * 1000 < now + CUP_SOON_MS);
  });
  let missing = 0;
  for (const [index, eventId] of wanted.entries()) {
    if (onProgress) await onProgress(index, wanted.length);
    const data = await fetchInTab(client, `/api/v1/event/${eventId}`);
    if (feed.pinnedSeason && (!belongsToSeason(data?.event, id, feed.seasonId) || String(data.event.id) !== String(eventId)))
      throw new Error('O detalhe de um jogo da chave não corresponde à edição escolhida.');
    if (data && data.event) feed.events.set(eventId, slimEvent(data.event));
    else missing += 1;
    await wait(CUP_EVENT_PAUSE_MS);
  }
  const events = Object.fromEntries(ids.filter(eventId => feed.events.has(eventId)).map(eventId => [eventId, feed.events.get(eventId)]));
  const cup = SofaScoreImport.normalizeCupTree(trees, events);
  feederLog(`chave ${id}: ${phases.map(phase => phase.key).join(',') || 'sem fases'}; ${wanted.length} jogos pedidos, ${missing} sem resposta; ${cup && cup.phases ? cup.phases.length : 0} fases montadas`);
  return cup;
}

// Chave ligada no cartão Copa: a cada 2 min, pela aba do jogo dessa copa, sem esperar (a leitura do placar segue).
function checkCupFeeds(now = Date.now()) {
  for (const tab of tabs.values()) {
    const id = tab.cupTournamentId;
    if (!id || !tab.client || !tab.client.isOpen()) continue;
    const feed = cupFeeds.get(id) || { at: 0, busy: false, seasonId: '', events: new Map() };
    cupFeeds.set(id, feed);
    if (feed.busy || now - feed.at < CUP_FEED_MS) continue;
    feed.busy = true;
    feed.at = now;
    readCupTree(tab.client, id, feed)
      .then(cup => (cup && cup.phases.length ? jsonRequest(`${serverUrl}/api/windows-feeder/cup-feed`, { method: 'POST', body: JSON.stringify({ tournamentId: id, cup }) }) : null))
      .then(answer => { if (answer) feederLog(`chave ${id} (aba do jogo): servidor ${answer.applied ? 'gravou' : 'NÃO gravou (competição sem o ID ou chave desligada no cartão Copa)'}`); })
      .catch(error => feederLog(`chave ${id} (aba do jogo): ERRO ${error && error.message}`))
      .finally(() => { feed.busy = false; });
  }
}

// Competições sem jogo ligado (lista vem com as tarefas do servidor): numa aba própria do SofaScore, uma de cada vez —
// jogos da rodada atual, tabela oficial e chave da copa; a cada 2 min ou na hora pelo botão "Atualizar agora".
let competitionTargets = [];
let competitionFeedMs = 120000;
let competitionBusy = false;
let competitionTab = null;
const competitionSeen = new Map();

async function competitionClient() {
  if (competitionTab && competitionTab.client.isOpen()) return competitionTab.client;
  await ensureEdge();
  const target = await jsonRequest(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent('https://www.sofascore.com/pt/')}`, { method: 'PUT' });
  const client = new CdpClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.call('Runtime.enable');
  await wait(3000);
  competitionTab = { client, targetId: target.id };
  return client;
}

// Evento "de mentira" com torneio, temporada e rodada: é o que o leitor precisa para montar rodada e tabela.
const competitionEvent = (tournamentId, seasonId, round) => ({ tournament: { uniqueTournament: { id: Number(tournamentId) } }, season: { id: Number(seasonId) }, roundInfo: { round } });

async function readCompetition(client, item) {
  const id = item.tournamentId;
  if (item.pinnedSeason && (!positiveId(id) || !positiveId(item.seasonId))) return;
  let seasonId = item.seasonId || (cupFeeds.get(id) || {}).seasonId || await cupSeason(client, id);
  if (!seasonId) return;
  const address = { competitionId: item.competitionId, tournamentId: id, ...(item.pinnedSeason ? { pinnedSeason: true } : {}) };
  const postFeed = body => jsonRequest(`${serverUrl}/api/windows-feeder/competition-feed`, { method: 'POST', body: JSON.stringify(body) });
  if (item.pinnedSeason && item.wantCalendar) {
    let report;
    try {
      const calendar = await readSeasonCalendar(path => fetchInTab(client, path, true), id, seasonId);
      report = { calendar };
    } catch (error) {
      report = { calendarError: { tournamentId: id, seasonId, message: error.message } };
    }
    await postFeed({ ...address, seasonId, ...report });
  }
  const body = { ...address };
  if (item.wantRound) {
    let rounds = await fetchInTab(client, `/api/v1/unique-tournament/${id}/season/${seasonId}/rounds`);
    if (!item.pinnedSeason && (!rounds || !rounds.currentRound)) {
      const fresh = await freshSeason(client, id, seasonId);
      if (fresh) { seasonId = fresh; rounds = await fetchInTab(client, `/api/v1/unique-tournament/${id}/season/${fresh}/rounds`); }
    }
    const current = rounds && rounds.currentRound;
    const round = current && Number(current.round);
    if (round) {
      const slug = current.slug ? `/slug/${current.slug}` : '';
      const events = await fetchInTab(client, `/api/v1/unique-tournament/${id}/season/${seasonId}/events/round/${round}${slug}`);
      if (!item.pinnedSeason || (Array.isArray(events?.events) && events.events.every(event => belongsToSeason(event, id, seasonId))))
        body.roundFeed = Reader.extractRoundFeed(competitionEvent(id, seasonId, round), events);
    }
  }
  if (item.wantStandings) {
    const standings = await fetchInTab(client, `/api/v1/unique-tournament/${id}/season/${seasonId}/standings/total`);
    body.standingsFeed = Reader.extractStandingsFeed(competitionEvent(id, seasonId, 0), standings);
  }
  if (body.roundFeed || body.standingsFeed) {
    await postFeed({ ...body, seasonId }).catch(() => {});
  }
  // Chave da copa: só se nenhuma aba de jogo já lê essa copa (ou no botão).
  const tabReadsCup = [...tabs.values()].some(tab => tab.cupTournamentId === id);
  if (item.wantCup && (item.pinnedSeason || !tabReadsCup || item.forced)) {
    const key = item.pinnedSeason ? `${id}:${seasonId}` : id;
    const feed = cupFeeds.get(key) || { at: 0, busy: false, seasonId: String(seasonId), pinnedSeason: item.pinnedSeason === true, events: new Map() };
    cupFeeds.set(key, feed);
    if (!feed.busy) {
      feed.busy = true;
      feed.at = Date.now();
      try {
        const cup = await readCupTree(client, id, feed);
        if (cup && cup.phases.length) {
          const answer = await jsonRequest(`${serverUrl}/api/windows-feeder/cup-feed`, { method: 'POST', body: JSON.stringify({ ...address, seasonId: feed.seasonId, cup }) }).catch(error => { feederLog(`chave ${id} (competição): ERRO ao enviar ${error.message}`); return null; });
          if (answer) feederLog(`chave ${id} (competição): servidor ${answer.applied ? 'gravou' : 'NÃO gravou'}`);
        }
      } finally { feed.busy = false; }
    }
  }
}

function dueCompetition(item, seen, now, interval) {
  const forced = Number(item.refreshAt) > (seen?.refreshAt || 0);
  const changed = !seen || seen.tournamentId !== item.tournamentId || seen.pinnedSeasonId !== (item.pinnedSeason ? item.seasonId : '');
  return (forced || changed || now - seen.at >= interval) ? { ...item, forced } : null;
}

function checkCompetitionFeeds(now = Date.now()) {
  if (competitionBusy || stopping) return;
  const due = competitionTargets.map(item => dueCompetition(item, competitionSeen.get(item.competitionId), now, competitionFeedMs)).filter(Boolean);
  if (!due.length) return;
  competitionBusy = true;
  (async () => {
    const client = await competitionClient();
    for (const item of due) {
      competitionSeen.set(item.competitionId, { at: Date.now(), refreshAt: Number(item.refreshAt) || 0,
        tournamentId: item.tournamentId, pinnedSeasonId: item.pinnedSeason ? item.seasonId : '' });
      try { await readCompetition(client, item); } catch (error) { feederLog(`competição ${item.tournamentId}: ERRO na leitura ${error && error.message}`); }
    }
  })().catch(error => { feederLog(`competições: ERRO ao abrir a aba ${error && error.message}`); competitionTab = null; }).finally(() => { competitionBusy = false; });
}

async function withImportTab(read) {
  let client = null;
  let targetId = '';
  try {
    await ensureEdge();
    const target = await jsonRequest(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent('https://www.sofascore.com/pt/')}`, { method: 'PUT' });
    targetId = target.id;
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.call('Runtime.enable');
    await wait(3000);
    return await read(client);
  } finally {
    if (client) client.close();
    if (targetId) { try { await jsonRequest(`http://127.0.0.1:${debugPort}/json/close/${targetId}`); } catch {} }
  }
}

async function runImportJob(job, openTab = withImportTab) {
  const progress = (done, total, message = '') => jsonRequest(`${serverUrl}/api/windows-feeder/import-progress`, { method: 'POST', body: JSON.stringify({ id: job.id, done, total, message }) }).catch(() => {});
  const finish = body => jsonRequest(`${serverUrl}/api/windows-feeder/import-result`, { method: 'POST', body: JSON.stringify({ id: job.id, ...body }) }).catch(() => {});
  async function read(client) {
    if (job.kind === 'seasons') {
      const id = job.sofascoreId;
      let payload = await fetchInTab(client, `/api/v1/unique-tournament/${id}/seasons`);
      if (!Array.isArray(payload?.seasons)) {
        const page = await pagePropsInTab(client, `/tournament/football/pais/torneio/${id}`);
        if (String(page?.uniqueTournament?.id) === String(id)) payload = page;
      }
      if (!Array.isArray(payload?.seasons)) return finish({ ok: false, message: 'O SofaScore não devolveu a lista de edições desta competição.' });
      const byId = new Map();
      for (const season of payload.seasons) {
        const name = String(season?.name || season?.year || '').trim();
        if (positiveId(season?.id) && name) byId.set(String(season.id), { id: String(season.id), name });
      }
      return finish({ ok: true, data: { seasons: [...byId.values()] } });
    }
    if (job.kind === 'search') {
      const found = await fetchInTab(client, `/api/v1/search/unique-tournaments?q=${encodeURIComponent(job.query || '')}&page=0`);
      const results = (found && Array.isArray(found.results) ? found.results : []).map(item => item && item.entity).filter(entity => entity && entity.id && (!entity.category || !entity.category.sport || entity.category.sport.slug === 'football'))
        .slice(0, 12).map(entity => ({ id: String(entity.id), name: String(entity.name || ''), country: String((entity.category && entity.category.name) || ''), gender: entity.gender === 'F' ? 'F' : 'M' }));
      return finish({ ok: true, data: { results } });
    }
    if (job.kind === 'h2h') {
      // Jogos entre os dois times (o SofaScore pede o código do jogo); o jogo em si diz quem é o mandante agora.
      const list = await fetchInTab(client, `/api/v1/event/${encodeURIComponent(job.query)}/h2h/events`);
      const event = job.sofascoreId ? await fetchInTab(client, `/api/v1/event/${job.sofascoreId}`).catch(() => null) : null;
      const team = item => ({ id: String((item && item.id) || ''), name: String((item && (item.shortName || item.name)) || ''), code: String((item && item.nameCode) || '') });
      const games = (list && Array.isArray(list.events) ? list.events : []).filter(item => item && item.status && item.status.type === 'finished').map(item => ({
        ts: Number(item.startTimestamp) || 0, home: team(item.homeTeam), away: team(item.awayTeam),
        hs: Number((item.homeScore || {}).display ?? (item.homeScore || {}).current) || 0, as: Number((item.awayScore || {}).display ?? (item.awayScore || {}).current) || 0,
        comp: String((item.tournament && ((item.tournament.uniqueTournament && item.tournament.uniqueTournament.name) || item.tournament.name)) || '')
      })).sort((a, b) => b.ts - a.ts);
      if (!games.length) return finish({ ok: false, message: 'O SofaScore não tem jogos entre esses dois times.' });
      const current = event && event.event;
      return finish({ ok: true, data: { homeId: current ? String(current.homeTeam.id) : '', awayId: current ? String(current.awayTeam.id) : '', games } });
    }
    if (job.kind === 'scorers') {
      // Com edição salva, só a artilharia dela serve.
      const seasons = await fetchInTab(client, `/api/v1/unique-tournament/${job.sofascoreId}/seasons`);
      const season = selectImportSeason(seasons, job.seasonId);
      if (!season) return finish({ ok: false, message: 'O SofaScore não devolveu a temporada dessa competição.' });
      const top = await fetchInTab(client, `/api/v1/unique-tournament/${job.sofascoreId}/season/${season.id}/top-players/overall`);
      const goals = (top && top.topPlayers && Array.isArray(top.topPlayers.goals) ? top.topPlayers.goals : []).slice(0, 20).map(item => ({
        name: String((item.player && item.player.name) || ''), playerId: String((item.player && item.player.id) || ''),
        team: String((item.team && (item.team.shortName || item.team.name)) || ''), teamId: String((item.team && item.team.id) || ''),
        goals: Number(item.statistics && item.statistics.goals) || 0
      })).filter(item => item.name && item.goals > 0);
      if (!goals.length) return finish({ ok: false, message: 'O SofaScore ainda não tem artilharia dessa competição.' });
      return finish({ ok: true, data: { seasonId: String(season.id), season: String(season.year || season.name || ''), goals } });
    }
    if (job.kind === 'yellows') {
      // Amarelos de cada jogador na edição da competição (para pendurados / "fora do próximo jogo"; nunca trava nada).
      // A primeira leitura às vezes volta vazia: tenta mais uma vez.
      let season = selectImportSeason(await fetchInTab(client, `/api/v1/unique-tournament/${job.sofascoreId}/seasons`), job.seasonId);
      if (!season) { await wait(1500); season = selectImportSeason(await fetchInTab(client, `/api/v1/unique-tournament/${job.sofascoreId}/seasons`), job.seasonId); }
      if (!season) return finish({ ok: false, message: 'O SofaScore não devolveu a temporada dessa competição. Tente de novo em alguns segundos.' });
      const ids = String(job.query || '').split(',').filter(id => /^\d{1,12}$/.test(id));
      const players = [];
      for (const [index, id] of ids.entries()) {
        await progress(index, ids.length, 'Lendo os cartões dos jogadores');
        const answer = await fetchInTab(client, `/api/v1/player/${id}/unique-tournament/${job.sofascoreId}/season/${season.id}/statistics/overall`).catch(() => null);
        const stats = answer && answer.statistics;
        // Sem estatística na competição = nenhum jogo nela ainda (0 amarelos).
        players.push({ id, yellow: Number(stats && stats.yellowCards) || 0, yellowRed: Number(stats && stats.yellowRedCards) || 0, red: Number(stats && stats.redCards) || 0, found: Boolean(stats) });
        await wait(250);
      }
      await progress(ids.length, ids.length, 'Pronto');
      if (!players.some(item => item.found)) return finish({ ok: false, message: 'O SofaScore não tem os cartões desses jogadores nessa competição.' });
      return finish({ ok: true, data: { seasonId: String(season.id), season: String(season.year || season.name || ''), players } });
    }
    if (job.kind === 'venues') {
      // Estádio e cidade de cada time (a página do clube traz; sem ela, a API).
      const ids = String(job.query || '').split(',').filter(id => /^\d{1,12}$/.test(id));
      const venues = [];
      for (const [index, id] of ids.entries()) {
        await progress(index, ids.length, 'Lendo os estádios');
        const page = await pagePropsInTab(client, `/team/football/time/${id}`).catch(() => null);
        let team = page && page.teamDetails && page.teamDetails.id ? page.teamDetails : null;
        if (!team) team = ((await fetchInTab(client, `/api/v1/team/${id}`).catch(() => null)) || {}).team || null;
        const venue = team ? SofaScoreImport.normalizeTeam({ team }).venue : null;
        if (venue && (venue.stadium || venue.city)) venues.push({ id, ...venue });
        await wait(IMPORT_TEAM_PAUSE_MS);
      }
      await progress(ids.length, ids.length, 'Pronto');
      if (!venues.length) return finish({ ok: false, message: 'O SofaScore não devolveu o estádio desses times.' });
      return finish({ ok: true, data: { venues } });
    }
    if (job.kind === 'team') {
      const team = await importTeam(client, job.sofascoreId);
      if (!team || !team.externalId) return finish({ ok: false, message: 'O SofaScore não devolveu esse time. Confira o link e tente de novo em alguns minutos.' });
      return finish({ ok: true, data: team });
    }
    if (job.kind === 'cuptree') {
      const feed = { seasonId: job.seasonId || '', pinnedSeason: Boolean(job.seasonId), events: new Map() };
      const cup = await readCupTree(client, job.sofascoreId, feed, (done, total) => progress(done, total, 'Lendo os jogos da chave'));
      if (!cup) return finish({ ok: false, message: 'O SofaScore não devolveu a chave dessa competição. Confira o ID e tente de novo em alguns minutos.' });
      if (!cup.phases.length) return finish({ ok: false, message: 'A chave do mata-mata dessa competição ainda não saiu no SofaScore.' });
      return finish({ ok: true, data: { ...cup, seasonId: feed.seasonId } });
    }
    const id = job.sofascoreId;
    const imported = await importCompetitionBase(client, id, job.seasonId);
    const competition = imported?.competition;
    if (!competition?.externalId) return finish({ ok: false, message: 'O SofaScore não devolveu essa competição. Confira o ID e tente de novo em alguns minutos.' });
    const total = competition.teams.length;
    if (!total) return finish({ ok: false, message: 'A competição ainda não tem times nesta edição.' });
    // A página do clube só tem o elenco de hoje. Uma edição antiga fornece seus próprios participantes.
    if (!imported.currentRoster) return finish({ ok: true, data: competition });
    const detailed = [];
    for (const [index, base] of competition.teams.entries()) {
      await progress(index, total, `Lendo ${base.name}`);
      const team = await importTeam(client, base.externalId).catch(() => null);
      detailed.push(team && team.externalId ? team : { ...base, category: 'principal', colors: { primary: '', secondary: '', text: '' }, coach: null, players: [] });
      await wait(IMPORT_TEAM_PAUSE_MS);
    }
    await progress(total, total, 'Pronto');
    return finish({ ok: true, data: { ...competition, teams: detailed } });
  }
  try {
    return await openTab(read);
  } catch (error) {
    return finish({ ok: false, message: `Falha ao importar: ${error.message}` });
  }
}

async function checkImportJobs() {
  if (importBusy || Date.now() - lastImportCheckAt < IMPORT_CHECK_MS) return;
  lastImportCheckAt = Date.now();
  let jobs = [];
  try { jobs = (await jsonRequest(`${serverUrl}/api/windows-feeder/import-jobs`)).jobs || []; } catch { return; }
  if (!jobs.length) return;
  importBusy = true;
  // Fora do ciclo de leitura dos jogos: a importação não atrasa o placar.
  (async () => { for (const job of jobs) await runImportJob(job); })().finally(() => { importBusy = false; });
}

async function report() {
  const games = [...tabs.values()].map(tab => ({ gameId: tab.gameId, status: tab.status, page: tab.url, message: tab.message }));
  try { await jsonRequest(`${serverUrl}/api/windows-feeder/report`, { method: 'POST', body: JSON.stringify({ games }) }); } catch {}
}

async function loop() {
  let lastSyncAt = 0;
  let lastReportAt = 0;
  while (!stopping) {
    const cycleStartedAt = Date.now();
    if (cycleStartedAt - lastSyncAt >= SYNC_INTERVAL_MS) {
      lastSyncAt = cycleStartedAt;
      try {
        const response = await jsonRequest(`${serverUrl}/api/windows-feeder/assignments`);
        const assignments = response.enabled && Array.isArray(response.assignments) ? response.assignments : [];
        competitionTargets = response.enabled && Array.isArray(response.competitions) ? response.competitions : [];
        if (Number(response.competitionFeedMs) > 0) competitionFeedMs = Number(response.competitionFeedMs);
        await synchronizeTabs(assignments);
        const manualTab = visibleEdge && tabs.get(verificationTab);
        if (manualTab?.client) {
          verificationTab = '';
          await manualTab.client.call('Page.bringToFront').catch(() => {});
        }
      } catch (error) {
        for (const tab of tabs.values()) {
          if (tab.status !== 'feeding') tab.status = 'error';
          tab.message = `Sincronização: ${error.message}`;
        }
      }
    }
    await Promise.all([...tabs.values()].map(readTab));
    if (verificationTab && !visibleEdge && !importBusy && !competitionBusy) {
      await openVerificationWindow();
      lastSyncAt = 0;
      continue;
    }
    await checkImportJobs();
    checkCupFeeds();
    checkCompetitionFeeds();
    if (Date.now() - lastReportAt >= REPORT_INTERVAL_MS) {
      lastReportAt = Date.now();
      await report();
    }
    const elapsed = Date.now() - cycleStartedAt;
    await wait(Math.max(25, READ_INTERVAL_MS - elapsed));
  }
}

async function stop() {
  if (stopping) return;
  stopping = true;
  for (const tab of [...tabs.values()]) await closeTab(tab);
  if (competitionTab) { try { await jsonRequest(`http://127.0.0.1:${debugPort}/json/close/${competitionTab.targetId}`); } catch {} }
  try { if (edgeProcess) edgeProcess.kill(); } catch {}
  process.exit(0);
}

if (require.main === module) {
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  loop().catch(() => process.exit(1));
}

module.exports = {
  CdpClient, edgeCandidates, findEdgeExecutable, freePort, jsonRequest, wait,
  LIGHT_FLAGS, edgeArguments, isSofaScore, assignmentKey, browserVersion, desktopUserAgent, recoverSofaScoreChallenge, closeTab, orphanEdgePids,
  READ_INTERVAL_MS, SYNC_INTERVAL_MS, REPORT_INTERVAL_MS, readCompetition, runImportJob, dueCompetition
};
