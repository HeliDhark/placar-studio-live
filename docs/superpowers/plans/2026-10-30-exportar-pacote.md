# Exportar pacote Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Botão "Exportar pacote" em Ajustes que baixa um .zip com o programa, o banco e as trilhas, sem os jogos do usuário.

**Architecture:** `zip-export.js` escreve um zip em streaming (deflate + data descriptor, CRC com `zlib.crc32`). `server.js` monta a lista de arquivos por lista de inclusão, gera um `state.json` limpo e serve `GET /api/export/package` só para o PC local. O túnel do painel remoto passa a marcar os pedidos com `x-placar-remote-panel: 1` para a rota recusá-los.

**Tech Stack:** Node 22 (runtime/node.exe), node:test, zlib nativo. Sem dependências novas.

**Spec:** `docs/superpowers/specs/2026-10-30-exportar-pacote-design.md`

## Global Constraints

- Testes nunca usam a porta 4567: porta aleatória (`47000 + random`), `PLACAR_DATA_ROOT` temporário, env `NO_OPEN=1 NO_WINDOWS_FEEDER=1 PLACAR_DISCOVERY_PORT=<port+1>` (modelo: `test/trilhas.test.js:60-64`).
- Todo processo filho de teste é encerrado em `test.after`.
- Pasta raiz dentro do zip: `Placar-Studio-Live/`.
- Nome do arquivo: `Placar-Studio-Live-<versão do package.json>-pacote-<AAAA-MM-DD local>.zip`.
- Textos da interface exatamente: título "Compartilhar programa"; texto "Gera um .zip com o programa, o banco e as trilhas, sem os seus jogos."; botão "Exportar pacote"; aviso remoto "Disponível só no PC do placar".
- Lista de inclusão (spec, seção "Conteúdo do zip"); o que não está nela não entra.
- Commits sem Co-Authored-By. Versão final 1.0.72.

## Review Focus

1. Pedido vindo pelo túnel chega como loopback (`remote-panel-tunnel.js:91`): tem que receber 403 — coberto na Task 2 (header) e Task 1 do gateway.
2. Trilhas ficam em `dataRoot/trilhas` (pode ser `PLACAR_DATA_ROOT`), não em `root/data/trilhas`: o pacote lê do `dataRoot` e grava em `data/trilhas/` — teste com `PLACAR_DATA_ROOT` temporário na Task 2.
3. Arquivo de 80 MB (`runtime/node.exe`) não pode ser lido inteiro na memória: streaming por arquivo — teste de arquivo > 1 MB por stream na Task 1.
4. `state.json` real do usuário nunca entra, nem `.tmp`/`server.pid`/perfis — asserções de ausência na Task 2.
5. Programa extraído precisa abrir sozinho — teste de boot do extraído na Task 2.

---

### Task 1: Escritor de zip em streaming + marca do túnel

**Files:**
- Create: `zip-export.js`
- Modify: `remote-panel-tunnel.js:91-98` (após apagar `cf-*`/`x-forwarded-*`, definir `headers['x-placar-remote-panel'] = '1'`)
- Test: `test/zip-export.test.js` (novo), `test/remote-panel-tunnel.test.js` (novo caso)

**Interfaces:**
- Produces: `createZipStream(entries: Array<{name: string, path?: string, data?: Buffer}>, output: Writable) -> Promise<void>` — escreve cada entrada (deflate raw, flag bit 3 + data descriptor, nomes UTF-8 com flag bit 11, horário DOS do `mtime` ou agora), depois central directory e EOCD; resolve quando terminou de escrever; rejeita se um arquivo falhar na leitura (sem fechar `output` — quem chama decide). Entradas com `path` são lidas por `fs.createReadStream`; CRC calculado incrementalmente com `zlib.crc32(chunk, crc)`.
- Produces (test helper, dentro do arquivo de teste e copiado para a Task 2): `readZip(buffer) -> Map<name, Buffer>` — lê EOCD → central directory → local header, `zlib.inflateRawSync`, confere `zlib.crc32` contra o CRC do diretório.

