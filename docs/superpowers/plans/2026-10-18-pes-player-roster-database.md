# Plano de Implementação: Banco de Jogadores e Gestão de Elencos no Estilo PES

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reformular a lógica e a interface do Banco Esportivo no modelo clássico do PES (Pro Evolution Soccer), garantindo exclusividade de clube por atleta, exibição exclusiva do elenco real do time selecionado (sem poluição com atletas de outros clubes) e ferramentas de transferência/dispensa de jogadores.

**Architecture:** 
1. `public/js/catalog-apply.js`: Adicionar regras de exclusividade de clube (um jogador só pode ter 1 vínculo com time do tipo `club` simultaneamente, mantendo compatibilidade com até 1 seleção `national`). Função de transferência atômica (`transferPlayer`).
2. `public/js/catalog.js`: Refatorar `renderTeamRoster` para listar estritamente os atletas do time atual (`rosterForTeam`), adicionar contadores de elenco/titulares, botões de dispensa do time para "Sem Clube", e componente de busca/adição/transferência de jogadores do banco geral com confirmação de transferência de clube.
3. `public/control.html`: Atualizar a área de elenco com o novo cabeçalho de status do elenco e o bloco de registro/transferência de atletas.

**Tech Stack:** JavaScript (ES6+), DOM API, Node.js Test Runner, Chrome DevTools Protocol (CDP).

**Spec:** Baseado na arquitetura do Modo Editar do PES/eFootball: Clube Único + Seleção Nacional + Gestão de Elenco Fechada + Transferências Atômicas.

---

## Global Constraints
- Nomenclatura estrita: usar sempre "jogo" e "cena" (nunca "partida" ou "visual").
- Integridade de dados: nunca apagar o cadastro geral do atleta ao dispensá-lo de um time (ele se torna "Sem Clube").
- Zero regressão: todos os 58+ testes existentes devem continuar passando.
- Não interromper o alimentador em execução (`task-870`) nem corromper `data/state.json`.

---

## Tasks

### Tarefa 1: Regra de Exclusividade de Clube e Transferência em `catalog-apply.js`
- [ ] Escrever testes de unidade em `test/catalog-apply.test.js`:
  - Atleta vinculado ao Clube A, ao ser vinculado ao Clube B, é desvinculado do Clube A automaticamente (exclusividade de clube).
  - Vínculo com Seleção Nacional (`type === 'national'`) coexiste pacificamente com o Clube (`type === 'club'`).
  - Dispensar atleta do clube deixa-o como "Sem Clube" (continua no banco `catalog.players` com seus atributos preservados).
- [ ] Implementar a lógica de exclusividade em `catalog-apply.js` (`setPlayerLink` e `transferPlayer`).
- [ ] Rodar `.\runtime\node.exe --test test/catalog-apply.test.js` e verificar aprovação.

### Tarefa 2: Interface de Elenco Fechado e Dispensa em `catalog.js`
- [ ] Modificar `renderTeamRoster(team)` para iterar APENAS sobre `rosterForTeam(catalog(), team)`.
  - Se Arrascaeta é do Flamengo e estamos editando o Fluminense, Arrascaeta NÃO aparece na lista do Fluminense.
- [ ] Adicionar contador dinâmico de elenco (ex.: `28 jogadores no elenco · 11 titulares padrão`).
- [ ] Adicionar botão de ação por jogador: `Dispensar` (remove do time e move para Sem Clube, atualizando o elenco na hora).
- [ ] Manter o seletor de titulares padrão (máximo 11) restrito apenas aos atletas do time atual.

### Tarefa 3: Componente de Adição e Transferência de Jogadores ao Time
- [ ] Adicionar no HTML e JS do time a barra de `+ Adicionar / Transferir jogador`:
  - Campo de busca ou select com atletas do banco geral.
  - Indicador de status de cada atleta: `Sem Clube` ou `[Nome do Clube Atual]`.
  - Botão de confirmação de transferência com alerta quando o atleta já tem clube.
- [ ] Ao adicionar/transferir, atualizar o estado e re-renderizar o elenco imediatamente.

### Tarefa 4: Atualização da Ficha do Atleta (Aba 4 - Pessoas)
- [ ] Simplificar `renderMemberships(player)` para ter dois campos claros inspirados no PES:
  - **Clube Atual**: Dropdown com clubes cadastrados + opção `Sem clube`.
  - **Seleção Nacional**: Dropdown com seleções cadastradas + opção `Nenhuma`.
- [ ] Ajustar `save('players')` para persistir os vínculos de forma consistente.

### Tarefa 5: Bateria de Testes Automatizados e Validação Visual no Chrome (CDP)
- [ ] Criar teste E2E específico em `test/pes-roster-management.test.js`:
  - Simula Flamengo com Arrascaeta e Fluminense com Cano.
  - Abre o Chrome via CDP no painel do Banco Esportivo.
  - Verifica que no Fluminense o Arrascaeta NÃO aparece na lista.
  - Executa a transferência de um jogador e verifica a atualização atômica de elencos.
  - Captura screenshot no Google Chrome comprovando o elenco limpo e organizado.
- [ ] Rodar suíte completa de testes (`.\runtime\node.exe --test`) e `npm.cmd run check`.
- [ ] Postar relatório detalhado com a captura de tela no chat para o usuário.
