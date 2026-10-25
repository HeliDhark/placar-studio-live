# Modelo Geométrico — placar (especificação)

Data: 2026-10-25. Base: main 8df8fec (v1.0.60). Conceito aprovado pelo usuário (pasta `modelo-geometrico/`).

## Objetivo

Um terceiro modelo de placar, escolhido por cena em Cenas do OBS (Modelo 3, Modelo Linha ou Modelo Geométrico), com
a arte do usuário (`ref-posicao.svg`) e a entrada que ele descreveu. Primeira entrega: **placar + relógio +
acréscimo**, com entrada e saída. **Sem animação de gol** (o usuário vai mostrar como quer); no gol, só a troca do
número. As outras telas (faixas, tabela, apresentação, escalação) ficam para depois.

## Desenho (px de tela = SVG × 4/3; origem = canto de cima à esquerda do bloco da casa)

Posição padrão na tela: `left 53.25, top 42.65` (a do SVG); Cenas ajusta x/y/escala como nos outros modelos.

| Peça | Posição local (px) | Detalhes |
|---|---|---|
| Bloco da casa | x 0–120, y 27–132.5 | preto; sigla em Anton 68 px, branca, centrada na horizontal e na vertical da área preta acima da linha branca (ajuste do usuário); linha branca de 2,8 px em y 92,3 (do bloco); faixa de 10,6 px embaixo: metade de fora (60 px) na cor principal do time (preto → `#363636`), metade de dentro preta |
| Quadro do placar | x 119.8–279.6, y 0–159.8 | preto; linha branca vertical de 2,8 px no meio (x 78,5–81,3 do quadro, y 13,6–146,1); um número em cada metade, Anton 124 px, branco, centrado na horizontal e 4 px abaixo do centro vertical do quadro (ajuste do usuário) |
| Bloco do visitante | x 279.6–399.5, y 27–132.5 | igual ao da casa, espelhado (faixa colorida do lado de fora = direita) |
| Caixa do relógio | centrada em x 199.7, y 159.8–201 | branca; texto preto em League Spartan 700, 40 px: período + relógio (`1T 21:09`); acréscimo dentro (`2T 45:00 +3`, o "+3" em 30 px); largura mínima 159,8 px, alarga centrada quando o texto não cabe |

- **Períodos:** `1T`, `2T`, `1P`, `2P` antes do relógio; sem relógio (pré-jogo, intervalo, fim, pênaltis) a caixa mostra
  `PRÉ-JOGO`, `INTERVALO`, `INT. PRORROGAÇÃO`, `PÊNALTIS`, `FINAL` (alarga se precisar).
- **Dois dígitos:** o número diminui (escala horizontal e altura) para caber na metade do quadro; a forma do placar
  nunca muda.
- **Sigla:** vem da sigla do time (até 3–4 letras cabem em 68 px; mais longa, diminui para caber em 108 px).

## Entrada (~3 s, direto na posição final)

1. **Escudos chegam** (0–600 ms): contornos do escudo de cada time (3 contornos, alternando principal e secundária)
   vêm grandes e fecham no tamanho do escudo, centrados no bloco do time; no fim, a silhueta branca e então o escudo
   (referência: `referencia-video-escudos.png`). Contorno = silhueta do escudo dilatada menos a silhueta (filtro SVG
   sobre a imagem do escudo, pela via do proxy de imagens). Sem escudo: contornos e silhueta circulares e a sigla no
   lugar do escudo.
2. **Escudos param** (600–900 ms).
3. **Quadro preto abre de dentro para fora**, para os lados (900–1300 ms).
4. **Linha branca abre** do centro para cima e para baixo (1300–1600 ms).
5. **Escudos entram por trás do quadro** (1600–2000 ms): deslizam até o centro, por baixo do quadro, e somem.
6. **Barras dos times saem de dentro do quadro** e, ao mesmo tempo, **os números saem da linha central** (cada um
   desliza para o seu lado a partir da linha) (1900–2500 ms).
7. **Relógio desce** de trás do quadro (2500–2900 ms).

## Saída (~900 ms)

O inverso, sem os escudos: relógio sobe; barras voltam para dentro do quadro e números para a linha; linha fecha;
quadro fecha para o centro. Estado final de cada peça no estilo (regra do OBS: nada preso no último quadro da
animação).

## Placar aberto (pelo botão)

