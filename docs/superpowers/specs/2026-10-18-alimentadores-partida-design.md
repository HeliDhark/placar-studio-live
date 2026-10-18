# Alimentadores — Parte 1: Partida ao Vivo (Cronômetro, Acréscimos, Escalação, Gols e Substituições)

Data: 2026-10-18. Branch: `alimentadores-partida`. Roadmap: item 3 (Parte 1) de `docs/superpowers/roadmap-modelo-3.md`.

## Objetivo

Fazer o alimentador do Flashscore (extensão do navegador, alimentador do Windows e app Android) cuidar sozinho dos 5 pontos principais durante a transmissão ao vivo:
1. **Cronômetro e acréscimos contínuos** (com segundos correndo na tela, suporte a jogos que mostram `MM:SS` ou `MM'` no Flashscore e leitura correta dos acréscimos `45+X` / `90+X`).
2. **Escalação automática atualizada para o novo layout do Flashscore** (`wcl-*` / `fp-*`), voltando sozinha para a aba *Resumo* depois de ler a escalação e cruzando os jogadores com o **Banco esportivo** (pelo `externalId` ou pelo nome/número) para preencher número, posição e foto.
3. **Gols automáticos com autor**: ler os gols na aba *Resumo* (autor, minuto, placar do lance e ID do jogador no Flashscore), cruzar com a escalação/Banco e, quando o botão **Automático** do Gol com autor estiver ligado, esperar até ~5 s pelo nome do jogador na página antes de tocar o GC completo com número, nome e foto (ou tocar o gol simples se o nome não vier em 5 s).
4. **Substituições automáticas**: ler as substituições na aba *Resumo* (quem saiu e quem entrou, agrupando trocas do mesmo lado/minuto em uma leva de até 5 pares), atualizar a escalação do jogo automaticamente e, quando o botão **Automático** da Substituição estiver ligado, disparar a faixa de substituição no Modelo 3.

## Decisões do usuário

- Ordem de prioridade dos alimentadores: começar pelos 5 pontos da partida ao vivo (**gols automáticos, escalação, cronômetro, acréscimos e substituição**).
- Tanto o **Gol com autor** quanto a **Substituição** têm um botão **Automático** no painel Ao vivo:
  - **Ligado:** a animação com o nome do jogador já entra na tela da transmissão sozinha.
  - **Desligado:** o alimentador preenche/atualiza a escalação e deixa o jogador/substituição pronto no painel para o operador disparar quando quiser.
- Cronômetro automático deve rodar os segundos continuamente (`MM:SS`) na tela, aproveitando os segundos exatos quando o Flashscore fornecer (`79:44`) e mantendo o relógio correndo suavemente entre as leituras.

## 1. Cronômetro e Acréscimos

### Leitura na página (`flashscore-extension/content.js`, `windows-feeder/reader.js`, `android-app/.../flashscore-reader.js`)
- O elemento `.eventTime` no Flashscore pode trazer:
  - Segundos exatos: `"79:44"`, `"90:00"`
  - Minutos com acréscimo embutido ou separado: `"45+2"`, `"90+4'"`, ou `"90:00"` + `.addedTime` (`"+4:12"` ou `"+4'"`).
- O leitor separa o tempo principal e o tempo extra e envia:
  - `clock`: tempo total corrido (ex.: `"45+2"` vira `"47:00"` se em minutos; `"90:00"` + `"+1:15"` vira `"91:15"` se em segundos).
  - `clockPrecision`: `'seconds'` quando a leitura tem `:SS`, ou `'minutes'` quando só tem minutos inteiros.
  - `stoppageActive`: `true` quando o tempo está em acréscimo (`45+...`, `90+...`, `105+...`, `120+...` ou `.addedTime` presente).
  - `additionalTime`: placa de acréscimo anunciada quando informada separadamente; não confunde o minuto corrido (`+2` de `45+2'`) com a placa fixa de acréscimos se o operador já digitou a placa manual (ex.: `+5`).

### Sincronização no servidor (`server.js`)
- `parseClockReading(value, precisionHint)` passa a aceitar:
  - `MM:SS` (ex.: `"79:44"` → `4784 s`, `precision: 'seconds'`)
  - `MM+A:SS` (ex.: `"90+1:15"` → `5475 s`, `precision: 'seconds'`)
  - `MM+A` / `MM+A'` (ex.: `"45+2'"` → `2820 s`, `precision: 'minutes'`)
  - `MM` / `MM'` (ex.: `"23'"` → `1380 s`, `precision: 'minutes'`)
