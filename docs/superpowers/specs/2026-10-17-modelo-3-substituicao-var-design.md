# Modelo 3 (TV) — Substituição e VAR

Data: 2026-10-17. Etapa 1 de 3 (depois: apresentação dos times; tabelas).

## Objetivo

- Substituição: GC do pacote ("Substituição - Pacote Gráfico Globo 2025.xml") por cima do placar fechado, com a
  escalação do jogo atualizada.
- VAR: checagem que fica no ar até a decisão e GC da decisão, incluindo as regras da IFAB válidas desde a Copa de
  2026 (escanteio marcado errado, segundo amarelo, erro de identidade).

Substituição e VAR são independentes: um plano por parte (primeiro a substituição).

## Decisões do usuário

- VAR no estilo do GC de cartão (o pacote não tem projeto de VAR), em duas etapas: checagem parada → decisão.
- Decisões mexem no placar nos casos claros; casos com jogador usam a mesma escolha de lado e jogador do Cartão.
- Substituição: até 5 pares montados de uma vez, tocados em sequência.
- Substituição atualiza a escalação do jogo; "Desfazer última" volta a última leva.

## Parte 1 — Substituição

### Painel (Ao vivo)

Linha "Substituição" abaixo de "Cartão": Casa/Visitante; até 5 pares (Sai = titulares atuais do lado; Entra =
reservas + elenco do Banco, como `scorerOptions`), botão "+ par" (até 5) e "×" por par; "Mostrar" (só com pares
completos e sem jogador repetido); "Desfazer última".

### Escalação do jogo

- Novo campo `lineups[side].subbedOff`: lista de jogadores (mesmo formato de `starters`, até 24).
- Novo campo `lineups[side].subLog`: pilha de levas (até 10), cada leva = lista de
  `{ slot, out, in, benchIndex }` (`benchIndex` = posição do jogador nos reservas, `-1` se veio do Banco).
- Trocar: `starters[slot]` recebe quem entra com a `position` de quem saiu; quem entra sai de `bench`; quem sai vai
  para o fim de `subbedOff`.
- Desfazer: aplica a última leva ao contrário (quem saiu volta à vaga, quem entrou volta aos reservas na posição
  antiga ou some se veio do Banco, sai de `subbedOff`).
- Regras puras em `public/js/control-rules.js`: `applySubstitutions(lineup, pairs) -> lineup` e
  `undoSubstitutions(lineup) -> lineup | null` (sem leva → `null`).
- Lado sincronizado com o Flashscore: a leitura seguinte pode reescrever a escalação (dito no LEIA-ME).

### Placar

- Pedido em `state.visual.subShow = { id, side, pairs: [{ outNumber, outName, outId, inNumber, inName, inId }] }`
  (até 5; a primeira leitura do overlay só anota o `id`).
- `overlay-model3.js`: `playSubstitution(side, pairs)` → um item por par na `goalQueue`; toca o projeto
  `substituicao` inteiro (7 465 ms) desenhando antes o placar fechado parado (como o cartão; relógio visível).
- Ligação: escudo (ou sigla), faixa `#ff11113b` → cores do time (degradê), texto ao lado do triângulo verde = quem
  entra, ao lado do vermelho = quem sai (`number name` em maiúsculas pt-BR, sem número só o nome, `fitWidth`).
- Faixa de estatística some durante o GC (se fixa, volta). Placar retirado/aberto/pênaltis/escalação: não toca.

## Parte 2 — VAR

### Painel (Ao vivo)

Linha "VAR": Casa/Visitante e jogador (lista do Cartão); "Checagem" | "Revisão no monitor"; motivos: POSSÍVEL GOL,
POSSÍVEL PÊNALTI, POSSÍVEL CARTÃO VERMELHO, SEGUNDO AMARELO, ERRO DE IDENTIDADE, ESCANTEIO, IMPEDIMENTO, campo livre;
decisões: GOL CONFIRMADO, GOL ANULADO, PÊNALTI MARCADO, PÊNALTI CANCELADO, CARTÃO VERMELHO, CARTÃO CANCELADO, ERRO
DE IDENTIDADE, ESCANTEIO CORRIGIDO, DECISÃO MANTIDA, campo livre; tipo de cartão (amarelo/vermelho/2º amarelo) para
CARTÃO CANCELADO e ERRO DE IDENTIDADE; "Retirar checagem".

### Visual

- Base: linha do tempo `cartaoAmarelo` (estrutura do GC de cartão). Faixa na cor neutra do pacote
  (`#11113B` → `#1D2964`, a original), cartãozinho escondido.
- Checagem: no lugar do escudo, a palavra "VAR" (branca); linha 1 "CHECAGEM DO VAR" ou "REVISÃO NO MONITOR"; linha 2 o
  motivo. Entra e fica parada no quadro de repouso até a decisão ou "Retirar checagem"; então toca a saída.
- Decisão: escudo do time escolhido (ou "VAR" sem time); linha 1 a decisão; linha 2 o jogador (`número nome`) quando
  houver, senão o nome do time. Toca inteira (~4,7 s).
- Checagem no ar segura a fila (gol, autor, cartão, substituição tocam depois).

### Efeitos no placar (regra pura `varDecisionPatch(game, decision) -> patch|null`)

| Decisão | Efeito |
|---|---|
| GOL ANULADO | gols do lado −1 (mín. 0) |
| CARTÃO VERMELHO | vermelhos +1 (máx. 9) e, depois do GC, GC de cartão vermelho do jogador |
| CARTÃO CANCELADO | tipo vermelho/2º amarelo → vermelhos −1 (mín. 0); amarelo → nada |
| ERRO DE IDENTIDADE | nada no placar; depois do GC, GC de cartão (tipo escolhido) do jogador certo |
| demais | nada |

Pedido em `state.visual.varShow = { id, phase: 'check'|'decision'|'clear', side, kind, motive, decision, cardType,
catalogPlayerId, number, name }`.

## Casos especiais

- Sem número: só o nome. Nome longo encolhe. Sem escudo: sigla.
- Recarregar o overlay não repete pedido antigo; a checagem em andamento volta parada se `phase` ainda for `check`.
- Trocar o jogo ou sair do Modelo 3 descarta a fila.

## Testes

- `applySubstitutions`/`undoSubstitutions`: vaga e posição, reserva removido, `subbedOff`, jogador do Banco,
  desfazer, sem leva → `null`, até 5 pares.
- `varDecisionPatch`: cada linha da tabela, limites 0 e 9.
- Servidor: `subShow`, `varShow`, `subbedOff`, `subLog` normalizados.
- Controlador: substituição na fila e por par; checagem parada segura a fila; decisão com cartão encadeado.
- Painel: linhas "Substituição" e "VAR".
- Conferência no navegador com imagens; LEIA-ME; versão 1.0.33 (Parte 1) e 1.0.34 (Parte 2); merge com OK do usuário.
