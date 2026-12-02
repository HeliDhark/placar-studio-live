'use strict';

// Gera a pasta completa do plugin Elgato Stream Deck (com.placarstudio.live.sdPlugin),
// sem dependências externas, usando ícones PNG no tema atual do SporTV e placar/estado ao vivo nas teclas.
const fs = require('fs');
const path = require('path');
const { renderKeyPng, renderIconForCommand, SPORTV_PALETTE } = require('./deck-icons');

const PLUGIN_UUID = 'com.placarstudio.live';

function buildManifest(commands) {
  return {
    Name: 'Placar Studio Live',
    Version: '1.0.0.0',
    Author: 'Placar Studio Live',
    Description: 'Controla placar, relógio, artes, trilhas, vinhetas e Mesa do OBS com placar e estado ao vivo nas teclas.',
    Icon: 'imgs/plugin-icon',
    Category: 'Placar Studio Live',
    CategoryIcon: 'imgs/category-icon',
    CodePath: 'plugin.js',
    PropertyInspectorPath: 'pi.html',
    SDKVersion: 2,
    Software: { MinimumVersion: '6.5' },
    OS: [{ Platform: 'windows', MinimumVersion: '10' }],
    Nodejs: { Version: '20' },
    Actions: [
      {
        UUID: `${PLUGIN_UUID}.command`,
        Name: 'Comando do Placar',
        Tooltip: 'Executa qualquer comando do Placar Studio Live e mostra placar/estado na tecla.',
        Icon: 'imgs/action-command',
        States: [{ Image: 'imgs/action-command', TitleAlignment: 'bottom' }]
      },
      {
        UUID: `${PLUGIN_UUID}.scoreboard`,
        Name: 'Placar e Relógio ao Vivo',
        Tooltip: 'Mostra o placar e o relógio do jogo na tecla; toque para iniciar/pausar o relógio.',
        Icon: 'imgs/action-score',
        States: [{ Image: 'imgs/action-score', TitleAlignment: 'bottom' }]
      },
      {
        UUID: `${PLUGIN_UUID}.art`,
        Name: 'Arte no Ar (Alternar)',
        Tooltip: 'Mostra ou retira uma arte e acende em vermelho quando estiver no ar.',
        Icon: 'imgs/action-art',
        States: [{ Image: 'imgs/action-art', TitleAlignment: 'bottom' }]
      },
      {
        UUID: `${PLUGIN_UUID}.scene`,
        Name: 'Cena / Mesa do OBS',
        Tooltip: 'Escolhe próxima cena, leva ao ar, solta vinheta ou salva replay.',
        Icon: 'imgs/action-scene',
        States: [{ Image: 'imgs/action-scene', TitleAlignment: 'bottom' }]
      }
    ],
    PlacarCommandsCount: commands.length
  };
}

