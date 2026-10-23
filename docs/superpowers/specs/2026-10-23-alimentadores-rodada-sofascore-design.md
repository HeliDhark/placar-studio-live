# Alimentadores — Entrega 1: outros jogos da rodada pelo SofaScore — design

Data: 2026-10-23. Branch: `alimentadores-partida`. Versão: 1.0.46.

## Objetivo

A classificação ao vivo anda sozinha: o alimentador do SofaScore lê os placares de todos os jogos da rodada da
competição do jogo da transmissão e eles entram na lista "Jogos da rodada" do cartão Tabelas, sem digitação.

## Decisões do usuário

- Fonte: SofaScore (o Flashscore fica como possível reserva no futuro). 365Scores fora do plano.
- Divisão: Entrega 1 = outros jogos da rodada; Entrega 2 = tabela oficial atualizada sozinha; Entrega 3 = copa
  automática. O casamento por IDs das plataformas entra nas três.
- Time de outro jogo que não está no Banco: o jogo aparece com aviso e fica fora da tabela; um botão cadastra os
  times que faltam (opção A).

## 1. Leitura (alimentador do Windows, `windows-feeder/sofascore-reader.js`)

- Do evento do jogo da transmissão: `tournament.uniqueTournament.id`, `season.id`, `roundInfo.round`.
- A cada 30 s (no mesmo cache que já busca evento/lances/estatísticas), busca
  `/api/v1/unique-tournament/{torneio}/season/{temporada}/events/round/{rodada}` (mesmo jeito de buscar dos outros
  pedidos: endereço da página e, se falhar, `api.sofascore.com`).
- O pacote enviado ganha:
  `roundFeed = { tournamentId, seasonId, round, games: [{ eventId, status: 'pending'|'live'|'finished',
  homeExternalId, awayExternalId, homeName, awayName, homeAbbr, awayAbbr, homeColors, awayColors,
  homeScore, awayScore, minute }] }`.
  Situação: `notstarted` → `pending`, `inprogress` → `live`, `finished` → `finished`; adiado/cancelado/abandonado
  ficam de fora. O jogo da transmissão também vem na lista (o servidor o ignora, porque ele já entra pelo placar).
- Sem rodada no evento (amistoso, fase sem número): `roundFeed` não é enviado.

## 2. Servidor (`server.js` + regras puras novas em `public/js/round-feed.js`)

- `public/js/round-feed.js` (`window.PlacarRoundFeed` e `module.exports`, como o leitor do SofaScore):
  - `matchFeedTeam(catalog, side) -> { teamId, learned: boolean } | null`: primeiro pelo ID do SofaScore
    (`externalIds.sofascore`), depois pelo nome (nome único no Banco, sem acento/maiúsculas). Reconhecido pelo
    nome → `learned: true` (o ID do SofaScore deve ser gravado no time).
  - `buildRoundFeed(catalog, competition, feed, broadcastPair) -> { games, unknownTeams, learnedIds }`:
    `games` com `homeId`/`awayId` quando os dois são reconhecidos (senão vazios + `unknown: true`), `groupId` pelo
    grupo onde estão os dois times na tabela (ou `main`), sem o par do jogo da transmissão; `unknownTeams` sem
    repetição (dados para o cadastro); `learnedIds = [{ teamId, sofascore }]`.
- Competição do Banco: a que tiver `externalIds.sofascore` igual ao torneio; se nenhuma tiver, a competição ligada
  ao jogo (`match.catalogCompetitionId`), e o ID do torneio é gravado nela. Sem competição: nada é aplicado.
- Estado: `visual.liveRounds[competitionId].feed = { enabled, source: 'sofascore', tournamentId, seasonId, round,
  updatedAt, games, unknownTeams }`. `enabled` começa ligado; desligado, o servidor não substitui os jogos.
  Os jogos digitados à mão (`games`) e `closedGameId` continuam como estão.
- IDs aprendidos são gravados no Banco (`catalog.teams[].externalIds.sofascore`), só se o time ainda não tiver um.
- Normalização: `feed` com limites (até 40 jogos, textos curtos, números 0–99, situação válida).

## 3. Classificação ao vivo (`public/js/standings.js`)

- `liveRound(competition, games, game, closedGameId, feed)`: junta jogos digitados + jogos do alimentador
  reconhecidos (`!unknown`, `feed.enabled`) + jogo da transmissão. Mesmo par: transmissão > alimentador > digitado.
- `tableSnapshot` e o aviso automático usam essa rodada (setas ▲▼ e "mudou de posição" funcionam com os jogos
  do alimentador). "Fechar rodada" leva também os jogos do alimentador encerrados (a atualização automática da
  tabela oficial é a Entrega 2).

## 4. Painel (cartão Tabelas, `public/js/live.js`, `public/control.html`)

- Chave "Jogos da rodada pelo SofaScore" (liga/desliga `feed.enabled` da competição escolhida); aparece quando há
  `feed` para ela, com "Rodada N · atualizado há X s".
- Na lista "Jogos da rodada", os jogos do alimentador aparecem marcados "SofaScore", só leitura (placar, situação e
  minuto); os com time fora do Banco mostram "time não está no Banco".
- Botão "Cadastrar os times que faltam" (só quando há `unknownTeams`): cria os times (nome, sigla, escudo, cores,
  `externalIds.sofascore`) com a detecção de conflito já existente (`findTeamMatch`), marca-os como participantes
  da competição e salva o Banco; na leitura seguinte os jogos passam a entrar na tabela.

## Testes

Fixture real de rodada do SofaScore; leitor (montagem do `roundFeed`, situações, sem rodada); `round-feed.js`
(ID, nome, nome repetido não reconhece, aprendizado, grupos, sem o par da transmissão, desconhecidos sem
repetição); servidor (competição por ID e pela ligada ao jogo, grava IDs, `enabled` desligado preserva, normalização);
`liveRound` (prioridade dos pares, desconhecidos fora, feed desligado); painel (cadastro dos times que faltam).

## Fora do escopo

Tabela oficial automática (Entrega 2), copa automática (Entrega 3), Flashscore como reserva, 365Scores.