- **Relógio correndo (`running: true`):**
  - Em períodos cronometrados (`FIRST_HALF`, `SECOND_HALF`, `EXTRA_FIRST`, `EXTRA_SECOND`), quando `sync.clock !== false`, o servidor grava o relógio com `running: true`, `mode: 'countup'` e `precision: 'seconds'` (para que a saída mostre `MM:SS` correndo segundo a segundo).
  - Para não "pular" a cada leitura repetida do mesmo minuto:
    - Se a leitura tem `precision: 'seconds'`, sincroniza `seconds` e `startedAt = now` sempre que a diferença para o tempo atual calculado (`clockSeconds`) for maior que 2 segundos.
    - Se a leitura tem `precision: 'minutes'` (ex.: Flashscore mostra `23'` que no futebol é o minuto 23, ou seja, de `22:00` a `22:59`, ou `23:00` a `23:59` conforme convenção do jogo: `observedClock.seconds`), se o relógio local já estiver rodando dentro do mesmo minuto (`Math.floor(atual / 60) === Math.floor(lido / 60)`), mantém o `startedAt` atual sem zerar os segundos; só reancora quando o minuto mudar!
  - Em períodos parados (`PRE_GAME`, `HALF_TIME`, `EXTRA_INTERVAL`, `PENALTY_WAIT`, `PENALTIES`, `FINISHED`), `running: false`.

## 2. Escalação e Casamento com o Banco Esportivo

### Novo HTML da aba Formações no Flashscore
- O leitor (`currentLineupData` / `lineupData`) passa a ler tanto o layout novo (`wcl-*` / `fp-*`) quanto o antigo (`.lf__*`):
  - Esquema tático: `.fp-headerFormation_vNhzH`, `[data-testid="wcl-headerSection-custom"]` ou `.lf__formationHeader` (primeiro esquema = casa, segundo = visitante).
  - Seções por `[data-testid="wcl-headerSection-text"]` + `nextElementSibling` (`[class*="wcl-sidesBox_"]`):
    - `TITULARES` (e, se o jogo já tiver substituições e o Flashscore separar em `JOGADORES SUBSTITUÍDOS`, reconstitui ou lê os 11 em campo).
    - `RESERVAS`
    - `TÉCNICOS`
  - Para cada jogador (`[data-testid^="wcl-lineupsParticipantGeneral"]`):
    - `number`: texto de `[class*="wcl-number_"]`
    - `name`: texto de `[class*="wcl-name_"]` (removendo `(G)`, `(C)`)
    - `externalId`: extraído do link `a[href*="/jogador/"]` (`/jogador/slug/ID/` → `ID`) quando presente
    - `position`: posição pela linha do campo (`.fp-formation_*`) ou pelo esquema tático (`formationPositions`).

### Leitura sem perder a aba Resumo
- Na extensão e no alimentador do Windows:
  - Quando a escalação ainda não foi lida para o jogo atual, o leitor clica na aba *Formações* (`equipes`), aguarda a leitura dos titulares/reservas e, assim que captura os dados, **guarda a escalação em cache na memória da página e clica de volta na aba Resumo** (`resumo-de-jogo`).
  - Assim, todas as leituras seguintes já enviam a escalação completa junto com os gols, cartões e substituições da aba *Resumo*!

### Casamento com o Banco Esportivo (`server.js`)
- Também lê `homeExternalId` e `awayExternalId` dos links dos times no cabeçalho (`.duelParticipant__home a[href*="/equipe/"]` → ID) e `competitionExternalId` do breadcrumb.
- Quando o time no jogo ainda não tem `catalogTeamId` (ou está em modo Flashscore/Banco) e existe um time no `catalog.teams` com `externalIds.flashscore === externalId` (ou mesmo nome normalizado), associa ou usa esse time do Banco para buscar o elenco (`bankRoster`).
- Em `applyAutomaticLineups`: para cada jogador lido na escalação do Flashscore, procura no elenco do time no Banco:
  1. Mesmo `externalIds.flashscore` (ou `externalId` salvo na importação do elenco)
  2. Mesmo número de camisa (`membership.number === player.number`)
  3. Mesmo nome/sobrenome normalizado (ex.: `"Schick P."` casa com `"Patrik Schick"` ou `"Schick"`).
