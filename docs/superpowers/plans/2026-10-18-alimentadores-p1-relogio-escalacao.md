# Alimentadores — Entrega 1: Relógio Contínuo, Acréscimos e Escalação (v1.0.44)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer o cronômetro vindo do Flashscore rodar os segundos continuamente (`MM:SS`), reconhecer acréscimos (`45+X`, `90+X`, `90:00+X:SS`) sem resetar a partida, ler a escalação no novo HTML do Flashscore (`wcl-*` / `fp-*`) voltando sozinho para a aba *Resumo* e casar os jogadores/técnicos lidos com o Banco esportivo (`catalogPlayerId`, foto, número e posição).

**Architecture:** Atualizamos os três leitores (`windows-feeder/reader.js`, `flashscore-extension/content.js`, `android-app/app/src/main/assets/flashscore-reader.js`) para combinar `.eventTime` e `.addedTime`, extrair `externalId` dos times e jogadores, ler a nova estrutura `wcl-headerSection-text` + `wcl-sidesBox` (incluindo recomposição dos 11 titulares quando já houve substituições em `JOGADORES SUBSTITUÍDOS`) e guardar a escalação em cache por partida para voltar à aba *Resumo*. No `server.js`, expandimos `parseClockReading`, mantemos `match.clock` em modo `countup` (`running: true`, `precision: 'seconds'`) nos períodos de bola rolando sem zerar os segundos a cada leitura do mesmo minuto, e cruzamos a escalação automática com `state.catalog`.

**Tech Stack:** Node.js (CommonJS, `node:test`), JavaScript de navegador nos 3 alimentadores.

---

### Task 1: Cronômetro contínuo e leitura de acréscimos no `server.js` e nos 3 alimentadores

**Files:**
- Modify: `server.js` (`parseClockReading`, `normalizePeriod`, `applyFlashscore`)
- Modify: `windows-feeder/reader.js`
- Modify: `flashscore-extension/content.js`
- Modify: `android-app/app/src/main/assets/flashscore-reader.js`
- Test: `test/server.test.js`

- [ ] **Step 1: Escrever os testes de relógio contínuo e acréscimos em `test/server.test.js`**
  - Testar `parseClockReading` com `"79:44"`, `"45+2'"`, `"90+3:10"`, `"90:00+1:15"`, `"63'"`.
  - Testar `applyFlashscore` mantendo `running: true`, `mode: 'countup'`, `precision: 'seconds'` em `FIRST_HALF`/`SECOND_HALF`, sem zerar `startedAt` quando chega outra leitura do mesmo minuto (`"63'"`) e sem resetar para `PRE_GAME` durante os acréscimos (`"45+2'"`, `"90+4'"`).
- [ ] **Step 2: Rodar os testes para confirmar a falha inicial**
  - Run: `./runtime/node.exe --test test/server.test.js`
- [ ] **Step 3: Implementar `parseClockReading`, `normalizePeriod` e sincronização contínua do relógio em `server.js` e nos 3 leitores**
  - Combinar `.eventTime` e `.addedTime` quando `.addedTime` traz `+X` ou `+X:SS` nos 3 leitores.
  - Em `server.js`, suportar todos os formatos de acréscimo em `parseClockReading` e manter `match.clock` rodando em segundos nos períodos cronometrados.
- [ ] **Step 4: Rodar a suíte de testes e validar**
  - Run: `./runtime/node.exe --test test/server.test.js`
- [ ] **Step 5: Commit da Task 1**

---

### Task 2: Leitor de escalação no novo layout `wcl-*` + cache e retorno automático para a aba Resumo

**Files:**
- Modify: `windows-feeder/reader.js`
- Modify: `flashscore-extension/content.js`
- Modify: `android-app/app/src/main/assets/flashscore-reader.js`
- Test: `test/server.test.js`

- [ ] **Step 1: Escrever testes para o novo layout `wcl-*` de Formações (com e sem `JOGADORES SUBSTITUÍDOS`) e retorno para a aba Resumo**
  - Testar leitura de `.fp-headerFormation_vNhzH` / `[data-testid="wcl-headerSection-custom"]`, cabeçalhos `[data-testid="wcl-headerSection-text"]` com `nextElementSibling` `.wcl-sidesBox_*`, `[data-testid^="wcl-lineupsParticipantGeneral"]`, extração de `externalId` do link `/jogador/slug/ID/`, recomposição dos 11 titulares quando parte está em `JOGADORES SUBSTITUÍDOS`, e clique de retorno na aba `Resumo` mantendo a escalação em cache.
- [ ] **Step 2: Rodar os testes para confirmar a falha inicial**
  - Run: `./runtime/node.exe --test test/server.test.js`
- [ ] **Step 3: Atualizar `currentLineupPlayer`, `currentLineupData`, `lineupData` e `ensureLineupsLoaded` nos 3 leitores**
- [ ] **Step 4: Rodar os testes para confirmar que o layout novo e o antigo passam**
  - Run: `./runtime/node.exe --test test/server.test.js`
- [ ] **Step 5: Commit da Task 2**

---

### Task 3: Casamento automático da escalação e times com o Banco esportivo (`v1.0.44`)

**Files:**
- Modify: `server.js` (`resolveCatalogTeam`, `matchCatalogPlayer`, `applyAutomaticLineupTeam`, `applyAutomaticLineups`)
- Modify: `package.json`, `package-lock.json` (`1.0.44`)
- Test: `test/server.test.js`

- [ ] **Step 1: Escrever testes de casamento de escalação do Flashscore com o Banco esportivo**
  - Testar associação do time pelo `externalIds.flashscore` / `externalId` ou nome e preenchimento de `catalogPlayerId`, `photo`, `number`, `position` e `coachId`/`coachPhoto` nos titulares e reservas (cobrindo match por `externalId`, por nome abreviado tipo `"Schick P."` ↔ `"Patrik Schick"` e por número da camisa).
- [ ] **Step 2: Rodar os testes para confirmar a falha inicial**
  - Run: `./runtime/node.exe --test test/server.test.js`
- [ ] **Step 3: Implementar o casamento com `state.catalog` em `server.js` e subir versão para `1.0.44`**
- [ ] **Step 4: Rodar `npm.cmd run check` para validar sintaxe e todos os testes**
- [ ] **Step 5: Commit da Task 3 (`v1.0.44`)**
