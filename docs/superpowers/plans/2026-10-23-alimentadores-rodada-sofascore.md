# Alimentadores — Entrega 1 (outros jogos da rodada pelo SofaScore) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, como nas outras partes). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Os placares de todos os jogos da rodada vêm do SofaScore e entram sozinhos na classificação ao vivo.

**Architecture:** O leitor do SofaScore busca a rodada do jogo e manda `roundFeed`; regras puras novas em `public/js/round-feed.js` reconhecem os times no Banco; o servidor guarda em `visual.liveRounds[competição].feed`; `standings.liveRound` junta esses jogos; o cartão Tabelas mostra a lista, a chave e o cadastro dos times que faltam.

**Tech Stack:** JS sem dependências, `node:test` + `vm`.

**Spec:** `docs/superpowers/specs/2026-10-23-alimentadores-rodada-sofascore-design.md`

## Global Constraints

- Endpoint: `/api/v1/unique-tournament/{torneio}/season/{temporada}/events/round/{rodada}`, buscado a cada 30 s.
- Situação: `notstarted` → `pending`, `inprogress` → `live`, `finished` → `finished`; outras situações ficam de fora.
- Reconhecimento: ID do SofaScore e depois nome único (sem acento/maiúsculas); pelo nome → ID aprendido (gravado só se o time não tiver).
- Prioridade do mesmo par: transmissão > alimentador > digitado.
- Versão 1.0.46. Bateria: `./runtime/node.exe --test --test-concurrency=1 --test-timeout=60000 test/*.test.js`.

## Review Focus

- Dois times com o mesmo nome no Banco: não reconhece pelo nome (teste em `matchFeedTeam`, Task 2).
- Competição sem ID do SofaScore e jogo sem competição ligada: nada é aplicado e nada quebra (teste no servidor, Task 3).
- Operador desligou a chave: leituras novas não trocam a lista (teste no servidor, Task 3).
- Jogo da transmissão na lista do SofaScore: não aparece duas vezes (teste em `buildRoundFeed`, Task 2).
- Rodada sem número (amistoso): o leitor não manda `roundFeed` (teste no leitor, Task 1).

---

### Task 1: Leitor busca a rodada (`windows-feeder/sofascore-reader.js`)

- Fixture real: `test/fixtures/sofascore-round-laliga.json` (LaLiga 26/27, rodada 10, já criada).
- Exportar `extractRoundFeed(event, roundEvents) -> roundFeed | null` (puro) e chamar no leitor com o cache: `liveDataCache.round` buscado quando há torneio/temporada/rodada e passou 30 s (`lastRoundAt`).
- [ ] Teste `test/sofascore-round-feed.test.js`: com a fixture → `tournamentId 8`, `seasonId 97268`, `round 10`, 10 jogos; Alavés `finished` 1 × 1 com `homeExternalId '...'`; um `notstarted` vira `pending` com placar 0 × 0; status `postponed` sai; evento sem `roundInfo.round` → `null`; no navegador (vm com fetch falso) o pacote traz `roundFeed` e a rodada é buscada no máximo a cada 30 s.
- [ ] Ver falhar → implementar → ver passar → commit `feat(sofascore): leitor busca os jogos da rodada`.

### Task 2: Regras puras (`public/js/round-feed.js`)

- `matchFeedTeam(catalog, { externalId, name }) -> { teamId, learned } | null`; `buildRoundFeed(catalog, competition, feed, broadcastPair) -> { games, unknownTeams, learnedIds }` (ver spec, seção 2). `module.exports` + `window.PlacarRoundFeed`; incluir no `check` do `package.json`.
- [ ] Teste `test/round-feed.test.js`: por ID; por nome com `learned: true`; nome repetido no Banco → `null`; `groupId` pelo grupo da tabela; par da transmissão fora; desconhecidos sem repetição com nome, sigla, cores e ID; `learnedIds` só para times sem ID.
- [ ] Ver falhar → implementar → ver passar → commit `feat(alimentadores): reconhecimento dos times da rodada`.

### Task 3: Servidor e classificação ao vivo

- `server.js`: `applyRoundFeed(game, payload)` chamado em `applySofaScore` (competição pelo ID do torneio ou ligada ao jogo, grava o ID do torneio; respeita `feed.enabled`; grava IDs aprendidos); normalização de `liveRounds[cid].feed`; exportar `applyRoundFeed`.
- `public/js/standings.js`: `liveRound(competition, games, game, closedGameId, feed)` e `tableSnapshot` passando `live.feed`; `closeRound` leva os encerrados do alimentador.
- [ ] Testes em `test/round-feed.test.js`: servidor (por ID, pela competição ligada com gravação do ID, sem competição não aplica, chave desligada preserva, IDs aprendidos gravados, normalização corta inválidos); `liveRound` (prioridade dos pares, desconhecidos fora, feed desligado fora).
- [ ] Ver falhar → implementar → ver passar → commit `feat(alimentadores): jogos da rodada do SofaScore na classificação ao vivo`.

### Task 4: Painel, versão 1.0.46 e verificação

- `public/control.html`/`public/js/live.js`: chave "Jogos da rodada pelo SofaScore" + "Rodada N · atualizado há X s"; jogos do alimentador na lista (marcados "SofaScore", só leitura; aviso "time não está no Banco"); botão "Cadastrar os times que faltam" (cria os times com `findTeamMatch` para não duplicar, `externalIds.sofascore`, participantes da competição).
- `public/js/catalog-apply.js`: `teamsFromRoundFeed(catalog, competitionId, unknownTeams) -> catalog`.
- Versão 1.0.46 (package.json, `?v=`, LEIA-ME).
- [ ] Teste em `test/round-feed.test.js` para `teamsFromRoundFeed` (cria, não duplica, liga à competição) e teste do HTML (ids `tableFeedToggle`, `tableFeedRegister`).
- [ ] Bateria completa, verificação no navegador (servidor de teste 4599 com a fixture), imagens → commit `feat(alimentadores): cartão Tabelas com os jogos da rodada do SofaScore (v1.0.46)`.
