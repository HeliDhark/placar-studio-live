# Modelo 3 (TV) — Escalação

Data: 2026-10-17 · Subprojeto 2 do Modelo 3 (o 1, placar, está no main na versão 1.0.29).

## Objetivo

Quando o placar da cena é o Modelo 3, a escalação dessa cena sai no visual do projeto "Escalação" do pacote de
referência (Globo 2025, sem a marca da emissora), com a mesma fidelidade do placar: animações e tempos do pacote,
cores dos times, fontes de `data/fonts`. O usuário disse, ao criar o Modelo 3: "tudo seguiria o modelo, a
escalação e tudo mais".

Referência visual: vídeo de demonstração do pacote (https://www.youtube.com/watch?v=r7IrBeWbJ5k, 120–150 s,
Flamengo 4-2-3-1).

## Decisões do usuário

- Jogador ou técnico sem foto: **silhueta neutra** no lugar e tamanho da foto.
- Modos **manual** (avançar parte por parte) e **automático**.
- Dois times: **casa inteira (linhas + quadro), depois visitante inteiro**.
- Apresentações no Modelo 3: **Sequência completa** e **Só o quadro final**.
- Placar durante a escalação: **sai com a animação de saída e volta com a de entrada** no fim/retirada.
- Abordagem: **projeto do pacote + posições calculadas** (motor do placar).

## Comportamento

### Cena
- O módulo Escalação da cena continua: lado (casa, visitante, os dois), mostrar técnico, mostrar reservas.
- Com placar Modelo 3, a apresentação aceita só `sequence` (completa) e `board` (só quadro); `starters` e
  `bench` viram `sequence` e `board` respectivamente.

### Ao vivo (cartão Escalação)
- Botões existentes (Exibir sequência, Exibir quadro, Os dois times) iniciam.
- **Automático** (liga/desliga, guardado no módulo da cena, padrão ligado): ligado anda com os tempos do pacote e
  termina sozinho; desligado para no fim de cada parte.
- **Avançar**: passa para a próxima parte (próxima linha → quadro final → outro time → fim); vale também no
  automático.
- **Retirar**: tira a escalação com a animação de saída.

### Partes (roteiro)
`abertura + goleiro → linha 1 → … → linha N → quadro final` por time; com os dois times, casa e depois visitante.

### O que aparece
- Cabeçalho: escudo, nome do time, esquema ("4-2-3-1").
- Linhas: foto recortada (ou silhueta), número grande, nome embaixo.
- Quadro final: foto e nome do técnico com "TÉCNICO" (esquerda); campo com os 11 (número na caixinha verde e
  nome); "RESERVAS" com a lista (número e nome) à direita.
- Cores do time nos painéis, como no placar.

## Projeto do pacote (medido)

Arquivo: `Escalação - Pacote Gráfico Globo 2025.xml`, 34 632 ms.

| Trecho (ms)   | Conteúdo |
|---------------|----------|
| 0–1 632       | abertura (três barras verde-limão "Grupo 1") |
| 1 366–7 000   | goleiro (grupo "Goleiro": foto, número, nome) |
| 6 633–12 167  | linha 1: versões com 2, 3, 4 e 5 jogadores |
| 11 866–17 400 | linha 2: versões com 2, 3 e 4 |
| 17 100–22 634 | linha 3: versões com 2 e 3 |
| 22 366–27 900 | linha 4: versões com 1, 2 e 3 |
| 27 600–34 400 | quadro final: técnico, campo ("Escalação": 11 "Grupo 3"), "RESERVAS"; saída no fim |

- Cada linha escolhe a versão com o número de jogadores dela; as outras versões do mesmo trecho ficam ocultas.
- Versão inexistente naquele trecho (ex.: 5 na linha 2) usa a mesma versão de outro trecho deslocada no tempo.
- Esquema com menos linhas pula os trechos que sobram (o tempo do roteiro é recalculado).
- Campo: desenhado por código com as medidas do PNG do pacote (retângulo 682–1238 × 264–950, linha do meio,
  círculo central, duas grandes áreas). Nenhuma imagem do pacote entra no repositório.
- Fotos e escudo do pacote viram as fotos/escudo reais do jogo.

## Arquitetura

- `scripts/alight-para-timeline.js`: inclui o projeto `escalacao`.
- `public/js/common.js` (puro, testável):
  - `lineupLines(team)` → linhas do gol ao ataque (formação; se inválida, posições; se não, 4-4-2; linha > 5
    dividida).
  - `lineupPitch(lines)` → posições dos 11 no campo (4-2-3-1 = posições do pacote; demais distribuídas com as
    mesmas distâncias).
  - `lineupScript(lines, presentation)` → partes com trecho do pacote e ponto de parada.
  - `model3LineupSnapshot(game, side, module)` → time, esquema, linhas, reservas (todas), técnico, fotos.
- `public/js/overlay-model3-lineup.js` (novo): controlador da escalação no canvas do Modelo 3 (mesmo renderizador
  e regras do placar); API `start(sides, presentation, auto)`, `advance()`, `stop()`, `debug()`.
- `public/js/overlay.js`: em cena Modelo 3, usa o controlador novo em vez da escalação HTML; tira o placar no
  começo e devolve no fim.
- `public/js/live.js` / `public/control.html`: "Automático" e "Avançar" no cartão Escalação; comandos vão à cena
  como o "Testar gol".

## Casos especiais

- Esquema vazio/inválido/sem somar 10 → posições dos jogadores → 4-4-2.
- Ordem: goleiro primeiro; depois cada linha na ordem da lista de titulares; dentro da linha, da esquerda para a
  direita, como no pacote.
- Jogadores sem nome não aparecem; time sem nenhum titular com nome é pulado.
- Reservas (decisão do usuário): até 12 nomes em uma coluna, como no pacote; de 13 a 24 em duas colunas, com a
  letra diminuindo só o necessário para caber; acima de 24, páginas de 24 que trocam a cada 5 s (ou no
  "Avançar" no manual). Desligado ou vazio → painel sem lista.
- Técnico desligado ou sem nome → painel esquerdo sem foto e nome.
- Foto que não carrega → silhueta; sem escudo → sigla no estilo do cabeçalho.
- Gol durante a escalação fica guardado e toca quando o placar volta.
- Troca de modelo ou de jogo na cena → escalação encerrada sem animação; placar retirado → escalação sai junto.

## Testes

- Esquema → linhas: 4-2-3-1 → 4/2/3/1; 4-3-3 → 4/3/3; 3-5-2 → 3/5/2 (versão de 5 deslocada); vazio → posições;
  linha de 6 dividida.
- Posições no campo: 4-2-3-1 idêntico ao pacote; demais dentro do campo e sem sobreposição.
- Roteiro: automático anda e termina; manual para e "Avançar" passa; dois times em sequência.
- Placar sai e volta; gol durante a escalação toca depois.
- Dados: silhueta, reservas em 1 coluna até 12 e 2 colunas de 13 a 24, páginas acima de 24, técnico escondido.
- Conferência visual quadro a quadro com o vídeo (120–150 s) e rodadas em 4-3-3 e 3-5-2.
- Fecho: suíte e `npm run check`, LEIA-ME, versão 1.0.30, branch `modelo-3-escalacao`, merge com OK do usuário.
