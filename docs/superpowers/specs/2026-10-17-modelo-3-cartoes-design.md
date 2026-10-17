# Modelo 3 (TV) — GC de cartão (amarelo, vermelho, segundo amarelo)

Data: 2026-10-17.

## Objetivo

Mostrar no Modelo 3 o GC de cartão do pacote (escudo, faixa na cor do time, cartãozinho, "00 NOME", "CARTÃO
AMARELO"/"CARTÃO VERMELHO" e foto do jogador), em três tipos: amarelo, vermelho e segundo amarelo.

## Decisões do usuário

- Segundo amarelo: projeto do vermelho com o texto "SEGUNDO AMARELO" e o cartãozinho mostrando amarelo e vermelho
  lado a lado.
- Vermelho e segundo amarelo somam sozinhos 1 ao cartão vermelho do time no placar.
- O GC passa por cima do placar fechado (como uma cortina); o relógio continua visível; nada sai nem entra de novo.
- Abordagem: projetos do pacote no motor do Modelo 3.

## Comportamento

- Ao vivo: linha "Cartão" abaixo de "Autor do gol": Casa/Visitante, lista de jogadores (a do Autor do gol:
  escalação + Banco), botões Amarelo, Vermelho, 2º amarelo (desligados sem jogador escolhido).
- O GC toca 4,7 s por cima do placar fechado parado e some; o placar fica como estava. Vermelho/2º amarelo: o
  cartão vermelho do placar é somado; a animação de cartão do placar toca quando o GC termina.
- Fila única com gol e autor do gol (o cartão espera o que estiver tocando; vários cartões em sequência).
- Faixa de estatística: some durante o cartão; se fixa, volta depois.
- Placar aberto, pênaltis, escalação ou placar retirado: o GC não toca (o cartão vermelho do placar é somado assim
  mesmo no vermelho/2º amarelo).

## Projeto do pacote (medido)

- `Cartão Amarelo - Pacote Gráfico Globo 2025.xml` (`cartaoAmarelo`) e `Cartão Vermelho - Pacote Gráfico Globo
  2025.xml` (`cartaoVermelho`): 4 699 ms, mesma estrutura.
- Camadas: `Escudo` (imagem, desliza 612→128), `Retângulo 1` (faixa `#ff11113b`), `Retângulo 2` (cartão: barra larga
  que encolhe até o cartãozinho ~1 616 ms), textos `"00 NOME"` e `"CARTÃO AMARELO"`/`"CARTÃO VERMELHO"`,
  `Foto do jogador` (imagem) com `Retângulo 3` de recorte.

## Arquitetura

- `scripts/alight-para-timeline.js`: `cartaoAmarelo`, `cartaoVermelho`.
- `state.visual.cardShow = { id, side, type: 'yellow'|'red'|'secondYellow', catalogPlayerId, number, name }`
  (servidor normaliza como `scorerShow`; tipo inválido → `yellow`).
- `public/js/control-rules.js` (puro): `cardRedCardsPatch(team, type) -> number|null` — novo total de cartões
  vermelhos (atual + 1, máx. 9) no vermelho/2º amarelo; `null` no amarelo.
- `public/js/common.js` (puro): `CARD_LABELS = { yellow: 'CARTÃO AMARELO', red: 'CARTÃO VERMELHO', secondYellow:
  'SEGUNDO AMARELO' }`.
- `public/js/overlay-model3.js`: `playCard(side, card)` na fila (`goalQueue`); toca `cartaoAmarelo` (amarelo) ou
  `cartaoVermelho` (vermelho/2º amarelo) desenhando antes o placar fechado parado; ligação: textos, escudo (ou sigla),
  foto (sem foto: nada, decisão do usuário), faixa na cor do time, cartãozinho metade amarelo/metade vermelho, do mesmo tamanho e sem barra no meio, no
  2º amarelo; nome com `fitWidth`.
- `public/js/overlay.js`: lê `visual.cardShow` (primeira leitura só anota o `id`) → `playCard` com a foto como no
  autor do gol (`scorerPhoto`).
- `public/control.html`, `public/js/live.js`: linha "Cartão"; vermelho/2º amarelo também gravam o cartão vermelho
  do time (pelo mesmo caminho do botão + do placar).

## Casos especiais

- Sem número: só o nome. Nome longo encolhe. Sem escudo: sigla no lugar.
- Recarregar o overlay não mostra pedido antigo. Trocar o jogo ou sair do Modelo 3 descarta a fila.

## Testes

- `cardRedCardsPatch`: amarelo → null; vermelho e 2º amarelo → +1 (máx. 9).
- Servidor: `cardShow` normalizado.
- Placar: cartão espera o gol; textos por tipo ("SEGUNDO AMARELO"); estatística some e, se fixa, volta; placar
  retirado não toca.
- Painel: linha "Cartão" com os três botões.
- Conferência visual com o projeto (três tipos, com foto e silhueta).
- Fecho: branch `modelo-3-cartoes`, LEIA-ME, versão 1.0.32, merge com OK do usuário.
