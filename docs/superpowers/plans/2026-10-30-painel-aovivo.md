# Painel — Parte 2: Ao vivo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No computador, gol/cartão/substituição à vista sem rolar (1600×900 e 1366×768), prévia 16:9 menor, o resto em abas; celular como hoje.

**Architecture:** Mudança de marcação do Ao vivo em `control.html` (blocos de ação num `div.live-actions`, cartão lateral `.live-side-card` com Acréscimo e Nome no placar, cartão `.live-var-card` com a linha VAR, barra `.live-tabbar`), estilos em `live.css` e as abas em `live.js`. IDs e `data-*` existentes não mudam.

**Tech Stack:** HTML/CSS/JS do painel; `node:test` + Edge headless via CDP.

**Spec:** `docs/superpowers/specs/2026-10-30-painel-aovivo-design.md`; protótipo `../ferramentas-claude/painel/proposta-aovivo.{css,js}` (valores de referência).

## Global Constraints

- Computador = largura ≥ 781 px; celular ≤ 780 px (media query existente `@media(max-width:780px)` em `live.css`).
- Valores: coluna direita 400 px; escudo 36 px (oculto sem imagem); nome 20 px; placar 46 px; relógio 40 px; blocos de ação em 3 colunas (`repeat(3,minmax(0,1fr))`), 1 coluna entre 781 e 1100 px; prévia `aspect-ratio:16/9`.
- Abas na ordem: VAR, Escalação, Pênaltis, Tabelas, Apresentação, Copa, Acontecimentos, Estatísticas; inicial Escalação; lembrada em `localStorage` chave `placar.liveTab` (try/catch); abrir os pênaltis seleciona a aba Pênaltis.
- Esconder cartões de aba com a classe `is-tab-hidden`, que só vale em `@media(min-width:781px)` (no celular não esconde nada).
- IDs/`data-*` existentes intactos; servidor e overlay não mudam.
- Testes nunca na porta 4567 (porta aleatória, `PLACAR_DATA_ROOT` temporário); testes de navegador < 60 s.
- Suite: `./runtime/node.exe --test --test-concurrency=1 --test-timeout=60000 test/*.test.js`.

## Review Focus

- Celular: Acréscimo, Nome no placar e VAR continuam na aba Placar; Escalação/Pênaltis nas suas abas; nada some.
- Entre 781 e 1100 px (notebook pequeno, sidebar recolhida) nada estoura nem cria rolagem horizontal.
- Substituição com vários pares: a coluna cresce para baixo, sem cortar os seletores.
- Pênaltis abertos (o cartão hoje ocupa a largura toda com `:has([open])`) continuam usáveis dentro da aba.
- Testes antigos do Ao vivo que procuram elementos pela posição (ex.: `.added-row` como primeiro filho) — os IDs ficam, mas conferir seletores estruturais.

---

### Task 1: Organização do computador (placar compacto, 3 colunas de ação, lado direito)

**Files:**
- Modify: `public/control.html` (Ao vivo), `public/css/live.css`
- Create: `test/painel-aovivo-chrome.test.js`

**Interfaces:**
- Produces: `div.live-actions` (filhos `#scorerRow`, `#cardRow`, `#subRow`), `div.live-right` (filhos `.live-preview-card` e `article.card.live-side-card` com a linha de Acréscimo e `.name-reveal-row`), `#varRow` ainda no `.live-board` (sai na Task 2).

- [ ] **Step 1: Teste** `test/painel-aovivo-chrome.test.js` (harness de `test/painel-identidade-chrome.test.js`):
  - `computador: gol, cartão e substituição à vista sem rolar` — em 1600×900 e 1366×768, página `live`: `#scorerRow`, `#cardRow`, `#subRow`, `#clockStart` com `getBoundingClientRect().bottom <= innerHeight` e `top >= 0`; os três blocos com o mesmo `top` (±2 px) e `left` crescentes; `document.documentElement.scrollWidth <= innerWidth`.
  - `prévia 16:9 e acréscimo ao lado` — `.live-overlay-preview` largura/altura ≈ 16/9 (±0,02); `#liveAddedInput` e `#nameRevealShow` dentro de `.live-side-card`, com `left` maior que o `right` de `.live-board`.
  - `✎ define o tempo no computador` — `#clockSetPrompt` visível (`offsetParent !== null`) e `.clock-row.set` oculto em 1600×900.
  - `celular continua com acréscimo e nome no placar na aba Placar` — 390×844: `#liveAddedInput` e `#nameRevealShow` visíveis (`offsetParent !== null`) com a aba Placar ativa; sem rolagem horizontal.
  - `notebook: 1000 px sem rolagem horizontal` — 1000×700, ações em uma coluna (lefts iguais ±2 px).
