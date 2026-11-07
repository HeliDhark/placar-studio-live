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
const port = 58600 + Math.floor(Math.random() * 300);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-texts-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-texts-perfil-'));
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

const TEAMS = [
  { id: 'team_fla', name: 'Flamengo', abbr: 'FLA', primary: '#e10600', crest: '', placeId: 'world' },
  { id: 'team_sao', name: 'São Paulo', abbr: 'SAO', primary: '#ffffff', crest: '', placeId: 'world' }
];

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
  const games = state.games.items.map(game =>
    game.id === 'game_1'
      ? {
          ...game,
          match: { ...game.match, period: 'SECOND_HALF', competition: 'Brasileirão', round: '30ª Rodada', scoreHome: 2, scoreAway: 1 },
          teams: {
            home: { ...game.teams.home, name: 'Flamengo', abbr: 'FLA', primary: '#e10600', crest: '' },
            away: { ...game.teams.away, name: 'São Paulo', abbr: 'SAO', primary: '#ffffff', crest: '' }
          }
        }
      : game
  );
  await call('/api/patch', {
    catalog: { ...state.catalog, teams: [...state.catalog.teams, ...TEAMS] },
    games: { ...state.games, items: games },
    visuals: { ...state.visuals, items: visuals },
    visual: { scoreboardVisible: true }
  });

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
  await client.cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
  await wait(3000);
  return client;
}

let pageOnce = null;

test('Modelo Geométrico no Chrome: GC de Nome (medidas, Anton, Spartan, 1 a 3 pessoas)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce || (pageOnce = openPage()));

  // 1 Pessoa
  const res1 = await client.run(`(() => {
    PlacarTvTexts.stop(false);
    PlacarTvTexts.start('name', { name: 'Everaldo Marques', line: 'Narrador' }, { instant: true, geo: true });
    const box = document.querySelector('.tvt-box.is-name.is-geo');
    const name = box && box.querySelector('.tvt-name.is-geo');
    const line = box && box.querySelector('.tvt-line.is-geo');
    const foot = name && name.querySelector('.tvt-geo-foot');
    const nr = name && name.getBoundingClientRect();
    const lr = line && line.getBoundingClientRect();
    const nl = name && name.querySelector('.tvt-label');
    const ll = line && line.querySelector('.tvt-label');
    const ns = nl && getComputedStyle(nl);
    const ls = ll && getComputedStyle(ll);
    return {
      hasBox: Boolean(box),
      nameHeight: Math.round(nr ? nr.height : 0),
      nameTop: Math.round(nr ? nr.top : 0),
      nameLeft: Math.round(nr ? nr.left : 0),
      lineHeight: Math.round(lr ? lr.height : 0),
      lineTop: Math.round(lr ? lr.top : 0),
      hasFoot: Boolean(foot),
      nameFont: ns ? ns.fontFamily : '',
      lineFont: ls ? ls.fontFamily : ''
    };
  })()`);

  assert.equal(res1.hasBox, true, 'Deve renderizar .tvt-box.is-name.is-geo');
  assert.equal(res1.nameHeight, 60, 'Nome deve ter altura de 60px');
  assert.equal(res1.nameTop, 880, 'Nome deve estar em top 880px');
  assert.equal(res1.nameLeft, 140, 'Nome deve estar em left 140px');
  assert.equal(res1.lineHeight, 34, 'Linha deve ter altura de 34px');
  assert.equal(res1.lineTop, 940, 'Linha deve estar grudada em top 940px (880 + 60)');
  assert.equal(res1.hasFoot, true, 'Nome deve possuir barra de rodapé (.tvt-geo-foot)');
  assert.ok(res1.nameFont.includes('Anton'), 'Nome deve usar Anton');
  assert.ok(res1.lineFont.includes('Spartan'), 'Linha deve usar Spartan');

  // 2 Pessoas: slots esquerdo e direito
  const res2 = await client.run(`(() => {
    PlacarTvTexts.stop(false);
    PlacarTvTexts.start('name', {
      people: [
        { name: 'Caio Ribeiro', line: 'Comentarista' },
        { name: 'Grafite', line: 'Comentarista' }
      ]
    }, { instant: true, geo: true });
    const groups = Array.from(document.querySelectorAll('.tvt-box.is-name.is-geo .tvt-group'));
    const rects = groups.map(g => {
      const n = g.querySelector('.tvt-name.is-geo');
      const r = n && n.getBoundingClientRect();
      return { slot: g.dataset.position, left: Math.round(r ? r.left : 0), right: Math.round(r ? r.right : 0) };
    });
    return rects;
  })()`);

  assert.equal(res2.length, 2, 'Deve renderizar 2 pessoas');
  assert.equal(res2[0].slot, 'left', 'Primeiro slot deve ser left');
  assert.equal(res2[0].left, 140, 'Primeira pessoa deve começar em left 140px');
  assert.equal(res2[1].slot, 'right', 'Segundo slot deve ser right');
  assert.ok(res2[1].right > 1500, 'Segunda pessoa deve estar alinhada à direita da tela');

  // 3 Pessoas: slots left, center, right
  const res3 = await client.run(`(() => {
    PlacarTvTexts.stop(false);
    PlacarTvTexts.start('name', {
      people: [
        { name: 'Villani', line: 'Narrador' },
        { name: 'Carmona', line: 'Comentarista' },
        { name: 'Pedrinho', line: 'Comentarista' }
      ]
    }, { instant: true, geo: true });
    const groups = Array.from(document.querySelectorAll('.tvt-box.is-name.is-geo .tvt-group'));
    return groups.map(g => g.dataset.position);
  })()`);

  assert.deepEqual(res3, ['left', 'center', 'right'], '3 pessoas devem ocupar left, center e right');
});

