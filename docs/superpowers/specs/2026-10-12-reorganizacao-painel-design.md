# Reorganização do painel: desenho

**Data:** 2026-10-12
**Projeto:** 1 de 2. O projeto 2 refaz o Banco esportivo e terá um documento próprio.
**Base:** Placar Studio Live 1.0.27 (`public/control.html`, `public/js/control.js`, `public/js/catalog.js`, `server.js`)

## 1. Objetivo

O painel tem os recursos certos, mas eles estão espalhados. A meta é que operar a transmissão e preparar um jogo fiquem simples, sem remover nenhuma função.

### Como o placar é usado (confirmado pelo usuário)

- Quase sempre há **um jogo principal**. Quem opera é o próprio narrador ou um operador dedicado.
- Um segundo jogo é raro, e só aparece com o placar.
- A preparação é colar o link do Flashscore e ajustar cores e siglas à mão.
- No ar são usados a escalação, o background com chat e o **controle remoto pelo link do Cloudflare**, tanto no celular quanto em outro PC.
- O Banco esportivo é a segunda fonte de dados, ao lado do Flashscore. Dele vêm escudo, cores, sigla e elenco, tanto para a escalação quanto para a futura animação de substituição.

### Critérios de sucesso

1. Tudo o que se mexe durante a live cabe na tela **Ao vivo**, sem rolar, a 1366×768 no PC e a 390×844 no celular.
2. A tela sempre deixa claro **qual jogo está no ar** (e em qual cena) e **qual jogo está sendo editado**.
3. Cada assunto fica em um lugar só: operação no Ao vivo, dados em Preparar jogo, aparência em Cenas do OBS.
4. Preparar um jogo é um caminho curto, em 4 passos que não travam.
5. **Compatibilidade total:** os links `overlay.html?visual=…` já configurados no OBS, o `data/state.json` e os backups antigos continuam funcionando sem ajuste.

### Fora deste projeto

- A interface e a lógica do Banco esportivo (projeto 2). Neste projeto, a busca de times usa os dados que o Banco já tem.
- A animação de substituição ("sai/entra").
- O desempenho do polling do estado completo, o app Android e a extensão. Ficam como itens separados.

## 2. Navegação

O menu lateral (no celular, um menu recolhível) fica assim:

| Área | Conteúdo |
|---|---|
| **Ao vivo** | Operação durante o jogo |
| **Preparar jogo** | Passo a passo dos dados do jogo |
| **Cenas do OBS** | Saídas do OBS e toda a aparência |
| **Banco esportivo** | A tela atual, sem mudanças até o projeto 2 |
| **Ajustes** | Conexões, backup e opções avançadas |

**Nomenclatura única na interface:** "Jogo" (no lugar de Partida/Jogo) e "Cena" (no lugar de Visual/Cena). O código e o estado continuam usando `games` e `visuals`.

## 3. Ao vivo

Uma tela única. Os esboços aprovados estão em `ao-vivo.html`, nos arquivos da sessão de brainstorming.

**Barra superior**
- Seletor de jogo. Cada opção traz um selo **"NO AR · Cena X"** ou **"fora do ar"**.
- Estado do Flashscore: conectado, aguardando ou manual.
- Botão **"Pausar automático"**, que liga e desliga o `flashscore.enabled` existente.
- Botões grandes **EXIBIR PLACAR** e **RETIRAR**.

**Quadro do placar**
- Escudo e nome de cada time.
- Placar com botões **− / +** grandes.
- **Cartões vermelhos** com − / + embaixo de cada time, desenhados como cartões.
- Relógio: **Iniciar**, **Pausar**, **−1 min**, **−1 s**, **+1 s**, **+1 min** e **Definir** (campo MM:SS).
- Período com setas **◀ ▶**, que seguem a ordem Pré-jogo → Aquecimento → 1º T → Intervalo → 2º T → 1º T Prorr. → Intervalo Prorr. → 2º T Prorr. → Penalidades → Pênaltis → Encerrado.
- **Acréscimo** com − / + e atalhos +1 a +7 e "limpar".
- Prévia da **cena principal**. No celular a prévia fica oculta por padrão, com um botão "mostrar prévia", porque ela consome dados pelo túnel.

**Faixa inferior**
- **Escalação:** equipe (Casa, Visitante ou Ambos), botões Completa, Quadro, Dois times, Titulares, Reservas, Repetir e Ocultar, e o seletor **"na Cena X ▾"**, que por padrão é a cena principal.
- **Pênaltis:** "Abrir disputa" expande no próprio Ao vivo o painel atual de cobranças e rodadas. Os comandos Mostrar Penalidades, Exibir placar de pênaltis e Encerrado continuam iguais.
- **Outros jogos no ar:** só aparece se outra cena exibe um jogo diferente. É uma linha compacta com o nome, o placar e − / + de cada time.

