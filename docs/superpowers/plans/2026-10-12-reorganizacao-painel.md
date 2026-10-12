# Reorganização do painel: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objetivo:** reorganizar o painel em cinco áreas: Ao vivo numa tela só, Preparar jogo em 4 passos, Cenas do OBS com cena principal, Banco e Ajustes. Inclui a regra "mexeu à mão, fica manual", a escolha de fonte por lado e a correção do relógio zerando.

**Arquitetura:**
- O servidor ganha campos aditivos no estado, normalizados em `migrateState`, e `applyFlashscore` passa a respeitar sync por lado e por grupo.
- No cliente, a lógica pura sai do DOM e vai para dois módulos testáveis com `vm`: `control-rules.js` e `catalog-apply.js`.
- O `control.js` (cerca de 1.640 linhas) é dividido em `control-core.js` e um script por área.
- Cada área é reconstruída sobre essa base, sempre com o app funcionando ao fim de cada tarefa.

**Tecnologias:** Node 18+ (o runtime vem em `runtime/node.exe`), `node:test`, HTML/CSS/JS sem bundler e sem framework, e o `ws` já existente.

**Desenho de referência:** `docs/superpowers/specs/2026-10-12-reorganizacao-painel-design.md`. Os esboços aprovados (`ao-vivo.html`, `preparar.html`) estão em `scratchpad/.superpowers/brainstorm/825-1791804351/content/`.

## Regras globais

- Compatibilidade: os links `overlay.html?visual=…`, o `data/state.json` e os backups da 1.0.27 continuam funcionando. O `overlay.js` e o `overlay.html` **não mudam**.
- Mudanças no estado são só aditivas e normalizadas em `migrateState` (`server.js`).
- Nomes na interface: "Jogo" (nunca "Partida") e "Cena" (nunca "Visual"). No código e no estado continuam `games` e `visuals`.
- Menu, nesta ordem: **Ao vivo · Preparar jogo · Cenas do OBS · Banco esportivo · Ajustes**.
- Ao vivo sem rolagem a **1366×768** no PC e a **390×844** no celular.
- O layout de celular vale abaixo de **760 px** de largura, com botões de no mínimo **44 px** de altura.
- Grupos AUTO: `score`, `redCards`, `clock`, `period`, `additionalTime`, `homeTeam`, `awayTeam`, `competition`.
- Atalhos mantidos: **Espaço** inicia ou pausa o relógio, e **F12** retira o placar.
- Sem dependências novas. Scripts carregados por `<script>` em `control.html`, com `?v=1.0.28`.
- Os testes rodam com `./runtime/node.exe --test`, e o `npm run check` precisa passar. A lista do `check` em `package.json` deve incluir todo arquivo JS novo.
- A versão passa para **1.0.28** em `package.json`, no log do `server.js`, no `LEIA-ME.txt` e nos `?v=` (Task 12).

## Pontos de atenção na revisão

1. **Backup antigo com o Banco num lado só** (`sync.teams=false` e `catalogTeamId` só na casa): a migração deve dar `home.source='catalog'` e `away.source='manual'`, e não ligar o Flashscore sozinho. *(Teste na Task 1.)*
2. **Leitura do Flashscore chegando logo depois de um clique manual:** o valor manual permanece, porque o patch leva `sync.<grupo>=false` junto com o valor. *(Teste na Task 2.)*
3. **Cena principal excluída:** `mainId` cai para a primeira cena, e o seletor "na Cena X" da escalação também. *(Testes nas Tasks 1 e 3.)*
4. **Iniciar o relógio quando ele estava no modo `manual`** (vindo do Flashscore): passa a contar crescente a partir do tempo atual, sem dar o erro "troque o modo". *(Teste na Task 3.)*
5. **Nomes longos de time no celular (390 px):** cortados com reticências, sem rolagem horizontal. *(Verificação na Task 8.)*

---

### Task 0: Repositório git e cópia de segurança

**Arquivos:** `.gitignore` (criar)

- [ ] **Step 1:** copie a pasta `Placar-Studio-Live-1.0.27` inteira para `Placar-Studio-Live-1.0.27-backup-antes-reorganizacao`, ao lado dela.
- [ ] **Step 2:** crie o `.gitignore` com `node_modules/`, `data/state.json`, `data/server.pid`, `data/windows-feeder-profile/`, `runtime/`, `tools/` e `.superpowers/`.
- [ ] **Step 3:** rode `git init && git add -A && git commit -m "chore: estado inicial 1.0.27 com correção de CORS"`.
- [ ] **Step 4:** rode `./runtime/node.exe --test`. Esperado: `# pass 48`, `# fail 0`.

---

### Task 1: Migração dos novos campos do estado

**Arquivos:**
- Alterar: `server.js`, em `defaultFlashscore`, `defaultTeams` e `migrateState` (cerca das linhas 301-584)
- Testes: `test/server.test.js`

