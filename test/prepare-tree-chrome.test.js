'use strict';

// Escolha em árvore no Preparar, no navegador: lugar → competição → escudo; escolhido marcado; busca troca pela lista.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 59100 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-prep-arvore-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-prep-arvore-perfil-'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const call = async (pathname, body) => (await fetch(`${origin}${pathname}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();

let server;
let browser;
const killTree = child => {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else child.kill();
};
test.after(() => {
  killTree(browser);
  killTree(server);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
});

const connect = async url => {
  const ws = new WebSocket(url);
  await new Promise(resolve => ws.once('open', resolve));
  let id = 0;
  const pending = new Map();
  ws.on('message', message => {
    const data = JSON.parse(message);
    if (pending.has(data.id)) { pending.get(data.id)(data.result); pending.delete(data.id); }
  });
  const cdp = (method, params = {}) => new Promise(resolve => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  return {
    cdp,
    run: async expression => {
      const reply = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception ? reply.exceptionDetails.exception.description : reply.exceptionDetails.text);
      return reply.result.value;
    }
  };
};

const PLACES = [{ id: 'br', kind: 'country', name: 'Brasil', parentId: 'continent_america_sul' }];
const TEAMS = ['Flamengo', 'Palmeiras', 'Vasco', 'Fluminense', 'Botafogo', 'Corinthians', 'São Paulo', 'Santos', 'Grêmio', 'Internacional', 'Bahia', 'Ceará']
  .map((name, i) => ({ id: `t${i}`, name, abbr: name.slice(0, 3).toUpperCase(), placeId: 'br', primary: '#224466' }));
const COMPS = [
  { id: 'serie-a', name: 'Brasileirão', placeId: 'br', participantIds: TEAMS.slice(0, 11).map(team => team.id) },
  { id: 'liberta', name: 'Libertadores', placeId: 'continent_america_sul', participantIds: ['t0', 't1'] }
];

