# Alimentadores — Entrega 2 (tabela oficial) Implementation Plan

**Goal:** a tabela do Banco atualizada sozinha pela classificação oficial do SofaScore, sem contar jogo duas vezes.
**Spec:** docs/superpowers/specs/2026-10-23-alimentadores-tabela-oficial-design.md
**Execução:** direta (inline), testes `node:test`; bateria `--test-concurrency=1 --test-timeout=60000`.

### Task 1: leitura (windows-feeder/sofascore-reader.js)
- `extractStandingsFeed(event, standingsJson)` → `{ tournamentId, seasonId, tables, rows: [{ position, externalId, name,
  abbr, colors, matches, wins, draws, losses, scoresFor, scoresAgainst }] }` (primeira tabela; `tables` = quantas) ou
  `null`.
- Busca a cada 120 s em `fetchLiveSofaScore` (`liveDataCache.standings`/`lastStandingsAt`); `payload.standingsFeed`.
- Teste: `test/sofascore-standings-feed.test.js` com `test/fixtures/sofascore-standings-brasileirao.json` (20 linhas,
  Flamengo 1º com 20/7/4 61:25, tables 1).

### Task 2: regras (public/js/round-feed.js, public/js/standings.js, server.js)
- `buildOfficialTable(catalog, feed)` → `{ rows: [{ teamId, w, d, l, gf, ga }], order, unknownTeams, learnedIds }`.
- `buildRoundFeed(catalog, competition, feed, previousGames = [])`: `homeBase`/`awayBase` como na spec.
- `liveRound(..., closedEventIds, official)`: com `official.enabled`, jogo do alimentador só se base conhecida e
  tabela ≤ base; transmissão ligada com a mesma regra pelo par.
- Servidor: `applyStandingsFeed(game, payload, target)` antes de `applyRoundFeed`; `normalizeLiveRounds` guarda
  `official`; `tableSnapshot`/`closeRoundNow` passam `official`.
- Testes em `test/round-feed.test.js`.

### Task 3: painel (control.html, live.js, live.css) + versão 1.0.48 + LEIA-ME
- Chave `#tableOfficialToggle` + `#tableOfficialInfo`; cadastro usa a união dos desconhecidos.
- Teste HTML em `test/server.test.js`; verificação no servidor 4599 com as fixtures; imagens.
