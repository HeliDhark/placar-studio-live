# Placar Studio Live — mapa completo do projeto (v1.0.43)

Documento de referência para outra IA (ex.: Gemini) entender **todo** o projeto e reaproveitar as ideias num projeto
separado (porte para o PES 21). Nada aqui precisa ser alterado no projeto original. Os caminhos são relativos à pasta
`Placar-Studio-Live-1.0.27/`.

---

## 1. O que é

Programa de placar ao vivo para transmissões de futebol, usado no OBS Studio. Tem três partes:

1. **Servidor** (`server.js`, Node.js sem dependências externas). Ele guarda o estado num JSON e o entrega por HTTP
   (`/api/state`, `/api/patch`). Ele também recebe dados dos alimentadores (Flashscore e outros).
2. **Painel de controle** (`public/control.html` + `public/js/*.js`), aberto no navegador. Nele o operador muda o placar,
   o relógio, os cartões, as escalações, as tabelas etc.
3. **Saída (overlay)** (`public/overlay.html`): uma página 1920×1080 com fundo transparente, usada como "Fonte de
   navegador" no OBS. Ela lê o estado e desenha o placar.

São três modelos de placar:
- **Modelo 1 (padrão)** e **Modelo 2 (simplificado)**: desenhados em HTML/CSS (`public/js/overlay.js`, `public/css/overlay.css`).
- **Modelo 3 (TV)**: desenhado num `<canvas>`, a partir dos projetos do **Alight Motion** do "Pacote Gráfico de Futebol
  da Globo 2025", convertidos em linhas do tempo JSON (`public/js/model3-timelines.js`). É o modelo mais completo.

Como iniciar: `INICIAR-PLACAR.bat` (usa o Node embutido em `runtime/node.exe`). Painel em `http://127.0.0.1:4567/control.html`,
saída em `http://127.0.0.1:4567/overlay.html?visual=visual_1`. Para encerrar: `ENCERRAR-PLACAR.bat`.

---

## 2. Árvore de arquivos e o que cada um faz

### Raiz
| Arquivo | Função |
|---|---|
| `server.js` | Servidor HTTP, estado, normalização/validação de tudo, jogos e cenas, Banco esportivo, alimentadores, controle remoto. |
| `remote-panel-tunnel.js` | Link temporário pela internet (cloudflared) para abrir o painel de fora. |
| `package.json` | Versão e script `check` (que roda `node --check` em todos os JS). Testes: `node --test`. |
| `data/default-state.json` | Estado inicial (formato do estado; ver seção 4). |
| `INICIAR-PLACAR.bat`, `ENCERRAR-PLACAR.bat`, `LIBERAR-ACESSO-REMOTO.bat`, `PlacarStudio-*.ps1` | Iniciar/encerrar no Windows, firewall. |
| `LEIA-ME.txt` | Manual do usuário (todas as funções, em PT-BR). |
| `scripts/alight-para-timeline.js` | **Conversor**: lê os XML exportados do Alight Motion e gera `public/js/model3-timelines.js`. |
| `docs/superpowers/specs/*.md`, `docs/superpowers/plans/*.md` | Especificações e planos de cada etapa (histórico de decisões). |
| `docs/superpowers/roadmap-modelo-3.md` | Planejamento das próximas etapas. |
| `test/*.test.js` | Testes automáticos (`node:test` + `vm` com canvas falso). |

