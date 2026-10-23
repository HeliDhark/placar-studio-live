# Plano de Implementação: Escopo Geográfico e Organizacional de Competições no Estilo PES

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar o escopo geográfico e organizacional de competições no modelo clássico do PES (Pro Evolution Soccer), permitindo que torneios nacionais (ex.: Brasileirão, La Liga) filtrem diretamente os clubes do país, e torneios continentais (ex.: Libertadores, Champions League) reúnam automaticamente todos os clubes dos países da confederação/continente correspondente, sem duplicação de cadastros de times.

**Architecture:**
1. `public/js/catalog-apply.js`: Funções puras de escopo (`eligibleTeamsForCompetition`, `countriesInScope`, `teamsInConfederationScope`). Resolução inteligente por Continente + Confederação + País.
2. `public/js/catalog.js`: Suporte a organizador do tipo `country` (País direto como organizador de torneio nacional), além de `organization` (Confederação continental / Mundial) e `federation`. Resolução de elegibilidade com herança continental automática (América do Sul -> CONMEBOL -> Brasil/Argentina -> clubes; Europa -> UEFA -> Espanha/Inglaterra -> clubes).
3. `public/control.html`: Opção "País (torneio nacional)" no seletor de organizador da competição (`#catalogCompetitionOrganizerType`).
4. `test/catalog-scope-pes.test.js`: Bateria de testes automatizados e validação visual no Google Chrome via CDP.

**Tech Stack:** JavaScript (ES6+), DOM API, Node.js Test Runner, Chrome DevTools Protocol (CDP).

**Spec:** Baseado na árvore de competições do PES/eFootball:
- **Mundial (FIFA)**: Todos os clubes / seleções do mundo.
- **Continental (CONMEBOL / UEFA)**: Clubes de todos os países do continente da confederação.
- **Nacional (Brasil / Espanha)**: Clubes pertencentes àquele país.
- **Reaproveitamento Total**: O mesmo time (ex.: Fluminense ou Real Madrid) participa da liga nacional e da copa continental correspondente.

---

## Global Constraints
- Nomenclatura estrita: usar sempre "jogo" e "cena" (nunca "partida" ou "visual").
- Integridade total: não quebrar os 44+ testes já existentes.
- Não interromper o alimentador em segundo plano (`task-870`) nem corromper `data/state.json`.

---

## Tasks

### Tarefa 1: Lógica Pura de Resolução de Escopo Geográfico em `catalog-apply.js`
- [x] Escrever testes de unidade em `test/catalog-scope-pes.test.js`:
  - Competição nacional organizada por País (Brasil) lista clubes brasileiros (Fluminense, Flamengo, Santos).
  - Competição continental organizada por Confederação (CONMEBOL, América do Sul) lista clubes de todos os países sul-americanos (Brasil + Argentina: Fluminense, Flamengo, Boca, Peñarol).
  - Clubes europeus (Real Madrid, Arsenal) NÃO aparecem como elegíveis na CONMEBOL/Libertadores.
  - Competição continental da UEFA lista clubes de Espanha e Inglaterra, mas não sul-americanos.
- [x] Implementar a resolução de escopo em `catalog-apply.js` (`eligibleTeamsForScope`).
- [x] Rodar `.\runtime\node.exe --test test/catalog-scope-pes.test.js` e verificar aprovação.

### Tarefa 2: Interface de Competições no Painel de Controle (`control.html` e `catalog.js`)
- [x] Adicionar no `<select id="catalogCompetitionOrganizerType">` a opção:
  - `<option value="country">País (torneio nacional)</option>`
- [x] Atualizar `organizerItems(type)` em `catalog.js`:
  - Se `country`: retorna `catalog().countries`.
  - Se `organization`: retorna `catalog().organizations`.
  - Se `federation`: retorna `catalog().federations`.
- [x] Atualizar `eligibleTeams` em `catalog.js` para usar a resolução de escopo com herança continental e nacional.
- [x] Atualizar o salvamento de competições (`save('competitions')`) e validação de `server.js` para suportar `organizerType === 'country'`.

### Tarefa 3: Bateria de Testes Automatizados no Google Chrome via CDP
- [x] Criar cenário E2E em `test/catalog-scope-pes.test.js`:
  - Carrega a estrutura completa do PES (América do Sul: CONMEBOL, Brasil, Argentina; Europa: UEFA, Espanha, Inglaterra).
  - Abre o Google Chrome no painel de Competições.
  - Seleciona a Copa Libertadores (CONMEBOL) e valida que Fluminense, Santos e Boca aparecem em "Participantes elegíveis".
  - Seleciona o Brasileirão (País: Brasil) e valida que apenas clubes brasileiros aparecem como elegíveis.
  - Captura screenshot no Google Chrome comprovando o escopo perfeito.
- [x] Executar suíte completa (`npm run check` e `node --test`).
- [x] Gerar relatório técnico com imagem capturada no Chrome e apresentar ao usuário.
