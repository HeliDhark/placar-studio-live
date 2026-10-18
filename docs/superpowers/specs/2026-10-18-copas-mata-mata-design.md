# Copas — mata-mata (Tabelas, Parte B) — design

Data: 2026-10-18. Branch: `modelo-3-copas`. Roadmap: item 2 de `docs/superpowers/roadmap-modelo-3.md`.

## Objetivo

O operador monta uma copa no Banco esportivo, digita os resultados e mostra no Modelo 3 (TV):
a chave das quartas até a final, a lista de confrontos de qualquer fase e uma faixa só com o
confronto da transmissão. O desenho segue o projeto "Tabela do mata mata (Quartas + PNG)" do
pacote; as animações seguem as da tabela (o projeto do pacote é uma imagem parada).

## Decisões do usuário

- Fases antes das quartas: tela "Confrontos da fase" (lista), com desenho caprichado e animação
  confronto por confronto, como as linhas da tabela. A chave fica sempre das quartas até a final.
- Montagem: formato na competição, fase de início, ida e volta ou jogo único por fase, times
  escolhidos à mão, placares digitados, agregado calculado, vencedor avança sozinho (dá para
  trocar à mão), jogo da transmissão entra sozinho.
- Telas: Chave, Confrontos da fase (todos ou os marcados) e Confronto do jogo.
- Depois da fase de grupos: times do mata-mata escolhidos à mão (cada copa sorteia de um jeito).

## 1. Dados (competição do Banco)

Campo novo `competition.knockout`:

```
knockout: {
  enabled: false,
  startPhase: 'r16',            // 'r64' | 'r32' | 'r16' | 'qf'
  legs: { r64: 1, r32: 1, r16: 2, qf: 2, sf: 2, final: 1 },   // 1 = jogo único, 2 = ida e volta
  thirdPlace: false,            // disputa de 3º lugar (só na lista de confrontos)
  ties: { r16: [Tie, ...8], qf: [...4], sf: [...2], final: [...1], third: [...1] }
}
Tie = { id, homeId, awayId, leg1: { home, away } | null, leg2: { home, away } | null,
        penalties: { home, away } | null, winnerId: '' }
```

- Fases e número de confrontos: `r64` 32 avos (32), `r32` 16 avos (16), `r16` oitavas (8),
  `qf` quartas (4), `sf` semifinal (2), `final` (1), `third` 3º lugar (1, opcional).
- "Mandante" do confronto (`homeId`) é quem joga a ida em casa; na volta os lados se invertem,
  mas `leg2` continua guardado como `{ home: gols do homeId, away: gols do awayId }`.
- Chaveamento fixo: o confronto `i` de uma fase alimenta o confronto `floor(i/2)` da seguinte,
  como mandante se `i` é par e visitante se é ímpar. Os perdedores das semis vão para `third`.
- Times da fase de início: escolhidos à mão. Fases seguintes: o time vem do vencedor do confronto
  anterior; se o operador escolher um time à mão, a escolha manda.
- Vencedor (`tieResult`): soma dos gols das pernas jogadas; empate → pênaltis; sem pênaltis →
  sem vencedor ainda. Não existe gol fora de casa. `winnerId` manual, quando preenchido, manda.
- O servidor normaliza: fases válidas, quantidade certa de confrontos por fase, placares inteiros
  0–99, times que existem no catálogo (senão vazio).

Regras puras em `public/js/knockout.js` (`window.PlacarKnockout`, carregável no Node para teste):
`PHASES`, `phaseList(knockout)`, `tieResult(tie, legs)`, `resolveKnockout(competition)` (preenche
times das fases seguintes e calcula agregado/vencedor), `broadcastTie(competition, game)`,
`bracketSnapshot(...)`, `phaseSnapshot(...)`, `tieStripRows(...)`.

## 2. Editor no Banco (B1)

Na competição, seção "Mata-mata" (arquivo novo `public/js/catalog-knockout.js`, no molde do
editor de tabela):

- Ligar mata-mata; fase de início; ida e volta ou jogo único por fase; 3º lugar sim/não.
- Uma aba por fase. Cada confronto: mandante e visitante (lista de times da competição; nas fases
  seguintes aparece o time que avançou, com opção de trocar), placar da ida, da volta (se houver),
  pênaltis e "Quem passa" (automático ou um dos dois). Agregado e vencedor aparecem calculados.
- Confronto incompleto não impede salvar.

## 3. Telas no Modelo 3 (B2)

Controlador novo `public/js/overlay-model3-cup.js` com canvas próprio (como as tabelas) e ligação
`public/js/model3-cup-link.js`. O projeto do pacote entra no conversor como `mataMata`.

