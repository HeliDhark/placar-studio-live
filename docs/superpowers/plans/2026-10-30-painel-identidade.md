# Painel — Parte 1: identidade visual — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aplicar a identidade "escuro moderno e limpo" (Segoe UI, destaque azul, cartões discretos) a todas as telas do painel, sem mudar organização nem comportamento.

**Architecture:** Só CSS do painel. Tokens novos em `:root` de `control-base.css`; a fonte do painel (`--panel-font`) vira Segoe UI e todo `font:` que a usa ganha peso 600 explícito; tamanhos da spec nos títulos e no placar do Ao vivo; degradês/sombras decorativos saem. Overlay do OBS intocado.

**Tech Stack:** CSS puro; `node:test` (leitura estática dos CSS + Chrome/Edge headless via CDP).

**Spec:** `docs/superpowers/specs/2026-10-30-painel-identidade-design.md`; conceito aprovado `../ferramentas-claude/painel/proposta-identidade.css` (referência de valores, não copiar com `!important`).

## Global Constraints

- Tokens: `--primary`/`--secondary` `#4c8dff`; `--bg #0f1115`; `--surface #171a20`; `--surface-2 #1e222a`; `--surface-3 #272c35`; `--text #e9ecf1`; `--muted #98a0ad`; `--line #262b33`; `--panel-font: 'Segoe UI', Arial, sans-serif`; `--success`/`--danger` inalterados.
- Fonte Segoe UI, pesos 400 (texto) e 600 (títulos, botões, rótulos, nomes, números); números de placar/relógio `font-variant-numeric: tabular-nums`; sem `letter-spacing` em títulos; eyebrow 11 px maiúsculo 0,8 px.
- Tamanhos: base 14 px; `.topbar h1` 20 px; `.card h2` 16 px; `.team-name` 24 px; `.score-row b` 54 px; `.live-clock > b` 46 px.
- Forma: raio cartão 10 px; botões/campos/itens do menu 8 px; topbar 64 px; botão 36 px de altura; campo 38 px; cartão padding 18 px; sem degradê no `body`, cartões e marca; sem sombras grandes (`0 16px 50px`, `0 18px 60px`…).
- Vermelho (`--danger`) só onde significa retirar/excluir/erro; destaques passam a `var(--primary)`.
- Arquivos do overlay (`public/css/overlay*.css`, `public/js/overlay*.js`) **não mudam**.
- Testes nunca na porta 4567 (servidor de teste com porta aleatória e `PLACAR_DATA_ROOT` temporário); testes de navegador < 60 s.
- Suite: `./runtime/node.exe --test --test-concurrency=1 --test-timeout=60000 test/*.test.js`.
- Commits sem `Co-Authored-By`.

## Review Focus

- Segoe UI é mais larga que a Anton (condensada): nomes longos de time, badges e botões em grades estreitas não podem estourar/encobrir — esperado: reticências ou quebra, nunca rolagem horizontal da página.
- Painel no celular ("Ao vivo numa tela só, também no celular"): em 390 px de largura a página não ganha rolagem horizontal.
- Estados ativos/selecionados (Casa/Visitante, etapas do Preparar, chaves Automático, item do menu) continuam distinguíveis com o azul.
- Botões de perigo (Retirar, Excluir) continuam vermelhos.
- Prévia do OBS e quadriculados (degradês funcionais) continuam aparecendo.

---

### Task 1: Tokens e base (`control-base.css`)

**Files:**
- Modify: `public/css/control-base.css`
- Create: `test/painel-identidade.test.js`

**Interfaces:**
- Produces: tokens da Global Constraints em `:root`; `--panel-font` = Segoe UI (usado pelas outras folhas na Task 2).

- [ ] **Step 1: Testes estáticos** em `test/painel-identidade.test.js` (lê o arquivo com `fs`):
  - `tokens: azul, cinzas neutros e Segoe UI` — `:root` contém `--primary:#4c8dff`, `--bg:#0f1115`, `--surface:#171a20`, `--line:#262b33`, `--panel-font:'Segoe UI'`.
  - `base: sem degradê no fundo e sem Anton no painel` — a regra `body{…}` não contém `gradient(`; `control-base.css` não contém `Anton`.
  - `forma: raios e alturas` — `.card{` contém `border-radius:10px` (ou `var(--radius)` com `--radius:10px`) e `padding:18px`; `.button{` contém `min-height:36px` e `border-radius:8px`; `input,select{` contém `min-height:38px`; `.topbar{` contém `height:64px`.