### Saída (overlay) — `public/`
| Arquivo | Função |
|---|---|
| `overlay.html` | Página da saída. Tem as raízes `#scoreStage` (modelos 1/2), `#model3Root` (canvas do Modelo 3), `#model3TableRoot` (tabelas) e `#model3CupRoot` (copa). Carrega os scripts na ordem. |
| `js/overlay.js` | **Orquestrador da saída**: busca o estado e decide o que mostrar em cada atualização (`renderScoreboard`). Desenha os modelos 1/2 e manda pedidos ao Modelo 3 (gol, cartão, VAR, estatística, tabelas, copa, escalação, apresentação), guardando os gols enquanto uma tela cheia está no ar. |
| `js/common.js` | Funções compartilhadas por painel e saída (`window.Placar`): períodos, relógio, retratos do Modelo 3 (`model3Snapshot`, `model3LineupSnapshot`, `model3IntroSnapshot`, `model3StatSnapshot`, `model3Aggregate`), cores dos times (`model3TeamColors`), escalação (`lineupLines`, `lineupPitch`, `benchLayout`), rótulos de cartão/VAR. |
| `js/model3-timelines.js` | **Gerado** pelo conversor: `window.PlacarModel3Timelines = { placar, entrando, fechando, aberto, golCasa, golFora, ... }` (27 projetos). Não editar à mão. |
| `js/model3-render.js` | **Motor de desenho** (`window.PlacarModel3Render`): `drawScene(ctx, scene, ms, bind)` desenha uma cena num instante; `valueAt` interpola os quadros-chave (curvas bezier); `fitFontSize`, `argbToCss`, `segmentTime`. |
| `js/overlay-model3.js` | **Placar do Modelo 3** (`window.PlacarModel3`): entrada/saída, fechado/aberto, relógio e período, gol (com e sem autor), cartões, substituição, VAR, acréscimo, cartão vermelho no placar, pênaltis, faixa de estatística. |
| `js/overlay-model3-lineup.js` + `js/model3-lineup-scene.js` + `js/model3-lineup-link.js` | Escalação do Modelo 3 (sequência por linha do campo + quadro final com reservas). |
| `js/overlay-model3-intro.js` + `js/model3-intro-link.js` | Apresentação dos times (pré-jogo). |
| `js/overlay-model3-table.js` + `js/model3-table-link.js` | Tabelas de classificação (mini de 10 linhas e completa de 20). |
| `js/overlay-model3-cup.js` + `js/model3-cup-link.js` | Copa: chave (quartas → final) e lista de confrontos de uma fase. |
| `js/standings.js` | Regras puras das tabelas (`window.PlacarStandings`). |
| `js/knockout.js` | Regras puras do mata-mata (`window.PlacarKnockout`). |
| `css/overlay.css`, `css/overlay-slim.css`, `css/overlay-model3.css` | Estilos da saída. |
| `fonts/`, `assets/` | Fonte Anton (OFL) e fundo padrão. As fontes do pacote Globo **não** vão no repositório: o usuário as coloca em `data/fonts`. |

### Painel — `public/`
| Arquivo | Função |
|---|---|
| `control.html` | Painel inteiro. Páginas (`data-page`): `live` (Ao vivo), `prepare` (Preparar jogo), `scenes` (Cenas do OBS), `library` (Banco esportivo), `settings` (Ajustes). |
| `js/control-core.js` | Núcleo do painel (`window.PlacarControl`): lê o estado, `queuePatch` (envia mudanças em lote), `toast`, navegação entre páginas, vínculo `data-bind` (campo ↔ caminho no estado). |
| `js/control-rules.js` | Regras puras do painel (`window.PlacarRules`): substituições/desfazer, efeitos das decisões do VAR, cenas no ar. |
| `js/live.js` | Página **Ao vivo**: placar, relógio, períodos, cartões, gol com autor, substituição, VAR, escalação, pênaltis, estatísticas, Tabelas (com classificação ao vivo), Apresentação, Copa. |
| `js/prepare.js` | Página **Preparar jogo**: jogo e alimentação, times (manual/Banco/Flashscore), competição, escalações. |
| `js/scenes.js` | Página **Cenas do OBS**: cenas, modelo do placar, posição, módulos (fundo, chat). |
| `js/settings.js` | Página **Ajustes**: controle remoto, alimentadores do Windows, backup, extensão do Flashscore. |
| `js/catalog.js` + `js/catalog-apply.js` | **Banco esportivo**: continentes, organizações, países, federações, competições, clubes/seleções, jogadores, técnicos; importação do Flashscore. |
| `js/catalog-standings.js` | Editor da tabela da competição (formato, desempate, faixas, grupos, classificação). |
| `js/catalog-knockout.js` | Editor do mata-mata da competição. |
| `css/control-base.css`, `css/live.css`, `css/prepare.css`, `css/scenes.css`, `css/catalog.css` | Estilos do painel. |