**Interfaces produzidas** (campos no estado devolvido por `/api/state`):
- `state.visuals.mainId: string`: id de uma cena existente.
- `game.flashscore.sync.additionalTime: boolean`, `.homeTeam: boolean`, `.awayTeam: boolean`.
- `game.teams.home.source` e `game.teams.away.source`: `'flashscore'|'catalog'|'manual'`.
- `game.match.competitionSource`: `'flashscore'|'catalog'|'manual'`.

- [ ] **Step 1: escreva os testes que falham**

```js
test('migra campos de fonte e sync por lado sem mudar o comportamento', async () => {
  const state = await json('/api/state');
  const game = state.games.items[0];
  assert.equal(state.visuals.mainId, 'visual_1');
  assert.equal(game.flashscore.sync.additionalTime, true);
  assert.equal(game.flashscore.sync.homeTeam, true);
  assert.equal(game.flashscore.sync.awayTeam, true);
  assert.equal(game.teams.home.source, 'flashscore');
  assert.equal(game.teams.away.source, 'flashscore');
  assert.equal(game.match.competitionSource, 'manual'); // sync.competition vem false por padrão
});

test('backup 1.0.27 com Banco só na casa vira catalog/manual', async () => {
  const backup = await json('/api/state');
  const game = backup.games.items[0];
  game.flashscore.sync = { ...game.flashscore.sync, teams: false, clock: false };
  delete game.flashscore.sync.homeTeam; delete game.flashscore.sync.awayTeam; delete game.flashscore.sync.additionalTime;
  game.teams.home.catalogTeamId = 'flamengo'; game.teams.away.catalogTeamId = '';
  delete game.teams.home.source; delete game.teams.away.source; delete backup.visuals.mainId;
  backup.visuals.activeId = 'visual_2';
  const restored = await json('/api/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(backup) });
  const migrated = restored.games.items[0];
  assert.equal(migrated.teams.home.source, 'catalog');
  assert.equal(migrated.teams.away.source, 'manual');
  assert.equal(migrated.flashscore.sync.homeTeam, false);
  assert.equal(migrated.flashscore.sync.awayTeam, false);
  assert.equal(migrated.flashscore.sync.additionalTime, false);
  assert.equal(restored.visuals.mainId, 'visual_2');
});

test('mainId inválido ou de cena excluída cai para a primeira cena', async () => {
  const state = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visuals: { mainId: 'nao_existe' } }) });
  assert.equal(state.visuals.mainId, state.visuals.items[0].id);
});
```

- [ ] **Step 2:** rode `./runtime/node.exe --test`. Esperado: os 3 testes novos falham com `undefined` nos campos.
- [ ] **Step 3: implemente a migração em `migrateState`.** Para cada jogo normalizado:
  - `sync.homeTeam` e `sync.awayTeam`: se já forem booleanos, ficam como estão. Senão, recebem `sync.teams !== false`.
  - `sync.additionalTime`: se for booleano, fica. Senão, recebe `sync.clock !== false`.
  - `teams[side].source`: se for válido, fica. Senão, é `'catalog'` quando houver `catalogTeamId`, `'flashscore'` quando `sync[side+'Team']` estiver ligado, e `'manual'` nos demais casos.
  - `match.competitionSource`: mesma lógica, com `catalogCompetitionId` e `sync.competition`.
  - `visuals.mainId`: se existir em `items`, fica. Senão, recebe `activeId` se existir, ou o id do primeiro item.
  - Inclua `additionalTime: true, homeTeam: true, awayTeam: true` em `defaultFlashscore().sync` e `source: 'flashscore'` em `defaultTeams()`.
- [ ] **Step 4:** rode `./runtime/node.exe --test`. Esperado: tudo passa, com 51 testes.
- [ ] **Step 5:** `git commit -am "feat(estado): fonte por lado, sync de acréscimo e cena principal"`

---

### Task 2: `applyFlashscore` com sync por lado e relógio estável

**Arquivos:**
- Alterar: `server.js`, em `applyFlashscore` (cerca das linhas 1099-1219), `updateGameUrl`, o tratador de `/api/patch` e `resetFlashscoreMatch`
- Testes: `test/server.test.js`

**Interfaces:**
- Usa: os campos da Task 1.
- Produz: uma constante de módulo, `MISSING_CLOCK_READINGS_TO_RESET = 3`, e o `Map` `missingClockReadings` (gameId → contador), zerado ao trocar o link ou resetar o jogo.

