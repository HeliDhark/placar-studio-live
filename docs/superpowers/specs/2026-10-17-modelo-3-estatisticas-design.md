# Modelo 3 (TV) — Estatísticas (etapa 1: painel + faixa)

Data: 2026-10-17. Etapa 1 de 2; a etapa 2 (leitura automática do Flashscore, com opção de travar no manual) terá
especificação própria e preenche os mesmos dados.

## Objetivo

No Modelo 3, mostrar a faixa de estatística do pacote ("Informações": número da casa | nome | número do visitante)
embaixo do placar fechado, como na transmissão (Fla x Corinthians 2026: "8 ESCANTEIOS 0"), com os números ajustados
no painel.

## Decisões do usuário

- Fonte dos números: painel agora; Flashscore na etapa 2 (os dois, com travar no manual).
- Estatísticas: lista fixa + uma personalizada (nome digitado).
- Tempo na tela: escolhido no painel (padrão 7 s); pode tirar antes; trocar com a faixa no ar troca sem sair.
- **Fixa**: opção de deixar a faixa até retirar, sem tempo.
- Abordagem: projeto do pacote (conversor + motor do Modelo 3).

## Comportamento

### Painel (Ao vivo › Estatísticas)
- Linhas: Escanteios, Finalizações, Finalizações no gol, Posse de bola (%), Faltas, Impedimentos, Cartões amarelos,
  Defesas do goleiro, Personalizada (campo de nome).
- Cada linha: casa (− valor +), visitante (− valor +), **Mostrar**.
- Posse: valores com "%"; ajustar um lado faz o outro completar 100.
- Rodapé: **Tempo (s)** (padrão 7), chave **Fixa**, **Retirar**.
- Números por jogo (trocar o jogo da cena traz os números dele).

### Tela (Modelo 3)
- Entra embaixo do placar fechado com a animação do pacote; com tempo, sai sozinha; fixa, só no Retirar.
- Mostrar outra estatística no ar troca nome e números sem sair; mudar o número da que está no ar atualiza na hora.
- Gol, placar aberto, pênaltis, escalação ou placar retirado: a faixa some na hora (sem atrasar o gol); se estava
  fixa, volta com a entrada quando o placar fechado parado reaparece; com tempo, não volta.

## Projeto do pacote (medido)

- `Informações - Pacote Gráfico Globo 2025.xml` (`informacoes`) para todas, e
  `Informações (Porcentagem) - Pacote Gráfico Globo 2025.xml` (`informacoesPct`) para a posse (trilhas um pouco
  diferentes; mesmos textos).
- 8 999 ms: entrada 0–1 716 (varredura verde-limão 0–1 716; caixas 1 200–1 716); parada a partir de 1 716;
  saída 8 616–8 999.
- Textos: `"0"` (casa, à esquerda), `"3"` (visitante, à direita), `"ESCANTEIOS"` (nome, no meio).
- Camadas de referência `ncf.mp4` e a imagem `GC de Gol (FOR)…png` ficam ocultas.

## Arquitetura

- `scripts/alight-para-timeline.js`: projetos `informacoes` e `informacoesPct`.
- Dados do jogo `stats`: `{ corners, shots, shotsOnTarget, possession, fouls, offsides, yellowCards, saves }` cada um
  `{ home, away }`; `custom: { name, home, away }`. Servidor: números inteiros 0–999 (posse 0–100), nome até 24
  caracteres.
- Pedido em `state.visual.statShow = { key, id, seconds, fixed, active }` (como `scorerShow`). Servidor: `seconds`
  1–120 (vazio/0 → 7), `fixed` boolean, `active` boolean, `id` número.
- `public/js/common.js` (puro): `STAT_LABELS`, `model3StatSnapshot(game, statShow)` → `{ key, label, home, away,
  percent }` ou `null` (personalizada sem nome, chave inválida); `possessionPair(value)` → `{ home, away }` somando 100.
- `public/js/overlay-model3.js`: faixa desenhada por cima do placar fechado, ciclo entrada → parada → saída;
  API `showStat(stat, seconds, fixed)`, `hideStat()`, `updateStat(stat)`; some quando o placar sai do fechado
  parado e volta se fixa.
- `public/js/overlay.js`: lê `visual.statShow` (primeira leitura só anota o `id`), chama a API.
- `public/control.html`, `public/js/live.js`: cartão Estatísticas.

## Casos especiais

- Nome longo (até 24) encolhe para caber na caixa do meio; números de 3 dígitos encolhem para caber.
- Personalizada sem nome: Mostrar desligado; `model3StatSnapshot` devolve `null`.
- Fixa ignora o tempo; tempo vazio/0 → 7 s; máximo 120 s.
- Mostrar a mesma estatística no ar: só reinicia o tempo (sem animar).
- Trocar o jogo da cena com a faixa no ar: números do jogo novo; se não houver a personalizada, a faixa sai.
- Recarregar o overlay não mostra pedido antigo.

## Acréscimo livre (pedido do usuário, 2026-10-17)

- No Ao vivo, o número do acréscimo vira campo editável: qualquer valor de 0 a 99 (antes: − / + até 30 e atalhos
  até +7). − / + e atalhos continuam. Servidor guarda inteiro 0–99. A caixa "+N" do Modelo 3 cabe dois dígitos.

## Testes

- Retrato: nome em maiúsculas, "%" na posse, personalizada vazia → null.
- Posse: casa 58 → visitante 42.
- Servidor: limites de números, nome, `statShow`.
- Ciclo: entra, segura pelo tempo, sai; fixa não sai sozinha; Retirar sai; troca no ar não reanima; gol esconde e,
  se fixa, volta depois.
- Conferência visual com o projeto e com o quadro "8 ESCANTEIOS 0" do Fla x Corinthians 2026.
- Fecho: branch `modelo-3-estatisticas`, LEIA-ME, versão 1.0.31, merge com OK do usuário.