Arte: `modelo-geometrico/ref-aberto.svg`; conceito: `conceito-aberto-comparacao-svg.png` e `conceito-abrir-passos.png`.
O placar **entra compacto** e **só abre por um botão** ("Abrir placar" / "Fechar placar") — por cena, guardado no
módulo do placar da cena (`open: true|false`); reabrir o OBS com ele aberto mostra aberto, parado.

- **Aberto:** o mesmo desenho em **92,8%** do tamanho, com o quadro em `left 618.5, top 37` (tela; o placar todo
  desliza para o centro); cada bloco alarga para **438 px** (do tamanho compacto; ~405 na tela) a partir do quadro e
  mostra o **nome completo** do time (Anton, centrado; nome longo diminui para caber); a faixa de baixo continua metade
  cor / metade preta (metade da nova largura); os **escudos** ficam do lado de fora, centrados a **90,5 px** (compacto)
  da ponta de cada bloco (escudo de ~116 px); embaixo do relógio, a **faixa do campeonato** (branca, texto preto em
  League Spartan 700, 34 px, nome da competição do jogo em maiúsculas), **734 × 41,3 px** (compacto), centrada sob o
  quadro, 20,3 px abaixo da caixa do relógio. Sem nome de competição: sem a faixa.
- **Abrir (~1,2 s):** o placar desliza para o centro e diminui para 92,8% enquanto os blocos alargam (as siglas dão
  lugar aos nomes); os escudos saem de trás do quadro e correm por trás dos blocos até as pontas; por fim a faixa do
  campeonato desce de trás do relógio.
- **Fechar (~1,2 s):** o inverso — a faixa sobe para trás do relógio, os escudos entram por trás do quadro, os blocos
  encolhem em direção ao quadro (nomes → siglas) e o placar desliza de volta para o canto.
- O x/y/escala das Cenas valem para os dois estados (o deslocamento do aberto é relativo à posição compacta).

## Comportamento

- **Gol / correção / teste de gol:** o número troca (o antigo sai, o novo entra, ~400 ms). Sem faixas nem cores.
- **Relógio:** anda sozinho como nos outros modelos; a caixa não muda de largura enquanto o tempo corre (mede com o
  dígito mais largo, como no Linha).
- **Cores:** faixa na cor principal; preto vira `#363636`; contornos dos escudos com principal e secundária
  (secundária ausente ou parecida → principal escurecida, como as faixas do gol do Linha).
- **Cena:** cada cena escolhe o modelo; trocar o modelo zera x/y/escala; as outras cenas não mudam.

## Arquitetura

- `public/js/overlay-geometrico.js` (regras puras em `window.PlacarGeometricoRules` + desenho em
  `window.PlacarGeometrico`), `public/css/overlay-geometrico.css`; arquivos < 500 linhas.
- Servidor: `SCOREBOARD_TEMPLATES = ['tv', 'linha', 'geometrico']`.
- Painel: opção "Modelo Geométrico" em Cenas (as opções do Modelo 3 escondidas, como no Linha) e o botão
  "Abrir placar" / "Fechar placar" da cena (no cartão do modelo em Cenas e no Ao vivo).
- Servidor: `open` (booleano) no módulo do placar da cena.
- `overlay.js`: ramo `template === 'geometrico'` — Modelo 3 e Linha saem de cena; gol/correção/teste trocam o número.
- Testes: regras no Node (retrato, períodos, acréscimo, dois dígitos, cores); navegador headless (sequência da entrada,
  posições finais contra o SVG com tolerância de 2 px, saída, troca de cena); nunca na porta 4567.

## Fora do escopo (próximas entregas)

Animação de gol (o usuário vai mostrar), faixas, pênaltis no lugar do placar, tabela, apresentação, escalação.

## Tamanho novo (2026-10-25, aprovado)

Arte: `Desktop/Placar Modelo Geométrico/NOVO TAMANHO*.svg` (4 tipos); conceito: `imagens-geometrico/novo-tamanho-conceito.png`.
Substitui as medidas do compacto acima. Px locais (origem: canto do bloco da casa em x, topo do quadro em y); na tela
em `left 54.13, top 39.32`.

- Blocos 84,57 × 74,4, topo 13,21; sigla Anton 50,17 px (topo 10,61, centrada); linha branca 2,1 px em 64,9; faixa
  7,53 px de 66,87 até o fim, metade de fora na cor do time (os dois lados espelhados).
