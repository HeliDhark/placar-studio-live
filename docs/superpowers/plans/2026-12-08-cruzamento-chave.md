# Cruzamento dos grupos na chave — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Escolher o cruzamento dos grupos no Formato e arrastar qualquer posição de grupo para qualquer vaga da Chave.
**Architecture:** Regras puras novas em `public/js/knockout.js` (testadas em `test/knockout.test.js`); a aba Formato
(`catalog-format.js`) usa as regras para montar `knockout.slots`; a aba Chave (`catalog-knockout.js`) ganha a lista de
posições e o soltar na vaga. Nada muda em `groupFeed` (já resolve qualquer `{ group, position }`).
**Tech Stack:** JS no navegador (IIFE, `window.PlacarKnockout`), testes `node --test` com `vm`.
**Spec:** docs/superpowers/specs/2026-12-08-cruzamento-chave-design.md

## Global Constraints
- Textos em português, como o resto do painel. Testes nunca usam a porta 4567 (cópia em 48150).
- Seed vazio = `{}`; seed de grupo = `{ group: <id>, position: <n> }`.

## Review Focus
- Confronto com placar/pênaltis/vencedor não pode receber posição (travado) — teste em `placeSeed`.
- Soltar numa vaga que tinha time escolhido à mão: o time sai (`homeId`/`awayId` = '') — teste em `placeSeed`.
- Número ímpar de grupos ou total que não fecha chave: sem cruzamento pronto, aviso — teste em `crossPairings`/`crossSlots`.
- Mesma posição em duas vagas: aviso — teste em `slotWarnings`.
- Competição do SofaScore: nada editável (segue a regra atual `sofaCupEnabled`).

---

### Task 1: Regras do cruzamento (`knockout.js`)
**Interfaces — Produces:**
- `crossPairings(count: number) -> Array<{ key: string, label: string, pairs: number[][] }>` — índices de grupo;
  para cada k = 2..count, parceiro do primeiro livre i = livre em i+(k−1), senão o próximo livre; duplica removidas por `key`.
  Vazio se `count` ímpar ou < 2. Rótulo com letras: "A×B e C×D".
- `crossSlots(groups, direct, pairs) -> { phase, slots } | { warning }` — em cada par (X,Y): p = 1..direct gera
  `Xp × Y(direct+1−p)`; depois, na segunda metade, `Yp × X(direct+1−p)`; total = 2·Σ jogos; fase pelo total de times (4→sf … 64→r64).
- `freeSlots(total) -> { phase, slots } | { warning }` — vagas `{ home: {}, away: {} }`.
- `placeSeed(knockout, phaseKey, index, side, seed) -> { ok: true } | { ok: false, reason }` — muda o objeto: `slots[phase][index][side] = seed`, `ties[phase][index][side+'Id'] = ''`; recusa se o confronto tem `leg1|leg2|penalties|winnerId`.
- `slotWarnings(slots) -> { repeated: string[], empty: number }` — `repeated` = "group:position" usados mais de uma vez.
- [ ] Testes em `test/knockout.test.js`: 4 grupos → 3 opções (A×B e C×D, A×C e B×D, A×D e B×C); 3 grupos → []; `crossSlots` 4 grupos, direct 2, A×B/C×D → fase qf, jogo 1 = 1ºA×2ºB, jogo 3 = 1ºB×2ºA; direct 1 com 2 grupos → sf? (2 times → aviso); `placeSeed` trava confronto com `leg1`, limpa `homeId`; `slotWarnings` acha repetida e vazia.
- [ ] Rodar (falha), implementar, rodar (passa), commit.

### Task 2: Formato › Cruzamento (`catalog-format.js`)
- [ ] Select `#catalogFormatCross` no cartão "Montar a chave" quando `plan.kind === 'groups'`, grupos pares e sem terceiros diretos:
  opções `auto` ("Automático: melhores × piores"), cada `crossPairings` (`label`) e `free` ("Livre: eu arrasto na Chave").
- [ ] `build()`: `auto` = como hoje; par = `crossSlots(groups, plan.direct, pairs)`; `free` = `freeSlots(groups.length * plan.direct)`.
- [ ] Teste de texto no `test/knockout.test.js` (o arquivo usa `catalogFormatCross`, `crossSlots`, `freeSlots`); conferir no navegador. Commit.

### Task 3: Chave › posições arrastáveis (`catalog-knockout.js`, `public/control.html`, `public/css/catalog.css`)
- [ ] Caixa `#catalogKnockoutPositions` (criada no `renderTies` da primeira fase, só com `seeding === 'groups'` e sem SofaScore):
  por grupo, chips "1º A … Nº A" (N = `format.plan.teamsPerGroup` ou tamanho do grupo, mínimo 2), `draggable`; clique escolhe.
- [ ] Cada lado da vaga aceita soltar uma posição (e clique na vaga com uma posição escolhida): `K().placeSeed(...)`; recusa → mensagem em `#catalogKnockoutSeedInfo`.
- [ ] Avisos de `slotWarnings` (amarelo) acima dos confrontos.
- [ ] Teste de texto (usa `placeSeed`, `slotWarnings`, `catalogKnockoutPositions`); conferir no navegador na cópia (48150). Commit.
