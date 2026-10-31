'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createAuthenticatedGateway, extractQuickTunnelUrl } = require('../remote-panel-tunnel');

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise(resolve => server.close(resolve));
}

test('ignora o endereço da API e captura somente o subdomínio público do Quick Tunnel', () => {
  const output = 'Requesting https://api.trycloudflare.com/tunnel\nYour quick Tunnel has been created! Visit it at https://quatro-palavras-seguras.trycloudflare.com';
  assert.equal(extractQuickTunnelUrl(output), 'https://quatro-palavras-seguras.trycloudflare.com');
});

test('gateway do painel exige a chave, cria cookie protegido e bloqueia alteração de outra origem', async () => {
  const origin = http.createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ method: request.method, path: request.url, body, origin: request.headers.origin || null }));
  });
  const originPort = await listen(origin);
  const token = 'a'.repeat(43);
  const gateway = createAuthenticatedGateway({ originPort, token });
  const gatewayPort = await gateway.listen();
  const gatewayOrigin = `http://127.0.0.1:${gatewayPort}`;

  try {
    const blocked = await fetch(`${gatewayOrigin}/control.html`);
    assert.equal(blocked.status, 403);

    const invalid = await fetch(`${gatewayOrigin}/remote-access?token=errado`, { redirect: 'manual' });
    assert.equal(invalid.status, 403);

    const authorization = await fetch(`${gatewayOrigin}/remote-access?token=${token}`, { redirect: 'manual' });
    assert.equal(authorization.status, 303);
    assert.equal(authorization.headers.get('location'), `/control.html?token=${encodeURIComponent(token)}`);
    const setCookie = authorization.headers.get('set-cookie');
    assert.match(setCookie, /placar_operator=/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /Secure/i);
    assert.match(setCookie, /SameSite=Lax/i);
    const cookie = setCookie.split(';')[0];

    // Mesmo se o navegador do celular bloquear o cookie no redirecionamento 303 vindo de outro app,
    // a chegada em /control.html?token=... autentica e grava o cookie na resposta 200.
    const directWithToken = await fetch(`${gatewayOrigin}/control.html?token=${token}`);
    assert.equal(directWithToken.status, 200);
    assert.match(directWithToken.headers.get('set-cookie') || '', /placar_operator=/);
    assert.deepEqual(await directWithToken.json(), { method: 'GET', path: '/control.html', body: '', origin: null });

    const allowed = await fetch(`${gatewayOrigin}/api/state`, { headers: { Cookie: cookie } });
    assert.equal(allowed.status, 200);
    assert.deepEqual(await allowed.json(), { method: 'GET', path: '/api/state', body: '', origin: null });

    const crossSite = await fetch(`${gatewayOrigin}/api/patch`, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: 'https://site-malicioso.example', 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(crossSite.status, 403);

    const sameSite = await fetch(`${gatewayOrigin}/api/patch`, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: `https://127.0.0.1:${gatewayPort}`, 'Content-Type': 'application/json' },
      body: '{"match":{}}'
    });
    assert.equal(sameSite.status, 200);
    assert.deepEqual(await sameSite.json(), { method: 'POST', path: '/api/patch', body: '{"match":{}}', origin: null });
  } finally {
    await gateway.close();
    await close(origin);
  }
});

test('gateway marca os pedidos do túnel para o servidor saber que vieram de fora', async () => {
  let seen = null;
  const origin = http.createServer((request, response) => {
    seen = request.headers;
    response.end('ok');
  });
  const originPort = await listen(origin);
  const token = 'b'.repeat(43);
  const gateway = createAuthenticatedGateway({ originPort, token });
  const gatewayPort = await gateway.listen();
  try {
    const response = await fetch(`http://127.0.0.1:${gatewayPort}/api/state?token=${token}`, { headers: { 'x-placar-remote-panel': '0' } });
    assert.equal(response.status, 200);
    assert.equal(seen['x-placar-remote-panel'], '1');
  } finally {
    await gateway.close();
    await close(origin);
  }
});
