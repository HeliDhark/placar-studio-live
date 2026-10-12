'use strict';

const defaults = {
  serverUrl: 'http://127.0.0.1:4567',
  deviceName: 'Extensão do navegador',
  targetGameId: 'game_1',
  deviceId: '',
  token: '',
  pairingId: ''
};

function storageGet() {
  return new Promise(resolve => chrome.storage.local.get(defaults, resolve));
}

function storageSet(value) {
  return new Promise(resolve => chrome.storage.local.set(value, resolve));
}

function normalizeServerUrl(value) {
  const url = new URL(String(value || '').trim());
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Use um endereço iniciado por http:// ou https://.');
  return url.origin;
}

function isLocalServer(serverUrl) {
  const hostname = new URL(serverUrl).hostname.toLowerCase();
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

async function request(path, body, token = '') {
  const settings = await storageGet();
  const serverUrl = normalizeServerUrl(settings.serverUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(`${serverUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(body || {}),
      cache: 'no-store',
      signal: controller.signal
    });
    const value = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(value.message || `HTTP ${response.status}`);
    return value;
  } finally {
    clearTimeout(timeout);
  }
}

async function getRequest(path) {
  const settings = await storageGet();
  const serverUrl = normalizeServerUrl(settings.serverUrl);
  const response = await fetch(`${serverUrl}${path}`, { cache: 'no-store' });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(value.message || `HTTP ${response.status}`);
  return value;
}

async function sendFlashscore(payload) {
  const settings = await storageGet();
  const serverUrl = normalizeServerUrl(settings.serverUrl);
  const local = isLocalServer(serverUrl);
  if (!local && !settings.token) throw new Error('Este navegador ainda não foi autorizado no computador principal.');
  return request(local ? '/api/flashscore' : '/api/remote/flashscore', {
    ...payload,
    targetGameId: settings.targetGameId
  }, local ? '' : settings.token);
}

async function saveConfiguration(payload) {
  const current = await storageGet();
  const serverUrl = normalizeServerUrl(payload.serverUrl);
  const changedServer = normalizeServerUrl(current.serverUrl) !== serverUrl;
  const next = {
    serverUrl,
    deviceName: String(payload.deviceName || '').trim().slice(0, 80) || defaults.deviceName,
    targetGameId: /^[a-z0-9_-]{1,50}$/i.test(String(payload.targetGameId || '')) ? payload.targetGameId : 'game_1'
  };
  if (changedServer) Object.assign(next, { token: '', pairingId: '' });
  await storageSet(next);
  return { ...(await storageGet()), token: next.token || (changedServer ? '' : current.token) };
}

async function requestPairing() {
  const settings = await storageGet();
  if (isLocalServer(normalizeServerUrl(settings.serverUrl))) return { ok: true, status: 'local' };
  let deviceId = settings.deviceId;
  if (!deviceId) {
    deviceId = crypto.randomUUID ? crypto.randomUUID() : `browser-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    await storageSet({ deviceId });
  }
  const result = await request('/api/remote/request', {
    deviceId,
    name: settings.deviceName,
    platform: 'Navegador'
  });
  await storageSet({ pairingId: result.pairingId, token: '' });
  return result;
}

async function pairingStatus() {
  const settings = await storageGet();
  if (!settings.pairingId) return { ok: Boolean(settings.token), status: settings.token ? 'approved' : 'idle' };
  const result = await request('/api/remote/status', { pairingId: settings.pairingId });
  if (result.status === 'approved' && result.token) await storageSet({ token: result.token, pairingId: '' });
  if (result.status === 'rejected' || result.status === 'expired') await storageSet({ pairingId: '' });
  return result;
}

async function testConnection() {
  const settings = await storageGet();
  const serverUrl = normalizeServerUrl(settings.serverUrl);
  if (isLocalServer(serverUrl)) {
    const result = await getRequest('/api/games');
    return { ...result, ok: true, status: 'local' };
  }
  if (!settings.token) throw new Error('Solicite e autorize o acesso primeiro.');
  return request('/api/remote/heartbeat', { targetGameId: settings.targetGameId }, settings.token);
}

async function loadGames() {
  const settings = await storageGet();
  const serverUrl = normalizeServerUrl(settings.serverUrl);
  if (isLocalServer(serverUrl)) return getRequest('/api/games');
  if (!settings.token) return { ok: true, games: [{ id: settings.targetGameId, name: 'Jogo selecionado' }] };
  return request('/api/remote/heartbeat', { targetGameId: settings.targetGameId }, settings.token);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;
  let task;
  if (message.type === 'placar-studio-flashscore' && message.payload) task = sendFlashscore(message.payload);
  if (message.type === 'remote-config:get') task = storageGet();
  if (message.type === 'remote-config:save') task = saveConfiguration(message.payload || {});
  if (message.type === 'remote-pair:request') task = requestPairing();
  if (message.type === 'remote-pair:status') task = pairingStatus();
  if (message.type === 'remote-test') task = testConnection();
  if (message.type === 'remote-games') task = loadGames();
  if (!task) return false;
  Promise.resolve(task)
    .then(value => sendResponse({ ok: true, ...value }))
    .catch(error => sendResponse({ ok: false, message: error.name === 'AbortError' ? 'Tempo de conexão esgotado.' : error.message }));
  return true;
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
