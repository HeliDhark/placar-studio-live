# Sincronização de Estatísticas do Jogo via Flashscore — Design

Data: 2026-10-21. Branch: `sincronizacao-estatisticas-flashscore`.
Referência: Etapa 2 de `docs/superpowers/specs/2026-10-17-modelo-3-estatisticas-design.md` e alinhamento com o usuário.

## Objetivo

Sincronizar automaticamente as 8 estatísticas do jogo a partir do Flashscore (alimentador do Windows e extensão do navegador), atualizando os números no servidor e no painel de controle em tempo real durante o jogo. Permitir que qualquer edição manual no painel trave automaticamente a respectiva estatística (para que o alimentador não a desfaça), oferecendo botões de restauração individual e geral para voltar aos números fornecidos pelo Flashscore.

## Decisões do Usuário

1. **Sincronização em segundo plano:** As estatísticas do Flashscore são lidas e mantidas atualizadas no painel sem exigir intervenção constante do operador. O operador escolhe o momento de clicar em **Mostrar** para exibir a faixa na tela da transmissão.
2. **Edição manual trava a estatística ("Mexer fica manual"):** Quando o operador altera qualquer valor no painel (−, + ou digitando), essa estatística é marcada imediatamente como `locked: true` (manual). O alimentador não sobrescreve os valores travados.
3. **Botão de restauração para o Flashscore:**
   - Botão individual por estatística travada (ex.: ícone de restauração `↺ Restaurar`), que volta o valor daquela estatística para o último número lido do Flashscore e remove a trava.
   - Botão geral no rodapé do cartão ("Restaurar tudo para o Flashscore"), destravando todas as linhas de uma vez.
4. **Alinhamento terminológico obrigatório:** Uso estrito dos termos **jogo** e **cena** (nunca "partida" ou "visual" como substantivo).

---

## 1. Mapeamento das Estatísticas

O Placar Studio Live possui 8 estatísticas fixas do Modelo 3 (definidas em `STAT_KEYS`):

| Chave interna | Rótulo no Painel / Faixa | Rótulos no Flashscore (PT e EN) | Formato |
|---|---|---|---|
| `possession` | POSSE DE BOLA | "Posse de bola", "Ball Possession" | Porcentagem (0–100, ex.: `61%` e `39%`) |
| `shots` | FINALIZAÇÕES | "Total de finalizações", "Finalizações", "Goal Attempts", "Total Shots" | Número inteiro (0–999) |
| `shotsOnTarget` | FINALIZAÇÕES NO GOL | "Finalizações no alvo", "Finalizações certas", "Shots on Goal", "Shots on Target" | Número inteiro (0–999) |
| `corners` | ESCANTEIOS | "Escanteios", "Corner Kicks", "Corners" | Número inteiro (0–999) |
| `fouls` | FALTAS | "Faltas", "Fouls" | Número inteiro (0–999) |
| `offsides` | IMPEDIMENTOS | "Impedimentos", "Offsides" | Número inteiro (0–999) |
| `yellowCards` | CARTÕES AMARELOS | "Cartões amarelos", "Yellow Cards" | Número inteiro (0–999) |
| `saves` | DEFESAS | "Defesas do goleiro", "Defesas", "Goalkeeper Saves", "Saves" | Número inteiro (0–999) |

*Nota:* A estatística `custom` (personalizada) é exclusivamente manual e nunca é sobrescrita pelo Flashscore.

---

## 2. Leitura no Flashscore (`windows-feeder/reader.js` e `flashscore-extension/content.js`)

### 2.1 Estrutura do DOM do Flashscore
O Flashscore renderiza as estatísticas utilizando a classe/componente `[data-testid="wcl-statistics"]`:
- Linha de rótulo: `.wcl-labelRow_42JBQ` (ou classe com `labelRow`).
  - Filho 1 (casa): `.wcl-value_...` contendo o valor do mandante (ex.: `"61%"` ou `"3"`).
  - Filho 2 (categoria): `[data-testid="wcl-simple-text-01"]` ou `.wcl-label_...` contendo o nome da estatística (ex.: `"Posse de bola"`, `"Escanteios"`).
  - Filho 3 (visitante): `.wcl-awayValue_... .wcl-value_...` contendo o valor do visitante (ex.: `"39%"` ou `"3"`).
- Fallback para o layout anterior do Flashscore: elementos com classe `.stat__row`, `.stat__homeValue`, `.stat__categoryName`, `.stat__awayValue`.

