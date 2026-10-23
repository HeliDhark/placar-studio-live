# Planejamento — Sincronização do SofaScore e Seleção Modular por Fonte no Placar Studio Live

> **Objetivo:** Integrar o SofaScore diretamente ao alimentador em segundo plano do Windows (`windows-feeder`) e criar um sistema modular onde o operador pode escolher exatamente quais módulos do placar (placar, relógio, escalação, estatísticas, apresentação, cores) serão alimentados por cada fonte (Flashscore vs SofaScore).

---

## 1. Diretrizes Definidas pelo Usuário

1. **Foco total no alimentador do Windows (`windows-feeder`):** Não utilizaremos a extensão de navegador. Toda a coleta automatizada será executada pelo processo em segundo plano que já opera com alta performance e sem necessidade de abas abertas pelo operador.
2. **Alimentação Modular / Híbrida (Nova Tarefa Final):** Permitir que um mesmo jogo aproveite o que cada plataforma tem de melhor. Por exemplo:
   - **Placar e Cronômetro:** Alimentados pelo Flashscore (pela velocidade ao vivo no Brasil).
   - **Apresentação (Estádio, Cidade, Árbitro, Rodada):** Alimentados pelo SofaScore.
   - **Cores Oficiais e Escalação:** Alimentados pelo SofaScore (cores nativas e titulares limpos).
   - **Estatísticas do Jogo:** Escolhidas entre Flashscore ou SofaScore, com travas manuais independentes.

---

## 2. Arquitetura Modular Multi-Fonte

```mermaid
flowchart TD
    subgraph Alimentador Windows (Segundo Plano)
        WF["windows-feeder/manager.js (Edge Headless)"]
        FSR["Extrator Flashscore (reader.js)"]
        SSR["Extrator SofaScore (sofascore-reader.js)"]
        WF --> FSR
        WF --> SSR
    end

    subgraph Servidor (server.js)
        ROUTER["Roteador e Seletor Modular de Módulos"]
        FS_DATA["Dados Flashscore (score, clock, etc.)"]
        SS_DATA["Dados SofaScore (venue, colors, lineups, stats...)"]
        
        FSR -->|/api/flashscore| FS_DATA
        SSR -->|/api/sofascore| SS_DATA

        FS_DATA --> ROUTER
        SS_DATA --> ROUTER

        ROUTER --> STATE["Estado do Jogo Unificado (game)"]
    end

    subgraph Painel de Controle (Ao Vivo / Preparar Jogo)
        CFG["Matriz de Módulos por Fonte:\n• Placar: Flashscore\n• Relógio: Flashscore\n• Apresentação: SofaScore\n• Cores/Escalação: SofaScore\n• Estatísticas: Flashscore"]
        CFG -.-> ROUTER
    end

    subgraph Saída (OBS)
        OVERLAY["Overlay / Cenas de Transmissão"]
        STATE --> OVERLAY
    end
```

---

## 3. Matriz de Módulos e Fontes Suportadas

O operador poderá definir para cada jogo a fonte de cada módulo:

| Módulo do Placar | Opções de Alimentação | Recomendação Padrão | Vantagem da Combinação |
| :--- | :--- | :--- | :--- |
| **Placar e Gols** | `Flashscore` \| `SofaScore` \| `Manual` | **Flashscore** | Velocidade instantânea de gol na transmissão ao vivo. |
| **Cronômetro e Períodos** | `Flashscore` \| `SofaScore` \| `Manual` | **Flashscore** | Relógio contínuo adaptado aos segundos e intervalo. |
| **Apresentação (Estádio/Cidade/Rodada)** | `SofaScore` \| `Flashscore` \| `Manual` | **SofaScore** | Nome do estádio, cidade e árbitro vêm preenchidos de fábrica. |
| **Cores Oficiais dos Times** | `SofaScore` \| `Banco Esportivo` \| `Manual` | **SofaScore** | Cores hexadecimais nativas para as barras da escalação. |
| **Escalação e Reservas** | `SofaScore` \| `Flashscore` \| `Banco` | **SofaScore** / **Flashscore** | 11 titulares originais preservados com numeração e posições. |
| **Substituições e Cartões** | `Flashscore` \| `SofaScore` \| `Manual` | **Flashscore** ou **SofaScore** | Deduplicação por chave e sincronia com a escalação. |
| **Estatísticas do Jogo (8 categorias)** | `Flashscore` \| `SofaScore` \| `Manual` | **À escolha do operador** | Ambas as fontes sincronizam com travas manuais e restauração. |