- Quando encontra o jogador no Banco: preenche `catalogPlayerId`, `photo` (foto do vínculo ou do jogador), `position` e mantém o número da camisa.

## 3. Gols Automáticos com Autor

### Leitura dos gols na aba Resumo
- Nos leitores (`content.js`, `reader.js`, `flashscore-reader.js`), nova função `goalIncidentsData()`:
  - Percorre `.smv__participantRow` que tenham o ícone de gol (`[data-testid*="goal" i]`, `.soccer-ball`, `.soccer-ball-own`, `[class*="goal" i]`, exceto gol anulado/pênalti perdido).
  - Para cada gol, extrai:
    - `key`: chave estável do lance (ex.: `${side}|${minute}|${scoreText}|${externalId || normalizedName}`)
    - `side`: `'home'` (`smv__homeParticipant`) ou `'away'` (`smv__awayParticipant`)
    - `minute`: texto do minuto (ex.: `"14'"`, `"76'"`, `"90+2'"`)
    - `playerName`: nome em `.smv__playerName` ou primeiro link `/jogador/` (ex.: `"Schick P."`)
    - `playerExternalId`: ID extraído do `href` `/jogador/.../ID/` (ex.: `"WzQQSSfc"`)
    - `assistName`: segundo link `/jogador/` quando houver.
- Envia `goals: GoalIncident[]` no payload do Flashscore.

### Botão "Automático" e espera de até 5 s pelo autor (`server.js` + `live.js`)
- Novo campo em `game.flashscore.sync`: `scorerAuto: true` (padrão `true`), controlado por um botão **"Automático"** na linha "Gol com autor" do painel Ao vivo (e salvo por jogo).
- Quando o placar lido do Flashscore aumenta em relação ao placar do jogo (ex.: `scoreHome` passa de `1` para `2`):
  - O servidor procura um gol novo do lado correspondente em `payload.goals` (que ainda não esteja em `game.flashscore.seenGoalKeys`).
  - Resolve o jogador cruzando `playerExternalId` / `playerName` com a escalação do jogo (`starters` + `bench`) e com o elenco do time no Banco (`catalog.players`), obtendo `{ catalogPlayerId, number, name }`.
  - **Se o autor já veio na mesma leitura:**
    - Atualiza `match.scoreHome` / `match.scoreAway`, marca o gol em `seenGoalKeys`, grava `game.flashscore.lastScorer = { side, catalogPlayerId, number, name, minute }` e, se `sync.scorerAuto !== false`, já emite `visual.scorerShow = { id: Date.now(), side, catalogPlayerId, number, name, withGoal: true }` — fazendo o Modelo 3 tocar `playGoalWithScorer` (GC de gol já com número, nome e foto)!
  - **Se o placar subiu mas o nome do autor ainda não apareceu na lista (`sync.scorerAuto !== false`):**
    - O servidor guarda o aumento em `pendingFlashscoreGoals.get(game.id)` por até **5 000 ms** sem subir `match.scoreHome`/`scoreAway` ainda.
    - Se dentro desses 5 s chegar uma leitura com o autor do gol: aplica o placar + `visual.scorerShow` (`withGoal: true`) juntos!
    - Se passarem os 5 s sem o nome aparecer: um timer aplica o novo placar sozinho (tocando o gol simples sem atrasar mais a transmissão). Se o nome aparecer só depois disso, com `scorerAuto` ligado, envia `visual.scorerShow` (`withGoal: false`) para mostrar a tarja do autor em seguida.
  - **Se `scorerAuto` estiver desligado:**
    - O placar sobe na hora (gol simples), e `game.flashscore.lastScorer` deixa o jogador já selecionado na linha "Gol com autor" do painel para o operador clicar se quiser.
  - **Se o placar diminuir (gol anulado pelo VAR):**
    - Cancela qualquer gol pendente daquele lado e atualiza o placar imediatamente (o que já aciona `cancelGoals()` no overlay).

## 4. Substituições Automáticas

