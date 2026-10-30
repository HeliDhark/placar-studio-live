# Trilhas de gol — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trilha mp3 por time e trilhas gerais no Banco; escolha por lado no Preparar; toca no gol (OBS e painel), para no gol anulado, ▶/■ no Ao vivo; chave por cena.

**Architecture:** Arquivos em `data/trilhas/<id>.<ext>` servidos em `/trilhas/<id>.<ext>`; dados no catálogo e no jogo. Uma regra pura `resolveGoalTrack` em `common.js` e um tocador `public/js/tracks-player.js` (`window.PlacarTracks`) usados pelo overlay e pelo painel. Tocar/parar à mão vira um pedido `visual.trackShow` que a central de acontecimentos transforma no acontecimento `track` (mesmo caminho de `scorerShow` etc.).

**Tech Stack:** Node (server.js), JS do navegador (IIFE em `window.*`), `node:test` + Edge headless via CDP.

**Spec:** `docs/superpowers/specs/2026-10-30-trilhas-gol-design.md`

## Global Constraints

- Pasta `data/trilhas` (sob `PLACAR_DATA_ROOT` nos testes). Extensões aceitas: `.mp3 .m4a .ogg .wav`; até 30 MB; id `trk_<hex>`; nome ≤ 60 caracteres.
- Dados:
  - `catalog.tracks: [{ id, name, file }]` (trilhas gerais), `catalog.defaultTrackId` (uma geral ou `''`);
  - `catalog.teams[].goalTrack: { id, file }` ou ausente;
  - `game.teams.<side>.trackChoice: { mode: 'team'|'general'|'other'|'none', trackId, teamId }` (padrão `{ mode: 'team' }`);
  - `visual.trackVolume` 0–100 (padrão 80); cena `visuals.items[i].playTracks` (boolean; normalização: ausente → `true` só na primeira cena).
- Regra `Placar.resolveGoalTrack(game, side, catalog) → { url, name } | null`: `none`→null; `general`→geral do `trackId`; `other`→`goalTrack` do time `teamId`; `team`→`goalTrack` do time do lado (`catalogTeamId`); o que faltar → geral `defaultTrackId`; sem padrão → null.
- Acontecimentos: `goal` toca a trilha do lado; `goalCancel` para; `track` com `{ action: 'play', side }` toca e `{ action: 'stop' }` para. Gol novo durante uma trilha recomeça com a nova. Arquivo inteiro.
- Painel: volume `placar.trackVolumePanel` (0–100, padrão 80) e mudo `placar.trackMuted` em localStorage (try/catch).
- Testes nunca na porta 4567 (porta aleatória, `PLACAR_DATA_ROOT` temporário); arquivos de áudio de teste gerados no teste (WAV mínimo).
- Suite: `./runtime/node.exe --test --test-concurrency=1 --test-timeout=60000 test/*.test.js`.

## Review Focus

- Remover trilha/time: referências limpas e arquivo apagado; nada quebra se `data/trilhas` tiver arquivo órfão ou faltar arquivo.
- Duas cenas abertas no OBS: só a(s) com `playTracks` tocam; cena duplicada pelo painel copia a chave? (deve vir **desligada** na cópia).
- Navegador do painel com som bloqueado antes do primeiro clique: aviso aparece e some no clique; nada trava.
- Primeira carga do overlay/painel não toca trilhas de gols antigos (só acontecimentos novos).
- Nomes com acento/espaço no envio; envio de arquivo que não é áudio ou grande demais → erro claro, nada gravado.

---

### Task 1: Servidor e regra (arquivos, dados, pedido `track`)

**Files:**
- Modify: `server.js`, `public/js/common.js`, `public/js/event-central.js`
- Create: `test/trilhas.test.js`

