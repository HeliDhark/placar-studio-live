# Tabelas — Parte A: classificação

Data: 2026-10-17. Planejamento geral em `docs/superpowers/roadmap-modelo-3.md`.

## Objetivo

Classificação de qualquer competição do Banco esportivo (liga simples, liga com mais de 20 clubes, grupos), com as
telas do pacote (mini tabela e tabela completa), recortes escolhidos ao vivo e classificação ao vivo com a rodada.

## Decisões do usuário

- A tabela fica dentro de cada competição do Banco; "salvar e reusar" é a própria competição.
- Formato a partir de modelos prontos e editáveis (Brasileirão, Champions, Libertadores com grupos, Liga simples) ou
  "Em branco".
- Entrada por time: V, E, D, GP, GC; P, J e SG calculados; ordem automática pelos critérios; empate total → ordem
  manual guardada.
- Telas de 10 linhas (mini) e 20 linhas (completa), com páginas acima disso; mais linhas por página: depois.
- O placar fica durante a mini e sai/volta na completa.
- Recortes: qualquer competição; página; primeiros N; times do jogo; times escolhidos; grupo.
- Classificação ao vivo: oficial + jogos da rodada ao vivo/encerrados; setas ▲▼; "Fechar rodada".
- IDs nas plataformas (Flashscore, SofaScore, 365Scores…) em times e competições.

## Dados (Banco)

Competição ganha:
- `format = { template, points: { win: 3, draw: 1 }, tiebreakers: ['wins','goalDiff','goalsFor','fewerAgainst',
  'fewerLosses'] (subconjunto ordenado; pontos sempre primeiro), zones: [{ name, from, to, color }], groups: [{ id,
  name }] (vazio = liga única) }`.
- `standings = { [groupId | 'main']: [{ teamId, w, d, l, gf, ga }] }` e `manualOrder = { [groupId|'main']: [teamId…] }`.
- `round = { games: [{ id, homeId, awayId, homeScore, awayScore, status: 'pending'|'live'|'finished', fromBroadcast }] }`.
- `externalIds = { flashscore, sofascore, scores365 }` (texto até 100) em competições e times; o `externalId` do
  Flashscore já existente nos times passa para `externalIds.flashscore`.

Modelos (iniciais, editáveis):
- Brasileirão: 20 clubes, 3/1, Vitórias, Saldo, Gols marcados; faixas 1–4 Libertadores `#17bc4b`, 5–6
  Pré-Libertadores `#1cbd8f`, 7–12 Sul-Americana `#0c70b3`, 17–20 Rebaixamento `#b6001b`.
- Champions (liga): 36 clubes, 3/1, Saldo, Gols marcados; 1–8 Oitavas `#17bc4b`, 9–24 Playoffs `#0c70b3`,
  25–36 Eliminados `#b6001b`.
- Libertadores (grupos): 8 grupos de 4, 3/1, Saldo, Gols marcados; 1–2 Oitavas `#17bc4b`, 3 Sul-Americana `#0c70b3`.
- Liga simples: 3/1, Vitórias, Saldo, Gols marcados; sem faixas. Em branco: só pontos.

## Regras (puras, testáveis)

- `standingsTable(competition, groupId, round?)` → linhas ordenadas `{ teamId, position, p, j, w, d, l, gf, ga, sg,
  zone, delta }`: P = w·win + d·draw; J = w+d+l; SG = gf−ga; ordena por P e pelos critérios na ordem; empate total →
  `manualOrder`, depois nome. Com `round`, soma os jogos `live`/`finished` antes de ordenar e `delta` = posição
  oficial − posição ao vivo.
- `tableSlice(rows, { mode: 'page'|'top'|'match'|'teams', page, size, top, teamIds })`.
- `closeRound(competition, groupId)` → soma os jogos encerrados à tabela oficial e limpa a rodada.

## Telas (pacote)

- Mini (`Mini tabela de classificação (de 1 a 10)`): até 10 linhas (posição na cor da faixa, sigla, P, J), título
  com o nome da competição (e "· GRUPO A", "· AO VIVO"). Linhas não usadas somem (a tabela fica mais curta).
- Completa (`Tabela (Campeonato + PNG)`): até 20 linhas (posição na cor, nome, P, J, V, SG, GP).
- Setas ▲▼ ao lado da posição no modo ao vivo (desenho próprio no estilo do pacote).

## Ao vivo (painel)

Cartão "Tabelas": competição (padrão a do jogo), grupo, Mini/Completa, recorte (Página / Primeiros N / Times do jogo
/ Escolher times / Todas em sequência), "Classificação ao vivo", Tempo (s) / Fixa / Retirar. Jogos da rodada: o da
transmissão entra sozinho (times e placar do placar); outros com times, placar (+/−) e situação; "Mostrar quando mudar
de posição" (opcional); "Fechar rodada".

## Entregas

- **A1** — dados e regras (formato, modelos, tabela oficial, desempate, faixas, grupos, IDs nas plataformas) e
  editor no Banco (Formato e Classificação da competição; IDs em times e competições).
- **A2** — mini e completa no Modelo 3 com os recortes e o cartão "Tabelas" (sem a parte ao vivo).
- **A3** — jogos da rodada, classificação ao vivo com ▲▼, aviso automático e "Fechar rodada".

Cada entrega: testes, conferência com imagens, LEIA-ME, versão (1.0.38, 1.0.39, 1.0.40) e merge com OK do usuário.
