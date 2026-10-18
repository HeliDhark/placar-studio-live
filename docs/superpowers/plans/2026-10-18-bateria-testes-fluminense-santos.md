# Bateria de Testes Fluminense x Santos (Triplo Planejamento)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Executar uma bateria exaustiva de testes automatizados e operacionais para a partida Fluminense x Santos (Flashscore `MF0OCIC6`), cobrindo ingestão ao vivo, eventos de jogo, casos de borda e importação com anti-conflito no Banco esportivo.

**Architecture:** Planejamento em 3 perspectivas (Passes 1, 2 e 3) integrando o ingestor de dados do Flashscore, reconciliação de estado no servidor (`server.js`), renderização visual no Modelo 3 TV (`public/js/overlay-model3.js`), motor de catálogo e anti-conflito (`public/js/catalog-apply.js`) e bateria de testes automatizados em Node.js (`test/fluminense-santos-battery.test.js`).

**Tech Stack:** Node.js (test runner nativo `node:test`), HTTP/JSON APIs, WebSocket (CDP Edge), Canvas 2D (Modelo 3 TV), HTML5/Vanilla JS.

**Spec:** `docs/superpowers/plans/2026-10-18-importacao-times-fotos-e-conflitos.md` e dados ao vivo da partida Fluminense x Santos (`MF0OCIC6`).

## Global Constraints

- Seguir estritamente a convenção de vocabulário do sistema: usar apenas **jogo** e **cena** (nunca "partida" ou "visual").
- Zero dependências npm em runtime; execução exclusiva via `.\runtime\node.exe`.
- Preservar integridade dos 341 testes unitários existentes em `test/server.test.js`.
- Todo evento retroativo de gol ou substituição deve ser assimilado silenciosamente, sem spam de GCs.

## Review Focus

1. **Gols simultâneos ou com autor atrasado:** O placar sobe de 1x0 para 1x1 e o autor chega segundos depois sem perder o vínculo.
2. **Substituições múltiplas em levas ao vivo:** Trocas de ambos os lados no mesmo minuto preservam o histórico em `subLog` e geram fila ordenada de exibição.
3. **Ajuste de minuto retroativo pelo Flashscore:** Mudança de minuto não re-dispara GC nem duplica registros de substituição.
4. **Anulação de gol por VAR:** Redução do placar remove eventos pendentes e aciona a correção limpa.
5. **Importação para o Banco esportivo com detecção anti-conflito:** Salvar Fluminense e Santos associa os IDs Flashscore `EV9L3kU4` e `n3QdnjFB`, preservando elencos e fotos sem gerar clubes duplicados.

---

# Planejamento 1 (Passe 1): Fluxo Funcional de Eventos em Tempo Real

Foco no ciclo de vida normal da transmissão ao vivo com dados reais da partida Fluminense x Santos.

### 1.1. Ingestão de Escalações e Dados Oficiais
- **Mandante:** Fluminense (`EV9L3kU4`)
  - 11 titulares reais (Fábio, Samuel Xavier, Ignacio, Igor Rabello, René, Hércules, Nonato, Agustín Canobbio, Acosta L., Soteldo Y., Castillo R.).
  - Técnico: Marcão.
  - 12 reservas reais carregados na lista de suplentes.
- **Visitante:** Santos (`n3QdnjFB`)
  - 11 titulares reais (Diógenes, Rodinei, Lucas Veríssimo, Luan Peres, Barreal A., Gabriel Bontempo, Gustavo Henrique, Coutinho, Neymar, Everton, Gabriel).
  - Técnico: Cuca.
  - 12 reservas reais carregados na lista de suplentes.

### 1.2. Gol ao Vivo e Autor
- Gol real aos 4': 1-0 Fluminense (Castillo R.).
- Validação de chegada de gol subsequente:
  - Gol com autor imediato: placar sobe e GC dispara com nome e número.
  - Gol sem autor no primeiro payload: placar sobe (ou aguarda até 5s em `pendingFlashscoreGoals`) e emite a faixa do autor assim que o nome for disponibilizado pelo Flashscore.

### 1.3. Substituições ao Vivo (Leves e Fila)
- Substituição individual em tempo real: sai um titular, entra um reserva do banco.
- Atualização atômica em `lineup.starters`, `lineup.bench`, `lineup.subbedOff` e `lineup.subLog`.
- Emissão de evento visual `subShow` para o Modelo 3 TV apenas se `initialSubsSynced === true`.

---

# Planejamento 2 (Passe 2): Resiliência, Estresse e Casos de Borda

Foco em falhas de rede, manobras anômalas do alimentador e regras complexas de jogo.

