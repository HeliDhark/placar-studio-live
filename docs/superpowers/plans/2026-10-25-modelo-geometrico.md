# Modelo Geométrico — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Terceiro modelo de placar por cena — o Modelo Geométrico — com a entrada dos escudos, o placar compacto, o relógio com acréscimo e o placar aberto pelo botão.

**Architecture:** Um arquivo de overlay próprio (`overlay-geometrico.js`: regras puras + desenho, como o `overlay-linha.js`) e um CSS próprio; o servidor aceita o modelo `geometrico` e o campo `open` no módulo do placar da cena; o painel ganha a opção no seletor de modelo e o botão Abrir/Fechar; `overlay.js` ganha o ramo do modelo.

**Tech Stack:** JS puro (IIFE + `window.*`), WAAPI, filtro SVG para os contornos dos escudos, `node:test` (Node + Chrome/Edge headless).

**Spec:** `docs/superpowers/specs/2026-10-25-modelo-geometrico-design.md`; medidas e conceito: `docs/superpowers/specs/modelo-geometrico/ref-conceito.html` (estados `#final`, `#aberto`), `ref-posicao.svg`, `ref-aberto.svg`.

## Global Constraints

- Medidas do compacto (px, origem no canto do bloco da casa) e do aberto exatamente como na spec / `ref-conceito.html` (`.pg .block`, `.square`, `.vline`, `.dig span` top 22 px, `.abbr` top 13 px, `.clock`, `.comp`; aberto = escala 0,928 com deslocamento (454, −5,65) relativo à posição compacta).
- Fontes: Anton (siglas, nomes, números), League Spartan 700 (relógio, campeonato). Cores: preto `#000`, branco, faixa na cor principal (`liftBlack`).
- Estado final de cada animação no estilo (regra do OBS). Arquivos < 500 linhas.
- Testes nunca na porta 4567; cada arquivo de teste chrome < 60 s; matar processos ao fim. Sem Co-Authored-By.
- Suite: `./runtime/node.exe --test --test-concurrency=1 --test-timeout=60000 test/*.test.js`.

## Review Focus

- Escudo ausente ou que não carrega: entrada continua (contornos redondos, sigla no lugar), nada trava.
- Placar com 10+ gols de um lado: o número cabe na metade do quadro, a forma não muda.
- Abrir/fechar durante a entrada ou a saída: termina no estado pedido, sem peças presas.
- Cena trocada para outro modelo com o Geométrico aberto: some; voltar mostra no estado guardado (aberto/compacto).
- Relógio com acréscimo e contexto (INT. PRORROGAÇÃO): a caixa alarga centrada e não pula enquanto o tempo corre.

---

### Task 1: Servidor e painel (modelo, campo `open`, botão)

**Files:** `server.js` (`SCOREBOARD_TEMPLATES`, normalização do módulo do placar: `open` booleano, padrão `false`), `public/control.html` (opção `<option value="geometrico">Modelo Geométrico</option>`; botão `#visualGeoOpen` no cartão "Modelo e jogo" e `#liveGeoOpen` no Ao vivo), `public/js/scenes.js` (dica do modelo, esconder opções do Modelo 3, botão alterna `open` da cena ativa e mostra "Abrir placar"/"Fechar placar"; só visível com o Geométrico), `public/js/live.js` (mesmo botão para a cena exibida)
**Test:** `test/modelo-geometrico.test.js` (servidor via `migrateState`, como `modelo-linha.test.js`), `test/server.test.js` (ids no HTML)

- [ ] Step 1: testes — cena com `template: 'geometrico', open: 1` normalizada → `template 'geometrico'`, `open true`; `open` ausente → `false`; outro valor de modelo → `tv`; `control.html` contém `value="geometrico"`, `id="visualGeoOpen"`, `id="liveGeoOpen"`.
- [ ] Step 2: rodar — FAIL. Step 3: implementar. Step 4: rodar — PASS. Step 5: commit `feat(geometrico): modelo nas cenas e botão abrir/fechar`.

### Task 2: Regras puras (`overlay-geometrico.js`)

**Produces:** `window.PlacarGeometricoRules = { geoSnapshot(game, now) -> Snap, digitScale(score) -> number, ringColors(primary, secondary) -> [c1, c2], clockLabel(match, clock, now) -> { text, added } }`
- `Snap = { home: Team, away: Team, homeScore, awayScore, clock: { text, added }, competition }`, `Team = { abbr, name, crest, strip, ring: [c1, c2] }` (maiúsculas pt-BR; `strip = liftBlack(primary)`; `ring = ringColors`).
- Períodos `1T/2T/1P/2P`; sem relógio: `PRÉ-JOGO`, `INTERVALO`, `INT. PRORROGAÇÃO`, `PÊNALTIS`, `FINAL`; `added` só com relógio (`+N`).
- `digitScale`: 1 para um dígito; 0,62 para dois; 0,45 para três.
- `ringColors`: principal + secundária; secundária ausente ou parecida → principal escurecida (mesma regra de `goalColors` do Linha).
**Test:** `test/modelo-geometrico.test.js` — snapshot com sigla/nome/cores, período, acréscimo, contexto, `digitScale(10) === 0.62`, time preto → `strip '#363636'`, competição em maiúsculas.
- [ ] TDD como sempre; commit `feat(geometrico): regras do placar`.

