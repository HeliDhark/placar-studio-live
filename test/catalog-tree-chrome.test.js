'use strict';

// Banco em árvore no Chrome: América do Sul › + país Brasil › + time (3) › + competição › marcar os times › salvar;
// depois a Copa do Brasil usa os times do Brasileirão, e Brasil (com times) não pode ser excluído.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');

const projectRoot = path.resolve(__dirname, '..');
const port = 48100 + Math.floor(Math.random() * 800);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-arvore-chrome-'));
let childServer = null;

function freePort() {
  return new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.unref();
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', () => { const address = socket.address(); socket.close(() => resolve(address.port)); });
  });
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  let nextId = 1;
  const pending = new Map();
  socket.on('message', data => {
    let message;
    try { message = JSON.parse(String(data)); } catch { return; }
    const waiting = message.id && pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id);
    if (message.error) waiting.reject(new Error(message.error.message)); else waiting.resolve(message.result || {});
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  // Roda um trecho assíncrono na página e devolve o resultado.
  const run = async source => {
    const result = await call('Runtime.evaluate', { expression: `(async () => { ${source} })()`, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'erro na página');
    return result.result.value;
  };
  return { call, run, close: () => socket.close() };
}

test.before(async () => {
  childServer = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Servidor de teste não iniciou.');
});

test.after(() => {
  if (childServer) childServer.kill();
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
});

test('Banco em árvore no Chrome: país, times, competição com os times do lugar e "Usar os times de…"', async t => {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (!fs.existsSync(chromePath)) return t.skip('Google Chrome não encontrado em Program Files');
  const debugPort = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-arvore-'));
  const chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', '--window-size=1440,900', 'about:blank'], { windowsHide: true });
  let page = null;
  try {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try { if ((await fetch(`http://127.0.0.1:${debugPort}/json/version`)).ok) break; } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(`${origin}/control.html`)}`, { method: 'PUT' })).json();
    page = await connect(target.webSocketDebuggerUrl);
    await page.call('Runtime.enable');
    let ready = false;
    for (let attempt = 0; attempt < 80 && !ready; attempt += 1) {
      try { ready = await page.run('return Boolean(window.PlacarCatalog && window.PlacarControl && window.PlacarControl.getState())'); } catch {}
      if (!ready) await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, 'painel carregado');
    await page.run(`
      window.confirm = () => true;
      window.__errors = [];
      window.addEventListener('error', event => window.__errors.push(event.message));
    `);
    const result = await page.run(`
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const $ = selector => document.querySelector(selector);
      const state = async () => (await (await fetch('/api/state')).json()).catalog;
      $('[data-page-target="library"]').click();
      await wait(300);
      $('[data-place="continent_america_sul"]').click();
      $('#catalogPlaceAddChild').click();
      $('#catalogPlaceName').value = 'Brasil';
      $('#catalogPlaceSave').click();
      await wait(1200);
      for (const [name, abbr] of [['Flamengo', 'FLA'], ['Palmeiras', 'PAL'], ['Cruzeiro', 'CRU']]) {
        $('#catalogPlaceNewClub').click();
        await wait(300);
        $('#catalogTeamName').value = name;
        $('#catalogTeamAbbr').value = abbr;
        $('[data-catalog-save="teams"]').click();
        await wait(1100);
      }
      $('#catalogTeamClose').click();
      $('#catalogPlaceNewCompetition').click();
      await wait(300);
      $('#catalogCompetitionName').value = 'Campeonato Brasileiro';
      document.querySelectorAll('#catalogCompetitionParticipants input').forEach(input => { if (!input.checked) input.click(); });
      const hint = $('#catalogCompetitionTeamsHint').textContent;
      $('[data-catalog-save="competitions"]').click();
      await wait(1100);
      $('#catalogCompetitionClose').click();
      $('#catalogPlaceNewCompetition').click();
      await wait(300);
      $('#catalogCompetitionName').value = 'Copa do Brasil';
      const copy = $('#catalogCompetitionCopyFrom');
      copy.value = [...copy.options].find(option => option.textContent === 'Campeonato Brasileiro').value;
      copy.dispatchEvent(new Event('change'));
      $('[data-catalog-save="competitions"]').click();
      await wait(1100);
      $('#catalogCompetitionClose').click();
      $('#catalogPlaceDelete').click();
      await wait(300);
      const deleteToast = $('#toast')?.textContent;
      // Mesmo nome em outro país é outro time (não atualiza o do Brasil).
      $('[data-place="continent_america_sul"]').click();
      $('#catalogPlaceAddChild').click();
      $('#catalogPlaceName').value = 'Uruguai';
      $('#catalogPlaceSave').click();
      await wait(1200);
      $('#catalogPlaceNewClub').click();
      await wait(300);
      $('#catalogTeamName').value = 'Cruzeiro';
      $('#catalogTeamName').dispatchEvent(new Event('input', { bubbles: true }));
      const saveLabel = $('[data-catalog-save="teams"]').textContent;
      $('#catalogTeamAbbr').value = 'CRU';
      $('[data-catalog-save="teams"]').click();
      await wait(1100);
      $('#catalogTeamClose').click();
      // Mudar o continente de um país à mão (Editar → Continente).
      $('#catalogPlaceEdit').click();
      const continentField = $('#catalogPlaceContinent');
      const continentBefore = continentField && continentField.value;
      continentField.value = 'continent_europa';
      $('#catalogPlaceSave').click();
      await wait(1200);
      const pathAfterMove = $('#catalogPlacePath').textContent;
      const catalog = await state();
      const uruguay = catalog.places.find(item => item.name === 'Uruguai');
      return {
        title: catalog.places.some(item => item.name === 'Brasil') ? 'Brasil' : '',
        clubs: catalog.teams.filter(item => item.placeId === catalog.places.find(place => place.name === 'Brasil').id).map(item => item.name).sort(),
        competitions: catalog.competitions.map(item => [item.name, item.participantIds.length, item.placeId]),
        brazil: catalog.places.find(item => item.name === 'Brasil'),
        teamPlaces: [...new Set(catalog.teams.filter(item => item.placeId !== uruguay.id).map(item => item.placeId))],
        cruzeiros: catalog.teams.filter(item => item.name === 'Cruzeiro').map(item => item.placeId === uruguay.id ? 'uruguai' : 'brasil').sort(),
        saveLabel,
        continentBefore,
        uruguayParent: uruguay.parentId,
        pathAfterMove,
        hint,
        toast: deleteToast,
        errors: window.__errors
      };
    `);
    assert.equal(result.title, 'Brasil', 'Brasil continua (tem times e competições)');
    assert.deepEqual(result.clubs, ['Cruzeiro', 'Flamengo', 'Palmeiras']);
    assert.ok(result.brazil && result.brazil.parentId === 'continent_america_sul');
    assert.deepEqual(result.teamPlaces, [result.brazil.id], 'os times nasceram no Brasil');
    assert.deepEqual(result.competitions, [['Campeonato Brasileiro', 3, result.brazil.id], ['Copa do Brasil', 3, result.brazil.id]]);
    assert.match(result.hint, /^3 marcado/);
    assert.match(result.toast, /Esvazie antes de excluir/);
    assert.deepEqual(result.cruzeiros, ['brasil', 'uruguai'], 'mesmo nome em outro país é outro time');
    assert.equal(result.continentBefore, 'continent_america_sul', 'Editar mostra o continente atual');
    assert.equal(result.uruguayParent, 'continent_europa', 'país mudou de continente');
    assert.equal(result.pathAfterMove, 'Mundo › Europa › Uruguai');
    assert.equal(result.saveLabel, 'Salvar time', 'não oferece atualizar o time de outro país');
    assert.deepEqual(result.errors, []);
  } finally {
    if (page) page.close();
    chrome.kill();
  }
});
