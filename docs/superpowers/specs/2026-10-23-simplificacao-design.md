# Simplificação: só SofaScore e Banco em árvore

Aprovado pelo usuário em 2026-10-23. O sistema ficou complicado de usar e caro de manter (três alimentadores, Banco
com hierarquia de continente/confederação/país/federação, convidados, muitos campos). Objetivo: menos telas, menos
campos, menos código, sem função nova até terminar.

## Decisões do usuário

- Sai o Flashscore e o 365Scores de todo o sistema. Fica o SofaScore (alimentador automático) e o Manual. Sem
  reserva automática: se o SofaScore falhar num jogo, aquele jogo vai no Manual.
- Banco em árvore: Mundo → continentes → países, mais "Outros". Sem confederação/federação (nem como etiqueta).
- Times e seleções ficam dentro do país. Criou no Brasil, é do Brasil (acaba o "convidado" por falta de país).
- Seleções: mesmo cadastro do time, tipo Seleção + categoria (principal, feminino, sub-20, sub-17…). Na tela do país,
  blocos separados "Times" e "Seleções".
- "+ time" no país: Manual (nome, sigla, cores, escudo) ou Importar do SofaScore (busca pelo nome; traz nome, sigla,
  cores, escudo e elenco).
- Competições ficam no lugar a que pertencem; os times disponíveis vêm desse lugar:
  país → times daquele país; continente → times dos países dele; Mundo → seleções (filtradas pela categoria).
  Avançado da competição: "times de outros lugares". "Outros": competições livres, times de qualquer lugar.
- Banco começa do zero. O Banco atual é guardado num arquivo de backup antes de limpar (nada é apagado do disco).
- Origens de cada módulo em Preparar jogo: SofaScore, Banco ou Manual.
- "Importar time" (no país): cola o link do time no SofaScore; vem nome, sigla, cores, escudo, elenco e ID. Seleção
  entra como Seleção com a categoria do SofaScore (feminino, sub-20…).
- "Importar times" (na competição): cola o link da competição no SofaScore; vêm os times da temporada atual. Já no
  Banco (ID do SofaScore ou nome): só entra na competição. Não existe: é criado no país dele (país do SofaScore; país
  que não existe é criado no continente da competição). Andamento "12 de 20" (elencos um time por vez). Importar de
  novo na temporada seguinte: entram os novos, os que saíram deixam a competição e continuam no país. A competição
  guarda o link (rodada e tabela oficial dos alimentadores passam a funcionar sozinhas).
- Manual na competição: "Escolher times" (lista do lugar, com busca), atalho "Usar os times de…" (outra competição do
  mesmo lugar), "+ time" (cria no lugar e já inclui) e, no avançado, "times de outros lugares". Um time é um cadastro
  só, compartilhado entre as competições.
- A importação passa pelo alimentador do Windows (Edge), porque o SofaScore bloqueia acesso direto.

## Partes (cada uma termina com imagens e o OK do usuário)

1. **Só SofaScore.** Remover Flashscore e 365Scores: leitores e importadores do alimentador do Windows, rotas e estado
   no servidor, opções e campos no painel (origens, IDs nas plataformas, textos). Origens de cada módulo passam a ser
   SofaScore, Banco ou Manual. Testes do Flashscore/365 saem junto.
2. **Banco em árvore.** Novo formato do catálogo: lugares (`world`/`continent`/`country`/`other`, com `parentId`),
   times e seleções com `placeId`, competições com `placeId` e "times de outros lugares". Tela nova: árvore à esquerda,
   lugar escolhido à direita (competições, seleções, times, "+ time", "+ competição"). Backup e Banco vazio.
3. **Preparar jogo direto.** Colar o link do SofaScore preenche competição, times, escalação e cores. Corrigir a
   escalação que ficava com o time anterior ao trocar o time.
4. **Importar pelo link.** "Importar time" no país e "Importar times" na competição; "Cadastrar os times que faltam"
   (Ao vivo) cria os times no país certo; as Entregas 1 e 2 passam a usar o Banco novo.

Entre as Partes 1 e 2 o Banco fica sem importação (a única existente era a do Flashscore). O app Android tem uma
leitura do Flashscore que deixa de funcionar com a Parte 1; o código dele não é mexido (não há como gerar o APK aqui).

## Fora

Copa automática (Entrega 3 dos alimentadores) e portar funções para os Modelos 1 e 2: depois da simplificação.