**Selo AUTO e regra do manual.** Os campos que o Flashscore atualiza mostram uma etiqueta **AUTO**. Ao mexer à mão num campo AUTO, só aquele grupo deixa de ser sincronizado, e a etiqueta vira **"MANUAL · voltar ao automático"**. Os grupos são:

| Controle | Grupo que vira manual |
|---|---|
| Placar ± | `sync.score` |
| Cartões ± | `sync.redCards` |
| Relógio (iniciar, pausar, ±, definir) | `sync.clock` |
| Período ◀ ▶ | `sync.period` |
| Acréscimo ± e atalhos | `sync.additionalTime` (novo; ver §7) |

"Voltar ao automático" religa o grupo. A leitura seguinte do Flashscore então atualiza o valor.

**Celular** (largura < 760 px): a tela vira uma coluna. EXIBIR/RETIRAR, o placar com cartões e o relógio com acréscimo ficam fixos no topo. Embaixo aparecem abas **Placar | Escalação | Pênaltis**. Os botões têm no mínimo 44 px de altura.

**Atalhos de teclado mantidos:** espaço inicia ou pausa o relógio manual, e F12 retira o placar.

## 4. Preparar jogo

Quatro passos, que podem ser abertos em qualquer ordem. Os esboços aprovados estão em `preparar.html`. Uma barra de progresso mostra ✓ nos passos preenchidos. Botões **Novo jogo**, **Duplicar** e **Excluir** ficam no topo.

1. **Jogo:**
   - Nome e link do Flashscore (opcional), com o estado da conexão e o botão "Abrir partida".
   - Quem alimenta: Automático, Este Windows ou Somente manual.
   - **Formato do relógio** (Corrido 90 ou Por tempo 45) e **modo** (crescente, regressivo ou manual). Os dois saem do Ao vivo.
   - Em "Avançado": os campos sincronizados.
2. **Times.** Cada lado escolhe a fonte em um seletor de três posições: **Flashscore | Banco | Manual**.
   - *Flashscore:* nome e escudo vêm automaticamente.
   - *Banco:* busca por texto, com escudo, sigla, país e número de jogadores à vista. Ao escolher, aplica nome, sigla, escudo, cores e `catalogTeamId`, e desliga a sincronização de identidade **só daquele lado**.
   - *Manual:* campos de nome e escudo editáveis.
   - Nas três fontes, a **sigla** e as **3 cores** (principal, secundária, texto) são editáveis e valem só para este jogo.
   - Quando o time veio do Flashscore e existe **exatamente um** time no Banco com o mesmo nome, aparece a sugestão "Usar escudo, cores e elenco do Banco". A comparação ignora maiúsculas, acentos e espaços extras. O estado do jogo não guarda o id do time no Flashscore, por isso a comparação é só pelo nome.
   - Editar à mão o nome ou o escudo de um lado com fonte Flashscore muda aquele lado para Manual (mesma regra do §3).
3. **Competição:** fonte **Flashscore | Banco | Manual**, com nome, logo e agregado (ligado/desligado e valores do primeiro jogo).
4. **Escalação:** fonte **Flashscore | Banco | Manual** (já existe como `lineups.sourceMode`). Contém o editor atual: equipe, formação, treinador, titulares e reservas. Com fonte Banco, o elenco do time escolhido no passo 2 já vem carregado.

A gaveta "Ajustes manuais dos times" e o card "Times e competição" deixam de existir separados. O conteúdo deles passa para os passos 2 e 3.

## 5. Cenas do OBS

- **Lista** de cenas em cartões. Cada cartão mostra uma miniatura ao vivo (a mesma prévia em escala), o nome, **Copiar link do OBS**, os módulos ligados, o jogo exibido e o selo **PRINCIPAL** na cena principal. Botões Nova, Duplicar, Excluir e **"Tornar principal"**.
- **Editor** da cena: prévia fixa à direita e abas de módulo, cada uma com o interruptor "ligado nesta cena":
  - **Placar:** modelo, jogo exibido, posições rápidas, ajuste fino, tipografia, imagem e animação.
  - **Escalação:** equipe, apresentação, jogo, posição, banco e treinador.
  - **Pênaltis:** posição e escala do placar de pênaltis e as **cores das barras, acertos e erros**. Essas cores saem de Ajustes. Elas ficam em `penalties.*` do jogo, então o editor da cena mostra as do jogo exibido pela cena.
  - **Background e chat:** sem mudanças de conteúdo.
- **Cena principal:** campo novo `visuals.mainId` (ver §7). É ela que o Ao vivo usa como prévia e como destino padrão da escalação. O painel **não** troca o jogo selecionado sozinho ao carregar. O `games.activeId` é compartilhado entre todos os aparelhos conectados, então recarregar o painel no celular mudaria o jogo que outra pessoa edita no PC. Os selos NO AR no seletor já mostram qual jogo está no ar. (Decisão da revisão final.)

## 6. Ajustes

Na ordem em que aparecem:

