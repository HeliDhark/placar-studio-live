# Geométrico — escalação em tela cheia — design

Data: 2026-11-01 · Versão alvo: 1.0.77 · Branch: `geo-escalacao`
Conceitos aprovados pelo usuário (imagens em `geo-escalacao/`):
- linhas: `escalacao-linhas.png` (HTML `conceito-linhas.html`), animação `escalacao-linhas-quadros.png`;
- campo: `escalacao-final.png` (HTML `conceito.html`), animação `escalacao-quadros.png`.

## Decisões do usuário

- Tela cheia com fundo translúcido.
- Sequência: **as linhas (goleiro, defesa, meio-campo, ataque) e depois a tela do campo**.
- Em cada jogador: número (ou foto), nome, **posição** (a do Preparar/Banco: Goleiro, Defesa, Meio, Ataque), capitão e
  cartões do jogo. **Sem "função"** (lateral, volante etc.): o programa não guarda.

## Pedido do painel (não muda)

O mesmo módulo de escalação da cena que o Modelo Linha usa (`visual.modules.lineup`: `enabled`, `mode`
home/away/both, `auto`, `playId`, `advanceId`, `gameId`), com Reproduzir, Automático e Avançar já existentes.
Vale quando o placar da cena é o Geométrico.

## Fila de telas

Por time (casa e depois visitante em "os dois"): uma tela por linha do esquema (`Placar.lineupLines`) e, no fim, a tela
do campo. Automático: cada linha fica 4 s depois da entrada; o campo, 8 s. Manual: Avançar passa para a próxima;
depois da última, sai. Troca de tela: a atual apaga (300 ms) e a próxima entra.
Time sem escalação (nenhuma linha) fica fora da fila; fila vazia não mostra nada.

## Fundo e convivência

- Véu `rgba(14,14,14,.74)` na tela inteira; o placar e as faixas somem enquanto a escalação está no ar (mesma regra
  `:has()` da apresentação). Gol nesse tempo só troca o número (como na apresentação e na tabela cheia).
- Escalação, apresentação e tabela cheia não ficam juntas: a que começa por último tira as outras (sem animação).
- Troca de cena, de modelo ou de jogo: a escalação sai sem animação.

## Tela de linha (1920×1080)

| Peça | Posição | Desenho |
|---|---|---|
| Caixa do topo | left 120, top 78, altura 52 | branca, League Spartan 700 26 px: `ESCALAÇÃO · TIME · ESQUEMA` (`·` cinza) |
| Título | left 120, top 140 | nome da linha (GOLEIRO, DEFESA, MEIO-CAMPO, ATAQUE), Anton 96 px branco |
| Marcador | direita em x 1650, top 84 | quadros pretos 96×40 GOL · DEF · MEI · ATA; o da tela atual na cor do time, texto `#111` |
| Escudo | left 1680, top 60, 120×120 | `contain` |
| Painéis | centrados em x 960, 4 px entre eles | 300×480 pretos (n > 5: largura = (1680 − 4(n−1)) / n); pares top 250, ímpares top 310 (degrau) |

Rótulo de cada linha: 1ª GOLEIRO, 2ª DEFESA, a última ATAQUE, as outras MEIO-CAMPO (regra do Linha); o marcador acende
GOL/DEF/MEI/ATA na mesma lógica.

Cada jogador:
- Painel: foto (cobre, alinhada em cima) ou, sem foto, o número em Anton 230 px branco no alto.
- Canto direito: "C" do capitão (quadro branco 48×48, Anton 32 `#111`).
- Canto esquerdo: cartões do jogo (30×42, amarelo `#f5c400`, vermelho `#e10600`), pela mesma regra do Linha (eventos
  da central desde o começo da partida).
- Embaixo, dentro do painel: caixa branca com a posição (GOLEIRO, DEFENSOR, MEIO-CAMPO, ATACANTE); sem posição, sem caixa.
- Abaixo do painel: faixa (linha branca 4 px + 18 px metade cor do time, metade preta; o lado colorido alterna) e bloco
  preto do nome: primeiros nomes em League Spartan 19 px cinza, último nome em Anton 50 px branco (nome de uma palavra:
  só ele). Não coube: a fonte desce até 32 px e depois comprime na largura.