- [ ] **Step 1: escreva os testes que falham.** Use o padrão dos testes existentes: um `selectedUrl` e `POST /api/flashscore`.
  - `'casa do Banco e visitante do Flashscore: só o visitante muda de nome'`: patch com `flashscore.sync.homeTeam=false`, `teams.home.name='FLAMENGO BANCO'`. Uma leitura com `homeName:'Flamengo'`, `awayName:'Palmeiras'`. Espera `home.name === 'FLAMENGO BANCO'` e `away.name === 'Palmeiras'`. Repita com `homeCrest` e `awayCrest`.
  - `'acréscimo manual não é sobrescrito, relógio continua automático'`: patch com `sync.additionalTime=false` e `match.additionalTime=5`. Leitura com `clock:'47:10'` e `additionalTime:2`. Espera `additionalTime === 5` e `clock.seconds === 2830`.
  - `'valor manual permanece mesmo com leitura logo depois do clique'`: patch com `{ match:{ scoreHome:3 }, flashscore:{ sync:{ score:false } } }` e, em seguida, leitura com `scoreHome:1`. Espera 3. Depois, patch com `sync.score=true` e nova leitura com `scoreHome:1`. Espera 1.
  - `'uma ou duas leituras sem relógio não zeram o placar; a terceira zera'`: leitura com `period:'2º tempo'` e `clock:'67:30'`. Depois, duas leituras sem `clock` nem `period`. Espera `period === 'SECOND_HALF'` e `clock.seconds === 4050`. Na terceira, espera `'PRE_GAME'` e `0`.
  - `'reset por falta de relógio respeita grupos manuais'`: com `sync.clock=false` e `match.clock.seconds=600`, três leituras vazias. Espera `clock.seconds === 600`. O período, se `sync.period` estiver ligado, vai para `'PRE_GAME'`.
- [ ] **Step 2:** rode os testes. Esperado: os 5 falham (nome do lado do Banco sobrescrito, acréscimo vira 2, relógio zera na primeira leitura).
- [ ] **Step 3: implemente.**
  - No bloco `sync.teams`, use `sync.homeTeam !== false` para o nome da casa e `sync.awayTeam !== false` para o do visitante. A sigla gerada segue o mesmo flag do lado.
  - Escudos: casa quando `sync.homeTeam !== false && sync.crests !== false`, e o equivalente para o visitante.
  - `additionalTime`: aplique só quando `sync.additionalTime !== false`, fora do `if (sync.clock …)`.
  - Bloco "leitura sem relógio, período e pênaltis" (hoje nas linhas 1152-1157):
    - incremente `missingClockReadings` do jogo;
    - só quando o contador chegar a `MISSING_CLOCK_READINGS_TO_RESET`, aplique o reset parcial: período só se `sync.period !== false`, relógio só se `sync.clock !== false`, acréscimo só se `sync.additionalTime !== false`;
    - qualquer leitura com relógio, período ou pênaltis zera o contador.
  - Chame `missingClockReadings.delete(game.id)` em `updateGameUrl`, no laço de troca de URL do `/api/patch` e em `resetFlashscoreMatch`. Em `/api/reset` e no `POST /api/state`, use `missingClockReadings.clear()`.
- [ ] **Step 4:** rode `./runtime/node.exe --test`. Esperado: tudo passa. O teste existente `'partida ainda não iniciada…'` continua passando, porque trocar o link já zera o jogo.
- [ ] **Step 5:** `git commit -am "fix(flashscore): sync por lado, acréscimo próprio e relógio que não pisca"`

---

### Task 3: Regras puras do painel (`control-rules.js`)

**Arquivos:**
- Criar: `public/js/control-rules.js`, um IIFE que define `window.PlacarRules`
- Criar: `test/control-rules.test.js`, que carrega `common.js` e `control-rules.js` com `vm.runInNewContext({ window: {} })`, como os testes de leitores já fazem
- Alterar: `package.json`, adicionando o arquivo ao `check`

**Interfaces produzidas** (`window.PlacarRules`):
- `PERIOD_ORDER: string[]`, nesta ordem: `['PRE_GAME','WARMUP','FIRST_HALF','HALF_TIME','SECOND_HALF','EXTRA_FIRST','EXTRA_INTERVAL','EXTRA_SECOND','PENALTY_WAIT','PENALTIES','FINISHED']`.
- `stepPeriod(period: string, direction: 1|-1): string`: anda uma posição e para nas pontas. Um período desconhecido conta como `'PRE_GAME'`.
- `SYNC_GROUPS: string[]`: os 8 grupos das Regras globais.
- `manualOverride(group: string): object`: devolve `{ flashscore: { sync: { [group]: false } } }`. Para `homeTeam` e `awayTeam`, inclui também `teams: { [side]: { source: 'manual' } }`. Para `competition`, inclui `match: { competitionSource: 'manual' }`. Lança erro se o grupo for desconhecido.
- `restoreAuto(group: string): object`: o inverso, com `true` e `source: 'flashscore'`.
- `syncBadge(game, group): 'auto'|'manual'|'none'`:
  - `'none'` quando não há link válido do Flashscore (`/flashscore\.com\.br\/jogo\//`), quando `feederMode === 'off'` ou quando `flashscore.enabled === false`;
  - senão, `'manual'` se `sync[group] === false`;
  - senão, `'auto'`.
- `mainVisual(state): visual`: o item com `visuals.mainId`, ou o primeiro (`Placar.resolveVisual`).
- `onAirScenes(state, gameId): visual[]`: cenas com `modules.scoreboard.enabled !== false` e `modules.scoreboard.gameId === gameId`.
- `clockStartPatch(clock, now: number): clock`: devolve `{ ...clock, seconds: Placar.clockSeconds(clock, now), running: true, startedAt: now, precision: 'seconds', mode: clock.mode === 'manual' ? 'countup' : clock.mode }`.
- `clockAdjustPatch(clock, deltaSeconds: number, now: number): clock`: devolve o relógio parado em `max(0, atual + delta)`, com `precision: 'seconds'`.
- `normalizeName(text): string`: minúsculas, sem acentos (NFD + remoção de `̀-ͯ`), espaços colapsados e aparados.

