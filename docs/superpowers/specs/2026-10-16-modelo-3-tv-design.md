# Modelo 3 (TV) — placar — especificação

Data: 2026-10-16 · Subprojeto 1 de 3 do Modelo 3 (1: placar · 2: escalação · 3: funções novas, uma por vez)

## Objetivo

Criar um terceiro modelo de placar no overlay, escolhido na cena ao lado de "Padrão" e "Simplificado",
**100% igual** ao placar do pacote de referência "Pacote Gráfico de Futebol da Globo 2025 (MFB)"
(em `C:\Users\Hugo\Downloads\Pacote Gráfico de Futebol da Globo 2025 Completo_ - MFB-...`), sem a logo da emissora,
com as cores dos times nos blocos. Uso interno do operador.

Decisões do usuário (2026-10-16): fidelidade total ao pacote; blocos nas cores dos times; placar fechado **sem escudo**
(como no pacote); escopo desta etapa = entrada, saída, aberto→fechado, gol, cartão vermelho, acréscimo e pênaltis;
arquitetura em arquivos próprios (abordagem A).

## Fora do escopo (próximos subprojetos)

Escalação no modelo 3; cartão amarelo, substituição, VAR, apresentação dos times, gol com jogador, tabelas, estatísticas.
Até lá, uma cena no modelo 3 mostra a escalação atual normalmente.

## Medidas de referência (tela 1920×1080, extraídas dos projetos Alight Motion)

Fonte das medidas: `Placar (PNG)`, `Placar (Aberto)`, `Acréscimo (Entrando)`, `Placar (RC estrando)`, `Pênaltis (PNG)`,
`GC de Gol (CAS)`. Coordenadas = caixa (x, y, largura, altura).