Entrada (~1,8 s, curva `cubic-bezier(.42,0,0,1)`, mesma da apresentação): véu 0–0,3 s; título desliza da esquerda;
painéis um a cada 120 ms com a faixa colorida passando direto (os de cima varrem de cima, os de baixo de baixo); faixa e
nome saem de trás do painel; posição desliza; "C" e cartões crescem por último; caixa do topo e marcador entram no fim.

## Tela do campo (1920×1080)

| Peça | Posição | Desenho |
|---|---|---|
| Caixa do topo | left 120, top 78 | `ESCALAÇÃO · CAMPEONATO` (sem campeonato: só ESCALAÇÃO) |
| Painel do time | left 120, top 150, 440×700 | preto: escudo 290 no alto, nome Anton 64 (até 2 linhas), "ESQUEMA" e o esquema em Anton 92 |
| Faixa | left 120, top 850, 440×22 | como a da apresentação (lado de fora na cor do time) |
| Técnico | left 120, top 872, 440×96 | "TÉCNICO" + nome Anton 42; sem técnico, não aparece |
| Campo | left 600, top 150, 640×818 | preto 55%, linhas brancas 55% (contorno, meio, círculo, áreas) |
| Jogadores no campo | — | quadro 64×64 preto, contorno branco 3 px, número Anton 34, friso 7 px na cor do time; etiqueta branca com o último nome; "C" no capitão; cartões pequenos |
| Lista | left 1280, top 150, 520 de largura | 11 linhas 56 px (8 px entre): número no quadro da cor do time, nome Anton 32, posição curta (GOL/DEF/MEI/ATA) |
| Reservas | left 1280, top 872, 520×96 | "RESERVAS" + nomes separados por `·`, no máximo 2 linhas (o resto some com "…"); sem reservas, não aparece |

Posições no campo: goleiro embaixo, ataque em cima, linhas por igual entre elas, jogadores de cada linha espalhados por
igual (mesma regra do campo do Linha, na medida 640×818).

Entrada (~2,2 s, mesma curva): véu; painel com a faixa passando direto; campo desenha de baixo para cima; jogadores
linha por linha do goleiro ao ataque, a lista desliza em cascata; técnico, reservas e caixa do topo por último.

## Arquivos

- `public/js/geo-lineup.js` (novo): regras puras (`PlacarGeoLineupRules.geoLineupSnapshot(game, side, events, module)`)
  e desenho/fila (`PlacarGeoLineup {start, advance, stop, busy, update, setProgress, debug}`).
- `public/css/overlay-geometrico.css`: regras `.geo-lineup-*`.
- `public/js/linha-lineup.js`: expor `cardsFor`/`matchStart` em `PlacarLinhaLineupRules` para reaproveitar.
- `public/js/overlay.js`: chamar `PlacarGeoLineup.update` no `renderLineupModule` (ativo só com o Geométrico), contar a
  escalação como tela cheia (placar fora) e fazer a exclusão com apresentação/tabela.
- `public/overlay.html`: carregar o script.

## Testes

1. Snapshot: linhas e rótulos (4-4-2, 4-2-3-1, 3-5-2), posição por jogador, capitão, cartões do jogo, nome dividido,
   técnico/reservas ausentes, time sem escalação → nulo.
2. Chrome, tela de linha: posições dos painéis (degrau, largura com 6 jogadores), textos, "C", cartões, foto quando há,
   marcador aceso certo; fim da entrada sem transform/clip pendente.
3. Chrome, tela do campo: posições da tabela, 11 na lista, jogadores no campo na ordem, técnico/reservas somem quando
   vazios.
4. Fila: os dois times → 2 × (linhas + campo); manual avança com `advanceId`; automático passa sozinho; último sai.
5. Convivência: placar escondido durante a escalação; apresentação começando tira a escalação e vice-versa.
6. Fotos lado a lado com os conceitos.