### Alimentadores
| Pasta | Função |
|---|---|
| `flashscore-extension/` | Extensão do Chrome/Edge. Lê a página do jogo aberta no Flashscore (placar, relógio, período, cartões) e envia para `/api/flashscore`. |
| `windows-feeder/` | Alimentador do Windows (lê o Flashscore sem o navegador aberto; importa times). |
| `android-app/` | App Android que lê o Flashscore no celular e envia para o servidor (pareamento com aprovação no painel). |

---

## 3. Fluxo de dados (como tudo conversa)

```
Painel (control.html) --POST /api/patch--> server.js --grava--> data/state.json
                                              |
Alimentadores --POST /api/flashscore-------->  |
                                              v
Saída (overlay.html) <---GET /api/state (repetido, com "revision")--- server.js
```

- **Estado único** com `revision` (número que aumenta a cada mudança). A saída consulta e só redesenha quando muda.
- **Pedidos de animação** viajam no estado como objetos `visual.*Show` com um `id` (normalmente `Date.now()`). A saída
  compara com o último `id` lido: id novo = tocar. **A primeira leitura só anota o id**, para não repetir animações
  antigas ao abrir a saída. Se o pedido for "Fixa", ele volta parado.
- Os **jogos** (`games.items`) e as **cenas/saídas** (`visuals`) permitem vários jogos e várias fontes no OBS; cada cena
  escolhe o modelo e o jogo.

### Endpoints do servidor
| Rota | Uso |
|---|---|
| `GET /api/state` | Estado completo (jogo ativo + `games`, `visuals`, `catalog`). |
| `POST /api/patch` | Mudança parcial (merge profundo). O servidor normaliza e valida tudo. |
| `POST /api/reset` | Volta ao padrão. |
| `/api/games` | Criar/escolher jogos. |
| `POST /api/flashscore` | Leitura dos alimentadores. |
| `/api/fonts` | Lista as fontes de `data/fonts`. |
| `/api/catalog/flashscore-team-preview` | Prévia de importação de time (elenco, técnico, escudo). |
| `/api/remote/*` | Pareamento e aprovação de aparelhos (link, request, approve, reject, revoke, devices, heartbeat, status, flashscore). |
| `/api/remote-panel/*` | Link temporário pela internet (start, stop, status). |
| `/api/windows-feeder/*` | Alimentador do Windows (assignments, report, restart, status). |

---

## 4. Formato do estado (principais campos)

```
{
  version, revision,
  match: {
    competition, competitionLogo, catalogCompetitionId, competitionSource,
    period,                  // PRE_GAME | WARMUP | FIRST_HALF | HALF_TIME | SECOND_HALF | EXTRA_FIRST |
                             // EXTRA_INTERVAL | EXTRA_SECOND | PENALTY_WAIT | PENALTIES | FINISHED
    scoreHome, scoreAway,
    aggregateEnabled, aggregateHomeBase, aggregateAwayBase, aggregateCupTie,
    additionalTime,          // acréscimo (0–99)
    clock: { seconds, running, startedAt, mode: 'countup'|'countdown'|'manual', precision, displayMode },
    round, stadium, city     // usados na apresentação dos times
  },
  teams: { home|away: { name, abbr, primary, secondary, textColor, crest, catalogTeamId, source, redCards,
                         stripColors /* faixinha 2–3 cores, por jogo */ } },
  penalties: { rounds: [{ id, name, home: [true|false|null ×5], away: [...] }], activeRoundId, cores..., autoEnter, autoExit },
  lineups: { home|away: { formation, coach, starters: [{ number, name, position, photo }], bench: [...] } },
  stats: { corners, shots, shotsOnTarget, possession, fouls, offsides, yellowCards, saves, custom: { name, home, away } },
  flashscore: { url, sync: { score, clock, period, redCards, additionalTime, teams... }, ... },
  visual: {
    x, y, scale, ..., scoreboardVisible, fontFamily, nameReveal,
    // Pedidos de animação (id novo = tocar):
    scorerShow, cardShow, subShow, varShow, introShow, statShow, tableShow, tableAuto, liveRounds, cupShow, goalTest
  },
  catalog: { continents, organizations, countries, federations, competitions, teams, players, coaches },
  games: { activeId, items: [...] },
  visuals: [ { id, name, template: 'default'|'simplified'|'tv', gameId, modules... } ]
}
```

