# Placar Studio Live — status e pendências (23/10/2026)

Documento para retomar o projeto em qualquer IA (Claude, Gemini/Antigravity). Junta o que foi feito no Claude Code
até a v1.0.43 e o que foi feito no Antigravity até a v1.0.45. O mapa técnico de todos os arquivos está em
`docs/MAPA-DO-PROJETO.md`.

---

## 1. Situação das branches (git)

| Branch | Versão | Situação |
|---|---|---|
| `main` | 1.0.42 | Estável. Tem o Modelo 3 completo, as tabelas (A1–A3) e as copas B1–B2. |
| `modelo-3-copas` | 1.0.43 | Copas B3 pronta (jogo ao vivo na copa, Gravar resultado, agregado automático, faixa do confronto). **Ainda não juntada ao main.** |
| `alimentadores-partida` | 1.0.45 | Trabalho do Antigravity. Nasceu da `modelo-3-copas` (tem a B3 dentro). São 19 commits e mais **29 arquivos alterados que ainda não foram salvos em commit** (cerca de 3.500 linhas). Branch atual da pasta. |

**Testes (23/10):** 469 testes, 467 passam. As 2 falhas dependem do ambiente:
- `clock-halftime-intervalo.test.js`: precisa do Chrome sem janela.
- `vasco-boca-stats-e2e.test.js`: precisa do servidor real rodando com um jogo ao vivo.

**Arquivos de teste soltos:**
- `scratch/`: scripts de teste.
- `data/*prof*`, `data/screenshot-profile`, `data/test-edge-profile`: perfis de navegador de teste.
- `data/windows-feeder-profile`: tem 908 MB.

Nada disso faz parte do programa.

---

## 2. O que já está pronto

### Feito no Claude Code (até v1.0.43)
- **Modelo 3 (TV):**
  - Placar fiel ao pacote Globo 2025: entrada/saída, fechado/aberto, relógio, período, acréscimo, cartão vermelho, pênaltis.
  - Gol com e sem autor, cartões (amarelo, vermelho, 2º amarelo), substituição (até 5 pares).
  - VAR completo: checagem → decisão, regras IFAB 2026.
  - Estatísticas e Soma dos placares.
- **Telas cheias:** escalação (sequência + quadro), apresentação dos times, tabela mini e completa (completa linha a linha), copa (chave das quartas à final e confrontos da fase).
- **Tabelas no Banco:** modelos, critérios de desempate, faixas, grupos, vaga garantida. Classificação ao vivo com ▲▼, aviso automático e Fechar rodada.
- **Mata-mata no Banco:**
  - fases de 32 avos à final, ida e volta, pênaltis, 3º lugar, avanço automático;
  - jogo da transmissão entrando sozinho na copa, "Gravar resultado", agregado automático na volta;
  - faixa IDA → VOLTA → AGREGADO.
- **IDs nas plataformas** (Flashscore, SofaScore, 365Scores) em times e competições.

### Feito no Antigravity (v1.0.44 → v1.0.45 e depois)
- **Alimentadores da partida:**
  - Relógio contínuo em segundos (jogos em que o Flashscore mostra segundos) e leitura de acréscimos.
  - A barra do acréscimo aparece aos 45 min como (+ 00:00) e depois mostra o número (+5 00:00).
  - Escalação no layout novo do Flashscore (`wcl-*`), casada automaticamente com o Banco (v1.0.44).
  - Gols com autor, substituições (dos dois times, inclusive simultâneas e triplas) e cartões automáticos (v1.0.45).
  - Correções de nomes trocados (Madueke/Luiz Felipe, Gabriel/Gabriel Bontempo, Pedro/João Pedro) e das substituições do Milan/Bragantino.
- **Relógio e períodos:**
  - Fim de jogo pausa o relógio, com tempo mínimo de 90:00 (ou 120:00 com prorrogação) e rótulo **FINAL**.
  - Barra **INTERVALO** e **INT PRORROGAÇÃO** centralizadas.
  - Correção do relógio no modo manual.
- **Anti-serrilhado** (supersampling 2x) no Modelo 3, como opção em Ajustes.
- **Escalação comparada com a gravação da Globo:**
  - cartões acumulados ao lado do número e na lista de reservas;
  - insígnia de capitão [C] e luva do goleiro;
  - coluna de reservas e barras de entrada na cor do time.
- **Estatísticas sincronizadas com o Flashscore** (8 categorias):
  - mexer numa estatística deixa só ela manual;
  - botão ↺ para voltar ao Flashscore, sem o botão ficar piscando.
- **SofaScore (pelo alimentador do Windows, sem extensão):**
  - placar, relógio, acréscimos, escalação, competição, escudos, cartões, substituições, estatísticas, agregado e disputa de pênaltis (corrigida em 22/10).
  - **Matriz de fontes por módulo** em Preparar jogo (`game.feedSources`): placar, relógio, lances, escalação, apresentação, cores, estatísticas → Flashscore, SofaScore, Banco ou manual.
