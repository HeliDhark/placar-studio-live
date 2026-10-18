# Planejamento — Modelo 3 (TV) e próximas etapas

Atualizado em 2026-10-18. Ordem de execução de cima para baixo; cada item passa por spec → plano → execução por
partes → merge com OK do usuário.

---

## O que já está pronto (até v1.0.43)

### Base do Modelo 3 (até v1.0.37 — no `main`)
- **Placar (Modelo 3 / TV):** entrada/saída, fechado/aberto, relógio, período, acréscimo, cartões vermelhos no placar, disputa de pênaltis.
- **Gol e Autor do gol:** animação de gol simples e gol com nome/número do jogador (`golCasa`/`golFora` e `golJogadorCasa`/`golJogadorFora`).
- **Escalação:** sequência linha a linha no campo + quadro final com reservas e técnico (`overlay-model3-lineup.js`).
- **Estatísticas (Etapa 1) e Agregado:** faixa "Informações" (`informacoes` / `informacoesPct`) e "Soma dos Placares" (`soma`).
- **Cartões e Substituição:** amarelo, vermelho, segundo amarelo (com foto opcional) e substituição até 5 pares com atualização da escalação e botão Desfazer.
- **VAR:** checagem no ar → decisão com troca emendada, selo VAR no lugar do escudo e escudo do time na ponta da faixa, aplicando efeito automático no placar/cartões.
- **Apresentação dos times (pré-jogo):** tela cheia com escudos, competição, rodada, estádio e cidade (`overlay-model3-intro.js`).

### 1. Tabelas — Parte A: Classificação (v1.0.38 a v1.0.40 — já no `main`)
- **A1 (v1.0.38):** formato da competição e tabela oficial no Banco esportivo (modelos Brasileirão, Champions, Libertadores com grupos, Liga simples, Em branco; pontos, critérios de desempate, faixas coloridas, grupos) + IDs externos nas plataformas (`flashscore`, `sofascore`, `scores365`).
- **A2 (v1.0.39):** telas Mini tabela (10 linhas, placar continua no ar) e Tabela completa (20 linhas, cortina linha a linha, placar sai e volta); recortes (Página, Primeiros N, Times do jogo, Escolher times, Todas em sequência); "Vaga garantida" por time (bolinha `•` e cor da faixa).
- **A3 (v1.0.40):** classificação ao vivo com jogos da rodada (jogo da transmissão entra sozinho; outros manuais com Não começou / Ao vivo / Encerrado), título `· AO VIVO`, setas `▲▼` de variação de posição, aviso automático quando mudar de posição (`tableAuto`) e botão "Fechar rodada" (grava encerrados na tabela oficial).

### 2. Tabelas — Parte B: Copas / Mata-mata (v1.0.41 a v1.0.43 — pronto no branch `modelo-3-copas`)
- **B1 (v1.0.41 — no `main`):** dados de mata-mata na competição (`knockout`: fases `r64`, `r32`, `r16`, `qf`, `sf`, `final` e `third`), regras puras em `public/js/knockout.js` (cálculo de vencedor, avanço automático, escolha manual) e editor completo no Banco (`public/js/catalog-knockout.js`).
- **B2 (v1.0.42 — no `main`):** projeto `mataMata` no conversor, controlador `overlay-model3-cup.js` + `model3-cup-link.js`, telas **Chave** (quartas → final) e **Confrontos da fase** (lista com blocos espelhados, até 16 por página, cortina confronto a confronto), cartão "Copa" na página Ao vivo.
- **B3 (v1.0.43 — no branch `modelo-3-copas`, aguardando merge no `main`):** reconhecimento automático do jogo da transmissão na copa (`broadcastTie` e `liveKnockout`), botão **"Gravar resultado"** no cartão Copa, preenchimento automático da base do agregado no jogo de volta (`aggregateBase`) e faixa **"Confronto do jogo"** (`IDA → VOLTA → AGREGADO → PÊNALTIS` ciclando a cada 3 s na faixa Informações).

---

## O que falta fazer (próximas etapas)

### Passo imediato: Fechar Copas B3 (v1.0.43)
- [ ] **Merge do branch `modelo-3-copas` no `main`**: a entrega B3 (`v1.0.43`) e o `docs/MAPA-DO-PROJETO.md` já estão prontos e testados (324 testes passando), faltando apenas aprovar/fazer o merge no `main`.

### 3. Alimentadores (fontes de dados automáticas)
- [ ] **3.1 Estrutura unificada de fontes por jogo:**
  - Padronizar a entrada de dados (`Manual`, `Banco`, `Flashscore`, `SofaScore`…) para que todas alimentem o mesmo formato no servidor.
  - Casamento automático usando os `externalIds` (`flashscore`, `sofascore`, `scores365`) já salvos no Banco esportivo para competições, times e (novo) jogadores; quando não houver ID cadastrado, casamento pelo nome/sigla.
- [ ] **3.2 Novas leituras do Flashscore (extensão, alimentador Windows e app Android):**
  - **Autor do gol automático:** detectar quem fez o gol na página do jogo (esperando até ~5 s caso o nome apareça logo depois do gol) e disparar a animação de gol com autor (`scorerShow`).
  - **Classificação da competição:** ler a aba de classificação do Flashscore para importar/atualizar a tabela oficial no Banco esportivo.
  - **Placares dos outros jogos da rodada / fase da copa:** alimentar automaticamente os jogos da rodada na "Classificação ao vivo" (Parte A3) e os confrontos da fase na Copa (Parte B).
- [ ] **3.3 Nova fonte — SofaScore (extensão do navegador):**
  - Ler os dados visíveis na página aberta do SofaScore (placar, relógio, período, cartões, autor do gol, estatísticas) nos mesmos moldes da extensão do Flashscore.

### 4. Etapas seguintes (Depois dos alimentadores)
- [ ] **4.1 Estatísticas — Etapa 2:**
  - Alimentadores (Flashscore / SofaScore) preenchendo automaticamente os campos de estatísticas do jogo (`stats`: posse, finalizações, escanteios, faltas, impedimentos, cartões amarelos, defesas).
- [ ] **4.2 Levar funções novas aos Modelos 1 (padrão) e 2 (simplificado):**
  - Exibir nos Modelos 1 e 2 (HTML/CSS) os recursos criados durante o ciclo do Modelo 3 que ainda são exclusivos do modelo de TV (ou permitir usar os painéis de Tabela/Copa/Apresentação em conjunto).
- [ ] **4.3 Banco esportivo — melhorias de elenco e telas:**
  - Nova visualização/lista de elenco dos clubes e seleções, com IDs externos por jogador e edição rápida.
  - Opção futura nas tabelas: configurar número customizado de linhas por página além do padrão 10 (mini) / 20 (completa).
  - Fora do escopo inicial de copas (se desejado depois): destaque visual do time vencedor na chave, preenchimento automático do mata-mata a partir dos classificados dos grupos.