### Competição no Banco (`catalog.competitions[]`)
```
{ id, name, logo, organizerType, organizerId, participantType, participantIds, guestIds,
  format: { template, points: { win, draw }, tiebreakers: [...], zones: [{ name, from, to, color }], groups: [{ id, name }] },
  standings: { main|<grupo>: [{ teamId, w, d, l, gf, ga, guaranteed? }] },
  manualOrder: { main|<grupo>: [teamId...] },
  round: { games: [...] },
  knockout: { enabled, startPhase: 'r64'|'r32'|'r16'|'qf', legs: { r64, r32, r16, qf, sf, final, third }, thirdPlace,
              ties: { <fase>: [{ id, homeId, awayId, leg1: {home,away}|null, leg2, penalties, winnerId }] } },
  externalIds: { flashscore, sofascore, scores365 } }
```
Time no Banco: `{ id, type, name, abbr, crest, primary, secondary, textColor, formation, playerIds, externalIds, ... }`.

---

## 5. Painel: páginas, cartões e botões

### Ao vivo (`data-page="live"`, `js/live.js`)
- **Placar:** gols −/+ de cada time, nome que aparece aos poucos (travar nome), cartões vermelhos no placar.
- **Relógio e período:** iniciar/pausar, ajustar, períodos (1T, INT, 2T, prorrogação, PEN, FIM), acréscimo.
- **Placar no ar:** Exibir/Retirar (`visual.scoreboardVisible`).
- **Gol com autor** (`visual.scorerShow` com `withGoal`): escolhe o jogador e toca a animação de gol com o nome.
- **Cartões** (`visual.cardShow`): amarelo, vermelho, segundo amarelo, com jogador e foto.
- **Substituição** (`visual.subShow`): até 5 pares; atualiza a escalação (com Desfazer).
- **VAR** (`visual.varShow`): checagem (fica no ar) → decisão (gol confirmado/anulado, pênalti marcado/cancelado,
  cartão vermelho, cartão cancelado, erro de identidade, escanteio corrigido, decisão mantida, texto livre). As decisões
  mexem no placar e nos cartões. O selo VAR fica no lugar do escudo e o escudo do time vai na ponta da faixa.
- **Escalação:** Completa, Quadro, Dois times, Titulares, Reservas, Repetir, Ocultar, Avançar, Automático.
- **Pênaltis:** rodadas de cobranças (acerto/erro), abrir/fechar a disputa.
- **Estatísticas** (`visual.statShow`): escanteios, finalizações, no gol, posse, faltas, impedimentos, amarelos, defesas,
  personalizada e Soma dos placares (agregado); tempo ou Fixa.
- **Tabelas** (`visual.tableShow`): competição, grupo, Mini/Completa, recorte (Página, Primeiros, Times do jogo,
  Escolher times, Todas em sequência), Classificação ao vivo (jogos da rodada, ▲▼, aviso automático `visual.tableAuto`,
  Fechar rodada).
- **Apresentação dos times** (`visual.introShow`).
- **Copa** (`visual.cupShow` / `statShow` com `key: 'tie'`): Chave, Confrontos da fase, Confronto do jogo, aviso do jogo
  reconhecido e Gravar resultado.

### Preparar jogo (`js/prepare.js`)
Passos: Jogo (nome, alimentação, link do Flashscore), Times (fonte Manual/Banco/Flashscore por lado, cores, faixinha),
Competição (nome, logo, agregado anterior, rodada, estádio, cidade), Escalações.

### Cenas do OBS (`js/scenes.js`)
Lista de cenas (saídas), "Tornar principal", Modelo e jogo (Modelo 1/2/3), posição/escala, módulos (fundo, chat BotRix),
links para copiar no OBS.

### Banco esportivo (`js/catalog*.js`)
Etapas: entidades (continentes, organizações, países, federações), competições (participantes, IDs nas plataformas,
formato da tabela, classificação, mata-mata), clubes e seleções (escudo, cores, elenco, importação do Flashscore),
jogadores e técnicos.

### Ajustes (`js/settings.js`)
Controle remoto (aparelhos autorizados), link temporário pela internet, alimentadores do Windows, backup/restauração,
extensão do Flashscore, restaurar padrão.

---

## 6. Modelo 3 (TV): como as animações funcionam