- [ ] **Step 1: Testes que falham** em `test/zip-export.test.js`:
  - `zip com buffer e arquivo` — entradas `{name:'a/ola.txt', data:Buffer.from('olá')}` e `{name:'b/grande.bin', path:<arquivo temp de 3 MB aleatório>}` escritas num `PassThrough` coletado; `readZip` devolve os 2 nomes com conteúdo idêntico (`assert.deepEqual`).
  - `nome com acento` — `{name:'Placar-Studio-Live/trilhas/Gol Flamengo ção.mp3', data:...}` volta com o mesmo nome.
  - `arquivo inexistente rejeita` — `path` que não existe → `assert.rejects`.
  - Em `test/remote-panel-tunnel.test.js`: `gateway marca pedidos do túnel` — servidor http de origem em porta aleatória que guarda `req.headers`; `createAuthenticatedGateway({originPort, token})` com token de 32+ chars; pedido ao gateway com o token válido (seguir o padrão dos casos existentes no arquivo) → origem recebeu `x-placar-remote-panel === '1'`.
- [ ] **Step 2:** `./runtime/node.exe --test test/zip-export.test.js test/remote-panel-tunnel.test.js` → FAIL (módulo não existe; header ausente).
- [ ] **Step 3:** Implementar `zip-export.js` e a linha do gateway.
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5:** `git add zip-export.js remote-panel-tunnel.js test/zip-export.test.js test/remote-panel-tunnel.test.js && git commit -m "Exportar pacote: escritor de zip em streaming e marca do túnel"`

### Task 2: Pacote no servidor

**Files:**
- Modify: `server.js` (funções perto de `isLoopback`, rota logo após o bloqueio `if (!localRequest)` em `server.js:3242-3245`)
- Test: `test/exportar-pacote.test.js` (novo)

**Interfaces:**
- Consumes: `createZipStream` (Task 1); `readZip` copiado para o teste.
- Produces:
  - `packageState(current: object, defaults: object) -> object` — `structuredClone(defaults)` com `catalog = clone(current.catalog)`, `officialNames = clone(current.officialNames || [])`, `remote.enabled = false`, `remote.devices = []`. Nada mais do `current`.
  - `packageEntries() -> Array<entry>` — percorre a lista de inclusão da spec **mais `zip-export.js`** (o servidor depende dele; ruling sobre a lista da spec) a partir de `root` (recursivo para pastas, ignorando o que não existe); `data/trilhas/` e `data/fonts/` vêm de `tracksRoot`/`fontsRoot` (do `dataRoot`); `data/default-state.json` de `defaultStatePath`; adiciona `{name:'Placar-Studio-Live/data/state.json', data: Buffer.from(JSON.stringify(packageState(state, readJson(defaultStatePath)), null, 2))}`. Todos os nomes com prefixo `Placar-Studio-Live/` e `/` como separador.
  - Rota `GET /api/export/package`: se `req.headers['x-placar-remote-panel']` → `sendJson(res, 403, { ok:false, message:'Disponível só no PC do placar.' })`. Senão `res.writeHead(200, headers({'Content-Type':'application/zip','Content-Disposition':'attachment; filename="..."'}))` e `createZipStream(packageEntries(), res)` → `res.end()`; no erro: `console.error` e `res.destroy(error)`.