**Fechado**
- Bloco casa: (163, 87, 153, 71). Degradê horizontal: cor clara do time na borda esquerda → escura no centro
  (pacote: #012D93 → #11113B; aqui: derivado da cor principal do time, mesma relação claro→escuro).
- Bloco visitante: (323, 87, 153, 71). Espelhado (escuro no centro → claro na borda direita; pacote #021543 → #1E43A6).
- Gols: fonte de números, 24 px (112 × 0,214); casa alinhado à direita terminando em x≈308; visitante à esquerda a partir de x≈331.
- Siglas: fonte de textos, 12 px (64 × 0,185); casa alinhada à direita terminando em x≈246; visitante à esquerda a partir de x≈396.
- Faixinha inferior de cada bloco: y 151, altura 9, três partes 54/45/54 px (casa x 163/216/261; visitante 323/377/421),
  cor clara derivada do time (pacote #6A8CD2), separadas por 1 px.
- Aba do tempo: caixa do período (246, 37, 47, 44) #4C4C4C com o período em 12 px (fonte de textos, 72 × 0,166);
  caixa do relógio (293, 37, 100, 44) #161616 com o relógio centralizado em fonte de números, corpo 9,4 px (72 × 0,131,
  o mesmo do texto "TEMPO" do pacote).
- Rótulos de período (o pacote só mostra "1T"; os demais seguem o mesmo padrão curto): 1T, 2T, INT, 1P (1º tempo da
  prorrogação), 2P, INT (intervalo da prorrogação), PEN (pênaltis/aguardando), FIM; pré-jogo e aquecimento: "PRÉ".
- Cores do texto: branco.

**Aberto**
- Blocos com 365 px cada: casa (163, 87, 365, 71), visitante (533, 87, 365, 71); nome completo centralizado no bloco
  (12 px; nomes longos encolhem para caber); gols junto ao centro.
- Aba do tempo recentralizada: período (457, 37, 47, 44), relógio (504, 37, 100, 44).
- Tarja do campeonato: (287, 169, 497, 33) #000000 com texto #CDFE92 centralizado, fonte de textos ~8 px (24 × 0,341).
- Faixinhas: 129/107/129 px.

**Acréscimo**
- A aba do tempo vai para a esquerda: período (175, 37, 47, 44), relógio (222, 37, 100, 44).
- Caixa "+": (323, 37, 47, 44) sem fundo próprio, "+" #000000; caixa dos minutos (370, 37, 100, 44) #D5FF91 com os minutos
  em #304817 (fonte de números). Base verde-limão #D5FF91 sob "+" e minutos.

**Cartão vermelho**
- Cartão (137, 104, 25, 37) à esquerda do bloco da casa; (475, 104, 25, 37) à direita do visitante; #FA1600.
- Com 2 ou mais expulsões mostra o número dentro do cartão (fonte de textos).

**Gol (durante a animação)**
- O placar inteiro desloca ~51 px para a direita (blocos em x 214 e 375) abrindo espaço.
- Faixa do gol (129, 86, 375, 74) em degradê da cor do time que marcou (pacote: #11113B → #1D2964; vídeos por time usam a cor do time).
- Escudo (90, 85, 76, 76) do time que marcou.
- Letras G, O, O, O, O, L (fonte de textos, corpo 40 com escalas 0,51–0,82, crescendo da esquerda para a direita),
  em três camadas sobrepostas (letra + duas cópias "eco"), dentro do recorte da faixa.
- O número do gol troca dentro do bloco (o novo entra deslizando, o antigo sai).

**Pênaltis**
- Duas linhas (casa em y 89, visitante em y 141), cada uma: caixa do time (163, y, 131, 47) degradê da cor do time
  (pacote #1D2964 → #11113B) com sigla e gols de pênalti (fonte de números 26 px = 48 × 0,55, à direita);
  trilho (301, y, 267, 47) #161616 com cinco círculos de 28 px a cada 50 px (x 320, 369, 419, 469, 519).
- Acerto: círculo #00B140. Erro: círculo #F990B9 com "×" #FF0000 (fonte de números 15 px). Vazio: sem círculo preenchido.

## Animações (todas extraídas dos projetos, nada recriado de olho)

| Evento no placar | Projeto de origem | Duração |
|---|---|---|
| Entrada | GC do Placar (Entrando) | ~3,0 s |
| Saída | Gc do Placar (Fechando) | 1,2 s |
| Aberto → fechado | Placar (Aberto) (trecho final, marcas 10,42/10,85/11,28 s) | fecha nos últimos ~1,2 s |
| Gol casa / visitante | GC de Gol (CAS) / GC de Gol (FOR) | 4,37 s |
| Cartão vermelho entra / sai | Placar (RC estrando) / Placar (RC saindo) | 1,2 s |
| Acréscimo entra / sai | Acréscimo (Entrando) / Acréscimo (Saindo); com cartão: (RC entrando) / (Saindo + RC Saindo) | 1,0–3,1 s |
| Pênaltis | Pênaltis (PNG) (estático) + troca de bolinha com a curva padrão do pacote | — |

Coreografia da entrada (do projeto): escudos surgem nas pontas (0–0,45 s), deslizam ao centro (até 1,08 s) e voltam/somem
(até 1,7 s); blocos abrem do centro para fora com leve passada (0,62–1,75 s); faixinhas caem em sequência de 70 ms
(1,65–2,48 s); gols e siglas deslizam para dentro recortados pelos blocos (2,05–2,98 s); a aba do tempo abre do centro
(2,48–2,98 s). Curva dominante: `cubic-bezier(.42, 0, 0, 1)`; outras usadas como estão nos projetos.

Regras de convivência (iguais às do placar Padrão): gol só com o placar exibido; gols em fila; um gol corrigido para menos
cancela a animação; "Testar gol" toca sem mudar o placar; nome aberto e gol não se sobrepõem (o gol espera o fechamento ou
fecha o nome antes).

## Arquitetura

**Abordagem A — arquivos próprios.**

> Atualização no plano (2026-10-16): em vez de uma peça HTML por camada animada com Web Animations, o modelo 3 desenha
> a cena convertida num `<canvas>` quadro a quadro (`public/js/model3-render.js`), com o mesmo modelo de camadas validado
> na análise (posição = centro, escala/rotação em torno do pivô, recorte pela camada anterior, camadas "lift" como máscara).
>
> Atualização (2026-10-17): o conversor também lê inTime, blending exclude (recorte), parent, círculos e contornos do
> Alight. Cronômetro, cores dos blocos, faixinha, acréscimo e pênaltis foram conferidos com transmissões reais de 2026
> (Fla x Corinthians, Palmeiras x Corinthians, pênaltis Flu x Fla) e seguem o que se vê nelas onde diferem do pacote.
> As linhas do tempo, medidas e critérios de fidelidade não mudam; os dados do jogo entram trocando textos, cores e escudos
> de cada camada. Onde abaixo se lê "peças HTML" / "Web Animations", vale o desenho em canvas.

- `scripts/alight-para-timeline.js` (ferramenta, roda manualmente): lê os XML do pacote e gera
  `public/js/model3-timelines.js` com, por projeto e por camada: id, rótulo, tipo, propriedades animadas
  (location, scale, opacity, rotation, fillColor) com passos `{ t (ms absolutos, considerando grupos aninhados), valor, curva }`
  ordenados, e as medidas fixas (pivot, tamanho, cores). Os XML não entram no repositório; só o arquivo gerado.
- `public/js/overlay-model3.js` (`window.PlacarModel3`): monta as peças do modelo 3 (uma por camada usada), aplica os dados do
  jogo e toca as linhas do tempo com Web Animations (`element.animate` com keyframes e `easing: cubic-bezier(...)` por passo).
  Interface:
  - `mount(root)` — cria o DOM uma vez.
  - `render(snapshot)` — aplica cores, textos, gols, relógio, acréscimo, expulsões, pênaltis, campeonato.
  - `show()` / `hide()` — entrada / saída.
  - `playGoal(side, snapshotAntes, snapshotDepois)` — fila de gols.
  - `setOpen(open)` — aberto ↔ fechado.
  - `cancelGoals()`.
- `public/css/overlay-model3.css`: layout absoluto em coordenadas 1920×1080 (as medidas acima), recortes das máscaras
  traduzidos para `overflow: hidden` / `clip-path`.
- `public/overlay.html`: seção `#model3Root` e os dois scripts novos.
- `public/js/overlay.js`: quando o módulo do placar tem `template === 'tv'`, esconde Padrão/Simplificado, monta o
  `snapshot` (função pura `model3Snapshot(game, visual, now)` em `common.js`) e encaminha os eventos que já detecta
  (entrar/sair, gol via `goalEvents`, Testar gol, `nameRevealStep`, mudança de cartão/acréscimo, período de pênaltis).

**Snapshot (função pura em `common.js`)**: `{ home, away }` com sigla, nome, cor principal/secundária/texto, escudo, gols,
expulsões; período curto (rótulos da seção de medidas); relógio formatado com o mesmo formato do placar atual;
acréscimo; campeonato; pênaltis (cinco marcas por lado: acerto/erro/vazio, da rodada ativa).

**Cores derivadas do time** (função pura, testada): tom claro e tom escuro a partir da cor principal, reproduzindo a relação
claro→escuro dos degradês do pacote; tom da faixinha.

**Servidor**
- `defaultVisualModule('tv')`: `{ enabled: true, template: 'tv', gameId, x: 0, y: 0, scale: 1, openOnEnter: false,
  textFont: '', numberFont: '' }` mais os campos de aparência existentes. `x`/`y` deslocam o gráfico inteiro em px;
  `scale` escala a partir do canto superior esquerdo do placar (163, 37). Normalização aceita `'tv'` em `template`.
- Fontes do usuário: pasta `<dados>/fonts` (criada se não existir). `GET /api/fonts` lista arquivos `.ttf/.otf/.woff/.woff2`;
  `GET /user-fonts/<arquivo>` entrega só o nome-base com essas extensões (sem `..`, sem subpastas), com o tipo correto.

**Painel (Cenas do OBS)**
- Modelo: "Padrão", "Simplificado", "Modelo 3 (TV)".
- Com o modelo 3: posição X/Y, escala, "Entrar já aberto", "Fonte dos textos" e "Fonte dos números"
  (listas de `/api/fonts`; vazio = Segoe UI Bold). "Testar gol" continua funcionando.
- Na tela Ao vivo, os botões "Nome no placar" abrem o placar aberto inteiro no modelo 3 (qualquer lado); "Travar nome" mantém.

**Fontes no overlay**: `@font-face` dinâmico criado pelo `overlay-model3.js` para as fontes escolhidas; reserva
`"Segoe UI", Arial, sans-serif` em peso bold.

## Testes

Automáticos (`node:test`):
- Conversor: trecho de XML de exemplo → camadas com passos ordenados, tempos absolutos (inclusive dentro de `embedScene`),
  curvas preservadas, valores numéricos.
- `model3Snapshot`: rótulos de período, acréscimo só em tempo corrido, expulsões, pênaltis (acerto/erro/vazio), campeonato.
- Cores derivadas: claro/escuro dentro do intervalo, cor inválida usa a cor padrão do lado.
- Servidor: `template: 'tv'` aceito e normalizado; `/api/fonts` lista só fontes; `/user-fonts` recusa `..`, subpastas e
  extensões não permitidas.

No navegador (servidor isolado):
- Cada animação: quadros nos mesmos instantes do pacote (renderizados dos XML / vídeos), lado a lado.
- Troca entre os três modelos na mesma cena; gol, Testar gol, nome aberto, cartão, acréscimo e pênaltis no modelo 3.

## Critérios de aceite

- Quadros do modelo 3 coincidem com os do pacote em posição, tamanho, cor (exceto onde a cor do time substitui o azul) e tempo.
- Nenhum arquivo de fonte, logo, vídeo ou áudio do pacote dentro do repositório.
- Modelos Padrão e Simplificado sem mudança de comportamento; todos os testes existentes passando.
