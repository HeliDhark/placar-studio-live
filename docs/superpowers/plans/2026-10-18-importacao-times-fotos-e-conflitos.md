# Especificação e Planejamento: Importação de Times, Fotos e Prevenção de Conflitos

**Data:** 18/10/2026  
**Status:** Em análise e alinhamento inicial  
**Branch:** `alimentadores-partida`  

---

## 1. Contexto e Objetivos

O usuário solicitou:
1. **Importação de Fotos:** Entender a viabilidade de importar fotos de jogadores, técnicos e escudos.
2. **Documentação Contínua:** Documentar todas as etapas realizadas e lições aprendidas.
3. **Importação e Atualização de Times:**
   - Importar times a partir de links do Flashscore ou SofaScore.
   - Salvar times diretamente dos alimentadores de partidas ao vivo (com escalação, titulares, reservas, esquema tático).
   - Prevenção ativa de conflitos e duplicações (identificadores externos por plataforma: ID Flashscore, ID SofaScore).
   - Botão claro de "Atualizar" para atualizar o elenco e dados de um time já cadastrado sem recriá-lo.

---

## 2. Diagnóstico Técnico das Fotos e Fontes

### 2.1. Escudos de Times
- **Flashscore:** Fornece o escudo oficial em alta resolução via CDN pública (`https://static.flashscore.com/res/image/data/...`).
- **SofaScore:** Fornece o escudo oficial via `https://api.sofascore.app/api/v1/team/{id}/image`.
- **Status no Projeto:** Já é suportado no Banco esportivo e renderizado em todos os modelos de placar e GCs.

### 2.2. Fotos de Jogadores e Técnicos
- **Flashscore:**
  - Na página de elenco (`/elenco/`) e na escalação da partida, o Flashscore **não exibe fotos de jogadores** (apenas número, nome, posição, idade e estatísticas).
  - No perfil individual do atleta (`/jogador/...`), fotos existem apenas para algumas competições licenciadas; a maioria possui avatar genérico.
- **SofaScore:**
  - O SofaScore possui fotos individuais para a maioria esmagadora dos atletas (`https://api.sofascore.app/api/v1/player/{id}/image`).
  - No entanto, a versão web direta do SofaScore utiliza proteção antibot Cloudflare Turnstile quando acessada via headless browser sem sessão ativa.
- **Armazenamento de Fotos no Projeto:**
  - Fotos podem ser armazenadas tanto como links remotos quanto como imagens locais / base64 compactadas, garantindo que o OBS e o painel consigam renderizar os atletas mesmo sem conexão ativa ou em caso de bloqueio de CORS / hotlink.

---

## 3. Arquitetura Proposta para Importação e Prevenção de Conflitos

### 3.1. Identificadores Únicos por Plataforma
Cada time no Banco esportivo possui o objeto:
```json
{
  "id": "team_123456",
  "name": "Arsenal",
  "externalIds": {
    "flashscore": "hA1Zm19f",
    "sofascore": "42",
    "scores365": "123"
  }
}
```

### 3.2. Regra Anti-Conflito (Deduplicação Inteligente)
Ao importar ou colar um link:
1. Extrair o ID externo e a plataforma (Flashscore ou SofaScore).
2. Buscar no Banco esportivo se já existe time com:
   - `team.externalIds[provider] === id` OU
   - `team.externalId === id` OU
   - Nome normalizado idêntico (ex.: "Arsenal" == "Arsenal FC").
3. Se já existe:
   - O painel avisa: *"Time encontrado no Banco: Arsenal"*.
   - Seleciona o cadastro existente automaticamente.
   - O botão muda para **"Atualizar Time"**.
   - Ao salvar/atualizar, mescla os jogadores novos sem apagar vínculos ou fotos já existentes.

### 3.3. Salvar Time a Partir do Jogo ao Vivo (Alimentador)
- No painel *Ao vivo*, adicionar ações para **"Salvar Mandante no Banco"** e **"Salvar Visitante no Banco"**.
- Puxa o nome, ID do Flashscore da partida, titulares (com posições e números já calibrados) e banco de reservas diretamente para o cadastro.

---

## 4. Correção Concluída: Nome "10 LUIS FELIPE" no Gol do Time Visitante

### 4.1. Sintoma Relatado
Ao registrar um gol do Arsenal (visitante), embora o servidor tenha emitido o gol para o Madueke (`number: 20, name: 'Madueke N.'`), no overlay apareceu o texto fixo **"10 LUIS FELIPE"**.

### 4.2. Causa Raiz Identificada
No projeto original de referência do Alight Motion para o GC de gol do time de fora (`GC de Gol (JG + FOR) - Pacote Gráfico Globo 2025.xml`), a camada de texto do jogador continha `"10 LUIS FELIPE"` como texto de exemplo fixo (em vez de `"00 NOME"` como estava no time da casa).
No código de renderização do Modelo 3 (`overlay-model3.js`), a substituição do texto do autor do gol (`text()`, `fitWidth()` e `shiftX()`) verificava estritamente `content === '00 NOME'`. Por não coincidir, o renderizador manteve o texto estático do template.

---

## 5. Correção Concluída: Substituições Simultâneas de Mandante e Visitante (Milan x Atalanta)

### 5.1. Sintoma Relatado
No jogo AC Milan x Atalanta, ao carregar a partida com substituições para ambas as equipes, apenas as substituições da Atalanta (visitante) foram exibidas no placar / GC de substituição, ignorando as substituições do Milan.

### 5.2. Causa Raiz Identificada
No arquivo `server.js`, a rotina `applyAutomaticSubstitutions(game, payload, isFirstReading)` iterava sequencialmente por `for (const side of ['home', 'away'])`.
Quando ambas as equipes tinham substituições na mesma rodada de leitura:
1. No primeiro passo (`side: 'home'`), o servidor calculava os pares do Milan e definia `state.visual.subShow = { id, side: 'home', pairs: showPairs }`.
2. No segundo passo (`side: 'away'`), imediatamente no mesmo ciclo antes do envio aos clientes, o servidor definia `state.visual.subShow = { id, side: 'away', pairs: showPairs }`, sobrescrevendo o evento do Milan.
3. Como as chaves de substituição do Milan já haviam sido registradas em `seenSubKeys`, o evento do Milan nunca mais era retransmitido.

### 5.3. Solução Aplicada
1. **`server.js` (`applyAutomaticSubstitutions`)**:
   - Acumula os eventos de ambos os lados no array `pendingSubEvents = [{ side, pairs }]`.
   - Define `state.visual.subShow` com o array completo `events: pendingSubEvents`, mantendo também `side` e `pairs` no primeiro nível para retrocompatibilidade.
2. **`server.js` (`migrateState` & `resetFlashscoreMatch`)**:
   - Normaliza `events` (até 10 eventos simultâneos com até 5 pares cada).
   - Ao trocar de partida no Flashscore, restaura automaticamente `subAuto` e `scorerAuto` para `true`.
3. **`public/js/overlay.js`**:
   - Executa `window.PlacarModel3.playSubstitution(side, pairs)` para cada item em `subShow.events`. O `goalQueue` do Modelo 3 enfileira e exibe sequencialmente as substituições do Milan (com as cores e escudo do Milan) seguidas das substituições da Atalanta (com as cores e escudo da Atalanta).
4. **Testes Automatizados**:
   - Adicionado teste `substituições automáticas simultâneas de mandante e visitante: emite subShow com events para ambos os lados sem sobrescrita` em `test/server.test.js`.
   - Todos os 334 testes unitários passando.