- [ ] **Step 2:** `./runtime/node.exe --test test/painel-aovivo-chrome.test.js` — Expected: FAIL (layout atual).
- [ ] **Step 3: Implementar.** Em `control.html`: envolver `#scorerRow/#cardRow/#subRow` em `<div class="live-actions">` logo após `.live-score-grid`; criar `<div class="live-right">` contendo o `.live-preview-card` e um novo `<article class="card live-side-card">` para onde vão a linha de Acréscimo e `.name-reveal-row`. Em `live.css` (fora do celular): `.live-main` colunas `minmax(0,1fr) 400px` com `align-items:start`; tamanhos da Global Constraints; `.clock-row.set{display:none}` e `#clockSetPrompt` visível; blocos de ação como caixas (`--surface-2`, borda `--line`, raio 8, título 13 px maiúsculo `--muted`, seletor 100%); pares de substituição em grade (Sai em cima, Entra embaixo, × à direita); prévia `flex:none;aspect-ratio:16/9`; `@media(max-width:1100px)` ações em 1 coluna. No celular: `.live-right` e `.live-side-card` sem regras que os escondam (só o `.live-preview-card` some fora da aba Prévia, como hoje).
- [ ] **Step 4:** mesmo comando — Expected: PASS; e `./runtime/node.exe --test test/painel-identidade-chrome.test.js test/live-*.test.js` continua PASS (rodar os que existirem).
- [ ] **Step 5:** commit `feat(painel): Ao vivo — placar compacto e gol/cartão/substituição lado a lado`.

### Task 2: Abas (VAR, Escalação, Pênaltis, …)

**Files:**
- Modify: `public/control.html`, `public/css/live.css`, `public/js/live.js`
- Modify: `test/painel-aovivo-chrome.test.js`

**Interfaces:**
- Consumes: Task 1.
- Produces: `article.card.live-var-card` (contém `#varRow`) como primeiro cartão de `.live-bottom`; `div.live-tabbar` antes de `.live-bottom` com `<button data-live-section="var|lineup|penalties|table|intro|cup|events|stats">`; cartões ligados por `data-live-section` no próprio `article`.

- [ ] **Step 1: Testes** (no mesmo arquivo):
  - `abas: uma por vez, lembrada depois de recarregar` — 1600×900: só o cartão `[data-live-section="lineup"]` visível no início; clicar `[data-live-section="var"]` na barra → só `.live-var-card` visível e botão com `.active`; `Page.reload` → VAR continua selecionada.
  - `abrir pênaltis seleciona a aba Pênaltis` — abrir `#livePenaltyPanel` (`open = true` + evento `toggle`) → aba Pênaltis ativa e cartão visível.
  - `celular: VAR na aba Placar, abas do computador escondidas` — 390×844: `.live-tabbar` oculta; com a aba Placar `.live-var-card` visível e `.live-lineup-card` oculto; com `data-live-tab="lineup"` o inverso.
- [ ] **Step 2:** rodar — Expected: FAIL.
- [ ] **Step 3: Implementar.** `control.html`: mover `#varRow` para `<article class="card live-var-card" data-live-section="var">` (cabeçalho eyebrow "VAR") no início de `.live-bottom`; `data-live-section` nos demais cartões de `.live-bottom`; barra `.live-tabbar` (8 botões, rótulos da Global Constraints). `live.js`: `selectLiveSection(name)` — põe `is-tab-hidden` em todo cartão de `.live-bottom` cujo `data-live-section !== name`, `.active` no botão, grava `placar.liveTab`; na carga usa o valor gravado (ou `lineup`); `toggle` de `#livePenaltyPanel` aberto chama `selectLiveSection('penalties')`. `live.css`: `@media(min-width:781px){.live-bottom{display:block}.is-tab-hidden{display:none}}`; barra no estilo do protótipo; no celular `.live-tabbar{display:none}`, na aba Placar `.live-bottom` aparece só com `.live-var-card`, e nas abas Escalação/Pênaltis `.live-var-card` some (demais regras de hoje mantidas).
- [ ] **Step 4:** rodar — Expected: PASS.
- [ ] **Step 5:** commit `feat(painel): Ao vivo — abas para VAR, escalação, pênaltis e o resto`.

### Task 3: Fotos, versão e notas

**Files:**
- Modify: `package.json`, `public/control.html`, `public/overlay.html`, `test/server.test.js` (`?v=`), `LEIA-ME.txt`

- [ ] **Step 1:** fotos com `../ferramentas-claude/painel/fotos-areas.cjs` (main = antes, worktree = depois; 1600×900, 1366×768 e 390×844) e comparar com o conceito; corrigir diferenças visíveis.
- [ ] **Step 2:** versão 1.0.70 (todos os lugares) e nota no topo do LEIA-ME ("Ao vivo reorganizado (1.0.70): …").
- [ ] **Step 3:** suite completa — Expected: tudo PASS.
- [ ] **Step 4:** commit `chore: versão 1.0.70 (Ao vivo reorganizado)`; fotos ao usuário; junção só com OK e programa fechado.
