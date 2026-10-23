# Plano de Implementação: Importação de Competições, Times e Tabelas pelo Flashscore

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir que o operador importe uma competição inteira diretamente colando o link do Flashscore (ex.: Brasileirão ou Champions League), cadastrando automaticamente todos os clubes participantes no escopo geográfico correto (País/Confederação), gerando o campeonato com seus participantes e preenchendo a tabela de classificação (jogos, vitórias, empates, derrotas, gols pró, gols contra, saldo de gols e pontos), além de permitir que o jogo ao vivo atualize a tabela em tempo real.

**Architecture:**
1. `windows-feeder/competition-reader.js`: Script executado na página da classificação do Flashscore para extrair nome da competição, país/organizador, logo, seções/grupos, dados de cada clube participante (nome, id externo, link, escudo) e linha completa da classificação (pos, j, v, e, d, gp, gc, sg, p, zonas).
2. `windows-feeder/competition-importer.js` & `server.js`: Controlador CDP headless para carregar a página e endpoint `POST /api/catalog/flashscore-competition-preview` com sanitização e integração com o catálogo.
3. `public/js/catalog-apply.js` & `public/js/catalog.js`: Lógica de integração que cria/atualiza os clubes participantes associando-os ao escopo geográfico correto do país (PES scope), vincula os participantes à competição e repassa os dados para a tabela.
4. `public/control.html` & `public/js/catalog-standings.js`: Interface no painel com campo de URL do Flashscore, botão de importação, feedback em tempo real e preenchimento automático de todos os campos e linhas da tabela.
5. `public/js/standings.js`: Suporte a tabela em tempo real (tabela dinâmica que calcula interferência do placar do jogo ao vivo na pontuação e saldo de gols).
6. `test/competition-import-chrome.test.js`: Validação E2E completa no Google Chrome via CDP com captura de telas.

**Tech Stack:** Node.js, Chrome DevTools Protocol (CDP), JavaScript moderno (ES6+), HTML5/CSS3.

**Spec:** Baseado na demanda do usuário e no escopo geográfico PES:
- **Link do Flashscore**: Aceita URLs de classificação (`/futebol/<pais>/<campeonato>/classificacao/` ou correlatas).
- **Cadastro Automático de Clubes**: Cria os clubes no banco com escudo, sigla, id externo do Flashscore e vinculação ao país da competição (sem duplicação de clubes já existentes).
- **Preenchimento de Tabela**: Popula `standings[groupId]` com `{ teamId, w, d, l, gf, ga }` para todos os clubes.
- **Tabela ao Vivo no Jogo**: O jogo em andamento pode atualizar a pontuação e saldo de gols dos times na tabela da competição.

---

## Global Constraints
- Nomenclatura estrita: usar sempre "jogo" e "cena" (nunca "partida" ou "visual").
- Integridade total: não quebrar os testes existentes (`catalog-scope-pes.test.js`, `model3-controller.test.js`, `server.test.js`).
- Não interromper o processo em segundo plano do alimentador nem corromper dados de `data/`.
- Preservar padrões idiomáticos e comentários do código-fonte.

---

## Review Focus
1. **Página de tabela única (ex.: Brasileirão, La Liga)**: Deve ler todas as 20 linhas e registrar os 20 clubes com suas estatísticas completas.
2. **Página com múltiplos grupos (ex.: Libertadores, Champions League)**: Deve ler os grupos separadamente (Grupo A, B, etc.) preservando a chave de cada grupo.
3. **Clube já cadastrado no banco**: Se o clube já existir no catálogo (por nome ou externalId do Flashscore), deve reutilizar o mesmo `teamId` para não duplicar, atualizando escudo se faltar.
4. **Resolução de País no Escopo PES**: Associar a competição e os novos clubes ao país correspondente do catálogo (ex.: "Brasil" -> `country_bra`), permitindo que esses clubes também participem de copas continentais (Libertadores/CONMEBOL).
5. **Atualização em Tempo Real durante o jogo**: O jogo em andamento altera o saldo de gols e pontos na classificação sem corromper a base gravada da tabela.

---

## Tasks

### Tarefa 1: Script de Leitura de Classificação no Flashscore (`windows-feeder/competition-reader.js`)
**Files:**
- Create: `windows-feeder/competition-reader.js`
- Test: `test/competition-reader.test.js`

- [ ] **Passo 1.1: Escrever teste de unidade com fixtures de DOM do Flashscore**
  - Fixture com tabela única (Brasileirão: 20 times com pos, time, j, v, e, d, gp:gc, sg, pts e classes de Libertadores/Z-4).
  - Fixture com grupos (Fase de grupos com Grupo A e Grupo B).
  - Validar extração correta de: nome do torneio, país, logo, grupos, times (nome, externalId, link, escudo) e linhas da tabela.
- [ ] **Passo 1.2: Rodar o teste e verificar falha inicial**
- [ ] **Passo 1.3: Implementar `windows-feeder/competition-reader.js`**
  - Implementar `window.PlacarStudioCompetitionReader()` navegando pelo DOM moderno do Flashscore (`.ui-table`, `.tableWrapper`, `.heading__title`, etc.).
- [ ] **Passo 1.4: Rodar o teste e verificar aprovação**

---