**Interfaces:**
- Produces: `POST /api/tracks` (corpo = bytes do arquivo; cabeçalhos `X-Track-Name` (URI-encoded) e `X-Track-Ext`) → `{ id, file, name }` sem tocar no catálogo; `GET /trilhas/<file>`; `DELETE /api/tracks/<id>` → apaga o arquivo e limpa `catalog.tracks`, `defaultTrackId`, `teams[].goalTrack`, `trackChoice` que apontem para ele. `Placar.resolveGoalTrack`. Pedido `visual.trackShow: { id, action, side }` → acontecimento `{ type: 'track', data: { action, side } }`.

- [ ] **Step 1: Testes** `test/trilhas.test.js` (servidor de teste como em `test/server.test.js`):
  - `envia, serve e remove uma trilha` — POST WAV mínimo → 200 com `file` em `data/trilhas`; GET `/trilhas/<file>` devolve os mesmos bytes; DELETE → arquivo some e referências (geral, padrão, time, escolha do jogo) limpas.
  - `recusa arquivo grande ou extensão estranha` — `.exe` → 400; corpo > 30 MB → 413; nada gravado.
  - `normaliza dados das trilhas` — `/api/patch` com lixo (nome de 200 caracteres, modo inválido, volume 300, `defaultTrackId` inexistente) → nome 60, modo `team`, volume 100, padrão `''`; `playTracks` ausente → `true` só na primeira cena.
  - `regra: qual trilha toca` — `resolveGoalTrack` (via `vm` em `common.js`): do time; geral; de outro time; nenhuma; time sem trilha → padrão; sem padrão → null.
  - `pedido de tocar vira acontecimento track` — patch `visual.trackShow { id, action:'play', side:'away' }` → `state.events.items` ganha `type:'track'` com `data.side === 'away'`.
- [ ] **Step 2:** `./runtime/node.exe --test test/trilhas.test.js` — Expected: FAIL.
- [ ] **Step 3: Implementar** no servidor (pasta criada na subida como `fontsRoot`; `readBody` com limite 30 MB; `safe` de nome de arquivo como `safeFontName`; normalização em `normalizeCatalog`, no jogo e nas cenas; volume em `visual`), `resolveGoalTrack` em `common.js` (exportada em `window.Placar`), e `'track'` em `REQUESTS` da central.
- [ ] **Step 4:** `./runtime/node.exe --test test/trilhas.test.js test/server.test.js test/event-central.test.js test/event-central-server.test.js` — Expected: PASS.
- [ ] **Step 5:** commit `feat(trilhas): arquivos, dados e regra de qual trilha toca`.

### Task 2: Tocador no OBS

**Files:**
- Create: `public/js/tracks-player.js`
- Modify: `public/overlay.html` (script), `public/js/overlay.js`
- Create: `test/trilhas-chrome.test.js`

**Interfaces:**
- Consumes: Task 1.
- Produces: `window.PlacarTracks = { play(url, volume), stop(), setVolume(v), debug() → { src, playing, volume } }` (um `<audio>` só; `play` recomeça do zero).

- [ ] **Step 1: Testes** `test/trilhas-chrome.test.js` (harness de `test/modelo-geometrico-link-chrome.test.js`, overlay `?visual=visual_1`, Edge com `--autoplay-policy=no-user-gesture-required`):
  - `gol toca a trilha do lado na cena com a chave` — time da casa com trilha; gol da casa → `debug().src` termina com o arquivo da casa, `playing` true, `volume` ≈ 0,8.
  - `gol anulado e ■ param` — `goalCancel` → `playing` false; ▶ visitante (`trackShow play away`) toca a do visitante; `trackShow stop` para.
  - `cena sem a chave não toca` — `playTracks:false` na cena 1 → gol não toca.
  - `não toca gol antigo ao abrir` — gol feito antes de abrir o overlay → `playing` false após carregar.