- [ ] **Step 1: escreva os testes** (`test/control-rules.test.js`). Cada linha abaixo é um `test(...)` com estes `assert`:
  - `stepPeriod('SECOND_HALF', 1) === 'EXTRA_FIRST'`; `stepPeriod('PRE_GAME', -1) === 'PRE_GAME'`; `stepPeriod('FINISHED', 1) === 'FINISHED'`; `stepPeriod('???', 1) === 'WARMUP'`.
  - `manualOverride('score')` é igual a `{ flashscore:{ sync:{ score:false } } }`; `manualOverride('homeTeam').teams.home.source === 'manual'`; `manualOverride('xpto')` lança erro.
  - `syncBadge`: `'none'` sem URL; `'auto'` com URL e sync ligado; `'manual'` com `sync.score=false`; `'none'` com `feederMode:'off'`.
  - `mainVisual` com `mainId` de uma cena inexistente devolve a primeira cena. **(Ponto de atenção 3)**
  - `onAirScenes` ignora cenas com o placar desligado.
  - `clockStartPatch({ seconds:4050, running:false, startedAt:null, mode:'manual' }, 1000)` tem `mode === 'countup'`, `seconds === 4050` e `running === true`. **(Ponto de atenção 4)**
  - `clockAdjustPatch` com delta −60 a partir de 30 s dá 0.
  - `normalizeName('  São   Paulo ') === 'sao paulo'`.
- [ ] **Step 2:** rode `./runtime/node.exe --test test/control-rules.test.js`. Esperado: FAIL, porque o arquivo não existe.
- [ ] **Step 3:** implemente `public/js/control-rules.js` conforme as interfaces acima. Ele usa só `window.Placar`, sem nenhum acesso ao DOM.
- [ ] **Step 4:** rode `./runtime/node.exe --test && npm run check`. Esperado: tudo passa.
- [ ] **Step 5:** `git add -A && git commit -m "feat(painel): regras puras de período, AUTO/MANUAL, relógio e cena principal"`

---

### Task 4: Aplicação do Banco por lado (`catalog-apply.js`)

**Arquivos:**
- Criar: `public/js/catalog-apply.js`, que define `window.PlacarCatalogApply`
- Alterar: `public/js/catalog.js`, onde `rosterForTeam`, `coachesForTeam`, `playerSnapshot`, `applyTeamToGame` e `applyCompetitionToGame` passam a delegar ao módulo novo
- Criar: `test/catalog-apply.test.js` (com `vm`, igual à Task 3)
- Alterar: `package.json` (`check`)

**Interfaces produzidas** (`window.PlacarCatalogApply`):
- `rosterForTeam(catalog, team): player[]` e `coachesForTeam(catalog, team): coach[]`: mesma lógica que existe hoje no `catalog.js`.
- `applyTeamToGame(catalog, team, side, game): void`: o comportamento atual (identidade, elenco e escalação do lado), com estas diferenças:
  - desliga **apenas** `game.flashscore.sync[side + 'Team']`;
  - grava `game.teams[side].source = 'catalog'`;
  - **não** mexe em `sync.teams`, `sync.crests` nem `sync.abbreviations`.
- `applyCompetitionToGame(competition, game): void`: igual ao atual, mais `game.match.competitionSource = 'catalog'`.
- `searchTeams(catalog, query: string, limit = 8): team[]`: compara `normalizeName` (Task 3) por "contém" no nome ou na sigla e ordena por "começa com" antes de "contém".
- `findUniqueTeamByName(catalog, name): team|null`: devolve o time quando há exatamente um com `normalizeName(team.name) === normalizeName(name)`. Senão, `null`.

**Interfaces consumidas:** `PlacarRules.normalizeName` (Task 3). Por isso o `catalog-apply.js` é carregado depois do `control-rules.js`.

- [ ] **Step 1: escreva os testes:**
  - aplicar o time na casa deixa `sync.homeTeam === false`, `sync.awayTeam === true`, `sync.teams` intocado e `teams.home.source === 'catalog'`;
  - a escalação da casa recebe até 11 titulares com os padrões primeiro;
  - `searchTeams` com `'fla'` traz Flamengo antes de "Bahia Flamengo" (que só contém o termo);
  - `findUniqueTeamByName` devolve `null` quando há dois times "Nacional".
- [ ] **Step 2:** rode o teste. Esperado: FAIL.
- [ ] **Step 3:** implemente o módulo. No `catalog.js`, os wrappers antigos (`rosterForTeam(team)` e os demais) passam a chamar o módulo com `catalog()`. `window.PlacarCatalog` continua exportando `init, render, applyTeam, rosterForTeam` e passa a exportar também `applyCompetition` e `catalogData: () => catalog()`.
- [ ] **Step 4:** rode `./runtime/node.exe --test && npm run check`. Esperado: tudo passa.
- [ ] **Step 5:** `git add -A && git commit -m "feat(banco): aplicar time por lado e busca por nome"`