test('Modelo Geométrico no Chrome: lower third (tema no bloco preto alto, frase na caixa branca encostada no pé)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce || (pageOnce = openPage()));

  const res = await client.run(`(() => {
    PlacarTvTexts.stop(false);
    PlacarTvTexts.start('text', {
      topic: 'Escalação',
      body: 'Equipe mandante vem com força máxima buscando a liderança isolada.'
    }, { instant: true, geo: true });
    const box = document.querySelector('.tvt-box.is-text.is-geo');
    const topic = box && box.querySelector('.tvt-topic.is-geo');
    const body = box && box.querySelector('.tvt-body.is-geo');
    const tr = topic && topic.getBoundingClientRect();
    const br = body && body.getBoundingClientRect();
    const tl = topic && topic.querySelector('.tvt-label');
    const bl = body && body.querySelector('.tvt-label');
    const ts = tl && getComputedStyle(tl);
    const bs = bl && getComputedStyle(bl);
    const foot = topic && topic.querySelector('.tvt-geo-foot');
    return {
      hasBox: Boolean(box),
      topicHeight: Math.round(tr ? tr.height : 0),
      topicTop: Math.round(tr ? tr.top : 0),
      topicLeft: Math.round(tr ? tr.left : 0),
      topicFontSize: ts ? parseFloat(ts.fontSize) : 0,
      topicColor: ts ? ts.color : '',
      topicBg: topic ? getComputedStyle(topic).backgroundColor : '',
      bodyHeight: Math.round(br ? br.height : 0),
      bodyTop: Math.round(br ? br.top : 0),
      bodyLeft: Math.round(br ? br.left : 0),
      topicWidth: tr ? tr.width : 0,
      bodyFontSize: bs ? parseFloat(bs.fontSize) : 0,
      bodyColor: bs ? bs.color : '',
      bodyBg: body ? getComputedStyle(body).backgroundColor : '',
      hasFoot: Boolean(foot)
    };
  })()`);

  assert.equal(res.hasBox, true, 'Deve renderizar .tvt-box.is-text.is-geo');
  assert.deepEqual([res.topicLeft, res.topicTop, res.topicHeight], [120, 868, 96], 'tema: bloco preto alto');
  assert.equal(res.topicBg, 'rgb(0, 0, 0)');
  assert.equal(res.topicFontSize, 54);
  assert.equal(res.bodyBg, 'rgb(255, 255, 255)', 'frase na caixa branca');
  assert.equal(res.bodyTop + res.bodyHeight, res.topicTop + res.topicHeight, 'a caixa encosta no pé do tema');
  assert.ok(res.bodyHeight === 56 || res.bodyHeight === 92, 'uma ou duas linhas');
  assert.equal(res.bodyLeft, res.topicLeft + Math.round(res.topicWidth || 0) || res.bodyLeft, 'a frase começa onde o tema acaba');
  assert.equal(res.hasFoot, true, 'faixa embaixo do tema');
});

