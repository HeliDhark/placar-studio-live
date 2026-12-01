'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ACCESS_COOKIE = 'placar_operator';
const PUBLIC_URL_PATTERN = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/i;

function extractQuickTunnelUrl(output) {
  return String(output || '').match(PUBLIC_URL_PATTERN)?.[0] || '';
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

function cookieValue(header, name) {
  for (const part of String(header || '').split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(separator + 1).trim()); }
    catch { return ''; }
  }
  return '';
}

function send(response, status, body, headers = {}) {
  if (response.headersSent || response.destroyed) return;
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'text/plain; charset=utf-8',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  response.end(body);
}

function sameOriginRequest(request) {
  const origin = String(request.headers.origin || '');
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const host = String(request.headers.host || '').trim();
    const forwardedHost = String(request.headers['x-forwarded-host'] || '').split(',')[0].trim();
    return parsed.protocol === 'https:' && (parsed.host === host || (Boolean(forwardedHost) && parsed.host === forwardedHost));
  } catch {
    return false;
  }
}

// onUpgrade: ponte do OBS (WebSocket /obs-bridge). Só com a chave do link e vindo do próprio link.
function createAuthenticatedGateway({ originPort, token, onUpgrade = null, onClose = () => {} }) {
  if (!Number.isInteger(originPort) || originPort < 1 || originPort > 65535) throw new Error('Porta local inválida.');
  if (!token || String(token).length < 32) throw new Error('Chave de acesso inválida.');

  const cookieHeader = `${ACCESS_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax`;

  const server = http.createServer((request, response) => {
    let url;
    try { url = new URL(request.url, 'http://127.0.0.1'); }
    catch { return send(response, 400, 'Requisição inválida.'); }

    const suppliedToken = url.searchParams.get('token');
    const validTokenQuery = safeEqual(suppliedToken, token);
    if (['GET', 'HEAD'].includes(request.method) && url.pathname === '/remote-access' && validTokenQuery) {
      return send(response, 303, 'Acesso autorizado.', {
        Location: `/control.html?token=${encodeURIComponent(token)}`,
        'Set-Cookie': cookieHeader
      });
    }

    const authenticated = (['GET', 'HEAD'].includes(request.method) && validTokenQuery)
      || safeEqual(cookieValue(request.headers.cookie, ACCESS_COOKIE), token);
    if (!authenticated) return send(response, 403, 'Link de controle inválido ou expirado.');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !sameOriginRequest(request)) {
      return send(response, 403, 'Origem da alteração não autorizada.');
    }

    let upstreamPath = request.url;
    if (validTokenQuery) {
      url.searchParams.delete('token');
      upstreamPath = `${url.pathname}${url.search}`;
    }

    const headers = { ...request.headers, host: `127.0.0.1:${originPort}` };
    delete headers.cookie;
    delete headers.authorization;
    // A origem já foi validada acima; o servidor local recusaria o domínio público do túnel.
    delete headers.origin;
    for (const name of Object.keys(headers)) {
      if (name.startsWith('cf-') || name.startsWith('x-forwarded-')) delete headers[name];
    }
    // Pelo túnel o pedido chega ao servidor como local; esta marca diz que veio de fora.
    headers['x-placar-remote-panel'] = '1';

    const upstream = http.request({
      host: '127.0.0.1',
      port: originPort,
      path: upstreamPath,
      method: request.method,
      headers
    }, incoming => {
      const responseHeaders = {
        ...incoming.headers,
        'cache-control': 'no-store',
        'permissions-policy': 'camera=(), microphone=(), geolocation=()',
        'referrer-policy': 'no-referrer',
        'x-content-type-options': 'nosniff'
      };
      if (validTokenQuery) responseHeaders['set-cookie'] = cookieHeader;
      else delete responseHeaders['set-cookie'];
      response.writeHead(incoming.statusCode || 502, responseHeaders);
      incoming.pipe(response);
    });
    upstream.setTimeout(30000, () => upstream.destroy(new Error('Tempo de resposta local excedido.')));
    upstream.on('error', () => send(response, 502, 'O painel local não respondeu.'));
    response.on('close', () => { if (!response.writableEnded) upstream.destroy(); });
    request.pipe(upstream);
  });

  const refuse = (socket, status) => { try { socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch {} socket.destroy(); };
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => {});
    let pathname = '';
    try { pathname = new URL(request.url, 'http://127.0.0.1').pathname; } catch {}
    if (!safeEqual(cookieValue(request.headers.cookie, ACCESS_COOKIE), token)) return refuse(socket, '403 Forbidden');
    // O navegador sempre manda a origem: sem ela, ou de outro site, não entra.
    if (!request.headers.origin || !sameOriginRequest(request)) return refuse(socket, '403 Forbidden');
    if (!onUpgrade || pathname !== '/obs-bridge') return refuse(socket, '404 Not Found');
    onUpgrade(request, socket, head);
  });

  server.requestTimeout = 35000;
  server.headersTimeout = 10000;
  return {
    listen() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
      });
    },
    close() {
      onClose();
      return new Promise(resolve => {
        if (!server.listening) return resolve();
        server.close(resolve);
        server.closeAllConnections?.();
      });
    }
  };
}