let client;
test.before(async () => {
  if (!browserPath) return;
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {}
    await wait(100);
  }
  const state = await call('/api/state');
  await call('/api/patch', { catalog: { ...state.catalog, places: [...state.catalog.places, ...PLACES], teams: TEAMS, competitions: COMPS } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(2500);
});

test('Preparar no navegador: árvore de times e de competições, escolhido marcado', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const result = await client.run(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const $ = s => document.querySelector(s);
    const $$ = s => [...document.querySelectorAll(s)];
    const out = {};
    $('[data-page-target="prepare"]').click();
    $('[data-prepare-step="teams"]').click();
    $('[data-source-side="home"] [data-source="catalog"]').click();
    await wait(600);
    out.treeShown = !$('#teamTreeHome').hidden && $('#teamResultsHome').hidden;
    out.pickNowHidden = $('#teamPickNowHome').hidden;
    out.startPlaces = $$('#teamTreeHome [data-tree-place]').map(n => n.textContent);
    $('#teamTreeHome [data-tree-place="continent_america_sul"]').click();
    $('#teamTreeHome [data-tree-place="br"]').click();
    out.groups = $$('#teamTreeHome [data-tree-group]').map(n => n.textContent);
    out.chips = $$('#teamTreeHome [data-tree-pick]').length;
    out.more = ($('#teamTreeHome [data-tree-more]') || {}).textContent;
    $('#teamTreeHome [data-tree-more]').click();
    out.chipsAll = $$('#teamTreeHome [data-tree-pick]').length;
    $('#teamTreeHome [data-tree-pick="t2"]').click();
    await wait(1200);
    const s = await (await fetch('/api/state')).json();
    out.saved = s.games.items.some(game => game.teams.home.catalogTeamId === 't2');
    out.pickNow = $('#teamPickNowHome').hidden ? '' : $('#teamPickNowHome').textContent;
    out.chosen = $$('#teamTreeHome .catalog-chip.chosen').map(n => n.dataset.treePick);
    out.activePlace = ($('#teamTreeHome .catalog-tree-node.active') || {}).textContent;
    $('#teamSearchHome').value = 'vas';
    $('#teamSearchHome').dispatchEvent(new Event('input'));
    out.searchShown = $('#teamTreeHome').hidden && !$('#teamResultsHome').hidden;
    out.searchChosen = $$('#teamResultsHome .source-result.chosen').length;
    $('[data-prepare-step="competition"]').click();
    $('[data-source-competition] [data-source="catalog"]').click();
    await wait(600);
    $('#competitionTree [data-tree-place="continent_america_sul"]').click();
    out.comps = $$('#competitionTree [data-tree-pick]').map(n => n.textContent);
    $('#competitionTree [data-tree-pick="liberta"]').click();
    await wait(1200);
    const s2 = await (await fetch('/api/state')).json();
    out.compSaved = s2.games.items.some(game => game.match.catalogCompetitionId === 'liberta');
    out.compChosen = $$('#competitionTree .catalog-chip.chosen').map(n => n.dataset.treePick);
    out.compPickNow = $('#competitionPickNow').hidden ? '' : $('#competitionPickNow').textContent;
    return out;
  })()`);
  assert.equal(result.treeShown, true, 'busca vazia: árvore no lugar da lista');
  assert.equal(result.pickNowHidden, true, 'sem time do Banco: sem faixa verde');
  assert.equal(result.startPlaces[0], 'Mundo');
  assert.deepEqual(result.groups, ['▾ Brasileirão11 times', '▸ Times sem competição1 time']);
  assert.equal(result.chips, 8, 'mostra 8 e o "mais"');
  assert.equal(result.more, '… mais 3');
  assert.equal(result.chipsAll, 11);
  assert.equal(result.saved, true, 'clique no escudo escolhe o time');
  assert.match(result.pickNow, /Vasco.*VAS · Brasil.*✓ NESTE JOGO/);
  assert.deepEqual(result.chosen, ['t2']);
  assert.equal(result.activePlace, 'Brasil', 'a árvore continua no lugar do time');
  assert.equal(result.searchShown, true, 'digitando: a lista de antes');
  assert.equal(result.searchChosen, 1, 'escolhido marcado também na lista');
  assert.deepEqual(result.comps, ['Libertadores']);
  assert.equal(result.compSaved, true);
  assert.deepEqual(result.compChosen, ['liberta']);
  assert.match(result.compPickNow, /Libertadores.*América do Sul · 2 times.*✓ NESTE JOGO/);
  // Recarregado: o escolhido estava no "… mais"; o grupo abre inteiro para ele aparecer marcado.
  await client.cdp('Page.reload');
  await wait(2500);
  const again = await client.run(`(async () => {
    const $ = s => document.querySelector(s);
    $('[data-page-target="prepare"]').click();
    $('[data-prepare-step="teams"]').click();
    await new Promise(r => setTimeout(r, 600));
    return { chosen: [...document.querySelectorAll('#teamTreeHome .catalog-chip.chosen')].map(n => n.dataset.treePick), more: Boolean($('#teamTreeHome [data-tree-more]')) };
  })()`);
  assert.deepEqual(again, { chosen: ['t2'], more: false });
});

for (const theme of ['padrao', 'sportv']) {
  test('Preparar jogo em ' + theme + ': escolher e aplicar uma partida manual e outra da edição', { skip: !browserPath }, async () => {
    const state = await call('/api/state');
    const manual = { ...COMPS[0], matches: [{ id: 'ida', round: 1, homeId: 't1', awayId: 't0', status: 'pending' },
      { id: 'volta', round: 2, homeId: 't0', awayId: 't1', status: 'pending' }] };
    const auto = { ...COMPS[1], externalIds: { sofascore: '15' }, sofaSeason: { id: '26', name: '2026', tournamentId: '15' } };
    const event = { eventId: '12346', round: 3, homeName: 'Santos', awayName: 'Equipe visitante', homeExternalId: '11',
      awayExternalId: '22', startAt: 1800000000, status: 'pending', eventPath: 'santos-visitante/aBcD' };
    await call('/api/patch', { catalog: { ...state.catalog, teams: TEAMS, competitions: [manual, auto] },
      visual: { liveRounds: { liberta: { calendar: { seasonId: '26', tournamentId: '15', games: [event] } } } } });
    const current = async () => {
      const { games } = await call('/api/state');
      return games.items.find(g => g.id === games.activeId);
    };
    const open = async () => {
      await client.cdp('Page.reload');
      for (let i = 0; i < 100; i++) {
        if (await client.run('Boolean(window.PlacarControl?.getState()?.catalog && document.querySelector("#prepareFixtureCompetition")?.length)')) break;
        await wait(100);
      }
      await client.run('document.querySelector("[data-page-target=prepare]").click()');
    };
    await client.run(`localStorage.setItem('placar.theme', ${JSON.stringify(theme)})`);
    await open();
    assert.equal(await client.run("document.documentElement.dataset.panelTheme || 'padrao'"), theme);
    for (const comp of [manual, auto]) {
      const before = await current();
      const labels = await client.run(`(() => {
        const comp = document.querySelector('#prepareFixtureCompetition'), match = document.querySelector('#prepareFixtureMatch');
        comp.value = ${JSON.stringify(comp.id)}; comp.dispatchEvent(new Event('change'));
        match.selectedIndex = match.length - 1; match.dispatchEvent(new Event('change'));
        return [...match.options].slice(1).map(o => o.text);
      })()`);
      if (comp === manual) {
        assert.equal(labels.length, 2);
        assert.match(labels[1], /2ª rodada · Flamengo × Palmeiras · Data a definir/);
      } else {
        assert.equal(labels.length, 1);
        assert.match(labels[0], /3ª rodada · Santos × Equipe visitante/);
      }
      assert.equal((await current()).match.preparedFixtureKey, before.match.preparedFixtureKey);
      if (process.env.PLACAR_PREPARE_SCREENSHOTS) {
        const shot = await client.cdp('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(process.env.PLACAR_PREPARE_SCREENSHOTS, theme + '-' + comp.id + '.png'), Buffer.from(shot.data, 'base64'));
      }
      const key = await client.run("document.querySelector('#prepareFixtureUse').click(); document.querySelector('#prepareFixtureMatch').value");
      assert.ok(key);
      for (let i = 0; i < 60 && (await current()).match.preparedFixtureKey !== key; i++) await wait(100);
      const saved = await current();
      assert.equal(saved.match.preparedFixtureKey, key);
      assert.equal(saved.match.catalogCompetitionId, comp.id);
      assert.equal(saved.teams.home.catalogTeamId, comp === manual ? 't0' : 't7');
      assert.equal(saved.teams.away.name, comp === manual ? 'Palmeiras' : 'Equipe visitante');
      assert.equal(saved.teams.away.catalogTeamId, comp === manual ? 't1' : '');
      assert.equal(saved.sofascore.url, comp === manual ? '' : 'https://www.sofascore.com/pt/football/match/santos-visitante/aBcD#id:12346');
      assert.equal(saved.match.startAt, comp === manual ? 0 : event.startAt);
      await open();
      assert.equal(await client.run("document.querySelector('#prepareFixtureMatch').value"), key);
      if (comp === manual) {
        await call('/api/patch', { gamePatches: { [saved.id]: { match: { scoreHome: 2 } } } });
        await open();
        await client.run("document.querySelector('#prepareFixtureUse').click()");
        assert.equal((await current()).match.scoreHome, 2, 'reaplicar a mesma partida conserva o placar');
        await call('/api/patch', { gamePatches: { [saved.id]: { match: { scoreHome: 0 } } } });
        await open();
      }
    }
  });
}
