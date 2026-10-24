# Entrega 3 — Copa pelo SofaScore (v1.0.53)

Aprovado no chat em 2026-10-24 ("os dois" + "Aprovo"): botão **Importar chave** no Mata-mata da competição e chave
**Chave pelo SofaScore** no cartão Copa (Ao vivo). Tela da chave e "Gravar resultado" não mudam.

## Dados reais (fixture `test/fixtures/sofascore-cuptree-copa-do-brasil.json`)
- `cuptrees` (ut 373, temporada 89353) + `/event/{id}` dos 60 jogos de 16 avos→semi. Round 4 cortado em 2 blocos.
- Placar `current` do jogo **inclui os pênaltis** (GOI 1×4 CAP com pênaltis 1×4 = 0×0 no tempo normal).
- Participante 1 do bloco **não** é sempre o mandante da ida (16 avos: PAL, CAP, GRE, CAM, SPA mandam a ida sendo o 2).
- Árvores: a Libertadores tem "Knockout stage" (com Final) e "Qualification"; a Champions 26/27 ainda não tem Final.
- Participantes da árvore vêm sem país; o `/event/{id}` traz `homeTeam.country.alpha2`.
- Só a API tem a árvore (a página da copa só diz `hasCupTree`).

## Decisões
1. Árvore = a que tem rodada tipo 1 (Final); sem ela → "a chave ainda não saiu no SofaScore".
2. Fases contadas da última rodada para trás por número de blocos 1,2,4,8,16,32 → final, sf, qf, r16, r32, r64;
   rodada de 3º lugar (descrição 3rd/third) é pulada; a primeira que não bate encerra.
3. Mandante do confronto = mandante do 1º jogo (por `startTimestamp`); sem jogos, participante 1.
4. Gols da perna = `current − penalties`; só jogos **encerrados** entram (o jogo ao vivo é da transmissão).
5. Pernas = jogos por bloco (1 ou 2); bloco sem jogos não muda a configuração da fase.
6. Sem detalhe do jogo: jogo único usa o `result` do bloco; ida e volta ficam vazias (a junção mantém o que havia).
7. Junção: mesmos times → perna nova substitui, vazia mantém; times invertidos → pernas guardadas invertidas;
   times diferentes → confronto trocado. Vencedor do SofaScore vira `winnerId`.
8. Botão cria os times que faltam (nome, sigla, cores, escudo, ID; sem elenco) no país do jogo; sem país, no país da
   competição; senão "Outros". Modo automático não cria times: lista os que faltam.
9. Ao vivo: alimentador busca a árvore a cada 2 min por torneio ligado, sem travar a leitura (em paralelo, um por
   torneio), guardando os jogos encerrados para não pedir de novo.

## Peças
- `public/js/sofascore-import.js`: `cupPhaseRounds(treesJson)`, `normalizeCupTree(treesJson, eventsById)`.
- `public/js/cup-feed.js` (novo, puro): `mergeCupTree(catalog, competition, cup)` → `{ knockout, unknownTeams }`.
- `public/js/catalog-apply.js`: `addCupTeams(catalog, competitionId, cup)` → `{ catalog, created }`.
- `windows-feeder/manager.js`: tarefa `cuptree`; busca periódica para os torneios em `cupFeeds` das atribuições.
- `server.js`: aceita `cuptree`; `visual.liveRounds[id].cup {enabled, updatedAt, unknownTeams}`;
  `POST /api/windows-feeder/cup-feed`; atribuições levam `cupFeeds`.
- Painel: botão no Mata-mata; chave + linha de estado no cartão Copa.

## Testes
- Conferência cruzada na fixture inteira (soma das pernas = `result`, pênaltis = "(n)", vencedor = `winner`).
- Junção (mesmos times, invertidos, diferentes, faltando), criação de times, servidor (chave desligada/ligada).
- Verificação real no servidor de teste (porta própria, nunca 4567).