### 6.1 Origem: projetos do Alight Motion
Pasta do pacote (fora do repositório): `Pacote Gráfico de Futebol da Globo 2025 Completo_ - MFB/Pacote gráfico/*.xml`.
O conversor (`scripts/alight-para-timeline.js`) transforma cada XML numa **cena**:

```
scene = { width: 1920, height: 1080, duration (ms), layers: [Layer...] }
Layer = { id, kind: 'shape'|'text'|'group'|'image', label, start, end (ms), parent?,
          tracks: { location: [{ t, v: [x,y,z], ease }], scale, rotation, opacity, fillColor },
          size: [meia-largura, meia-altura],      // ATENÇÃO: os tamanhos do Alight são METADES
          shape?: 'rect'|'circle'|'polygon', points?, fill: { type: 'color'|'gradient'|'image', color|from,to,... },
          text?: { content, font, size, align, wrap },
          scene?: (cena do grupo, com tempos próprios), pivot?, clip?, cut?, mask? }
```
- Interpolação dos quadros-chave com curvas bezier do Alight (`valueAt`).
- Grupos (`embedScene`) têm cena própria, com deslocamento de tempo (`inTime`); `blending="exclude"` vira recorte; máscara
  de forma recorta as camadas de baixo.
- Conta da posição de um grupo: `p' = location + pivot + scale × (p − [W/2, H/2] − pivot)`.
- Cores no formato ARGB `#AARRGGBB`.

Projetos convertidos (`window.PlacarModel3Timelines`):

| Chave | XML de origem | Uso |
|---|---|---|
| `placar` | Placar (PNG) | Placar fechado parado |
| `entrando` / `fechando` | GC do Placar (Entrando/Fechando) | Entrada e saída do placar |
| `aberto` | Placar (Aberto) | Placar aberto (nomes completos) |
| `golCasa` / `golFora` | GC de Gol (CAS/FOR) | Gol sem autor |
| `golJogadorCasa` / `golJogadorFora` | GC de Gol (JC/JG) | Gol com autor |
| `rcEntrando` / `rcSaindo` | Placar (RC entrando/saindo) | Cartão vermelho no placar |
| `acrescimo*` (6 projetos) | Acréscimo (...) | Caixa do acréscimo (com e sem cartão vermelho) |
| `penaltis` | Pênaltis (PNG) | Placar de pênaltis |
| `escalacao` | Escalação | Escalação |
| `informacoes` / `informacoesPct` | Informações | Faixa de estatística (e Confronto do jogo) |
| `soma` | Soma dos Placares | Agregado |
| `cartaoAmarelo` / `cartaoVermelho` | Cartão Amarelo/Vermelho | Cartões, substituição (base) e VAR (base) |
| `substituicao` | Substituição | Substituição |
| `apresentacao` | Apresentação dos times | Pré-jogo |
| `miniTabela` / `tabela` | Mini tabela / Tabela (Campeonato) | Classificação |
| `mataMata` | Tabela do mata mata (Quartas) | Chave da copa |

### 6.2 Motor de desenho (`model3-render.js`)
`drawScene(ctx, scene, ms, bind)` percorre as camadas em ordem, aplica o transform (posição, giro, escala, pivô, pai) e
desenha formas, textos e imagens. Os **ganchos (`bind`)** permitem trocar o conteúdo sem mexer na cena:

| Gancho | O que faz |
|---|---|
| `text(layer, original)` | Troca o texto (ex.: "CAS" → sigla do time). |
| `fill(layer, original, ctx)` | Troca a cor. |
| `gradient(layer, from, to)` | Troca o degradê (cores do time). |
| `image(layer, ctx)` | Imagem de uma forma com preenchimento de imagem (escudo, foto). |
| `hidden(layer)` | Esconde a camada. |
| `offset(layer)` | Desloca em pixels de tela. |
| `extent` / `extentY` | Muda a largura/altura de uma forma (caixas que crescem). |
| `shiftX`, `fitWidth`, `drawn` | Ajustes de texto (recuo, largura máxima, desenho extra depois do texto). |
| `layerTime(layer, ms)` | Tempo próprio de uma camada (ex.: selo do VAR parado). |
| `font`, `weight`, `scale`, `capHeight`, `tint` | Fonte, peso, escala, altura das maiúsculas, tingimento. |

