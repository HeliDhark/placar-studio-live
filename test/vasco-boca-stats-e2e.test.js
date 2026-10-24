'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

// Servidor próprio e temporário: nunca o placar de verdade (porta 4567), que está no ar.
const port = 47000 + Math.floor(Math.random() * 1000);
const serverUrl = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-vasco-boca-'));
let child;

test.before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { if ((await fetch(`${serverUrl}/api/state`)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Servidor de teste não iniciou.');
});

test.after(() => { if (child) child.kill(); });

async function jsonRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const text = await response.text();
  const value = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(value.message || `HTTP ${response.status}`);
  return value;
}

test('E2E: Sincronização de Estatísticas no Jogo Vasco da Gama x Boca Juniors', async () => {
  // 1. Obter estado atual
  const state = await jsonRequest(`${serverUrl}/api/state`);
  const activeGame = state.games.items.find(g => g.id === state.games.activeId) || state.games.items[0];
  assert.ok(activeGame, 'Deve existir um jogo ativo');

  const matchUrl = 'https://www.sofascore.com/pt/football/match/boca-juniors-hMrWAFH0-vasco-2RABlYFn/0K5K2xoI#id:0K5K2xoI';

  // 2. Configurar o jogo ativo com a URL do SofaScore e destravar estatísticas
  await jsonRequest(`${serverUrl}/api/patch`, {
    method: 'POST',
    body: JSON.stringify({
      games: {
        items: state.games.items.map(g => g.id === activeGame.id ? {
          id: g.id,
          statsLocks: {},
          sofascore: {
            url: matchUrl,
            enabled: true,
            lastStats: null,
            sync: { stats: true }
          }
        } : { id: g.id })
      }
    })
  });

  // 3. Simular envio de leitura pelo alimentador contendo as estatísticas reais extraídas de Vasco x Boca Juniors
  const feederPayload = {
    source: 'windows-background-feeder',
    sourceType: 'windows',
    targetGameId: activeGame.id,
    url: matchUrl,
    homeName: 'Vasco',
    awayName: 'Boca Juniors',
    scoreHome: 0,
    scoreAway: 2,
    period: 'FINISHED',
    stats: {
      possession: { home: 61, away: 39 },
      shots: { home: 2, away: 4 },
      shotsOnTarget: { home: 0, away: 2 },
      corners: { home: 3, away: 3 },
      fouls: { home: 7, away: 6 },
      offsides: { home: 0, away: 0 },
      yellowCards: { home: 1, away: 1 },
      saves: { home: 0, away: 0 }
    }
  };

  const syncRes = await jsonRequest(`${serverUrl}/api/sofascore`, {
    method: 'POST',
    body: JSON.stringify(feederPayload)
  });
  assert.equal(syncRes.accepted, true, 'Servidor deve aceitar payload');
  assert.equal(syncRes.applied, true, 'Servidor deve aplicar payload');

  // 4. Verificar se o estado foi atualizado com as estatísticas
  const updatedState = await jsonRequest(`${serverUrl}/api/state`);
  const gameAfterSync = updatedState.games.items.find(g => g.id === activeGame.id);
  assert.deepEqual(gameAfterSync.stats.possession, { home: 61, away: 39 });
  assert.deepEqual(gameAfterSync.stats.shots, { home: 2, away: 4 });
  assert.deepEqual(gameAfterSync.stats.shotsOnTarget, { home: 0, away: 2 });
  assert.deepEqual(gameAfterSync.stats.corners, { home: 3, away: 3 });
  assert.deepEqual(gameAfterSync.stats.fouls, { home: 7, away: 6 });
  assert.deepEqual(gameAfterSync.stats.yellowCards, { home: 1, away: 1 });

  // 5. Testar Trava Manual: operador edita os escanteios no painel para 8 a 3
  await jsonRequest(`${serverUrl}/api/patch`, {
    method: 'POST',
    body: JSON.stringify({
      stats: {
        corners: { home: 8, away: 3 }
      }
    })
  });

  const stateAfterManualEdit = await jsonRequest(`${serverUrl}/api/state`);
  const gameManual = stateAfterManualEdit.games.items.find(g => g.id === activeGame.id);
  assert.deepEqual(gameManual.stats.corners, { home: 8, away: 3 });
  assert.equal(gameManual.statsLocks.corners, true, 'Escanteios devem estar travados como manual');

  // 6. Novo payload do alimentador chega: não deve sobrescrever os escanteios manuais!
  const nextPayload = {
    ...feederPayload,
    stats: {
      ...feederPayload.stats,
      corners: { home: 4, away: 3 }, // mudou no SofaScore
      fouls: { home: 8, away: 7 }    // mudou no SofaScore
    }
  };

  await jsonRequest(`${serverUrl}/api/sofascore`, {
    method: 'POST',
    body: JSON.stringify(nextPayload)
  });

  const stateAfterLockedSync = await jsonRequest(`${serverUrl}/api/state`);
  const gameLocked = stateAfterLockedSync.games.items.find(g => g.id === activeGame.id);
  // Escanteios continuam os manuais (8 a 3)
  assert.deepEqual(gameLocked.stats.corners, { home: 8, away: 3 });
  // Faltas atualizaram normalmente (8 a 7)
  assert.deepEqual(gameLocked.stats.fouls, { home: 8, away: 7 });

  // 7. Testar Restauração para o SofaScore: operador clica em Restaurar escanteios
  const restoreRes = await jsonRequest(`${serverUrl}/api/game/stats/restore`, {
    method: 'POST',
    body: JSON.stringify({
      gameId: activeGame.id,
      key: 'corners'
    })
  });
  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.statsLocks.corners, undefined, 'Trava de escanteios deve ter sido removida');
  assert.deepEqual(restoreRes.stats.corners, { home: 4, away: 3 }, 'Escanteios devem voltar para o valor do SofaScore');
});
