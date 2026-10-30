# Reforma visual do painel — Parte 2: Ao vivo

Aprovado pelo usuário em 2026-10-30 (proposta A, conceito "ótimo").
Conceito: `ferramentas-claude/painel/aovivo/aovivo-{antes,depois}-1600.png`, `aovivo-depois-1366.png`;
protótipo: `ferramentas-claude/painel/proposta-aovivo.{css,js}` (referência de valores, não copiar com `!important`).

## Objetivo

No computador, o que se usa em todo jogo (gol/autor, cartões, substituição) fica à vista sem rolar, inclusive em
1366×768. Incomodavam: ter de rolar e a prévia do OBS ocupar a coluna direita inteira.

## Organização (telas a partir de 781 px de largura)

- **Barra do ar** (status, Exibir placar/Retirar): como hoje.
- **Coluna esquerda — cartão PLACAR:**
  - faixa compacta casa | relógio | visitante (escudo 36 px, só aparece se houver; nome 20 px; placar 46 px;
    relógio 40 px); "Salvar no Banco" menor;
  - o campo "tempo exato + Definir" sai de baixo do relógio e vira um botão ✎ ao lado dos ajustes (−1 min … +1 min),
    que abre o mesmo pedido de tempo que o celular já usa (`#clockSetPrompt`);
  - logo abaixo, **três colunas** lado a lado: **Autor do gol**, **Cartão**, **Substituição** (as linhas de hoje
    `#scorerRow`, `#cardRow`, `#subRow`, cada uma como um bloco: título pequeno em maiúsculas, Casa/Visitante,
    seletor de jogador na largura toda, botões, chave Automático). Na substituição, cada par mostra Sai em cima e
    Entra embaixo, com o × à direita.
- **Coluna direita (400 px) — cartão PRÉVIA DO OBS:** prévia em 16:9 (não mais da altura toda); embaixo,
  **Acréscimo** e **Nome no placar**.
- **Abaixo, abas** (uma aberta por vez): VAR, Escalação, Pênaltis, Tabelas, Apresentação, Copa, Acontecimentos,
  Estatísticas. VAR vira um cartão próprio (a linha `#varRow` de hoje). Aba inicial: Escalação; o painel lembra a
  última aba aberta (localStorage, com try/catch). Quando os pênaltis estão abertos, a aba Pênaltis fica selecionada.
- Entre 781 e 1100 px as três colunas de ação podem virar uma coluna (sem rolagem horizontal).

## Celular (até 780 px)

Continua como hoje: abas de baixo (Placar, Escalação, Pênaltis, Prévia). As linhas de ação seguem empilhadas dentro
do Placar; VAR, Acréscimo e Nome no placar continuam acessíveis na aba Placar. As abas novas não aparecem no celular.

## Escopo técnico

- `public/control.html` (marcação do Ao vivo: blocos de ação, cartão VAR, barra de abas, botão ✎),
  `public/css/live.css`, `public/js/live.js` (abas e ✎). IDs e `data-*` existentes ficam iguais — a lógica atual
  continua achando os mesmos elementos.
- Sem mudança no servidor nem no overlay.

## Verificação

- Teste de navegador (servidor de teste, porta própria): em 1600×900 e 1366×768 os blocos Autor do gol, Cartão e
  Substituição e o botão Iniciar ficam inteiros dentro da tela sem rolar; prévia em 16:9; trocar de aba mostra só o
  cartão daquela aba e a escolha volta depois de recarregar; ✎ abre o pedido de tempo e define o relógio; nomes longos
  sem rolagem horizontal em 1600, 1366, 1000 e 390 px; no celular as abas de baixo funcionam como antes.
- Testes existentes do Ao vivo continuam passando; fotos antes × depois; suite completa; versão nova e LEIA-ME.
