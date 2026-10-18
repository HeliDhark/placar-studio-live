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

---

## 6. Importação e Atualização de Times dos Alimentadores com Detecção Anti-Conflito

### 6.1. Requisitos Atendidos
1. **Salvar times e elencos diretamente dos alimentadores**: Capacidade de salvar times a partir dos dados ao vivo (com formação, titulares, banco de reservas, técnico, fotos e escudo).
2. **Identificadores Multi-Plataforma**: Cada time armazena seus IDs externos nas plataformas suportadas (`externalIds.flashscore`, `externalIds.sofascore`, `externalIds.scores365`).
3. **Detecção Anti-Conflito e Desduplicação**: Antes de cadastrar ou salvar um time, o sistema busca correspondência por:
   - `id` interno do catálogo
   - `externalIds.flashscore`
   - `externalIds.sofascore`
   - Nome normalizado (`normalized(name)`)
4. **Botão Dinâmico "Atualizar no Banco" / "Atualizar time"**:
   - Se o time já existe, o botão adapta seu rótulo e comportamento para atualizar o cadastro existente em vez de gerar um time duplicado.
   - Preserva números, posições, fotos customizadas e vínculos de jogadores, adicionando novos atletas ao elenco.
5. **Suporte a Links de Partida e Links do SofaScore**:
   - Aceita links de partida do Flashscore (`/jogo/futebol/:home-:homeId/:away-:awayId/...`) convertendo automaticamente para o endpoint de elenco.
   - Aceita links de equipes do SofaScore (`sofascore.com/.../team/slug/id`), obtendo ID oficial e escudo em alta definição via CDN (`api.sofascore.app/api/v1/team/:id/image`).

### 6.2. Modificações nos Módulos
1. **`public/js/catalog-apply.js`**:
   - `findTeamMatch(catalog, criteria)`: motor unificado de busca e prevenção de conflitos.
   - `saveTeamFromGame(catalog, game, side)`: rotina que transfere clube, titulares, reservas, técnico e fotos do jogo para o Banco esportivo, retornando `{ team, playerCount, isUpdate }`.
2. **`server.js`**:
   - `normalizeFlashscoreTeamUrl(rawUrl)`: ampliado para tratar URLs completas de partidas, direcionando para o elenco do time correto.
3. **`public/js/catalog.js`**:
   - `pullTeamImport()`: suporte a SofaScore e detecção automática de times pré-existentes.
   - `saveTeam()`: integração com `findTeamMatch` e mesclagem não-destrutiva de `externalIds` e jogadores.
   - Monitoramento em tempo real nos campos de digitação (`input`), alternando o botão entre "Salvar time" e "Atualizar time".
4. **`public/control.html`**:
   - Chips de salvamento no painel Ao Vivo (`[data-save-live-team]`).
   - Botões "Salvar no Banco" / "Atualizar no Banco" nos blocos de mandante/visitante e no cabeçalho de escalação do painel Preparar Jogo.
   - Campo para ID SofaScore no formulário do time no Banco esportivo.
5. **`public/js/live.js` & `public/js/prepare.js`**:
   - Integração com `saveTeamFromGame` e atualização dinâmica do rótulo e dica (`title`) dos botões em cada ciclo de renderização.
   - Adequação à convenção de vocabulário do sistema ("jogo" e "cena", sem uso de "partida" ou "visual").

### 6.3. Verificação e Testes
- `npm run check`: Verificação de sintaxe de todos os arquivos JS aprovada com sucesso.
- `.\runtime\node.exe --test test/catalog-apply.test.js`: 13 testes aprovados (100%).
- `.\runtime\node.exe --test`: 336 testes unitários no suite geral aprovados (336 pass, 0 fail).

---

## 7. Correção de Substituições Retroativas e Ajuste de Minuto (Málaga x Real Sociedad)

### 7.1. Problema Relatado
Ao conectar o link de um jogo em andamento nos acréscimos (Málaga 2-5 Real Sociedad):
1. O placar disparou animações sucessivas de substituições do Málaga.
2. Em seguida, exibiu apenas uma animação para a Real Sociedad e apenas o nome do jogador que entrou.

### 7.2. Diagnóstico de Causa Raiz
1. **Corrida de Leituras na Conexão Inicial:**
   - O alimentador abre o link no resumo (onde escalações completas ainda não estão em cache).
   - A 1ª leitura marca `config.lastPage` e consome `isFirstReading = true`.
   - O alimentador clica na aba `Formações` e retorna para `Resumo`.
   - Na 2ª/3ª leitura, as escalações chegam junto com todas as 10 substituições ocorridas nos 90 minutos anteriores.
   - Como `isFirstReading` já era `false`, o servidor tratava todas as substituições passadas como *novas substituições ao vivo*, enfileirando mais de 75 segundos de animações em tela.
2. **Interferência de Gol com Autor Antigo:**
   - O 5º gol da Real Sociedad foi marcado por Guedes G. aos 73'.
   - O mesmo Guedes G. havia entrado como substituto aos 61'.
   - Na leitura inicial do placar, uma corrida de leitura de gols acionou `scorerShow` (`withGoal: false`) com a faixa de autor: "11 GUEDES G.".
   - Por ter apenas um nome e coincidir com o jogador que entrou como reserva, essa faixa de autor foi interpretada como uma substituição incompleta.
3. **Mudança de Minuto de Incidentes no Flashscore:**
   - O Flashscore por vezes corrige o minuto de um incidente (ex: de 69' para 68' no caso Muñoz/Larrubia).
   - Como a chave incluía o minuto, a correção gerava uma nova chave, reativando a checagem.

### 7.3. Solução Implementada
1. **Sincronização Inicial Silenciosa (`initialSubsSynced` e `initialGoalsSynced`):**
   - Ao conectar um jogo novo ou em andamento, as substituições e gols pré-existentes são assimilados silenciosamente:
     - `game.lineups.starters`, `bench`, `subbedOff` e `subLog` são atualizados.
     - As chaves são salvas em `seenSubKeys` e `seenGoalKeys`.
     - Nenhum evento visual (`subShow` ou `scorerShow`) é gerado durante essa reconciliação inicial.
   - Uma vez concluída a sincronização dos titulares (`initialSubsSynced = true`), qualquer substituição que ocorrer em tempo real durante a transmissão disparará normalmente seu GC visual.
2. **Prevenção de Re-Disparo por Ajuste de Minuto (`isSubAlreadyApplied`):**
   - Antes de processar uma substituição com chave nova, o sistema verifica se o jogador que sai (`outExternalId` ou nome compatível) já consta em `lineup.subbedOff` ou `lineup.subLog`.
   - Como no futebol um atleta substituído não pode retornar ao campo para ser substituído de novo, qualquer repetição é identificada como ajuste de minuto e ignorada visualmente.
3. **Fallbacks Defensivos de Nome e Número:**
   - Em `showPairs`, caso o atleta no slot inicial não tenha nome populado, utiliza-se diretamente `sub.outName` e `sub.inName`, garantindo que ambos os nomes estejam sempre presentes no GC.
4. **Testes Unitários:**
   - Novo teste `substituições retroativas e correção de minutos: suprime animações na conexão inicial e ignora mudança de minuto do Flashscore` adicionado a `test/server.test.js`.
   - 341 testes unitários aprovados no suite geral (341 pass, 0 fail).



