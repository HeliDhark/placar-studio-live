# Modelo Linha — telas (especificação)

Data: 2026-10-24. Base: Modelo Linha v1.0.57 + correções 32e1832 (main = simplificacao).
Conceitos aprovados pelo usuário (imagens nesta pasta: `modelo-linha-telas/`). Em `conceito-lote3a.png` vale só
a metade de baixo (lista + campo); a apresentação de cima foi substituída por `conceito-apresentacao.png`.

## Objetivo

Dar ao Modelo Linha todas as telas que o Modelo 3 já tem, mais a arbitragem, com a identidade da barra do Linha.
Os dados e os comandos são os mesmos que o Modelo 3 já usa (central de acontecimentos, pedidos de tela, escalação da
cena); o Linha só desenha diferente. Cada cena continua escolhendo o seu modelo (tv ou linha).

## Identidade comum (vale para todas as telas)

- **Pílulas encadeadas:** cada pílula entra por baixo da vizinha da esquerda, como na barra (dobra = raio).
- **Cores:** preto `#0b0b0b`, cinza `#545454`, cinza claro `#a6a6a6` (texto `#151515`), cor do time **chapada**
  (sem degradê). Fundo das linhas de tabela/lista: preto → `#262626`.
- **Fontes:** Anton para números, títulos de tabela e "X"; League Spartan 700 para nomes, siglas e textos.
- **Raio:** ~1/3 da altura da pílula (barra: 52 px → 17 px).
- **Regras de cor (puras, testadas):**
  - texto sobre a cor do time: `teamTextColor` (já existe) — a escolhida se ler, senão a secundária, senão branco/`#111`;
  - **time preto** (luminância < 0,02) vira `#363636` em tabelas, listas e faixas, para não sumir no fundo preto;
  - **cor de zona** da tabela escurecida (canais × 0,55) e aplicada no quadro da posição.
- **Animação:** a mesma da barra — pílulas saem de trás da vizinha (curva `.42,0,0,1`), estado final no estilo
  (lição do OBS: nada preso no último quadro da animação). Saída: o inverso, apagando.
- **Telas cheias** (tabela completa, apresentação, escalação, copa, arbitragem): a barra sai, a tela toca, a barra
  volta; gols que chegarem durante ela tocam depois (como os links do Modelo 3).
- **Faixas embaixo da barra** (y = 132, pílulas de 44 px): uma por vez, em fila; cada uma entra, fica e sai.

## Parte 1 — Faixas do jogo (conceitos: lote 1 e lote 2)

Fonte: acontecimentos da central (`scorer`/`goal.scorer`, `card`, `sub`, `var`, `penalty`, período) do jogo da cena.

| Faixa | Conteúdo | Tempo |
|---|---|---|
| Autor do gol | [bola][cor do time: escudo + nome][minuto][complemento opcional, ex. "2º GOL NO JOGO"] | depois do GOOOOL, ~5 s |
| Cartão amarelo | [cartãozinho][cor do time: escudo + nome][minuto] | ~5 s |
| Cartão vermelho | idem; 2º amarelo mostra os dois cartões + pílula "EXPULSO" (vermelho escuro) | ~5 s |
| Substituição | título [escudo + SUBSTITUIÇÃO]; pares [▲ verde][entra, cor do time] / [▼ vermelho][sai, `#363636`] | ~6 s por time |
| VAR checagem | [selo VAR][● CHECAGEM DO VAR][motivo] — **fica** até a decisão ou "limpar" | parada |
| VAR decisão | [selo VAR][escudo do time][pílula clara com ✓ verde ou ✕ vermelho + texto da decisão] | ~5 s |

