# Parte 1 — Central de acontecimentos (v1.0.56)

## Objetivo
Uma fonte só para tudo o que acontece no jogo. O servidor anota cada acontecimento uma vez, numa lista numerada. Os
placares (o Modelo 3 agora, os modelos novos depois) só leem a lista e animam. O painel mostra a mesma lista num
cartão "Acontecimentos". Na tela do Modelo 3 nada muda.

## Como é hoje (o problema)
- Quem descobre "saiu gol" é o placar no OBS, comparando o número antigo com o novo (`overlay.js`).
- Cartão, substituição, VAR, autor do gol, estatística e telas chegam como pedidos soltos no estado
  (`visual.cardShow`, `subShow`, `varShow`, `scorerShow`, `statShow`, `introShow`, `tableShow`, `cupShow`, `goalTest`).
- Cada placar teria de repetir essa detecção, e o painel não enxerga nada disso.

## A lista
`state.events = { seq, items: [...] }`, com os últimos 200 acontecimentos (os mais antigos saem). Cada item tem:
`{ id, at, gameId, type, origin, minute, data }`.
- `id`: número crescente (`seq`), que nunca se repete.
- `at`: hora do servidor.
- `origin`: `painel`, `sofascore` ou `sistema`.
- `minute`: texto do relógio no momento ("23'").

## Tipos e de onde nascem
| Tipo | Quando | `data` |
|---|---|---|
| `goal` | o placar de um lado **sobe** (painel ou SofaScore), um acontecimento por gol | `side, from, to, scorer?` |
| `goalCancel` | o placar de um lado **desce** (correção ou gol anulado) | `side, from, to` |
| `card` | pedido de cartão novo (painel ou SofaScore) | `side, type, number, name` |
| `sub` | pedido de substituição novo | `side, pairs` |
| `var` | pedido de VAR novo (checagem, decisão ou retirar) | `phase, side, kind, motive, decision…` |
| `scorer` | faixa do autor pedida sem gol junto | `side, number, name` |
| `period` | o período muda | `from, to` |
| `penalty` | cobrança marcada na disputa | `side, round, index, result` |
| `screen` | escalação, apresentação, tabela, copa ou estatística pedida ou retirada | `kind, action, request` |
| `goalTest` | "Testar gol" | `side` |

Regras:
- **Gol pelo número do placar, nunca por tempo.** 1→2 é um gol; 2→2 não é nada; 3→5 numa leitura são **dois**
  gols (3→4 e 4→5). O autor vem do gol do SofaScore (jogador e minuto) ou do "Gol com autor" do painel.
- **Mesma ordem de hoje:** cartão e VAR anotados antes do gol quando chegam juntos.
- **Prioridade do SofaScore com "Placar" sincronizado:** continua como está; a central só anota o que mudou.
- **Primeira leitura do link do SofaScore** (que só "acerta o relógio") não vira gol.
- **Um jogo sem cena no ar também é anotado.** É o placar que decide se toca, por exemplo "só com o placar exibido".

Os pedidos do painel (`visual.*Show`) continuam como entrada; a central é quem os transforma em acontecimentos.
Assim o painel não precisa mudar a forma de mandar.

## Placares
- **Ao abrir:** o overlay guarda o maior `id` da lista e não toca nada antigo (como hoje).
- **A cada estado novo:** pega os itens com `id` maior que o último visto, só do jogo da cena, em ordem, e entrega ao
  modelo.
- **Modelo 3:** um adaptador liga cada tipo às chamadas que já existem (`playGoal`, `playGoalWithScorer`,
  `cancelGoals`, `playCard`, `playSubstitution`, `varCheck/varDecision/varClear`, `playScorer`, `testGoal`,
  `showStat/hideStat`). As telas (escalação, apresentação, tabela, copa) continuam lendo o estado para o conteúdo e
  a coordenação entre elas (uma espera a outra) fica como está.
- **Modelos novos** vão implementar o mesmo adaptador; o tipo que um modelo não sabe animar é só ignorado.

## Cartão "Acontecimentos" (Ao vivo)
- **Lista do jogo em edição,** do mais novo para o mais antigo (últimos 50), cada linha com:
  - minuto;
  - ícone do tipo;
  - texto ("GOL · Flamengo · 1×0 → 2×0 · Pedro");
  - origem (painel ou SofaScore).
- **Filtros por tipo,** em botões liga/desliga: Gols, Cartões, Substituições, VAR, Telas, Outros. A escolha fica
  guardada só neste computador.
- **Só leitura** nesta parte: não apaga nem refaz acontecimentos.

## Testes
- **Central:**
  - cada tipo;
  - goleada e dois gols entre leituras;
  - correção para baixo;
  - primeira leitura do SofaScore;
  - gol apertado no painel e depois confirmado pelo SofaScore (um só);
  - ordem cartão→gol;
  - limite de 200;
  - `id` nunca repete após reiniciar o servidor.
- **Overlay:** reabrir não repete; só o jogo da cena; o Modelo 3 recebe as mesmas chamadas de hoje para gol, gol com
  autor, correção, cartão, substituição, VAR e teste de gol.
- **Todos os testes atuais do Modelo 3 continuam passando.**
- **Verificação real no servidor de teste:**
  - apertar gol, cartão, substituição e VAR no painel e ver o Modelo 3 tocar;
  - ver o cartão "Acontecimentos" com as linhas;
  - um gol vindo do SofaScore pelo alimentador;
  - imagens no fim.

## Fora desta parte
Modelos novos, a tela da arbitragem, a reforma visual do painel e ações a partir do cartão (refazer ou apagar).