---

### Task 5: Dividir o `control.js` sem mudar o comportamento

**Arquivos:**
- Criar: `public/js/control-core.js`, `live.js`, `prepare.js`, `scenes.js` e `settings.js`
- Excluir: `public/js/control.js`
- Alterar: `public/control.html` (só as tags `<script>`) e `package.json` (`check`)

**Interfaces produzidas** (`window.PlacarControl`, definido no core; os scripts de área se registram nele):
- Estado e persistência: `getState()`, `activeGame()`, `activeVisual()`, `queuePatch(patch, delay?)`, `patchPath(path, value, delay?)`, `toast(msg, error?)`.
- Navegação: `openPage(name)`, `registerArea(name, { render(force:boolean), bind(), onOpen?() })`.
- Utilidades: `$`, `$$`, `displayImage(img, src)`, `clone`, `deepMerge`.
- O `renderAll()` do core chama `render` de cada área registrada. O `start()` do core chama `bind` de todas, depois `poll()`, e depois os `setInterval` que existem hoje.
- Ordem de carregamento em `control.html`: `common.js`, `control-rules.js`, `catalog-apply.js`, `catalog.js`, `control-core.js`, `live.js`, `prepare.js`, `scenes.js`, `settings.js`. O core só chama `start()` em `DOMContentLoaded`, depois que todas as áreas se registraram.

- [ ] **Step 1:** mova o código **sem reescrever nada**:
  - estado, patch, `data-bind`, toast, poll, seletor de jogo e `openPage` vão para o core;
  - `renderLive`, os pênaltis, os botões de escalação rápida, o relógio e os atalhos vão para `live.js`;
  - `renderLineups`, `renderFlashscore`, jogos e a identidade dos times vão para `prepare.js`;
  - `renderVisuals`, o background e a prévia vão para `scenes.js`;
  - remoto, painel remoto, alimentador do Windows e backup vão para `settings.js`.
- [ ] **Step 2:** rode `./runtime/node.exe --test && npm run check`. Esperado: tudo passa.
- [ ] **Step 3: teste rápido no navegador.**
  - Suba o servidor isolado com `PORT=4599 PLACAR_DISCOVERY_PORT=4598 PLACAR_DATA_ROOT=<scratchpad>/data NO_OPEN=1 NO_WINDOWS_FEEDER=1 ./runtime/node.exe server.js`.
  - Abra cada uma das cinco páginas e confirme: nenhum erro no console (`read_console_messages onlyErrors`), placar +1 funciona, Iniciar relógio funciona e trocar de cena atualiza a prévia.
- [ ] **Step 4:** `git add -A && git commit -m "refactor(painel): dividir control.js por área sem mudar comportamento"`

---

### Task 6: Navegação, nomes e cena principal

**Arquivos:**
- Alterar: `public/control.html` (menu, títulos e o seletor de jogo do topo), `control-core.js` (`pageMeta`, seletor com selos) e `public/css/control-base.css`
- Testes: `test/server.test.js`, no estilo do teste `'painel oferece importação assistida…'`

**Interfaces:**
- Usa: `PlacarRules.mainVisual` e `onAirScenes`.
- Produz:
  - páginas com `data-page` `live | prepare | scenes | library | settings`. A antiga `matches` passa a se chamar `prepare`.
  - `control-core.js` exporta `selectGame(gameId)`.
  - No primeiro `poll()` bem-sucedido, o core define `games.activeId` como o `gameId` do placar de `mainVisual(state)`. Isso acontece uma vez por carregamento.

- [ ] **Step 1: escreva o teste que falha.** Ele lê o `control.html` e confere:
  - os 5 `data-page-target` na ordem `live, prepare, scenes, library, settings`;
  - os rótulos `Ao vivo`, `Preparar jogo`, `Cenas do OBS`, `Banco esportivo` e `Ajustes`;
  - que não existe o texto `>Partidas<` nem `Visual 1` fixo no HTML.
- [ ] **Step 2:** rode o teste. Esperado: FAIL.
- [ ] **Step 3: implemente.**
  - Atualize o menu e o `pageMeta`.
  - O seletor de jogo do topo mostra, em cada opção, `Jogo 1 · NO AR · Cena 1` (usando `onAirScenes`; com várias cenas, `Cena 1, Cena 2`) ou `Jogo 2 · fora do ar`.
  - Troque os textos "Partida" por "Jogo" e "Visual" por "Cena" no HTML e nos toasts do core.
  - Consolide `control-slim.css` e `control-simple.css` dentro de `control-base.css`, mantendo `catalog.css` separado.
- [ ] **Step 4:** rode os testes e faça uma verificação no navegador: o seletor mostra os selos, e mudar a cena principal muda o selo.
- [ ] **Step 5:** `git commit -am "feat(painel): novo menu, nomes únicos e selo NO AR no seletor de jogo"`

