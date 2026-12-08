# Cruzamento dos grupos na chave (desenho curto, aprovado em 08/12/2026)

## Por quê
O usuário quer decidir como os grupos se cruzam no mata-mata, como em competições reais: "Grupo 1 cruza com o 2" (ou 3, 4…)
de uma vez, ou à mão ("o 1º do Grupo 1 pega o 3º do Grupo 3"), arrastando posições para a chave — antes da competição e
também com ela em andamento.

## Hoje
- Formato › "Montar a chave pelo formato" (catalog-format.js `build` → knockout.js `planSlots`) cruza sozinho (melhores × piores
  de outro grupo); não dá para escolher.
- Chave (catalog-knockout.js): o ↔ só troca duas vagas que já existem; posição que não está na chave (ex.: 3º quando passam 2)
  não aparece; troca bloqueada se algum dos dois confrontos tem resultado.
- A vaga guardada é `knockout.slots[fase][jogo] = { home: seed, away: seed }`, seed `{ group, position }` (ou terceiros).
  `groupFeed` já resolve qualquer posição de qualquer grupo.

## Abordagens consideradas
1. **Cruzamento no Formato + posições arrastáveis na Chave (escolhida)**: aproveita o `slots` e o arrastar que já existem.
2. Editor de chave separado (tela nova só para montar vagas): mais trabalho, duplica a aba Chave.
3. Só os cruzamentos prontos, sem manual: não atende "1º do grupo 1 × 3º do grupo 3".

## Desenho
1. **Formato › Montar a chave**: escolha "Cruzamento" — pares de grupos prontos (A×B e C×D; A×C e B×D; A×D e B×C …) e "Livre".
   Em cada par (X, Y) com D diretos: Xp × Y(D+1−p) e Yp × X(D+1−p); os jogos "X1" de cada par ficam numa metade da chave e
   os "Y1" na outra. Só aparece com número par de grupos e sem terceiros entrando direto (aí segue o automático de hoje).
   "Livre" cria as vagas vazias para arrastar.
2. **Chave**: ao lado dos confrontos da primeira fase, a lista de todas as posições de cada grupo (1º…Nº, N = times por grupo
   ou tamanho do grupo). Arrastar (ou clicar na posição e depois na vaga) põe aquela posição na vaga; o time escolhido à mão
   naquela vaga sai, para a posição valer.
3. **Durante a competição**: pode mexer em toda vaga cujo confronto ainda não tem placar, pênaltis nem vencedor; as outras
   ficam travadas com aviso.
4. **Avisos** em amarelo: posição usada em duas vagas; vaga vazia.

## Fora
Repescagem dos terceiros; cruzamento com terceiros direto (segue o automático); fases depois da primeira (seguem sozinhas).
