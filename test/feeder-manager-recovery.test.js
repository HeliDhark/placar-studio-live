'use strict';

// Alimentador do Windows: uma aba que falhou ao abrir (sem conexão com o navegador) não pode travar
// a sincronização das outras para sempre.
const test = require('node:test');
const assert = require('node:assert/strict');
const { closeTab } = require('../windows-feeder/manager.js');

test('alimentador: fechar uma aba que falhou ao abrir (sem conexão) não dá erro', async () => {
  const failed = { key: 'game_1:sofascore', gameId: 'game_1', url: 'https://www.sofascore.com/x', status: 'error', message: 'falhou', client: null, targetId: '' };
  await assert.doesNotReject(() => closeTab(failed));
});

test('alimentador: acha só o Edge órfão que usa a pasta de perfil do alimentador', () => {
  const { orphanEdgePids } = require('../windows-feeder/manager.js');
  const profile = 'C:\Placar\data\windows-feeder-profile';
  const list = [
    { ProcessId: 10, CommandLine: `"msedge.exe" --headless=new --remote-debugging-port=54143 --user-data-dir="${profile}" about:blank` },
    { ProcessId: 11, CommandLine: `"msedge.exe" --type=renderer --user-data-dir="${profile}"` },
    { ProcessId: 20, CommandLine: '"msedge.exe" --profile-directory=Default' },
    { ProcessId: 30, CommandLine: '"msedge.exe" --remote-debugging-port=9222 --user-data-dir="C:\Outra\pasta"' },
    { ProcessId: 40, CommandLine: null }
  ];
  assert.deepEqual(orphanEdgePids(list, profile), [10], 'só o processo principal do Edge do alimentador');
  assert.deepEqual(orphanEdgePids(list, profile.toUpperCase()), [10], 'sem diferença de maiúsculas');
});
