# Modelo TV — tela de arbitragem — design

Data: 2026-11-01 · Versão alvo: 1.0.78 · Branch: `tv-arbitragem`
Conceito aprovado ("Gostei"): `tv-arbitragem/final.png`, `tv-arbitragem/arbitragem-quadros.png`
(HTML com medidas e animação: `tv-arbitragem/conceito.html`).
Referência (só inspiração, sem copiar arte): transmissões da Globo salvas em `EXEMPLOS/GLOBO/arbitragem-*`.

## Decisões do usuário

- Formato da referência: canto inferior esquerdo, cabeçalho "ARBITRAGEM", uma linha por árbitro com ícone da função.
- Linhas: árbitro, assistente 1, assistente 2, quarto árbitro, VAR; **AVAR só quando preenchido**. Quem estiver vazio
  não aparece. Ícones desenhados por nós.
- Botão no Ao vivo, pelo tempo (padrão 10 s) ou fixa até retirar, como a Apresentação.

## Dados (já existem, `match.officials` do jogo da cena)

`referee` (+ `refereeCountry`), `assistant1`, `assistant2`, `fourth`, `var`, `avar`.
Texto da linha: o nome em maiúsculas; no árbitro, ` - XX` com o país quando houver. Os outros campos aparecem como
digitados (quem quiser o estado escreve "NOME - SP" no Preparar). Tudo vazio: a tela não aparece.

## Pedido do painel

Novo `visual.officialsShow {id, action: 'show'|'hide', seconds (1–120, padrão 10), fixed}`, normalizado no servidor
como `introShow`. No Ao vivo, nova aba **Arbitragem** com cartão "MODELO 3 · Arbitragem": Mostrar, Tempo (s), Fixa,
Retirar, e uma linha de aviso quando não há ninguém preenchido.

## Desenho (1920×1080)

| Peça | Medida | Desenho |
|---|---|---|
| Bloco | left 120, largura 780, base em y 990 (cresce para cima) | — |
| Cabeçalho | altura 48 | azul-marinho `#1b2a6b`, "ARBITRAGEM" 26 px negrito branco, padding 22; filete `#cdf79d` 5 px à direita |
| Linha | altura 50, 4 px entre linhas | degradê `rgba(10,22,40,.88)` → `rgba(10,30,52,.78)`, nome 25 px negrito branco, ` - XX` em `#cdd6e6`; nome longo encolhe até caber antes do ícone |
| Ícone | 52×40 a 6 px da direita | quadro `#cdf79d`, desenho em `#14254f`: apito (árbitro), bandeira quadriculada (assistentes), placa ↓↑ (quarto), tela "VAR"/"AVAR" |

Fonte: a do texto do Modelo 3 (`PlacarModel3.fontHooks`), com "Segoe UI" de reserva.

## Animação (curva `cubic-bezier(.42,0,0,1)`)

- Entrada (~1,3 s): por peça (cabeçalho e cada linha, 70 ms entre elas) um bloco verde-limão varre da esquerda para a
  direita (frente em 0–500 ms, cauda em 180–680 ms) e revela a peça atrás dele; o ícone acende (escala .6→1) em
  600–900 ms da peça.
- Saída (~0,7 s): o caminho inverso — as linhas recolhem para a esquerda, de baixo para cima, 50 ms entre elas.
- Estado final no estilo (sem transform/clip pendente); temporizador aplica o fim se o `requestAnimationFrame` parar.

## Convivência

- Só no Modelo TV (`template === 'tv'`); em outro modelo o pedido é ignorado (e a tela sai se estiver no ar).
- Telas cheias do Modelo 3 (escalação, apresentação, tabela, copa): enquanto uma estiver no ar a arbitragem não entra;
  se uma entrar com a arbitragem no ar, ela sai sem animação.
- O placar e as faixas continuam no ar (a arbitragem fica no canto inferior esquerdo).
- Troca de cena ou de jogo: sai sem animação. Abrir o overlay com um pedido "fixa" já ativo: aparece sem animar.

## Arquivos

- `public/js/tv-officials.js` (novo): regras (`PlacarTvOfficialsRules.officialsRows(game)`) e desenho
  (`PlacarTvOfficials {start, stop, busy, update, setProgress, debug}`).
- `public/css/overlay.css` (ou arquivo do Modelo 3): regras `.tvo-*`.
- `public/overlay.html`: script; `public/js/overlay.js`: ligar no Modelo TV e na regra das telas cheias.
- `server.js`: normalizar `visual.officialsShow`.
- `public/control.html` + `public/js/live.js`: aba e cartão.

## Testes

1. Regras: ordem das linhas, ícones, país só no árbitro, AVAR só se preenchido, vazios fora, tudo vazio → nada.
2. Servidor: `officialsShow` normalizado (limites de tempo, ação inválida vira hide).
3. Chrome: medidas (cabeçalho, linhas, ícone), textos, 5 e 6 linhas, base em y 990; fim da entrada sem pendência;
   pedido pelo tempo sai sozinho; fixa fica; Retirar tira; tela cheia entrando tira a arbitragem; outro modelo ignora.
4. Painel: botões mandam o pedido certo.
5. Fotos lado a lado com o conceito.
