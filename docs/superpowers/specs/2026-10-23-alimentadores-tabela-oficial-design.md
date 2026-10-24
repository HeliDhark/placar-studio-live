# Alimentadores — Entrega 2: tabela oficial pelo SofaScore

Aprovado pelo usuário em 2026-10-23. Continua a Entrega 1 (`2026-10-23-alimentadores-rodada-sofascore-design.md`).

## Decisões

- Fonte: classificação oficial do SofaScore (`/api/v1/unique-tournament/{ut}/season/{s}/standings/total`), lida
  pelo alimentador do Windows a cada 2 minutos, com o torneio/temporada do jogo já conhecido.
- Chave por competição, no cartão Tabelas: "Tabela oficial pelo SofaScore". Começa desligada (substitui a tabela do
  Banco). Estado em `visual.liveRounds[id].official = { enabled, updatedAt, unknownTeams }`.
- Ligada: a cada leitura, `competition.standings.main` vira a tabela oficial (V, E, D, GP, GC dos times reconhecidos)
  e `competition.manualOrder.main` recebe a ordem do SofaScore (desempate idêntico ao site). Os times entram nos
  participantes.
- Só competições sem grupos (tabela única). Com grupos: a chave fica indisponível, com aviso.
- Reconhecimento dos times igual à Entrega 1 (ID do SofaScore, depois nome único; aprende o ID). Os que faltam vão para
  o mesmo botão "Cadastrar os times que faltam" (união com os da rodada).

## Não contar jogo duas vezes

- Cada jogo do alimentador guarda `homeBase`/`awayBase`: quantos jogos (V+E+D) o time tinha na tabela do Banco.
  Jogo "Não começou": a base acompanha a tabela. Jogo visto pela primeira vez ao vivo: base = jogos atuais. Jogo visto
  pela primeira vez já encerrado: sem base.
- Com a tabela oficial ligada, um jogo do alimentador só soma na classificação ao vivo se os dois times têm base e a
  tabela ainda não passou dela. Sem base ou com a tabela já atualizada, ele já está na oficial e fica fora.
- O jogo da transmissão ligado em Preparar jogo segue a mesma regra, usando as bases do mesmo jogo na lista do
  SofaScore.
- Desligada: comportamento da Entrega 1, sem mudança.

## Fora

Grupos, copa automática (Entrega 3).
