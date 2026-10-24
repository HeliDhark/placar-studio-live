# Central de acontecimentos — plano (v1.0.56)

Especificação: `docs/superpowers/specs/2026-10-24-central-acontecimentos-design.md` (aprovada em 2026-10-24).

## Decisões de implementação
1. **Detecção pura em `public/js/event-central.js`** (`window.PlacarEvents` + `module.exports`):
   `detectEvents(memory, state, context) → { memory, events }`.
   - `memory` guarda, por jogo, o placar, o período e as marcas de pênaltis, e os `id` dos pedidos `visual.*Show`
     e de `goalTest` por cena.
   - `context = { origin, gameId, now }`.
   - Sem `memory` anterior (servidor acabou de abrir) só marca a referência: não gera nada.
2. **Ordem dentro de uma detecção:** VAR → cartão → substituição → gols/correções → autor sem gol → período →
   pênaltis → telas → teste de gol (a mesma ordem do overlay de hoje).
3. **Jogo de cada acontecimento:**
   - os do placar, do período e dos pênaltis vêm do próprio jogo;
   - os pedidos `visual.*Show` vão para `context.gameId`: o jogo do SofaScore na leitura, ou o jogo em edição
     (`games.activeId`) no painel;
   - o `goalTest` leva o `visualId` da cena.
4. **Gol:** um acontecimento por ponto de diferença (3→5 dá dois). O autor vem do `scorerShow` novo com `withGoal`
   do mesmo lado; vai no último gol daquele lado.
5. **Servidor:**
   - a memória fica no processo; os acontecimentos vão para `state.events = { seq, items }`, com os últimos 200;
   - o `seq` continua depois de reiniciar o servidor;
   - `commit(origin, gameId)` chama a central;
   - o temporizador do gol pendente também chama;
   - o painel não consegue escrever `events` (o pedido é descartado).
6. **Overlay:**
   - guarda o maior `id` ao abrir;
   - consome só `goal`, `goalCancel`, `card`, `sub`, `var`, `scorer` e `goalTest` (este pela cena), do jogo da cena,
     ligando às mesmas chamadas do Modelo 3 de hoje;
   - gol só toca com o placar exibido (como hoje);
   - estatística, telas e a retomada do VAR ao abrir continuam lendo o estado.
7. **Painel:**
   - cartão "Acontecimentos" no Ao vivo (`live.js` + `control.html`) com os últimos 50 do jogo em edição;
   - filtros Gols, Cartões, Substituições, VAR, Telas e Outros, guardados no `localStorage`.

## Tarefas
1. `event-central.js` + `test/event-central.test.js`. Casos:
   - cada tipo;
   - goleada e dois gols numa leitura;
   - correção;
   - primeira leitura;
   - gol do painel depois confirmado pelo SofaScore (um só);
   - ordem cartão→gol;
   - autor no gol certo;
   - jogo de cada pedido.
2. Servidor:
   - `state.events` normalizado, limite de 200, `seq` contínuo;
   - ganchos no `commit`, na leitura do SofaScore e no gol pendente;
   - `events` do painel ignorado;
   - testes em `test/event-central-server.test.js`.
3. Overlay lendo a lista:
   - tirar a detecção por pedidos;
   - testes: reabrir não repete; só o jogo da cena; os testes do Modelo 3 (Chrome) continuam passando.
4. Cartão "Acontecimentos" no painel + teste do HTML.
5. Versão 1.0.56, LEIA-ME, suíte inteira, verificação real (painel e alimentador) e imagens.
