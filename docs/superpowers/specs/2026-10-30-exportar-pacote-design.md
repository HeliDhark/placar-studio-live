# Exportar pacote — design

Data: 2026-10-30 · Versão alvo: 1.0.72 · Branch: `exportar-pacote`

## Objetivo

O usuário quer compartilhar o programa com amigos já com o banco esportivo e as
trilhas. Um botão no painel gera um `.zip` com o programa pronto para usar e um
banco limpo: o amigo extrai, abre e tem uma instalação nova com os times,
escudos, competições, árbitros e trilhas do usuário, sem os jogos dele.

## O que o usuário decidiu

- Conteúdo: **programa + banco limpo** (não cópia completa, não só o banco).
- Destino: **download pelo navegador** a partir do painel.

## Interface

- Página **Ajustes** (`section[data-page="settings"]`) ganha o bloco
  **Compartilhar programa** com o texto curto "Gera um .zip com o programa, o
  banco e as trilhas, sem os seus jogos." e o botão **Exportar pacote**.
- O botão é um link de download para `GET /api/export/package`. Enquanto o
  navegador baixa, nada mais muda no painel.
- No painel remoto (requisição que não vem do próprio PC) o botão aparece
  desativado com o aviso "Disponível só no PC do placar".

## Rota

`GET /api/export/package`

- Só atende requisições de loopback (mesma checagem já usada no servidor,
  `server.js:1426-1431`). Fora disso: `403` com JSON `{ error }`.
- Resposta: `200`, `Content-Type: application/zip`,
  `Content-Disposition: attachment; filename="Placar-Studio-Live-<versão>-pacote-<AAAA-MM-DD>.zip"`.
  A versão vem do `package.json`; a data é a local do PC.
- O zip é escrito em streaming direto na resposta.

## Conteúdo do zip

Tudo dentro da pasta raiz `Placar-Studio-Live/`.

**Entra** (se existir):
- `server.js`, `remote-panel-tunnel.js`, `package.json`, `package-lock.json`
- `public/`, `runtime/`, `node_modules/`, `windows-feeder/`, `launcher/`, `licenses/`
- `tools/cloudflared.exe`
- `*.bat`, `*.ps1` da raiz, `Placar Studio Live.exe`
- `LEIA-ME.txt`, `LICENSE.txt`, `THIRD_PARTY_NOTICES.md`, `ANTON-OFL.txt`
- `data/default-state.json`, `data/fonts/`, `data/trilhas/`
- `data/state.json` **gerado** (ver abaixo), nunca o do usuário

**Não entra:**
- `data/state.json` real, `data/state.json.tmp`, `data/server.pid`
- `data/windows-feeder-profile/` e qualquer outro perfil de navegador em `data/`
- `test/`, `docs/`, `scripts/`, `android-app/`, `.git`, `.superpowers/`,
  `.claude*`, `.swarm/`, `scratch/`, `CLAUDE.md`

Regra: lista de inclusão (acima). O que não está na lista não entra — assim
pastas novas de teste ou de perfil nunca vazam por acidente.

Se o `.exe` não existir, o pacote sai sem ele; o `CRIAR-PROGRAMA.bat` vai junto.

## state.json do pacote

Montado a partir de `data/default-state.json` mais, do estado atual:
- `catalog` inteiro (lugares, competições, times com `goalTrack`, jogadores,
  técnicos, `tracks`, `defaultTrackId`);
- `officialNames` (lista de árbitros).

Nada mais: sem `games`, `events`, `match`, `lineups`, `stats`, `sofascore`,
`remote.devices`, `visuals` do usuário. `remote.enabled` sai `false`.
O servidor do amigo normaliza o resto na primeira abertura, como numa instalação
nova.

## Componentes

- `zip-export.js` (novo, raiz): `createZipStream(entries, output)` escreve um
  zip padrão (deflate, com data descriptor, CRC via `zlib.crc32`) arquivo por
  arquivo, em streaming. `entries` é uma lista de `{ name, path }` (arquivo no
  disco) ou `{ name, data }` (Buffer). Sem dependências novas.
- `server.js`: `packageEntries()` monta a lista pela regra de inclusão;
  `packageState()` monta o `state.json` limpo; a rota acima.
- `public/control.html` + `public/js/settings.js` (ou o arquivo que já cuida de
  Ajustes): o bloco e o estado desativado no remoto.

## Erros

- Arquivo que some ou falha na leitura no meio: a resposta é encerrada com erro
  (o navegador mostra download falhou); o servidor registra no log e segue
  funcionando.
- Pedido remoto: 403, sem montar nada.

## Testes

Porta aleatória, `PLACAR_DATA_ROOT` temporário, nunca a 4567.

1. `zip-export`: zip gerado abre com o leitor do teste (central directory + CRC
   conferidos); arquivo grande (> 1 MB) e Buffer funcionam.
2. Rota: lista de nomes contém `server.js`, `runtime/node.exe`,
   `public/control.html`, `data/state.json`, uma trilha de teste em
   `data/trilhas/`; não contém nada de `test/`, `docs/`,
   `data/windows-feeder-profile/`.
3. `state.json` do pacote: tem o time e a trilha de teste e `officialNames`;
   não tem jogos do usuário, eventos nem aparelhos.
4. Requisição com endereço não-loopback (simulada) recebe 403.
5. Painel: o botão existe em Ajustes e aponta para a rota.
6. Programa extraído do zip numa pasta temporária sobe numa porta de teste e
   responde `/api/state` com o banco.

## Fora do escopo

- Importar pacote/banco num placar já existente.
- Escolher o que entra no pacote.
- Senha ou criptografia no zip.
