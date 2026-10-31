# Geométrico — apresentação "em degrau" — design

Data: 2026-10-31 · Versão alvo: 1.0.74 · Branch: `geo-apresentacao-degrau`
Conceito aprovado ("Adorei isso"): `geo-apresentacao-degrau/degrau-final.png` e quadros `degrau-1..5.png`
(HTML de referência com as medidas: `geo-apresentacao-degrau/conceito-apresentacao-degrau.html`).

## Decisões do usuário

- Arte de partida do usuário: dois painéis pretos com o escudo, o da esquerda mais acima, o da direita mais abaixo,
  encostados. O resto do desenho foi completado no conceito e aprovado.
- **Substitui** a apresentação atual do Geométrico (as 4 sequências). Não fica como opção.

## Tela final (1920×1080)

Fundo: o mesmo véu escuro da apresentação atual (`.geo-intro-stage`, rgba(20,20,20,.88)); o placar some enquanto
ela está no ar (regra já existente em `overlay-geometrico.css:82`).

| Peça | Posição / tamanho | Desenho |
|---|---|---|
| Painel casa | left 471, top 150, 486×667 | preto `#000`, escudo 420×420 `contain` no centro |
| Painel visitante | left 957, top 288, 486×667 | idem |
| Emenda | x 955, de y 288 a 817, 4 px | branca |
| X | quadro 100×100, left 907, top 502 | preto, contorno branco 4 px, "X" Anton 60 px branco |
| Base casa | left 471, top 817, 486×22 | linha branca 4 px em cima; faixa 18 px: metade esquerda (fora) cor do time, metade direita preta |
| Nome casa | left 471, top 839, 486×96 | preto, Anton 64 px branco, centrado |
| Cidade casa | left 471, top 935, altura 40 | caixa branca, League Spartan 700 22 px `#111`, padding 0 18 |
| Base visitante | left 957, top 266, 486×22 | faixa 18 px em cima (metade esquerda preta, direita = fora, cor do time); linha branca 4 px embaixo |
| Nome visitante | left 957, top 170, 486×96 | igual ao da casa |
| Cidade visitante | top 130, alinhada à direita em x 1443 | igual à da casa |
| Campeonato | left 471, top 78, altura 52 | caixa branca, League Spartan 700 26 px: `COMPETIÇÃO · FASE` (separador `·` cinza `#737373`) |
| Data/estádio | top 975, alinhada à direita em x 1443, altura 52 | igual: `DATA · HORA · ESTÁDIO` |

Regras de conteúdo:
- Nome: `teams.<lado>.name` em maiúsculas; se não couber em 486 px com margem de 24 px de cada lado, a fonte
  diminui até caber (mínimo 36 px).
- Cidade: `teams.<lado>.city`; vazia → a caixa não aparece.
- Campeonato: `match.competition` e `match.round`; só o que existir, sem `·` sobrando. Nada → caixa some.
- Data/estádio: `match.date`, `match.time`, `match.stadium`; só o que existir. Nada → caixa some.
- Cor da faixa: a cor primária do time como a apresentação atual já calcula (`liftBlack`).
- Escudo ausente: o painel fica preto com a sigla em Anton 160 px branca no centro.

## Animação de entrada (~2,4 s)

**Ajuste 2026-10-31 (usuário):** os dois painéis animam ao mesmo tempo — passos 1–3 valem para os dois lados juntos
(casa de cima, visitante de baixo); passo 5 em 1,3–1,9 s e passo 6 em 1,9–2,4 s. O texto abaixo é o original.

1. **0–0,5 s** painel da casa desce de cima (cresce de altura 0 a 667, ancorado no topo), já com o escudo.
2. **0,5–0,9 s** cortina na cor do time desce de cima até embaixo e cobre o painel.
3. **0,9–1,3 s** a cortina volta para cima e revela o escudo.
4. **1,0–2,3 s** painel visitante faz o mesmo vindo de baixo (cresce ancorado embaixo; cortina sobe e cobre;
   desce e revela).
5. **2,3–2,9 s** emenda e X acendem; bases, nomes e cidades entram (deslizam 24 px saindo de trás dos painéis
   e acendem).
6. **2,9–3,4 s** caixas de campeonato e de data/estádio entram.

O estado final de cada passo fica no estilo (lição do Linha: o navegador do OBS pode não redesenhar o último
quadro de uma animação cancelada). Aba oculta / `requestAnimationFrame` parado: um temporizador aplica o estado
final, como a versão atual já faz.

Saída: igual à atual (apaga em `EXIT_DURATION_MS`).

## O que não muda

- Pedido do painel: `visual.introShow {id, action, seconds, fixed}`; comportamento de `update`, `start`, `stop`,
  `busy`, `debug`, reabrir com "fixa" já no ar sem animar.
- Interface pública: `window.PlacarGeoIntro` e `window.PlacarGeoIntroRules.geoIntroSnapshot(game)` (o snapshot
  ganha `city` por lado; perde o que só a tela antiga usava).
- Ligação no `overlay.js` e o resto do Geométrico.

## Arquivos

- `public/js/geo-intro.js`: regras (snapshot) + desenho novo, substituindo o antigo.
- `public/css/overlay-geometrico.css`: regras `.geo-intro-*` antigas trocadas pelas novas (prefixo mantido
  `geo-intro-`).
- Testes: `test/modelo-geometrico-telas-chrome.test.js` (bloco da apresentação reescrito) e
  `test/modelo-geometrico-telas.test.js` se testar o snapshot.

## Testes

1. Snapshot: nomes, cidades, campeonato/fase, data/hora/estádio, ausências viram caixas escondidas.
2. Tela final (instant): posições e tamanhos da tabela acima (±1 px) dos painéis, X, bases, nomes, caixas;
   faixa na cor do lado de fora; textos certos.
3. Sem cidade/fase/estádio: as caixas não existem ou ficam escondidas; sem `·` sobrando.
4. Nome longo cabe nos 486 px.
5. Animação: no meio do passo 2 a cortina da casa cobre o painel; ao final, todas as peças com opacidade 1 e sem
   transform pendente.
6. Fotos: final e quadros com o mesmo jogo do conceito, lado a lado com o conceito.

## Ajuste 2026-10-31 — movimento estilo Globo (1.0.76)

O usuário achou o movimento estranho (etapas que param e recomeçam; cortina que vai e volta). Novo movimento:
curva `cubic-bezier(.42,0,0,1)` em todas as peças, etapas sobrepostas, 1,6 s.
- 0–0,6 s: frente da faixa (cor do time) varre o painel; 0,25–0,85 s: o fim da faixa passa e revela o painel preto
  com o escudo (casa de cima para baixo, visitante de baixo para cima). A faixa não volta.
- 0,5–0,9 s: emenda branca desenha de cima para baixo. **O X foi removido.**
- 0,65–1,24 s: base, nome e cidade saem de trás do painel deslizando, recortados, em cascata de 70 ms.
- 1,0–1,5 s campeonato entra pela esquerda; 1,1–1,6 s data/estádio pela direita.