### 6.3 Placar (`overlay-model3.js`, `window.PlacarModel3`)
- **Estados:** escondido → `entrando` → fechado parado (`placar`) ⇄ aberto (`aberto`, com `OPEN_HOLD` de 6 s) → `fechando`.
- **Fila de gols** (`goalQueue`): `playGoal(side, before, after)` toca `golCasa`/`golFora`; com autor, `golJogador*`
  (segmentos `[0–1550]` e `[3800–fim]`). `cancelGoals` remove gols da fila quando o placar diminui.
- **Relógio e período** desenhados por cima da cena (caixa do período cresce para INT/PRÉ/PEN/FIM).
- **Cartões:** `playCard` (amarelo/vermelho/segundo amarelo; nome até 300 px).
- **Substituição:** `playSubstitution` (sai/entra, nomes até 250 px).
- **VAR:** `varCheck` (fica parado), `varDecision` (troca emendada checagem → decisão), `varClear`. Usa o projeto
  `cartaoAmarelo` com selo VAR (`VAR_CREST_IN` 1100 ms, saída 4300 ms).
- **Acréscimo e cartão vermelho:** projetos `acrescimo*` e `rc*`.
- **Pênaltis:** marcas por cobrança (`PENALTY_MARK_X`), entrada de 800 ms.
- **Faixa de estatística:** `showStat(data, segundos, fixa)`, `updateStat(data)` (troca o conteúdo sem reanimar),
  `hideStat()`. Tempos: Informações `[1716 entrada, 8616 saída, 8999 fim]`; Soma `[760, 10616, 10899]`.
- `suspend(true)` esconde o placar enquanto uma tela cheia (escalação, apresentação, tabela completa, copa) está no ar;
  `hide(done)` toca a saída e chama `done`.

### 6.4 Telas cheias (cada uma com controlador + "link")
O **controlador** (`overlay-model3-*.js`) desenha e controla o tempo (entrar → parar → sair). O **link**
(`model3-*-link.js`) lê o pedido do estado, tira o placar, inicia a tela, guarda os gols e devolve o placar no fim.

| Tela | Controlador | Link | Pedido |
|---|---|---|---|
| Escalação | `overlay-model3-lineup.js` (+ `model3-lineup-scene.js` monta as posições) | `model3-lineup-link.js` | módulo de escalação da cena |
| Apresentação | `overlay-model3-intro.js` | `model3-intro-link.js` | `visual.introShow` |
| Tabelas | `overlay-model3-table.js` (canvas próprio) | `model3-table-link.js` | `visual.tableShow`, `visual.tableAuto` |
| Copa | `overlay-model3-cup.js` (canvas próprio) | `model3-cup-link.js` | `visual.cupShow` |

Detalhes:
- **Mini tabela:** entra com o placar no ar; tempos `{ inEnd 1720, outFrom 12950 }`. Linhas por altura, faixas coloridas,
  "•" de vaga garantida, selos ▲▼ da classificação ao vivo.
- **Tabela completa:** o projeto é parado (camadas 16–2048 ms). Fica num instante fixo (1000 ms) e entra com uma "cortina":
  título aos 0–500 ms, linhas uma a uma (início 300 ms, +60 ms por linha, 450 ms cada); sai esmaecendo em 400 ms.
- **Copa:** chave = projeto `mataMata`; lista = montada com as peças da chave (bloco do mandante + bloco espelhado);
  cortina por confronto (300 ms + 90 ms cada, 450 ms); até 16 confrontos por tela.

---

## 7. Regras puras (sem desenho — fáceis de portar)

### `common.js` (`window.Placar`)
Períodos e rótulos, relógio (`clockSeconds`, `formatClock`), `model3Snapshot` (tudo que o placar precisa: siglas, cores,
placar, período, relógio, acréscimo, cartões vermelhos, pênaltis), `model3TeamColors(primary)` → `{ light, dark, strip, shine }`,
`lineupLines` (divide os titulares em linhas pelo esquema 4-3-3 etc.), `model3StatSnapshot`, `model3Aggregate`.

### `control-rules.js` (`window.PlacarRules`)
`applySubstitutions`/`undoSubstitutions`, `varDecisionEffect` (efeito de cada decisão no placar/cartões),
`varChainedCard`, `onAirScenes`.