function stopChild(child) {
  if (!child || child.exitCode !== null || child.killed) return Promise.resolve();
  return new Promise(resolve => {
    let finished = false;
    let forceTimer;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(forceTimer);
      resolve();
    };
    child.once('close', finish);
    try { child.kill(); } catch { return finish(); }
    forceTimer = setTimeout(() => {
      if (child.exitCode === null && process.platform === 'win32') {
        const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        killer.once('close', finish);
        killer.once('error', finish);
      } else finish();
    }, 1500);
  });
}

class RemotePanelTunnel {
  constructor({ rootDirectory, originPort, onState = () => {}, onUpgrade = null, onClose = () => {} }) {
    this.onUpgrade = onUpgrade;
    this.onClose = onClose;
    this.binaryPath = path.join(rootDirectory, 'tools', 'cloudflared.exe');
    this.originPort = originPort;
    this.onState = onState;
    this.phase = 'off';
    this.detail = 'O controle remoto pela internet está desligado.';
    this.publicUrl = '';
    this.process = null;
    this.gateway = null;
    this.cancelStart = null;
    this.generation = 0;
    this.stopping = false;
    this.logs = [];
  }

  get active() { return Boolean(this.process || this.gateway || this.phase === 'starting' || this.phase === 'ready'); }

  snapshot() {
    return {
      active: this.active,
      available: fs.existsSync(this.binaryPath),
      phase: this.phase,
      detail: this.detail,
      url: this.publicUrl,
      diagnostic: this.phase === 'failed' ? this.logs.slice(-4).join(' | ') : ''
    };
  }

  emit(phase, detail, publicUrl = this.publicUrl) {
    this.phase = phase;
    this.detail = detail;
    this.publicUrl = publicUrl;
    this.onState(this.snapshot());
  }

  async start() {
    if (this.active) throw new Error('O link de controle remoto já está ativo ou iniciando.');
    if (!fs.existsSync(this.binaryPath)) throw new Error('O componente Cloudflared não foi encontrado. Extraia novamente o ZIP completo.');

    const generation = ++this.generation;
    this.stopping = false;
    this.logs = [];
    this.emit('starting', 'Preparando um acesso protegido…', '');
    try {
      const token = crypto.randomBytes(32).toString('base64url');
      this.gateway = createAuthenticatedGateway({ originPort: this.originPort, token, onUpgrade: this.onUpgrade, onClose: this.onClose });
      const gatewayPort = await this.gateway.listen();
      this.emit('tunnel', 'Criando o endereço temporário do Cloudflare…', '');

      let output = '';
      let resolveUrl;
      let rejectUrl;
      const urlPromise = new Promise((resolve, reject) => { resolveUrl = resolve; rejectUrl = reject; });
      this.cancelStart = () => rejectUrl(new Error('Criação do link cancelada.'));
      this.process = spawn(this.binaryPath, ['tunnel', '--url', `http://127.0.0.1:${gatewayPort}`], {
        cwd: path.dirname(this.binaryPath),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });

      const inspect = data => {
        const text = String(data || '');
        output = (output + text).slice(-16384);
        for (const line of text.split(/\r?\n/)) {
          const clean = line.replace(/\x1b\[[0-9;]*m/g, '').trim();
          if (clean) this.logs.push(clean.slice(0, 500));
        }
        this.logs = this.logs.slice(-20);
        const publicUrl = extractQuickTunnelUrl(output);
        if (publicUrl) resolveUrl(publicUrl);
      };
      this.process.stdout.on('data', inspect);
      this.process.stderr.on('data', inspect);
      this.process.once('error', rejectUrl);
      this.process.once('close', code => {
        if (this.stopping) return;
        if (this.phase !== 'ready') rejectUrl(new Error(`O Cloudflared encerrou antes de criar o link (${code ?? 'sem código'}).`));
        else {
          this.process = null;
          this.publicUrl = '';
          this.gateway?.close().catch(() => {});
          this.gateway = null;
          this.emit('failed', 'O túnel público foi encerrado inesperadamente.', '');
        }
      });

      const timeout = setTimeout(() => rejectUrl(new Error('O Cloudflare não gerou o link em 30 segundos.')), 30000);
      let publicOrigin;
      try { publicOrigin = await urlPromise; }
      finally {
        clearTimeout(timeout);
        this.cancelStart = null;
      }
      if (generation !== this.generation || this.stopping) throw new Error('Criação do link cancelada.');

      const operatorUrl = `${publicOrigin}/remote-access?token=${encodeURIComponent(token)}`;
      this.emit('ready', 'Link protegido ativo. Ele muda sempre que o túnel é reiniciado.', operatorUrl);
      return this.snapshot();
    } catch (error) {
      const detail = error?.message || 'Não foi possível criar o link público.';
      await this.stop({ emit: false });
      this.emit('failed', detail, '');
      throw new Error(detail);
    }
  }

  async stop({ emit = true } = {}) {
    this.generation += 1;
    this.stopping = true;
    const cancelStart = this.cancelStart;
    const tunnel = this.process;
    const gateway = this.gateway;
    this.cancelStart = null;
    this.process = null;
    this.gateway = null;
    this.publicUrl = '';
    cancelStart?.();
    await Promise.allSettled([stopChild(tunnel), gateway?.close()]);
    this.stopping = false;
    if (emit) this.emit('off', 'O controle remoto pela internet está desligado.', '');
  }
}

module.exports = { ACCESS_COOKIE, RemotePanelTunnel, createAuthenticatedGateway, extractQuickTunnelUrl, safeEqual };
