# Plano de Implementação: Anti-serrilhado do Placar (Super-Sampling 2×)

Data: 2026-10-20  
Objetivo: Implementar opção de anti-serrilhado (Super-Sampling 2×) no Modelo 3 (TV), permitindo bordas lisas e tipografia nítida sem serrilhado, acessível tanto em **Ajustes** (em card dedicado com explicação de qualidade de imagem) quanto em **Cenas do OBS** (no painel do Modelo 3), com persistência do estado e sincronização bidirecional em tempo real.

---

## 1. Arquivos Envolvidos

- `data/default-state.json`: Adicionar chave `settings: { supersampling: false }`.
- `server.js`: Validação e migração de `state.settings.supersampling` em `migrateState(value)`.
- `public/control.html`:
  - Card dedicado em **Ajustes** -> dentro de `<details id="settingsAdvanced">` com `<input data-bind="settings.supersampling" type="checkbox">`.
  - Opção no card **Modelo 3 (TV)** em **Cenas do OBS** (`#visualTvOptions`) com `<input data-bind="settings.supersampling" type="checkbox">`.
- `public/js/overlay-model3.js`:
  - Método `setSupersampling(enabled)` em `window.PlacarModel3`.
  - Escala dinâmica do canvas (3840×2160 com estilo fixo 1920×1080) e encapsulamento de `ctx.getTransform` e `ctx.setTransform` para compatibilidade total com `maskOutline`, formas e recortes.
- `public/js/overlay.js`:
  - Comunicação do estado `settings.supersampling` para `window.PlacarModel3.setSupersampling(...)`.
- `test/supersampling.test.js`: Testes automatizados para validação do estado, migração, HTML e renderizador.

---

## 2. Tarefas de Implementação

### Tarefa 1: Persistência e Migração de Estado (`data/default-state.json` e `server.js`)
- Adicionar `"settings": { "supersampling": false }` em `data/default-state.json`.
- Em `server.js`, na função `migrateState(value)`:
  - Garantir que `value.settings` seja um objeto seguro (`if (!safeObject(value.settings)) { value.settings = {}; changed = true; }`).
  - Garantir que `value.settings.supersampling` seja booleano (`if (typeof value.settings.supersampling !== 'boolean') { value.settings.supersampling = false; changed = true; }`).

### Tarefa 2: Interface no Painel de Controle (`public/control.html`)
- Em **Cenas do OBS** -> `#visualTvOptions`:
  Adicionar a opção sincronizada:
  ```html
  <label class="switch summary-switch"><input data-bind="settings.supersampling" type="checkbox"><span></span>Anti-serrilhado em alta definição (Super-Sampling 2×)</label>
  ```
- Em **Ajustes** -> `<details id="settingsAdvanced">`:
  Adicionar o card dedicado de qualidade de imagem:
  ```html
  <article class="card">
    <span class="eyebrow">QUALIDADE DE IMAGEM</span>
    <h2>Anti-serrilhado do placar (Super-Sampling 2×)</h2>
    <label class="switch summary-switch"><input data-bind="settings.supersampling" type="checkbox"><span></span>Anti-serrilhado em alta definição</label>
    <p class="hint">Renderiza o Modelo 3 (TV) com resolução interna dobrada (resolução 4K) e suavização contínua de bordas e fontes. Recomendado para transmissões em computadores com placa de vídeo dedicada.</p>
  </article>
  ```

### Tarefa 3: Suporte a Super-Sampling no Modelo 3 (`public/js/overlay-model3.js` e `public/js/overlay.js`)
- Em `public/js/overlay-model3.js`:
  - Declarar `supersamplingEnabled = false; currentDpr = 1; rawGetTransform = null; rawSetTransform = null;`
  - Implementar `applySupersampling(enabled)`:
    - Se `enabled` mudou:
      - `currentDpr = enabled ? 2 : 1;`
      - Ajustar `canvas.width = 1920 * currentDpr;` e `canvas.height = 1080 * currentDpr;`
      - Assegurar `canvas.style.width = '1920px'; canvas.style.height = '1080px';`
      - Encapsular ou restaurar `ctx.getTransform` e `ctx.setTransform`:
        - `getTransform`: retorna `DOMMatrix` escalada por `1 / currentDpr`.
        - `setTransform`: multiplica parâmetros ou matriz por `currentDpr`.
        - Aplicar `ctx.setTransform(1, 0, 0, 1, 0, 0)`.
      - Redesenhar o quadro atual se `visible || playing`.
  - Expor `setSupersampling: applySupersampling` em `window.PlacarModel3`.
  - Expor getter `supersampling: () => supersamplingEnabled` em `window.PlacarModel3`.
- Em `public/js/overlay.js`:
  - Em `renderModel3(game, module, shouldShow)`:
    - Chamar `model3.setSupersampling(Boolean(state && state.settings && state.settings.supersampling));`
  - No loop de atualização periódica de relógio (linha 1285):
    - Manter sincronizado se `state.settings.supersampling` mudar.

### Tarefa 4: Testes Automatizados e Verificação
- Criar `test/supersampling.test.js`:
  - Verificar que `default-state.json` contém `settings.supersampling === false`.
  - Verificar que `migrateState` do `server.js` inicializa e preserva `settings.supersampling`.
  - Verificar que `public/control.html` possui os inputs de `data-bind="settings.supersampling"` nos locais corretos.
  - Verificar que `overlay-model3.js` expõe `setSupersampling` e aplica escala DPR corretamente.
- Rodar os testes via `runtime/node.exe --test test/supersampling.test.js`.
- Reiniciar o daemon do servidor e testar no navegador ou via CDP para validar geração e ausência de erros.