1. **Controle remoto pela internet (Cloudflare)**, sem mudanças de funcionamento.
2. **Alimentador do Windows**: ativar, máximo simultâneo, lista de jogos e reiniciar.
3. **Backup**: exportar e importar.
4. **Avançado**, recolhido: alimentadores em outros aparelhos (permitir pela rede, nome, endereços, pedidos e aparelhos autorizados), instalação da extensão e **Restaurar padrão**.

## 7. Mudanças no estado e no servidor

Todas as mudanças são aditivas e normalizadas em `migrateState`, de modo que backups antigos continuam abrindo.

| Campo | Regra | Migração |
|---|---|---|
| `visuals.mainId` | id de uma cena existente | `visuals.activeId`, ou a primeira cena |
| `flashscore.sync.additionalTime` | booleano; controla `match.additionalTime` | igual ao valor de `sync.clock` |
| `flashscore.sync.homeTeam` / `awayTeam` | booleanos; controlam nome e escudo de cada lado | ambos iguais a `sync.teams !== false` |
| `teams.home.source` / `teams.away.source` | `'flashscore' \| 'catalog' \| 'manual'` (só informativo, para a interface) | `catalog` se houver `catalogTeamId`; senão `flashscore` se o lado sincroniza; senão `manual` |
| `match.competitionSource` | mesmo formato | mesma lógica, usando `catalogCompetitionId` e `sync.competition` |

O `sync.teams` antigo continua aceito na leitura. A partir da migração, quem manda são os flags por lado. O `sync.crests` continua funcionando como um "também sincronizar escudos" global. O `sync.abbreviations` fica como está.

**`applyFlashscore` (`server.js`):**
- Usa `sync.homeTeam` e `sync.awayTeam` (combinados com `sync.crests`) em vez de `sync.teams`.
- Aplica `additionalTime` só quando `sync.additionalTime !== false`.
- **Correção do bug do relógio zerando:** o bloco que volta para PRÉ-JOGO e 00:00 quando a leitura vem sem relógio só pode agir sobre os grupos ainda automáticos (`sync.period` e `sync.clock`), e só depois de **3 leituras seguidas** sem relógio e sem período. Assim, uma leitura falha não faz o placar no ar piscar para zero.

**Catálogo:** `applyCatalogTeam` (`catalog.js`) deixa de desligar `sync.teams` e `sync.crests` globais e passa a desligar só `sync.homeTeam` ou `sync.awayTeam`.

**Overlay:** sem mudanças. Ele já lê tudo por cena.

## 8. Organização do código

O `control.js` (cerca de 1.640 linhas) vira módulos por área, sem bundler. São scripts normais que compartilham o namespace `window.PlacarControl`:

| Arquivo | Responsabilidade |
|---|---|
| `js/control-core.js` | estado, fila de patch, `data-bind`, toast, navegação, seletor de jogo e selos NO AR, polling |
| `js/live.js` | tela Ao vivo, regra AUTO/MANUAL, layout de celular |
| `js/prepare.js` | os 4 passos (usa o `catalog.js` para busca e aplicação) |
| `js/scenes.js` | lista e editor de cenas, cena principal |
| `js/settings.js` | Ajustes |
| `js/catalog.js` | sem mudança de interface; só o ajuste de sync por lado |

O CSS segue o mesmo princípio: `control-base.css` com tokens, layout e componentes, mais um arquivo por área quando fizer sentido. Os quatro arquivos atuais, que se sobrepõem, são consolidados.

## 9. Testes e verificação

- **Servidor (`node --test`):**
  - migrações dos novos campos, incluindo um backup da 1.0.27;
  - sync por lado no `applyFlashscore`;
  - `sync.additionalTime`;
  - um manual não é sobrescrito pelo Flashscore e volta a sincronizar depois de religado;
  - o relógio não zera com uma ou duas leituras sem relógio e zera na terceira;
  - aplicar um time do Banco num lado mantém o outro lado no Flashscore.
- **Estrutura do painel:** testes no estilo dos existentes, que leem o `control.html`, conferem que os controles essenciais do Ao vivo existem e que os ids usados pelo overlay e pelos testes continuam válidos.
- **Verificação no navegador** (servidor isolado na porta 4599):
  - roteiro completo: preparar um jogo com casa do Banco e visitante do Flashscore simulado (`/api/flashscore`), operar no Ao vivo, passar à mão para manual e voltar ao automático;
  - escalação na cena principal e em outra cena;
  - pênaltis;
  - a 1366×768 e a 390×844, sem rolagem no Ao vivo;
  - link de cena antigo funcionando no overlay.
- Rodar `npm test` e `npm run check` no fim.

## 10. Riscos

- **Reescrita grande do `control.js`:** a migração é feita área por área, mantendo a aplicação funcionando a cada etapa. Uma cópia de segurança dos arquivos originais é guardada antes de começar.
- **Ids usados por testes existentes:** os testes atuais procuram textos e ids no `control.html`. Eles serão atualizados junto, preservando a intenção de cada um.
- **Celular pelo túnel:** a prévia fica desligada por padrão no celular, para não multiplicar o tráfego.
