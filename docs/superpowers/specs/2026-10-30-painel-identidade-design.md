# Reforma visual do painel — Parte 1: identidade visual

Aprovado pelo usuário em 2026-10-30 ("Parece bom", destaque azul, fonte que fique melhor de ler sem serrilhado).
Conceito: `ferramentas-claude/painel/painel-identidade-conceito.png` (hoje × proposta, Ao vivo / Cenas / Preparar),
CSS do conceito: `ferramentas-claude/painel/proposta-identidade.css`.

## Objetivo

O usuário se incomoda com fontes, organização, densidade e aparência do painel. A reforma é em partes:
1. **identidade visual (esta)** — fontes, cores, tamanhos, botões, cartões, campos; vale para todas as telas;
2. Ao vivo (reorganizar a tela usada durante o jogo); 3. Cenas do OBS; 4. Preparar jogo; 5. Banco e Ajustes.

Estilo escolhido: **escuro moderno e limpo**. Nesta parte a organização das telas não muda (só o visual).

## Decisões

- **Fonte:** Segoe UI em todo o painel, pesos 400 (texto) e 600 (títulos, botões, rótulos, nomes, números). É a fonte
  do Windows, com ajuste para o ClearType (mais nítida e com menos serrilhado que a Inter nos tamanhos pequenos).
  A Anton sai do painel (continua nos placares do overlay). Números do placar e do relógio com
  `font-variant-numeric: tabular-nums` (não pulam). Sem `letter-spacing` em títulos; rótulos pequenos em maiúsculas
  com 0,8 px.
- **Cores (tokens em `:root` de `control-base.css`):** `--primary`/`--secondary` `#4c8dff` (azul, único destaque),
  `--bg #0f1115`, `--surface #171a20`, `--surface-2 #1e222a`, `--surface-3 #272c35`, `--text #e9ecf1`,
  `--muted #98a0ad`, `--line #262b33`; `--success`/`--danger` como hoje (verde/vermelho só para Exibir/Retirar placar,
  excluir e avisos). Fundo liso (sem o degradê radial vermelho/azul); barra lateral `#121418`.
- **Tamanhos:** texto base 14 px; título da página 20 px; título de cartão 16 px; rótulo de cartão (eyebrow) 11 px
  cinza em maiúsculas; nomes dos times no Ao vivo 24 px; placar 54 px; relógio 46 px.
- **Forma:** raio 10 px nos cartões, 8 px em botões/campos/itens do menu; sem sombras pesadas e sem degradês nos
  cartões e na marca; barra do topo 64 px; botões 36 px de altura, campos 38 px; cartões com 18 px de respiro.
- **Menu lateral:** item ativo com fundo `--surface-2` e traço azul à esquerda; ícone do item ativo azul.
- Chaves (switches), seleção de time (Casa/Visitante), etapas do Preparar e demais destaques que hoje são vermelhos
  passam a azul; o vermelho fica só onde significa perigo/retirar/sair.

## Escopo técnico

- Arquivos: `public/css/control-base.css` (tokens + base), `live.css`, `scenes.css`, `prepare.css`, `catalog.css`
  (onde houver Anton/`--panel-font`, vermelho usado como destaque, sombras/degradês). `control.html` só se algum estilo
  estiver inline. **Overlay do OBS não muda** (`overlay*.css` ficam como estão).
- Trocar os usos de `var(--panel-font)` por Segoe UI com peso explícito; remover o `@font-face` da Anton do painel só
  se nada mais do painel usar.
- Sem mudança de comportamento nem de HTML/JS de lógica.

## Verificação

- Fotos das 5 áreas (Ao vivo, Preparar, Cenas, Banco, Ajustes) antes × depois num servidor de teste (porta própria,
  dados temporários; nunca 4567), mostradas ao usuário.
- Teste novo: `test/painel-identidade.test.js` confere os tokens em `control-base.css` (azul, fundo liso, Segoe UI) e
  que nenhum CSS do painel usa Anton; teste de navegador confere a fonte computada do título, dos nomes e do placar no
  Ao vivo (Segoe UI, peso 600) e a cor do botão principal (azul).
- Suite completa verde; versão nova (`package.json`, `?v=`, `test/server.test.js`) e nota no LEIA-ME.
