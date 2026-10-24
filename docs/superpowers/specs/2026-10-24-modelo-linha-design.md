# Modelo Linha — 1ª entrega: placar, relógio, acréscimos e gol (v1.0.57)

Arte do usuário: `C:\Users\Hugo\Downloads\PAINEL PLACAR LIVE.svg` (Canva, 1920×1080), com as 3 imagens de exemplo
(formato 90 min, 90 min + acréscimos, 45 min + acréscimos). Medidas abaixo já em pixels da tela (SVG × 4/3).

## O que entra
- **Placar em barra única**, nos formatos 90 e 45 minutos, com acréscimos. Entrada e saída do placar, troca animada do
  número do placar e do relógio a cada segundo.
- **Animação de gol** (descrita pelo usuário, inspirada na Globo; ver abaixo).
- **Volta a escolha de modelo** em Cenas do OBS: "Modelo 3 (TV)" ou "Modelo Linha". Cada cena tem o seu (duas cenas
  com modelos diferentes ao mesmo tempo funcionam).
- **Fica para depois:** faixa do autor do gol, cartão vermelho no placar, pênaltis, cartão, substituição, VAR,
  tabela e copa. Os acontecimentos já chegam ao modelo pela central; os que ele ainda não sabe
  animar são ignorados.

## Desenho (medidas da arte)
**Barra:** 52 px de altura, topo em y = 64, começa em x = 58. É uma pilha de pílulas com cantos de 17 px, cada uma
entrando por baixo da que está à esquerda (emendas arredondadas, como na arte).

| Peça | Cor | Largura visível | Conteúdo |
|---|---|---|---|
| Sigla do mandante | cor principal do time | 127 px, fixa | sigla centralizada, League Spartan Bold, ~36 px de altura de letra, cor de texto do time |
| Placar | `#000000` | 153 px | dois números centralizados cada um na sua metade, Anton branco, ~75 px de altura, saindo ~10 px para cima e para baixo da barra |
| Sigla do visitante | cor principal do time | 127 px, fixa | como a do mandante |
| Período (só formato 45 min) | `#545454` | ~70 px | "1ºT", "2ºT", "1ºP", "2ºP" (prorrogação), Anton branco |
| Relógio | `#000000` | ~120 px | "39:70", Anton branco, mesma altura das siglas |
| Acréscimo (só com acréscimo) | `#a6a6a6`, ponta direita bem redonda | ~69 px | "+12", Anton branco |

- **Formato:** segue o que já existe no Ao vivo. "Corrido — 90 minutos" usa o relógio direto depois da sigla do
  visitante; "Por tempo — 45 minutos" põe a peça do período antes do relógio.
- **Acréscimo:** aparece quando há minutos de acréscimo no jogo e o período tem relógio.
- **Períodos sem relógio** (pré-jogo, intervalo, intervalo da prorrogação, pênaltis, final): a peça do relógio mostra o
  nome ("INTERVALO", "FINAL"…), a peça do período não aparece e o acréscimo não aparece.
- **Placar com dois dígitos:** a peça do placar alarga para caber.
- **Posição e escala:** os campos de Cenas do OBS deslocam e escalam o desenho inteiro a partir do canto superior
  esquerdo (0/0 e 1 = como na arte), como no Modelo 3.

## Animações (aprovadas)
Estilo da Globo, como no Modelo 3: curva de movimento do pacote (`cubic-bezier(.42,0,0,1)`) e os mesmos tempos da
entrada e saída do placar do Modelo 3, adaptados às peças da barra.
- **Entrada:** o placar central aparece; as siglas e o relógio deslizam para fora por baixo dele.
- **Saída:** o caminho inverso.
- **Número que muda:** o antigo sai para cima, o novo entra por baixo.
- **Período e acréscimo:** deslizam para fora de trás da peça vizinha quando aparecem, e voltam quando somem.

## Animação de gol (descrita pelo usuário)
Cerca de 4 s, na ordem:
1. **Faixas sobem:** faixas verticais, alternando a cor principal e a secundária do time que marcou, sobem de baixo
   para cima uma após a outra, da esquerda para a direita, até cobrir a barra inteira (siglas, placar, relógio e
   acréscimo, inclusive a parte dos números que sai da barra). Cerca de 0,6 s.
2. **Escudo:** com as faixas completas, o escudo do time sobe um pouco (de baixo para o centro) e depois vai rápido
   para a ponta esquerda. Cerca de 0,5 s.
3. **GOOOOL:** entra da esquerda para a direita, logo depois do escudo, preenchendo a faixa até a ponta (Anton, branco).
   Cerca de 0,5 s.
4. **Segura** o GOOOOL na tela por cerca de 2 s.
5. **Fim:** o texto e o escudo saem e as faixas descem em sequência, revelando o placar já com o número novo (o número
   entra por baixo).

Regras:
- **Gol só com o placar exibido** (como hoje). Gols seguidos entram em fila, e a correção para baixo cancela o que
  está na fila.
- **Time sem escudo:** pula a etapa 2 e o GOOOOL começa na ponta esquerda.
- **Secundária muito parecida com a principal** (ou sem secundária): a segunda faixa usa a principal escurecida, para as
  duas cores se distinguirem.
- **"Testar gol"** em Cenas do OBS toca a animação sem mudar o placar.
- **Gol com autor:** toca o gol normal (a faixa do autor fica para depois).

## Como fica por dentro
- **Desenho em HTML/CSS** (nítido em qualquer escala, simples de ajustar):
  - `public/js/overlay-linha.js` (`window.PlacarLinha`);
  - `public/css/overlay-linha.css`.
- **Retrato do jogo:** uma função pura `linhaSnapshot(game)`, testável, com siglas, cores, placar, texto do relógio,
  formato, período e acréscimo.
- **Ligação no `overlay.js`:**
  - a cena com `template: 'linha'` usa o Modelo Linha, e o Modelo 3 fica escondido;
  - a cena `tv` continua como hoje;
  - os acontecimentos da central vão para o modelo da cena.
- **Servidor:** aceita `template` `tv` ou `linha` (o resto vira `tv`). Ao trocar de modelo, posição e escala voltam a
  0/0 e 1.
- **Fontes:**
  - League Spartan Bold vai junto no programa, em `public/fonts` (licença livre OFL, ~30 KB), como a Anton já vai;
  - baixar o arquivo do Google Fonts precisa do OK do usuário.

## Testes
- **`linhaSnapshot`:**
  - formatos 90 e 45;
  - acréscimo ligado e desligado;
  - cada período sem relógio;
  - placar de dois dígitos;
  - cores e textos dos times.
- **Servidor:** aceita `linha`; valor estranho vira `tv`; posição e escala na troca.
- **Painel:** escolha de modelo em Cenas do OBS.
- **Navegador de verdade:** cena Linha desenhada nas medidas da arte, conferida por imagem lado a lado com o SVG nos três
  exemplos; cena Modelo 3 continua igual; duas cenas com modelos diferentes ao mesmo tempo.
- **Gol:**
  - fila, correção e teste de gol;
  - time sem escudo;
  - cor secundária parecida;
  - quadros da animação capturados no navegador em cada etapa.
- **Imagens para o usuário no fim:** os três exemplos e a entrada, a saída e o gol em quadros.
