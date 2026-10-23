'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { CdpClient, findEdgeExecutable, freePort, jsonRequest, wait } = require('./manager');

const readerSource = fs.readFileSync(path.join(__dirname, 'competition-reader.js'), 'utf8');

async function importCompetition(url) {
  const executable = findEdgeExecutable();
  if (!executable) throw new Error('Navegador compatível (Edge ou Chrome) não encontrado neste Windows.');
  const debugPort = await freePort();
  const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-comp-import-'));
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
    if (!version) throw new Error('O navegador não iniciou a tempo.');
    const target = await jsonRequest(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
    targetId = target.id;
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.call('Runtime.enable');
    await client.call('Page.enable');
    await client.call('Page.addScriptToEvaluateOnNewDocument', { source: readerSource });
    await client.call('Runtime.evaluate', { expression: readerSource });

    for (let attempt = 0; attempt < 120; attempt += 1) {
      const result = await client.call('Runtime.evaluate', {
        expression: 'window.PlacarStudioCompetitionReader ? window.PlacarStudioCompetitionReader() : null',
        returnByValue: true,
        awaitPromise: true
      });
      const payload = result.result && result.result.value;
      if (payload && payload.name && (payload.tables.main?.length > 0 || (payload.groups?.length > 0 && Object.keys(payload.tables).length > 0))) {
        return payload;
      }
      await wait(375);
    }
    throw new Error('A leitura excedeu o tempo máximo. A tabela do Flashscore pode não ter carregado os participantes.');
  } finally {
    if (client) client.close();
    if (targetId) {
      try { await jsonRequest(`http://127.0.0.1:${debugPort}/json/close/${targetId}`); } catch {}
    }
    try { edge.kill(); } catch {}
    try { fs.rmSync(profilePath, { recursive: true, force: true }); } catch {}
  }
}

if (require.main === module) {
  const targetUrl = process.argv[2];
  if (!targetUrl) {
    process.stderr.write('Informe o link da tabela no Flashscore.\n');
    process.exit(1);
  }
  importCompetition(targetUrl)
    .then(payload => {
      process.stdout.write(JSON.stringify(payload));
      process.exit(0);
    })
    .catch(error => {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    });
}

module.exports = { importCompetition };
