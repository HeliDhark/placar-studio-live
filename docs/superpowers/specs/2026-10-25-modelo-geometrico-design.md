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
- Painel: opção "Modelo Geométrico" em Cenas (as opções do Modelo 3 escondidas, como no Linha).
- `overlay.js`: ramo `template === 'geometrico'` — Modelo 3 e Linha saem de cena; gol/correção/teste trocam o número.
- Testes: regras no Node (retrato, períodos, acréscimo, dois dígitos, cores); navegador headless (sequência da entrada,
  posições finais contra o SVG com tolerância de 2 px, saída, troca de cena); nunca na porta 4567.

## Fora do escopo (próximas entregas)

Animação de gol (o usuário vai mostrar), faixas, pênaltis no lugar do placar, tabela, apresentação, escalação.