- **Banco esportivo:**
  - importar e atualizar times e competições pelos alimentadores, com detecção de conflito e IDs;
  - elenco "estilo PES": jogador só num clube, com transferências;
  - escopo geográfico das competições.
- **Ferramentas:** ruflo instalado na pasta (`.claude/`, `.claude-flow/`, `.swarm/`, `CLAUDE.md`, `.mcp.json`) e baterias de testes e2e no Chrome.

---

## 3. O que falta fazer

### Prioridade 0 — arrumar a casa (antes de qualquer função nova)
1. **Salvar em commit** os 29 arquivos alterados da `alimentadores-partida`. Separar por assunto, se possível: pênaltis do SofaScore, fim de jogo/relógio, estatísticas.
2. **Decidir o que entra no git:**
   - Ignorar: `scratch/`, os perfis de navegador em `data/` e os dados do ruflo (`.swarm/`, `.claude-flow/`), se você não quiser versioná-los.
   - Avaliar se `data/windows-feeder-profile` (908 MB) pode ser apagado ou movido para o HD de jogos.
3. **Juntar no main:** primeiro a `modelo-3-copas` (v1.0.43), depois a `alimentadores-partida` (v1.0.45), com os testes passando.
4. **Testes que dependem do ambiente:** marcar como opcionais (pular quando não houver Chrome ou servidor ao vivo), para a bateria ficar verde em qualquer máquina.

### Prioridade 1 — alimentadores (o que ainda não é automático)
1. **Outros jogos da rodada:** ler os placares dos outros jogos da competição (Flashscore/SofaScore) para a classificação ao vivo funcionar sem digitar nada.
2. **Classificação da competição:** importar a tabela oficial da competição pelo alimentador. Existe um plano: `docs/superpowers/plans/2026-10-18-flashscore-competition-import.md`; conferir o que já foi feito.
3. **Copas:** ler os outros confrontos da fase e atualizar a chave sozinho.
4. **Casamento por IDs das plataformas** em todos os pontos (times, competições, jogadores), com o nome como reserva.
5. **365Scores:** o campo de ID existe, mas não há leitor.

### Prioridade 2 — artes e animações que faltam (do levantamento da gravação Fluminense × Santos)
1. **GC de arbitragem** (pré-jogo): árbitro, assistentes, quarto árbitro e VAR, com ícones. O SofaScore já traz o nome do árbitro.
2. **Resultados dos outros jogos da rodada** ("BRASILEIRÃO · RODADA"), em tela ou faixa.
3. **Enquete/QR Code** (interatividade): opcional.
4. Revisão fina das outras cenas do pacote em comparação com transmissões reais.

### Prioridade 3 — levar as funções aos Modelos 1 e 2
Apresentação, tabelas, copa, VAR, substituição e estatísticas foram feitas para o Modelo 3. Falta portar para o
Modelo 1 (padrão) e o Modelo 2 (simplificado), que são em HTML.

### Prioridade 4 — Banco esportivo
1. Tela nova do Banco: mais fácil e bonita, mantendo a hierarquia continente → confederação → país → federação.
2. Pontos em aberto:
   - escudo obrigatório;
   - país exige continente;
   - a lista de elenco mostrava todos os jogadores. Em parte resolvido pelo elenco estilo PES; conferir.

### Prioridade 5 — pequenos itens anotados
- Tabelas: opção de mostrar mais linhas por página.
- Copa: faixa do confronto sem título (o projeto "Informações" só tem um rótulo). Se quiser o título, é preciso outro desenho.
- Chave visual com oitavas (hoje só quartas → final; as oitavas aparecem na lista de confrontos).

### Prioridade 6 — entrega
Gerar o pacote portátil (.zip) da versão final, com LEIA-ME atualizado, para usar no OBS em outro computador.

---

## 4. Lições importantes (para qualquer IA que continuar)

- **Não mandar dados falsos para o servidor real (porta 4567).** Um teste do Antigravity mandou um placar de pênaltis falso e desligou configurações do jogo. Use um servidor de teste em outra porta, com `PLACAR_DATA_ROOT` numa pasta temporária.
- **Os tamanhos das formas do Alight são metades:** um escudo com tamanho 37 tem 74 px.
- **Conferir sempre no instante em que a animação para**, não só no meio. O defeito da tabela completa estava em 2049 ms contra camadas até 2048 ms.
- **Pedidos de animação usam `id`:** a primeira leitura só anota o id, para não repetir animações antigas.
- **O usuário prefere:**
  - português do Brasil;
  - trabalho por etapas (spec → plano → execução por partes);
  - parar com imagens ao fim de cada parte;
  - juntar no main só com o OK dele;
  - visual fiel ao pacote Globo 2025, sem logo da emissora;
  - faixinha das cores manual por jogo, nunca no Banco.
- **O alimentador do Windows** (não a extensão) é o que o usuário usa para Flashscore e SofaScore.