---

### Task 7: Tela Ao vivo (PC)

**Arquivos:**
- Alterar: `public/control.html`, na seção `data-page="live"`, que é reescrita conforme `ao-vivo.html`
- Alterar: `public/js/live.js` e `public/css/live.css` (criar e carregar em `control.html`)
- Testes: `test/server.test.js`, que lê o HTML

**Interfaces:**
- Usa: `PlacarRules.*` (Task 3) e `PlacarControl.*` (Task 5).
- Ids e atributos novos, que os testes e as tarefas seguintes usam:
  - `#liveGameStatus` (selo NO AR e estado do Flashscore), `#livePauseAuto`, `#showScoreboard`, `#hideScoreboard`;
  - `[data-score="home|away"][data-delta]`, `[data-red-card="home|away"][data-delta]` e `#liveHomeRedCards`/`#liveAwayRedCards` (desenho dos cartões);
  - `#clockStart`, `#clockPause`, `[data-clock-delta="-60|-1|1|60"]`, `#clockSetValue`, `#clockSet`;
  - `[data-period-step="-1|1"]`;
  - `[data-added-delta="-1|1"]`, `[data-added-set="1".."7"]`, `#addedClear`;
  - `[data-sync-badge="score|redCards|clock|period|additionalTime"]`, cujo texto é `AUTO` ou `MANUAL · voltar ao automático` (oculto quando `'none'`). Clicar no modo manual chama `restoreAuto`;
  - `#livePreviewFrame` (prévia da cena principal);
  - `#lineupQuickSide` e `#lineupTargetScene` (seletor "na Cena X");
  - os botões de escalação existentes (`#playLineupSequence`, `#showLineupBoard`, `#showLineupBoth`, `#showLineupStarters`, `#showLineupBench`, `#replayLineup`, `#hideLineup`);
  - `#livePenaltyPanel`, com o conteúdo atual dos pênaltis;
  - `#otherGamesStrip`.

- [ ] **Step 1: escreva o teste que falha.** Ele lê o `control.html` e confere que cada id e atributo da lista acima existe dentro de `data-page="live"`, e que `data-bind="match.clock.displayMode"` **não** aparece nessa seção.
- [ ] **Step 2:** rode o teste. Esperado: FAIL.
- [ ] **Step 3: implemente o HTML e o CSS** conforme o esboço `ao-vivo.html`: barra superior, quadro do placar, prévia à direita e faixa inferior com Escalação e Pênaltis. O conteúdo atual de `#penaltyWorkspace` passa para dentro de `#livePenaltyPanel`, aberto por "Abrir disputa".
- [ ] **Step 4: implemente o `live.js`.** Toda ação manual monta **um único** `queuePatch`, que junta o valor novo com `manualOverride(grupo)` sempre que `syncBadge(game, grupo) === 'auto'`:
  - placar ± usa o grupo `score`;
  - cartões ± (limitados a 0..9) usam `redCards`;
  - relógio usa `clock`, com `clockStartPatch` e `clockAdjustPatch`. Definir usa `Placar.parseClock`;
  - período ◀ ▶ usa `stepPeriod` e o grupo `period`;
  - acréscimo ±, os atalhos e limpar usam `additionalTime`, limitado a 0..30.
- [ ] **Step 5: implemente o resto do `live.js`:**
  - **Pausar automático:** alterna `flashscore.enabled`, e o rótulo vira "Retomar automático".
  - **Escalação:** usa a cena de `#lineupTargetScene`, que por padrão é `mainVisual` e volta para ela se a cena escolhida deixar de existir.
  - **Faixa de outros jogos:** lista os jogos diferentes do ativo que tenham `onAirScenes(...).length > 0`, com nome, placar e ± (os ± aplicam a mesma regra AUTO naquele jogo).
  - **Prévia:** `overlay.html?preview=1&visual=<mainId>`.
  - **Exibir e Retirar:** o botão correspondente ao `visual.scoreboardVisible` atual ganha a classe `.is-current`.
- [ ] **Step 6: verificação no navegador** (servidor isolado; simule o Flashscore com `POST /api/flashscore` pelo `curl`):
  - placar +1 num jogo AUTO vira MANUAL e não volta depois de uma nova leitura;
  - "voltar ao automático" faz a leitura seguinte aplicar o valor do Flashscore;
  - Iniciar a partir do modo manual conta para cima;
  - ◀ ▶ percorre a ordem dos períodos;
  - Espaço alterna o relógio e F12 retira o placar;
  - a 1366×768 não há rolagem vertical (`document.scrollingElement.scrollHeight <= innerHeight` com a página Ao vivo ativa e os pênaltis fechados).
- [ ] **Step 7:** `git add -A && git commit -m "feat(ao-vivo): tela única com regra AUTO/MANUAL, período, acréscimo e cartões"`

---

### Task 8: Ao vivo no celular

**Arquivos:** `public/css/live.css`, `public/js/live.js` e `public/control.html` (barra de abas)

