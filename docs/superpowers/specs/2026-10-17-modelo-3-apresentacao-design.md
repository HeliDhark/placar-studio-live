# Modelo 3 (TV) — Apresentação dos times

Data: 2026-10-17. Etapa 2 de 3 (antes: substituição e VAR; depois: tabelas).

## Objetivo

Quadro de pré-jogo do pacote ("Apresentação dos times - Pacote Gráfico Globo 2025.xml", 8 365 ms, tela cheia):
escudos grandes, "CASA / X / FORA", logo do campeonato, rodada/fase, estádio e cidade.

## Decisões do usuário

- Tempo no ar como a faixa de estatística: Tempo (s) escolhido (padrão 8) ou "Fixa (até retirar)".
- Estádio, Cidade e Rodada/Fase digitados por jogo em Preparar jogo > Jogo.
- O placar sai durante a apresentação e volta no fim (como na escalação).

## Projeto do pacote (medido)

- Painéis escuros `Grupo 1` (3 retângulos `#161616`, centros x 569/965/1360, y 640).
- `Escudo Casa` (x 441) e `Escudo Fora` (x 1531), imagens; faixas `Retângulo 2 Copy` (`#11113b`) e `Retângulo 2`
  (`#1d2964`) atrás dos escudos de 1 100 a 1 900 ms.
- Textos: `"CASA"`, `"X"`, `"FORA"` (centro, 28), `"ESTÁDIO"` e `"CIDADE"` (`#cdfe92`, 18), `"RODADA/FASE ELIMINAR"` (18);
  logo do campeonato (camada de imagem `Campeonato_Brasileiro…png`).
- Entrada pronta ~2 550 ms; saída a partir de ~7 250 ms.

## Comportamento

- Ao vivo: cartão "Apresentação dos times": Mostrar, Tempo (s) (1–120, padrão 8), "Fixa (até retirar)", Retirar.
- Mostrar: o placar sai, a apresentação entra (0 → 2 550 ms), fica parada pelo tempo (tempo total = Tempo; mínimo a
  própria animação) ou até Retirar se fixa, e sai (7 250 ms → fim); o placar volta.
- Nomes completos dos times (maiúsculas, encolhem se longos); escudo ou sigla; faixas na cor de cada time
  (casa à esquerda, visitante à direita); logo do campeonato (`match.competitionLogo`); campo vazio não aparece.
- Gol detectado durante a apresentação toca quando o placar volta. Cartão, substituição e VAR pedidos durante ela
  tocam quando o placar volta (fila do placar).
- Recarregar o overlay não repete; com "Fixa" ainda no ar, volta parada (sem a entrada).
- Trocar o jogo, sair do Modelo 3 ou a escalação começar: a apresentação sai sem animação.

## Arquitetura

- `scripts/alight-para-timeline.js`: projeto `apresentacao`.
- `server.js`: `match.stadium`, `match.city`, `match.round` (texto até 60); `visual.introShow = { id, action:
  'show'|'hide', seconds (1–120, padrão 8), fixed }`.
- `public/js/common.js`: `model3IntroSnapshot(game)` → `{ home, away: { name, abbr, crest, colors }, competitionLogo,
  round, stadium, city }`.
- `public/js/overlay-model3-intro.js` (novo): `window.PlacarModel3Intro = { start(snapshot, { seconds, fixed,
  instant }, onDone), stop(animated), active(), drawAt(snapshot, ms), debug() }` — desenha no canvas do placar.
- `public/js/model3-intro-link.js` (novo): como `model3-lineup-link.js` — tira o placar (`hide` + `suspend`), toca,
  devolve e repassa os gols guardados; `busy()` para o overlay.
- `public/js/overlay.js`: lê `visual.introShow` (primeira leitura só anota; `show` + `fixed` volta parada).
- `public/control.html`, `public/js/live.js`, `public/js/prepare.js`: cartão no Ao vivo e campos em Preparar jogo.

## Testes

- Conversor tem `apresentacao`; servidor normaliza os campos novos e `introShow`.
- `model3IntroSnapshot`: nomes, sigla, logo, campos vazios.
- Controlador: tempo (entra, para, sai e chama `onDone`), fixa (para até `stop`), `instant` (volta parada).
- Ligação: placar sai e volta; gol durante a apresentação toca depois.
- Textos com as linhas do tempo reais (nomes, estádio, cidade, rodada; vazios escondidos).
- Painel: cartão e campos novos. Conferência no navegador com imagens; LEIA-ME; versão 1.0.36; merge com OK.