### Task 3: Desenho do compacto, entrada, saída e troca de número

**Produces:** `window.PlacarGeometrico = { mount(root), render(snap, module, shown), setOpen(open, instant), hide(), debug() -> { shown, open, phase, home, away } }` (`phase`: `'in'|'idle'|'out'|'opening'|'closing'`)
- Entrada (tempos da spec, ~2,9 s): anéis (3 contornos por escudo: filtro SVG `feMorphology dilate` + `feComposite out` sobre a imagem do escudo, com a cor via `feFlood`; imagem pelo proxy `/api/image-proxy?url=` quando externa) → silhueta → escudo → quadro abre (clip horizontal) → linha (scaleY) → escudos deslizam para trás do quadro → blocos saem do quadro + números saem da linha (clip na metade) → relógio desce. Sem escudo: anéis/silhueta circulares e a sigla no lugar.
- Saída (~900 ms): relógio sobe, blocos e números voltam, linha fecha, quadro fecha.
- Troca de número: antigo sai para cima, novo entra de baixo (~400 ms), escala de `digitScale`.
- Caixa do relógio: largura pelo texto com o dígito mais largo (como `clockSlotWidth` do Linha), mínimo 159,8 px, centrada em x 199,7.
**Test:** `test/modelo-geometrico-chrome.test.js` — página do overlay com cena Geométrico; durante a entrada: aos ~300 ms `.geo-ring` presentes; aos ~1,2 s o quadro com clip parcial; no fim `debug().phase === 'idle'` e caixas (getBoundingClientRect) do bloco da casa, quadro, bloco visitante e relógio a ≤ 2 px de `53.25/69.65/120/105.5`, `173.05/42.65/159.8/159.8`, `332.85/69.65/119.9/105.5`, relógio centrado em x 252,95; placar 10×0 → largura do número ≤ 79,9; saída → `shown false`.
- [ ] TDD; commit `feat(geometrico): placar compacto com a entrada dos escudos`.

### Task 4: Placar aberto

- `setOpen(true)`: palco anima para `translate(454·s, −5,65·s) scale(0,928·s)` (s = escala da cena), blocos alargam de 119,8 → 438 px (nomes no lugar das siglas; nome encolhe para caber em 438 − 40), escudos saem de trás do quadro e correm por trás dos blocos até as pontas (centro a 90,5 px da ponta), faixa do campeonato desce (se houver competição). `setOpen(false)`: o inverso. ~1,2 s cada. `instant`: direto ao estado.
**Test:** no mesmo chrome test (ou arquivo próprio se passar de 60 s): `setOpen(true)` → após 1,6 s caixas do quadro a ≤ 2 px de `618.5/37/148.3/148.3`, faixa do campeonato `351.9/242.4/681.4/38.3`, escudos visíveis fora dos blocos; nome "BOCA JUNIORS" cabe no bloco; `setOpen(false)` → volta às medidas do compacto.
- [ ] TDD; commit `feat(geometrico): placar aberto`.

### Task 5: Ligar ao overlay

- `overlay.js`: ramo `template === 'geometrico'` — Modelo 3 e Linha saem (`deactivate`/`hide` + limpezas do Linha), `PlacarGeometrico.mount/render(geoSnapshot(game), module, shown)`; `setOpen(module.open === true, firstRender)`; gol/correção/teste → só re-render (troca do número); poll sem estado novo re-renderiza (relógio). Ramo dos outros modelos: `PlacarGeometrico.hide()`.
**Test:** `test/modelo-geometrico-link-chrome.test.js` — cena no Geométrico com a barra no ar → entrada e `idle`; patch `open: true` no módulo → `debug().open`; reload → aberto parado (sem entrada); gol → número novo; cena para `tv` → `shown false` e Modelo 3 ativo.
- [ ] TDD; suite completa; commit `feat(geometrico): ligado ao overlay`.

### Task 6: Imagens, versão 1.0.61 e notas

- [ ] Fotos no servidor de teste: entrada em quadros (anéis, quadro, linha, blocos/números, relógio), compacto ao lado do `ref-posicao.svg`, aberto ao lado do `ref-aberto.svg`, acréscimo e contexto; corrigir diferenças.
- [ ] Versão 1.0.61 (`package.json`, `?v=`, `test/server.test.js`), LEIA-ME; suite completa; commit `chore: versão 1.0.61 (Modelo Geométrico)`.
- [ ] Mandar as imagens; junção só com OK e o programa fechado.