test('Modelo Geométrico no Chrome: GC de entrevista (escudo no quadrado preto, nome encostado, função um degrau abaixo)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce || (pageOnce = openPage()));

  const res = await client.run(`(() => {
    PlacarTvTexts.stop(false);
    PlacarTvTexts.start('interview', {
      name: 'Filipe Luís',
      role: 'Técnico do Flamengo',
      side: 'home'
    }, { instant: true, geo: true, game: { teams: { home: { name: 'Flamengo', abbr: 'FLA', primary: '#e10600', crest: '' } } } });
    const box = document.querySelector('.tvt-box.is-interview.is-geo');
    const crest = box && box.querySelector('.tvt-crest.is-interview.is-geo');
    const name = box && box.querySelector('.tvt-name.is-interview.is-geo');
    const role = box && box.querySelector('.tvt-line.is-interview.is-geo');
    const cr = crest && crest.getBoundingClientRect();
    const nr = name && name.getBoundingClientRect();
    const rr = role && role.getBoundingClientRect();
    const nl = name && name.querySelector('.tvt-label');
    const ns = nl && getComputedStyle(nl);
    const foot = box && box.querySelector('.tvt-geo-crestfoot');
    const bar = foot && foot.querySelector('.tvt-geo-bar');
    return {
      hasBox: Boolean(box),
      crestWidth: Math.round(cr ? cr.width : 0),
      crestHeight: Math.round(cr ? cr.height : 0),
      crestLeft: Math.round(cr ? cr.left : 0),
      crestTop: Math.round(cr ? cr.top : 0),
      nameHeight: Math.round(nr ? nr.height : 0),
      nameTop: Math.round(nr ? nr.top : 0),
      nameLeft: Math.round(nr ? nr.left : 0),
      roleHeight: Math.round(rr ? rr.height : 0),
      roleTop: Math.round(rr ? rr.top : 0),
      nameFont: ns ? ns.fontFamily : '',
      hasFoot: Boolean(foot),
      barBg: bar ? bar.style.background : ''
    };
  })()`);

  assert.equal(res.hasBox, true, 'Deve renderizar .tvt-box.is-interview.is-geo');
  assert.deepEqual([res.crestLeft, res.crestTop, res.crestWidth, res.crestHeight], [120, 858, 108, 108], 'escudo no quadrado preto');
  assert.deepEqual([res.nameLeft, res.nameTop, res.nameHeight], [228, 878, 72], 'nome encostado no escudo');
  assert.deepEqual([res.roleTop, res.roleHeight], [950, 34], 'função um degrau abaixo do nome');
  assert.ok(res.nameFont.includes('Anton'), 'Nome deve usar Anton');
  assert.equal(res.hasFoot, true, 'faixa do time embaixo do escudo');
  assert.ok(res.barBg.includes('#e10600') || res.barBg.includes('225, 6, 0'), 'Barra deve conter a cor primária do time (#e10600)');
});

// Bloco C (mockups aprovados em 2026-11-06). GEO_SHOTS=pasta: salva a foto de cada tela para conferir com o mockup.
async function shot(client, name) {
  if (!process.env.GEO_SHOTS) return;
  await client.run("document.documentElement.style.background = '#2f6b34'");
  const { data } = await client.cdp('Page.captureScreenshot', { format: 'png' });
  await client.run("document.documentElement.style.background = ''");
  fs.writeFileSync(path.join(process.env.GEO_SHOTS, `codigo-c-${name}.png`), Buffer.from(data, 'base64'));
}
const boxOf = selector => `(() => { const n = document.querySelector('${selector}'); if (!n) return null; const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })()`;