- [ ] **Step 2:** rodar — Expected: FAIL.
- [ ] **Step 3: Implementar** `tracks-player.js` e, em `overlay.js`, nos acontecimentos novos (`fresh`) do jogo da cena: `goal` → `resolveGoalTrack` + `play`; `goalCancel`/`track stop` → `stop`; `track play` → trilha do lado; só se `selectedVisual.playTracks`; volume de `state.visual.trackVolume`.
- [ ] **Step 4:** rodar — Expected: PASS.
- [ ] **Step 5:** commit `feat(trilhas): toca no OBS no gol e para no gol anulado`.

### Task 3: Painel (Banco, Preparar, Ao vivo, Cenas)

**Files:**
- Modify: `public/control.html`, `public/js/catalog.js`, `public/js/prepare.js`, `public/js/live.js`, `public/js/scenes.js`, `public/css/catalog.css`, `public/css/live.css`
- Create: `test/trilhas-painel-chrome.test.js`

**Interfaces:**
- Consumes: Tasks 1–2 (`POST/DELETE /api/tracks`, `PlacarTracks`, `resolveGoalTrack`).

- [ ] **Step 1: Testes** `test/trilhas-painel-chrome.test.js` (painel `control.html`, servidor de teste):
  - `Banco: enviar trilha geral, marcar padrão, trilha do time` — enviar pelo `<input type=file>` (CDP `DOM.setFileInputFiles` com WAV temporário) na lista Trilhas gerais → aparece com nome; marcar padrão → `catalog.defaultTrackId`; no time, enviar → `teams[].goalTrack.file`; botão ouvir toca (`PlacarTracks` do painel); remover → some.
  - `Preparar: escolha por lado` — Casa "Do time", Visitante "Uma geral" (trilha X) → `trackChoice` salvo nos dois lados.
  - `Ao vivo: ▶ Casa, ■ e volumes` — ▶ Casa cria `visual.trackShow play home` e o painel toca com o volume do painel; ■ para; mudo → painel não toca; volume do OBS muda `visual.trackVolume`.
  - `Cenas: chave Tocar trilhas nesta cena` — desligar na cena 1 → `visuals.items[0].playTracks === false`; duplicar cena → cópia com `playTracks:false`.
  - `aviso de som bloqueado` — simular `play()` rejeitado → aviso "Clique para ativar o som" visível; clique → some.
- [ ] **Step 2:** rodar — Expected: FAIL.
- [ ] **Step 3: Implementar:** Banco (campo do time e lista geral no editor existente, no estilo do Banco); Preparar (seletor por lado nos Times); Ao vivo (no cartão lateral: ▶ Casa, ▶ Visitante, ■, volume OBS, volume painel, mudo; painel toca nos acontecimentos novos `goal`/`goalCancel`/`track` como o overlay, sem tocar os antigos); Cenas (chave no editor da cena; duplicar → desligada).
- [ ] **Step 4:** rodar — Expected: PASS; e `test/painel-aovivo-chrome.test.js` continua PASS.
- [ ] **Step 5:** commit `feat(trilhas): Banco, Preparar, Ao vivo e Cenas`.

### Task 4: Fotos, versão e notas

**Files:**
- Modify: `package.json`, `public/control.html`, `public/overlay.html`, `test/server.test.js` (`?v=`), `LEIA-ME.txt`

- [ ] **Step 1:** fotos do Banco (time e trilhas gerais), Preparar, Ao vivo e Cenas com `../ferramentas-claude/painel/fotos-areas.cjs` (estender se preciso para abrir o editor do time); corrigir o que destoar.
- [ ] **Step 2:** versão 1.0.71 e nota no LEIA-ME ("Trilhas de gol (1.0.71): …", incluindo "no OBS, marque 'Controlar áudio pelo OBS' na fonte do placar para ouvir/ajustar no mixer").
- [ ] **Step 3:** suite completa — Expected: PASS (instabilidades por carga: rodar o arquivo sozinho).
- [ ] **Step 4:** commit `chore: versão 1.0.71 (trilhas de gol)`; fotos ao usuário; junção só com OK e programa fechado.
