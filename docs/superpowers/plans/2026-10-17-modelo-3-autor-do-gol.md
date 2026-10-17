# Modelo 3 — Autor do gol — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Operator-triggered "Autor do gol" strip in Modelo 3 (crest, team bar, gray strip with number + name, player photo), cut from the package's `GC de Gol (JC + CAS)` / `(JG + FOR)` projects.

**Architecture:** Converter adds two projects; pure helpers in `common.js` build the player list and find the photo; the panel writes `visual.scorerShow`; `overlay.js` routes a new request id to `PlacarModel3.playScorer`, which plays the JC/JG project in two segments (0–1550 ms, 3800 ms–end) on the same queue as goals, hiding the GOOOOL letters.

**Tech Stack:** Node `http` server, vanilla JS, Canvas 2D, `node:test` + `vm`.

**Spec:** `docs/superpowers/specs/2026-10-17-modelo-3-autor-do-gol-design.md`

## Global Constraints

- Branch `modelo-3-tv`; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tests `./runtime/node.exe --test`; check `PATH="$PWD/runtime:$PATH" npm run check`.
- Segments exactly `[[0, 1550], [3800, scene.duration]]`; letters hidden = groups labelled `Grupo 1 Copy 2` and shapes with fill `#ff60c16d` marked matte.
- Strip text `"<número> <NOME>"` upper-case pt-BR; no number → name only.
- Only Modelo 3 plays it; other templates ignore the request.

## Review Focus

1. Player without photo (Flashscore lineup) → photo layer not drawn, strip still shows number+name. (Task 2 test + Task 4 browser)
2. Long names ("RODRIGO GARRO MARTÍNEZ") → shrink to fit the gray strip. (Task 4 browser)
3. Request while the board is retired → ignored, not queued for later. (Task 4 test)
4. Same jogador in lineup and Banco → appears once (lineup wins). (Task 2 test)
5. Overlay reopened with an old request → does not replay (first id is the baseline). (Task 4 wiring, same rule as goal test)

---

### Task 1: Converter projects

**Files:** Modify `scripts/alight-para-timeline.js` (projects map); regenerate `public/js/model3-timelines.js`; Test `test/model3-timeline.test.js`.

**Interfaces:** Produces timeline keys `golJogadorCasa` ← `GC de Gol (JC + CAS) - Pacote Gráfico Globo 2025.xml`, `golJogadorFora` ← `GC de Gol (JG + FOR) - Pacote Gráfico Globo 2025.xml`.

- [ ] Step 1: failing test — `require('../scripts/alight-para-timeline.js').projects` has `golJogadorCasa` and `golJogadorFora` (export the `projects` map).
- [ ] Step 2: run → FAIL. Step 3: add keys + export. Step 4: run → PASS; regenerate timelines from the package path; check 16 keys.
- [ ] Step 5: commit `feat(tv): conversor inclui a versão do gol com jogador`.

### Task 2: Pure helpers — player list and photo

**Files:** Modify `public/js/common.js`; Test `test/model3-snapshot.test.js`.

**Interfaces:** Produces
- `scorerOptions(game, catalog, side) -> { starters: Option[], bench: Option[], roster: Option[] }`, `Option = { key, catalogPlayerId, number, name }`; `key` = `l:starters:<i>` / `l:bench:<i>` / `c:<catalogPlayerId>`; skips empty names; roster = Banco players linked to `game.teams[side].catalogTeamId` (membership `teamId` or team `playerIds`), excluding ids already in the lineup; roster number from the membership.
- `scorerPhoto(game, catalog, side, request) -> string` — lineup entry with same `catalogPlayerId` (or same number+name when id empty) and non-empty `photo`; else Banco membership photo for that team; else player `photo`; else `''`.
- [ ] Step 1: failing tests: options split starters/bench, empty names skipped; roster excludes a player already in starters and includes an unlisted one with membership number; side without `catalogTeamId` → roster `[]`; photo from lineup first, then membership, then player, then `''`.
- [ ] Step 2: run → FAIL. Step 3: implement + export in `window.Placar`. Step 4: run full suite → PASS.
- [ ] Step 5: commit `feat(tv): lista de autores do gol e foto do jogador`.