### `standings.js` (`window.PlacarStandings`)
`TEMPLATES` (Brasileirão, Champions, Libertadores, Liga, Em branco), `TIEBREAKERS`, `applyTemplate`,
`standingsTable` (P = 3V+E, J, SG; desempate por critérios; ordem manual em empate total), `tableSlice` (recortes),
`liveRound` (tabela ao vivo = oficial + jogos ao vivo/encerrados), `closeRound`, `tableSnapshot`, `positionsChanged`.

### `knockout.js` (`window.PlacarKnockout`)
Fases `r64, r32, r16, qf, sf, final` (+ `third`); confronto `i` → confronto `floor(i/2)` da fase seguinte.
`tieResult` (agregado → pênaltis; sem gol fora; vencedor manual), `resolveKnockout` (avanço automático),
`bracketSnapshot`, `phaseSnapshot`, `broadcastTie` (reconhece o jogo da transmissão: ida, volta invertida, pênaltis),
`liveKnockout`, `recordBroadcast`, `tieStripRows`, `aggregateBase`.

---

## 8. Alimentadores (de onde vêm os dados)

- **Flashscore (extensão)** — `flashscore-extension/content.js` lê o DOM da página do jogo e envia placar, relógio,
  período, cartões vermelhos e acréscimo para `POST /api/flashscore`. O servidor aplica só o que estiver ligado em
  `flashscore.sync` (etiqueta AUTO no painel). Uma leitura falha não zera o placar.
- **Windows** — `windows-feeder/` (`manager.js`, `reader.js`, `team-reader.js`, `team-importer.js`).
- **Android** — `android-app/` (`MainActivity.java`, `ConnectionService.java`, `assets/flashscore-reader.js`).
- **Banco esportivo** — fonte "Banco" por time/competição em Preparar jogo.
- Planejado: SofaScore pela extensão; casamento por IDs das plataformas (`externalIds`).

---

## 9. Testes e verificação

- `node --test` (ou `./runtime/node.exe --test`): mais de 320 testes. Usam `vm` com um **canvas falso** (Proxy que
  guarda os textos desenhados) para checar o que cada tela escreve, a ordem e os tempos.
- `npm run check`: confere a sintaxe de todos os JS.
- Cada controlador tem `drawAt(...)` (desenha um instante fixo) e `debug()` para conferência.

---

## 10. Notas para portar para o PES 21 (projeto separado)

O PES 21 não abre páginas web. O porte é um **projeto novo** que reaproveita os **dados, regras, medidas e tempos**, não
o código de navegador. O que dá para levar:

1. **Formato do estado** (seção 4): placar, período, relógio, acréscimo, cartões, escalações, estatísticas. No PES, os
   dados viriam do próprio jogo (ex.: via mod/Lua do Sider, se disponível) em vez do painel.
2. **Linhas do tempo do Modelo 3** (`public/js/model3-timelines.js`): JSON com posições, escalas, opacidades, cores e
   tempos de cada camada em 1920×1080. Elas servem de "partitura" para recriar as animações em outro motor (textura +
   transformações por quadro). Lembre: tamanhos são metades; cores em ARGB.
3. **Motor de desenho** (`model3-render.js`): a lógica de interpolação (`valueAt` com bezier) e de transform (pai, pivô,
   escala, grupos com cena própria) é o que precisa ser reimplementado no destino.
4. **Ganchos de conteúdo** (seção 6.2): a lista de trocas (sigla, cores do time, escudo, números, nomes) diz exatamente
   o que é dinâmico em cada projeto.
5. **Regras puras** (seção 7): tabelas, mata-mata, agregado, VAR, substituições — independentes de tela.
6. **Fontes e imagens:** fontes do pacote Globo (Globotipo) só pela pasta do usuário; escudos vêm do Banco (data URL).
7. **Sem logo da emissora** (decisão do projeto): o Modelo 3 segue o pacote, sem marca da Globo.

Arquivos mais importantes para entregar a outra IA, em ordem: este documento, `public/js/model3-render.js`,
`public/js/overlay-model3.js`, `public/js/common.js`, `scripts/alight-para-timeline.js`, `public/js/model3-timelines.js`
(grande), `public/js/standings.js`, `public/js/knockout.js`, `data/default-state.json`, `LEIA-ME.txt`.