- Bloco de cada time (do pacote): escudo, sigla no bloco da cor do time, número branco na caixa
  preta e dois números verdes.
  - Número branco: gols do time no último jogo do confronto (volta; ou a ida, se a volta não foi
    jogada; ou o jogo único).
  - Verde 1 (agregado): só em ida e volta, depois que a volta começou.
  - Verde 2 (pênaltis): só se houve pênaltis.
  - Sem time definido: bloco vazio (sem sigla, sem escudo, sem números).
- **Chave**: igual ao pacote. Título "NOME DA COPA" = nome da competição; ao lado, a fase mais
  adiantada com time definido ("QUARTAS DE FINAL", "SEMIFINAL", "FINAL"). Lado esquerdo: quartas
  1–2 → semi 1; lado direito: quartas 3–4 → semi 2; final no meio.
- **Confrontos da fase**: fundo e título do pacote ("COMPETIÇÃO" + "OITAVAS DE FINAL" etc.); cada
  confronto é uma linha com o bloco do mandante à esquerda e o do visitante espelhado à direita
  (o lado direito da chave do pacote), lado a lado. Até 8 linhas por coluna e 2 colunas (16 por
  tela); com menos confrontos, uma coluna centralizada. Mais de 16: páginas que se alternam no
  tempo escolhido. Recorte: todos os confrontos da fase ou só os marcados.
- **Animação** (as duas telas): fundo e título entram com o movimento da tabela completa; depois
  os confrontos entram um por um, na ordem (chave: quartas → semis → final), com a entrada das
  linhas da tabela; saída como a da tabela completa.
- Placar sai quando a copa entra e volta quando ela sai. Tempo em segundos ou "Fixa".
- Pedido do painel: `visual.cupShow = { id, action, competitionId, kind: 'bracket'|'phase', phase,
  tieIds, seconds, fixed }` (primeira leitura só anota o id, como os outros pedidos).

## 4. Jogo da transmissão e faixa do confronto (B3)

- `broadcastTie`: se a competição do jogo é a copa e os dois times do jogo formam um confronto,
  o placar ao vivo entra na perna certa: mandante do jogo = `homeId` → ida (ou jogo único);
  mandante do jogo = `awayId` → volta. Pênaltis da disputa do placar entram em `penalties`.
  Isso é só ao vivo (não grava no Banco); as telas usam o confronto com o placar ao vivo.
- Botão "Gravar resultado" no cartão Copa: grava no Banco o placar (e pênaltis) do jogo da
  transmissão na perna reconhecida.
- Agregado do placar: quando o jogo é a volta de um confronto com a ida gravada, o painel liga o
  agregado com a ida como base na primeira vez que reconhece o confronto; depois o operador pode
  mudar à mão.
- **Confronto do jogo**: faixa "Informações" do pacote (a das estatísticas), placar no ar. Título
  "COMPETIÇÃO · FASE". Entra com a primeira linha e troca o texto a cada 3 s, sem reabrir:
  IDA 1 × 2 → VOLTA 2 × 0 → AGREGADO 3 × 2 → PÊNALTIS 4 × 3 (cada linha só se existir; jogo único
  mostra só PLACAR e PÊNALTIS). Valores na ordem do placar (casa à esquerda). Pedido pelo mesmo
  `statShow` das estatísticas, com a chave `tie`.

## 5. Painel (Ao vivo)

Cartão "Copa": competição (só as com mata-mata), tela (Chave / Confrontos da fase / Confronto do
jogo), fase e jogos marcados (para Confrontos), tempo ou Fixa, Mostrar e Ocultar; B3 acrescenta
"Gravar resultado" e o aviso do confronto reconhecido.

## Entregas

- **B1 (v1.0.41)**: dados no servidor, `knockout.js` (regras), editor no Banco.
- **B2 (v1.0.42)**: conversor com `mataMata`, controlador e ligação, cartão Copa (Chave e
  Confrontos), LEIA-ME.
- **B3 (v1.0.43)**: jogo da transmissão na copa, Gravar resultado, agregado automático, faixa do
  confronto, LEIA-ME.

Parar ao fim de cada entrega com imagens; merge no main só com OK do usuário.

## Testes

`node:test` com `vm`, como nas outras partes: normalização no servidor; `tieResult` (jogo único,
ida e volta, empate com pênaltis, sem pênaltis, vencedor manual); avanço e escolha manual nas fases
seguintes; 3º lugar; `broadcastTie` (ida, volta invertida, jogo único, fora da copa); recortes e
páginas da lista; textos e blocos vazios no desenho (canvas falso); linhas da faixa.

## Fora do escopo

Preenchimento automático depois dos grupos, gol fora de casa, chave visual com oitavas, destaque
do vencedor na chave, leitura de copas pelo Flashscore (fica nos alimentadores).
