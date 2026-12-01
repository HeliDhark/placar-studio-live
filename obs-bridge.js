'use strict';

// Ponte do OBS para o painel aberto de fora (link do Cloudflare): quem fala com o OBS é este computador, com a senha
// guardada aqui (data/obs-bridge.json, nunca no estado, no backup ou no pacote). De fora só passa o que o painel usa:
// nada de chave de transmissão, de arquivos do computador ou de endereços de outras fontes.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const WebSocket = require('ws');

const MAX_CLIENTS = 4;
const METER_MS = 250;
const PING_MS = 25000;
const CLOSE = { off: 4100, unreachable: 4101, password: 4102, busy: 4103 };
// Pedidos do painel (Mesa, página OBS, vinheta e fontes). O resto é recusado.
const ALLOWED = new Set([
  'GetVersion', 'GetStats', 'GetSceneList', 'GetGroupSceneItemList', 'GetSceneItemList', 'GetCurrentProgramScene', 'GetCurrentPreviewScene', 'GetStudioModeEnabled',
  'GetSceneTransitionList', 'GetCurrentSceneTransition', 'GetInputList', 'GetInputKindList', 'GetInputSettings', 'GetInputMute', 'GetInputVolume', 'GetSourceFilterKindList',
  'GetSourceFilterList', 'GetSourceScreenshot', 'GetVideoSettings', 'GetStreamStatus', 'GetRecordStatus', 'GetReplayBufferStatus', 'GetVirtualCamStatus',
  'SetCurrentProgramScene', 'SetCurrentPreviewScene', 'SetCurrentSceneTransition', 'SetSceneItemEnabled', 'SetSceneItemIndex', 'SetSceneItemTransform', 'CreateScene', 'CreateSceneItem', 'CreateInput',
  'SetInputSettings', 'SetInputMute', 'ToggleInputMute', 'SetInputVolume', 'SetInputAudioMonitorType', 'TriggerMediaInputAction',
  'CreateSourceFilter', 'RemoveSourceFilter', 'SetSourceFilterEnabled', 'SetSourceFilterSettings',
  'StartRecord', 'StopRecord', 'StartReplayBuffer', 'SaveReplayBuffer', 'StartVirtualCam'
]);
const text = value => String(value === undefined || value === null ? '' : value);
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// ---- Regras puras (testadas) ----
// Endereço do próprio placar, neste computador.
function ownUrl(value, port) {
  try {
    const url = new URL(text(value));
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && Number(url.port || 80) === port && /^\/(overlay|vinheta)\.html$/.test(url.pathname);
  } catch { return false; }
}
// Vídeo salvo pelo Replay Buffer (a ponte viu o OBS avisar, ou já estava na lista da Mesa) e só arquivo de vídeo.
function replayFile(value, known) {
  return /\.(mkv|mp4|mov|flv|ts|webm)$/i.test(text(value)) && known.includes(text(value));
}
// Recusa? Devolve o motivo ('' = pode). options: { port, replays }
function refusal(type, data, options) {
  if (!ALLOWED.has(type)) return 'Esse comando não passa pelo link de fora.';
  const value = isObject(data) ? data : {};
  const settings = isObject(value.inputSettings) ? value.inputSettings : {};
  if (type === 'CreateInput') {
    if (value.inputKind === 'browser_source') return ownUrl(settings.url, options.port) && Object.keys(settings).every(key => ['url', 'width', 'height', 'fps', 'fps_custom', 'reroute_audio', 'shutdown', 'restart_when_active'].includes(key)) ? '' : 'De fora só dá para criar fontes do próprio placar.';
    if (value.inputKind === 'ffmpeg_source') return replayFile(settings.local_file, options.replays) ? '' : 'De fora só dá para abrir replays salvos pelo OBS.';
    return 'De fora só dá para criar fontes do próprio placar.';
  }
  if (type === 'SetInputSettings') {
    const keys = Object.keys(settings);
    if (value.overlay !== true) return 'De fora as opções da fonte só podem ser completadas.';
    if (keys.includes('local_file')) return replayFile(settings.local_file, options.replays) && keys.every(key => ['local_file', 'is_local_file', 'looping', 'restart_on_activate', 'close_when_inactive', 'clear_on_media_end'].includes(key)) ? '' : 'De fora só dá para abrir replays salvos pelo OBS.';
    return keys.every(key => ['css', 'width', 'height', 'reroute_audio'].includes(key)) ? '' : 'De fora não dá para trocar o endereço de uma fonte.';
  }
  if (['CreateSourceFilter', 'SetSourceFilterSettings'].includes(type)) {
    if (type === 'CreateSourceFilter' && value.filterKind !== 'shader_filter') return 'De fora só dá para criar recortes do placar.';
    const filter = isObject(value.filterSettings) ? value.filterSettings : {};
    if (filter.from_file === true || Object.keys(filter).some(key => /file|path/i.test(key) && key !== 'from_file')) return 'De fora o recorte não pode ler arquivos.';
  }
  // Foto salva em arquivo não passa; a foto na tela, sim.
  return '';
}
// Resposta sem segredos: endereço de fonte de navegador que não é do placar vira só o site (o link do LivePix leva a chave).
function cleanReply(type, data, port) {
  if (type !== 'GetInputSettings' || !isObject(data)) return data;
  const from = isObject(data.inputSettings) ? data.inputSettings : {};
  const settings = {};
  ['css', 'width', 'height', 'reroute_audio'].forEach(key => { if (key in from) settings[key] = from[key]; });
  if (from.url !== undefined) {
    if (ownUrl(from.url, port)) settings.url = from.url;
    else { try { settings.url = `${new URL(text(from.url)).origin}/oculto`; } catch { settings.url = ''; } }
  }
  return { inputKind: data.inputKind, inputSettings: settings };
}
const cleanEvent = data => !['CurrentProfileChanged', 'CurrentProfileChanging', 'CurrentSceneCollectionChanged', 'CurrentSceneCollectionChanging', 'ProfileListChanged', 'SceneCollectionListChanged', 'InputSettingsChanged', 'VendorEvent', 'CustomEvent'].includes(data && data.eventType);
// Autenticação do obs-websocket v5.
function authString(password, salt, challenge) {
  const sha = value => crypto.createHash('sha256').update(value).digest('base64');
  return sha(sha(password + salt) + challenge);
}
// Só o OBS (ws://), na mesma máquina ou na rede da casa.
function cleanUrl(value) {
  try {
    const url = new URL(text(value).trim() || 'ws://127.0.0.1:4455');
    return url.protocol === 'ws:' && url.hostname && !url.username && !url.password ? `ws://${url.host}` : '';
  } catch { return ''; }
}