### Leitura das substituições na aba Resumo
- Nos leitores (`content.js`, `reader.js`, `flashscore-reader.js`), nova função `substitutionIncidentsData()`:
  - Percorre `.smv__participantRow` que tenham o ícone de substituição (`[data-testid="wcl-icon-incidents-substitution"]`, `.substitution-ico`, `[class*="substitution" i]`).
  - Em cada linha:
    - `side`: `'home'` ou `'away'`
    - `minute`: minuto do lance (ex.: `"59'"`, `"77'"`)
    - Quem **entra** (`inName`, `inExternalId`): link `.smv__playerName:not(.smv__subDown)` (primeiro jogador)
    - Quem **sai** (`outName`, `outExternalId`): link `.smv__subDown` (segundo jogador)
    - `key`: `${side}|${minute}|${outExternalId || outName}|${inExternalId || inName}`
- Envia `substitutions: SubIncident[]` no payload do Flashscore.

### Atualização da escalação e botão "Automático" (`server.js` + `live.js`)
- Novo campo em `game.flashscore.sync`: `subAuto: true` (padrão `true`), controlado por um botão **"Automático"** na linha "Substituição" do painel Ao vivo.
- Na primeira conexão com uma página de jogo em andamento, se o jogo já tiver substituições anteriores no histórico e a escalação acabou de ser lida do início, aplica as substituições na escalação silenciosamente (para que os 11 em campo reflitam quem está jogando agora), sem disparar animação de substituições passadas.
- Para cada **nova** substituição detectada durante a partida (não presente em `game.flashscore.seenSubKeys`):
  - Agrupa todas as substituições novas do mesmo `side` naquela leitura (até 5 pares, ex.: troca dupla aos `77'`).
  - Casamento com a escalação do lado (`game.lineups[side]`):
    - Localiza quem saiu em `starters` (por `externalId`, `catalogPlayerId`, número ou nome/sobrenome).
    - Localiza quem entrou em `bench` ou no elenco do Banco (ou cria a entrada com os dados lidos caso o time não tenha reservas cadastrados).
    - Aplica a troca na escalação (mesma regra de `applySubstitutions`: `starters[slot]` recebe quem entrou com a posição de quem saiu; quem saiu vai para `subbedOff`; registra em `subLog`).
  - Se `sync.subAuto !== false`, emite `visual.subShow = { id: Date.now(), side, pairs }` para o Modelo 3 tocar a animação de substituição na tela!
  - Se `sync.subAuto === false`, atualiza a escalação e deixa os pares preenchidos/registrados no painel sem disparar o GC automaticamente.

## Entregas

Como são 4 blocos bem definidos, faremos em entregas curtas e testáveis:
- **Entrega 1 (v1.0.44):** Cronômetro contínuo (`MM:SS` correndo), leitura de acréscimos (`45+X` / `90+X` / segundos) e atualização do leitor de Escalação do Flashscore para o layout novo (`wcl-*`) com retorno automático para a aba *Resumo* + casamento de jogadores com o Banco esportivo.
- **Entrega 2 (v1.0.45):** Gols automáticos com autor (leitura dos gols no Resumo, espera de até 5 s pelo autor, botão "Automático" na linha de Gol com autor) + Substituições automáticas (leitura no Resumo, atualização da escalação em levas e botão "Automático" na linha de Substituição).

## Testes

- `parseClockReading` e sincronização do relógio: `79:44`, `45+2'`, `90+3:10`, relógio em minutos mantendo os segundos correndo sem zerar dentro do mesmo minuto, acréscimo sem resetar para `PRÉ-JOGO`.
- Leitor de escalação no layout novo (`wcl-headerSection-text` + `wcl-lineupsParticipantGeneral`) e casamento com jogadores do Banco (`externalId`, número e sobrenome abreviado tipo `"Schick P."` ↔ `"Patrik Schick"`).
- Gols automáticos: gol com autor na mesma leitura (`withGoal: true`), gol que espera até 5 s pelo nome do autor, timeout de 5 s tocando gol simples, cancelamento se o placar diminuir, modo manual (`scorerAuto: false`).
- Substituições automáticas: leitura de quem entra (`smv__playerName`) e quem sai (`smv__subDown`), agrupamento de troca dupla no mesmo minuto, atualização de `starters`/`bench`/`subbedOff` e emissão de `visual.subShow` quando `subAuto: true`.