**Interfaces produzidas:** `#liveMobileTabs` com `[data-live-tab="score|lineup|penalties"]`, `#livePreviewToggle` e o atributo `body[data-live-tab]`.

- [ ] **Step 1:** escreva o teste que lê o HTML e confere a existência de `#liveMobileTabs`, dos três `data-live-tab` e de `#livePreviewToggle`. Rode e veja falhar.
- [ ] **Step 2: implemente** `@media (max-width: 759px)`:
  - uma coluna, com EXIBIR/RETIRAR, o placar com cartões e o relógio com acréscimo fixos no topo;
  - as abas mostram o conteúdo `score`, `lineup` ou `penalties`;
  - a prévia fica oculta até `#livePreviewToggle`, e o `src` do iframe só é definido quando ela está visível;
  - botões com `min-height: 44px`;
  - os nomes dos times usam `text-overflow: ellipsis` **(ponto de atenção 5)**;
  - o menu lateral vira o botão ☰, que já existe.
- [ ] **Step 3: verificação no navegador** com `resize_window` a 390×844. Na aba Placar não há rolagem nem rolagem horizontal, mesmo com os nomes "CLUB ATLÉTICO MINEIRO" e "SOCIEDADE ESPORTIVA PALMEIRAS" definidos via patch. As abas trocam o conteúdo. Ao terminar, restaure o tamanho com `resize_window preset:desktop`.
- [ ] **Step 4:** `git commit -am "feat(ao-vivo): layout de celular com abas e prévia sob demanda"`

---

### Task 9: Preparar jogo em 4 passos

**Arquivos:**
- Alterar: `public/control.html`, na seção `data-page="prepare"`, reescrita conforme `preparar.html`
- Alterar: `public/js/prepare.js` e `public/css/prepare.css` (criar)
- Testes: `test/server.test.js`, que lê o HTML

**Interfaces:**
- Usa: `PlacarCatalogApply.searchTeams`, `findUniqueTeamByName`, `applyTeamToGame` e `applyCompetitionToGame`; `PlacarCatalog.catalogData()`; `PlacarRules.manualOverride` e `restoreAuto`.
- Produz:
  - passos `[data-prepare-step="game|teams|competition|lineup"]`, com `.is-done` quando preenchidos;
  - seletores de fonte `[data-source-side="home|away"]` e `[data-source-competition]`, cada um com os valores `flashscore|catalog|manual`;
  - buscas `#teamSearchHome`, `#teamSearchAway` e `#competitionSearch`;
  - `#teamSuggestHome` e `#teamSuggestAway`;
  - `#prepareClockDisplayMode` e `#prepareClockMode`.

- [ ] **Step 1: escreva o teste que falha.** Ele confere os 4 passos, os seletores de fonte, as buscas, que `data-bind="match.clock.displayMode"` e `data-bind="match.clock.mode"` estão em `prepare`, e que os ids antigos `#catalogHomeTeam`, `#applyCatalogGame` e `.manual-identity-panel` não existem mais.
- [ ] **Step 2:** rode o teste. Esperado: FAIL.
- [ ] **Step 3: implemente.** Cada passo é um painel. A barra de passos é clicável, sem travar. Os passos mostram ✓ assim:
  - jogo: quando há nome;
  - times: quando os dois nomes são diferentes dos padrões "TIME DA CASA" e "TIME VISITANTE";
  - competição: quando o nome é diferente de "CAMPEONATO";
  - escalação: quando os dois lados têm pelo menos 7 titulares com nome.
- [ ] **Step 4: implemente a fonte de cada lado.**
  - **Flashscore:** `restoreAuto(side+'Team')` e `source:'flashscore'`.
  - **Banco:** a busca lista até 8 resultados, com escudo, sigla, país e número de jogadores. O clique faz `applyTeamToGame` numa cópia de `games.items` e envia com `queuePatch({ games:{ items } })`.
  - **Manual:** `manualOverride(side+'Team')`, liberando os campos de nome e escudo.
  - Editar o nome ou o escudo com a fonte em Flashscore também aplica `manualOverride`.
  - A sigla e as cores ficam editáveis em todas as fontes (`data-bind` em `teams.<lado>.abbr|primary|secondary|textColor`).
  - **Sugestão:** se a fonte for Flashscore e `findUniqueTeamByName` encontrar um time, mostre `#teamSuggest<Lado>` com o botão "Usar escudo, cores e elenco do Banco", que aplica a fonte Banco com aquele time.
- [ ] **Step 5:** competição com o mesmo padrão de fonte (grupo `competition`), mais logo e agregado. O passo Escalação recebe o editor atual (`#lineupSourceMode`, o editor de titulares e reservas), sem mudar a lógica.
- [ ] **Step 6: verificação no navegador.** Faça o roteiro: casa pelo Banco (cadastre um time de teste via `/api/patch` com `catalog`), visitante pelo Flashscore simulado. Uma leitura do Flashscore muda só o visitante. A sugestão aparece quando o nome coincide. Os passos mostram ✓.
- [ ] **Step 7:** `git add -A && git commit -m "feat(preparar): passo a passo com fonte por lado e busca no Banco"`