function buildPluginJs({ port, key }) {
  return `'use strict';
// Plugin oficial local do Placar Studio Live para Elgato Stream Deck (Node 20, sem dependências externas).
const http = require('http');
const net = require('net');
const crypto = require('crypto');

const CONFIG = { port: ${Number(port) || 4567}, key: ${JSON.stringify(String(key || ''))} };

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i += 2) {
    if (argv[i] && argv[i].startsWith('-')) out[argv[i].slice(1)] = argv[i + 1] || '';
  }
  return out;
}

// Cliente WebSocket RFC 6455 mínimo para falar com o Stream Deck local sem pacotes externos.
function connectWs(port, onMessage, onOpen) {
  const socket = net.createConnection({ host: '127.0.0.1', port: Number(port) });
  const wsKey = crypto.randomBytes(16).toString('base64');
  let handshakeDone = false;
  let buffer = Buffer.alloc(0);

  socket.on('connect', () => {
    const req = [
      'GET / HTTP/1.1',
      'Host: 127.0.0.1:' + port,
      'Upgrade: websocket',
      'Connection: Upgrade',
      'Sec-WebSocket-Key: ' + wsKey,
      'Sec-WebSocket-Version: 13',
      '',
      ''
    ].join('\\r\\n');
    socket.write(req);
  });

  function sendJson(payload) {
    if (!handshakeDone || socket.destroyed) return;
    const data = Buffer.from(JSON.stringify(payload), 'utf8');
    const mask = crypto.randomBytes(4);
    let header;
    if (data.length < 126) {
      header = Buffer.alloc(6);
      header[0] = 0x81;
      header[1] = 0x80 | data.length;
      mask.copy(header, 2);
    } else if (data.length < 65536) {
      header = Buffer.alloc(8);
      header[0] = 0x81;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(data.length, 2);
      mask.copy(header, 4);
    } else {
      header = Buffer.alloc(14);
      header[0] = 0x81;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(data.length), 2);
      mask.copy(header, 10);
    }
    const masked = Buffer.alloc(data.length);
    for (let i = 0; i < data.length; i += 1) masked[i] = data[i] ^ mask[i & 3];
    socket.write(Buffer.concat([header, masked]));
  }

  socket.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    if (!handshakeDone) {
      const idx = buffer.indexOf('\\r\\n\\r\\n');
      if (idx < 0) return;
      handshakeDone = true;
      buffer = buffer.slice(idx + 4);
      if (onOpen) onOpen({ sendJson });
    }
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 0x0f;
      let len = buffer[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        len = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      if (buffer.length < offset + len) return;
      const body = buffer.slice(offset, offset + len);
      buffer = buffer.slice(offset + len);
      if (opcode === 0x01) {
        try { onMessage(JSON.parse(body.toString('utf8'))); } catch {}
      }
    }
  });
  socket.on('error', () => {});
  return { sendJson };
}

function httpGetBuffer(pathname) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: CONFIG.port, path: pathname, timeout: 4000 }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
  });
}

const DEFAULT_BY_ACTION = {
  '${PLUGIN_UUID}.command': 'gol-casa',
  '${PLUGIN_UUID}.scoreboard': 'relogio',
  '${PLUGIN_UUID}.art': 'arte-table',
  '${PLUGIN_UUID}.scene': 'ar'
};

const args = parseArgs(process.argv);
if (!args.port || !args.pluginUUID || !args.registerEvent) process.exit(0);

const contexts = new Map();
let client = null;

function commandFor(entry) {
  return (entry.settings && entry.settings.commandId) || DEFAULT_BY_ACTION[entry.action] || 'gol-casa';
}

function isPinnedArt(entry, cmdId) {
  if (!String(cmdId || '').startsWith('arte-')) return false;
  if (entry.settings && entry.settings.pinToggle !== undefined) return Boolean(entry.settings.pinToggle);
  return String(entry.action || '').endsWith('.art');
}

async function refreshContext(context) {
  const entry = contexts.get(context);
  if (!entry || !client) return;
  const cmdId = commandFor(entry);
  const pin = isPinnedArt(entry, cmdId) ? '&fixar=1' : '';
  try {
    const res = await httpGetBuffer('/api/botoes/icone/' + encodeURIComponent(cmdId) + '?chave=' + encodeURIComponent(CONFIG.key) + pin);
    if (res.status === 200 && res.body.length > 100) {
      client.sendJson({
        event: 'setImage',
        context,
        payload: { image: 'data:image/png;base64,' + res.body.toString('base64'), target: 0 }
      });
    }
  } catch {}
}

async function triggerContext(context) {
  const entry = contexts.get(context);
  if (!entry || !client) return;
  const cmdId = commandFor(entry);
  const pin = isPinnedArt(entry, cmdId) ? '&fixar=1' : '';
  try {
    const res = await httpGetBuffer('/botao/' + encodeURIComponent(cmdId) + '?chave=' + encodeURIComponent(CONFIG.key) + pin);
    if (res.status >= 200 && res.status < 300) client.sendJson({ event: 'showOk', context });
    else client.sendJson({ event: 'showAlert', context });
  } catch {
    client.sendJson({ event: 'showAlert', context });
  }
  setTimeout(() => refreshContext(context), 250);
}

client = connectWs(args.port, msg => {
  if (!msg || !msg.event) return;
  if (msg.event === 'willAppear') {
    contexts.set(msg.context, { action: msg.action, settings: (msg.payload && msg.payload.settings) || {} });
    refreshContext(msg.context);
  } else if (msg.event === 'willDisappear') {
    contexts.delete(msg.context);
  } else if (msg.event === 'didReceiveSettings') {
    const entry = contexts.get(msg.context) || { action: msg.action, settings: {} };
    entry.settings = (msg.payload && msg.payload.settings) || {};
    contexts.set(msg.context, entry);
    refreshContext(msg.context);
  } else if (msg.event === 'keyDown') {
    triggerContext(msg.context);
  }
}, conn => {
  conn.sendJson({ event: args.registerEvent, uuid: args.pluginUUID });
});

setInterval(() => {
  for (const context of contexts.keys()) refreshContext(context);
}, 1500);
`;
}

