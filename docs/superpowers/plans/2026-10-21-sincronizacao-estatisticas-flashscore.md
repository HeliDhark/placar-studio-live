# Sincronização de Estatísticas do Flashscore Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar a sincronização automática das estatísticas do jogo via Flashscore para o Placar Studio Live, com trava automática em caso de ajuste manual no painel e botões de restauração para o Flashscore.

**Architecture:** O leitor do Flashscore (`windows-feeder/reader.js` e `flashscore-extension/content.js`) extrai os dados estatísticos (`wcl-statistics`) e envia o objeto `stats` no payload para o servidor. O servidor (`server.js`) aplica as estatísticas atualizando `game.stats`, mantendo um mapa `game.statsLocks` que trava estatísticas editadas manualmente pelo operador e fornece o endpoint `/api/game/stats/restore`. O painel de controle (`public/js/live.js` e `public/control.html`) exibe o estado de trava e os botões de restauração.

**Tech Stack:** Node.js, Express/HTTP nativo, Vanilla JavaScript, DOM API, Node Test Runner (`node --test`).

**Spec:** [`docs/superpowers/specs/2026-10-21-sincronizacao-estatisticas-flashscore-design.md`](file:///c:/Users/Hugo/Documents/Placar-Studio-Live-1.0.27-Windows-x64/Placar-Studio-Live-1.0.27/docs/superpowers/specs/2026-10-21-sincronizacao-estatisticas-flashscore-design.md)

---

## File Structure

- **Create:** `test/feeder-stats-reader.test.js` — Testes unitários do extrator de estatísticas do Flashscore.
- **Create:** `test/server-automatic-stats.test.js` — Testes unitários de processamento de estatísticas no servidor, travas manuais e restauração.
- **Modify:** `windows-feeder/reader.js` — Adicionar `matchStatisticsData()` e rotina de leitura periódica de estatísticas.
- **Modify:** `flashscore-extension/content.js` — Adicionar extração de `stats` para a extensão do Chrome.
- **Modify:** `server.js` — Adicionar `applyAutomaticStats()`, inicialização de `statsLocks`, detecção de trava no patch e rota de restauração `/api/game/stats/restore`.
- **Modify:** `public/js/live.js` e `public/control.html` — Adicionar indicadores de trava ("Manual") e botões de restauração individual e geral no cartão de Estatísticas.

---

## Tasks

### Task 1: Testes e Implementação do Extrator de Estatísticas do Flashscore

- [ ] **Step 1.1: Criar o teste unitário com fixtures do Flashscore**
  Criar `test/feeder-stats-reader.test.js` testando a função `parseFlashscoreStatistics(domOrRows)` com HTML real extraído do jogo Vasco x Boca Juniors (`mid=0K5K2xoI`) e com HTML legado.
  Testar:
  - Posse de bola (`61%` e `39%` -> `{ home: 61, away: 39 }`).
  - Total de finalizações, finalizações no alvo, escanteios, faltas, impedimentos, cartões amarelos e defesas.
  - Normalização de sinônimos em português e inglês.

- [ ] **Step 1.2: Executar o teste para confirmar que falha inicialmente**
  Rodar `node --test test/feeder-stats-reader.test.js`.

- [ ] **Step 1.3: Implementar a lógica de extração em módulo compartilhado / `windows-feeder/reader.js`**
  Implementar a função de extração que localiza `[data-testid="wcl-statistics"]` (e `.stat__row`), mapeia as 8 categorias para as chaves internas e sanitiza os números inteiros.

- [ ] **Step 1.4: Adicionar o campo `stats` ao payload do `reader.js` e na extensão `flashscore-extension/content.js`**
  Integrar a chamada de `matchStatisticsData()` dentro do ciclo de leitura do `windows-feeder` e da extensão, incluindo alternância periódica para a aba de estatísticas se necessário.

- [ ] **Step 1.5: Reexecutar os testes do extrator**
  Rodar `node --test test/feeder-stats-reader.test.js` e verificar aprovação com 100% de sucesso.

---

### Task 2: Testes e Lógica de Servidor para Sincronização, Travas e Restauração

- [ ] **Step 2.1: Criar testes do servidor para sincronização de estatísticas**
  Criar `test/server-automatic-stats.test.js` cobrindo:
  - `applyAutomaticStats` atualiza `game.stats` quando `statsLocks` está vazio.
  - Patch manual em `stats.corners` ativa `game.statsLocks.corners = true`.
  - Próxima leitura do Flashscore atualiza as outras estatísticas, mas respeita a trava de `corners`.
  - Chamada de restauração para `corners` remove a trava e restaura o valor de `game.flashscore.lastStats`.
  - Chamada de restauração geral remove todas as travas e restaura todos os valores disponíveis do Flashscore.
  - Opção `game.flashscore.sync.stats = false` desativa a atualização automática.

- [ ] **Step 2.2: Executar o teste do servidor para confirmar as falhas**
  Rodar `node --test test/server-automatic-stats.test.js`.

- [ ] **Step 2.3: Implementar `applyAutomaticStats`, suporte a `statsLocks` e rota `/api/game/stats/restore` em `server.js`**
  - Adicionar `statsLocks: {}` na inicialização do jogo em `server.js`.
  - Integrar `applyAutomaticStats(game, payload.stats, isFirstReading)` no pipeline do `applyFlashscore()`.
  - Em `/api/patch`, se o patch alterar caminhos dentro de `stats`, marcar automaticamente a respectiva chave em `game.statsLocks`.
  - Criar rota `POST /api/game/stats/restore` que recebe `{ gameId, key }`, limpa a trava e restaura de `lastStats`.

- [ ] **Step 2.4: Reexecutar os testes de servidor**
  Rodar `node --test test/server-automatic-stats.test.js` e verificar aprovação total.

---

### Task 3: Interface do Painel de Controle (Ao Vivo › Estatísticas)

- [ ] **Step 3.1: Atualizar a renderização do cartão de Estatísticas em `public/js/live.js`**
  - Para cada linha das 8 estatísticas:
    - Se a estatística estiver travada (`statsLocks[key] === true`): renderizar indicador de "Manual" e botão de restauração individual `↺`.
    - Se estiver sincronizada com o Flashscore: indicar sutilmente que está sincronizada.
  - No rodapé do cartão:
    - Inserir botão "Restaurar tudo para o Flashscore" (visível ou habilitado quando houver ao menos uma estatística em modo manual).

- [ ] **Step 3.2: Implementar os manipuladores de evento de restauração**
  Conectar o clique dos botões de restauração à chamada de API `/api/game/stats/restore` ou patch correspondente.

- [ ] **Step 3.3: Adicionar a opção de sincronização de estatísticas nas configurações do Flashscore**
  Em `control.html` e `live.js`, incluir checkbox "Sincronizar estatísticas do jogo automaticamente" vinculado a `game.flashscore.sync.stats`.

---

### Task 4: Verificação de Ponta a Ponta com o Jogo Vasco x Boca Juniors

- [ ] **Step 4.1: Executar a suíte completa de testes do sistema**
  Garantir que nenhum teste existente de placar, cronômetro, escalação ou cartões tenha quebrado (`node --test test/*.test.js`).

- [ ] **Step 4.2: Testar a captura e sincronização com a URL fornecida pelo usuário**
  Executar teste com o feed do jogo Vasco da Gama x Boca Juniors (`mid=0K5K2xoI`) verificando a sincronização dos números reais no painel.

- [ ] **Step 4.3: Atualizar documentação e artefatos de acompanhamento**
  Registrar a implementação e os testes no histórico de especificações e nos artefatos da sessão.