---

### Task 10: Cenas do OBS

**Arquivos:**
- Alterar: `public/control.html`, na seção `data-page="scenes"`
- Alterar: `public/js/scenes.js`, `public/css/scenes.css` (criar) e `control.html`/`settings.js` (remover `.penalty-colors-card` de Ajustes)

**Interfaces produzidas:**
- `#sceneList`, com um `.scene-card[data-scene-id]` por cena, contendo miniatura, nome, Copiar link, módulos, jogo e `.is-main`;
- `#makeMainScene`, que faz `queuePatch({ visuals:{ mainId } })`;
- as abas do editor `[data-scene-panel="scoreboard|lineup|penalties|background"]`;
- na aba `penalties`: os `data-visual-field` `penaltyX`, `penaltyY` e `penaltyScale`, e as cores com `data-bind="penalties.*"`, aplicadas ao jogo exibido pela cena (o editor troca o jogo ativo para o da cena antes de gravar, com `selectGame`).

- [ ] **Step 1: escreva o teste que falha.** Ele confere `#sceneList`, `#makeMainScene` e as 4 abas, que `data-bind="penalties.homeBarColor"` está em `scenes` e que ele **não** aparece em `settings`.
- [ ] **Step 2:** rode o teste. Esperado: FAIL.
- [ ] **Step 3: implemente.**
  - Lista em grade. As miniaturas são iframes `overlay.html?preview=1&visual=<id>` em escala, carregados com `loading="lazy"`. Para não multiplicar o polling, no máximo 4 miniaturas ficam ativas ao mesmo tempo; as demais mostram um botão "ver prévia".
  - O clique num cartão abre o editor dessa cena (`visuals.activeId`).
  - Excluir a cena principal faz o servidor normalizar o `mainId` (Task 1); a interface só renderiza o resultado.
- [ ] **Step 4: verificação no navegador:** "Tornar principal" move o selo e muda a prévia do Ao vivo; as cores dos pênaltis alteram a prévia; copiar o link ainda dá `overlay.html?visual=visual_1`.
- [ ] **Step 5:** `git add -A && git commit -m "feat(cenas): lista com cena principal e aba de pênaltis com cores"`

---

### Task 11: Ajustes

**Arquivos:** `public/control.html` (seção `settings`) e `public/js/settings.js`

- [ ] **Step 1: escreva o teste que falha.** Na seção `settings`, a ordem dos elementos é `#startRemotePanel`, depois o card do alimentador do Windows, depois `#exportState`, e por fim um `<details id="settingsAdvanced">` que contém `data-bind="remote.enabled"`, `#remotePendingList`, `#remoteApprovedList` e `#resetState`.
- [ ] **Step 2:** rode o teste. Esperado: FAIL.
- [ ] **Step 3:** reordene o HTML conforme o desenho (§6). A lógica e os polls do `settings.js` não mudam.
- [ ] **Step 4:** rode `./runtime/node.exe --test`. Esperado: tudo passa.
- [ ] **Step 5:** `git commit -am "feat(ajustes): Cloudflare no topo e opções raras em Avançado"`

---

### Task 12: Limpeza, versão e verificação final

**Arquivos:**
- `public/css/*`: remova regras órfãs (por exemplo, `.legacy-apply`, `.setup-strip`, `.manual-identity-panel`)
- `package.json`, `server.js` (o texto `1.0.27` do log), `LEIA-ME.txt` e os `?v=` do `control.html`

- [ ] **Step 1:** passe a versão para `1.0.28` em todos esses pontos. No `LEIA-ME.txt`, atualize os caminhos de interface citados ("Na página Partidas" vira "Em Preparar jogo"; "Configurações" vira "Ajustes"; "Visual" vira "Cena") e acrescente uma seção curta "AO VIVO, AUTOMÁTICO E MANUAL" explicando o selo AUTO, o "voltar ao automático" e a cena principal.
- [ ] **Step 2:** rode `./runtime/node.exe --test && npm run check`. Esperado: `# fail 0` e o check sem erros.
- [ ] **Step 3: roteiro completo no navegador** (servidor isolado):
  1. Importe um backup 1.0.27 real (a cópia da Task 0, de `data/state.json`, se existir; senão, o `default-state.json`) e veja tudo abrir.
  2. Prepare um jogo com a casa pelo Banco e o visitante pelo Flashscore simulado.
  3. Opere no Ao vivo: placar, cartões, acréscimo, período, relógio, manual e voltar ao automático.
  4. Escalação na cena principal e em outra cena.
  5. Pênaltis: abrir, marcar cobranças e encerrar.
  6. Confira 1366×768 e 390×844 sem rolagem no Ao vivo.
  7. Abra `overlay.html?visual=visual_1` e confira que mostra o jogo.
  8. Confira que o console está sem erros.
- [ ] **Step 4:** `git commit -am "chore: versão 1.0.28, limpeza de CSS e LEIA-ME atualizado"`