function create({ folder, port, replays = () => [] }) {
  const file = path.join(folder, 'obs-bridge.json');
  let config = null;
  const read = () => {
    if (!config) {
      try { const saved = JSON.parse(fs.readFileSync(file, 'utf8')); config = { enabled: saved.enabled === true, url: cleanUrl(saved.url), password: text(saved.password) }; } catch { config = { enabled: false, url: '', password: '' }; }
    }
    return config;
  };
  const clients = new Set();
  const heard = []; // replays que a ponte viu o OBS salvar
  const server = new WebSocket.Server({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const status = () => ({ enabled: read().enabled, ready: Boolean(read().enabled && read().url), clients: clients.size, origin: `http://127.0.0.1:${port}` });
  function save(body) {
    const next = { ...read() };
    if (body.enabled !== undefined) next.enabled = body.enabled === true;
    if (body.url !== undefined) { next.url = cleanUrl(body.url); if (!next.url) throw new Error('Endereço do OBS inválido (use ws://127.0.0.1:4455).'); }
    if (body.password !== undefined) next.password = text(body.password).slice(0, 200);
    if (next.enabled && !next.url) next.url = cleanUrl('');
    // Desligada, a senha sai do disco.
    if (!next.enabled) next.password = '';
    config = next;
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(next));
    if (!next.enabled) closeAll();
    return status();
  }
  function closeAll() {
    clients.forEach(client => { try { client.close(CLOSE.off, 'ponte desligada'); } catch {} });
  }

  // Pedido já autorizado pelo portão do link (chave e origem): vira uma conversa com o OBS.
  function handleUpgrade(request, socket, head) {
    server.handleUpgrade(request, socket, head, client => relay(client));
  }
  function relay(client) {
    client.on('error', () => {});
    const now = read();
    if (!now.enabled || !now.url) { client.close(CLOSE.off, 'ponte desligada'); return; }
    if (clients.size >= MAX_CLIENTS) { client.close(CLOSE.busy, 'muitos painéis'); return; }
    clients.add(client);
    const types = new Map(); // requestId → tipo
    let auth = null;
    let lastMeter = 0;
    let alive = true;
    const obs = new WebSocket(now.url, { maxPayload: 32 * 1024 * 1024, handshakeTimeout: 5000 });
    const send = data => { if (client.readyState === 1) client.send(JSON.stringify(data)); };
    const finish = (code, reason) => { try { if (client.readyState <= 1) client.close(code, reason); } catch {} };
    const timer = setInterval(() => {
      if (!alive) { client.terminate(); return; }
      alive = false;
      try { client.ping(); } catch {}
    }, PING_MS);
    client.on('pong', () => { alive = true; });
    obs.on('error', () => finish(CLOSE.unreachable, 'OBS fechado'));
    obs.on('close', code => finish(code === 4009 ? CLOSE.password : CLOSE.unreachable, code === 4009 ? 'senha' : 'OBS fechado'));
    client.on('close', () => { clearInterval(timer); clients.delete(client); try { obs.terminate(); } catch {} });
    obs.on('message', raw => {
      let data;
      try { data = JSON.parse(raw); } catch { return; }
      if (data.op === 0) {
        auth = (data.d || {}).authentication || null;
        send({ op: 0, d: { obsWebSocketVersion: data.d.obsWebSocketVersion, rpcVersion: data.d.rpcVersion } });
      } else if (data.op === 2) send(data);
      else if (data.op === 5) {
        const event = data.d || {};
        if (event.eventType === 'InputVolumeMeters') { if (Date.now() - lastMeter < METER_MS) return; lastMeter = Date.now(); }
        if (event.eventType === 'ReplayBufferSaved' && event.eventData && event.eventData.savedReplayPath) { heard.push(text(event.eventData.savedReplayPath)); if (heard.length > 60) heard.shift(); }
        if (cleanEvent(event)) send(data);
      } else if (data.op === 7) {
        const reply = data.d || {};
        const type = types.get(reply.requestId);
        types.delete(reply.requestId);
        if (type) send({ op: 7, d: { ...reply, responseData: cleanReply(type, reply.responseData, port) } });
      }
    });
    client.on('message', raw => {
      let data;
      try { data = JSON.parse(raw); } catch { return; }
      if (obs.readyState !== 1 || !isObject(data.d)) return;
      if (data.op === 1) {
        const identify = { rpcVersion: 1, eventSubscriptions: Math.max(0, Math.floor(Number(data.d.eventSubscriptions) || 0)) };
        if (auth) identify.authentication = authString(now.password, text(auth.salt), text(auth.challenge));
        obs.send(JSON.stringify({ op: 1, d: identify }));
      } else if (data.op === 3) obs.send(JSON.stringify({ op: 3, d: { eventSubscriptions: Math.max(0, Math.floor(Number(data.d.eventSubscriptions) || 0)) } }));
      else if (data.op === 6) {
        const requestType = text(data.d.requestType);
        const requestId = text(data.d.requestId).slice(0, 60);
        const reason = refusal(requestType, data.d.requestData, { port, replays: [...heard, ...replays()] });
        if (reason) { send({ op: 7, d: { requestType, requestId, requestStatus: { result: false, code: 403, comment: reason } } }); return; }
        types.set(requestId, requestType);
        if (types.size > 500) types.delete(types.keys().next().value);
        obs.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData: data.d.requestData } }));
      }
    });
  }
  // Executa uma sequência curta de pedidos direto no OBS quando a ponte está ligada (útil para botões com o painel fechado).
  function runSession(work) {
    const now = read();
    if (!now.enabled || !now.url) return Promise.reject(new Error('Ponte do OBS desligada.'));
    return new Promise((resolve, reject) => {
      let settled = false;
      let seq = 0;
      const pending = new Map();
      const obs = new WebSocket(now.url, { maxPayload: 4 * 1024 * 1024, handshakeTimeout: 3500 });
      const timer = setTimeout(() => finish(new Error('OBS não respondeu pela ponte.')), 5000);
      const finish = (err, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        pending.forEach(item => item.reject(err || new Error('Conexão encerrada.')));
        pending.clear();
        try { obs.terminate(); } catch {}
        if (err) reject(err);
        else resolve(value);
      };
      const sendReq = (requestType, requestData = {}) => {
        const reason = refusal(requestType, requestData, { port, replays: [...heard, ...replays()] });
        if (reason) return Promise.reject(new Error(reason));
        seq += 1;
        const requestId = `br_${seq}`;
        return new Promise((res, rej) => {
          pending.set(requestId, { resolve: res, reject: rej });
          obs.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
        });
      };
      obs.on('error', () => finish(new Error('Não foi possível falar com o OBS pela ponte.')));
      obs.on('close', code => finish(new Error(code === 4009 ? 'Senha da ponte do OBS incorreta.' : 'OBS fechado.')));
      obs.on('message', raw => {
        let data;
        try { data = JSON.parse(raw); } catch { return; }
        if (data.op === 0) {
          const auth = (data.d || {}).authentication || null;
          const identify = { rpcVersion: 1, eventSubscriptions: 0 };
          if (auth) identify.authentication = authString(now.password, text(auth.salt), text(auth.challenge));
          obs.send(JSON.stringify({ op: 1, d: identify }));
        } else if (data.op === 2) {
          Promise.resolve(work(sendReq)).then(value => finish(null, value), err => finish(err));
        } else if (data.op === 7) {
          const reply = data.d || {};
          const slot = pending.get(reply.requestId);
          if (!slot) return;
          pending.delete(reply.requestId);
          const ok = Boolean(reply.requestStatus && reply.requestStatus.result);
          if (ok) slot.resolve(reply.responseData || {});
          else slot.reject(new Error(text(reply.requestStatus && reply.requestStatus.comment) || `OBS erro ${reply.requestStatus && reply.requestStatus.code || ''}`.trim()));
        }
      });
    });
  }
  // Lista de replays que um painel de fora quer gravar: só entram os que já existiam ou que a ponte viu o OBS salvar (senão
  // bastaria pôr qualquer vídeo do computador na lista para abrir).
  function filterReplays(list) {
    const known = [...heard, ...replays()];
    return (Array.isArray(list) ? list : []).filter(item => isObject(item) && known.includes(text(item.path)));
  }
  return { status, save, handleUpgrade, closeAll, filterReplays, runSession };
}

module.exports = { create, refusal, cleanReply, cleanUrl, authString, ownUrl, ALLOWED, CLOSE };
