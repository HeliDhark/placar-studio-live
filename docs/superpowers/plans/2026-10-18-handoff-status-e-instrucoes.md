# Handoff Técnico — Placar Studio Live (`v1.0.45`)

**Data:** 18/10/2026  
**Pasta do projeto:** `C:\Users\Hugo\Documents\Placar-Studio-Live-1.0.27-Windows-x64\Placar-Studio-Live-1.0.27`  
**Branch atual:** `alimentadores-partida` (repositório Git local)

---

## 1. Resumo Executivo (O que já está 100% pronto)

Concluímos as duas entregas priorizadas da **Etapa 3 — Alimentadores na Partida ao Vivo**:

### Entrega 1 (`v1.0.44`) — Concluída e commitada
1. **Cronômetro contínuo em segundos (`MM:SS`) e jogos com minuto fechado (`MM'`)**:
   - Nos jogos do Flashscore que exibem segundos (`MM:SS`, ex.: Bundesliga), os 3 alimentadores (`windows-feeder/reader.js`, `flashscore-extension/content.js`, `android-app/app/src/main/assets/flashscore-reader.js`) leem o minuto e o segundo exatos.
   - Nos jogos que mostram apenas `23'`, o servidor (`server.js` -> `applyAutomaticClock`) inicia o minuto em `:00`, corre continuamente segundo a segundo e só corrige o relógio quando o minuto vira ou há deriva real (> 15 s), sem ressincronizar a cada batida.
2. **Acréscimos (`45+X`, `90+X`, `90+X:SS`, `90:00+X:SS`)**:
   - `parseClockText` reconhece todos os formatos de acréscimo com ou sem segundos.
   - O relógio do placar fica cravado em `45:00` (1ºT) ou `90:00` (2ºT) com `running: false`, preenche `additionalTime` (`+X`) automaticamente e **nunca reseta para `PRÉ-JOGO`**.
3. **Escalação automática no novo layout `wcl-*` do Flashscore + Recomposição de titulares + Retorno para a aba Resumo**:
   - Os 3 alimentadores leem `.lf__lineUp` tanto no layout antigo (`.lf__participantNew`) quanto no layout novo (`[data-testid="wcl-lineupsParticipantGeneral-left/right"]`).
   - Quando a partida já teve substituições e parte dos titulares foi movida para `JOGADORES SUBSTITUÍDOS`, `recomposeStartingEleven()` usa os pares da seção `SUBSTITUIÇÕES` para recompor os **11 titulares originais** e o banco.
   - Após capturar a escalação na aba *Formações*, o leitor guarda `cachedLineups` em memória e clica automaticamente de volta na aba **Resumo** (`ensureSummaryOrLineupsTab`), mantendo a escalação viva no payload enquanto monitora gols e substituições.
4. **Casamento automático da escalação com o Banco esportivo (`catalog`)**:
   - Em `server.js` (`resolveCatalogTeamForAutomaticLineup` e `matchCatalogPlayerForLineup`), a escalação recebida casa automaticamente o time (`catalogTeamId`, escudo, siglas e cores se ainda padrão) e cada jogador (`catalogPlayerId`, nome completo do Banco, número, posição, foto e técnico) por número da camisa ou sobrenome/nome normalizado sem acento (`T. Silva` -> `Thiago Silva`).

### Entrega 2 (`v1.0.45`) — Concluída e testada
1. **Gols automáticos com autor + espera de até 5 s + botão `Automático` (`#scorerAuto`)**:
   - Os 3 alimentadores extraem `goals: [...]` da seção `.smv__verticalSections` da aba *Resumo* (`goalIncidentsData`), identificando gols normais, gols de pênalti e gols contra (`[data-testid="wcl-icon-soccer"]`, `.smv__incidentHomeScore` / `.smv__incidentAwayScore`), e ignorando gols anulados ou pênaltis perdidos.
   - No `server.js` (`applyAutomaticGoalsAndScore`), quando o placar sobe no modo automático:
     - Se o autor já veio na leitura e `flashscore.sync.scorerAuto !== false`, o placar sobe imediatamente e dispara `visual.scorerShow` com `withGoal: true` (animação de gol já com nome/foto/número do jogador do Banco).
     - Se o placar subiu mas o Flashscore ainda não escreveu o nome do autor, o servidor aguarda **até 5 segundos** (`FLASHSCORE_GOAL_WAIT_MS = 5000`). Se o autor chegar nesse intervalo, dispara o gol com autor; se passar de 5 s sem autor, sobe o placar com a animação de gol simples.
     - Se `scorerAuto` estiver desligado (`false`), o placar sobe com o gol simples, mas o seletor **Autor do gol** no painel *Ao vivo* (`public/js/live.js` -> `renderScorerRow`) já fica preenchido com o lado e o jogador que marcou (`flashscore.lastScorer`) para disparo manual com 1 clique.
2. **Substituições automáticas em levas + botão `Automático` (`#subAuto`)**:
   - Os 3 alimentadores extraem `substitutions: [...]` da aba *Resumo* (`substitutionIncidentsData`), identificando quem entrou e quem saiu (`inName`, `inNumber`, `outName`, `outNumber`, `minute`, `side`, `key`).
   - No `server.js` (`applyAutomaticSubstitutions`), cada nova substituição nunca vista (`seenSubKeys`) atualiza automaticamente `starters`, `bench` e `subLog` usando `controlRules.applySubstitutions` em levas de até 5 pares por time.
   - Se `flashscore.sync.subAuto !== false`, emite `visual.subShow` automaticamente; se `subAuto` estiver desligado, atualiza a escalação silenciosamente sem disparar o GC na tela.