### 2.2 Estratégia de Leitura Contínua
- O leitor mantém a função `matchStatisticsData()` que extrai todas as estatísticas disponíveis na página e normaliza os números para o formato do Placar Studio Live.
- O Flashscore carrega as estatísticas completas ao abrir a aba "Estatísticas". Uma vez renderizadas, os elementos permanecem presentes no DOM da aplicação SPA mesmo quando o usuário ou o leitor retorna para a aba "Resumo".
- Quando as estatísticas completas ainda não tiverem sido carregadas ou após intervalo configurado (ex.: a cada 30–45 s durante o jogo), o leitor do `windows-feeder` alterna rapidamente para a aba de estatísticas, captura os dados atualizados e retorna imediatamente para a aba "Resumo" (mesmo mecanismo testado e aprovado com as escalações em `ensureLineupsLoaded`).
- O payload enviado a `/api/flashscore` passa a conter o objeto `stats`:
  ```json
  {
    "stats": {
      "possession": { "home": 61, "away": 39 },
      "shots": { "home": 2, "away": 4 },
      "shotsOnTarget": { "home": 0, "away": 2 },
      "corners": { "home": 3, "away": 3 },
      "fouls": { "home": 7, "away": 6 },
      "offsides": { "home": 0, "away": 0 },
      "yellowCards": { "home": 1, "away": 1 },
      "saves": { "home": 0, "away": 0 }
    }
  }
  ```

---

## 3. Servidor (`server.js`)

### 3.1 Estrutura de Estado
Em cada objeto de jogo (`game`):
- `game.stats`: valores correntes exibidos e transmitidos para o Modelo 3 (`{ corners: { home, away }, ... }`).
- `game.statsLocks`: mapa de travas manuais `{ corners: true, fouls: false, ... }`.
- `game.flashscore.lastStats`: últimos valores recebidos do alimentador.
- `game.flashscore.sync.stats`: booleano (padrão `true`) indicando se a sincronização automática de estatísticas está ativa para o jogo.

### 3.2 Lógica de Atualização (`applyAutomaticStats`)
Ao receber um payload do Flashscore em `applyFlashscore`:
1. Se `sync.stats === false` ou se `payload.stats` não existir, encerra sem alterar.
2. Armazena `game.flashscore.lastStats = payload.stats`.
3. Garante a inicialização de `game.statsLocks = game.statsLocks || {}`.
4. Para cada `key` em `STAT_KEYS` presente em `payload.stats`:
   - Se `!game.statsLocks[key]`:
     - Atualiza `game.stats[key].home = payload.stats[key].home`.
     - Atualiza `game.stats[key].away = payload.stats[key].away`.
   - Se `game.statsLocks[key] === true`:
     - Mantém os valores atuais intocados.

### 3.3 Detecção de Edição Manual via `/api/patch`
Quando o painel de controle envia um patch para `games[index].stats.<key>`:
- O servidor detecta a alteração manual em `stats` e ativa a trava correspondente: `game.statsLocks[key] = true`.

### 3.4 Restauração para o Flashscore
Nova rota `/api/game/stats/restore`:
- Parâmetros: `{ gameId, key }` (se `key` for informado, restaura apenas aquela estatística; se `key` for omitido ou `"all"`, restaura todas).
- Operação:
  - Remove a trava: `delete game.statsLocks[key]` (ou `game.statsLocks = {}`).
  - Se `game.flashscore.lastStats[key]` existir, copia os valores para `game.stats[key]`.
  - Dispara o `commit()` de persistência e difunde a atualização do estado via WebSocket / polling.

---

## 4. Painel de Controle (`public/control.html` e `public/js/live.js`)

1. **Indicador de Modo:** Em cada linha de estatística no cartão "Ao vivo › Estatísticas":
   - Se travada manualmente: mostra um pequeno indicador ("Manual") e um botão discreto de restauração (`↺ Restaurar`).
   - Se sincronizada com o Flashscore: exibe sutil indicação de sincronização automática.
2. **Botão Geral de Restauração:** No rodapé do cartão, botão "Restaurar tudo para o Flashscore" (habilitado sempre que houver ao menos uma estatística travada e houver dados de `lastStats`).
3. **Opção de Sincronização:** Em "Configurações › Flashscore", chave seletora "Sincronizar estatísticas do jogo automaticamente" (`sync.stats`).

---

## 5. Validação e Testes

1. Testes unitários de extração do leitor (`test/feeder-stats-reader.test.js`):
   - Extração a partir do HTML moderno do Flashscore (`wcl-statistics`).
   - Extração do layout legado (`stat__row`).
   - Conversão de porcentagens (`possession`).
   - Normalização de sinônimos de rótulos em português e inglês.
2. Testes de sincronização e travas no servidor (`test/server-automatic-stats.test.js`):
   - Atualização automática de estatísticas quando destravadas.
   - Bloqueio de atualização quando `statsLocks[key] === true`.
   - Trava automática ao realizar patch manual.
   - Restauração individual para o Flashscore.
   - Restauração completa de todas as estatísticas.
   - Desativação global via `sync.stats: false`.
3. Testes de ponta a ponta com o jogo Vasco x Boca Juniors (`mid=0K5K2xoI`).