- O "2º gol no jogo" sai da contagem dos gols daquele jogador no jogo (se o autor tiver identificação); sem dado, não aparece.
- Cartão vermelho encadeado pelo VAR segue a regra que o Modelo 3 já usa (`varChainedCard`).
- **Fim de tempo / fim de jogo:** nenhuma faixa; só o relógio vira "INTERVALO" / "FINAL" (já é assim).
- **Pênaltis:** quando o período entra em PENALTY_WAIT/PENALTIES, a barra **sai** e a disputa entra no lugar
  (duas linhas de 52 px: [sigla na cor do time][placar dos pênaltis, preto][bolinhas: ● verde fez, ✕ vermelho perdeu,
  ○ branco bate agora, ○ cinza falta] e a pílula "PÊNALTIS" na ponta). Alternadas: mais bolinhas. Decidido: traço
  amarelo embaixo do placar do vencedor. Ao sair do período de pênaltis, a disputa sai e a barra volta.
- **Copa:** com o jogo marcado como copa, faixa fixa embaixo da barra quando ela entra:
  volta = [COPA · FASE · VOLTA][AGREGADO][3 – 2] (agregado = `aggregateHomeBase/AwayBase` + placar); ida = [COPA · FASE][1º JOGO].
  Some depois de ~8 s e volta a cada entrada da barra.

## Parte 2 — Tabela de classificação (conceito: tabela-3)

Fonte e comando: o mesmo pedido de tela `table` e os mesmos dados do Modelo 3 (tabela oficial/alimentador).

- **Mini** (com a barra no ar, embaixo dela): título [CLASSIFICAÇÃO | P | J | SG]; 5 linhas
  [posição com a zona][cor do time: escudo + sigla][P][J][SG].
  - Modos (opção no painel): **Ao redor do jogo** (padrão) e **Topo** (1º ao 5º).
  - Ao redor do jogo: as posições perto dos dois times em campo; se estiverem a mais de 4 posições, dois blocos com
    um tracinho entre eles (até 6 linhas no total).
  - Times em campo: traço amarelo nos pontos e pílula ▲/▼ se o placar atual os faz subir/descer (comparado à
    posição antes do jogo).
- **Completa** (tela cheia): cabeçalho [CLASSIFICAÇÃO | P J V E D SG]; 20 linhas numa coluna
  [posição com a zona escurecida][cor do time: escudo + nome][P|J|V|E|D][SG em cinza]; legenda das zonas embaixo.
  Zonas vêm da competição (as mesmas que o Modelo 3 usa); sem zonas, o quadro da posição fica preto.
- Nomes em League Spartan; preto do time → `#363636`.

## Parte 3 — Apresentação e escalação (conceitos: apresentação, escalação-fotos, lote3a)

- **Apresentação** (pedido `intro`): [selo da competição + nome][RODADA] em pílulas; escudos grandes sobre faixa
  chapada na cor do time; nome em pílula preta grande com a **cidade** em pílula cinza por baixo; "X" num quadro
  preto (Anton); rodapé encadeado [data][hora][estádio][cidade do estádio].
  - **Campo novo:** cidade do time no cadastro (opcional). Vazio = a pílula da cidade não aparece.
- **Escalação** (módulo de escalação da cena, mesmos modos automático/manual com Avançar):
  1. **Linha por linha:** uma tela por linha do esquema (goleiro, defesa, meio, ataque) e o técnico no fim;
     até 5 por linha, na ordem do campo. Cada jogador: foto (ou silhueta) sobre faixa da cor do time,
     [número preto][nome], função em pílula clara; **luva** na pílula do goleiro; **cartões do jogo** numa pílula
     preta depois do nome. Topo: [time][esquema][nome da linha]; embaixo, progresso
     GOLEIRO · DEFESA · MEIO-CAMPO · ATAQUE · TÉCNICO (feito preto, atual cor do time, falta cinza).
  2. **Lista + campo:** lista (número, nome, cartões, função; luva no GOL; técnico) e campo cinza com os números
     na cor do time, nome embaixo, cartões e selo da luva no goleiro.
  - Cartões do jogo: os acontecimentos `card` do jogo casados pelo jogador (id do catálogo, senão número).

## Parte 4 — Copa (conceito: lote3b)

Mesmo pedido `cup` e dados do Modelo 3 (chave e lista de confrontos de uma fase).