- [ ] **Step 1: Testes que falham** em `test/exportar-pacote.test.js` (servidor filho como em `test/trilhas.test.js`; no `before`: `/api/reset`, criar um time no catálogo via `/api/patch` com nome `Time Pacote`, enviar uma trilha WAV mínima via `POST /api/tracks` como no teste de trilhas, `patch` com `officialNames: ['Árbitro Pacote']` se a rota aceitar — senão gravar pelo caminho que o servidor já usa para árbitros; baixar `/api/export/package` uma vez para um Buffer):
  - `cabeçalhos do download` — status 200, `content-type` `application/zip`, `content-disposition` casa `/attachment; filename="Placar-Studio-Live-\d+\.\d+\.\d+-pacote-\d{4}-\d{2}-\d{2}\.zip"/`.
  - `arquivos que entram` — nomes contêm `Placar-Studio-Live/server.js`, `.../zip-export.js`, `.../public/control.html`, `.../runtime/node.exe`, `.../node_modules/ws/package.json`, `.../data/default-state.json`, `.../data/state.json`, `.../LEIA-ME.txt`, e um nome que começa com `Placar-Studio-Live/data/trilhas/`.
  - `arquivos que não entram` — nenhum nome começa com `Placar-Studio-Live/test/`, `/docs/`, `/android-app/`, `/.git`, `/data/windows-feeder-profile/`; nenhum termina em `server.pid` ou `state.json.tmp`; todos começam com `Placar-Studio-Live/`.
  - `state.json limpo` — JSON do zip: `catalog.teams` contém `Time Pacote`, `catalog.tracks.length >= 1`, `officialNames` contém `Árbitro Pacote`, `remote.devices` vazio, `remote.enabled === false`, sem `events`, `games.items` igual ao do `data/default-state.json`.
  - `pedido do túnel recusado` — `fetch` com header `x-placar-remote-panel: 1` → 403.
  - `programa extraído abre` — extrair o zip para pasta temp (escrever cada entrada), `spawn(<extraído>/runtime/node.exe, ['server.js'])` com `cwd` na pasta extraída, env com outra porta aleatória, `NO_OPEN`, `NO_WINDOWS_FEEDER`, `PLACAR_DISCOVERY_PORT`, **sem** `PLACAR_DATA_ROOT`; `/api/state` responde com `Time Pacote` no catálogo; matar o filho e apagar a pasta no `finally`.
- [ ] **Step 2:** `./runtime/node.exe --test --test-timeout=120000 test/exportar-pacote.test.js` → FAIL (rota 404).
- [ ] **Step 3:** Implementar `packageState`, `packageEntries` e a rota; exportar `packageState` em `module.exports`.
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5:** `git add server.js test/exportar-pacote.test.js && git commit -m "Exportar pacote: rota que gera o zip com banco limpo"`

### Task 3: Bloco em Ajustes, versão 1.0.72

**Files:**
- Modify: `public/control.html` (novo `<article class="card export-package-card">` no fim de `#settingsWorkspace`), `public/js/settings.js` (em `bind` ou `render`), `public/css/` do Ajustes se precisar de estilo mínimo, `package.json`, `?v=` em `control.html`/`overlay.html`, 2 linhas de versão em `test/server.test.js`, `LEIA-ME.txt` (nota 1.0.72)
- Test: `test/exportar-pacote-painel.test.js` (novo, estático + vm)

**Interfaces:**
- Markup: `<a id="exportPackage" class="button primary" href="/api/export/package" download>Exportar pacote</a>` e `<p id="exportPackageRemote" class="hint" hidden>Disponível só no PC do placar</p>`, eyebrow "BACKUP · AMIGOS", `h2` "Compartilhar programa", `p.hint` com o texto da spec.
- `settings.js`: se `!['127.0.0.1','localhost','[::1]','::1'].includes(location.hostname)` → `#exportPackage` ganha `aria-disabled="true"`, classe `disabled`, `removeAttribute('href')`; `#exportPackageRemote.hidden = false`.

- [ ] **Step 1: Testes que falham** em `test/exportar-pacote-painel.test.js`:
  - `bloco em Ajustes` — `control.html`, recorte de `#settingsWorkspace` até o próximo `<section`, contém `id="exportPackage"`, `href="/api/export/package"`, `download`, `Compartilhar programa`, o texto da spec e `Disponível só no PC do placar`.
  - `settings.js decide pelo hostname` — o arquivo contém `exportPackage` e `location.hostname`.
- [ ] **Step 2:** `./runtime/node.exe --test test/exportar-pacote-painel.test.js` → FAIL.
- [ ] **Step 3:** Markup, JS, versão 1.0.72 e nota no LEIA-ME ("1.0.72 — Ajustes > Compartilhar programa > Exportar pacote: baixa um .zip com o programa, o banco e as trilhas, sem os seus jogos. Extraia e abra o Placar Studio Live.exe ou o INICIAR-PLACAR.bat.").
- [ ] **Step 4:** suite inteira: `./runtime/node.exe --test --test-concurrency=1 --test-timeout=120000 test/*.test.js` → 0 fail.
- [ ] **Step 5:** `git add -A public package.json test LEIA-ME.txt && git commit -m "Exportar pacote: bloco em Ajustes; versão 1.0.72"`
