# Modelo 3 (TV) — Autor do gol — especificação

Data: 2026-10-17 · Função nova do Modelo 3 (subprojeto 3), começando só no Modelo 3; depois vai para os outros modelos.

## Objetivo

Mostrar, quando o operador quiser, a faixa do jogador que fez o gol, igual à versão "com jogador" do pacote de referência
(`GC de Gol (JC + CAS)` / `GC de Gol (JG + FOR)`): escudo e faixa na cor do time, tarja cinza com **número + nome** e a
**foto do jogador** recortada à direita. Não é ligada automaticamente ao gol (o vídeo de demonstração só parece emendar).

Decisões do usuário (2026-10-17): botão separado ("Mostrar autor"), independente do gol; lista de jogadores = escalação do
jogo + elenco do Banco; recorte do projeto do pacote (abordagem A).

## Fora do escopo

Modelos Padrão e Simplificado (vêm depois); versão emendada GOOOOL + jogador; estatísticas do jogador; gravar quem marcou.

## Comportamento

**Painel — Ao vivo**, linha nova "Autor do gol" abaixo de "Nome no placar":
- Botões **Casa** / **Visitante** escolhem o time (padrão: casa).
- Lista do jogador (`<select>` com grupos): **Titulares** e **Reservas** da escalação do jogo daquele lado (número + nome);
  **Elenco do Banco** com os jogadores do time no Banco (`rosterForTeam`) que não estão na escalação, quando o time do lado
  tem `catalogTeamId`. Jogadores sem nome não entram. Lista vazia mostra "Sem jogadores na escalação".
- Botão **Mostrar autor**: grava o pedido; sem jogador escolhido, avisa "Escolha o jogador.". Fora do Modelo 3 avisa que a
  faixa do autor existe só no Modelo 3 por enquanto.

**Pedido gravado** (estado global, como o "Nome no placar"): `visual.scorerShow = { id, side, catalogPlayerId, number, name }`
— `id` novo a cada toque; `catalogPlayerId` pode ser vazio (jogador sem cadastro). Sem foto no pedido; o overlay procura a foto.

**Overlay — Modelo 3**:
- Pedido com `id` novo (o primeiro lido ao abrir só marca a referência, como o gol de teste) toca a faixa do autor do lado.
- Foto: da escalação do jogo (jogador com o mesmo `catalogPlayerId`, ou mesmo número e nome) e, se não houver, do jogador do
  Banco (`photo` do vínculo com o time, senão `photo` do jogador). Sem foto: a camada da foto não é desenhada.
- Texto da tarja: `"<número> <NOME>"` em maiúsculas pt-BR (sem número: só o nome), encolhendo para caber na tarja.
- Escudo e cores: do time do lado (como no gol). O placar não troca de número (antes = depois = placar atual).
- Regras de convivência iguais às do gol: só com o placar exibido; espera entrada/gol em andamento; com o placar aberto,
  fecha antes; pedidos em fila com os gols; retirar o placar limpa a fila.

## Animação (recorte do projeto do pacote)

Projetos convertidos pelo conversor: `golJogadorCasa` ← `GC de Gol (JC + CAS)`, `golJogadorFora` ← `GC de Gol (JG + FOR)`
(7,97 s). A faixa do autor toca **0 → 1550 ms** e depois **3800 ms → fim**, escondendo as letras do GOOOOL (grupos
`Grupo 1 Copy 2` e suas máscaras verdes `#ff60c16d`).

Base do corte (medido no projeto JC + CAS): faixa do time abre 916–1249 ms e fica parada até 6283 ms; tarja cinza abre
1182–1515 ms e fica parada até 6549 ms; escudo chega em 1050 ms e fica parado até 6316 ms; foto entra em 3816 ms, nome em
3882 ms. Entre 1550 e 3800 ms nada visível muda além das letras escondidas — o salto não aparece.

## Arquitetura

- `scripts/alight-para-timeline.js`: chaves `golJogadorCasa` e `golJogadorFora`; regenerar `public/js/model3-timelines.js`.
- `public/js/common.js`: funções puras
  - `scorerOptions(game, catalog, side) -> { starters: Option[], bench: Option[], roster: Option[] }`, com
    `Option = { key, catalogPlayerId, number, name }` (`key` estável: `l:<lista>:<índice>` ou `c:<catalogPlayerId>`).
  - `scorerPhoto(game, catalog, side, request) -> string` (data URL/caminho ou '').
- `public/js/overlay-model3.js`: `playScorer(side, request)` na mesma fila do gol; `play()` aceita trechos
  (`segments: [[0, 1550], [3800, fim]]`); ligação esconde as letras e preenche nome/foto do jogador.
- `public/js/overlay.js`: detecta `visual.scorerShow` com `id` novo no ramo do Modelo 3 e chama `playScorer`.
- `public/control.html` + `public/js/live.js`: linha "Autor do gol".
- `server.js`: normaliza `visual.scorerShow` (`id` inteiro ≥ 0, `side` home/away, textos curtos, `catalogPlayerId` seguro).

## Testes

Automáticos: `scorerOptions` (titulares/reservas da escalação, elenco do Banco sem repetir quem já está escalado, sem
nomes vazios, lado sem time do Banco); `scorerPhoto` (escalação primeiro, Banco por vínculo, sem foto → ''); servidor
normaliza `scorerShow`; controlador toca `golJogadorCasa` em dois trechos, espera a entrada/gol e não toca com o placar
retirado; marcação do painel (linha e botão).

No navegador: quadros da faixa do autor lado a lado com o vídeo de demonstração do pacote no trecho do "10 ARRASCAETA"
(~4:30); jogador sem foto; nome longo; casa e visitante.

## Critérios de aceite

- Faixa do autor igual ao trecho do jogador no pacote/vídeo (posições, tempos, cores do time no lugar do azul).
- Nenhum salto visível no corte 1550 → 3800 ms.
- Gol, nome no placar e demais animações do Modelo 3 sem mudança.
