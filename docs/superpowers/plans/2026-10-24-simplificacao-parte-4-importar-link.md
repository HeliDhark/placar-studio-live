# Simplificação — Parte 4: Importar pelo link — Implementation Plan

**Goal:** "Importar time" (link do time, no país) e "Importar times" (ID/link da competição) trazem do SofaScore nome,
sigla, cores, escudo, país, elenco e técnico, sem duplicar; país que falta é criado.
**Spec:** docs/superpowers/specs/2026-10-23-simplificacao-design.md (Parte 4)
**Execução:** direta, worktree `../placar-banco`, branch `importar-link`.

## Fluxo

Painel → `POST /api/catalog/import { kind: 'team'|'competition', id }` → pedido na fila do servidor → o alimentador do
Windows busca (`GET /api/windows-feeder/import-jobs`) e, numa aba escondida do sofascore.com, lê `/api/v1/team/{id}`,
`/team/{id}/players`, `/unique-tournament/{id}`, `/seasons`, `/season/{s}/teams` e `/standings/total`; manda
andamento e resultado (`POST /api/windows-feeder/import-progress|import-result`). O painel acompanha
(`GET /api/catalog/import/{id}`) e aplica o resultado no Banco (`catalog-apply`). Sem alimentador ligado: aviso.

## Regras
- País pelo código do SofaScore (alpha2): `Intl.DisplayNames('pt-BR')` dá o nome ("BR" → "Brasil"); o lugar guarda
  `code`. País que falta nasce no continente da competição (ou no do país dela; sem continente se não houver).
- Time: pelo ID do SofaScore em qualquer lugar; pelo nome só no mesmo país. Seleção: `national`; categoria pelo
  gênero (F → feminino) ou pelo nome (U23/U20/U17/U15).
- Elenco: jogador pelo ID do SofaScore ou nome no elenco; clube novo tira o vínculo do clube antigo (transferência);
  técnico ligado. Escudo pelo proxy de imagens.
- Competição: participantes = importados + os manuais (sem ID do SofaScore); guarda o ID; tabela única recebe a
  classificação oficial.

### Task 1 — normalização dos dados do SofaScore (`windows-feeder/sofascore-import.js`, testes)
### Task 2 — fila de importação no servidor e execução no alimentador (testes da fila)
### Task 3 — aplicar no Banco (`catalog-apply`: importTeam, importCompetition; testes)
### Task 4 — painel (botões, andamento), versão 1.0.52, LEIA-ME, verificação real com o Edge no servidor de teste