### Tarefa 2: Importador Headless e Integração no Servidor (`windows-feeder/competition-importer.js` e `server.js`)
**Files:**
- Create: `windows-feeder/competition-importer.js`
- Modify: `server.js`
- Test: `test/server-competition-import.test.js`

- [ ] **Passo 2.1: Criar `competition-importer.js`**
  - Usar CDP headless (Edge ou Chrome via `findEdgeExecutable`) para navegar na URL da classificação, aguardar a tabela carregar e chamar `window.PlacarStudioCompetitionReader()`.
- [ ] **Passo 2.2: Adicionar rota `POST /api/catalog/flashscore-competition-preview` no `server.js`**
  - Validar e normalizar URL da competição no Flashscore.
  - Executar `runCompetitionImporter(url)` e retornar dados estruturados sanitizados.
- [ ] **Passo 2.3: Escrever testes de integração no servidor em `test/server-competition-import.test.js`**
  - Testar normalização de URLs válidas e rejeição de URLs inválidas.
  - Testar sanitização do payload de competição importada.
- [ ] **Passo 2.4: Rodar testes e verificar aprovação**

---

### Tarefa 3: Integração com o Catálogo e Escopo Geográfico PES (`public/js/catalog-apply.js` e `public/js/catalog.js`)
**Files:**
- Modify: `public/js/catalog-apply.js`
- Modify: `public/js/catalog.js`
- Test: `test/catalog-competition-import.test.js`

- [ ] **Passo 3.1: Escrever testes unitários em `test/catalog-competition-import.test.js`**
  - Importar dados de competição no catálogo:
    - Garante que times inéditos são criados em `catalog.teams` com `countryId` correto e escudo.
    - Garante que times já existentes no catálogo são reaproveitados (sem duplicação).
    - Garante que a competição tem seus `participantIds` preenchidos com os IDs dos times.
    - Garante que `standings` é populado com as linhas `{ teamId, w, d, l, gf, ga }`.
- [ ] **Passo 3.2: Implementar função `applyCompetitionImport(catalog, importedData)` em `public/js/catalog-apply.js`**
  - Mapear país do Flashscore para o ID do país no catálogo.
  - Inserir/mesclar clubes preservando integridade de jogadores existentes.
- [ ] **Passo 3.3: Rodar testes e verificar aprovação**

---

### Tarefa 4: Interface de Importação no Painel de Controle (`public/control.html` e `public/js/catalog.js`)
**Files:**
- Modify: `public/control.html`
- Modify: `public/js/catalog.js`
- Modify: `public/js/catalog-standings.js`

- [ ] **Passo 4.1: Adicionar barra de importação Flashscore no editor de Competições em `public/control.html`**
  - Campo `<input type="url" id="catalogCompetitionFlashscoreUrl" placeholder="Cole o link da tabela no Flashscore (ex: .../classificacao/)">`
  - Botão `<button type="button" id="catalogCompetitionFlashscoreImport" class="btn primary">Importar do Flashscore</button>`
  - Container de status e progresso.
- [ ] **Passo 4.2: Conectar o evento no `catalog.js`**
  - Chamar `/api/catalog/flashscore-competition-preview`, aplicar no catálogo e atualizar os campos do editor, participantes elegíveis e a tabela de classificação.
- [ ] **Passo 4.3: Atualizar `catalog-standings.js` para recarregar com as linhas importadas de imediato**

---

### Tarefa 5: Atualização da Tabela em Tempo Real pelo Jogo Ativo (`public/js/standings.js`)
**Files:**
- Modify: `public/js/standings.js`
- Test: `test/standings-live-game.test.js`

- [ ] **Passo 5.1: Escrever teste de unidade em `test/standings-live-game.test.js`**
  - Jogo ao vivo entre Time A e Time B da competição (ex.: Time A 2 x 1 Time B):
    - Time A ganha +3 pontos, +1 vitória, +1 saldo de gols, +2 GP, +1 GC.
    - Time B ganha 0 pontos, +1 derrota, -1 saldo de gols, +1 GP, +2 GC.
    - As posições na tabela se reordenam dinamicamente pelos critérios de desempate.
- [ ] **Passo 5.2: Implementar `liveStandingsTable(competitionData, catalog, liveMatch, groupId)` em `public/js/standings.js`**
- [ ] **Passo 5.3: Rodar testes e verificar aprovação**

---

### Tarefa 6: Validação E2E Visual no Google Chrome via CDP
**Files:**
- Create: `test/competition-import-chrome.test.js`

- [ ] **Passo 6.1: Criar cenário de teste E2E com Google Chrome CDP**
  - Inicia servidor e Chrome headless.
  - Carrega painel de controle na aba de Competições.
  - Executa a importação de uma tabela completa de campeonato pelo link do Flashscore.
  - Verifica que os 20 clubes aparecem cadastrados, vinculados ao Brasil, e a tabela é renderizada com todos os pontos e saldo.
  - Captura screenshot no Chrome comprovando o sucesso e salva em `chrome-competition-import-flashscore.png`.
- [ ] **Passo 6.2: Executar teste e validar captura**
- [ ] **Passo 6.3: Executar `npm run check` e suíte completa de regressão**
- [ ] **Passo 6.4: Gerar relatório técnico no artefato e apresentar ao usuário**