- [ ] **Step 2:** `./runtime/node.exe --test test/painel-identidade.test.js` — Expected: FAIL (tokens antigos).
- [ ] **Step 3: Implementar em `control-base.css`:** tokens; `html` 14 px Segoe UI; `body` fundo liso `var(--bg)`; `.sidebar` `#121418`; `.brand`/`.brand-mark` sem degradê/sombra (marca azul lisa, raio 8, Segoe 700); `.nav-item` raio 8, ativo `--surface-2` + `inset 3px 0 var(--primary)`, ícone (`span`) Segoe 600 12 px com borda `--line`, ativo azul; `.topbar` 64 px, fundo `var(--bg)`, sem blur, `h1` 600 20 px; `.card` padding 18, fundo `--surface`, sem degradê/sombra, `h2` 600 16 px; `.eyebrow` 600 11 px maiúsculo 0,8 px cor `--muted`; `.button` raio 8, 36 px, peso 600; `input,select` raio 8, 38 px; `label` peso 600; todos os `font:… var(--panel-font)` e `font:… Anton` do arquivo viram `font:600 … var(--panel-font)` (sem `letter-spacing` em títulos); remover o `@font-face` da Anton (o overlay tem o seu em `overlay.css`).
- [ ] **Step 4:** mesmo comando — Expected: PASS; `./runtime/node.exe --test test/server.test.js` continua PASS.
- [ ] **Step 5:** commit `feat(painel): identidade — tokens e base`.

### Task 2: Folhas das áreas (`live.css`, `scenes.css`, `prepare.css`, `catalog.css`)

**Files:**
- Modify: `public/css/live.css`, `public/css/scenes.css`, `public/css/prepare.css`, `public/css/catalog.css`
- Modify: `test/painel-identidade.test.js`
- Create: `test/painel-identidade-chrome.test.js`

**Interfaces:**
- Consumes: tokens da Task 1.

- [ ] **Step 1: Testes.**
  - Estático (em `painel-identidade.test.js`): `nenhuma folha do painel usa Anton nem #e33b2f fixo` — para `live, scenes, prepare, catalog, control-base`: sem `Anton`; `#e33b2f` só se for cor padrão de time (se houver, o teste lista a exceção pelo seletor).
  - Navegador (`painel-identidade-chrome.test.js`, harness de `test/modelo-geometrico-link-chrome.test.js`: servidor de teste, Edge headless, `control.html`, 1600×900):
    - `Ao vivo: Segoe UI semibold nos títulos, nomes e placar; botão principal azul` — `getComputedStyle` de `.topbar h1`, `.team-name`, `.score-row b`, `.live-clock > b`: `fontFamily` começa com `"Segoe UI"`, `fontWeight === '600'`; tamanhos 20/24/54/46 px; `.live-clock > b` com `fontVariantNumeric` contendo `tabular-nums`; o botão `#clockStart` (Iniciar, `.button.primary`) com `backgroundColor === 'rgb(76, 141, 255)'`; `#hideScoreboard` (Retirar) continua com a cor de `--danger`.
    - `nomes longos não estouram e celular sem rolagem horizontal` — trocar via `/api/patch` os nomes do jogo para "SOCIEDADE ESPORTIVA PALMEIRAS" e "CLUB ATLÉTICO MINEIRO": `document.documentElement.scrollWidth <= innerWidth` em 1600×900 e em 390×844 (Emulation), nas páginas `live`, `scenes`, `prepare`, `library`, `settings` (clicar `[data-page-target=…]`).
- [ ] **Step 2:** rodar os dois arquivos — Expected: FAIL (Anton/peso 400/tamanhos antigos).
- [ ] **Step 3: Implementar:** nas quatro folhas, todo `font:… var(--panel-font)` vira `font:600 …` (mesmos tamanhos, salvo os da Global Constraints) e sem `letter-spacing` em títulos/números; `.team-name` 24 px; `.score-row b` 54 px + `tabular-nums`; `.live-clock > b` 46 px + `tabular-nums`; `.added-value`/`.other-team em` com `tabular-nums`; degradês decorativos de superfícies (fundos de cartões/painéis/badges) viram cor lisa de token, mantendo os funcionais (quadriculado da prévia, amostras de cor, barras de progresso); sombras grandes saem; `#e33b2f` usado como destaque → `var(--primary)`; vermelho de perigo → `var(--danger)`. Onde a Segoe estourar, `min-width:0` + `text-overflow:ellipsis` no elemento de texto.
- [ ] **Step 4:** rodar os dois arquivos — Expected: PASS.
- [ ] **Step 5:** commit `feat(painel): identidade nas áreas (Ao vivo, Cenas, Preparar, Banco)`.

### Task 3: Fotos, versão e notas

**Files:**
- Modify: `package.json`, `public/control.html`, `public/overlay.html`, `test/server.test.js` (versão `?v=`), `LEIA-ME.txt`

- [ ] **Step 1: Fotos** com `../ferramentas-claude/painel/fotos-painel.cjs` (estendido para as 5 áreas e para tirar o "antes" do `main` e o "depois" do worktree, sem CSS por cima) — comparar com o conceito; corrigir diferenças visíveis.
- [ ] **Step 2:** versão 1.0.67 (`package.json`, todos os `?v=` em `control.html` e `overlay.html`, as duas linhas de `test/server.test.js`), nota no topo do LEIA-ME ("Painel com visual novo (1.0.67): …").
- [ ] **Step 3:** suite completa — Expected: tudo PASS (anotar intermitentes conhecidos do Modelo 3 se aparecerem e rodá-los sozinhos).
- [ ] **Step 4:** commit `chore: versão 1.0.67 (painel — identidade visual)`; mandar as fotos ao usuário; junção só com OK e programa fechado.
