'use strict';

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
const port = 55100 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-telas-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-telas-perfil-'));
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
    if (pending.has(data.id)) {
      pending.get(data.id)(data.result);
      pending.delete(data.id);
    }
  });
  const cdp = (method, params = {}) => new Promise(resolve => {
    id += 1;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  return {
    ws,
    cdp,
    run: async expression => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value
  };
};

async function openPage() {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      NO_OPEN: '1',
      NO_WINDOWS_FEEDER: '1',
      PLACAR_DATA_ROOT: dataRoot,
      PLACAR_DISCOVERY_PORT: String(port + 1)
    },
    stdio: 'ignore'
  });

  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      if ((await fetch(`${origin}/api/state`)).ok) break;
    } catch {}
    await wait(100);
  }

  const state = await call('/api/state');
  const visuals = state.visuals.items.map((scene, index) =>
    index === 0
      ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'geometrico', gameId: 'game_1' } } }
      : scene
  );
  await call('/api/patch', { visuals: { ...state.visuals, items: visuals }, visual: { scoreboardVisible: true } });

  browser = spawn(browserPath, [
    '--headless=new',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--window-size=1920,1080',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    'about:blank'
  ], { stdio: 'ignore' });

  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try {
      page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page');
    } catch {}
    await wait(100);
  }

  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
  await wait(3000);
  return client;
}