- Quadro 167,6 × 100,83 (retângulo) em x 84,57; linha vertical 3 px de 15,6 a 85,2; números Anton 90,11 px (topo
  6,04), cada um 3 px afastado da linha em relação ao centro da sua metade; dois/três dígitos diminuem como antes.
- Relógio: caixa branca do tamanho do quadro (167,6 × 31,76), sem alargar; League Spartan 35 px. Relógio "Por tempo —
  45 minutos" mostra o período ("1T 21:09"); "Corrido — 90 minutos" mostra só o tempo ("21:09"). Contexto (INTERVALO…)
  igual. Acréscimo: pedaço cinza `#737373` na ponta direita (44,35 px por tempo; 61,53 px corrido) com "+N" preto; o
  tempo e o "+N" diminuem só o necessário para caber (folga de 7 e 8 px de cada lado).
- Entrada igual, na escala nova (escudos 81,9 px centrados no bloco; deslocamentos = largura do bloco / meia largura
  do quadro / altura do relógio).
- Aberto proporcional (0,706 dos blocos antigos): blocos 309,2; escudos centrados a 63,9 da ponta; nome até 50,17 px
  cabendo em 309,2 − 28; faixa da competição 518,2 × 31,76, 14,33 abaixo do relógio, League Spartan 29,75 px; palco
  `translate(320.4px, -4px) scale(0.928)`.

## Faixas (gol, substituição, cartão, VAR) — 2026-10-25, aprovado

Arte: `GOL PARTE 1/2 ANIMAÇÃO.svg`; conceito: `imagens-geometrico/faixas-conceito.png`. Canto de baixo à esquerda
(tela), com deslocamento próprio nas Cenas (`stripX`, `stripY` no módulo do placar; padrão 0).

- 16 barras de 47,75 × 139,4 a partir de x 60,3, encostadas no pé da tela, alternando preto e a cor do time (preto/
  muito escura → secundária; VAR: cinza `#737373`).
- Entrada: barras sobem da esquerda para a direita (~600 ms) → a primeira (preta) sobe até 895,8 (~300 ms) → estica
  para a direita até 737 de largura trazendo o texto da faixa de cima (League Spartan, letra 32,2, a 7,1 da ponta)
  (~500 ms) → foto (287 × 413 em x 630,2, pé na tela) e texto grande (League Spartan, letra 74,3, a 53,1 da ponta)
  entram (~400 ms). Fica no ar (gol/cartão 6 s, substituição 7 s, VAR decisão 5 s; VAR checando fica até a decisão).
  Saída: o inverso (~700 ms). Uma faixa por vez, em fila; só toca com o placar no ar.
- Gol: faixa de cima = nome do time; texto = autor + minuto. Cartão: o cartão (amarelo/vermelho) antes do nome.
  Substituição: faixa de cima "TIME · SUBSTITUIÇÃO minuto"; duas linhas ▲ verde entra / ▼ vermelho sai; sem foto (pedido do usuário; antes: foto de quem
  entra). VAR: "VAR · TIME" e "CHECANDO …"/decisão, sem foto. Sem foto: só barras e texto. Textos longos diminuem para
  caber antes da foto.
- Dados: acontecimentos da central (gol com autor, autor, cartão, substituição, VAR), fotos do Banco.

## Animação do gol no placar — 2026-10-25, aprovado

Referência: vídeo `7c4459399cf8505d3c5d97ffdb34ba9e_720w.mp4`; conceito: `imagens-geometrico/gol-placar-conceito.png`.
(~5,8 s) O quadro dos números gira (rotateY) e vira o escudo do time que marcou (sem escudo: sigla no círculo) →
o escudo vai para a ponta esquerda do placar enquanto a barra preta do time (linha branca + faixa na cor) se estica
do bloco dele até cobrir o placar todo → "GOL" frenético por ~2,5 s (troca a cada ~120 ms: fundo preto/cor do time,
palavras brancas, na cor do time e vazadas, tremida de alguns px) → nome do time no mesmo estilo (~1,4 s) → fecha
(barra volta, escudo vai ao meio e gira de volta para o quadro, já com o número novo). O relógio fica. Texto em
Anton, começando 18 px depois do escudo (pedido: mais espaço entre escudo e nome), nome diminui para caber.
Gol do visitante: escudo também à esquerda. Gol desfeito no meio: para e volta. Placar aberto: só troca o número.
A faixa do autor espera a animação terminar. "Testar gol" das Cenas toca a animação.