test('Modelo Geométrico no Chrome: resultado é o placar grande com escudos, texto na caixa do relógio e título em cima', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce || (pageOnce = openPage()));
  const game = { match: { competition: 'Copa do Brasil', round: 'Oitavas', scoreHome: 2, scoreAway: 1 }, teams: { home: { abbr: 'FLA', primary: '#e10600', crest: '' }, away: { abbr: 'SAO', primary: '#ffffff', crest: '' } } };
  const res = await client.run(`(() => {
    PlacarTvTexts.stop(false);
    PlacarTvTexts.start('result', { body: 'Fim de jogo' }, { instant: true, geo: true, game: ${JSON.stringify(game)} });
    return {
      square: ${boxOf('.tvt-box.is-geo .tg-res-square')},
      nums: [...document.querySelectorAll('.tg-res-num')].map(n => n.textContent),
      abbrs: [...document.querySelectorAll('.tg-res-abbr')].map(n => n.textContent),
      body: ${boxOf('.tvt-box.is-geo .tg-res-body')},
      bodyText: document.querySelector('.tg-res-body').textContent,
      title: document.querySelector('.tg-res-title').textContent,
      crests: document.querySelectorAll('.tg-crest').length,
      oldBands: document.querySelectorAll('.tvt-band').length,
      team: ${boxOf('.tvt-box.is-geo .tg-res-team.is-home')}
    };
  })()`);
  assert.deepEqual(res.square, [325, 850, 168, 101], 'quadro do placar');
  assert.deepEqual(res.nums, ['2', '1']);
  assert.deepEqual(res.abbrs, ['FLA', 'SAO']);
  assert.equal(res.body[1], 951, 'caixa branca encostada embaixo do quadro');
  assert.equal(res.bodyText, 'FIM DE JOGO');
  assert.equal(res.title, 'COPA DO BRASIL · OITAVAS');
  assert.equal(res.crests, 2);
  assert.equal(res.oldBands, 0, 'nada do resultado do Modelo TV');
  // Como no placar: o bloco dos times (com a faixa) fica dentro do quadro, que sobra uns 13 px em cima e embaixo.
  assert.ok(res.square[1] + res.square[3] - (res.team[1] + res.team[3]) >= 12, `quadro passa da base do bloco (${res.team} / ${res.square})`);
  await shot(client, 'resultado');
});

test('Modelo Geométrico no Chrome: público com o número grande, título em cima e PRESENTES no pé', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce || (pageOnce = openPage()));
  const res = await client.run(`(() => {
    PlacarTvTexts.stop(false);
    PlacarTvTexts.start('crowd', { number: '42318' }, { instant: true, geo: true, game: { teams: { home: { primary: '#e10600' } } } });
    return { num: ${boxOf('.tg-crowd-num')}, text: document.querySelector('.tg-crowd-num').textContent, title: ${boxOf('.tg-crowd-title')}, line: ${boxOf('.tg-crowd-line')}, lineText: document.querySelector('.tg-crowd-line').textContent, bar: document.querySelector('.tvt-box.is-geo .tg-strip b').style.background };
  })()`);
  assert.equal(res.text, '42.318');
  assert.deepEqual([res.num[0], res.num[1], res.num[3]], [120, 858, 118]);
  assert.equal(res.title[1] + res.title[3], 858, 'título encostado em cima do número');
  assert.equal(res.line[0], res.num[0] + res.num[2], 'PRESENTES começa onde o número acaba');
  assert.equal(res.line[1] + res.line[3], 976, 'PRESENTES encosta no pé do bloco');
  assert.equal(res.lineText, 'PRESENTES');
  assert.ok(res.bar.includes('225, 6, 0') || res.bar.includes('#e10600'), 'faixa na cor do time da casa');
  await shot(client, 'publico');
});

test('Modelo Geométrico no Chrome: próximo jogo no centro sem X, linha de cima e de baixo centradas', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce || (pageOnce = openPage()));
  const catalog = { teams: [{ id: 'team_fla', name: 'Flamengo', abbr: 'FLA', primary: '#e10600', crest: '' }, { id: 'team_sao', name: 'São Paulo', abbr: 'SAO', primary: '#ffffff', crest: '' }] };
  const res = await client.run(`(() => {
    PlacarTvTexts.stop(false);
    PlacarTvTexts.start('matchup', { homeId: 'team_fla', awayId: 'team_sao', top: 'Próximo jogo · Copa do Brasil', bottomMode: 'free', free: 'Quarta · 21h30', tag: 'Ao vivo aqui' }, { instant: true, geo: true, catalog: ${JSON.stringify(catalog)} });
    return {
      names: [...document.querySelectorAll('.tg-mu-name')].map(n => n.textContent),
      mid: ${boxOf('.tg-mu-mid')},
      top: ${boxOf('.tg-mu-top')},
      bottom: ${boxOf('.tg-mu-bottom')},
      tag: document.querySelector('.tg-mu-tag').textContent,
      text: document.querySelector('.tvt-box.is-geo').textContent
    };
  })()`);
  assert.deepEqual(res.names, ['FLAMENGO', 'SÃO PAULO']);
  assert.equal(res.mid[0] + res.mid[2] / 2, 960, 'linha branca no meio da tela');
  assert.equal(Math.round(res.top[0] + res.top[2] / 2), 960, 'linha de cima centrada');
  assert.equal(res.top[1] + res.top[3], 858);
  assert.equal(res.bottom[1], 970); // embaixo da faixa de cor dos times (958 + 12)
  assert.equal(res.tag, 'AO VIVO AQUI');
  assert.ok(!/ X /.test(res.text), 'sem X');
  await shot(client, 'centro');
});