### Task 3: Server — normalize `visual.scorerShow`

**Files:** Modify `server.js` (next to `nameReveal` normalization ~line 614); Test `test/server.test.js`.

**Interfaces:** Produces `state.visual.scorerShow = { id: int≥0, side: 'home'|'away' (default 'home'), catalogPlayerId: cleanId, number: text≤4, name: text≤80 }`; default `{ id: 0, side: 'home', catalogPlayerId: '', number: '', name: '' }`.
- [ ] Step 1: failing test: default shape; patch `{ id: 5, side: 'meio', catalogPlayerId: '../x', number: '10123', name: 'A'.repeat(200) }` → side `'home'`, id 5, number length ≤ 4, name length ≤ 80, catalogPlayerId safe (no `/` or `.`).
- [ ] Step 2: FAIL. Step 3: implement (reuse `cleanText`, `cleanId`). Step 4: PASS.
- [ ] Step 5: commit `feat(tv): pedido do autor do gol no estado`.

### Task 4: Overlay — play the strip

**Files:** Modify `public/js/overlay-model3.js`, `public/js/overlay.js`; Test `test/model3-controller.test.js`.

**Interfaces:**
- Consumes `scorerPhoto` (Task 2), timelines (Task 1).
- Produces `PlacarModel3.playScorer(side, { number, name, photo })` — queued with goals (same `goalQueue`, entry type `'scorer'`); ignored when not visible; plays `golJogadorCasa|Fora` via `play(key, { segments: [[0, 1550], [3800, duration]], scorer, goal: { side, before: score, after: score } })`; `play()` gains optional `segments` (time maps through consecutive segments; total length = sum).
- Bind additions: hidden letter groups/mattes (Global Constraints); text `"00 NOME"` → strip text with `fitWidth` = gray strip width minus 24 px; image layer labelled `Foto do jogador` → player photo image (`crestImage` cache reused), `null` when empty.
- `overlay.js` (tv branch): `visual.scorerShow` id tracking like `goalTest` (first read = baseline); on new id → `playScorer(side, { number, name, photo: scorerPhoto(game, state.catalog, side, request) })`.
- [ ] Step 1: failing controller tests (fake timelines add `golJogadorCasa: scene(5000)`): `playScorer` while retired → nothing queued; after show + entrance → `playing === 'golJogadorCasa'`; a scorer during a goal waits in the queue; segment timing: `debug().segmentMs` maps elapsed 1600 ms → scene ms 3850.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: full suite PASS; `npm run check` PASS.
- [ ] Step 5: browser: isolated server, Modelo 3, FLA lineup from Banco with a photo; trigger; frames vs demo video (~4:29.9–4:30.8, "10 ARRASCAETA"); jogador sem foto; nome longo; visitante.
- [ ] Step 6: commit `feat(tv): faixa do autor do gol no modelo 3`.

### Task 5: Panel — "Autor do gol" row

**Files:** Modify `public/control.html` (row after `.name-reveal-row`), `public/js/live.js`; Test `test/server.test.js` (markup).

**Interfaces:** Consumes `scorerOptions`. Produces markup `id="scorerRow"`, buttons `data-scorer-side="home|away"`, `<select id="scorerPlayer">` with optgroups Titulares/Reservas/Elenco do Banco, button `id="scorerShow"`; click writes `visual.scorerShow = { id: Date.now(), side, catalogPlayerId, number, name }`; toasts: "Escolha o jogador." / "A faixa do autor existe só no Modelo 3 (TV) por enquanto." when the main scene isn't `tv`.
- [ ] Step 1: failing markup test (`scorerRow`, `scorerPlayer`, `scorerShow`, `data-scorer-side="away"`).
- [ ] Step 2: FAIL. Step 3: implement (re-render the select only when the option token changes; keep selection). Step 4: PASS.
- [ ] Step 5: browser: pick player in panel → overlay plays; commit `feat(tv): autor do gol no painel ao vivo`.
