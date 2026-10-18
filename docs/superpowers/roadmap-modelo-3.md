# Planejamento — Modelo 3 (TV) e próximas etapas

Atualizado em 2026-10-17. Ordem de execução de cima para baixo; cada item passa por spec → plano → execução por
partes → merge com OK do usuário.

## Feito (main v1.0.37)

Placar, escalação, estatísticas, cartões, substituição, VAR (com selo, escudo na ponta e troca emendada),
apresentação dos times, gol com autor, soma dos placares (agregado), correções visuais.

## 1. Tabelas — Parte A: classificação (branch `modelo-3-tabelas`)

Decisões do usuário:
- Tabela dentro de cada competição do Banco esportivo.
- Formato: modelos prontos e editáveis (Brasileirão, Champions, Libertadores com grupos, Liga simples) e "Em branco".
  Editável: número de clubes, pontos por vitória/empate, critérios de desempate em ordem (Pontos sempre primeiro;
  Vitórias, Saldo, Gols marcados, Menos gols sofridos, Menos derrotas), faixas coloridas por posição (nome, de–até,
  cor), grupos (quantos e de quantos clubes).
- Entrada por time: V, E, D, GP, GC → P, J, SG calculados; ordem automática; empate total → ordem manual guardada.
- Telas do pacote: mini (10 linhas) e completa (20 linhas); mais de 20 → páginas (10/20) ou "todas em sequência";
  mostrar mais linhas por página: configuração futura. Placar fica na mini e sai/volta na completa.
- Recortes no Ao vivo: qualquer competição do Banco; página; primeiros N; times do jogo; times escolhidos (posições
  reais, tabela mais curta). Grupos: escolher o grupo (título "COMPETIÇÃO · GRUPO A").
- Entregas:
  - **A1** — formato da competição e tabela oficial no Banco; IDs nas plataformas (Flashscore, SofaScore, 365Scores…)
    para times e competições.
  - **A2** — mini e completa na tela com todos os recortes; "Vaga garantida" por time (ex.: campeão da Copa do Brasil
    na Libertadores): escolhe a faixa/vaga, o time aparece com essa cor em qualquer posição e com uma marca; a "vaga
    que desce" é ajustada no fim da faixa (manual).
  - **A3** — classificação ao vivo: jogos da rodada (o da transmissão entra sozinho; outros com placar manual e
    situação Não começou / Ao vivo / Encerrado), tabela ao vivo = oficial + jogos ao vivo/encerrados, título "· AO
    VIVO", setas ▲▼ (diferença para a oficial), opção "Mostrar quando mudar de posição", botão "Fechar rodada"
    (passa os encerrados para a oficial e limpa a lista).

## 2. Tabelas — Parte B: chaveamento de copa

Projeto "Tabela do mata mata (Quartas + PNG)" do pacote; fases até a final; jogos de ida e volta, placar agregado e
pênaltis; escudos e siglas do Banco; salvo na competição. Copas com fase de grupos (Libertadores, Copa do Mundo):
grupos da Parte A + chaveamento da Parte B.

## 3. Alimentadores (fontes de dados)

- Estrutura única de fontes por jogo (Manual, Banco, Flashscore, SofaScore…), todas preenchendo os mesmos dados.
- Casamento pelos IDs nas plataformas guardados no Banco (times, competições e, depois, jogadores); sem ID, pelo nome.
- Flashscore, novas leituras: autor de cada gol (gol com autor automático, esperando até ~5 s pelo nome; precisa de
  um link de jogo com gols para testar), classificação da competição, placares dos outros jogos da rodada.
- SofaScore: nova fonte pela extensão do navegador, lendo só o que aparece na página aberta (como o Flashscore).

## 4. Depois

- Estatísticas etapa 2 (Flashscore preenchendo as estatísticas).
- Levar as funções novas aos Modelos 1 e 2.
- Banco esportivo: lista do elenco, tela nova.