function buildPropertyInspectorHtml(commands) {
  const groups = [...new Set(commands.map(c => c.group))];
  const options = groups.map(group => {
    const items = commands.filter(c => c.group === group)
      .map(c => `<option value="${c.id}">${c.label}</option>`)
      .join('');
    return `<optgroup label="${group}">${items}</optgroup>`;
  }).join('');
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>Placar Studio Live</title>
  <style>
    body{margin:0;padding:12px;background:#0a0430;color:#fff;font:600 12px/1.4 'Segoe UI',Arial,sans-serif}
    h3{margin:0 0 8px;color:#4fe3ec;font-size:13px;letter-spacing:.4px;text-transform:uppercase}
    label{display:flex;flex-direction:column;gap:6px}
    select{background:#130b4a;color:#fff;border:1px solid #4fe3ec;padding:7px 8px;font:600 12px 'Segoe UI',Arial,sans-serif}
    p{margin:10px 0 0;color:#cfc9ff;font-weight:400;font-size:11px}
  </style>
</head>
<body>
  <h3>Placar Studio Live</h3>
  <label>Comando desta tecla
    <select id="cmd">${options}</select>
  </label>
  <label id="pinWrap" style="flex-direction:row;align-items:center;gap:8px;margin-top:10px">
    <input id="pin" type="checkbox">
    <span>Fixar na tela e retirar no mesmo botão</span>
  </label>
  <p>O ícone da tecla atualiza sozinho no tema SporTV com placar, relógio e status NO AR.</p>
  <script>
    let ws = null, ctx = '', current = {}, actionUuid = '';
    function syncPinUi() {
      const cmd = document.getElementById('cmd').value;
      document.getElementById('pinWrap').style.display = cmd.startsWith('arte-') ? 'flex' : 'none';
    }
    function connectElgatoStreamDeckSocket(port, uuid, registerEvent, info, actionInfo) {
      const parsed = JSON.parse(actionInfo || '{}');
      ctx = uuid;
      actionUuid = parsed.action || '';
      current = (parsed.payload && parsed.payload.settings) || {};
      const sel = document.getElementById('cmd');
      const pin = document.getElementById('pin');
      if (current.commandId) sel.value = current.commandId;
      pin.checked = current.pinToggle !== undefined ? Boolean(current.pinToggle) : actionUuid.endsWith('.art');
      syncPinUi();
      ws = new WebSocket('ws://127.0.0.1:' + port);
      ws.onopen = () => ws.send(JSON.stringify({ event: registerEvent, uuid }));
      const save = () => {
        current.commandId = sel.value;
        current.pinToggle = pin.checked;
        syncPinUi();
        if (ws && ws.readyState === 1) ws.send(JSON.stringify({ event: 'setSettings', context: ctx, payload: current }));
      };
      sel.addEventListener('change', save);
      pin.addEventListener('change', save);
    }
    window.connectElgatoStreamDeckSocket = connectElgatoStreamDeckSocket;
  </script>
</body>
</html>`;
}

function buildReadme({ port }) {
  return [
    'PLACAR STUDIO LIVE — STREAM DECK E FIFINE AMPLIGAME D6',
    '======================================================',
    '',
    '1) ELGATO STREAM DECK (Plugin com placar e estado na tecla)',
    '   - Copie esta pasta inteira "com.placarstudio.live.sdPlugin" para:',
    '     %APPDATA%\\Elgato\\StreamDeck\\Plugins\\',
    '   - Feche e abra o aplicativo Elgato Stream Deck.',
    '   - Na barra lateral, abra a categoria "Placar Studio Live" e arraste as teclas.',
    '   - O plugin já vem ligado à chave atual deste computador (porta ' + port + ').',
    '   - Se trocar a chave em Ajustes > Botões, gere o plugin de novo.',
    '',
    '2) FIFINE AMPLIGAME D6 (Arquivos prontos + ícones SporTV)',
    '   - Em Ajustes > Botões, clique em "Criar a pasta dos botões" (arquivos .vbs)',
    '     e em "Gerar ícones PNG" (pasta Icones-SporTV\\Ampligame-D6-6-Teclas).',
    '   - No software da Ampligame, use a ação "Abrir" apontando para o arquivo .vbs',
    '     e escolha o PNG correspondente da pasta Icones-SporTV.',
    '   - Com a ponte do OBS ligada (página OBS), os comandos da Mesa funcionam',
    '     mesmo sem o painel aberto no navegador.',
    ''
  ].join('\r\n');
}

function writeStreamDeckPlugin({ folder, port, key, commands }) {
  const pluginDir = path.join(folder, `${PLUGIN_UUID}.sdPlugin`);
  const imgsDir = path.join(pluginDir, 'imgs');
  fs.mkdirSync(imgsDir, { recursive: true });

  fs.writeFileSync(path.join(pluginDir, 'manifest.json'), JSON.stringify(buildManifest(commands), null, 2));
  fs.writeFileSync(path.join(pluginDir, 'plugin.js'), buildPluginJs({ port, key }));
  fs.writeFileSync(path.join(pluginDir, 'pi.html'), buildPropertyInspectorHtml(commands));
  fs.writeFileSync(path.join(pluginDir, 'LEIA-ME-STREAM-DECK.txt'), buildReadme({ port }));

  // Ícones PNG reais no tema atual do SporTV para o plugin e cada ação.
  fs.writeFileSync(path.join(imgsDir, 'plugin-icon.png'), renderKeyPng({ accent: SPORTV_PALETTE.cyan, badge: 'LIVE', value: 'PS', label: 'PLACAR' }));
  fs.writeFileSync(path.join(imgsDir, 'category-icon.png'), renderKeyPng({ width: 56, height: 56, accent: SPORTV_PALETTE.cyan, value: 'PS' }));
  fs.writeFileSync(path.join(imgsDir, 'action-command.png'), renderIconForCommand(commands.find(c => c.id === 'gol-casa') || { id: 'gol-casa', label: 'Gol casa' }));
  fs.writeFileSync(path.join(imgsDir, 'action-score.png'), renderIconForCommand(commands.find(c => c.id === 'relogio') || { id: 'relogio', label: 'Relógio' }));
  fs.writeFileSync(path.join(imgsDir, 'action-art.png'), renderIconForCommand(commands.find(c => c.id === 'arte-table') || { id: 'arte-table', label: 'Arte Tabela', key: 'tableShow' }));
  fs.writeFileSync(path.join(imgsDir, 'action-scene.png'), renderIconForCommand(commands.find(c => c.id === 'ar') || { id: 'ar', label: 'Mesa levar ao ar' }));

  return { folder: pluginDir, uuid: PLUGIN_UUID };
}

module.exports = { PLUGIN_UUID, buildManifest, buildPluginJs, buildPropertyInspectorHtml, writeStreamDeckPlugin };