- **Confrontos da fase:** título [COPA][FASE][JOGOS DE IDA/VOLTA]; uma linha por confronto
  [mandante][placar][X][placar][visitante] e pílula clara embaixo (agregado, pênaltis ou "HOJE · 21:30 · IDA 1 – 0").
  Quem passou: traço amarelo no placar.
- **Chaveamento:** quartas → final, um lado de cada vez, ligados por linhas; pênaltis pequenos "2 (4)";
  vencedor com traço amarelo; vagas vazias "A DEFINIR".

## Parte 5 — Arbitragem (conceito: arbitragem) — tela nova

Dados que já existem no jogo: árbitro (+ país), assistente 1 e 2, quarto árbitro, VAR, AVAR.

- **Comando novo no painel:** "Arbitragem" com duas opções — tela cheia e faixa embaixo do placar — e Retirar;
  vira o pedido de tela `officials` na central (entra em `SCREENS`). Só o Modelo Linha desenha (o Modelo 3 ignora).
- **Tela cheia:** [apito ARBITRAGEM][MANDANTE X VISITANTE]; destaque [apito][nome em pílula clara][ÁRBITRO]
  [categoria · país]; colunas [função cinza][nome] — assistentes e quarto à esquerda, VAR e AVAR à direita.
  Função vazia não aparece.
- **Faixa:** [apito][árbitro][ÁRBITRO][categoria] e, embaixo, [VAR][nome].
- **Campo novo:** categoria do árbitro (opcional, ex. "FIFA"). Vazio = sem a pílula.

## Parte 6 — Estatística (conceito: estatisticas)

Mesmo pedido `stat` e dados do Modelo 3 (`model3StatSnapshot`: tipo, rótulo, valores; fixa ou por segundos).
Faixa embaixo da barra: [valor do mandante na cor dele][rótulo em preto][valor do visitante na cor dele]
(números em Anton; a pílula do meio cresce com o nome).

- Tipos: escanteios, finalizações, finalizações no gol, faltas, impedimentos, cartões amarelos, defesas,
  personalizada (nome digitado) e soma dos placares — todos no mesmo formato.
- **Posse de bola:** valores em % e, embaixo, uma barra fina dividida nas cores dos times, na largura da faixa.
- **Confronto da copa:** só no jogo de volta, duas linhas juntas e paradas: [ida][JOGO DE IDA][ida] e
  [agregado][AGREGADO][agregado]. Sem linha de "volta" (é o placar da barra) e sem "pênaltis" (na disputa a barra dá
  lugar ao painel de pênaltis). Jogo de ida ou jogo único: esta faixa não tem o que mostrar e não entra.
- Com a faixa no ar, os números atualizam sozinhos (como no Modelo 3).

## Arquitetura

- Um arquivo por grupo, cada um com menos de 500 linhas: `overlay-linha.js` (barra, já existe),
  `linha-strips.js` (Parte 1), `linha-table.js` (2), `linha-intro-lineup.js` (3), `linha-cup.js` (4),
  `linha-officials.js` (5); CSS em `overlay-linha.css` (+ arquivos por grupo se passar de 500 linhas).
- Regras puras (snapshot de cada tela, zonas, cores, ordem das linhas da escalação, blocos "ao redor do jogo")
  expostas em `window.PlacarLinhaRules` e testadas no Node; desenho testado no navegador headless.
- `overlay.js`: no ramo `template === 'linha'`, repassar `card`, `sub`, `var`, `scorer`, `penalty`, `screen` ao
  Linha (hoje só gol, correção e teste). Telas cheias usam um "palco" único que tira a barra e devolve.
- Testes: nunca na porta 4567; servidor de teste em porta própria; matar processos ao fim.

## Ordem de entrega

Parte 1 → 2 → 3 → 4 → 5 → 6. Cada parte: plano, código com testes, imagens finais para o usuário,
versão nova, junção só com OK e o programa fechado.

## Fora do escopo

- Mudar o Modelo 3.
- Reforma visual do painel (projeto separado).
