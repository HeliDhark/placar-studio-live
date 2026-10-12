'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { CdpClient, findEdgeExecutable, freePort, jsonRequest, wait } = require('./manager');

const readerSource = fs.readFileSync(path.join(__dirname, 'team-reader.js'), 'utf8');

async function importTeam(url) {
  const executable = findEdgeExecutable();
  if (!executable) throw new Error('Microsoft Edge não encontrado neste Windows.');
  const debugPort = await freePort();
  const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-team-import-'));
  const edge = spawn(executable, [
    '--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profilePath}`,
    '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--disable-blink-features=AutomationControlled',
    '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling',
    '--mute-audio', '--window-size=1365,950', 'about:blank'
  ], { windowsHide: true, stdio: 'ignore' });
  let client = null;
  let targetId = '';
  try {
    let version = null;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      try { version = await jsonRequest(`http://127.0.0.1:${debugPort}/json/version`); break; }
      catch { await wait(250); }
    }
    if (!version) throw new Error('O Microsoft Edge não iniciou a tempo.');
    const target = await jsonRequest(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
    targetId = target.id;
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.call('Runtime.enable');
    await client.call('Page.enable');
    await client.call('Page.addScriptToEvaluateOnNewDocument', { source: readerSource });
    await client.call('Runtime.evaluate', { expression: readerSource });
    let lastMessage = 'Aguardando o elenco do Flashscore';
    let lastDiagnostics = {};
    for (let attempt = 0; attempt < 120; attempt += 1) {
      const result = await client.call('Runtime.evaluate', {
        expression: 'window.PlacarStudioTeamReader ? window.PlacarStudioTeamReader() : null',
        returnByValue: true,
        awaitPromise: true
      });
      const payload = result.result && result.result.value;
      if (payload && payload.ready) return payload;
      if (payload && payload.message) lastMessage = payload.message;
      if (payload && payload.diagnostics) lastDiagnostics = payload.diagnostics;
      await wait(375);
    }
    let detail = '';
    if (lastDiagnostics.totalButton === false) detail = ' O Flashscore não carregou o filtro Total.';
    else if (lastDiagnostics.totalSelected === false) detail = ' O filtro Total não foi ativado.';
    else if (lastDiagnostics.sections === 0) detail = ' A tabela Total apareceu sem as seções de posições.';
    else if (lastDiagnostics.players === 0) detail = ' A tabela Total apareceu sem jogadores legíveis.';
    throw new Error(`${lastMessage}.${detail} Confirme se a página do time abre normalmente e tente novamente.`);
  } finally {
    try { if (client) client.close(); } catch {}
    try { if (targetId) await jsonRequest(`http://127.0.0.1:${debugPort}/json/close/${targetId}`); } catch {}
    try { edge.kill(); } catch {}
    await wait(300);
    try { fs.rmSync(profilePath, { recursive: true, force: true }); } catch {}
  }
}

if (require.main === module) {
  importTeam(process.argv[2]).then(value => {
    process.stdout.write(JSON.stringify(value));
  }).catch(error => {
    process.stderr.write(String(error && error.message || error));
    process.exitCode = 1;
  });
}

module.exports = { importTeam };
