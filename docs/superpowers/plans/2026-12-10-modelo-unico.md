# Modelo de placar único — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um modelo de placar só, escolhido na barra lateral, vale para todas as cenas; o painel e o tema seguem o modelo; plano B opcional desenha no modelo dele o que falta.
**Architecture:** Regras puras novas em `public/js/board-model.js` (navegador e servidor, como `globo-vinheta.js`). O servidor guarda
`visual.boardModel` e `visual.boardFallback`. A tela do OBS aplica o modelo antes do filtro central `PlacarArts.view`; o plano B é
uma moldura interna (`overlay.html?visual=…&fallback=<modelo>&only=<pedidos>`) filtrada pelo mesmo `view`. O painel lê o modelo das
mesmas regras para a barra, o tema, as abas do Ao vivo, a Mesa e a página Cenas.
**Tech Stack:** JS no navegador (IIFE + `module.exports`), `server.js` Node, testes `node --test` com `vm`.
**Spec:** docs/superpowers/specs/2026-12-10-modelo-unico-design.md

## Global Constraints
- Modelos (id → nome): `tv` → "TV Globo", `sportv` → "SporTV", `geometrico` → "Geométrico", `soma` → "Soma", `linha` → "Linha".
- Tema do painel por modelo: `tv` → `globo`, `sportv` → `sportv`, demais → `padrao`.
- O modelo antigo de cada cena (`modules.scoreboard.template`) continua guardado e não é apagado; só deixa de valer.
- Ao atualizar (sem `boardModel` guardado), o modelo começa igual ao da primeira cena com placar ligado (senão `tv`).
- Testes nunca usam a porta 4567; conferência visual na cópia (48150). Textos em português.

## Review Focus
- Estado antigo sem `boardModel`: nada muda no ar ao atualizar — teste em `defaultModel` (Task 1) e na limpeza do servidor.
- `boardFallback` com o próprio modelo, repetido ou desconhecido: limpo (sem o modelo no ar, sem repetidos) — teste `cleanFallback`.
- Arte com o mesmo pedido desenhada duas vezes (modelo no ar + plano B): o plano B só recebe pedidos que o modelo no ar não tem — teste de `fallbackPlan`.
- Link de uma arte só com tema próprio (`link.theme`) continua com o tema do link — teste `withBoardModel` não mexe em links.
- Vinheta: Institucional Globo só `tv`; vinhetas do SporTV só `sportv` — teste `modelHas` com `kind`.

---

### Task 1: Regras do modelo único (`public/js/board-model.js`) + servidor
**Interfaces — Produces** (`window.PlacarBoardModel` e `module.exports`):
- `MODELS: Array<{ id, label, theme, colors: string[3] }>` na ordem TV Globo, SporTV, Geométrico, Soma, Linha.
- `cleanModel(value) -> id` (desconhecido → `''`).
- `defaultModel(state) -> id` (primeira cena com `modules.scoreboard.enabled !== false`, senão `'tv'`).
- `boardModel(state) -> id` (`cleanModel(state.visual.boardModel)` ou `defaultModel`).
- `cleanFallback(list, model) -> id[]` (válidos, sem repetidos, sem o próprio `model`).
- `modelHas(model, key, kind?) -> boolean` — até a tabela completa: `rankingShow`/`splitShow` só `sportv`; `vinhetaShow` com `kind`
  `globoOne|globoTwo` só `tv`, com `highlights|halftime|premiere|institutional|custom` só `sportv`; o resto, todos.
- `resolveArt(state, key, kind?) -> { model, via: boolean } | null` (modelo no ar; senão o 1º do plano B que tem; senão `null`).
- `fallbackPlan(state) -> Array<{ model, keys: string[] }>` (para cada modelo do plano B, os pedidos que o modelo no ar não tem e que
  nenhum anterior da lista já cobre; vazio sem plano B).
- `withBoardModel(state) -> state` (cópia; toda cena com `modules.scoreboard.template = boardModel(state)`; links não mudam).
- `themeOf(model) -> 'globo'|'sportv'|'padrao'`.
- Servidor (`server.js`, junto da limpeza de `visual.globoVinheta`): `value.visual.boardModel = cleanModel(...) || defaultModel(value)`,
  `value.visual.boardFallback = cleanFallback(..., boardModel)`.
- [ ] Teste `test/modelo-unico.test.js`: os casos acima (inclui os 5 do Review Focus). Rodar (falha), implementar, rodar (passa). Commit.

### Task 2: Tela do OBS segue o modelo + plano B
**Consumes:** Task 1. **Produces:** `PlacarArts.view(state, { …, only: string[] })` — com `only`, todo pedido de arte fora da lista
fica escondido, placar e escalação desligados (como um link sem placar).
- [ ] `overlay.js`: o estado vira `PlacarBoardModel.withBoardModel(raw)` antes de `PlacarArts.view`. Parâmetros `fallback=<modelo>` e
  `only=a,b` na URL: a cena desenha no modelo `fallback` (como `link.theme`) só os pedidos `only`.
- [ ] `overlay.js`: na moldura principal (sem `fallback`), para cada item de `fallbackPlan(state)` mantém uma moldura interna
  (iframe transparente 1920×1080 por cima, `pointer-events:none`) com `?visual=<id>&fallback=<model>&only=<keys>`; some quando sai do plano.
- [ ] `control-rules.js`: `templatesOn` e `missingOutput` usam `boardModel`/`resolveArt` (aviso: "Nenhum placar da lista tem essa arte").
- [ ] Testes: `view` com `only` esconde o resto; `overlay.js` usa `withBoardModel` e `fallbackPlan`; `missingOutput` com plano B. Commit.

### Task 3: Painel — barra PLACAR, tema, plano B
**Consumes:** Task 1.
- [ ] `control.html`: bloco `#boardPicker` depois do `<nav>` da barra (como o desenho de 10/12: rótulo "Placar", 5 botões com 3 cores e
  "no ar" no escolhido) + `<details id="boardFallback">` "Plano B" com a lista dos outros modelos (marcar e ↑↓ para a ordem).
- [ ] `public/js/board-picker.js`: clique → `queuePatch({ visual: { boardModel } })`; marcar/ordem → `boardFallback`; ao mudar o modelo
  (inclusive vindo de outro painel), aplica `themeOf(model)` pelo caminho do botão Temas (toca a abertura do tema, como hoje).
- [ ] CSS em `control-base.css` (neutro; temas já recolorem botões).
- [ ] Teste: peças no HTML e `board-picker.js` usando `themeOf`. Conferir na cópia. Commit.

### Task 4: Painel se ajusta ao modelo
**Consumes:** Task 1.
- [ ] `live-tabs.js`: arte cujos pedidos todos dão `resolveArt === null` some da fileira (e da busca); com `via`, o chip ganha "via <nome>".
- [ ] `mesa.js`: botões de vinheta (`data-mesa-vinheta`) e `#vinhetaKind` mostram só os `kind` que `resolveArt` acha.
- [ ] `scenes.js`/`obs-scene.js`: some a escolha de modelo da cena; os ajustes por modelo usam `boardModel(state)`.
- [ ] Testes de regra (o que some com cada modelo; "via") e de texto. Conferir na cópia trocando os 5 modelos. Commit.
- [ ] `FUNCOES-DO-PLACAR.md` e memória atualizadas.
