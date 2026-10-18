'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const WebSocket = require('ws');

const root = path.resolve(__dirname, '..');
const serverUrl = String(process.env.PLACAR_SERVER_URL || 'http://127.0.0.1:4567').replace(/\/+$/, '');
const readerSource = fs.readFileSync(path.join(__dirname, 'reader.js'), 'utf8');
const profilePath = path.join(root, 'data', 'windows-feeder-profile');
const READ_INTERVAL_MS = 400;
const SYNC_INTERVAL_MS = 2000;
const REPORT_INTERVAL_MS = 2000;
const tabs = new Map();
let edgeProcess = null;
let debugPort = 0;
let stopping = false;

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

async function ensureEdge() {
  if (edgeProcess && edgeProcess.exitCode === null) return;
  const executable = findEdgeExecutable();
  if (!executable) throw new Error('Microsoft Edge não encontrado neste Windows.');
  fs.mkdirSync(profilePath, { recursive: true });
  debugPort = await freePort();
  edgeProcess = spawn(executable, [
    '--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profilePath}`,
    '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--disable-blink-features=AutomationControlled',
    '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling',
    '--mute-audio', '--window-size=1280,900', 'about:blank'
  ], { windowsHide: true, stdio: 'ignore' });
  edgeProcess.once('exit', () => { edgeProcess = null; });
  await waitForEdge();
}

async function createTab(assignment) {
  await ensureEdge();
  const target = await jsonRequest(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(assignment.url)}`, { method: 'PUT' });
  const client = new CdpClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.call('Runtime.enable');
  await client.call('Page.enable');
  await client.call('Page.addScriptToEvaluateOnNewDocument', { source: readerSource });
  await client.call('Runtime.evaluate', { expression: readerSource });
  const tab = { gameId: assignment.gameId, targetId: target.id, client, url: assignment.url, urlRevision: assignment.urlRevision, status: 'loading', message: '', lastSent: '', lastSentAt: 0 };
  tabs.set(assignment.gameId, tab);
  return tab;
}

async function closeTab(tab) {
  if (!tab) return;
  tab.client.close();
  tabs.delete(tab.gameId);
  try { await jsonRequest(`http://127.0.0.1:${debugPort}/json/close/${tab.targetId}`); } catch {}
}

async function synchronizeTabs(assignments) {
  const wanted = new Map(assignments.map(assignment => [assignment.gameId, assignment]));
  for (const tab of [...tabs.values()]) {
    if (!wanted.has(tab.gameId)) await closeTab(tab);
  }
  for (const assignment of assignments) {
    let tab = tabs.get(assignment.gameId);
    if (tab && (!tab.client || !tab.client.isOpen())) {
      await closeTab(tab);
      tab = null;
    }
    if (!tab) {
      try { tab = await createTab(assignment); }
      catch (error) {
        tabs.set(assignment.gameId, { gameId: assignment.gameId, url: assignment.url, urlRevision: assignment.urlRevision, status: 'error', message: error.message, client: null, targetId: '' });
        continue;
      }
    }
    if (tab.client && (tab.urlRevision !== assignment.urlRevision || tab.url !== assignment.url)) {
      tab.url = assignment.url;
      tab.urlRevision = assignment.urlRevision;
      tab.status = 'loading';
      tab.message = '';
      await tab.client.call('Page.navigate', { url: assignment.url });
    }
  }
}

async function readTab(tab) {
  if (!tab.client) return;
  try {
    const result = await tab.client.call('Runtime.evaluate', {
      expression: 'window.PlacarStudioWindowsReader ? window.PlacarStudioWindowsReader() : null',
      returnByValue: true, awaitPromise: true
    });
    const payload = result.result && result.result.value;
    if (!payload) {
      tab.status = 'loading';
      tab.message = 'Aguardando os dados da partida';
      return;
    }
    payload.targetGameId = tab.gameId;
    payload.sourceType = 'windows';
    const token = JSON.stringify({ ...payload, readAt: 0 });
    if (token !== tab.lastSent || Date.now() - tab.lastSentAt >= 5000) {
      const response = await jsonRequest(`${serverUrl}/api/flashscore`, { method: 'POST', body: JSON.stringify(payload) });
      tab.status = response.accepted ? 'feeding' : response.reason === 'standby_feeder' ? 'standby' : 'waiting';
      tab.message = response.accepted ? 'Partida atualizada' : String(response.reason || 'Aguardando');
      tab.lastSent = token;
      tab.lastSentAt = Date.now();
    } else {
      tab.status = 'feeding';
      tab.message = 'Monitorando a partida';
    }
  } catch (error) {
    tab.status = 'error';
    tab.message = error.message;
  }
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
        await synchronizeTabs(assignments);
      } catch (error) {
        for (const tab of tabs.values()) {
          if (tab.status !== 'feeding') tab.status = 'error';
          tab.message = `Sincronização: ${error.message}`;
        }
      }
    }
    await Promise.all([...tabs.values()].map(readTab));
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
  READ_INTERVAL_MS, SYNC_INTERVAL_MS, REPORT_INTERVAL_MS
};