test('Geométrico no Chrome: apresentação em degrau (posições, conteúdo, cortinas)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await openPage();
  assert.equal(await client.run('Boolean(window.PlacarGeoIntro)'), true, 'PlacarGeoIntro exposto no window');
  assert.equal(await client.run('Boolean(window.PlacarGeoTable)'), true, 'PlacarGeoTable exposto no window');
  const startIntro = game => client.run(`(() => { window.PlacarGeoIntro.start(window.PlacarGeoIntroRules.geoIntroSnapshot(${JSON.stringify(game)}), { fixed: true, instant: true }); return true; })()`);
  const rect = selector => client.run(`(() => { const n = document.querySelector('${selector}'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right) }; })()`);
  const textOf = selector => client.run(`(document.querySelector('${selector}') || {}).textContent || ''`);
  const style = (selector, prop) => client.run(`document.querySelector('${selector}').style.${prop}`);

  await startIntro({
    match: { competition: 'Copa Libertadores', round: 'Oitavas de final', stadium: 'Mineirão', date: 'Qua 30/10', time: '21:30' },
    teams: {
      home: { name: 'Cruzeiro', abbr: 'CRU', primary: '#0033cc', city: 'Belo Horizonte · MG', crest: '' },
      away: { name: 'Boca Juniors', abbr: 'BOC', primary: '#f5c400', city: 'Buenos Aires · ARG', crest: '' }
    }
  });
  await wait(300);
  assert.equal(await client.run('window.PlacarGeoIntro.busy()'), true);
  // Medidas do conceito aprovado (1920×1080).
  assert.deepEqual(await rect('.geo-intro-panel.is-home'), { x: 471, y: 150, w: 486, h: 667, r: 957 });
  assert.deepEqual(await rect('.geo-intro-panel.is-away'), { x: 957, y: 288, w: 486, h: 667, r: 1443 });
  assert.deepEqual(await rect('.geo-intro-seam'), { x: 955, y: 288, w: 4, h: 529, r: 959 });
  assert.equal(await client.run("document.querySelectorAll('.geo-intro-vs').length"), 0, 'sem o X');
  assert.deepEqual(await rect('.geo-intro-base.is-home'), { x: 471, y: 817, w: 486, h: 22, r: 957 });
  assert.deepEqual(await rect('.geo-intro-name.is-home'), { x: 471, y: 839, w: 486, h: 96, r: 957 });
  assert.deepEqual(await rect('.geo-intro-base.is-away'), { x: 957, y: 266, w: 486, h: 22, r: 1443 });
  assert.deepEqual(await rect('.geo-intro-name.is-away'), { x: 957, y: 170, w: 486, h: 96, r: 1443 });
  const cityHome = await rect('.geo-intro-city.is-home');
  assert.deepEqual([cityHome.x, cityHome.y, cityHome.h], [471, 935, 40]);
  const cityAway = await rect('.geo-intro-city.is-away');
  assert.deepEqual([cityAway.r, cityAway.y, cityAway.h], [1443, 130, 40]);
  const head = await rect('.geo-intro-info.is-head');
  assert.deepEqual([head.x, head.y, head.h], [471, 78, 52]);
  const foot = await rect('.geo-intro-info.is-foot');
  assert.deepEqual([foot.r, foot.y, foot.h], [1443, 975, 52]);
  // Conteúdo.
  assert.equal(await textOf('.geo-intro-name.is-home'), 'CRUZEIRO');
  assert.equal(await textOf('.geo-intro-name.is-away'), 'BOCA JUNIORS');
  assert.equal(await textOf('.geo-intro-info.is-head'), 'COPA LIBERTADORES·OITAVAS DE FINAL');
  assert.equal(await textOf('.geo-intro-info.is-foot'), 'QUA 30/10·21:30·MINEIRÃO');
  assert.equal(await textOf('.geo-intro-panel.is-home .geo-intro-fallback'), 'CRU', 'sem escudo: sigla no painel');
  // Faixa: metade de fora na cor do time.
  assert.match(await client.run("getComputedStyle(document.querySelector('.geo-intro-base.is-home .geo-intro-base-stripe')).backgroundImage"), /rgb\(0, 51, 204\) 50%, rgb\(0, 0, 0\) 50%/);
  assert.match(await client.run("getComputedStyle(document.querySelector('.geo-intro-base.is-away .geo-intro-base-stripe')).backgroundImage"), /rgb\(0, 0, 0\) 50%, rgb\(245, 196, 0\) 50%/);
  // Fim da entrada: tudo aceso, sem deslocamento nem recorte pendente, cortinas recolhidas.
  const finalState = JSON.parse(await client.run("JSON.stringify([...document.querySelectorAll('.geo-intro-stage > *')].map(n => [n.className, getComputedStyle(n).opacity, n.style.transform || 'none', n.style.clipPath || 'none']))"));
  finalState.forEach(([name, opacity, transform, clip]) => {
    assert.equal(opacity, '1', `${name} aceso`);
    assert.equal(transform, 'none', `${name} sem deslocamento (${transform})`);
    assert.equal(clip, 'none', `${name} sem recorte (${clip})`);
  });
  assert.equal(await style('.geo-intro-panel.is-home .geo-intro-curtain', 'height'), '0%');
  // Entrada em 1,6 s, os dois lados juntos. A faixa na cor do time vai na frente e passa direto (não volta).
  const at = ms => client.run(`window.PlacarGeoIntro.setProgress(${ms} / 1600)`);
  const pct = async (selector, prop) => parseFloat(await style(selector, prop));
  await at(300);
  for (const key of ['home', 'away']) {
    const h = await pct(`.geo-intro-panel.is-${key} .geo-intro-curtain`, 'height');
    assert.ok(h > 20, `faixa ${key} varrendo (${h})`);
  }
  const hiddenPart = async key => Number((await style(`.geo-intro-panel.is-${key}`, 'clipPath')).match(/([\d.]+)%/)[1]);
  const [homeHidden, awayHidden] = [await hiddenPart('home'), await hiddenPart('away')];
  assert.ok(homeHidden > 0 && homeHidden < 100 && homeHidden === awayHidden, `os dois crescendo juntos (${homeHidden} / ${awayHidden})`);
  const homeTop300 = await pct('.geo-intro-panel.is-home .geo-intro-curtain', 'top');
  await at(650);
  const homeTop650 = await pct('.geo-intro-panel.is-home .geo-intro-curtain', 'top');
  const awayBottom650 = await pct('.geo-intro-panel.is-away .geo-intro-curtain', 'bottom');
  assert.ok(homeTop650 > 50 && homeTop650 > homeTop300, `faixa da casa segue descendo (${homeTop300} → ${homeTop650})`);
  assert.ok(awayBottom650 > 50, `faixa do visitante segue subindo (${awayBottom650})`);
  await at(900);
  assert.equal(await style('.geo-intro-panel.is-home .geo-intro-curtain', 'height'), '0%', 'faixa da casa já saiu');
  assert.equal(await style('.geo-intro-panel.is-away .geo-intro-curtain', 'height'), '0%', 'faixa do visitante já saiu');
  // Nomes saem de trás do painel deslizando (recortados), sem esmaecer.
  assert.match(await style('.geo-intro-name.is-home', 'transform'), /^translateY\(-[\d.]+%\)$/);
  assert.match(await style('.geo-intro-name.is-away', 'transform'), /^translateY\([\d.]+%\)$/);
  assert.equal(await style('.geo-intro-name.is-home', 'opacity'), '1');
  assert.equal(await style('.geo-intro-info.is-head', 'opacity'), '0', 'caixas ainda fora');
  await client.run('window.PlacarGeoIntro.setProgress(1)');
  await client.run('window.PlacarGeoIntro.stop(false)');

  // Sem cidade, fase, data e estádio: só o que existe; nome longo cabe.
  await startIntro({ match: { competition: 'Amistoso' }, teams: { home: { name: 'Club Atlético Tucumán', abbr: 'ATU', primary: '#7ab8e8' }, away: { name: 'Boca', abbr: 'BOC', primary: '#0d47a1' } } });
  await wait(300);
  assert.equal(await client.run("document.querySelectorAll('.geo-intro-city').length"), 0);
  assert.equal(await client.run("document.querySelectorAll('.geo-intro-info.is-foot').length"), 0);
  assert.equal(await textOf('.geo-intro-info.is-head'), 'AMISTOSO');
  const fits = await client.run("(() => { const n = document.querySelector('.geo-intro-name.is-home'); return n.firstChild.scrollWidth <= 438 && parseFloat(n.style.fontSize) >= 36 && parseFloat(n.style.fontSize) < 64; })()");
  assert.equal(fits, true, 'nome longo cabe');
  await client.run('window.PlacarGeoIntro.stop(false)');
  // Nome que não cabe nem no tamanho mínimo: a fonte fica no mínimo e o nome se comprime na largura.
  await startIntro({ match: {}, teams: { home: { name: 'Clube de Regatas do Flamengo', abbr: 'FLA', primary: '#c3281e' }, away: { name: 'Boca', abbr: 'BOC', primary: '#0d47a1' } } });
  await wait(300);
  const squeezed = JSON.parse(await client.run("(() => { const n = document.querySelector('.geo-intro-name.is-home'); const t = n.firstChild.getBoundingClientRect(); const box = n.getBoundingClientRect(); return JSON.stringify({ size: parseFloat(n.style.fontSize), left: t.left - box.left, right: box.right - t.right }); })()"));
  assert.equal(squeezed.size, 36);
  assert.ok(squeezed.left >= 23 && squeezed.right >= 23, `nome comprimido dentro da caixa (${JSON.stringify(squeezed)})`);
  await client.run('window.PlacarGeoIntro.stop(false)');
  await wait(100);
  assert.equal(await client.run('window.PlacarGeoIntro.busy()'), false, 'PlacarGeoIntro não deve mais estar busy');
  assert.equal(await client.run("Boolean(document.querySelector('.geo-intro-stage'))"), false, 'Stage intro desmontado');

  // Testar Tabela Completa do Modelo Geométrico
  const startTableExpr = `(() => {
    const raw = {
      competition: 'Campeonato Brasileiro',
      kind: 'full',
      pages: [[
        { position: 1, name: 'Flamengo', abbr: 'FLA', p: 72, j: 38, w: 22, d: 6, l: 10, sg: 34, primary: '#c3281e', teamId: 't1' },
        { position: 2, name: 'Palmeiras', abbr: 'PAL', p: 70, j: 38, w: 21, d: 7, l: 10, sg: 28, primary: '#006437', teamId: 't2' },
        { position: 5, name: 'São Paulo', abbr: 'SAO', p: 60, j: 38, w: 17, d: 9, l: 12, sg: 12, primary: '#ff0000', teamId: 't3' },
        { position: 17, name: 'Corinthians', abbr: 'COR', p: 38, j: 38, w: 9, d: 11, l: 18, sg: -8, primary: '#111111', teamId: 't4' }
      ]],
      zones: [
        { name: 'Libertadores', from: 1, to: 4, color: '#17bc4b' },
        { name: 'Rebaixamento', from: 17, to: 20, color: '#b6001b' }
      ]
    };
    const game = {
      teams: {
        home: { catalogTeamId: 't1' },
        away: { catalogTeamId: 't2' }
      }
    };
    const snap = window.PlacarGeoTableRules.geoTableSnapshot(raw, game);
    window.PlacarGeoTable.start(snap, { fixed: true, instant: true });
    return true;
  })()`;

  await client.run(startTableExpr);
  await wait(200);

  // Verificar estrutura da tabela cheia
  assert.equal(await client.run('window.PlacarGeoTable.busy()'), true, 'PlacarGeoTable deve estar busy');
  assert.equal(await client.run('window.PlacarGeoTable.kind()'), 'full', 'Kind deve ser full');
  assert.equal(await client.run("Boolean(document.querySelector('.geo-table-stage.is-full'))"), true, 'Stage full montado');
  // Desenho aprovado (2026-11-06): uma coluna (até 10), posição na cor da zona, pontos na caixa branca, faixa nos times do jogo.
  const full = await client.run(`(() => {
    const rows = [...document.querySelectorAll('.gtb-row')];
    const r = n => { const b = n.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
    return {
      count: rows.length, first: r(rows[0]), second: r(rows[1]),
      posColors: rows.map(row => getComputedStyle(row.querySelector('.gtb-pos')).backgroundColor),
      pts: rows.map(row => row.querySelector('.gtb-pts').textContent),
      ptsBg: getComputedStyle(rows[0].querySelector('.gtb-pts')).backgroundColor,
      strips: rows.map(row => Boolean(row.querySelector('.gtb-strip'))),
      title: document.querySelector('.gtb-title').textContent,
      labels: [...document.querySelectorAll('.gtb-labels')[0].children].map(n => n.textContent),
      blur: [...document.querySelectorAll('.geo-table-stage *')].some(n => { const s = getComputedStyle(n); return s.boxShadow !== 'none' || s.filter !== 'none'; })
    };
  })()`);
  assert.equal(full.count, 4, '4 linhas');
  assert.deepEqual(full.first, [120, 290, 1180, 82], 'uma coluna, linhas grandes');
  assert.equal(full.second[1], 290 + 82 + 10);
  assert.deepEqual(full.posColors, ['rgb(23, 188, 75)', 'rgb(23, 188, 75)', 'rgb(255, 255, 255)', 'rgb(182, 0, 27)'], 'posição na cor da zona (branco fora de zona)');
  assert.deepEqual(full.pts, ['72', '70', '60', '38']);
  assert.equal(full.ptsBg, 'rgb(255, 255, 255)');
  assert.deepEqual(full.strips, [true, true, false, false], 'faixa nos dois times do jogo');
  assert.deepEqual(full.labels, ['J', 'V', 'E', 'D', 'SG', 'PTS']);
  assert.equal(full.blur, false, 'sem sombra');

  // Mais de 10 times: duas colunas de 10, a da direita um degrau (30 px) abaixo.
  await client.run(`(() => {
    window.PlacarGeoTable.stop(false);
    const pages = [Array.from({ length: 20 }, (_, i) => ({ position: i + 1, name: 'Time ' + (i + 1), abbr: 'T' + i, p: 60 - i, j: 31, w: 10, d: 5, l: 5, sg: 3, primary: '#336699', teamId: 'x' + i }))];
    window.PlacarGeoTable.start(window.PlacarGeoTableRules.geoTableSnapshot({ kind: 'full', competition: 'Brasileirão', pages, zones: [] }, {}), { fixed: true, instant: true });
    return true;
  })()`);
  await wait(200);
  const twoCols = await client.run(`(() => { const rows = [...document.querySelectorAll('.gtb-row')].map(n => n.getBoundingClientRect()); return { count: rows.length, a: [Math.round(rows[0].left), Math.round(rows[0].top)], b: [Math.round(rows[10].left), Math.round(rows[10].top)], w: Math.round(rows[0].width), bottom: Math.round(Math.max(...rows.map(r => r.bottom))) }; })()`);
  assert.deepEqual([twoCols.count, twoCols.a, twoCols.b, twoCols.w], [20, [120, 270], [980, 300], 820], 'duas colunas, a da direita um degrau abaixo');
  assert.ok(twoCols.bottom <= 1000, 'cabe acima da legenda');

  // Página de 18 (tabela de 36 em páginas iguais): 9 + 9, a segunda coluna começa no 10º.
  await client.run(`(() => {
    window.PlacarGeoTable.stop(false);
    const pages = [Array.from({ length: 18 }, (_, i) => ({ position: i + 19, name: 'Time ' + (i + 19), abbr: 'T' + i, p: 40 - i, j: 8, w: 4, d: 2, l: 2, sg: 1, primary: '#336699', teamId: 'y' + i }))];
    window.PlacarGeoTable.start(window.PlacarGeoTableRules.geoTableSnapshot({ kind: 'full', competition: 'Champions', pages, zones: [] }, {}), { fixed: true, instant: true });
    return true;
  })()`);
  await wait(200);
  const nine = await client.run(`(() => { const rows = [...document.querySelectorAll('.gtb-row')]; const r = n => [Math.round(n.getBoundingClientRect().left), Math.round(n.getBoundingClientRect().top)]; return { count: rows.length, last: r(rows[8]), next: r(rows[9]), pos: rows[9].querySelector('.gtb-pos').textContent }; })()`);
  assert.deepEqual([nine.count, nine.last[0], nine.next, nine.pos], [18, 120, [980, 300], '28'], '9 + 9, a contagem continua (página 2 começa no 19º)');

  // Parar tabela cheia
  await client.run('window.PlacarGeoTable.stop(false)');
  await wait(100);
  assert.equal(await client.run('window.PlacarGeoTable.busy()'), false, 'Tabela parada');

  // Testar Mini Tabela
  const startMiniExpr = `(() => {
    const raw = {
      competition: 'Libertadores',
      kind: 'mini',
      pages: [[
        { position: 1, name: 'Flamengo', abbr: 'FLA', p: 72, sg: 6, primary: '#c3281e', teamId: 'team_fla' },
        { position: 2, name: 'Estudiantes de La Plata', abbr: 'EST', p: 70, sg: -2, primary: '#006437' }
      ]],
      pageTitles: ['Libertadores · Grupo A · AO VIVO'],
      zones: [{ name: 'Oitavas', from: 1, to: 1, color: '#17bc4b' }]
    };
    const snap = window.PlacarGeoTableRules.geoTableSnapshot(raw, { teams: { home: { id: 'team_fla' } } });
    window.PlacarGeoTable.start(snap, { fixed: true, instant: true });
    return true;
  })()`;

  await client.run(startMiniExpr);
  await wait(400);

  assert.equal(await client.run('window.PlacarGeoTable.kind()'), 'mini', 'Kind deve ser mini');
  assert.equal(await client.run("Boolean(document.querySelector('.geo-table-stage.is-mini'))"), true, 'Stage mini montado');
  // Bloco C (2026-11-06): da largura do placar, cabeçalho branco com "AO VIVO", posição na cor da zona, nome inteiro
  // (apertado), saldo, pontos na caixa branca e a faixa no time do jogo.
  const mini = await client.run(`(() => {
    const table = document.querySelector('.geo-mini-table').getBoundingClientRect();
    const rows = [...document.querySelectorAll('.geo-mini-row')];
    const label = rows[1].querySelector('.geo-mini-label');
    return {
      box: [Math.round(table.left), Math.round(table.top), Math.round(table.width)],
      title: document.querySelector('.geo-mini-title').textContent,
      live: (document.querySelector('.geo-mini-live') || {}).textContent,
      pos: rows.map(r => getComputedStyle(r.querySelector('.geo-mini-pos')).backgroundColor),
      names: rows.map(r => r.querySelector('.geo-mini-label').textContent),
      squeezed: label.style.transform.startsWith('scaleX('),
      sg: rows.map(r => r.querySelector('.geo-mini-sg').textContent),
      pts: rows.map(r => r.querySelector('.geo-mini-pts').textContent),
      strips: document.querySelectorAll('.geo-mini-strip').length
    };
  })()`);
  assert.deepEqual(mini.box, [54, 182, 337], 'presa embaixo do placar, da largura dele');
  assert.equal(mini.title, 'LIBERTADORES · GRUPO A');
  assert.equal(mini.live, '● AO VIVO');
  assert.deepEqual(mini.pos, ['rgb(23, 188, 75)', 'rgb(255, 255, 255)'], 'cor da zona; sem zona, branco');
  assert.deepEqual(mini.names, ['FLAMENGO', 'ESTUDIANTES DE LA PLATA'], 'nome inteiro');
  assert.equal(mini.squeezed, true, 'nome comprido apertado, não cortado');
  assert.deepEqual([mini.sg, mini.pts], [['+6', '-2'], ['72', '70']]);
  assert.equal(mini.strips, 1, 'faixa só no time do jogo');
  // Gol muda a ordem com a mini no ar: as linhas trocam de lugar deslizando (sem refazer a entrada).
  const swap = await client.run(`(() => {
    const raw = { competition: 'Libertadores', kind: 'mini', pageTitles: ['Libertadores · Grupo A · AO VIVO'], zones: [],
      pages: [[{ position: 1, name: 'Estudiantes de La Plata', abbr: 'EST', p: 73, sg: 1 }, { position: 2, name: 'Flamengo', abbr: 'FLA', p: 72, sg: 6, teamId: 'team_fla' }]] };
    window.PlacarGeoTable.refresh(window.PlacarGeoTableRules.geoTableSnapshot(raw, { teams: { home: { id: 'team_fla' } } }));
    const rows = [...document.querySelectorAll('.geo-mini-row')];
    return { names: rows.map(r => r.querySelector('.geo-mini-label').textContent), sliding: rows.filter(r => r.getAnimations().length).length };
  })()`);
  assert.deepEqual(swap.names, ['ESTUDIANTES DE LA PLATA', 'FLAMENGO']);
  assert.equal(swap.sliding, 2, 'as duas linhas deslizam');
  if (process.env.GEO_SHOTS) {
    await client.run("document.documentElement.style.background = '#2f6b34'");
    const { data } = await client.cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.GEO_SHOTS, 'codigo-c-mini.png'), Buffer.from(data, 'base64'));
    await client.run("document.documentElement.style.background = ''");
  }

  // Parar mini tabela
  await client.run('window.PlacarGeoTable.stop(false)');
  await wait(100);
  assert.equal(await client.run("Boolean(document.querySelector('.geo-table-stage'))"), false, 'Mini desmontado');

  client.ws.close();
});
