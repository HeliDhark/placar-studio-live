# Duração do tempo e da prorrogação por jogo — design

Data: 2026-11-01 · Versão alvo: 1.0.79 · Branch: `tempo-partida`

## Pedido do usuário

Jogos com menos de 45 minutos por tempo: poder editar a duração da partida. Escolhas (recomendado aceito):
duração do tempo **e** da prorrogação configuráveis, qualquer número inteiro de **1 a 60** minutos, sem botões rápidos.
O usuário autorizou todas as etapas (spec, execução e merge com o programa fechado).

## Dados

Por jogo, em `match`: `halfMinutes` (padrão 45) e `extraMinutes` (padrão 15), inteiros 1–60; vazio ou inválido volta
ao padrão. Normalizados no servidor em `normalizeMatchTimes`.

## Regra única (common.js)

`matchDurations(match)` → `{ half, extra }` em segundos. Dela saem:
- começo de cada tempo: 1º = 0, 2º = H, 1ª prorrogação = 2H, 2ª prorrogação = 2H+E;
- fim regulamentar: 1º = H, 2º = 2H, 1ª prorrogação = 2H+E, 2ª prorrogação = 2H+2E.

Com H = 45 min e E = 15 min tudo fica exatamente como hoje.

## Onde troca os números fixos

- `displayClockSeconds(period, clock, now, durations)`: o 4º argumento (padrão 45/15) substitui 45/90/105/120/15.
  Quem chama passa `matchDurations(match)` (painel, Modelo TV, Linha, Geométrico).
- `model3Clock`: o acréscimo começa no fim do tempo do jogo (o relógio para em H:00, 2H:00…).
- `control-rules`: `periodStepPatch` (mínimos do intervalo e do fim de jogo) e `clockInputSeconds` ("Definir" no
  modo por tempo soma o começo do tempo do jogo).
- `server.js`: leitura do SofaScore (`normalizePeriod` para separar 1ª/2ª prorrogação, limites do acréscimo e mínimos
  do intervalo e do fim de jogo) com a duração do jogo.

## Painel

Preparar jogo, junto de Rodada/Estádio/Cidade: "Duração do tempo (min)" (`match.halfMinutes`, 1–60, 45) e
"Duração da prorrogação (min)" (`match.extraMinutes`, 1–60, 15).

## Testes

1. Servidor: padrão 45/15; limites 1–60; inválido volta ao padrão.
2. Relógio com 20/5: 2º tempo no modo por tempo começa em 00:00 depois de 20:00; intervalo mostra 20:00; fim mostra
   o tempo real com mínimo 40:00 (ou 50:00 depois da prorrogação); acréscimo do Modelo TV começa em 20:00 e 40:00.
3. Painel: intervalo e fim de jogo com os mínimos novos; "Definir" no 2º tempo soma 20:00.
4. Com o padrão, os testes atuais (45/15) continuam passando sem mudança.
