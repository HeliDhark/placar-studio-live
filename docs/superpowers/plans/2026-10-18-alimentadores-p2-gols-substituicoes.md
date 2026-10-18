# Alimentadores — Entrega 2: Gols Automáticos com Autor e Substituições Automáticas (v1.0.45)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ler os gols (com autor, minuto e ID do jogador) e as substituições (quem sai e quem entra, agrupadas por minuto/lado) na aba *Resumo* do Flashscore nos três alimentadores, adicionar o botão **Automático** nas linhas *Autor do gol* e *Substituição* do painel *Ao vivo*, aguardar até 5 s pelo nome do autor quando o placar sobe no modo automático (tocando `playGoalWithScorer` com número, nome e foto ou gol simples após o timeout) e aplicar substituições automaticamente na escalação (disparando o GC `subShow` quando o botão Automático estiver ligado).

**Architecture:** Nos 3 leitores (`windows-feeder/reader.js`, `flashscore-extension/content.js`, `android-app/app/src/main/assets/flashscore-reader.js`), extraímos `goals` e `substitutions` das linhas `.smv__participantRow` da aba *Resumo*. No `server.js`, adicionamos `scorerAuto` e `subAuto` em `flashscore.sync` (padrão `true`), `seenGoalKeys`, `seenSubKeys` e `lastScorer` em `game.flashscore`, o buffer `pendingFlashscoreGoals` com espera de até 5 000 ms quando o placar sobe sem o autor, e a aplicação automática das substituições na escalação do jogo com emissão opcional de `visual.subShow`. No painel (`public/control.html` + `public/js/live.js`), adicionamos os interruptores `Automático` (`#scorerAuto` e `#subAuto`) e pré-selecionamos `lastScorer` quando disponível.

**Tech Stack:** Node.js (CommonJS, `node:test`), HTML/JS no painel de controle e nos 3 alimentadores.

---

### Task 1: Leitura de gols e substituições na aba Resumo nos 3 alimentadores

**Files:**
- Modify: `windows-feeder/reader.js`
- Modify: `flashscore-extension/content.js`
- Modify: `android-app/app/src/main/assets/flashscore-reader.js`
- Test: `test/server.test.js`

- [ ] **Step 1: Escrever teste de extração de `goals` e `substitutions` na aba Resumo em `test/server.test.js`**
  - Simular linhas `.smv__participantRow.smv__homeParticipant` e `.smv__awayParticipant` com:
    - Ícone de gol (`[data-testid="wcl-icon-soccer"]` / `.soccer-ball`), `.smv__timeBox` (`"14'"`, `"76'"`), link do autor `/jogador/schick-patrik/WzQQSSfc/` (`"Schick P."`) e assistência.
    - Gol anulado / pênalti perdido (não deve entrar em `goals`).
    - Ícone de substituição (`[data-testid="wcl-icon-incidents-substitution"]` / `.substitution-ico`), quem entra (`.smv__playerName:not(.smv__subDown)` → `"Schick P."`, `/jogador/schick-patrik/WzQQSSfc/`) e quem sai (`.smv__subDown` → `"Boniface V."`, `/jogador/boniface-victor/BonId01/`).
- [ ] **Step 2: Rodar o teste para confirmar a falha inicial**
  - Run: `./runtime/node.exe --test test/server.test.js`
- [ ] **Step 3: Implementar `goalIncidentsData` e `substitutionIncidentsData` nos 3 alimentadores**
- [ ] **Step 4: Rodar os testes para confirmar que passam**
  - Run: `./runtime/node.exe --test test/server.test.js`
- [ ] **Step 5: Commit da Task 1**

---

### Task 2: Gols automáticos com autor, espera de até 5 s e botão Automático no painel

**Files:**
- Modify: `server.js`
- Modify: `public/control.html`
- Modify: `public/js/live.js`
- Test: `test/server.test.js`

- [ ] **Step 1: Escrever testes de gols automáticos em `test/server.test.js`**
  - Caso 1: Placar sobe já com o autor em `payload.goals` e `scorerAuto: true` → soma o placar e emite `visual.scorerShow` com `withGoal: true`, `catalogPlayerId`, `number` e `name`.
  - Caso 2: Placar sobe sem o autor na 1ª leitura (`scorerAuto: true`) → segura o placar por até 5 s; quando a 2ª leitura traz o autor dentro da janela, aplica o placar + `visual.scorerShow` (`withGoal: true`).
  - Caso 3: Timeout da espera (ou `scorerAuto: false`) → aplica o placar sem travar a transmissão e preenche `lastScorer` quando o autor chega.
  - Caso 4: Painel `control.html` tem `#scorerAuto` na linha `#scorerRow`.
- [ ] **Step 2: Rodar os testes para confirmar a falha inicial**
  - Run: `./runtime/node.exe --test test/server.test.js`
- [ ] **Step 3: Implementar `scorerAuto`, `pendingFlashscoreGoals` e `#scorerAuto` em `server.js`, `public/control.html` e `public/js/live.js`**
- [ ] **Step 4: Rodar os testes para confirmar que passam**
  - Run: `./runtime/node.exe --test test/server.test.js`
- [ ] **Step 5: Commit da Task 2**

---

### Task 3: Substituições automáticas em levas + botão Automático no painel (`v1.0.45`)

**Files:**
- Modify: `server.js`
- Modify: `public/control.html`
- Modify: `public/js/live.js`
- Modify: `package.json`
- Test: `test/server.test.js`

- [ ] **Step 1: Escrever testes de substituições automáticas em `test/server.test.js`**
  - Testar troca simples e troca dupla no mesmo minuto vindas em `payload.substitutions`:
    - Atualiza `lineups[side].starters`, `bench`, `subbedOff` e `subLog`.
    - Com `subAuto: true`, emite `visual.subShow` com os pares (`outNumber`, `outName`, `inNumber`, `inName`).
    - Com `subAuto: false`, atualiza a escalação sem emitir `visual.subShow`.
    - Substituições que já estavam na página na 1ª conexão atualizam a escalação silenciosamente sem disparar animação atrasada.
    - Painel `control.html` tem `#subAuto` na linha `#subRow`.
- [ ] **Step 2: Rodar os testes para confirmar a falha inicial**
  - Run: `./runtime/node.exe --test test/server.test.js`
- [ ] **Step 3: Implementar `applyAutomaticSubstitutions`, `subAuto` e `#subAuto` em `server.js`, `public/control.html`, `public/js/live.js` e subir versão para `1.0.45`**
- [ ] **Step 4: Rodar `npm.cmd run check` e `./runtime/node.exe --test` para validar toda a suíte**
- [ ] **Step 5: Commit da Task 3 (`v1.0.45`)**
