# Modelo de placar único, escolhido na barra lateral (desenho, 10/12/2026)

## Por quê
Escolher o modelo do placar cena por cena deixava tudo confuso (o que tem em um, o que tem no outro). O usuário quer um
modelo só para tudo: escolhe na barra lateral do painel e todas as cenas e o painel se ajustam.

## O que o usuário decidiu
- Barra lateral do painel, abaixo das páginas: bloco **PLACAR** com TV Globo, SporTV, Geométrico, Soma e Linha (desenho visto
  e aceito em 10/12). Clicar troca o placar **no ar na hora**, em todas as cenas.
- Some a escolha "Modelo" dentro de cada cena. O resto da cena fica (nome, jogo, o que mostra, posições, links). Várias cenas,
  vários placares, todos do mesmo modelo.
- O painel mostra só o que o modelo escolhido tem. Arte no ar que o novo modelo não tem **some**.
- **Plano B** (opções avançadas, opcional): lista única de prioridade de outros modelos. Se o modelo no ar não tem a arte, usa a
  do primeiro da lista que tiver; nenhum tem → não aparece. Sem lista → não aparece. No painel, a arte do plano B leva a
  etiqueta "via <modelo>" e no ar sai no desenho do modelo dela.
- O **tema do painel troca junto**: TV Globo → tema TV Globo; SporTV → tema SporTV; Geométrico, Soma, Linha → Padrão.
- A tabela completa "o que cada modelo tem" fica para depois (medição do Linha e do Soma). Até lá o painel esconde só o que já
  se sabe que falta (Ranking e Tela dividida só no SporTV; Institucional da Globo só no TV; vinhetas do SporTV só no SporTV).

## Como (escolha minha, o usuário deixou comigo)
- **Considerado:** (A) o placar guarda um "modelo no ar" uma vez só e toda cena desenha com ele; (B) o painel reescreve o modelo
  dentro de cada cena a cada clique. **Escolhido A**: uma informação só, cena nova já nasce certa, e o modelo antigo de cada cena
  fica guardado sem efeito (dá para voltar atrás).
- Servidor: `visual.boardModel` ('tv' | 'sportv' | 'geometrico' | 'soma' | 'linha'; padrão = o modelo da cena principal de hoje,
  para nada mudar no ar na hora de atualizar) e `visual.boardFallback` (lista, pode ser vazia).
- Tela do OBS (overlay): o modelo da cena vira `visual.boardModel` em todo lugar que hoje lê `scoreboard.template`.
- Plano B no ar: a arte pedida é desenhada pelo módulo do modelo do plano B (o mesmo caminho dos links de uma arte só).
- Painel: o bloco PLACAR na barra; o tema segue o modelo; a escolha de modelo sai da página Cenas do OBS; as artes que o modelo
  não tem (e que nenhum plano B tem) somem; as do plano B ganham "via …".

## Fora agora
Tabela completa por modelo; o placar novo inspirado no vídeo (entra depois como mais uma opção); Plano B arte por arte.
