# Trilhas de gol

Aprovado pelo usuário em 2026-10-30 (desenho em 4 partes; trilhas dentro da pasta do programa para poder compartilhar
o placar já com Banco e trilhas).

## Objetivo

Registrar uma trilha mp3 por time e trilhas gerais no Banco; no Preparar jogo escolher, para cada lado, a trilha do
time, uma geral, a de outro time ou nenhuma; tocar no gol (no OBS e no painel), parar no gol anulado, e tocar/parar à
mão pelo Ao vivo.

## Decisões

- **Arquivos:** `data/trilhas/<id>.mp3` dentro da pasta do programa (como `data/fonts`); copiar/zipar a pasta leva as
  trilhas junto com o Banco (`data/state.json`). Só os dados (id, nome) ficam no estado. Formatos aceitos: mp3 (e
  m4a/ogg/wav se o navegador tocar); até 30 MB por arquivo.
- **Banco:**
  - time: campo **Trilha do gol** (enviar, ouvir, trocar, remover);
  - lista **Trilhas gerais** (nome, enviar, ouvir, renomear, remover) com uma marcada como **padrão**.
  - Remover uma trilha apaga o arquivo e tira as referências (quem usava cai na regra de escolha abaixo).
- **Preparar jogo**, para Casa e Visitante, "Trilha do gol": **Do time** (padrão) · **Uma geral** (lista) ·
  **De outro time** (lista de times com trilha) · **Nenhuma**.
- **Qual toca:** a escolha do lado; se for "Do time" e o time não tiver trilha → a geral padrão; sem padrão → nada.
- **Quando toca:** gol pelo painel (+ ou "Gol com autor") e gol automático (SofaScore/alimentador) — os gols que já
  geram o acontecimento `goal` na central. Toca o arquivo inteiro. Um gol novo enquanto toca troca a trilha (começa a
  nova do início).
- **Quando para:** gol anulado (acontecimento `goalCancel`, VAR ou − logo depois) e botão **■ Parar trilha**.
- **Ao vivo:** botões **▶ Casa**, **▶ Visitante** e **■ Parar trilha** (por acontecimentos novos na central:
  tocar trilha do lado / parar), mais o volume do painel e mudo.
- **Onde toca:**
  - **OBS:** na fonte de navegador do placar (overlay), com volume próprio salvo no estado (0–100, padrão 80; ajustado
    no Ao vivo). No OBS dá para usar também "Controlar áudio pelo OBS" no mixer.
  - **Painel:** no navegador de quem opera, com volume e mudo próprios deste navegador (localStorage, try/catch).
    Se o navegador bloquear o som antes do primeiro clique, o painel mostra "Clique para ativar o som".
- **Cenas:** cada cena ganha a chave **"Tocar trilhas nesta cena"** (ligada só na primeira cena por padrão; cenas
  existentes: ligada na primeira, desligada nas outras). Só cenas com a chave ligada tocam — evita som duplicado com
  duas fontes do placar no OBS.
- Fora desta etapa: botão "Exportar pacote" (zip para compartilhar), cortes de início/fim e fade.

## Escopo técnico

- Servidor: pasta `data/trilhas`; enviar (POST com o arquivo), servir (`/trilhas/<id>`), remover; dados no catálogo
  (trilhas gerais, trilha de cada time, padrão); escolha por lado no jogo; volume do OBS; chave por cena; normalização
  e limites (nome ≤ 60, id seguro, sem caminho).
- Painel: Banco (time e lista geral), Preparar (escolha por lado), Ao vivo (▶/■, volumes, mudo), Cenas (chave).
- Overlay: toca/para pelos acontecimentos novos (`goal`, `goalCancel`, tocar/parar), só se a cena tiver a chave.
- Regra "qual toca" numa função única usada pelo overlay e pelo painel.

## Verificação

- Testes do servidor: enviar/servir/remover trilha (dados temporários, nunca a porta 4567), limites, referências
  removidas; regra "qual toca" (do time, geral, outro time, nenhuma, time sem trilha → padrão, sem padrão → nada).
- Testes de navegador: gol na cena com a chave toca a trilha certa (elemento de áudio com a fonte do arquivo e
  tocando); cena sem a chave não toca; gol anulado e ■ param; ▶ Casa toca a da casa; volume do OBS aplicado; painel
  toca com o volume dele.
- Suite completa, fotos do Banco/Preparar/Ao vivo/Cenas, versão nova e LEIA-ME.
