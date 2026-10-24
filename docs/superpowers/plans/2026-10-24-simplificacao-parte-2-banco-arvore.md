# Simplificação — Parte 2: Banco em árvore — Implementation Plan

**Goal:** o Banco vira uma árvore Mundo → continentes → países (+ Outros); times e seleções moram no país, competições
no lugar a que pertencem; o Banco antigo vai para um arquivo de backup e o novo começa vazio.
**Spec:** docs/superpowers/specs/2026-10-23-simplificacao-design.md
**Execução:** direta, no worktree `../placar-banco` (branch `banco-arvore`, a partir de `simplificacao`); o servidor
real do usuário roda da pasta principal e não é tocado. Bateria `--test-concurrency=1 --test-timeout=60000`.

## Modelo (catálogo versão 2)

- `places: [{ id, kind: 'continent'|'country', name, flag, parentId }]`. `world` e `other` são fixos e implícitos
  (não ficam na lista). Continente: `parentId: 'world'`; país: `parentId: <continente>`.
- Time: `placeId` (país ou `other`), `type` club|national, `category` de lista fixa
  (`principal`, `feminino`, `sub-23`, `sub-20`, `sub-17`, `sub-15`), sem `countryId`/`federationId`.
- Competição: `placeId` (`world`, continente, país ou `other`), `participantType` club|national|both, `category`
  opcional (seleções), `participantIds` (pode ter time de qualquer lugar), sem `organizer*`/`guestIds`.
- Jogador/técnico: `nationalityCountryId` aponta para um país (place).
- Lugar inexistente ou inválido normaliza para `other`. Excluir lugar só quando vazio (sem filhos, times e competições).
- Banco novo nasce com os 6 continentes (África, América do Norte e Central, América do Sul, Ásia, Europa, Oceania).

## Migração ("do zero")

- Dispara quando `catalog.places` não é lista (nunca pela versão): grava o catálogo antigo em
  `dataRoot/catalog-antes-da-arvore-<data>.json` (só se tiver conteúdo) e troca pelo catálogo novo.
- Patch com o formato antigo depois da migração não apaga nada; `POST /api/state` com backup antigo passa pelo mesmo
  caminho; `data/default-state.json` já no formato novo.

### Task 1: servidor (modelo, normalização, migração, backup)
Testes em `test/catalog-tree.test.js`: normalização (lugares, place inválido → other, participantes de fora ficam,
categoria fixa), migração com backup (arquivo criado, segunda carga não cria outro), patch antigo não apaga,
`POST /api/state` antigo. Ajustar o teste da hierarquia em `server.test.js`. Commit.

### Task 2: regras do Banco (`catalog-apply.js`)
`placeChildren`, `placePath`, `teamsForPlace(catalog, placeId, { participantType, category, outside })`,
`competitionsForPlace`; sai `countriesInScope`/`eligibleTeamsForScope` (testes de `catalog-scope-pes.test.js`
reescritos para os novos); `saveTeamFromGame` e `teamsFromRoundFeed` criam com `placeId` (o da competição quando for
país). `prepare.js`: busca de time mostra o país pelo lugar. Commit.

### Task 3: tela do Banco
Abas "Banco" (árvore) e "Jogadores e técnicos". Árvore à esquerda (Mundo, continentes, países, Outros; "+ continente",
"+ país"); à direita o lugar escolhido: nome/bandeira, Competições, Seleções, Times, "+ time", "+ competição".
Editores de time e competição (mesmos ids) abrem no painel da direita; time sem campo de país; competição com
"Escolher times" (lista do lugar, busca), "Usar os times de…", "+ time" e "Mostrar times de outros lugares";
classificação e mata-mata como hoje. Arquivo novo `public/js/catalog-tree.js`; `catalog.js` perde a aba Estrutura e
os campos de organizador/país/federação. Commit.

### Task 4: testes de tela, versão, LEIA-ME, verificação
Chrome: portar `catalog-ui-e2e-chrome`, `pes-roster-management` e o cenário 5 de `catalog-multifeeder-conflict` para
a árvore; teste novo da árvore (continente → país → time → competição → escolher times → salvar). Versão 1.0.50,
LEIA-ME (Banco). Verificação em 4599 com cópia dos dados reais e gancho de erros; imagens; comparação da lista de
testes. Commit.