---

## 4. Plano de Tarefas Detalhado

### Tarefa 1: Identificação de Links e Roteamento de URLs do SofaScore
- **Arquivos:** `server.js`, `windows-feeder/manager.js`, `test/sofascore-identity.test.js`
- **Ações:**
  - Implementar `sofascoreIdentity(url)` para extrair o ID único do jogo a partir da URL.
  - No `windows-feeder/manager.js`, detectar quando uma atribuição é do SofaScore e navegar com os parâmetros ideais.
  - Criar testes unitários para URLs completas do SofaScore (inclusive com hash `#id:16348620`).

### Tarefa 2: Extrator SofaScore em Segundo Plano (`sofascore-reader.js`)
- **Arquivos:** `windows-feeder/sofascore-reader.js`, `windows-feeder/manager.js`, `test/sofascore-reader.test.js`
- **Ações:**
  - Extrair os dados limpos de `__NEXT_DATA__` diretamente da página carregada pelo Edge em segundo plano:
    - Nomes dos times, siglas (`nameCode`), escudos e cores oficiais (`teamColors`).
    - Placar atual, tempos (`time`, `injuryTime1`, `injuryTime2`), status do período.
    - Dados do estádio (`venue.stadium.name`), cidade (`venue.city.name`), rodada (`roundInfo.round`) e árbitro (`referee.name`).
    - Lista de incidentes: gols, cartões e substituições.
  - Enviar payload estruturado para o endpoint `/api/sofascore` no servidor.

### Tarefa 3: Sincronização de Gols, Cartões e Substituições do SofaScore
- **Arquivos:** `server.js`, `test/sofascore-incidents.test.js`
- **Ações:**
  - Processar gols com autor inteligente, cartões amarelos/vermelhos e substituições do SofaScore.
  - Garantir deduplicação de eventos para evitar que um lance seja disparado mais de uma vez.
  - Integrar o casamento automático de jogadores com o Banco esportivo (`catalogPlayerId`).

### Tarefa 4: Escalação e Estatísticas do SofaScore no Servidor
- **Arquivos:** `server.js`, `windows-feeder/sofascore-reader.js`, `test/sofascore-stats.test.js`
- **Ações:**
  - Extrair os 11 titulares e reservas originais, vinculando técnicos de cada lado.
  - Mapear as 8 categorias de estatísticas do SofaScore para `game.stats`.
  - Integrar com o sistema de travas manuais seletivas e restauração.

### Tarefa 5: Matriz de Seleção Modular por Módulo (Flashscore vs SofaScore)
- **Arquivos:** `server.js`, `public/js/prepare.js`, `public/control.html`, `test/modular-feed-routing.test.js`
- **Ações:**
  - No estado do jogo (`game`), adicionar campos de configuração modular de fontes:
    ```javascript
    game.feedSources = {
      score: 'flashscore',       // flashscore | sofascore | manual
      clock: 'flashscore',       // flashscore | sofascore | manual
      incidents: 'flashscore',   // flashscore | sofascore | manual
      lineup: 'sofascore',       // sofascore | flashscore | catalog | manual
      presentation: 'sofascore', // sofascore | flashscore | manual
      teamColors: 'sofascore',   // sofascore | catalog | manual
      stats: 'flashscore'        // flashscore | sofascore | manual
    };
    ```
  - Na página **Preparar Jogo** do painel de controle:
    - Adicionar seção visual onde o operador insere o link do Flashscore e/ou do SofaScore.
    - Adicionar a **Matriz de Módulos**: seletores simples onde o operador escolhe a fonte de cada bloco com 1 clique (ou usa predefinições: *"Tudo Flashscore"*, *"Tudo SofaScore"* ou *"Híbrido Recomendado"*).
  - No `server.js`, aplicar apenas as informações permitidas pela matriz de cada módulo configurado no jogo ativo.

### Tarefa 6: Verificação de Ponta a Ponta (E2E) com Urawa x JEF United Chiba
- **Arquivos:** `test/sofascore-urawa-e2e.test.js`
- **Ações:**
  - Testar o fluxo completo com o jogo real fornecido.
  - Testar a troca modular: placar pelo Flashscore e apresentação/cores pelo SofaScore.
  - Executar toda a suíte de testes do repositório para garantir 100% de integridade e estabilidade.
