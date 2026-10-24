# Simplificação — Parte 1: só SofaScore — Implementation Plan

**Goal:** tirar o Flashscore e o 365Scores de todo o sistema; o SofaScore é o único alimentador automático.
**Spec:** docs/superpowers/specs/2026-10-23-simplificacao-design.md
**Execução:** direta (inline), bateria `--test-concurrency=1 --test-timeout=60000` verde entre as fatias.

## Restrições

- O estado salvo do usuário (cheio de chaves `flashscore`) tem que carregar sem erro: escolhas `'flashscore'`/`'scores365'`
  viram `'sofascore'`; o bloco `game.flashscore` é descartado; o link e as escolhas do SofaScore sobrevivem.
- Cobertura que só existe em testes do Flashscore (relógio de fim de jogo, cartões, estatísticas, substituições,
  acréscimo, rede) é portada para `/api/sofascore`; só sai inteiro o teste que é só do Flashscore.
- App Android: não mexer (sem como gerar o APK); a leitura do Flashscore dele deixa de funcionar.
- Critério final: `git grep -i "flashscore\|365scores\|scores365"` fora de `docs/` e `android-app/` só acha a migração.

### Fatia A — alimentador e arquivos do Flashscore
Apagar `flashscore-extension/`, `windows-feeder/reader.js`, `team-reader.js`, `team-importer.js`,
`competition-reader.js`, `competition-importer.js` (e os testes só deles); tirar do `check`; `manager.js` só cria
abas do SofaScore. Commit.

### Fatia B — servidor
Rotas `/api/flashscore`, `/api/remote/flashscore`, `/api/catalog/flashscore-*`; `defaultFlashscore`, `applyFlashscore`
e auxiliares; fallbacks `game.sofascore || game.flashscore`; fontes (`dataSources`, `lineupSources`,
`defaultFeedSources`) só `sofascore`/`catalog`/`manual` com migração; `externalIds` só `sofascore`. Testes portados.
Teste novo de migração (estado antigo com `flashscore` carrega e vira SofaScore). Commit.

### Fatia C — painel
`control.html` (status, origens, chaves de automação ligadas a `sofascore.sync`, link do jogo, presets, Banco sem
importação do Flashscore e sem IDs do Flashscore/365, extensão), `prepare.js`, `catalog.js`, `catalog-apply.js`,
`live.js`, `control-rules.js`, `settings.js`, `common.js`, `control-core.js`. Commit.

### Fatia D — fechamento
`LEIA-ME`, versão 1.0.49, teste da versão; carregar uma cópia dos dados reais do usuário no servidor de teste 4599;
imagens; comparação da lista de testes com a de antes (só saem os do Flashscore). Commit.