### 2.1. Conexão Tardia / Reconexão com Eventos Retroativos
- Conectar a partida já com o placar de 1x0 e gols/substituições preexistentes.
- O servidor assimila as escalações atuais e o placar sem disparar enxurrada de animações antigas na tela.

### 2.2. Alteração de Minuto pelo Flashscore
- O Flashscore ajusta um minuto (ex: 68' para 69').
- A rotina `isSubAlreadyApplied` detecta que o jogador que saiu já está em `subbedOff` ou `subLog` e bloqueia nova animação.

### 2.3. Cartões Vermelhos e Expulsões
- Cartão vermelho direto ou segundo amarelo para jogador de linha.
- Atualização do contador de expulsões no placar (`teams.home.redCards` ou `teams.away.redCards`).
- Disparo de GC de cartão vermelho.

### 2.4. Gol Anulado por VAR
- Placar sobe para 2x0 e subsequentemente é cancelado para 1x0 pelo VAR.
- O servidor cancela gols pendentes e restaura o placar anterior sem travar a contagem do relógio.

### 2.5. Transições de Período e Acréscimos
- 1º Tempo (`FIRST_HALF`) -> Intervalo (`HALF_TIME`) -> 2º Tempo (`SECOND_HALF`) -> Fim de Jogo (`FINISHED`).
- Suporte a acréscimos livre e formato `45+X` / `90+X:SS`.

---

# Planejamento 3 (Passe 3): Banco Esportivo, Anti-Conflito e Interface

Foco na persistência dos clubes, integração visual e botões de operação no painel.

### 3.1. Importação dos Clubes do Jogo para o Banco Esportivo
- Salvar Fluminense do jogo no Banco:
  - Cria ou atualiza o clube com ID externo Flashscore `EV9L3kU4`.
  - Importa os 11 titulares + 12 reservas com números, nomes e posições.
  - Importa o técnico Marcão.
- Salvar Santos do jogo no Banco:
  - Cria ou atualiza o clube com ID externo Flashscore `n3QdnjFB`.
  - Importa os 11 titulares + 12 reservas com números, nomes e posições.
  - Importa o técnico Cuca.

### 3.2. Detecção Ativa Anti-Conflito
- Buscar no catálogo por `findTeamMatch`:
  - 1º critério: ID externo Flashscore.
  - 2º critério: ID externo SofaScore.
  - 3º critério: Nome compatível (`Fluminense` / `Santos`).
- Clique repetido em "Salvar no Banco":
  - Identifica que o clube já existe.
  - Atualiza o cadastro sem duplicar o clube no catálogo.

### 3.3. Interface do Painel e Modelo 3 TV
- Botão "Salvar no Banco" / "Atualizar no Banco" visível e reativo no painel.
- Botões `scorerAuto` e `subAuto` no painel de controle.
- Renderização limpa no canvas do Modelo 3 TV.

---

## Tarefas de Execução

### Task 1: Criar Bateria de Testes Automatizados Fluminense x Santos
- [ ] Criar `test/fluminense-santos-battery.test.js` com cenários dos 3 Passes:
  - Cenário 1: Ingestão inicial fiel de Fluminense x Santos (1-0 aos 4' Castillo R., titulares e técnicos).
  - Cenário 2: Supressão visual de eventos retroativos na conexão inicial.
  - Cenário 3: Gol ao vivo com autor (empate do Santos aos 25' Coutinho).
  - Cenário 4: Substituição simples ao vivo (Fluminense: Acosta L. -> Ganso).
  - Cenário 5: Substituição simultânea em leva dupla (Fluminense + Santos ao mesmo tempo).
  - Cenário 6: Deslocamento de minuto de substituição pelo Flashscore sem re-disparo.
  - Cenário 7: Expulsão com cartão vermelho (Santos tem jogador expulso).
  - Cenário 8: Correção de placar / VAR anulando gol.
  - Cenário 9: Importação do Fluminense e Santos para o Banco esportivo com detecção anti-conflito.
  - Cenário 10: Atualização idempotente sem duplicação de clubes.
  - Cenário 11: Ciclo completo de períodos (1º tempo -> intervalo -> 2º tempo -> acréscimos -> fim).

### Task 2: Executar e Validar Bateria de Testes
- [ ] Executar `.\runtime\node.exe --test test/fluminense-santos-battery.test.js`.
- [ ] Executar verificação geral de sintaxe `npm run check`.
- [ ] Executar suite completo geral `.\runtime\node.exe --test`.

### Task 3: Verificação em Tempo Real no Estado do Jogo
- [ ] Verificar integridade do estado ativo em `data/state.json` com o jogo ao vivo.
- [ ] Registrar documentação final e commit.