---

## 2. O que Deu Certo vs. O que Deu Errado (Lições Críticas para Outra IA)

### O que deu certo (Padrões a manter)
- **Três alimentadores em sincronia:** Sempre que alterar a leitura do DOM do Flashscore, replique a mesma função nos 3 arquivos:
  1. `windows-feeder/reader.js`
  2. `flashscore-extension/content.js`
  3. `android-app/app/src/main/assets/flashscore-reader.js`
- **Testes automatizados com Node embutido:** O projeto possui `./runtime/node.exe` (Node v22). Rodar `./runtime/node.exe --test test/server.test.js` executa os testes do servidor em ~8 segundos; `npm.cmd run check` valida a sintaxe de todos os 30+ arquivos JS em ~1 segundo.

### Armadilhas encontradas e como foram resolvidas (NÃO REFAZER O ERRO)
1. **Armadilha 1 — Cache da escalação sobrescrevendo substituições ao vivo:**
   - **O que deu errado inicialmente:** Como o leitor guarda `cachedLineups` após visitar a aba *Formações* e volta para *Resumo*, ele envia `payload.lineups` em todas as batidas seguintes (a cada 2 s). O `applyAutomaticLineupTeam` reescrevia `target.starters` e `target.bench` com os 11 titulares originais a cada batida, desfazendo a troca de jogadores feita por `applyAutomaticSubstitutions`!
   - **Como foi resolvido (manter assim em `server.js`):** Em `applyAutomaticLineupTeam`, adicionamos `const hasActiveSubs = Array.isArray(target.subLog) && target.subLog.length > 0;`. Quando já houve substituição registrada em `subLog`, o `applyAutomaticLineupTeam` preserva os `starters` e `bench` atuais e só atualiza metadados (formação/técnico).
2. **Armadilha 2 — Compatibilidade com payloads legados de `/api/flashscore` sem array `goals`:**
   - **O que deu errado inicialmente:** Testes antigos enviavam `{ scoreHome: 1, scoreAway: 0 }` sem o campo `goals`. Se o servidor esperasse 5 segundos quando `goals` não foi enviado, os testes síncronos de placar falhariam porque o placar ficaria pendente por 5 s.
   - **Como foi resolvido (manter assim em `server.js`):** Em `applyAutomaticGoalsAndScore`, verificamos `const hasGoalsArray = Array.isArray(data.goals);`. A espera de 5 s só é ativada em leituras ao vivo que enviam `goals: [...]` (`!isFirstReading && hasGoalsArray`).
3. **Armadilha 3 — Seletores do Flashscore mudaram para `wcl-*`:**
   - **O que deu errado no código legado:** O Flashscore trocou `.smv__subIncident`, `.lf__participantNew` e `.detailScore__status` por componentes `data-testid="wcl-*"` em várias ligas.
   - **Como foi resolvido:** Nunca dependa apenas das classes antigas; sempre mantenha o fallback duplo (`wcl-*` + classes `.lf__*` / `.smv__*`) implementado nos 3 alimentadores.
4. **Armadilha 4 — PowerShell no Windows:**
   - Ao rodar comandos no terminal do Windows PowerShell, nunca use `&&` para encadear comandos (dá erro de sintaxe em versões do PowerShell); use `;` e chame `npm.cmd` ou `./runtime/node.exe`.

---

## 3. O que Falta Fazer no Projeto (Próximos Passos / Roadmap)

Se você continuar o projeto em outra sessão ou outra IA, esta é a fila exata do que resta no roadmap geral (`docs/superpowers/plans/2026-04-17-plano-geral-proximas-etapas.md`):

### Prioridade 1 — Etapa 3 (Parte 2): Alimentadores restantantes (Opcionais de Partida e Tabelas)
- **Cartões automáticos pela aba Resumo:**
  - Hoje os cartões vermelhos já contam pelo cabeçalho, mas falta ler incidentes de cartão amarelo/vermelho com o nome do jogador em `.smv__verticalSections` (assim como fizemos para gols e substituições) e opcionalmente disparar `visual.cardShow` com uma chave `cardAuto`.
- **Classificação e Mata-mata no novo layout do Flashscore:**
  - Verificar se as abas *Classificação* (`tableRows`) e *Desenho / Playoffs* (`bracketMatches`) do Flashscore também migraram para atributos `data-testid="wcl-*"` em campeonatos de 2026 e atualizar os seletores nos 3 alimentadores caso necessário.

### Prioridade 2 — Etapa 4: Polimento Visual dos 3 Modelos de Placar e GCs
- Revisão fina de espaçamentos, fontes, animações de entrada/saída (`model3-timelines.js`, `model3-render.js`, `overlay.css`) nos Modelos 1, 2 e 3 conforme feedback de uso real no OBS.

### Prioridade 3 — Empacotamento / Release
- Gerar a pasta portátil atualizada ou pacote de release a partir da branch `alimentadores-partida` e fazer merge na branch principal quando desejar fechar a versão.

---

## 4. Como Verificar e Rodar o Projeto Rapidamente

```powershell
# 1. Entrar na pasta do projeto
cd "C:\Users\Hugo\Documents\Placar-Studio-Live-1.0.27-Windows-x64\Placar-Studio-Live-1.0.27"

# 2. Checar sintaxe de todos os arquivos
npm.cmd run check

# 3. Rodar os testes do servidor (ou a suíte inteira)
./runtime/node.exe --test test/server.test.js
./runtime/node.exe --test

# 4. Iniciar o servidor localmente
npm.cmd start
```