test('Modelo Geométrico no Chrome: enquete em degraus, a opção da frente branca e as outras cinza', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce || (pageOnce = openPage()));
  const res = await client.run(`(() => {
    PlacarTvTexts.stop(false);
    PlacarTvTexts.start('poll', { question: 'Quem vence o jogo?', options: [{ label: 'Flamengo', value: '46' }, { label: 'Empate', value: '21,5' }, { label: 'São Paulo', value: '32,5' }] }, { instant: true, geo: true });
    const rows = [...document.querySelectorAll('.tg-poll-row')];
    return {
      rows: rows.map(r => { const b = r.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.height)]; }),
      pct: rows.map(r => r.querySelector('.tg-poll-pct').textContent),
      win: rows.map(r => r.classList.contains('is-win')),
      fill: rows.map(r => r.querySelector('.tg-poll-track i').style.width),
      question: ${boxOf('.tg-poll-question')},
      tag: ${boxOf('.tg-poll-tag')}
    };
  })()`);
  assert.deepEqual(res.rows, [[744, 62], [816, 62], [888, 62]], 'última linha encosta em 950');
  assert.deepEqual(res.pct, ['46%', '21,50%', '32,50%'], 'mesmo número do Modelo TV');
  assert.deepEqual(res.win, [true, false, false]);
  assert.deepEqual(res.fill, ['46%', '21.5%', '32.5%']);
  assert.equal(res.question[1] + res.question[3], 724, 'pergunta 20 px acima das linhas');
  assert.equal(res.tag[1] + res.tag[3], res.question[1], 'ENQUETE em cima da pergunta');
  await shot(client, 'enquete');
});

test('Modelo Geométrico no Chrome: resultado (com título digitado) e público pelo painel chegam no desenho novo', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce || (pageOnce = openPage()));
  await client.run('PlacarTvTexts.stop(false)');
  await call('/api/patch', { visual: { resultShow: { id: Date.now(), action: 'show', fixed: true, mode: 'game', body: 'Intervalo', title: 'Final da Copa' } } });
  await wait(1800);
  const result = await client.run("({ title: (document.querySelector('.tg-res-title') || {}).textContent, body: (document.querySelector('.tg-res-body') || {}).textContent, nums: [...document.querySelectorAll('.tg-res-num')].map(n => n.textContent) })");
  assert.deepEqual(result, { title: 'FINAL DA COPA', body: 'INTERVALO', nums: ['2', '1'] });
  await call('/api/patch', { visual: { crowdShow: { id: Date.now(), action: 'show', fixed: true, number: '35000' } } });
  await wait(1800);
  assert.equal(await client.run("(document.querySelector('.tg-crowd-num') || {}).textContent"), '35.000');
  await call('/api/patch', { visual: { crowdShow: { id: Date.now(), action: 'hide' } } });
  await wait(600);
});

test('Modelo Geométrico no Chrome: Acionamento pelo painel via /api/patch', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce || (pageOnce = openPage()));

  // Disparar GC de Nome via patch no painel
  await call('/api/patch', {
    visual: {
      nameShow: { id: Date.now(), action: 'show', name: 'Tite', line: 'Treinador', fixed: true }
    }
  });
  await wait(500);

  const res = await client.run(`(() => {
    const box = document.querySelector('.tvt-box.is-name.is-geo');
    const nameLabel = box && box.querySelector('.tvt-name.is-geo .tvt-label');
    return {
      hasBox: Boolean(box),
      text: nameLabel ? nameLabel.textContent : ''
    };
  })()`);

  assert.equal(res.hasBox, true, 'Deve exibir GC de nome geométrico após chamada do painel');
  assert.equal(res.text, 'TITE', 'Texto do nome deve ser exibido em caixa alta');

  // Retirar GC pelo painel
  await call('/api/patch', {
    visual: {
      nameShow: { id: Date.now() + 1, action: 'hide' }
    }
  });
  await wait(1500);

  const resHide = await client.run(`Boolean(document.querySelector('.tvt-box.is-name.is-geo'))`);
  assert.equal(resHide, false, 'Deve retirar o GC de nome após ação hide');
});
