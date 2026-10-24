# Modelo Linha — plano (v1.0.57)

Especificação: `docs/superpowers/specs/2026-10-24-modelo-linha-design.md` (aprovada em 2026-10-24).

## Decisões
1. **`public/js/overlay-linha.js`** guarda as regras puras e o desenho. As regras exportam `module.exports`:
   - `linhaSnapshot(game, now)`;
   - `goalColors(primary, secondary)`.

   O desenho é `window.PlacarLinha`, com `mount(root)`, `render(snapshot, module, shown)`, `goal(side, snapshot)`,
   `cancelGoals()`, `testGoal(side)` e `hide()`. Os estilos ficam em `public/css/overlay-linha.css`.
2. **Retrato do jogo:** `{ home, away, clockText, period, showPeriod, added, contextual }`.
   - `home` e `away` trazem sigla, cores, texto, placar e escudo.
   - `clockText` = `formatClock(displayClockSeconds(...))`; nos períodos sem relógio, o nome do período.
   - `period` = "1ºT", "2ºT", "1ºP", "2ºP".
   - `showPeriod` = formato "Por tempo" (`displayMode` `period`) e período com relógio.
   - `added` só em período com relógio.
3. **Ritmo da entrada** (o do pacote do Modelo 3): placar 0–600 ms; siglas 600–1750; relógio 1750–2300; período e
   acréscimo 2300–2900. Saída: o inverso, em ~900 ms. Curva `cubic-bezier(.42,0,0,1)`.
4. **Gol:**
   - faixas 0–600 ms (8 faixas, cores alternadas, entrada escalonada);
   - escudo sobe 600–850 e vai para a esquerda 850–1100;
   - GOOOOL 1100–1600;
   - segura até 3600;
   - texto e escudo saem 3600–3800 e faixas descem 3800–4400; o número novo aparece no fim.
   - Fila de gols; `cancelGoals` limpa a fila.
5. **`overlay.js`:**
   - cena `linha` desliga o Modelo 3 (`deactivate`) e os elos de tela do Modelo 3;
   - entrega `goal`, `goalCancel` e `goalTest` da central ao Linha (só com o placar exibido);
   - cena `tv`, como hoje.
6. **Servidor:** `template` aceita `tv` ou `linha`. **Painel:** a escolha de modelo volta em Cenas; trocar zera
   posição e escala; as opções do Modelo 3 somem no Linha.

## Tarefas
1. Regras puras + `test/modelo-linha.test.js`:
   - formatos;
   - acréscimo;
   - períodos sem relógio;
   - dois dígitos;
   - cores do gol.
2. Servidor e painel (modelo nas cenas) + testes.
3. Desenho e animações (CSS e DOM) + ligação no `overlay.js` + teste de navegador, com quadros e a comparação com a arte.
4. Versão 1.0.57, LEIA-ME, suíte inteira e imagens.
