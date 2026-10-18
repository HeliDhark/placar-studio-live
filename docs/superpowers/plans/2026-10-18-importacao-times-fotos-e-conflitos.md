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

### 4.3. Solução Aplicada
1. **`overlay-model3.js`**: Atualizados os métodos `text()`, `fitWidth()` e `shiftX()` para reconhecer tanto `'00 NOME'` quanto `'10 LUIS FELIPE'`.
2. **`model3-timelines.js`**: O placeholder em `golJogadorFora` foi alterado de `"10 LUIS FELIPE"` para `"00 NOME"`, alinhando perfeitamente a estrutura de ambos os lados.
3. **`scripts/alight-para-timeline.js`**: Inserida normalização automática de `'10 LUIS FELIPE'` para `'00 NOME'`.
4. **Testes**: Adicionado teste automatizado em `test/model3-timeline.test.js` garantindo que nenhuma timeline possua o texto fixo de referência.

