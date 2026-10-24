'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const port = 46000 + Math.floor(Math.random() * 1000);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-live-test-'));
let child;

function flashscoreRedCardRow(side, minute, player, detail, cardClass = 'redCard-ico') {
  const playerElement = { textContent: player };
  return {
    className: `smv__participantRow smv__${side}Participant`,
    textContent: `${minute}' ${player} ${detail}`,
    parentElement: null,
    getAttribute() { return ''; },
    querySelector(selector) {
      if (/participantName|\/jogador\/|\/player\//i.test(selector)) return playerElement;
      return selector.includes(cardClass) ? {} : null;
    }
  };
}

function flashscoreRedCardFixture(rows) {
  const textElement = textContent => ({ textContent });
  const teamBlock = name => ({
    querySelector(selector) {
      if (selector.includes('participantName')) return textElement(name);
      return null;
    }
  });
  const scoreWrapper = { children: [textElement('0'), textElement('0')], textContent: '0 - 0' };
  const duel = {
    textContent: 'Palmeiras 0 - 0 Cerro Porteño 2º tempo 78:10',
    querySelector(selector) {
      if (selector === '.duelParticipant__home') return teamBlock('Palmeiras');
      if (selector === '.duelParticipant__away') return teamBlock('Cerro Porteño');
      if (selector === '.duelParticipant__score .detailScore__wrapper') return scoreWrapper;
      if (selector.includes('fixedHeaderDuel__detailStatus')) return textElement('2º TEMPO');
      if (selector.includes('.eventTime')) return textElement('78:10');
      return null;
    }
  };
  return {
    title: 'PAL 0-0 CER',
    hidden: false,
    documentElement: {},
    body: { innerText: duel.textContent, textContent: duel.textContent },
    querySelector(selector) {
      if (selector === '.duelParticipant') return duel;
      if (selector.includes('.smv__verticalSections')) return {};
      return null;
    },
    querySelectorAll(selector) {
      if (selector.includes('participantRow')) return rows;
      return [];
    },
    addEventListener() {}
  };
}

function runRedCardReader(relativePath, type, rows) {
  const messages = [];
  const androidPayloads = [];
  const window = {
    addEventListener() {},
    PlacarStudioAndroid: { send(value) { androidPayloads.push(JSON.parse(value)); } }
  };
  const context = {
    document: flashscoreRedCardFixture(rows),
    window,
    location: { href: 'https://www.flashscore.com.br/jogo/futebol/palmeiras/cerro-porteno/?mid=vermelho' },
    chrome: {
      runtime: {
        lastError: null,
        sendMessage(message, callback) {
          messages.push(message);
          if (callback) callback();
        }
      }
    },
    MutationObserver: class { observe() {} },
    setInterval() { return 1; },
    setTimeout() { return 1; },
    clearTimeout() {},
    Date
  };
  vm.runInNewContext(fs.readFileSync(path.join(projectRoot, relativePath), 'utf8'), context);
  if (type === 'windows') return window.PlacarStudioWindowsReader();
  if (type === 'android') return androidPayloads[0];
  return messages[0] && messages[0].payload;
}

async function runTeamPageReader() {
  const image = (alt, src) => ({ alt, src, currentSrc: src, className: 'heading__logo', getAttribute(name) { return name === 'alt' ? alt : ''; } });
  const text = textContent => ({ textContent, className: '', getAttribute() { return ''; } });
  const teamImage = image('Flamengo', 'https://static.flashscore.com/res/image/data/flamengo.png');
  const makeRow = (number, name, playerId, withPhoto = false) => {
    const numberElement = text(String(number));
    const playerImage = withPhoto ? image(name, `https://static.flashscore.com/res/image/data/${playerId}.png`) : null;
    const anchor = {
      textContent: name, href: `https://www.flashscore.com.br/jogador/${name.toLowerCase().replace(/\s+/g, '-')}/${playerId}/`,
      className: 'lineupTable__cell--name',
      getAttribute(attribute) { return attribute === 'href' ? this.href : ''; }
    };
    const row = {
      tagName: 'DIV', textContent: `${number} ${name} 27`, innerText: `${number} ${name} 27`, className: 'lineupTable__row',
      getAttribute() { return ''; },
      querySelector(selector) {
        if (selector.includes('/jogador/') || selector.includes('/player/')) return anchor;
        if (/jersey|number/i.test(selector)) return numberElement;
        return null;
      },
      querySelectorAll(selector) { return selector === 'img' && playerImage ? [playerImage] : []; }
    };
    return { row, anchor };
  };
  const section = (label, rows) => ({
    className: 'lineupTable lineupTable--soccer',
    querySelector(selector) { return /title|sectionHeader|header/i.test(selector) ? text(label) : null; },
    querySelectorAll(selector) { return /lineupTable__row|\btr\b/i.test(selector) ? rows : []; }
  });
  const goalkeeper = makeRow(1, 'Rossi Agustín', 'lWl981UT', true);
  const defender = makeRow(3, 'Léo Ortiz', 'Sx6m4B4C');
  const coach = makeRow('', 'Filipe Luís', 'CoachFla1');
  const sections = [section('Goleiros', [goalkeeper.row]), section('Defensores', [defender.row]), section('Técnico', [coach.row])];
  let totalSelected = false;
  const totalButton = {
    id: 'overall-all', textContent: 'Total', hidden: false,
    classList: { contains(value) { return value === 'filter__filter--selected' && totalSelected; } },
    getAttribute(attribute) { return attribute === 'aria-selected' ? String(totalSelected) : ''; },
    click() { totalSelected = true; totalTable.hidden = false; },
    getClientRects() { return [{}]; }
  };
  const totalTable = {
    id: 'overall-all-table', className: 'squad-table profileTable', hidden: true,
    getClientRects() { return this.hidden ? [] : [{}]; },
    querySelectorAll(selector) { return /lineupTable/i.test(selector) ? sections : []; }
  };
  const countryLink = text('Brasil');
  const document = {
    title: 'Futebol: Flamengo - elenco', body: { innerText: '' },
    querySelector(selector) {
      if (selector.includes('heading__name')) return text('Flamengo');
      if (selector.includes('heading__logo')) return teamImage;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === 'img') return [teamImage];
      if (selector.includes('button#overall-all') || selector.includes('button[role="tab"]')) return [totalButton];
      if (selector.includes('#overall-all-table') || selector.includes('.squad-table.profileTable')) return [totalTable];
      if (selector.includes('breadcrumb a')) return [text('Futebol'), countryLink];
      return [];
    }
  };
  const window = {};
  const context = {
    document, window, location: { href: 'https://www.flashscore.com.br/equipe/flamengo/WjxY29qB/elenco/' },
    URL, Date, setTimeout, clearTimeout,
    getComputedStyle(element) { return { display: element.hidden ? 'none' : 'block', visibility: 'visible' }; }
  };
  vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'windows-feeder/team-reader.js'), 'utf8'), context);
  const firstRead = await window.PlacarStudioTeamReader();
  const secondRead = await window.PlacarStudioTeamReader();
  return { firstRead, secondRead, totalSelected };
}

async function waitForServer() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`${origin}/api/state`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 75));
  }
  throw new Error('Servidor não iniciou para os testes.');
}

async function json(url, options) {
  const response = await fetch(`${origin}${url}`, options);
  assert.equal(response.ok, true, `${url} retornou ${response.status}`);
  return response.json();
}

test.before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', PLACAR_DATA_ROOT: dataRoot },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await waitForServer();
});

test.after(() => {
  if (child && !child.killed) child.kill('SIGTERM');
  fs.rmSync(dataRoot, { recursive: true, force: true });
});

test.beforeEach(async () => {
  await json('/api/reset', { method: 'POST' });
});

test('serve painel, overlay e estado inicial', async () => {
  const [control, overlay, state, remotePanel] = await Promise.all([
    fetch(`${origin}/control.html`),
    fetch(`${origin}/overlay.html`),
    json('/api/state'),
    json('/api/remote-panel/status')
  ]);
  assert.equal(control.status, 200);
  assert.match(control.headers.get('content-type'), /text\/html/);
  assert.equal(overlay.status, 200);
  assert.equal(state.match.period, 'PRE_GAME');
  assert.equal(state.visual.scoreboardVisible, true);
  assert.equal(state.visual.scale, 0.55);
  assert.equal(state.visual.fontSharpness, 'smooth');
  assert.equal(state.version, 15);
  assert.equal(state.catalog.version, 1);
  assert.deepEqual(state.catalog.teams, []);
  assert.equal(state.remote.enabled, false);
  assert.equal(state.windowsFeeder.enabled, false);
  assert.equal(state.windowsFeeder.maxConcurrent, 6);
  assert.deepEqual(state.remote.devices, []);
  assert.equal(remotePanel.phase, 'off');
  assert.equal(remotePanel.active, false);
  assert.equal(state.match.clock.precision, 'seconds');
  assert.equal(state.match.clock.displayMode, 'continuous');
  assert.equal(state.games.items.length, 3);
  assert.equal(state.visuals.activeId, 'visual_1');
  assert.equal(state.visuals.items.length, 2);
  assert.equal(state.visuals.items[0].modules.scoreboard.template, 'standard');
  assert.equal(state.visuals.items[1].modules.scoreboard.template, 'simplified');
  assert.equal(state.visuals.items[0].name, 'Cena 1');
  assert.equal(state.visuals.items[1].name, 'Cena 2');
  assert.equal(state.visuals.items[0].modules.scoreboard.gameId, 'game_1');
  assert.equal(state.visuals.items[1].modules.scoreboard.gameId, 'game_1');
  assert.equal(state.visuals.items[0].modules.lineup.enabled, false);
  assert.equal(state.visuals.items[0].modules.lineup.mode, 'home');
  assert.equal(state.visuals.items[0].modules.lineup.presentation, 'board');
  assert.equal(state.visuals.items[0].modules.lineup.playId, 0);
  assert.equal(state.visuals.items[0].modules.background.enabled, false);
  assert.equal(state.visuals.items[0].modules.background.followScoreboardGame, true);
  assert.equal(state.visuals.items[0].modules.background.gameId, 'game_1');
  assert.equal(state.visuals.items[0].modules.background.showBars, true);
  assert.equal(state.visuals.items[0].modules.background.showChat, true);
  assert.match(state.visuals.items[0].modules.background.chatUrl, /^https:\/\/botrix\.live\/widgets\/chat\//);
  assert.equal(state.penalties.autoEnter, true);
  assert.equal(state.penalties.autoExit, true);
  assert.equal(state.lineups.sync, true);
  assert.equal(state.lineups.home.starters.length, 11);
  assert.equal(state.lineups.away.starters.length, 11);
  assert.equal(state.flashscore.sync.abbreviations, true);
  assert.equal(state.flashscore.sync.competition, false);
  assert.equal(state.flashscore.sync.redCards, true);
  assert.equal(state.penalties.rounds.length, 1);
});

test('overlay contém placares, escalação, background e chat previstos', async () => {
  const html = await (await fetch(`${origin}/overlay.html`)).text();
  assert.match(html, /id="normalScore"/);
  assert.match(html, /id="penaltyScore"/);
  assert.match(html, /id="simplifiedScore"/);
  assert.match(html, /id="simpleHomeRedCards"/);
  assert.match(html, /id="simpleAwayRedCards"/);
  assert.match(html, /id="homeScore"/);
  assert.match(html, /id="awayScore"/);
  assert.match(html, /id="lineupStage"/);
  assert.match(html, /id="lineupPanels"/);
  assert.match(html, /id="backgroundStage"/);
  assert.match(html, /id="backgroundHomeBar"/);
  assert.match(html, /id="backgroundAwayBar"/);
  assert.match(html, /id="backgroundChatFrame"/);
  assert.doesNotMatch(html, /id="renderSurface"/);
  assert.doesNotMatch(html, /officiating|statistics|sponsor/i);
});

test('painel oferece importação assistida do time antes de salvar', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  assert.match(html, /id="catalogTeamImportUrl"/);
  assert.match(html, /id="catalogTeamImportPull"/);
  assert.match(html, /id="catalogTeamImportPreview"/);
  assert.match(html, /Prévia antes de salvar/);
  assert.match(html, /id="startRemotePanel"/);
  assert.match(html, /id="remotePanelUrl"/);
});

test('overlay suaviza somente as fontes e mantém competição, prorrogação e relógio responsivos', async () => {
  const [script, baseCss, slimCss, control] = await Promise.all([
    fetch(`${origin}/js/overlay.js`).then(response => response.text()),
    fetch(`${origin}/css/overlay.css`).then(response => response.text()),
    fetch(`${origin}/css/overlay-slim.css`).then(response => response.text()),
    fetch(`${origin}/control.html`).then(response => response.text())
  ]);
  assert.doesNotMatch(script, /renderSurface|style\.zoom/);
  assert.match(script, /toLocaleUpperCase\('pt-BR'\)/);
  assert.match(script, /EXTRA_FIRST: '1º T PRO'/);
  assert.match(script, /EXTRA_SECOND: '2º T PRO'/);
  assert.match(script, /displayClockSeconds/);
  assert.match(script, /showPeriodLabel/);
  assert.match(baseCss, /--competition-strip-width/);
  assert.match(baseCss, /\.lineup-sequence-panel/);
  assert.match(baseCss, /\.lineup-static-player/);
  assert.match(baseCss, /\.lineup-card-shell/);
  assert.match(baseCss, /\.lineup-identity-backdrop/);
  assert.match(baseCss, /\.lineup-coach-card/);
  assert.match(baseCss, /\.lineup-sequence-intro/);
  assert.match(baseCss, /--lineup-label-width/);
  assert.match(baseCss, /\.lineup-player\[data-row-size="5"\]/);
  assert.match(slimCss, /text-transform:uppercase/);
  assert.match(slimCss, /text-shadow:0 0 \.45px currentColor/);
  assert.match(slimCss, /-webkit-text-stroke:\.15px currentColor/);
  assert.doesNotMatch(slimCss, /\.render-surface/);
  assert.match(control, /data-bind="match\.clock\.displayMode"/);
  assert.match(control, /Corrido — 90 minutos/);
  assert.match(control, /Por tempo — 45 minutos/);
  assert.match(control, /id="waitPenalties"/);
  assert.match(control, /data-period-step="1"/);
  assert.match(control, /data-bind="penalties\.autoEnter"/);
  assert.match(control, /data-bind="penalties\.autoExit"/);
  assert.match(control, /id="waitPenalties"/);
  assert.match(control, /data-page="prepare"/);
  assert.match(control, /id="lineupSourceMode"/);
  assert.match(control, /data-page="library"/);
  assert.match(control, /data-page="scenes"/);
  assert.match(control, /data-page="settings"/);
  assert.match(control, /id="livePenaltyPanel"/);
  assert.match(control, /id="lineupStarterList"/);
  assert.match(control, /id="visualLineupMode"/);
  assert.match(control, /id="visualLineupPresentation"/);
  assert.match(control, /id="playLineupSequence"/);
  assert.match(control, /id="showLineupBoth"/);
  assert.match(control, /id="showLineupStarters"/);
  assert.match(control, /id="showLineupBench"/);
  assert.match(control, /id="visualLineupReplay"/);
  assert.match(control, /id="visualBackgroundEnabled"/);
  assert.match(control, /id="backgroundFollowScoreboardGame"/);
  assert.match(control, /id="backgroundChatUrl"/);
  assert.match(control, /Superior — mandante/);
  assert.match(control, /Inferior — visitante/);
  assert.match(script, /function lineupSequencePanel/);
  assert.match(script, /function lineupListPanel/);
  assert.match(script, /function lineupBackdrop/);
  assert.match(script, /function lineupBoardBody/);
  assert.match(script, /rowSize: group\.length/);
  assert.match(script, /80 \/ \(rowSize \+ \.5\)/);
  assert.match(script, /function startLineupSequence/);
  assert.match(script, /PENALTY_WAIT: 'PENALIDADES'/);
  assert.match(script, /function renderBackgroundModule/);
  assert.match(script, /renderBackgroundTrack\('#backgroundHomeTrack', home\.name/);
  assert.match(script, /renderBackgroundTrack\('#backgroundAwayTrack', away\.name/);
  assert.match(baseCss, /\.background-team-bar\.home\{top:0/);
  assert.match(baseCss, /\.background-team-bar\.away\{bottom:0/);
});

test('mantém visuais independentes e permite rotear placar e escalação por saída', async () => {
  const initial = await json('/api/state');
  const items = initial.visuals.items.map(item => JSON.parse(JSON.stringify(item)));
  items[0].modules.scoreboard.enabled = false;
  items[0].modules.lineup.enabled = true;
  items[0].modules.lineup.mode = 'both';
  items[0].modules.lineup.presentation = 'sequence';
  items[0].modules.lineup.playId = 12345;
  items[1].name = 'Transmissão compacta';
  const state = await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visuals: { activeId: 'visual_2', items } })
  });
  assert.equal(state.visuals.activeId, 'visual_2');
  assert.equal(state.visuals.items[0].modules.scoreboard.enabled, false);
  assert.equal(state.visuals.items[0].modules.lineup.enabled, true);
  assert.equal(state.visuals.items[0].modules.lineup.mode, 'both');
  assert.equal(state.visuals.items[0].modules.lineup.presentation, 'sequence');
  assert.equal(state.visuals.items[0].modules.lineup.playId, 12345);
  assert.equal(state.visuals.items[1].name, 'Transmissão compacta');
  assert.equal(state.visuals.items[1].modules.scoreboard.template, 'simplified');
  const [first, second] = await Promise.all([
    fetch(`${origin}/overlay.html?visual=visual_1`),
    fetch(`${origin}/overlay.html?visual=visual_2`)
  ]);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
});

test('salva e normaliza background e chat de forma independente por visual', async () => {
  const initial = await json('/api/state');
  const items = initial.visuals.items.map(item => JSON.parse(JSON.stringify(item)));
  Object.assign(items[0].modules.background, {
    enabled: true,
    followScoreboardGame: false,
    gameId: 'game_2',
    showBars: true,
    useTeamColors: false,
    homeColor: '#aa0000',
    awayColor: '#0000aa',
    showChat: true,
    chatX: 1200,
    chatY: 500,
    chatWidth: 900,
    chatHeight: 520,
    chatScale: 1.25,
    chatTitle: 'BATE-PAPO'
  });
  items[1].modules.background.enabled = false;
  const state = await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visuals: { items } })
  });
  const first = state.visuals.items[0].modules.background;
  const second = state.visuals.items[1].modules.background;
  assert.equal(first.enabled, true);
  assert.equal(first.followScoreboardGame, false);
  assert.equal(first.gameId, 'game_2');
  assert.equal(first.homeColor, '#aa0000');
  assert.equal(first.awayColor, '#0000aa');
  assert.equal(first.chatWidth, 900);
  assert.equal(first.chatScale, 1.25);
  assert.equal(first.chatTitle, 'BATE-PAPO');
  assert.equal(second.enabled, false);
  assert.equal(second.gameId, 'game_1');
});

test('mantém alimentadores independentes e permite escolher o jogo de cada visual', async () => {
  const firstUrl = 'https://www.flashscore.com.br/jogo/futebol/leao/sparta/?mid=feed-1';
  const secondUrl = 'https://www.flashscore.com.br/jogo/futebol/nijmegen/olympiakos/?mid=feed-2';
  const initial = await json('/api/state');
  initial.games.items[0].flashscore.url = firstUrl;
  initial.games.items[1].flashscore.url = secondUrl;
  initial.visuals.items[0].modules.scoreboard.gameId = 'game_1';
  initial.visuals.items[1].modules.scoreboard.gameId = 'game_2';
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ games: { items: initial.games.items }, visuals: { items: initial.visuals.items } })
  });
  await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: firstUrl, homeName: 'Leão', awayName: 'Sparta Braga', scoreHome: 1, scoreAway: 0 })
  });
  await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: secondUrl, homeName: 'Nijmegen', awayName: 'Olympiakos', scoreHome: 2, scoreAway: 3 })
  });
  const state = await json('/api/state');
  assert.equal(state.games.items[0].teams.home.name, 'Leão');
  assert.equal(state.games.items[0].match.scoreHome, 1);
  assert.equal(state.games.items[1].teams.home.name, 'Nijmegen');
  assert.equal(state.games.items[1].match.scoreAway, 3);
  assert.equal(state.games.items[2].match.scoreHome, 0);
  assert.equal(state.visuals.items[0].modules.scoreboard.gameId, 'game_1');
  assert.equal(state.visuals.items[1].modules.scoreboard.gameId, 'game_2');
  assert.equal(state.match.scoreHome, 1);
});

test('mantém o formato do cronômetro independente em cada jogo', async () => {
  const initial = await json('/api/state');
  const items = initial.games.items.map(item => JSON.parse(JSON.stringify(item)));
  items[0].match.clock.displayMode = 'period';
  items[1].match.clock.displayMode = 'continuous';
  const state = await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ games: { items } })
  });
  assert.equal(state.games.items[0].match.clock.displayMode, 'period');
  assert.equal(state.games.items[1].match.clock.displayMode, 'continuous');
  assert.equal(state.games.items[2].match.clock.displayMode, 'continuous');
});

test('cria e remove jogos dinâmicos preservando IDs e rotas visuais', async () => {
  const initial = await json('/api/state');
  const source = JSON.parse(JSON.stringify(initial.games.items[0]));
  source.id = 'game_final_copa';
  source.name = 'Final da Copa';
  source.match.scoreHome = 4;
  const items = [...initial.games.items, source];
  let state = await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ games: { activeId: source.id, items } })
  });
  assert.equal(state.games.items.length, 4);
  assert.equal(state.games.activeId, 'game_final_copa');
  assert.equal(state.games.items[3].match.scoreHome, 4);

  state.visuals.items[0].modules.scoreboard.gameId = 'game_final_copa';
  state = await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ games: { activeId: 'game_1', items: state.games.items.filter(game => game.id !== 'game_final_copa') }, visuals: { items: state.visuals.items } })
  });
  assert.equal(state.games.items.length, 3);
  assert.equal(state.visuals.items[0].modules.scoreboard.gameId, 'game_1');
});

test('preenche os cinco indicadores de cartão vermelho nas direções corretas', () => {
  const context = {
    window: {},
    Headers: class { set() {} },
    fetch() {},
    FileReader: class {}
  };
  const script = fs.readFileSync(path.join(projectRoot, 'public', 'js', 'common.js'), 'utf8');
  vm.runInNewContext(script, context);
  const { redCardSlots } = context.window.Placar;
  assert.deepEqual(Array.from(redCardSlots('home', 2)), [true, true, false, false, false]);
  assert.deepEqual(Array.from(redCardSlots('away', 2)), [false, false, false, true, true]);
  assert.deepEqual(Array.from(redCardSlots('home', 9)), [true, true, true, true, true]);
  assert.deepEqual(Array.from(redCardSlots('away', 0)), [false, false, false, false, false]);
});

test('migra backup anterior para múltiplos visuais sem perder o posicionamento padrão', async () => {
  const oldState = await json('/api/state');
  oldState.version = 4;
  delete oldState.visuals;
  oldState.visual.x = 812;
  oldState.visual.y = 64;
  oldState.visual.scale = .72;
  const migrated = await json('/api/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(oldState)
  });
  assert.equal(migrated.version, 15);
  assert.equal(migrated.catalog.version, 1);
  assert.equal(migrated.penalties.autoEnter, true);
  assert.equal(migrated.penalties.autoExit, true);
  assert.equal(migrated.lineups.sync, true);
  assert.equal(migrated.visuals.items[0].modules.lineup.enabled, false);
  assert.equal(migrated.visuals.items[0].modules.lineup.presentation, 'board');
  assert.equal(migrated.visuals.items[0].modules.background.enabled, false);
  assert.equal(migrated.visuals.items[0].modules.background.followScoreboardGame, true);
  assert.equal(migrated.visuals.items[0].modules.background.gameId, 'game_1');
  assert.equal(migrated.remote.enabled, false);
  assert.equal(migrated.games.items.length, 3);
  assert.equal(migrated.visuals.items.length, 2);
  assert.equal(migrated.visuals.items[0].modules.scoreboard.x, 812);
  assert.equal(migrated.visuals.items[0].modules.scoreboard.y, 64);
  assert.equal(migrated.visuals.items[0].modules.scoreboard.scale, .72);
  assert.equal(migrated.visuals.items[1].modules.scoreboard.template, 'simplified');
  assert.equal(migrated.match.clock.precision, 'seconds');
  assert.equal(migrated.match.clock.displayMode, 'continuous');
});

test('migra a versão 1.0.24 acrescentando background sem alterar os visuais existentes', async () => {
  const previous = await json('/api/state');
  previous.version = 14;
  previous.visuals.activeId = 'visual_2';
  previous.visuals.items[0].name = 'Principal preservado';
  previous.visuals.items[0].modules.scoreboard.x = 777;
  previous.visuals.items.forEach(visual => { delete visual.modules.background; });
  const migrated = await json('/api/state', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(previous)
  });
  assert.equal(migrated.version, 15);
  assert.equal(migrated.visuals.activeId, 'visual_2');
  assert.equal(migrated.visuals.items[0].name, 'Principal preservado');
  assert.equal(migrated.visuals.items[0].modules.scoreboard.x, 777);
  assert.equal(migrated.visuals.items[0].modules.background.enabled, false);
  assert.equal(migrated.visuals.items[0].modules.background.followScoreboardGame, true);
  assert.equal(migrated.visuals.items[1].modules.background.gameId, 'game_1');
});

test('aplica alterações manuais sem substituir o restante do estado', async () => {
  const state = await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ match: { scoreHome: 2 }, teams: { home: { abbr: 'KAI' } } })
  });
  assert.equal(state.match.scoreHome, 2);
  assert.equal(state.match.scoreAway, 0);
  assert.equal(state.teams.home.abbr, 'KAI');
  assert.equal(state.teams.away.abbr, 'FOR');
});

test('salva e normaliza a hierarquia completa do banco esportivo', async () => {
  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  const catalog = {
    version: 1,
    continents: [{ id: 'south-america', name: 'América do Sul' }],
    organizations: [{ id: 'conmebol', name: 'CONMEBOL', kind: 'confederation', continentId: 'south-america', logo }],
    countries: [{ id: 'brazil', name: 'Brasil', continentId: 'south-america', confederationIds: ['conmebol'] }],
    federations: [{ id: 'cbf', name: 'CBF', countryId: 'brazil', logo }],
    competitions: [{ id: 'libertadores', name: 'Libertadores', logo, organizerType: 'organization', organizerId: 'conmebol', participantType: 'club', participantIds: ['time-a'], guestIds: ['convidado'] }],
    teams: [{ id: 'time-a', type: 'club', name: 'Time A', abbr: 'taa', countryId: 'brazil', federationId: 'cbf', category: 'principal', crest: logo, formation: '4-2-3-1', playerIds: ['jogador-a'], defaultStarterIds: ['jogador-a'], coachIds: ['tecnico-a'], sourceProvider: 'flashscore', sourceUrl: 'https://www.flashscore.com.br/equipe/time-a/TeamA123/elenco/', externalId: 'TeamA123', importedAt: 123456 }],
    players: [{ id: 'jogador-a', name: 'Jogador A', nationalityCountryId: 'brazil', number: '10', position: 'meia', photo: logo, memberships: [{ teamId: 'time-a', number: '8', position: 'midfielder', photo: logo }], sourceProvider: 'flashscore', sourceUrl: 'https://www.flashscore.com.br/jogador/jogador-a/PlayerA1/', externalId: 'PlayerA1', importedAt: 123456 }],
    coaches: [{ id: 'tecnico-a', name: 'Técnico A', nationalityCountryId: 'brazil', photo: logo, teamIds: ['time-a'], sourceProvider: 'flashscore', sourceUrl: 'https://www.flashscore.com.br/jogador/tecnico-a/CoachA1/', externalId: 'CoachA1', importedAt: 123456 }]
  };
  const saved = await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catalog })
  });
  assert.equal(saved.catalog.continents[0].id, 'south-america');
  assert.equal(saved.catalog.organizations[0].kind, 'confederation');
  assert.deepEqual(saved.catalog.countries[0].confederationIds, ['conmebol']);
  assert.equal(saved.catalog.teams[0].abbr, 'TAA');
  assert.equal(saved.catalog.players[0].position, 'MF');
  assert.equal(saved.catalog.players[0].memberships[0].position, 'MF');
  assert.equal(saved.catalog.players[0].memberships[0].photo, logo);
  assert.equal(saved.catalog.teams[0].externalId, 'TeamA123');
  assert.equal(saved.catalog.players[0].externalId, 'PlayerA1');
  assert.equal(saved.catalog.coaches[0].sourceProvider, 'flashscore');
  assert.deepEqual(saved.catalog.competitions[0].guestIds, []);
});

test('tabelas: servidor normaliza formato, classificação e IDs nas plataformas', async () => {
  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  const teams = ['a', 'b', 'c'].map(id => ({ id: 'time-' + id, type: 'club', name: 'Time ' + id.toUpperCase(), abbr: id + id + id, crest: logo }));
  teams[0].sourceProvider = 'flashscore';
  teams[0].externalId = 'FlaX1';
  teams[1].externalIds = { sofascore: '5981', scores365: '1234', outro: 'x' };
  const catalog = {
    version: 1,
    teams,
    competitions: [
      { id: 'velha', name: 'Velha', logo, participantType: 'club', participantIds: ['time-a'] },
      { id: 'liga', name: 'Liga', logo, participantType: 'club', participantIds: ['time-a', 'time-b', 'time-c'], externalIds: { flashscore: 'bra1', sofascore: '325' },
        format: { template: 'brasileirao', points: { win: 3, draw: 1 }, tiebreakers: ['wins', 'xx', 'wins', 'goalDiff'], zones: [{ name: 'Rebaixamento', from: 20, to: 17, color: 'vermelho' }], groups: [{ id: 'g1', name: 'Grupo A' }] },
        standings: { main: [{ teamId: 'time-a', w: -2, d: 1500, l: 1, gf: 3, ga: 2 }, { teamId: 'fantasma', w: 1 }], g1: [{ teamId: 'time-b', w: 1, d: 0, l: 0, gf: 2, ga: 0 }], g9: [{ teamId: 'time-c', w: 1 }] },
        manualOrder: { main: ['time-b', 'fantasma', 'time-a'] } }
    ]
  };
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catalog }) });
  const [old, liga] = saved.catalog.competitions;
  assert.deepEqual(old.format, { template: 'blank', points: { win: 3, draw: 1 }, tiebreakers: [], zones: [], groups: [] });
  assert.deepEqual(old.standings, {});
  assert.deepEqual(old.manualOrder, {});
  assert.deepEqual(old.round, { games: [] });
  assert.deepEqual(old.externalIds, { flashscore: '', sofascore: '', scores365: '' });
  assert.equal(liga.format.template, 'brasileirao');
  assert.deepEqual(liga.format.tiebreakers, ['wins', 'goalDiff']);
  assert.deepEqual(liga.format.zones, [{ name: 'Rebaixamento', from: 17, to: 20, color: '#888888' }]);
  assert.deepEqual(liga.format.groups, [{ id: 'g1', name: 'Grupo A' }]);
  assert.deepEqual(liga.standings.main, [{ teamId: 'time-a', w: 0, d: 999, l: 1, gf: 3, ga: 2 }]);
  assert.deepEqual(liga.standings.g1, [{ teamId: 'time-b', w: 1, d: 0, l: 0, gf: 2, ga: 0 }]);
  assert.equal(liga.standings.g9, undefined, 'grupo removido sai');
  assert.deepEqual(liga.manualOrder.main, ['time-b', 'time-a']);
  assert.deepEqual(liga.externalIds, { flashscore: 'bra1', sofascore: '325', scores365: '' });
  assert.deepEqual(saved.catalog.teams[0].externalIds, { flashscore: 'FlaX1', sofascore: '', scores365: '' });
  assert.deepEqual(saved.catalog.teams[1].externalIds, { flashscore: '', sofascore: '5981', scores365: '1234' });
});

test('copas: servidor normaliza o mata-mata da competição', async () => {
  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  const teams = ['a', 'b', 'c'].map(id => ({ id: 'time-' + id, type: 'club', name: 'Time ' + id, abbr: id + id + id, crest: logo }));
  const catalog = { version: 1, teams, competitions: [
    { id: 'velha', name: 'Velha', logo, participantType: 'club' },
    { id: 'copa', name: 'Copa', logo, participantType: 'club', knockout: {
      enabled: true, startPhase: 'qf', thirdPlace: true, legs: { qf: 2, sf: 7, final: 1 },
      ties: {
        r16: [{ homeId: 'time-a' }],
        qf: [{ id: 'x', homeId: 'time-a', awayId: 'fantasma', leg1: { home: 2, away: 150 }, leg2: { home: 1 }, penalties: { home: -1, away: 3 }, winnerId: 'time-a' }],
        sf: 'lixo'
      } } }
  ] };
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catalog }) });
  const [velha, copa] = saved.catalog.competitions;
  assert.deepEqual(velha.knockout, { enabled: false, startPhase: 'r16', legs: { r64: 1, r32: 1, r16: 2, qf: 2, sf: 2, final: 1, third: 1 }, thirdPlace: false, ties: {} });
  const k = copa.knockout;
  assert.equal(k.startPhase, 'qf');
  assert.equal(k.legs.sf, 2, 'pernas inválidas voltam ao padrão');
  assert.deepEqual(Object.keys(k.ties).sort(), ['final', 'qf', 'sf', 'third'], 'fase fora da lista sai');
  assert.deepEqual(Object.values(k.ties).map(list => list.length).sort(), [1, 1, 2, 4]);
  assert.deepEqual(k.ties.qf[0], { id: 'qf_1', homeId: 'time-a', awayId: '', leg1: { home: 2, away: 99 }, leg2: null, penalties: { home: 0, away: 3 }, winnerId: 'time-a' }, 'time inexistente fica vazio');
  assert.deepEqual(k.ties.sf[1], { id: 'sf_2', homeId: '', awayId: '', leg1: null, leg2: null, penalties: null, winnerId: '' });
});

test('copas: faixa do confronto, agregado da copa e versão 1.0.43', async () => {
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { statShow: { key: 'tie', id: 9, active: true } }, match: { aggregateCupTie: 'qf_1' } }) });
  assert.equal(saved.visual.statShow.key, 'tie');
  assert.equal(saved.match.aggregateCupTie, 'qf_1');
  const html = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const id of ['cupBroadcastInfo', 'cupRecordButton']) assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.ok(html.includes('<option value="tie">Confronto do jogo</option>'));
  assert.ok(!html.includes('?v=1.0.42'));
});

test('copas: pedido da tela da copa normalizado', async () => {
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { cupShow: { id: 5, action: 'show', competitionId: 'copa', kind: 'xx', phase: 'r16', tieIds: ['r16_1', 'r16_1', 'r16_2'], seconds: 999, fixed: 1 } } }) });
  assert.deepEqual(saved.visual.cupShow, { id: 5, action: 'show', competitionId: 'copa', kind: 'bracket', phase: 'r16', tieIds: ['r16_1', 'r16_2'], seconds: 120, fixed: true });
  const html = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const id of ['cupCompetition', 'cupKind', 'cupPhase', 'cupTies', 'cupSeconds', 'cupFixed', 'cupShowButton', 'cupHideButton']) assert.match(html, new RegExp('id="' + id + '"'), id);
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.ok(overlay.includes('js/model3-cup-link.js?v=') && overlay.includes('id="model3CupRoot"'));
});

test('banco: editor do mata-mata na competição', async () => {
  const html = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const id of ['catalogKnockout', 'catalogKnockoutEnabled', 'catalogKnockoutStart', 'catalogKnockoutThird', 'catalogKnockoutLegs', 'catalogKnockoutTabs', 'catalogKnockoutTies']) assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.ok(html.includes('js/knockout.js?v='));
  assert.ok(html.includes('js/catalog-knockout.js?v='));
});

test('banco: editor de formato e classificação na competição e IDs nas plataformas', async () => {
  const html = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const id of ['catalogCompetitionTemplate', 'catalogCompetitionTemplateApply', 'catalogCompetitionPointsWin', 'catalogCompetitionPointsDraw', 'catalogCompetitionTiebreakers', 'catalogCompetitionZones', 'catalogCompetitionGroups', 'catalogStandings', 'catalogStandingsGroup', 'catalogCompetitionIdFlashscore', 'catalogCompetitionIdSofascore', 'catalogCompetitionIdScores365', 'catalogTeamIdFlashscore', 'catalogTeamIdSofascore', 'catalogTeamIdScores365']) assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.ok(html.includes('js/catalog-standings.js'));
});

test('tabelas: pedido da tela normalizado e vaga garantida guardada', async () => {
  const shown = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { tableShow: { id: 5, action: 'x', competitionId: 'liga', groupId: 'g1', kind: 'x', mode: 'x', page: 99, top: 0, teamIds: ['a', 'b'], seconds: 500, fixed: 1 } } }) });
  assert.deepEqual(shown.visual.tableShow, { id: 5, action: 'hide', competitionId: 'liga', groupId: 'g1', kind: 'mini', mode: 'page', page: 10, top: 4, teamIds: ['a', 'b'], seconds: 120, fixed: true, live: false });
  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  const catalog = { version: 1, teams: [{ id: 'time-a', type: 'club', name: 'Time A', abbr: 'TAA', crest: logo }], competitions: [{ id: 'liga', name: 'Liga', logo, participantType: 'club', participantIds: ['time-a'], format: { zones: [{ name: 'G4', from: 1, to: 4, color: '#17bc4b' }] }, standings: { main: [{ teamId: 'time-a', w: 1, guaranteed: 'G4' }] } }] };
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catalog }) });
  assert.equal(saved.catalog.competitions[0].standings.main[0].guaranteed, 'G4');
});

test('tabelas: cartão no Ao vivo e scripts no overlay', async () => {
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const id of ['tableCompetition', 'tableGroup', 'tableMode', 'tablePage', 'tableTop', 'tableTeams', 'tableSeconds', 'tableFixed', 'tableShowButton', 'tableHide']) assert.ok(control.includes('id="' + id + '"'), id);
  assert.ok(control.includes('data-table-kind="full"'));
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.ok(overlay.includes('js/model3-table-link.js'));
});

test('classificação ao vivo: rodada, pedido ao vivo e aviso automático normalizados', async () => {
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: {
    liveRounds: { liga: { games: [{ id: 'j1', homeId: 'a', awayId: 'b', homeScore: 150, awayScore: -1, status: 'x' }, { id: 'j2', homeId: 'a', awayId: 'a' }] } },
    tableShow: { id: 8, action: 'show', live: 1 },
    tableAuto: { enabled: 1, competitionId: 'liga', groupId: '', seconds: 500 }
  } }) });
  assert.deepEqual(saved.visual.liveRounds, { liga: { games: [{ id: 'j1', groupId: 'main', homeId: 'a', awayId: 'b', homeScore: 99, awayScore: 0, status: 'pending' }], closedGameId: '', closedEventIds: [] } });
  assert.equal(saved.visual.tableShow.live, true);
  assert.deepEqual(saved.visual.tableAuto, { enabled: true, competitionId: 'liga', groupId: '', seconds: 60 });
});

test('classificação ao vivo: painel com jogos da rodada, aviso e fechar rodada; rodada guarda o jogo fechado', async () => {
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const id of ['tableLive', 'tableRoundGames', 'tableAddGame', 'tableAuto', 'tableAutoSeconds', 'tableCloseRound']) assert.ok(control.includes('id="' + id + '"'), id);
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { liveRounds: { liga: { games: [], closedGameId: 'game_1' } } } }) });
  assert.equal(saved.visual.liveRounds.liga.closedGameId, 'game_1');
});

test('leitor seleciona Total e extrai identidade, posições, escudo e técnico', async () => {
  const { firstRead, secondRead: team, totalSelected } = await runTeamPageReader();
  assert.equal(firstRead.ready, false);
  assert.match(firstRead.message, /aba Total/i);
  assert.equal(totalSelected, true);
  assert.equal(team.ready, true);
  assert.equal(team.importedFilter, 'total');
  assert.equal(team.name, 'Flamengo');
  assert.equal(team.externalId, 'WjxY29qB');
  assert.equal(team.country, 'Brasil');
  assert.equal(team.players.length, 2);
  assert.deepEqual(Array.from(team.players, player => player.position), ['GK', 'DF']);
  assert.equal(team.players[0].number, '1');
  assert.match(team.crest, /flamengo\.png$/);
  assert.equal(team.coach.name, 'Filipe Luís');
  assert.equal(team.coach.externalId, 'CoachFla1');
});

test('valida o link antes de iniciar o navegador de importação', async () => {
  const invalid = await fetch(`${origin}/api/catalog/flashscore-team-preview`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'https://example.com/equipe/time/codigo/' })
  });
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).message, /link válido/i);
  if (process.platform !== 'win32') {
    const supportedOnlyOnWindows = await fetch(`${origin}/api/catalog/flashscore-team-preview`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'https://www.flashscore.com.br/equipe/palmeiras/hMn9FTbH/' })
    });
    assert.equal(supportedOnlyOnWindows.status, 501);
  }
});

test('trocar o link do Flashscore preserva escalação carregada do banco', async () => {
  const state = await json('/api/state');
  const items = state.games.items;
  items[0].lineups = {
    sourceMode: 'catalog', sync: false, lastUpdate: Date.now(), lastStatus: 'Banco esportivo',
    home: { formation: '4-3-3', coach: 'Técnico salvo', coachId: 'coach_1', catalogTeamId: 'team_1', starters: [{ catalogPlayerId: 'player_1', number: '1', name: 'Atleta salvo', position: 'GK', photo: '' }], bench: [] },
    away: state.games.items[0].lineups.away
  };
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ games: { items } })
  });
  const changed = await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: 'https://www.flashscore.com.br/jogo/futebol/a/b/?mid=catalogo-preservado' } })
  });
  assert.equal(changed.lineups.home.source, 'catalog');
  assert.equal(changed.lineups.home.coach, 'Técnico salvo');
  assert.equal(changed.lineups.home.starters[0].name, 'Atleta salvo');
  assert.equal(changed.lineups.home.starters.length, 11);
});

test('recebe e normaliza dados visíveis do Flashscore', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/kairat/levski/?mid=partida-1';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: selectedUrl } })
  });
  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl,
      homeName: 'Kairat Almaty (KAZ)',
      awayName: 'Levski (BUL)',
      homeCrest: 'https://static.flashscore.com/home.png',
      awayCrest: 'https://static.flashscore.com/away.png',
      competition: 'Liga dos Campeões - Qualificação',
      scoreHome: 0,
      scoreAway: 1,
      period: '2º tempo',
      clock: '63:07',
      additionalTime: 4
    })
  });
  const state = await json('/api/state');
  assert.equal(state.teams.home.name, 'Kairat Almaty (KAZ)');
  assert.equal(state.teams.away.name, 'Levski (BUL)');
  assert.equal(state.teams.home.abbr, 'KA');
  assert.equal(state.match.competition, 'CAMPEONATO');
  assert.equal(state.match.scoreHome, 0);
  assert.equal(state.match.scoreAway, 1);
  assert.equal(state.match.period, 'SECOND_HALF');
  assert.equal(state.match.clock.seconds, 3787);
  assert.equal(state.match.clock.mode, 'countup');
  assert.equal(state.match.clock.running, true);
  assert.equal(state.match.clock.precision, 'seconds');
  assert.equal(state.match.additionalTime, 4);
  assert.ok(state.flashscore.lastUpdate > 0);
});

test('sincroniza escalações e preserva a edição manual do operador', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/casa/fora/?mid=escalacoes';
  const positions = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'];
  const players = prefix => positions.map((position, index) => ({ number: String(index + 1), name: `${prefix} ${index + 1}`, position }));
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: selectedUrl } })
  });
  await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl,
      lineups: {
        home: { formation: '4-2-3-1', coach: 'Treinador Casa', starters: players('Casa'), bench: [{ number: '12', name: 'Reserva Casa' }] },
        away: { formation: '3-5-2', coach: 'Treinador Fora', starters: players('Fora'), bench: [{ number: '20', name: 'Reserva Fora' }] }
      }
    })
  });
  let state = await json('/api/state');
  assert.equal(state.lineups.home.formation, '4-2-3-1');
  assert.equal(state.lineups.away.formation, '3-5-2');
  assert.equal(state.lineups.home.coach, 'Treinador Casa');
  assert.equal(state.lineups.home.starters[0].name, 'Casa 1');
  assert.equal(state.lineups.away.starters[10].name, 'Fora 11');
  assert.equal(state.lineups.home.bench[0].name, 'Reserva Casa');
  assert.ok(state.lineups.lastUpdate > 0);

  const starters = state.lineups.home.starters.map(player => ({ ...player }));
  starters[0].name = 'Goleiro corrigido';
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lineups: { home: { source: 'manual', coach: 'Treinador corrigido', starters } } })
  });
  await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl,
      lineups: { home: { formation: '4-4-2', coach: 'Sobrescrito', starters: players('Novo') } }
    })
  });
  state = await json('/api/state');
  assert.equal(state.lineups.home.source, 'manual');
  assert.equal(state.lineups.home.coach, 'Treinador corrigido');
  assert.equal(state.lineups.home.starters[0].name, 'Goleiro corrigido');
  assert.equal(state.lineups.home.formation, '4-2-3-1');
});

test('mantém o relógio correndo em segundos mesmo quando o Flashscore fornece apenas minutos', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/casa/fora/?mid=minutos';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: selectedUrl } })
  });
  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl,
      period: '2º tempo',
      clock: "63'",
      clockPrecision: 'minutes'
    })
  });
  const state = await json('/api/state');
  assert.equal(state.match.period, 'SECOND_HALF');
  assert.equal(state.match.clock.seconds, 3780);
  assert.equal(state.match.clock.precision, 'seconds');
  assert.equal(state.match.clock.mode, 'countup');
  assert.equal(state.match.clock.running, true);
  assert.ok(state.match.clock.startedAt > 0);
});

test('formata relógio em minutos sem fabricar segundos', () => {
  const context = {
    window: {},
    Headers: class { set() {} },
    fetch() {},
    FileReader: class {}
  };
  const script = fs.readFileSync(path.join(projectRoot, 'public', 'js', 'common.js'), 'utf8');
  vm.runInNewContext(script, context);
  const { formatClock, displayClockSeconds, showPeriodLabel } = context.window.Placar;
  assert.equal(formatClock(3780, { precision: 'minutes' }), "63'");
  assert.equal(formatClock(3787, { precision: 'seconds' }), '63:07');
  const continuous = { seconds: 4050, mode: 'manual', precision: 'seconds', displayMode: 'continuous' };
  const byPeriod = { ...continuous, displayMode: 'period' };
  assert.equal(formatClock(displayClockSeconds('SECOND_HALF', continuous), continuous), '67:30');
  assert.equal(showPeriodLabel('SECOND_HALF', continuous), false);
  assert.equal(formatClock(displayClockSeconds('SECOND_HALF', byPeriod), byPeriod), '22:30');
  assert.equal(showPeriodLabel('SECOND_HALF', byPeriod), true);
  assert.equal(formatClock(displayClockSeconds('EXTRA_FIRST', { ...byPeriod, seconds: 6198 }), byPeriod), '13:18');
  assert.equal(formatClock(displayClockSeconds('EXTRA_SECOND', { ...byPeriod, seconds: 6484 }), byPeriod), '03:04');
  assert.equal(formatClock(displayClockSeconds('SECOND_HALF', { ...byPeriod, seconds: 3780, precision: 'minutes' }), { precision: 'minutes' }), "18'");
  assert.equal(showPeriodLabel('HALF_TIME', continuous), true);
});

test('captura o primeiro jogo e soma o agregado sem inverter os mandos', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/bodo/royale-union/?mid=agregado';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: selectedUrl }, match: { aggregateEnabled: true } })
  });
  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl,
      scoreHome: 2,
      scoreAway: 2,
      aggregateHomeBase: 3,
      aggregateAwayBase: 0,
      aggregateSourceText: 'Resultado do primeiro jogo: 3-0'
    })
  });
  const state = await json('/api/state');
  assert.equal(state.match.aggregateEnabled, true);
  assert.equal(state.match.aggregateHomeBase, 3);
  assert.equal(state.match.aggregateAwayBase, 0);
  assert.equal(state.match.aggregateHomeBase + state.match.scoreHome, 5);
  assert.equal(state.match.aggregateAwayBase + state.match.scoreAway, 2);
});

test('extensão encontra o resultado do primeiro jogo fora do bloco central', () => {
  const messages = [];
  const textElement = textContent => ({ textContent });
  const teamBlock = name => ({
    querySelector(selector) {
      if (selector.includes('participantName')) return textElement(name);
      return null;
    }
  });
  const scoreWrapper = {
    children: [textElement('2'), textElement('2')],
    textContent: '2 - 2'
  };
  const duel = {
    textContent: 'Kairat Almaty 2 - 2 Levski Prorrogação 103:18',
    querySelector(selector) {
      if (selector === '.duelParticipant__home') return teamBlock('Kairat Almaty');
      if (selector === '.duelParticipant__away') return teamBlock('Levski');
      if (selector === '.duelParticipant__score .detailScore__wrapper') return scoreWrapper;
      if (selector.includes('fixedHeaderDuel__detailStatus')) return textElement('PRORROGAÇÃO');
      if (selector.includes('.eventTime')) return textElement('103:18');
      if (selector.includes('winner')) return {};
      return null;
    }
  };
  const incidentRow = (side, cardClass) => ({
    className: `smv__participantRow smv__${side}Participant`,
    getAttribute() { return ''; },
    querySelector(selector) {
      return selector.includes(cardClass) ? {} : null;
    }
  });
  const incidentRows = [
    incidentRow('home', 'redCard-ico'),
    incidentRow('away', 'yellowRedCard-ico'),
    incidentRow('home', 'yellowCard-ico')
  ];
  const lineupPlayer = (side, index) => {
    const parent = { className: `lineup ${side}`, parentElement: null, getAttribute() { return ''; } };
    return {
      className: `lineupPlayer ${index === 0 ? 'goalkeeper' : index < 5 ? 'defender' : index < 8 ? 'midfielder' : 'forward'}`,
      parentElement: parent,
      textContent: `${index + 1} ${side} Player ${index + 1}`,
      getAttribute() { return ''; },
      querySelector(selector) {
        if (selector.includes('playerName')) return textElement(`${side} Player ${index + 1}`);
        if (selector.includes('playerNumber')) return textElement(String(index + 1));
        return null;
      }
    };
  };
  const lineupPlayers = [...Array.from({ length: 11 }, (_, index) => lineupPlayer('home', index)), ...Array.from({ length: 11 }, (_, index) => lineupPlayer('away', index))];
  const formationElement = (side, value) => ({ className: `formation ${side}`, parentElement: null, textContent: value, getAttribute() { return ''; }, querySelector() { return null; } });
  const coachElement = (side, name) => ({ className: `coach ${side}`, parentElement: null, textContent: `Treinador: ${name}`, getAttribute() { return ''; }, querySelector(selector) { return selector.includes('name') ? textElement(name) : null; } });
  const document = {
    title: 'Kairat Almaty 2-2 Levski (PÊN: 1-0)',
    hidden: false,
    documentElement: {},
    body: {
      innerText: 'Kairat Almaty 2 - 2 Levski Resultado do primeiro jogo: 3-3',
      textContent: 'Kairat Almaty 2 - 2 Levski Resultado do primeiro jogo: 3-3'
    },
    querySelector(selector) {
      if (selector === '.duelParticipant') return duel;
      if (selector.includes('.smv__verticalSections')) return {};
      return null;
    },
    querySelectorAll(selector) {
      if (selector.includes('participantRow')) return incidentRows;
      if (selector.includes('lineupPlayer')) return lineupPlayers;
      if (selector.includes('formation')) return [formationElement('home', '4-3-3'), formationElement('away', '4-4-2')];
      if (selector.includes('coach')) return [coachElement('home', 'José Casa'), coachElement('away', 'José Fora')];
      return [];
    },
    addEventListener() {}
  };
  const context = {
    document,
    window: { addEventListener() {} },
    location: { href: 'https://www.flashscore.com.br/jogo/futebol/kairat/levski/?mid=teste' },
    chrome: {
      runtime: {
        lastError: null,
        sendMessage(message, callback) {
          messages.push(message);
          callback();
        }
      }
    },
    MutationObserver: class {
      observe() {}
    },
    setInterval() {},
    setTimeout() { return 1; },
    clearTimeout() {}
  };
  const script = fs.readFileSync(path.join(projectRoot, 'flashscore-extension', 'content.js'), 'utf8');
  vm.runInNewContext(script, context);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].payload.aggregateHomeBase, 3);
  assert.equal(messages[0].payload.aggregateAwayBase, 3);
  assert.equal(messages[0].payload.aggregateSourceText, 'Resultado do primeiro jogo: 3-3');
  assert.equal(messages[0].payload.redCardsHome, 1);
  assert.equal(messages[0].payload.redCardsAway, 1);
  assert.equal(messages[0].payload.clockPrecision, 'seconds');
  assert.equal(messages[0].payload.penaltyShootoutDetected, true);
  assert.equal(messages[0].payload.penaltyShootoutActive, true);
  assert.equal(messages[0].payload.penaltyShootoutFinished, true);
  assert.equal(messages[0].payload.penaltyScoreHome, 1);
  assert.equal(messages[0].payload.penaltyScoreAway, 0);
  assert.equal(messages[0].payload.lineups.home.starters.length, 11);
  assert.equal(messages[0].payload.lineups.away.starters.length, 11);
  assert.equal(messages[0].payload.lineups.home.formation, '4-3-3');
  assert.equal(messages[0].payload.lineups.away.coach, 'José Fora');
});

test('captura a estrutura atual de Formações com mandos, reservas e técnicos corretos', () => {
  const messages = [];
  const textElement = textContent => ({ textContent });
  const teamBlock = name => ({
    querySelector(selector) {
      if (selector.includes('participantName')) return textElement(name);
      return null;
    }
  });
  const scoreWrapper = { children: [textElement('1'), textElement('0')], textContent: '1 - 0' };
  const duel = {
    textContent: 'Boca Juniors 1 - 0 Recoleta Encerrado',
    querySelector(selector) {
      if (selector === '.duelParticipant__home') return teamBlock('Boca Juniors');
      if (selector === '.duelParticipant__away') return teamBlock('Recoleta');
      if (selector === '.duelParticipant__score .detailScore__wrapper') return scoreWrapper;
      if (selector.includes('detailStatus')) return textElement('ENCERRADO');
      return null;
    }
  };
  const playerRow = (number, name) => {
    const nameElement = {
      textContent: name,
      querySelector(selector) {
        if (selector.includes('nameWrapper') || selector.includes('/jogador/') || selector.includes('/player/')) return textElement(name);
        return null;
      }
    };
    return {
      className: 'lf__participantNew',
      parentElement: null,
      textContent: `${number} ${name}`,
      getAttribute() { return ''; },
      querySelector(selector) {
        if (selector === '[data-testid="wcl-lineupsParticipantName"]') return nameElement;
        if (selector.includes('participantNumber') || selector.includes('number_') || selector.includes('number')) return textElement(number);
        return null;
      }
    };
  };
  const side = rows => ({
    className: 'lf__side',
    parentElement: null,
    getAttribute() { return ''; },
    querySelector(selector) {
      if (selector === '[data-testid="wcl-lineupsParticipantName"]') return rows[0] && rows[0].querySelector(selector);
      return null;
    },
    querySelectorAll(selector) {
      return selector.includes('participantNew') ? rows : [];
    }
  });
  const section = (label, homeRows, awayRows) => {
    const sides = [side(homeRows), side(awayRows)];
    return {
      className: 'section',
      parentElement: null,
      getAttribute() { return ''; },
      querySelector(selector) {
        if (selector.includes('headerSection')) return textElement(label);
        return null;
      },
      querySelectorAll(selector) {
        return selector.includes('lf__side') ? sides : [];
      }
    };
  };
  const homeStarters = Array.from({ length: 11 }, (_, index) => playerRow(String(index + 1), `Casa ${index + 1}`));
  const awayStarters = Array.from({ length: 11 }, (_, index) => playerRow(String(index + 20), `Fora ${index + 1}`));
  const homeBench = [playerRow('12', 'Reserva Casa 1'), playerRow('13', 'Reserva Casa 2')];
  const awayBench = [playerRow('31', 'Reserva Fora 1'), playerRow('32', 'Reserva Fora 2')];
  const sections = [
    section('Jogadores substituídos', [], []),
    section('Titulares', homeStarters, awayStarters),
    section('Reservas', homeBench, awayBench),
    section('Técnicos', [playerRow('', 'Técnico Casa')], [playerRow('', 'Técnico Fora')])
  ];
  const formationSpans = [
    { className: 'formation-value', textContent: '4 - 3 - 3', getAttribute() { return ''; } },
    { className: 'lf__formationHeader--label', textContent: 'Formações', getAttribute() { return ''; } },
    { className: 'lf__formationHeader--away', textContent: '4 - 4 - 2', getAttribute() { return ''; } }
  ];
  const formationHeader = {
    querySelector(selector) {
      return selector === '.lf__formationHeader--away' ? formationSpans[2] : null;
    },
    querySelectorAll(selector) {
      return selector === 'span' ? formationSpans : [];
    }
  };
  const lineupRoot = {
    querySelector(selector) {
      return selector === '.lf__formationHeader' ? formationHeader : null;
    },
    querySelectorAll(selector) {
      return selector.includes('.section') ? sections : [];
    }
  };
  const document = {
    title: 'Boca Juniors 1-0 Recoleta',
    hidden: false,
    documentElement: {},
    body: { innerText: '', textContent: '' },
    querySelector(selector) {
      if (selector === '.duelParticipant') return duel;
      if (selector.startsWith('.tabContent__lineups')) return lineupRoot;
      if (selector === '.lf__formationHeader') return formationHeader;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {}
  };
  const context = {
    document,
    window: { addEventListener() {} },
    location: { href: 'https://www.flashscore.com.br/jogo/futebol/boca/recoleta/resumo/equipes/' },
    chrome: { runtime: { lastError: null, sendMessage(message, callback) { messages.push(message); callback(); } } },
    MutationObserver: class { observe() {} },
    setInterval() {},
    setTimeout() { return 1; },
    clearTimeout() {}
  };
  const script = fs.readFileSync(path.join(projectRoot, 'flashscore-extension', 'content.js'), 'utf8');
  vm.runInNewContext(script, context);
  const lineups = messages[0].payload.lineups;
  assert.equal(lineups.home.starters.length, 11);
  assert.equal(lineups.away.starters.length, 11);
  assert.equal(lineups.home.starters[0].name, 'Casa 1');
  assert.equal(lineups.away.starters[0].name, 'Fora 1');
  assert.equal(lineups.home.starters[0].position, 'GK');
  assert.equal(lineups.home.starters[1].position, 'DF');
  assert.equal(lineups.home.starters[5].position, 'MF');
  assert.equal(lineups.home.starters[8].position, 'FW');
  assert.equal(lineups.home.bench.length, 2);
  assert.equal(lineups.away.bench[0].name, 'Reserva Fora 1');
  assert.equal(lineups.home.formation, '4-3-3');
  assert.equal(lineups.away.formation, '4-4-2');
  assert.equal(lineups.home.coach, 'Técnico Casa');
  assert.equal(lineups.away.coach, 'Técnico Fora');
});

test('reconhece a nova guia Formações e tenta novamente se o carregamento falhar', () => {
  let clicks = 0;
  let now = 10_000;
  const tab = {
    textContent: 'Formações',
    getAttribute(name) {
      if (name === 'href') return '/jogo/futebol/casa/fora/resumo/equipes/';
      return '';
    },
    click() { clicks += 1; }
  };
  const document = {
    title: '',
    hidden: true,
    documentElement: {},
    body: { innerText: '', textContent: '' },
    querySelector() { return null; },
    querySelectorAll(selector) { return selector === 'a,button,[role="tab"]' ? [tab] : []; },
    addEventListener() {}
  };
  const callbacks = [];
  const context = {
    document,
    window: { addEventListener() {} },
    location: { href: 'https://www.flashscore.com.br/jogo/futebol/casa/fora/' },
    chrome: { runtime: { lastError: null, sendMessage() {} } },
    MutationObserver: class { observe() {} },
    Date: { now: () => now },
    setInterval(callback) { callbacks.push(callback); },
    setTimeout(callback) { callbacks.push(callback); return callbacks.length; },
    clearTimeout() {}
  };
  const script = fs.readFileSync(path.join(projectRoot, 'flashscore-extension', 'content.js'), 'utf8');
  vm.runInNewContext(script, context);
  callbacks.forEach(callback => callback());
  assert.equal(clicks, 1);
  now += 5001;
  callbacks[0]();
  assert.equal(clicks, 2);
});

test('todos os alimentadores deduplicam a mesma expulsão no Resumo e no Relato', () => {
  const rows = [
    flashscoreRedCardRow('away', 73, 'Andreas Pereira', '(Palmeiras) recebe o cartão vermelho por reclamação'),
    flashscoreRedCardRow('home', 73, 'Andreas Pereira', '(Conduta antidesportiva)')
  ];
  const readers = [
    ['flashscore-extension/content.js', 'extension'],
    ['windows-feeder/reader.js', 'windows'],
    ['android-app/app/src/main/assets/flashscore-reader.js', 'android']
  ];
  for (const [file, type] of readers) {
    const payload = runRedCardReader(file, type, rows);
    assert.ok(payload, `${type} não gerou dados`);
    assert.equal(payload.redCardsHome, 1, `${type} perdeu a expulsão da casa`);
    assert.equal(payload.redCardsAway, 0, `${type} duplicou a expulsão no visitante`);
  }
});

test('todos os alimentadores mantêm expulsões distintas e o segundo amarelo', () => {
  const rows = [
    flashscoreRedCardRow('home', 18, 'Jogador Casa', '(Falta grave)'),
    flashscoreRedCardRow('away', 62, 'Jogador Visitante', '(Segundo amarelo)', 'yellowRedCard-ico')
  ];
  const readers = [
    ['flashscore-extension/content.js', 'extension'],
    ['windows-feeder/reader.js', 'windows'],
    ['android-app/app/src/main/assets/flashscore-reader.js', 'android']
  ];
  for (const [file, type] of readers) {
    const payload = runRedCardReader(file, type, rows);
    assert.equal(payload.redCardsHome, 1, `${type} não contou a expulsão da casa`);
    assert.equal(payload.redCardsAway, 1, `${type} não contou o segundo amarelo do visitante`);
  }
});

test('automatiza expulsões e preserva o preenchimento manual quando a opção é desligada', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/zalgiris/dinamo-zagreb/?mid=vermelhos';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: selectedUrl } })
  });
  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, redCardsHome: 0, redCardsAway: 1 })
  });
  let state = await json('/api/state');
  assert.equal(state.teams.home.redCards, 0);
  assert.equal(state.teams.away.redCards, 1);

  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      flashscore: { sync: { redCards: false } },
      teams: { home: { redCards: 2 }, away: { redCards: 0 } }
    })
  });
  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, redCardsHome: 0, redCardsAway: 3 })
  });
  state = await json('/api/state');
  assert.equal(state.teams.home.redCards, 2);
  assert.equal(state.teams.away.redCards, 0);
});

test('identifica a etapa da prorrogação pelo cronômetro quando o Flashscore usa rótulo genérico', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/casa/fora/?mid=prorrogacao';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: selectedUrl } })
  });
  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, period: 'PRORROGAÇÃO', clock: '103:18' })
  });
  let state = await json('/api/state');
  assert.equal(state.match.period, 'EXTRA_FIRST');
  assert.equal(state.match.clock.seconds, 6198);

  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, period: 'PRORROGAÇÃO', clock: '108:04' })
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'EXTRA_SECOND');
  assert.equal(state.match.clock.seconds, 6484);

  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, period: 'Intervalo', clock: '105:00' })
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'EXTRA_INTERVAL');
});

test('mostra Penalidades antes da primeira cobrança e abre o marcador quando o PÊN sai de 0 a 0', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/apia/sydney/?mid=disputa-penaltis';
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: selectedUrl } })
  });

  await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl, period: 'Após prorrogação', clock: '123:33',
      penaltyShootoutDetected: true, penaltyShootoutActive: false,
      penaltyScoreHome: 0, penaltyScoreAway: 0
    })
  });
  let state = await json('/api/state');
  assert.equal(state.match.period, 'PENALTY_WAIT');
  assert.equal(state.match.clock.seconds, 7413);
  assert.equal(state.flashscore.lastStatus, 'Penalidades · aguardando a primeira cobrança');

  await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl, period: 'Após prorrogação', clock: '123:33',
      penaltyShootoutDetected: true, penaltyShootoutActive: true,
      penaltyScoreHome: 1, penaltyScoreAway: 0
    })
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'PENALTIES');
  assert.equal(state.flashscore.penaltyScoreHome, 1);
  assert.equal(state.flashscore.penaltyScoreAway, 0);
  assert.equal(state.flashscore.lastStatus, 'Pênaltis em andamento · 1 × 0');

  await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl, period: 'Após prorrogação',
      penaltyShootoutDetected: true, penaltyShootoutActive: true,
      penaltyShootoutFinished: true,
      penaltyScoreHome: 5, penaltyScoreAway: 4
    })
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'FINISHED');
  assert.equal(state.flashscore.lastStatus, 'Encerrado após pênaltis · 5 × 4');
});

test('permite comandar manualmente a entrada e a saída do placar de pênaltis', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/casa/fora/?mid=penaltis-manuais';
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      flashscore: { url: selectedUrl },
      penalties: { autoEnter: false, autoExit: false }
    })
  });

  await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl, period: 'Após prorrogação', clock: '123:33',
      penaltyShootoutDetected: true, penaltyShootoutActive: true,
      penaltyScoreHome: 1, penaltyScoreAway: 0
    })
  });
  let state = await json('/api/state');
  assert.equal(state.match.period, 'PRE_GAME');
  assert.equal(state.flashscore.penaltyScoreHome, 1);
  assert.equal(state.flashscore.lastStatus, 'Pênaltis detectados · 1 × 0 · aguardando exibição manual');

  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ match: { period: 'PENALTIES' } })
  });
  await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl, period: 'Após prorrogação',
      penaltyShootoutDetected: true, penaltyShootoutActive: true,
      penaltyShootoutFinished: true,
      penaltyScoreHome: 5, penaltyScoreAway: 4
    })
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'PENALTIES');
  assert.equal(state.flashscore.lastStatus, 'Pênaltis encerrados · 5 × 4 · aguardando comando manual');

  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ match: { period: 'FINISHED' } })
  });
  await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl, period: 'Após prorrogação',
      penaltyShootoutDetected: true, penaltyShootoutActive: true,
      penaltyShootoutFinished: true,
      penaltyScoreHome: 5, penaltyScoreAway: 4
    })
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'FINISHED');

  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ match: { period: 'PENALTIES' }, penalties: { autoExit: true } })
  });
  await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl, period: 'Após prorrogação',
      penaltyShootoutDetected: true, penaltyShootoutActive: true,
      penaltyShootoutFinished: true,
      penaltyScoreHome: 5, penaltyScoreAway: 4
    })
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'FINISHED');
  assert.equal(state.penalties.autoEnter, false);
  assert.equal(state.penalties.autoExit, true);
});

test('ignora qualquer partida diferente do link selecionado', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/casa/fora/?mid=selecionada';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: selectedUrl } })
  });
  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, scoreHome: 1, scoreAway: 0, period: '2º tempo', clock: '56:43' })
  });
  const before = await json('/api/state');
  const ignored = await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: 'https://www.flashscore.com.br/jogo/futebol/outro/jogo/?mid=outra-partida',
      scoreHome: 9,
      scoreAway: 9,
      period: 'Encerrado',
      clock: '90:00'
    })
  });
  const after = await json('/api/state');
  assert.equal(ignored.accepted, false);
  assert.equal(ignored.reason, 'different_match');
  assert.equal(after.match.scoreHome, 1);
  assert.equal(after.match.scoreAway, 0);
  assert.equal(after.match.period, 'SECOND_HALF');
  assert.equal(after.match.clock.seconds, 3403);
  assert.equal(after.flashscore.lastPage, selectedUrl);
  assert.equal(after.flashscore.lastUpdate, before.flashscore.lastUpdate);
});

test('limpa contexto antigo assim que o link selecionado muda', async () => {
  const firstUrl = 'https://www.flashscore.com.br/jogo/futebol/primeira/partida/?mid=primeira';
  const nextUrl = 'https://www.flashscore.com.br/jogo/futebol/nova/partida/?mid=nova';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: firstUrl }, match: { clock: { displayMode: 'period' } }, teams: { home: { redCards: 1 }, away: { redCards: 2 } } })
  });
  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: firstUrl, scoreHome: 2, scoreAway: 1, aggregateHomeBase: 3, aggregateAwayBase: 0, period: '2º tempo', clock: '73:19', additionalTime: 5 })
  });
  const changed = await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: nextUrl } })
  });
  assert.equal(changed.match.scoreHome, 0);
  assert.equal(changed.match.scoreAway, 0);
  assert.equal(changed.match.aggregateHomeBase, 0);
  assert.equal(changed.match.aggregateAwayBase, 0);
  assert.equal(changed.match.period, 'PRE_GAME');
  assert.equal(changed.match.additionalTime, 0);
  assert.equal(changed.match.clock.seconds, 0);
  assert.equal(changed.match.clock.running, false);
  assert.equal(changed.match.clock.displayMode, 'period');
  assert.equal(changed.teams.home.redCards, 0);
  assert.equal(changed.teams.away.redCards, 0);
  assert.equal(changed.flashscore.lastUpdate, 0);
  assert.equal(changed.flashscore.lastPage, '');
});

test('partida ainda não iniciada não herda relógio ou período anteriores', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/boca/recife/?mid=futura';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: selectedUrl } })
  });
  const response = await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl,
      homeName: 'Boca Juniors',
      awayName: 'Recife',
      scoreHome: null,
      scoreAway: null,
      period: '14.08. 20:00',
      clock: '',
      additionalTime: 0
    })
  });
  const state = await json('/api/state');
  assert.equal(response.accepted, true);
  assert.equal(state.teams.home.name, 'Boca Juniors');
  assert.equal(state.teams.away.name, 'Recife');
  assert.equal(state.match.scoreHome, 0);
  assert.equal(state.match.scoreAway, 0);
  assert.equal(state.match.period, 'PRE_GAME');
  assert.equal(state.match.clock.seconds, 0);
  assert.equal(state.match.additionalTime, 0);
});

test('mantém controles manuais quando a automação é pausada', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/casa/fora/?mid=pausada';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      flashscore: { enabled: false, url: selectedUrl },
      match: { scoreHome: 0, scoreAway: 1, period: 'SECOND_HALF' }
    })
  });
  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, scoreHome: 9, scoreAway: 9, period: 'Encerrado' })
  });
  const state = await json('/api/state');
  assert.equal(state.match.scoreHome, 0);
  assert.equal(state.match.scoreAway, 1);
  assert.equal(state.match.period, 'SECOND_HALF');
});

test('salva cobranças e rodada de pênaltis', async () => {
  const rounds = [{ id: 'round_1', name: 'Rodada 1', home: [true, false, true, null, null], away: [true, true, false, null, null] }];
  const state = await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ penalties: { rounds, activeRoundId: 'round_1' }, match: { period: 'PENALTIES' } })
  });
  assert.deepEqual(state.penalties.rounds, rounds);
  assert.equal(state.match.period, 'PENALTIES');
});

test('coordena vários alimentadores invisíveis no mesmo Windows', async () => {
  const firstUrl = 'https://www.flashscore.com.br/jogo/futebol/windows/um/?mid=windows-1';
  const secondUrl = 'https://www.flashscore.com.br/jogo/futebol/windows/dois/?mid=windows-2';
  const initial = await json('/api/state');
  initial.games.items[0].flashscore.url = firstUrl;
  initial.games.items[0].flashscore.feederMode = 'windows';
  initial.games.items[1].flashscore.url = secondUrl;
  initial.games.items[1].flashscore.feederMode = 'windows';
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ windowsFeeder: { enabled: true, maxConcurrent: 8 }, games: { items: initial.games.items } })
  });
  const assignments = await json('/api/windows-feeder/assignments');
  assert.equal(assignments.enabled, true);
  assert.equal(assignments.assignments.length, 2);
  assert.deepEqual(assignments.assignments.map(item => item.gameId), ['game_1', 'game_2']);

  const browser = await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetGameId: 'game_1', url: firstUrl, scoreHome: 9 })
  });
  assert.equal(browser.accepted, false);
  assert.equal(browser.reason, 'standby_feeder');

  const windows = await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceType: 'windows', targetGameId: 'game_1', url: firstUrl, scoreHome: 2, scoreAway: 1 })
  });
  assert.equal(windows.accepted, true);
  await json('/api/windows-feeder/report', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ games: [{ gameId: 'game_1', status: 'feeding', page: firstUrl, message: 'Partida atualizada' }] })
  });
  const status = await json('/api/windows-feeder/status');
  assert.equal(status.games[0].status, 'feeding');
  assert.equal((await json('/api/state')).games.items[0].match.scoreHome, 2);
});

test('localiza o Edge e mantém o gerente Windows independente do número de jogos', () => {
  const { edgeCandidates, findEdgeExecutable, READ_INTERVAL_MS, SYNC_INTERVAL_MS, REPORT_INTERVAL_MS } = require('../windows-feeder/manager');
  const env = { PROGRAMFILES: 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\Teste\\AppData\\Local' };
  const candidates = edgeCandidates(env);
  assert.equal(candidates.length, 6);
  assert.match(candidates[0], /Microsoft[\\/]Edge[\\/]Application[\\/]msedge\.exe$/i);
  assert.equal(findEdgeExecutable(env, candidate => candidate === candidates[1]), candidates[1]);
  assert.ok(READ_INTERVAL_MS < 1000, 'o cronômetro precisa ser lido mais de uma vez por segundo');
  assert.ok(SYNC_INTERVAL_MS >= 2000, 'a lista de jogos não deve ser consultada em cada leitura do cronômetro');
  assert.ok(REPORT_INTERVAL_MS >= 2000, 'o status geral não deve ser enviado em cada leitura do cronômetro');
});

test('autoriza sem senha, alimenta o jogo escolhido e permite revogar o aparelho', async () => {
  const disabled = await fetch(`${origin}/api/remote/request`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: 'android-test-device', name: 'Celular teste', platform: 'Android' })
  });
  assert.equal(disabled.status, 403);

  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/remoto/visitante/?mid=remote-game-2';
  const initial = await json('/api/state');
  initial.games.items[1].flashscore.url = selectedUrl;
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ remote: { enabled: true, name: 'Placar da transmissão' }, games: { items: initial.games.items } })
  });

  const pairing = await json('/api/remote/request', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: 'android-test-device', name: 'Celular teste', platform: 'Android 15' })
  });
  assert.equal(pairing.status, 'pending');
  let devices = await json('/api/remote/devices');
  assert.equal(devices.pending.length, 1);
  assert.equal(devices.pending[0].name, 'Celular teste');

  await json('/api/remote/approve', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pairingId: pairing.pairingId })
  });
  const approved = await json('/api/remote/status', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pairingId: pairing.pairingId })
  });
  assert.equal(approved.status, 'approved');
  assert.ok(approved.token.length >= 40);

  const heartbeat = await json('/api/remote/heartbeat', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${approved.token}` },
    body: JSON.stringify({ targetGameId: 'game_2' })
  });
  assert.equal(heartbeat.ok, true);
  assert.equal(heartbeat.games.length, 3);
  assert.equal(heartbeat.assignment.gameId, 'game_2');
  assert.equal(heartbeat.assignment.url, selectedUrl);
  assert.equal(heartbeat.assignment.active, true);

  const phoneUrl = 'https://www.flashscore.com.br/jogo/futebol/remoto/nova-partida/?mid=remote-phone';
  const linked = await json('/api/remote/link', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${approved.token}` },
    body: JSON.stringify({ targetGameId: 'game_2', url: phoneUrl })
  });
  assert.equal(linked.changed, true);
  assert.equal(linked.assignment.url, phoneUrl);
  assert.ok(linked.assignment.urlRevision > heartbeat.assignment.urlRevision);
  await json('/api/remote/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${approved.token}` },
    body: JSON.stringify({ targetGameId: 'game_2', url: phoneUrl, homeName: 'Remoto FC', awayName: 'Visitante FC', scoreHome: 3, scoreAway: 2 })
  });
  const state = await json('/api/state');
  assert.equal(state.games.items[1].flashscore.url, phoneUrl);
  assert.equal(state.games.items[1].flashscore.urlUpdatedBy, 'device:android-test-device');
  assert.equal(state.games.items[1].teams.home.name, 'Remoto FC');
  assert.equal(state.games.items[1].match.scoreHome, 3);
  assert.equal(state.games.items[0].match.scoreHome, 0);
  devices = await json('/api/remote/devices');
  assert.equal(devices.approved[0].status, 'connected');
  assert.equal(Object.prototype.hasOwnProperty.call(devices.approved[0], 'tokenHash'), false);

  await json('/api/remote/revoke', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: 'android-test-device' })
  });
  const revoked = await fetch(`${origin}/api/remote/heartbeat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${approved.token}` }, body: '{}'
  });
  assert.equal(revoked.status, 401);
});

test('não expõe painel, estado ou overlay pela rede local', async t => {
  let interfaces;
  try { interfaces = os.networkInterfaces(); } catch { return t.skip('Ambiente sem permissão para consultar interfaces de rede.'); }
  const address = Object.values(interfaces).flat().find(entry => entry && entry.family === 'IPv4' && !entry.internal);
  if (!address) return t.skip('Ambiente sem endereço IPv4 de rede.');
  const remoteOrigin = `http://${address.address}:${port}`;
  const [panel, stateResponse, overlay] = await Promise.all([
    fetch(`${remoteOrigin}/control.html`),
    fetch(`${remoteOrigin}/api/state`),
    fetch(`${remoteOrigin}/overlay.html`)
  ]);
  assert.equal(panel.status, 403);
  assert.equal(stateResponse.status, 403);
  assert.equal(overlay.status, 403);
});

const extensionOrigin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

function rawRequest({ method = 'GET', pathname, headers = {}, body = '' }) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path: pathname, method, headers }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: text }));
    });
    request.on('error', reject);
    request.end(body);
  });
}

test('responde à preflight usada pela extensão', async () => {
  const response = await fetch(`${origin}/api/flashscore`, {
    method: 'OPTIONS',
    headers: { Origin: extensionOrigin, 'Access-Control-Request-Method': 'POST' }
  });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), extensionOrigin);
  assert.equal(response.headers.get('access-control-allow-private-network'), 'true');
  assert.match(response.headers.get('access-control-allow-methods'), /POST/);
});

test('extensão alimenta o placar local, mas não altera o restante do estado', async () => {
  const flashscore = await fetch(`${origin}/api/flashscore`, {
    method: 'POST', headers: { Origin: extensionOrigin, 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(flashscore.status, 200);
  assert.equal(flashscore.headers.get('access-control-allow-origin'), extensionOrigin);
  const games = await fetch(`${origin}/api/games`, { headers: { Origin: extensionOrigin } });
  assert.equal(games.status, 200);
  const patch = await fetch(`${origin}/api/patch`, {
    method: 'POST', headers: { Origin: extensionOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ teams: { home: { name: 'EXTENSAO' } } })
  });
  assert.equal(patch.status, 403);
  assert.notEqual((await json('/api/state')).teams.home.name, 'EXTENSAO');
});

test('o próprio painel continua podendo salvar alterações', async () => {
  const response = await fetch(`${origin}/api/patch`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ teams: { home: { name: 'PAINEL' } } })
  });
  assert.equal(response.status, 200);
  assert.equal((await json('/api/state')).teams.home.name, 'PAINEL');
});

test('sites abertos no navegador não conseguem alterar nem ler o placar', async () => {
  const evil = 'https://site-malicioso.example';
  const patch = await fetch(`${origin}/api/patch`, {
    method: 'POST', headers: { Origin: evil, 'Content-Type': 'text/plain' },
    body: JSON.stringify({ teams: { home: { name: 'INVADIDO' } } })
  });
  assert.equal(patch.status, 403);
  assert.equal(patch.headers.get('access-control-allow-origin'), null);
  assert.notEqual((await json('/api/state')).teams.home.name, 'INVADIDO');

  for (const pathname of ['/api/state', '/api/remote-panel/status']) {
    const read = await fetch(`${origin}${pathname}`, { headers: { Origin: evil } });
    assert.equal(read.status, 403, pathname);
    assert.equal(read.headers.get('access-control-allow-origin'), null, pathname);
  }

  const reset = await fetch(`${origin}/api/reset`, { method: 'POST', headers: { Origin: 'null' } });
  assert.equal(reset.status, 403);

  const preflight = await fetch(`${origin}/api/remote-panel/start`, {
    method: 'OPTIONS',
    headers: { Origin: evil, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Private-Network': 'true' }
  });
  assert.equal(preflight.status, 403);
  assert.equal(preflight.headers.get('access-control-allow-origin'), null);
  assert.equal(preflight.headers.get('access-control-allow-private-network'), null);
});

test('bloqueia DNS rebinding verificando o cabeçalho Host', async () => {
  const read = await rawRequest({ pathname: '/api/state', headers: { Host: `site-malicioso.example:${port}` } });
  assert.equal(read.status, 403);
  const patch = await rawRequest({
    method: 'POST', pathname: '/api/patch',
    headers: { Host: `site-malicioso.example:${port}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ teams: { home: { name: 'REBINDING' } } })
  });
  assert.equal(patch.status, 403);
  assert.notEqual((await json('/api/state')).teams.home.name, 'REBINDING');
  const localhost = await rawRequest({ pathname: '/api/state', headers: { Host: `localhost:${port}` } });
  assert.equal(localhost.status, 200);
});

test('rotas dos aparelhos remotos continuam aceitando chamadas de qualquer origem', async () => {
  const response = await fetch(`${origin}/api/remote/heartbeat`, {
    method: 'OPTIONS', headers: { Origin: 'http://192.168.0.50:8080', 'Access-Control-Request-Method': 'POST' }
  });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
});

const jsonPost = (url, body) => json(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('migra campos de fonte e sync por lado sem mudar o comportamento', async () => {
  const state = await json('/api/state');
  const game = state.games.items[0];
  assert.equal(state.visuals.mainId, 'visual_1');
  assert.equal(game.flashscore.sync.additionalTime, true);
  assert.equal(game.flashscore.sync.homeTeam, true);
  assert.equal(game.flashscore.sync.awayTeam, true);
  assert.equal(game.teams.home.source, 'flashscore');
  assert.equal(game.teams.away.source, 'flashscore');
  assert.equal(game.match.competitionSource, 'manual');
});

test('backup 1.0.27 com Banco só na casa vira catalog/manual', async () => {
  const backup = await json('/api/state');
  const game = backup.games.items[0];
  game.flashscore.sync = { ...game.flashscore.sync, teams: false, clock: false };
  delete game.flashscore.sync.homeTeam; delete game.flashscore.sync.awayTeam; delete game.flashscore.sync.additionalTime;
  game.teams.home.catalogTeamId = 'flamengo'; game.teams.away.catalogTeamId = '';
  delete game.teams.home.source; delete game.teams.away.source; delete backup.visuals.mainId;
  backup.visuals.activeId = 'visual_2';
  const restored = await jsonPost('/api/state', backup);
  const migrated = restored.games.items[0];
  assert.equal(migrated.teams.home.source, 'catalog');
  assert.equal(migrated.teams.away.source, 'manual');
  assert.equal(migrated.flashscore.sync.homeTeam, false);
  assert.equal(migrated.flashscore.sync.awayTeam, false);
  assert.equal(migrated.flashscore.sync.additionalTime, false);
  assert.equal(restored.visuals.mainId, 'visual_2');
});

test('mainId inválido ou de cena excluída cai para a primeira cena', async () => {
  const state = await jsonPost('/api/patch', { visuals: { mainId: 'nao_existe' } });
  assert.equal(state.visuals.mainId, state.visuals.items[0].id);
});

async function prepareFlashscoreGame(mid, extra = {}) {
  const url = `https://www.flashscore.com.br/jogo/futebol/casa/fora/?mid=${mid}`;
  await jsonPost('/api/patch', { flashscore: { url } });
  if (Object.keys(extra).length) await jsonPost('/api/patch', extra);
  return reading => jsonPost('/api/flashscore', { url, ...reading });
}

test('casa do Banco e visitante do Flashscore: só o visitante muda de nome', async () => {
  const read = await prepareFlashscoreGame('lados', {
    flashscore: { sync: { homeTeam: false } },
    teams: { home: { name: 'FLAMENGO BANCO', crest: '/banco/fla.png' } }
  });
  await read({ homeName: 'Flamengo', awayName: 'Palmeiras', homeCrest: 'https://x/fla.png', awayCrest: 'https://x/pal.png' });
  const state = await json('/api/state');
  assert.equal(state.teams.home.name, 'FLAMENGO BANCO');
  assert.equal(state.teams.home.crest, '/banco/fla.png');
  assert.equal(state.teams.away.name, 'Palmeiras');
  assert.equal(state.teams.away.crest, 'https://x/pal.png');
});

test('acréscimo manual não é sobrescrito, relógio continua automático', async () => {
  const read = await prepareFlashscoreGame('acrescimo', { flashscore: { sync: { additionalTime: false } }, match: { additionalTime: 5 } });
  await read({ period: '2º tempo', clock: '47:10', additionalTime: 2 });
  const state = await json('/api/state');
  assert.equal(state.match.additionalTime, 5);
  assert.equal(state.match.clock.seconds, 2830);
});

test('valor manual permanece mesmo com leitura logo depois do clique', async () => {
  const read = await prepareFlashscoreGame('manual');
  await jsonPost('/api/patch', { match: { scoreHome: 3 }, flashscore: { sync: { score: false } } });
  await read({ scoreHome: 1, scoreAway: 0 });
  assert.equal((await json('/api/state')).match.scoreHome, 3);
  await jsonPost('/api/patch', { flashscore: { sync: { score: true } } });
  await read({ scoreHome: 1, scoreAway: 0 });
  assert.equal((await json('/api/state')).match.scoreHome, 1);
});

test('uma ou duas leituras sem relógio não zeram o placar; a terceira zera', async () => {
  const read = await prepareFlashscoreGame('pisca');
  await read({ period: '2º tempo', clock: '67:30' });
  await read({});
  await read({});
  let state = await json('/api/state');
  assert.equal(state.match.period, 'SECOND_HALF');
  assert.equal(state.match.clock.seconds, 4050);
  await read({});
  state = await json('/api/state');
  assert.equal(state.match.period, 'PRE_GAME');
  assert.equal(state.match.clock.seconds, 0);
});

test('reset por falta de relógio respeita grupos manuais', async () => {
  const read = await prepareFlashscoreGame('respeita');
  await read({ period: '2º tempo', clock: '67:30' });
  await jsonPost('/api/patch', { flashscore: { sync: { clock: false } }, match: { clock: { seconds: 600, running: false, startedAt: null, mode: 'countup' } } });
  await read({}); await read({}); await read({});
  const state = await json('/api/state');
  assert.equal(state.match.clock.seconds, 600);
  assert.equal(state.match.period, 'PRE_GAME');
});

test('menu do painel tem as cinco áreas na ordem e nomes únicos', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  const targets = [...html.matchAll(/data-page-target="([a-z]+)"/g)].map(match => match[1]);
  assert.deepEqual(targets, ['live', 'prepare', 'scenes', 'library', 'settings']);
  for (const label of ['Ao vivo', 'Preparar jogo', 'Cenas do OBS', 'Banco esportivo', 'Ajustes']) assert.match(html, new RegExp(`>${label}<`));
  assert.doesNotMatch(html, />Partidas</);
  assert.doesNotMatch(html, /Visual 1/);
  assert.match(html, /data-page="prepare"/);
});

function pageSection(html, name) {
  const start = html.indexOf(`data-page="${name}"`);
  assert.ok(start > 0, `seção ${name} não encontrada`);
  const end = html.indexOf('<section class="page', start + 10);
  return html.slice(start, end > 0 ? end : undefined);
}

test('tela Ao vivo tem todos os controles básicos da transmissão', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  const live = pageSection(html, 'live');
  const required = [
    'id="liveGameStatus"', 'id="livePauseAuto"', 'id="showScoreboard"', 'id="hideScoreboard"',
    'data-score="home" data-delta="1"', 'data-score="away" data-delta="-1"',
    'data-red-card="home" data-delta="1"', 'data-red-card="away" data-delta="-1"', 'id="liveHomeRedCards"', 'id="liveAwayRedCards"',
    'id="clockStart"', 'id="clockPause"', 'data-clock-delta="-60"', 'data-clock-delta="-1"', 'data-clock-delta="1"', 'data-clock-delta="60"',
    'id="clockSetValue"', 'id="clockSet"', 'data-period-step="-1"', 'data-period-step="1"',
    'data-added-delta="-1"', 'data-added-delta="1"', 'data-added-set="1"', 'data-added-set="7"', 'id="addedClear"',
    'data-sync-badge="score"', 'data-sync-badge="redCards"', 'data-sync-badge="clock"', 'data-sync-badge="period"', 'data-sync-badge="additionalTime"',
    'id="livePreviewFrame"', 'id="lineupQuickSide"', 'id="lineupTargetScene"',
    'id="playLineupSequence"', 'id="showLineupBoard"', 'id="showLineupBoth"', 'id="showLineupStarters"', 'id="showLineupBench"', 'id="replayLineup"', 'id="hideLineup"',
    'id="livePenaltyPanel"', 'id="otherGamesStrip"'
  ];
  for (const fragment of required) assert.ok(live.includes(fragment), `falta ${fragment} no Ao vivo`);
  assert.doesNotMatch(live, /data-bind="match\.clock\.displayMode"/);
  assert.doesNotMatch(live, /data-bind="match\.clock\.mode"/);
  assert.match(html, /js\/live\.js/);
});

test('nomes padrão antigos de cena viram "Cena N" e nomes personalizados ficam', async () => {
  const backup = await json('/api/state');
  backup.visuals.items[0].name = 'Visual 1';
  backup.visuals.items[1].name = 'Telão do estádio';
  backup.visuals.items.push({ ...backup.visuals.items[0], id: 'visual_3', name: 'Visual 12' });
  const restored = await jsonPost('/api/state', backup);
  assert.deepEqual(restored.visuals.items.map(visual => visual.name), ['Cena 1', 'Telão do estádio', 'Cena 12']);
});

test('Ao vivo tem abas de celular e prévia sob demanda', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  const live = pageSection(html, 'live');
  for (const fragment of ['id="liveMobileTabs"', 'data-live-tab="score"', 'data-live-tab="lineup"', 'data-live-tab="penalties"', 'id="livePreviewToggle"']) {
    assert.ok(live.includes(fragment), `falta ${fragment}`);
  }
  const css = await (await fetch(`${origin}/css/live.css`)).text();
  assert.match(css, /@media \(max-width: ?759px\)/);
});

test('Preparar jogo tem quatro passos com fonte por lado e busca no Banco', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  const prepare = pageSection(html, 'prepare');
  const required = [
    'data-prepare-step="game"', 'data-prepare-step="teams"', 'data-prepare-step="competition"', 'data-prepare-step="lineup"',
    'data-source-side="home"', 'data-source-side="away"', 'data-source-competition',
    'data-source="flashscore"', 'data-source="catalog"', 'data-source="manual"',
    'id="teamSearchHome"', 'id="teamSearchAway"', 'id="competitionSearch"', 'id="teamSuggestHome"', 'id="teamSuggestAway"',
    'data-bind="match.clock.displayMode"', 'data-bind="match.clock.mode"', 'id="lineupSourceMode"', 'id="addGame"'
  ];
  for (const fragment of required) assert.ok(prepare.includes(fragment), `falta ${fragment} em Preparar jogo`);
  for (const removed of ['id="catalogHomeTeam"', 'id="applyCatalogGame"', 'manual-identity-panel']) assert.ok(!html.includes(removed), `${removed} deveria ter saído`);
  assert.match(html, /js\/prepare\.js/);
});

test('Cenas do OBS tem lista com cena principal e aba de pênaltis com as cores', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  const scenes = pageSection(html, 'scenes');
  for (const fragment of ['id="sceneList"', 'id="makeMainScene"', 'data-scene-panel="scoreboard"', 'data-scene-panel="lineup"', 'data-scene-panel="penalties"', 'data-scene-panel="background"',
    'data-visual-field="penaltyX"', 'data-bind="penalties.homeBarColor"', 'data-bind="penalties.awayMiss"', 'id="copyVisualUrl"']) {
    assert.ok(scenes.includes(fragment), `falta ${fragment} em Cenas do OBS`);
  }
  assert.ok(!pageSection(html, 'settings').includes('penalties.homeBarColor'), 'cores dos pênaltis deveriam sair de Ajustes');
  assert.match(html, /js\/scenes\.js/);
});

test('Ajustes: Cloudflare no topo e opções raras em Avançado', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  const settings = pageSection(html, 'settings');
  const order = ['id="startRemotePanel"', 'windows-feeder-card', 'id="exportState"', 'id="settingsAdvanced"'].map(fragment => settings.indexOf(fragment));
  assert.ok(order.every(index => index >= 0), `faltam elementos: ${order}`);
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'ordem errada em Ajustes');
  const advanced = settings.slice(settings.indexOf('id="settingsAdvanced"'));
  for (const fragment of ['data-bind="remote.enabled"', 'id="remotePendingList"', 'id="remoteApprovedList"', 'id="resetState"', 'flashscore-extension']) {
    assert.ok(advanced.includes(fragment), `${fragment} deveria estar em Avançado`);
  }
});

test('link novo volta a receber placar e relógio do Flashscore mesmo após edição manual', async () => {
  const read = await prepareFlashscoreGame('semana1', { flashscore: { sync: { homeTeam: false } }, teams: { home: { name: 'FLAMENGO BANCO' } } });
  await read({ scoreHome: 1, scoreAway: 0, period: '2º tempo', clock: '60:00' });
  await jsonPost('/api/patch', { match: { scoreHome: 3, additionalTime: 4 }, teams: { away: { redCards: 2 } },
    flashscore: { sync: { score: false, clock: false, period: false, redCards: false, additionalTime: false } } });
  const nextUrl = 'https://www.flashscore.com.br/jogo/futebol/casa/fora/?mid=semana2';
  await jsonPost('/api/patch', { flashscore: { url: nextUrl } });
  await jsonPost('/api/flashscore', { url: nextUrl, homeName: 'Outro', awayName: 'Rival', scoreHome: 2, scoreAway: 1, period: '1º tempo', clock: '30:00', additionalTime: 1, redCardsHome: 0, redCardsAway: 1 });
  const state = await json('/api/state');
  assert.equal(state.match.scoreHome, 2);
  assert.equal(state.match.clock.seconds, 1800);
  assert.equal(state.match.period, 'FIRST_HALF');
  assert.equal(state.match.additionalTime, 1);
  assert.equal(state.teams.away.redCards, 1);
  assert.equal(state.teams.home.name, 'FLAMENGO BANCO', 'a escolha de fonte por lado continua valendo');
});

test('mensagens do painel usam "jogo" e "cena", nunca "partida" ou "visual"', async () => {
  const sources = await Promise.all(['/js/control-core.js', '/js/live.js', '/js/prepare.js', '/js/scenes.js'].map(file => fetch(`${origin}${file}`).then(response => response.text())));
  const literals = sources.join('\n').match(/'[^'\n]*'|`[^`\n]*`/g) || [];
  const offending = literals.filter(text => /\bpartidas?\b|\bvisua(l|is)\b/i.test(text) && !/^'(visual|visuals)'$/.test(text) && !/data-|visual[_=.-]|\.visual/.test(text));
  assert.deepEqual(offending, []);
});

test('remover o logo da competição também passa a competição para manual', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  assert.match(html, /data-clear-path="match\.competitionLogo" data-manual-group="competition"/);
});

test('escalação tem fonte por lado: casa do Banco e visitante do Flashscore', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/banco/flash/?mid=fonte-por-lado';
  const positions = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'];
  const players = prefix => positions.map((position, index) => ({ number: String(index + 1), name: `${prefix} ${index + 1}`, position }));
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: selectedUrl } })
  });
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lineups: { home: { source: 'catalog', coach: 'Técnico do Banco', starters: players('Banco') }, away: { source: 'flashscore' } } })
  });
  await json('/api/flashscore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl,
      lineups: {
        home: { formation: '4-4-2', coach: 'Não deve entrar', starters: players('Flash casa') },
        away: { formation: '3-5-2', coach: 'Técnico Fora', starters: players('Flash fora') }
      }
    })
  });
  const state = await json('/api/state');
  assert.equal(state.lineups.home.source, 'catalog');
  assert.equal(state.lineups.away.source, 'flashscore');
  assert.equal(state.lineups.home.coach, 'Técnico do Banco');
  assert.equal(state.lineups.home.starters[0].name, 'Banco 1');
  assert.equal(state.lineups.away.coach, 'Técnico Fora');
  assert.equal(state.lineups.away.starters[0].name, 'Flash fora 1');
  assert.equal(state.lineups.sourceMode, 'mixed');
  assert.equal(state.lineups.sync, true);

  const changed = await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: 'https://www.flashscore.com.br/jogo/futebol/outro/jogo/?mid=fonte-por-lado-2' } })
  });
  assert.equal(changed.lineups.home.starters[0].name, 'Banco 1');
  assert.equal(changed.lineups.away.starters[0].name, '');
  assert.equal(changed.lineups.away.source, 'flashscore');
});

test('escalação antiga sem fonte por lado herda o modo do jogo', async () => {
  const cases = [
    [{ sourceMode: 'catalog', sync: false }, 'catalog'],
    [{ sync: false }, 'manual'],
    [{ sourceMode: 'flashscore', sync: true }, 'flashscore']
  ];
  for (const [legacy, expected] of cases) {
    const state = await json('/api/state');
    const items = state.games.items;
    items[0].lineups = { ...legacy, lastUpdate: 0, lastStatus: '', home: { formation: '4-3-3' }, away: { formation: '4-3-3' } };
    const migrated = await json('/api/patch', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ games: { items } })
    });
    const lineups = migrated.games.items[0].lineups;
    assert.equal(lineups.home.source, expected);
    assert.equal(lineups.away.source, expected);
    assert.equal(lineups.sourceMode, expected);
    assert.equal(lineups.sync, expected === 'flashscore');
  }
});

test('nome no placar: pedido e duração são guardados e limpos', async () => {
  let state = await json('/api/state');
  assert.deepEqual(state.visual.nameReveal, { id: 0, sides: [], locked: false });
  assert.equal(state.visual.nameRevealSeconds, 6);
  state = await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visual: { nameReveal: { id: 123, sides: ['home', 'meio', 'home'], locked: 'sim' }, nameRevealSeconds: 99 } })
  });
  assert.deepEqual(state.visual.nameReveal, { id: 123, sides: ['home'], locked: false });
  assert.equal(state.visual.nameRevealSeconds, 30);
  state = await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visual: { nameReveal: { id: 124, sides: ['home', 'away'], locked: true }, nameRevealSeconds: 4 } })
  });
  assert.deepEqual(state.visual.nameReveal, { id: 124, sides: ['home', 'away'], locked: true });
  assert.equal(state.visual.nameRevealSeconds, 4);
});

test('modelo tv nas cenas: aceito e normalizado', async () => {
  const initial = await json('/api/state');
  const items = initial.visuals.items.map(item => JSON.parse(JSON.stringify(item)));
  Object.assign(items[0].modules.scoreboard, { template: 'tv', openOnEnter: 'sim', scale: 9, x: 'abc', textFont: '../segredo.ttf', numberFont: 'Numeros.otf' });
  items[1].modules.scoreboard.template = 'xyz';
  const state = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visuals: { items } }) });
  const tv = state.visuals.items[0].modules.scoreboard;
  assert.equal(tv.template, 'tv');
  assert.equal(tv.openOnEnter, false);
  assert.equal(tv.scale, 4);
  assert.equal(tv.x, 0);
  assert.equal(tv.textFont, '');
  assert.equal(tv.numberFont, 'Numeros.otf');
  assert.equal(state.visuals.items[1].modules.scoreboard.template, 'standard');
  items[0].modules.scoreboard.template = 'standard';
  items[1].modules.scoreboard.template = 'simplified';
  await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visuals: { items } }) });
});

test('fontes do usuário: lista só fontes e entrega sem sair da pasta', async () => {
  const fonts = path.join(dataRoot, 'fonts');
  assert.ok(fs.existsSync(fonts));
  fs.writeFileSync(path.join(fonts, 'Teste.ttf'), 'fonte');
  fs.writeFileSync(path.join(fonts, 'nota.txt'), 'texto');
  const list = await json('/api/fonts');
  assert.deepEqual(list.fonts, ['Teste.ttf']);
  const ok = await fetch(`${origin}/user-fonts/Teste.ttf`);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'font/ttf');
  assert.equal(await ok.text(), 'fonte');
  for (const bad of ['nota.txt', '..%2Fstate.json', '%2e%2e%2fstate.json', 'Nada.ttf']) {
    assert.equal((await fetch(`${origin}/user-fonts/${bad}`)).status, 404, bad);
  }
});

test('painel oferece o Modelo 3 (TV) com suas opções', async () => {
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  assert.match(control, /<option value="tv">Modelo 3 \(TV\)<\/option>/);
  for (const id of ['visualTvOptions', 'visualTvOpenOnEnter', 'visualTvTextFont', 'visualTvNumberFont']) assert.match(control, new RegExp(`id="${id}"`));
});

test('autor do gol: pedido guardado e limpo', async () => {
  let state = await json('/api/state');
  assert.deepEqual(state.visual.scorerShow, { id: 0, side: 'home', catalogPlayerId: '', number: '', name: '', withGoal: false });
  state = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { scorerShow: { id: 5, side: 'meio', catalogPlayerId: '../x', number: '10123', name: 'A'.repeat(200) } } }) });
  const show = state.visual.scorerShow;
  assert.equal(show.id, 5);
  assert.equal(show.side, 'home');
  assert.ok(show.number.length <= 4);
  assert.ok(show.name.length <= 80);
  assert.match(show.catalogPlayerId, /^[a-z0-9_-]*$/);
  state = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { scorerShow: { id: 6, side: 'away', catalogPlayerId: 'player_10', number: '10', name: 'Arrascaeta' } } }) });
  assert.deepEqual(state.visual.scorerShow, { id: 6, side: 'away', catalogPlayerId: 'player_10', number: '10', name: 'Arrascaeta', withGoal: false });
});

test('painel ao vivo tem a linha do autor do gol', async () => {
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/id="scorerRow"/, /id="scorerPlayer"/, /id="scorerShow"/, /data-scorer-side="home"/, /data-scorer-side="away"/]) assert.match(control, pattern);
});

test('modelo 3 tem fonte do cronômetro separada', async () => {
  const initial = await json('/api/state');
  const items = initial.visuals.items.map(item => JSON.parse(JSON.stringify(item)));
  Object.assign(items[0].modules.scoreboard, { template: 'tv', clockFont: 'Relogio.ttf' });
  let state = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visuals: { items } }) });
  assert.equal(state.visuals.items[0].modules.scoreboard.clockFont, 'Relogio.ttf');
  items[0].modules.scoreboard.clockFont = '../x.ttf';
  state = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visuals: { items } }) });
  assert.equal(state.visuals.items[0].modules.scoreboard.clockFont, '');
  items[0].modules.scoreboard.template = 'standard';
  await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visuals: { items } }) });
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  assert.match(control, /id="visualTvClockFont"/);
});

test('painel oferece a faixinha manual (uniforme) em cada time', async () => {
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/data-strip-color="home" data-strip-index="2"/, /data-strip-third="away"/]) assert.match(control, pattern);
  assert.doesNotMatch(control, /catalogTeamTertiary/);
});

test('módulo de escalação guarda automático e avançar; painel tem os controles', async () => {
  const state = await json('/api/state');
  const items = state.visuals.items.map(item => item.id === 'visual_1'
    ? { ...item, modules: { ...item.modules, lineup: { ...item.modules.lineup, auto: false, advanceId: 123 } } } : item);
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visuals: { ...state.visuals, items } }) });
  const lineup = saved.visuals.items.find(item => item.id === 'visual_1').modules.lineup;
  assert.equal(lineup.auto, false);
  assert.equal(lineup.advanceId, 123);
  const other = saved.visuals.items.find(item => item.id !== 'visual_1').modules.lineup;
  assert.equal(other.auto, true);
  assert.equal(other.advanceId, 0);
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  assert.match(control, /id="advanceLineup"/);
  assert.match(control, /id="lineupAuto"/);
});

test('estatísticas do jogo e pedido de exibição são normalizados', async () => {
  const state = await json('/api/state');
  const items = state.games.items.map((item, index) => index === 0
    ? { ...item, stats: { corners: { home: 1200, away: 3 }, possession: { home: 140, away: -2 }, custom: { name: 'X'.repeat(40), home: 5, away: 'a' } } } : item);
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ games: { ...state.games, items }, visual: { statShow: { key: 'nada', id: 12, seconds: 0, fixed: 'sim', active: true } } }) });
  const stats = saved.games.items[0].stats;
  assert.deepEqual(stats.corners, { home: 999, away: 3 });
  assert.deepEqual(stats.possession, { home: 100, away: 0 });
  assert.equal(stats.custom.name.length, 24);
  assert.equal(stats.custom.away, 0);
  for (const key of ['shots', 'shotsOnTarget', 'fouls', 'offsides', 'yellowCards', 'saves']) assert.deepEqual(stats[key], { home: 0, away: 0 }, key);
  assert.deepEqual(saved.visual.statShow, { key: 'corners', id: 12, seconds: 7, fixed: false, active: true });
});

test('painel tem o cartão de estatísticas', async () => {
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/data-stat-key="corners"/, /data-stat-key="possession"/, /data-stat-key="custom"/, /id="statCustomName"/, /id="statSeconds"/, /id="statFixed"/, /id="statHide"/]) assert.match(control, pattern);
});

test('acréscimo livre: servidor guarda de 0 a 99 e o painel tem o campo', async () => {
  const state = await json('/api/state');
  const items = state.games.items.map((item, index) => index === 0 ? { ...item, match: { ...item.match, additionalTime: 150 } } : item);
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ games: { ...state.games, items } }) });
  assert.equal(saved.games.items[0].match.additionalTime, 99);
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  assert.match(control, /id="liveAddedInput"/);
});

test('pedido de cartão é normalizado', async () => {
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { cardShow: { id: 5, side: 'x', type: 'xx', number: '123456', name: 'Arrascaeta', catalogPlayerId: 'player_1' } } }) });
  assert.deepEqual(saved.visual.cardShow, { id: 5, side: 'home', type: 'yellow', catalogPlayerId: 'player_1', number: '1234', name: 'Arrascaeta' });
  const red = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { cardShow: { id: 6, side: 'away', type: 'secondYellow' } } }) });
  assert.equal(red.visual.cardShow.type, 'secondYellow');
  assert.equal(red.visual.cardShow.side, 'away');
});

test('substituição: servidor normaliza saídas, levas e pedido', async () => {
  const state = await json('/api/state');
  const player = { catalogPlayerId: '', number: '9', name: 'Pedro', position: 'FW', photo: '' };
  const reserve = { catalogPlayerId: 'p27', number: '27', name: 'Bruno Henrique', position: '', photo: '' };
  const items = state.games.items.map((item, index) => index === 0 ? { ...item, lineups: { ...item.lineups, home: { ...item.lineups.home, subbedOff: [player], subLog: [{ pairs: [{ slot: 8, benchIndex: -1, out: player, in: reserve }, { slot: 99, benchIndex: 0, out: player, in: reserve }] }] } } } : item);
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ games: { ...state.games, items } }) });
  const home = saved.games.items[0].lineups.home;
  assert.deepEqual(home.subbedOff.map(item => item.name), ['Pedro']);
  assert.equal(home.subLog.length, 1);
  assert.deepEqual(home.subLog[0].pairs.map(pair => [pair.slot, pair.benchIndex, pair.in.name]), [[8, -1, 'Bruno Henrique']]);
  assert.deepEqual(saved.games.items[0].lineups.away.subbedOff, []);
  const pairs = Array.from({ length: 6 }, (item, index) => ({ outNumber: '123456', outName: 'Sai ' + index, inNumber: String(index), inName: 'Entra ' + index }));
  const shown = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { subShow: { id: 7, side: 'x', pairs } } }) });
  assert.equal(shown.visual.subShow.id, 7);
  assert.equal(shown.visual.subShow.side, 'home');
  assert.equal(shown.visual.subShow.pairs.length, 5);
  assert.deepEqual(shown.visual.subShow.pairs[0], { outNumber: '1234', outName: 'Sai 0', inNumber: '0', inName: 'Entra 0' });
});

test('painel tem a linha de substituição', async () => {
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/id="subRow"/, /data-sub-side="away"/, /id="subPairs"/, /id="subAddPair"/, /id="subShow"/, /id="subUndo"/]) assert.match(control, pattern);
});

test('VAR: servidor normaliza o pedido', async () => {
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { varShow: { id: 9, phase: 'x', side: 'x', kind: 'x', motive: 'M'.repeat(50), decision: 'x', cardType: 'x', number: '123456', name: 'Pulgar' } } }) });
  assert.deepEqual(saved.visual.varShow, { id: 9, phase: 'clear', side: '', kind: 'check', motive: 'M'.repeat(40), decision: 'decisionKept', decisionText: '', cardType: 'yellow', catalogPlayerId: '', number: '1234', name: 'Pulgar' });
  const check = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { varShow: { id: 10, phase: 'decision', side: 'away', kind: 'monitor', decision: 'identity', cardType: 'secondYellow' } } }) });
  assert.equal(check.visual.varShow.phase, 'decision');
  assert.equal(check.visual.varShow.side, 'away');
  assert.equal(check.visual.varShow.kind, 'monitor');
  assert.equal(check.visual.varShow.decision, 'identity');
  assert.equal(check.visual.varShow.cardType, 'secondYellow');
});

test('overlay: placar antigo (HTML) começa escondido — não pisca ao abrir a saída', async () => {
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.match(overlay, /id="scoreStage" class="score-stage is-hidden"/);
});

test('painel tem a linha do VAR', async () => {
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/id="varRow"/, /data-var-side="none"/, /data-var-kind="monitor"/, /data-var-motive="ESCANTEIO"/, /data-var-decision="identity"/, /data-var-decision="cornerCorrected"/, /id="varCardType"/, /id="varClear"/, /id="varPlayer"/]) assert.match(control, pattern);
});

test('apresentação: servidor guarda estádio, cidade e rodada e normaliza o pedido', async () => {
  const state = await json('/api/state');
  const items = state.games.items.map((item, index) => index === 0 ? { ...item, match: { ...item.match, stadium: 'M'.repeat(70), city: 'Rio de Janeiro', round: 'Rodada 12' } } : item);
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ games: { ...state.games, items } }) });
  const match = saved.games.items[0].match;
  assert.equal(match.stadium, 'M'.repeat(60));
  assert.equal(match.city, 'Rio de Janeiro');
  assert.equal(match.round, 'Rodada 12');
  const odd = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { introShow: { id: 3, action: 'x', seconds: 500, fixed: 1 } } }) });
  assert.deepEqual(odd.visual.introShow, { id: 3, action: 'hide', seconds: 120, fixed: true });
  const plain = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { introShow: { id: 4, action: 'show', seconds: 0, fixed: false } } }) });
  assert.deepEqual(plain.visual.introShow, { id: 4, action: 'show', seconds: 8, fixed: false });
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/data-bind="match.round"/, /data-bind="match.stadium"/, /data-bind="match.city"/]) assert.match(control, pattern);
});

test('painel tem o cartão da apresentação dos times', async () => {
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/id="introShow"/, /id="introSeconds"/, /id="introFixed"/, /id="introHide"/]) assert.match(control, pattern);
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.match(overlay, /overlay-model3-intro.js/);
  assert.match(overlay, /model3-intro-link.js/);
});

test('painel do VAR em três blocos, com indicador no ar e botão escolhido destacado', async () => {
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/class="var-block"[^>]*>s*<span class="var-title">1. Lance/, /2. Checagem/, /id="varDecisionBlock"/, /3. Decisão/, /id="varLive"/]) assert.match(control, pattern);
  const css = await fetch(`${origin}/css/live.css`).then(response => response.text());
  assert.match(css, /.scorer-row .chip.is-current{/);
  assert.match(css, /.var-block.is-live{/);
});

test('gol com autor: painel tem o botão e o servidor guarda o pedido', async () => {
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  assert.match(control, /id="scorerGoal"/);
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { scorerShow: { id: 11, side: 'away', name: 'Memphis', number: '10', withGoal: 1 } } }) });
  assert.equal(saved.visual.scorerShow.withGoal, true);
  const plain = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { scorerShow: { id: 12, side: 'away', name: 'Memphis', number: '10', withGoal: false } } }) });
  assert.equal(plain.visual.scorerShow.withGoal, false);
});

test('soma dos placares: servidor aceita o pedido e o painel tem a linha', async () => {
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { statShow: { key: 'aggregate', id: 21, seconds: 7, fixed: false, active: true } } }) });
  assert.equal(saved.visual.statShow.key, 'aggregate');
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  assert.match(control, /data-stat-key="aggregate"/);
});

test('painel tem a linha de cartão', async () => {
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/id="cardPlayer"/, /data-card-side="home"/, /data-card-type="yellow"/, /data-card-type="red"/, /data-card-type="secondYellow"/]) assert.match(control, pattern);
});

test('relógio e acréscimos: reconhece 45+X, 90+X:SS e mantém os segundos correndo sem resetar para PRÉ-JOGO', async () => {
  const selectedUrl = 'https://www.flashscore.com.br/jogo/futebol/leverkusen/freiburg/?mid=acrescimos';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: selectedUrl }, match: { additionalTime: 5 } })
  });

  // 1) Leitura em minutos ("88'"): inicia countup e preserva a segunda leitura no mesmo minuto sem zerar startedAt.
  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, period: '2º Tempo', clock: "88'", clockPrecision: 'minutes', additionalTime: 0 })
  });
  const first = await json('/api/state');
  assert.equal(first.match.period, 'SECOND_HALF');
  assert.equal(first.match.clock.seconds, 88 * 60);
  assert.equal(first.match.clock.running, true);
  assert.equal(first.match.clock.mode, 'countup');
  assert.equal(first.match.clock.precision, 'seconds');
  assert.equal(first.match.additionalTime, 5, 'não apaga a placa manual de acréscimo quando o leitor envia 0');

  const backdated = first.match.clock.startedAt - 12000;
  const games = first.games.items.map((item, idx) => idx === 0
    ? { ...item, match: { ...item.match, clock: { ...item.match.clock, startedAt: backdated } } }
    : item);
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ games: { ...first.games, items: games } })
  });

  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, period: '2º Tempo', clock: "88'", clockPrecision: 'minutes' })
  });
  const sameMinute = await json('/api/state');
  assert.equal(sameMinute.match.clock.startedAt, backdated, 'mantém startedAt quando o minuto ainda é 88');

  // 2) Acréscimos ("90+3'" e "90+3:18") mesmo sem texto explícito de período após 4 leituras seguidas:
  for (const reading of ["90+1'", "90+2'", "90+3'", '90+3:18']) {
    await json('/api/flashscore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: selectedUrl, period: '', status: 'LEV 2-1 FRE', clock: reading })
    });
  }
  const stoppage = await json('/api/state');
  assert.equal(stoppage.match.period, 'SECOND_HALF');
  assert.equal(stoppage.match.clock.seconds, 93 * 60 + 18);
  assert.equal(stoppage.match.clock.running, true);

  // 3) Encerrado: para o relógio e limpa o acréscimo
  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, period: 'Encerrado', clock: '' })
  });
  const finished = await json('/api/state');
  assert.equal(finished.match.period, 'FINISHED');
  assert.equal(finished.match.clock.running, false);
});

test('alimentadores combinam .eventTime e .addedTime nos acréscimos com segundos', () => {
  const fixture = () => {
    const textElement = textContent => ({ textContent });
    const teamBlock = name => ({
      querySelector(selector) {
        return selector.includes('participantName') ? textElement(name) : null;
      }
    });
    const scoreWrapper = { children: [textElement('2'), textElement('1')], textContent: '2 - 1' };
    const duel = {
      textContent: 'Leverkusen 2 - 1 Freiburg 2º Tempo 90:00 +3:15',
      querySelector(selector) {
        if (selector === '.duelParticipant__home') return teamBlock('Leverkusen');
        if (selector === '.duelParticipant__away') return teamBlock('Freiburg');
        if (selector === '.duelParticipant__score .detailScore__wrapper') return scoreWrapper;
        if (selector.includes('fixedHeaderDuel__detailStatus')) return textElement('2º Tempo');
        if (selector.includes('.eventTime')) return textElement('90:00');
        if (selector.includes('.addedTime')) return textElement('+3:15');
        return null;
      }
    };
    return {
      title: 'LEV 2-1 FRE',
      hidden: false,
      documentElement: {},
      body: { innerText: duel.textContent, textContent: duel.textContent },
      querySelector(selector) {
        if (selector === '.duelParticipant') return duel;
        return null;
      },
      querySelectorAll() { return []; },
      addEventListener() {}
    };
  };
  for (const [file, type] of [
    ['flashscore-extension/content.js', 'extension'],
    ['windows-feeder/reader.js', 'windows'],
    ['android-app/app/src/main/assets/flashscore-reader.js', 'android']
  ]) {
    const messages = [];
    const androidPayloads = [];
    const window = { addEventListener() {}, PlacarStudioAndroid: { send(v) { androidPayloads.push(JSON.parse(v)); } } };
    const context = {
      document: fixture(), window,
      location: { href: 'https://www.flashscore.com.br/jogo/futebol/freiburg-fiEQZ7C7/leverkusen-4jcj2zMd/?mid=r7ZNv3no' },
      chrome: { runtime: { lastError: null, sendMessage(m, cb) { messages.push(m); if (cb) cb(); } } },
      MutationObserver: class { observe() {} },
      setInterval() { return 1; }, setTimeout() { return 1; }, clearTimeout() {}, Date
    };
    vm.runInNewContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context);
    const payload = type === 'windows' ? window.PlacarStudioWindowsReader() : type === 'android' ? androidPayloads[0] : messages[0].payload;
    assert.equal(payload.clock, '90:00+3:15', `${type} não combinou eventTime + addedTime`);
    assert.equal(payload.clockPrecision, 'seconds', `${type} não marcou precisão de segundos`);
  }
});

test('alimentadores leem placa de acréscimo (+9) sem somar minutos ao relógio base (90:00)', async () => {
  const textElement = textContent => ({ textContent });
  const teamBlock = name => ({
    querySelector(selector) {
      if (selector.includes('participantName')) return textElement(name);
      return null;
    }
  });
  const fixture = () => {
    const scoreWrapper = { children: [textElement('1'), textElement('0')], textContent: '1 - 0' };
    const duel = {
      textContent: 'Fluminense 1 - 0 Santos 2º Tempo 90:00 +9',
      querySelector(selector) {
        if (selector === '.duelParticipant__home') return teamBlock('Fluminense');
        if (selector === '.duelParticipant__away') return teamBlock('Santos');
        if (selector === '.duelParticipant__score .detailScore__wrapper') return scoreWrapper;
        if (selector.includes('fixedHeaderDuel__detailStatus')) return textElement('2º Tempo');
        if (selector.includes('.eventTime')) return textElement('90:00');
        if (selector.includes('.addedTime')) return textElement('+9');
        return null;
      }
    };
    return {
      title: 'FLU 1-0 SAN',
      hidden: false,
      documentElement: {},
      body: { innerText: duel.textContent, textContent: duel.textContent },
      querySelector(selector) {
        if (selector === '.duelParticipant') return duel;
        return null;
      },
      querySelectorAll() { return []; },
      addEventListener() {}
    };
  };
  for (const [file, type] of [
    ['flashscore-extension/content.js', 'extension'],
    ['windows-feeder/reader.js', 'windows'],
    ['android-app/app/src/main/assets/flashscore-reader.js', 'android']
  ]) {
    const messages = [];
    const androidPayloads = [];
    const window = { addEventListener() {}, PlacarStudioAndroid: { send(v) { androidPayloads.push(JSON.parse(v)); } } };
    const context = {
      document: fixture(), window,
      location: { href: 'https://www.flashscore.com.br/jogo/futebol/fluminense/santos/?mid=flu-san' },
      chrome: { runtime: { lastError: null, sendMessage(m, cb) { messages.push(m); if (cb) cb(); } } },
      MutationObserver: class { observe() {} },
      setInterval() { return 1; }, setTimeout() { return 1; }, clearTimeout() {}, Date
    };
    vm.runInNewContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context);
    const payload = type === 'windows' ? window.PlacarStudioWindowsReader() : type === 'android' ? androidPayloads[0] : messages[0].payload;
    assert.equal(payload.clock, '90:00', `${type} não deve concatenar placa de acréscimo sem segundos ao relógio`);
    assert.equal(payload.additionalTime, 9, `${type} deve extrair 9 minutos de acréscimo`);
  }

  const matchUrl = 'https://www.flashscore.com.br/jogo/futebol/fluminense/santos/?mid=flu-san';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flashscore: { url: matchUrl } })
  });
  await json('/api/flashscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: matchUrl,
      period: '2º Tempo',
      clock: '90:00',
      clockPrecision: 'seconds',
      additionalTime: 9,
      scoreHome: 1,
      scoreAway: 0
    })
  });
  const state = await json('/api/state');
  assert.equal(state.match.additionalTime, 9);
  assert.equal(state.match.clock.seconds, 5400);
});

test('alimentadores leem o novo layout wcl-* de Formações (com substituídos e IDs) e voltam para a aba Resumo mantendo o cache', () => {
  const textElement = textContent => ({ textContent });
  const teamBlock = (name, slug, id) => ({
    querySelector(selector) {
      if (selector.includes('participantName')) return textElement(name);
      if (selector.includes('/equipe/') || selector.includes('/team/')) {
        return { href: `/equipe/${slug}/${id}/`, getAttribute(attr) { return attr === 'href' ? this.href : ''; } };
      }
      return null;
    }
  });
  const scoreWrapper = { children: [textElement('2'), textElement('1')], textContent: '2 - 1' };
  const duel = {
    textContent: 'Leverkusen 2 - 1 Freiburg 2º Tempo 88:32',
    querySelector(selector) {
      if (selector === '.duelParticipant__home') return teamBlock('Leverkusen', 'leverkusen', '4jcj2zMd');
      if (selector === '.duelParticipant__away') return teamBlock('Freiburg', 'freiburg', 'fiEQZ7C7');
      if (selector === '.duelParticipant__score .detailScore__wrapper') return scoreWrapper;
      if (selector.includes('fixedHeaderDuel__detailStatus')) return textElement('2º Tempo');
      if (selector.includes('.eventTime')) return textElement('88:32');
      return null;
    }
  };
  const makeWclPlayer = (side, number, name, slug, id) => {
    const anchor = {
      href: `/jogador/${slug}/${id}/`,
      textContent: `${number} ${name}`,
      getAttribute(attr) { return attr === 'href' ? this.href : ''; }
    };
    return {
      className: `wcl-lineupsParticipantGeneral_${side}`,
      parentElement: null,
      textContent: `${number} ${name}`,
      getAttribute(attr) { return attr === 'data-testid' ? `wcl-lineupsParticipantGeneral-${side}` : ''; },
      querySelector(selector) {
        if (selector.includes('wcl-name_') || selector.includes('nameWrapper') || selector.includes('participantName')) return textElement(name);
        if (selector.includes('wcl-number_') || selector.includes('participantNumber') || selector.includes('number')) return textElement(number);
        if (selector.includes('/jogador/') || selector.includes('/player/')) return anchor;
        return null;
      }
    };
  };
  const makeWclSection = (title, homePlayers, awayPlayers) => {
    const makeSide = players => ({
      className: 'wcl-side_w220s',
      querySelectorAll(selector) {
        return selector.includes('wcl-lineupsParticipantGeneral') || selector.includes('participantNew') ? players : [];
      }
    });
    const sides = [makeSide(homePlayers), makeSide(awayPlayers)];
    const sidesBox = {
      className: 'wcl-sidesBox_s0e5g',
      querySelectorAll(selector) {
        return selector.includes('wcl-side_') || selector.includes('lf__side') ? sides : [];
      }
    };
    const headerText = {
      textContent: title,
      parentElement: { nextElementSibling: sidesBox },
      nextElementSibling: sidesBox
    };
    return { headerText, sidesBox };
  };

  // Casa fez 2 substituições (4 elementos em JOGADORES SUBSTITUÍDOS + 9 em TITULARES = 11 titulares)
  const homeSubbed = [
    makeWclPlayer('left', '24', 'Grimaldo', 'grimaldo-alejandro', 'GrimId01'),
    makeWclPlayer('left', '20', 'Sub Casa 1', 'sub-casa-1', 'SubC0001'),
    makeWclPlayer('left', '34', 'Xhaka G.', 'xhaka-granit', 'XhakId02'),
    makeWclPlayer('left', '25', 'Sub Casa 2', 'sub-casa-2', 'SubC0002')
  ];
  const homeRemainingStarters = [
    makeWclPlayer('left', '1', 'Hradecky L. (G) (C)', 'hradecky-lukas', 'HradId01'),
    ...Array.from({ length: 8 }, (_, idx) => makeWclPlayer('left', String(idx + 2), `Titular Casa ${idx + 2}`, `titular-casa-${idx + 2}`, `HomeSt0${idx + 2}`))
  ];
  const awayStarters = [
    makeWclPlayer('right', '1', 'Atubolu N. (G)', 'atubolu-noah', 'AtubId01'),
    ...Array.from({ length: 10 }, (_, idx) => makeWclPlayer('right', String(idx + 2), `Titular Fora ${idx + 2}`, `titular-fora-${idx + 2}`, `AwaySt0${idx + 2}`))
  ];
  const homeBench = [makeWclPlayer('left', '14', 'Schick P.', 'schick-patrik', 'WzQQSSfc')];
  const awayBench = [makeWclPlayer('right', '9', 'Holer L.', 'holer-lucas', 'HoleId09')];
  const homeCoach = [makeWclPlayer('left', '', 'Alonso X.', 'alonso-xabi', 'AlonId01')];
  const awayCoach = [makeWclPlayer('right', '', 'Schuster J.', 'schuster-julian', 'SchuId01')];

  const wclSections = [
    makeWclSection('JOGADORES SUBSTITUÍDOS', homeSubbed, []),
    makeWclSection('TITULARES', homeRemainingStarters, awayStarters),
    makeWclSection('RESERVAS', homeBench, awayBench),
    makeWclSection('TÉCNICOS', homeCoach, awayCoach)
  ];
  const formationHeader = {
    className: 'fp-headerFormation_vNhzH',
    textContent: '4 - 2 - 3 - 1\nFORMAÇÕES\n4 - 4 - 2',
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };

  let activeTab = 'equipes';
  let summaryClicks = 0;
  const summaryTab = {
    textContent: 'Resumo',
    getAttribute(attr) { return attr === 'href' ? '/jogo/futebol/freiburg-fiEQZ7C7/leverkusen-4jcj2zMd/resumo/resumo-de-jogo/?mid=r7ZNv3no' : ''; },
    click() {
      summaryClicks += 1;
      activeTab = 'resumo';
    }
  };

  const location = {
    get href() {
      return activeTab === 'equipes'
        ? 'https://www.flashscore.com.br/jogo/futebol/freiburg-fiEQZ7C7/leverkusen-4jcj2zMd/resumo/equipes/?mid=r7ZNv3no'
        : 'https://www.flashscore.com.br/jogo/futebol/freiburg-fiEQZ7C7/leverkusen-4jcj2zMd/resumo/resumo-de-jogo/?mid=r7ZNv3no';
    }
  };

  const document = {
    title: 'LEV 2-1 FRE',
    hidden: false,
    documentElement: {},
    body: { innerText: duel.textContent, textContent: duel.textContent },
    querySelector(selector) {
      if (selector === '.duelParticipant') return duel;
      if (activeTab === 'equipes' && (selector.includes('headerFormation') || selector.includes('wcl-headerSection-custom'))) return formationHeader;
      if (activeTab === 'resumo' && selector.includes('smv__verticalSections')) return {};
      return null;
    },
    querySelectorAll(selector) {
      if (selector === 'a,button,[role="tab"]') return [summaryTab];
      if (activeTab === 'equipes' && selector.includes('wcl-headerSection-text')) return wclSections.map(s => s.headerText);
      return [];
    },
    addEventListener() {}
  };

  const window = { addEventListener() {} };
  const context = {
    document, window, location,
    MutationObserver: class { observe() {} },
    setInterval() { return 1; }, setTimeout() { return 1; }, clearTimeout() {}, Date
  };
  vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'windows-feeder/reader.js'), 'utf8'), context);

  // 1ª leitura na aba Formações: lê os 11 titulares (9 + 2 substituídos), extrai externalId e clica em Resumo
  const firstPayload = window.PlacarStudioWindowsReader();
  assert.equal(firstPayload.homeExternalId, '4jcj2zMd');
  assert.equal(firstPayload.awayExternalId, 'fiEQZ7C7');
  assert.ok(firstPayload.lineups, 'deve ler as escalações no layout wcl-*');
  assert.equal(firstPayload.lineups.home.formation, '4-2-3-1');
  assert.equal(firstPayload.lineups.away.formation, '4-4-2');
  assert.equal(firstPayload.lineups.home.starters.length, 11);
  assert.equal(firstPayload.lineups.away.starters.length, 11);
  assert.equal(firstPayload.lineups.home.starters[0].name, 'Hradecky L.');
  assert.equal(firstPayload.lineups.home.starters[0].externalId, 'HradId01');
  assert.equal(firstPayload.lineups.home.starters[0].position, 'GK');
  assert.ok(firstPayload.lineups.home.starters.some(p => p.name === 'Grimaldo' && p.externalId === 'GrimId01'));
  assert.ok(firstPayload.lineups.home.bench.some(p => p.name === 'Schick P.' && p.externalId === 'WzQQSSfc'));
  assert.equal(firstPayload.lineups.home.coach, 'Alonso X.');
  assert.equal(firstPayload.lineups.away.coach, 'Schuster J.');
  assert.equal(summaryClicks, 1, 'deve clicar de volta na aba Resumo após capturar a escalação');
  assert.equal(activeTab, 'resumo');

  // 2ª leitura já na aba Resumo (sem DOM de escalação): mantém a escalação em cache!
  const secondPayload = window.PlacarStudioWindowsReader();
  assert.ok(secondPayload.lineups, 'deve manter a escalação em cache na aba Resumo');
  assert.equal(secondPayload.lineups.home.starters.length, 11);
  assert.equal(secondPayload.lineups.home.bench[0].externalId, 'WzQQSSfc');
});

test('escalação automática do Flashscore casa time, titulares, reservas e técnico com o Banco esportivo', async () => {
  await jsonPost('/api/patch', {
    catalog: {
      teams: [{
        id: 'leverkusen',
        name: 'Bayer Leverkusen',
        abbr: 'LEV',
        externalIds: { flashscore: '4jcj2zMd' },
        playerIds: ['p_hrad', 'p_grim', 'p_wirtz', 'p_schick'],
        coachIds: ['c_alonso']
      }],
      players: [
        {
          id: 'p_hrad',
          name: 'Lukas Hradecky',
          externalId: 'HradId01',
          number: '1',
          position: 'GK',
          photo: 'https://example.com/hrad.png',
          memberships: [{ teamId: 'leverkusen', number: '1', position: 'GK', photo: 'https://example.com/hrad-lev.png' }]
        },
        {
          id: 'p_grim',
          name: 'Alejandro Grimaldo',
          number: '20',
          position: 'DF',
          photo: 'https://example.com/grim.png',
          memberships: [{ teamId: 'leverkusen', number: '20', position: 'DF' }]
        },
        {
          id: 'p_wirtz',
          name: 'Florian Wirtz',
          number: '10',
          position: 'MF',
          photo: 'https://example.com/wirtz.png',
          memberships: [{ teamId: 'leverkusen', number: '10', position: 'MF' }]
        },
        {
          id: 'p_schick',
          name: 'Patrik Schick',
          externalId: 'WzQQSSfc',
          number: '14',
          position: 'FW',
          photo: 'https://example.com/schick.png',
          memberships: [{ teamId: 'leverkusen', number: '14', position: 'FW' }]
        }
      ],
      coaches: [{
        id: 'c_alonso',
        name: 'Xabi Alonso',
        photo: 'https://example.com/alonso.png',
        teamIds: ['leverkusen']
      }]
    }
  });

  const send = await prepareFlashscoreGame('lev001');
  await send({
    homeName: 'Leverkusen',
    awayName: 'Freiburg',
    homeExternalId: '4jcj2zMd',
    awayExternalId: 'fiEQZ7C7',
    period: '1º tempo',
    clock: '12:30',
    lineups: {
      home: {
        formation: '4-2-3-1',
        coach: 'Alonso X.',
        starters: [
          { number: '1', name: 'Hradecky L.', position: 'GK', externalId: 'HradId01' },
          { number: '20', name: 'Grimaldo', position: 'DF' },
          { number: '4', name: 'Tah J.', position: 'DF' },
          { number: '12', name: 'Tapsoba E.', position: 'DF' },
          { number: '30', name: 'Frimpong J.', position: 'DF' },
          { number: '34', name: 'Xhaka G.', position: 'MF' },
          { number: '8', name: 'Andrich R.', position: 'MF' },
          { number: '', name: 'Wirtz F.', position: 'MF' },
          { number: '7', name: 'Hofmann J.', position: 'MF' },
          { number: '19', name: 'Tella N.', position: 'MF' },
          { number: '22', name: 'Boniface V.', position: 'FW' }
        ],
        bench: [
          { number: '', name: 'Schick P.', position: '', externalId: 'WzQQSSfc' }
        ]
      }
    }
  });

  const current = await json('/api/state');
  const homeLineup = current.lineups.home;
  assert.equal(homeLineup.catalogTeamId, 'leverkusen');
  assert.equal(homeLineup.coachId, 'c_alonso');
  assert.equal(homeLineup.coachPhoto, 'https://example.com/alonso.png');
  assert.equal(homeLineup.starters[0].catalogPlayerId, 'p_hrad');
  assert.equal(homeLineup.starters[0].photo, 'https://example.com/hrad-lev.png');
  assert.equal(homeLineup.starters[1].catalogPlayerId, 'p_grim');
  assert.equal(homeLineup.starters[1].photo, 'https://example.com/grim.png');
  assert.equal(homeLineup.starters[7].catalogPlayerId, 'p_wirtz');
  assert.equal(homeLineup.starters[7].number, '10');
  assert.equal(homeLineup.starters[7].photo, 'https://example.com/wirtz.png');
  assert.equal(homeLineup.bench[0].catalogPlayerId, 'p_schick');
  assert.equal(homeLineup.bench[0].number, '14');
  assert.equal(homeLineup.bench[0].position, 'FW');
  assert.equal(homeLineup.bench[0].photo, 'https://example.com/schick.png');
});

test('alimentadores extraem gols com autor e substituições da aba Resumo ignorando gols anulados', () => {
  const makeElement = ({ text = '', className = '', attrs = {}, selectors = {}, allSelectors = {} } = {}) => ({
    textContent: text,
    innerText: text,
    className,
    parentElement: null,
    getAttribute(attr) { return attrs[attr] || ''; },
    contains(other) { return other === this; },
    querySelector(selector) {
      if (selectors[selector]) return selectors[selector];
      for (const [key, value] of Object.entries(selectors)) {
        if (selector.split(',').map(s => s.trim()).includes(key)) return value;
      }
      return null;
    },
    querySelectorAll(selector) {
      if (allSelectors[selector]) return allSelectors[selector];
      for (const [key, value] of Object.entries(allSelectors)) {
        if (selector.includes(key) || key.includes(selector)) return value;
      }
      return [];
    }
  });
  const duel = makeElement({
    text: 'Leverkusen 2-1 Freiburg 2º tempo 78:10',
    selectors: {
      '.duelParticipant__home': makeElement({
        selectors: { '.participant__participantName': makeElement({ text: 'Leverkusen' }) }
      }),
      '.duelParticipant__away': makeElement({
        selectors: { '.participant__participantName': makeElement({ text: 'Freiburg' }) }
      }),
      '.duelParticipant__score .detailScore__wrapper': { children: [{ textContent: '2' }, { textContent: '1' }], textContent: '2-1' },
      '.duelParticipant__score .fixedHeaderDuel__detailStatus': makeElement({ text: '2º tempo' }),
      '.duelParticipant__score .eventAndAddedTime .eventTime': makeElement({ text: '78:10' })
    }
  });

  const makeLink = (name, id, extraClass = '') => makeElement({
    text: name,
    className: `smv__playerName ${extraClass}`.trim(),
    attrs: { href: `/jogador/slug/${id}/`, class: `smv__playerName ${extraClass}`.trim() }
  });

  // Gol válido da casa aos 14' (Wirtz F., assist Grimaldo)
  const wirtzLink = makeLink('Wirtz F.', 'WirtzId01');
  const grimLink = makeLink('(Grimaldo)', 'GrimId01', 'smv__assist');
  const homeGoalRow = makeElement({
    className: 'smv__participantRow smv__homeParticipant',
    attrs: { class: 'smv__participantRow smv__homeParticipant' },
    text: "14' 1 - 0 Wirtz F. (Grimaldo)",
    selectors: {
      '.smv__timeBox': makeElement({ text: "14'" }),
      '[data-testid="wcl-icon-soccer"]': makeElement({ attrs: { 'data-testid': 'wcl-icon-soccer' } }),
      '.smv__incidentHomeScore': makeElement({ text: '1 - 0' })
    },
    allSelectors: {
      'a.smv__playerName, .smv__playerName, a[href*="/jogador/" i], a[href*="/player/" i], [data-testid*="participantName" i]': [wirtzLink, grimLink]
    }
  });

  // Gol anulado (VAR) aos 50' — deve ser ignorado
  const cancelledGoalRow = makeElement({
    className: 'smv__participantRow smv__homeParticipant',
    attrs: { class: 'smv__participantRow smv__homeParticipant' },
    text: "50' Gol anulado - impedimento Boniface V.",
    selectors: {
      '.smv__timeBox': makeElement({ text: "50'" }),
      '[data-testid="wcl-icon-soccer"]': makeElement({ attrs: { 'data-testid': 'wcl-icon-soccer' } }),
      '[data-testid*="var" i]': makeElement({ attrs: { 'data-testid': 'wcl-icon-var' } })
    },
    allSelectors: {
      'a.smv__playerName, .smv__playerName, a[href*="/jogador/" i], a[href*="/player/" i], [data-testid*="participantName" i]': [makeLink('Boniface V.', 'BonId01')]
    }
  });

  // Substituição da casa aos 75': entra Schick P., sai Boniface V. (.smv__subDown)
  const schickIn = makeLink('Schick P.', 'WzQQSSfc');
  const bonifaceOut = makeLink('Boniface V.', 'BonId01', 'smv__subDown');
  const homeSubRow = makeElement({
    className: 'smv__participantRow smv__homeParticipant',
    attrs: { class: 'smv__participantRow smv__homeParticipant' },
    text: "75' Schick P. Boniface V.",
    selectors: {
      '.smv__timeBox': makeElement({ text: "75'" }),
      '[data-testid="wcl-icon-incidents-substitution"]': makeElement({ attrs: { 'data-testid': 'wcl-icon-incidents-substitution' } }),
      '.smv__subDown': bonifaceOut
    },
    allSelectors: {
      'a.smv__playerName, .smv__playerName, a[href*="/jogador/" i], a[href*="/player/" i]': [schickIn, bonifaceOut]
    }
  });

  // Gol da casa aos 76' (Schick P.)
  const schickGoalLink = makeLink('Schick P.', 'WzQQSSfc');
  const homeSecondGoalRow = makeElement({
    className: 'smv__participantRow smv__homeParticipant',
    attrs: { class: 'smv__participantRow smv__homeParticipant' },
    text: "76' 2 - 1 Schick P.",
    selectors: {
      '.smv__timeBox': makeElement({ text: "76'" }),
      '.soccer-ball': makeElement({ className: 'soccer-ball' }),
      '.smv__incidentHomeScore': makeElement({ text: '2 - 1' })
    },
    allSelectors: {
      'a.smv__playerName, .smv__playerName, a[href*="/jogador/" i], a[href*="/player/" i], [data-testid*="participantName" i]': [schickGoalLink]
    }
  });

  const rows = [homeGoalRow, cancelledGoalRow, homeSubRow, homeSecondGoalRow];
  const document = {
    title: 'LEV 2-1 FRE',
    hidden: false,
    documentElement: {},
    body: { innerText: duel.textContent, textContent: duel.textContent },
    querySelector(selector) {
      if (selector === '.duelParticipant') return duel;
      return null;
    },
    querySelectorAll(selector) {
      if (selector.includes('smv__participantRow')) return rows;
      return [];
    },
    addEventListener() {}
  };
  const location = { href: 'https://www.flashscore.com.br/jogo/futebol/freiburg-fiEQZ7C7/leverkusen-4jcj2zMd/?mid=r7ZNv3no' };

  const winContext = {
    document, window: { addEventListener() {} }, location,
    MutationObserver: class { observe() {} },
    setInterval() { return 1; }, setTimeout() { return 1; }, clearTimeout() {}, Date
  };
  vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'windows-feeder/reader.js'), 'utf8'), winContext);
  const winPayload = winContext.window.PlacarStudioWindowsReader();

  assert.ok(Array.isArray(winPayload.goals), 'deve enviar array goals');
  assert.equal(winPayload.goals.length, 2, 'deve ter 2 gols válidos (ignorando o gol anulado)');
  assert.equal(winPayload.goals[0].side, 'home');
  assert.equal(winPayload.goals[0].minute, "14'");
  assert.equal(winPayload.goals[0].playerName, 'Wirtz F.');
  assert.equal(winPayload.goals[0].playerExternalId, 'WirtzId01');
  assert.equal(winPayload.goals[1].playerName, 'Schick P.');
  assert.equal(winPayload.goals[1].playerExternalId, 'WzQQSSfc');

  assert.ok(Array.isArray(winPayload.substitutions), 'deve enviar array substitutions');
  assert.equal(winPayload.substitutions.length, 1);
  assert.equal(winPayload.substitutions[0].side, 'home');
  assert.equal(winPayload.substitutions[0].minute, "75'");
  assert.equal(winPayload.substitutions[0].inName, 'Schick P.');
  assert.equal(winPayload.substitutions[0].inExternalId, 'WzQQSSfc');
  assert.equal(winPayload.substitutions[0].outName, 'Boniface V.');
  assert.equal(winPayload.substitutions[0].outExternalId, 'BonId01');
});

test('gols automáticos com autor: toca gol com autor imediato, espera até 5 s quando o nome atrasa e respeita o botão Automático', async () => {
  await jsonPost('/api/patch', {
    catalog: {
      teams: [{
        id: 'leverkusen',
        name: 'Bayer Leverkusen',
        abbr: 'LEV',
        externalIds: { flashscore: '4jcj2zMd' },
        playerIds: ['p_wirtz', 'p_schick']
      }],
      players: [
        {
          id: 'p_wirtz',
          name: 'Florian Wirtz',
          number: '10',
          position: 'MF',
          photo: 'https://example.com/wirtz.png',
          memberships: [{ teamId: 'leverkusen', number: '10', position: 'MF' }]
        },
        {
          id: 'p_schick',
          name: 'Patrik Schick',
          externalId: 'WzQQSSfc',
          number: '14',
          position: 'FW',
          photo: 'https://example.com/schick.png',
          memberships: [{ teamId: 'leverkusen', number: '14', position: 'FW' }]
        }
      ]
    }
  });

  const send = await prepareFlashscoreGame('lev_goals_01');
  // Leitura inicial 0x0
  await send({
    homeName: 'Leverkusen',
    awayName: 'Freiburg',
    homeExternalId: '4jcj2zMd',
    scoreHome: 0,
    scoreAway: 0,
    period: '1º tempo',
    clock: '10:00',
    goals: []
  });

  // Caso 1: placar sobe para 1x0 já com o autor (Wirtz F.) e scorerAuto ligado (padrão)
  await send({
    homeName: 'Leverkusen',
    awayName: 'Freiburg',
    homeExternalId: '4jcj2zMd',
    scoreHome: 1,
    scoreAway: 0,
    period: '1º tempo',
    clock: '14:05',
    goals: [{ key: "home|14'|1 - 0", side: 'home', minute: "14'", playerName: 'Wirtz F.', scoreText: '1 - 0' }]
  });
  let current = await json('/api/state');
  assert.equal(current.match.scoreHome, 1);
  assert.equal(current.visual.scorerShow.side, 'home');
  assert.equal(current.visual.scorerShow.withGoal, true);
  assert.equal(current.visual.scorerShow.catalogPlayerId, 'p_wirtz');
  assert.equal(current.visual.scorerShow.number, '10');
  const firstScorerShowId = current.visual.scorerShow.id;
  assert.ok(firstScorerShowId > 0);

  // Caso 2: placar sobe para 2x0 mas o nome do autor ainda não veio na lista de gols -> aguarda (até 5 s)
  await send({
    homeName: 'Leverkusen',
    awayName: 'Freiburg',
    homeExternalId: '4jcj2zMd',
    scoreHome: 2,
    scoreAway: 0,
    period: '2º tempo',
    clock: '76:00',
    goals: [{ key: "home|14'|1 - 0", side: 'home', minute: "14'", playerName: 'Wirtz F.', scoreText: '1 - 0' }]
  });
  current = await json('/api/state');
  assert.equal(current.match.scoreHome, 1, 'deve segurar o placar enquanto aguarda o nome do autor (até 5 s)');

  // Leitura seguinte (dentro dos 5 s) traz o autor do 2º gol (Schick P.)
  await send({
    homeName: 'Leverkusen',
    awayName: 'Freiburg',
    homeExternalId: '4jcj2zMd',
    scoreHome: 2,
    scoreAway: 0,
    period: '2º tempo',
    clock: '76:02',
    goals: [
      { key: "home|14'|1 - 0", side: 'home', minute: "14'", playerName: 'Wirtz F.', scoreText: '1 - 0' },
      { key: "home|76'|2 - 0", side: 'home', minute: "76'", playerName: 'Schick P.', playerExternalId: 'WzQQSSfc', scoreText: '2 - 0' }
    ]
  });
  current = await json('/api/state');
  assert.equal(current.match.scoreHome, 2, 'deve liberar o placar assim que o autor chega');
  assert.ok(current.visual.scorerShow.id > firstScorerShowId);
  assert.equal(current.visual.scorerShow.withGoal, true);
  assert.equal(current.visual.scorerShow.catalogPlayerId, 'p_schick');
  assert.equal(current.visual.scorerShow.number, '14');
  const secondScorerShowId = current.visual.scorerShow.id;

  // Caso 3: com scorerAuto desligado, o placar sobe na hora sem disparar scorerShow automático, mas guarda lastScorer
  await jsonPost('/api/patch', { flashscore: { sync: { scorerAuto: false } } });
  await send({
    homeName: 'Leverkusen',
    awayName: 'Freiburg',
    homeExternalId: '4jcj2zMd',
    scoreHome: 2,
    scoreAway: 1,
    period: '2º tempo',
    clock: '80:00',
    goals: [
      { key: "home|14'|1 - 0", side: 'home', minute: "14'", playerName: 'Wirtz F.', scoreText: '1 - 0' },
      { key: "home|76'|2 - 0", side: 'home', minute: "76'", playerName: 'Schick P.', playerExternalId: 'WzQQSSfc', scoreText: '2 - 0' },
      { key: "away|80'|2 - 1", side: 'away', minute: "80'", playerName: 'Grifo V.', scoreText: '2 - 1' }
    ]
  });
  current = await json('/api/state');
  assert.equal(current.match.scoreAway, 1);
  assert.equal(current.visual.scorerShow.id, secondScorerShowId, 'não deve disparar GC automático com scorerAuto desligado');
  assert.equal(current.flashscore.lastScorer.side, 'away');
  assert.equal(current.flashscore.lastScorer.name, 'Grifo V.');
});

test('substituições automáticas: atualiza escalação em levas, emite subShow quando Automático está ligado e painel tem os botões Automático', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  assert.match(html, /id="scorerAuto"/, 'painel deve ter o botão Automático na linha de Autor do gol');
  assert.match(html, /id="subAuto"/, 'painel deve ter o botão Automático na linha de Substituição');

  const send = await prepareFlashscoreGame('lev_subs_01');
  const initialLineups = {
    home: {
      formation: '4-2-3-1',
      coach: 'Alonso X.',
      starters: [
        { number: '1', name: 'Hradecky L.', position: 'GK' },
        { number: '20', name: 'Grimaldo', position: 'DF' },
        { number: '4', name: 'Tah J.', position: 'DF' },
        { number: '12', name: 'Tapsoba E.', position: 'DF' },
        { number: '30', name: 'Frimpong J.', position: 'DF' },
        { number: '34', name: 'Xhaka G.', position: 'MF' },
        { number: '8', name: 'Andrich R.', position: 'MF' },
        { number: '10', name: 'Wirtz F.', position: 'MF' },
        { number: '7', name: 'Hofmann J.', position: 'MF' },
        { number: '21', name: 'Adli A.', position: 'MF' },
        { number: '22', name: 'Boniface V.', position: 'FW' }
      ],
      bench: [
        { number: '14', name: 'Schick P.', position: 'FW', externalId: 'WzQQSSfc' },
        { number: '19', name: 'Tella N.', position: 'MF' },
        { number: '25', name: 'Palacios E.', position: 'MF' }
      ]
    }
  };

  await send({
    homeName: 'Leverkusen',
    awayName: 'Freiburg',
    period: '2º tempo',
    clock: '70:00',
    lineups: initialLineups,
    substitutions: []
  });

  // Troca dupla aos 75' com subAuto ligado (padrão)
  await send({
    homeName: 'Leverkusen',
    awayName: 'Freiburg',
    period: '2º tempo',
    clock: '75:10',
    lineups: initialLineups,
    substitutions: [
      { key: "home|75'|boniface|schick", side: 'home', minute: "75'", outName: 'Boniface V.', inName: 'Schick P.', inExternalId: 'WzQQSSfc' },
      { key: "home|75'|hofmann|tella", side: 'home', minute: "75'", outName: 'Hofmann J.', inName: 'Tella N.' }
    ]
  });

  let current = await json('/api/state');
  const starters = current.lineups.home.starters;
  assert.ok(starters.some(p => p.name.includes('Schick')), 'Schick deve entrar nos titulares');
  assert.ok(starters.some(p => p.name.includes('Tella')), 'Tella deve entrar nos titulares');
  assert.ok(!starters.some(p => p.name.includes('Boniface')), 'Boniface deve sair dos titulares');
  assert.ok(!starters.some(p => p.name.includes('Hofmann')), 'Hofmann deve sair dos titulares');
  assert.equal(current.lineups.home.subbedOff.length, 2);
  assert.equal(current.visual.subShow.side, 'home');
  assert.equal(current.visual.subShow.pairs.length, 2);
  const firstSubShowId = current.visual.subShow.id;
  assert.ok(firstSubShowId > 0);

  // Com subAuto desligado: atualiza escalação mas não dispara subShow
  await jsonPost('/api/patch', { flashscore: { sync: { subAuto: false } } });
  await send({
    homeName: 'Leverkusen',
    awayName: 'Freiburg',
    period: '2º tempo',
    clock: '82:00',
    lineups: initialLineups,
    substitutions: [
      { key: "home|75'|boniface|schick", side: 'home', minute: "75'", outName: 'Boniface V.', inName: 'Schick P.', inExternalId: 'WzQQSSfc' },
      { key: "home|75'|hofmann|tella", side: 'home', minute: "75'", outName: 'Hofmann J.', inName: 'Tella N.' },
      { key: "home|82'|andrich|palacios", side: 'home', minute: "82'", outName: 'Andrich R.', inName: 'Palacios E.' }
    ]
  });
  current = await json('/api/state');
  assert.ok(current.lineups.home.starters.some(p => p.name.includes('Palacios')), 'Palacios deve entrar nos titulares mesmo com subAuto desligado');
  assert.equal(current.visual.subShow.id, firstSubShowId, 'não deve disparar subShow automático com subAuto desligado');
  await jsonPost('/api/patch', { flashscore: { sync: { subAuto: true } } });
});

test('substituições automáticas simultâneas de mandante e visitante: emite subShow com events para ambos os lados sem sobrescrita', async () => {
  const send = await prepareFlashscoreGame('simultaneous_subs_01');
  const initialLineups = {
    home: {
      formation: '4-3-3',
      starters: [
        { number: '16', name: 'Maignan M.', position: 'GK' },
        { number: '2', name: 'Calabria D.', position: 'DF' },
        { number: '23', name: 'Tomori F.', position: 'DF' },
        { number: '31', name: 'Pavlovic S.', position: 'DF' },
        { number: '19', name: 'Hernandez T.', position: 'DF' },
        { number: '29', name: 'Fofana Y.', position: 'MF' },
        { number: '14', name: 'Reijnders T.', position: 'MF' },
        { number: '8', name: 'Loftus-Cheek R.', position: 'MF' },
        { number: '11', name: 'Pulisic C.', position: 'FW' },
        { number: '10', name: 'Leao R.', position: 'FW' },
        { number: '7', name: 'Morata A.', position: 'FW' }
      ],
      bench: [
        { number: '80', name: 'Musah Y.', position: 'MF' }
      ]
    },
    away: {
      formation: '3-4-2-1',
      starters: [
        { number: '29', name: 'Carnesecchi M.', position: 'GK' },
        { number: '19', name: 'Djimsiti B.', position: 'DF' },
        { number: '4', name: 'Hien I.', position: 'DF' },
        { number: '23', name: 'Kolasinac S.', position: 'DF' },
        { number: '16', name: 'Bellanova R.', position: 'DF' },
        { number: '13', name: 'Ederson', position: 'MF' },
        { number: '15', name: 'De Roon M.', position: 'MF' },
        { number: '22', name: 'Ruggeri M.', position: 'DF' },
        { number: '17', name: 'De Ketelaere C.', position: 'FW' },
        { number: '11', name: 'Lookman A.', position: 'FW' },
        { number: '32', name: 'Retegui M.', position: 'FW' }
      ],
      bench: [
        { number: '9', name: 'Scamacca G.', position: 'FW' }
      ]
    }
  };

  await send({
    homeName: 'AC Milan',
    awayName: 'Atalanta',
    period: '2º tempo',
    clock: '70:00',
    lineups: initialLineups,
    substitutions: []
  });

  await send({
    homeName: 'AC Milan',
    awayName: 'Atalanta',
    period: '2º tempo',
    clock: '75:10',
    lineups: initialLineups,
    substitutions: [
      { key: "home|75'|pulisic|musah", side: 'home', minute: "75'", outName: 'Pulisic C.', inName: 'Musah Y.' },
      { key: "away|75'|de_ketelaere|scamacca", side: 'away', minute: "75'", outName: 'De Ketelaere C.', inName: 'Scamacca G.' }
    ]
  });

  const current = await json('/api/state');
  assert.ok(current.visual.subShow.id > 0, 'deve ter subShow.id');
  assert.ok(Array.isArray(current.visual.subShow.events), 'deve conter array events');
  assert.equal(current.visual.subShow.events.length, 2, 'deve conter eventos para ambos os lados');
  assert.equal(current.visual.subShow.events[0].side, 'home');
  assert.equal(current.visual.subShow.events[0].pairs[0].outName, 'Pulisic C.');
  assert.equal(current.visual.subShow.events[0].pairs[0].inName, 'Musah Y.');
  assert.equal(current.visual.subShow.events[1].side, 'away');
  assert.equal(current.visual.subShow.events[1].pairs[0].outName, 'De Ketelaere C.');
  assert.equal(current.visual.subShow.events[1].pairs[0].inName, 'Scamacca G.');

  assert.ok(current.lineups.home.starters.some(p => p.name.includes('Musah')), 'Musah deve entrar no Milan');
  assert.ok(current.lineups.away.starters.some(p => p.name.includes('Scamacca')), 'Scamacca deve entrar na Atalanta');
});

test('substituições retroativas e correção de minutos: suprime animações na conexão inicial e ignora mudança de minuto do Flashscore', async () => {
  const send = await prepareFlashscoreGame('retroactive_subs_01');
  const initialLineups = {
    home: {
      formation: '4-3-3',
      starters: [
        { number: '1', name: 'Alisson', position: 'GK' },
        { number: '66', name: 'Alexander-Arnold T.', position: 'DF' },
        { number: '5', name: 'Konate I.', position: 'DF' },
        { number: '4', name: 'Van Dijk V.', position: 'DF' },
        { number: '26', name: 'Robertson A.', position: 'DF' },
        { number: '38', name: 'Gravenberch R.', position: 'MF' },
        { number: '10', name: 'Mac Allister A.', position: 'MF' },
        { number: '8', name: 'Szoboszlai D.', position: 'MF' },
        { number: '11', name: 'Salah M.', position: 'FW' },
        { number: '9', name: 'Nunez D.', position: 'FW' },
        { number: '7', name: 'Diaz L.', position: 'FW' }
      ],
      bench: [
        { number: '18', name: 'Gakpo C.', position: 'FW' },
        { number: '17', name: 'Jones C.', position: 'MF' },
        { number: '20', name: 'Jota D.', position: 'FW' }
      ]
    },
    away: {
      formation: '4-2-3-1',
      starters: Array.from({ length: 11 }, (_, i) => ({ number: String(i + 1), name: `Visitante ${i + 1}`, position: 'MF' })),
      bench: []
    }
  };

  const initialState = await json('/api/state');
  const initialSubShowId = initialState.visual.subShow ? initialState.visual.subShow.id : 0;
  const initialScorerShowId = initialState.visual.scorerShow ? initialState.visual.scorerShow.id : 0;

  // 1ª leitura conectando no jogo já em andamento aos 70' (placar 2x0 com 2 substituições já realizadas)
  await send({
    homeName: 'Liverpool',
    awayName: 'Chelsea',
    scoreHome: 2,
    scoreAway: 0,
    period: '2º tempo',
    clock: '70:00',
    lineups: initialLineups,
    goals: [
      { key: "home|12'|1 - 0", side: 'home', minute: "12'", playerName: 'Salah M.', scoreText: '1 - 0' },
      { key: "home|55'|2 - 0", side: 'home', minute: "55'", playerName: 'Nunez D.', scoreText: '2 - 0' }
    ],
    substitutions: [
      { key: "home|60'|diaz|gakpo", side: 'home', minute: "60'", outName: 'Diaz L.', inName: 'Gakpo C.' },
      { key: "home|65'|mac_allister|jones", side: 'home', minute: "65'", outName: 'Mac Allister A.', inName: 'Jones C.' }
    ]
  });

  let state = await json('/api/state');
  assert.ok(state.lineups.home.starters.some(p => p.name.includes('Gakpo')), 'Gakpo deve estar entre os titulares');
  assert.ok(state.lineups.home.starters.some(p => p.name.includes('Jones')), 'Jones deve estar entre os titulares');
  assert.ok(!state.lineups.home.starters.some(p => p.name.includes('Diaz')), 'Diaz não deve mais ser titular');
  assert.ok(!state.lineups.home.starters.some(p => p.name.includes('Mac Allister')), 'Mac Allister não deve mais ser titular');
  assert.equal(state.lineups.home.subbedOff.length, 2);

  // SUPRESSÃO VISUAL: Não deve ter emitido subShow nem scorerShow para eventos retroativos!
  assert.equal(state.visual.subShow ? state.visual.subShow.id : 0, initialSubShowId, 'NÃO deve disparar subShow para substituições retroativas');
  assert.equal(state.visual.scorerShow ? state.visual.scorerShow.id : 0, initialScorerShowId, 'NÃO deve disparar scorerShow para gols retroativos');

  // 2ª leitura: Substituição AO VIVO aos 78' (Jota D. entra no lugar de Nunez D.)
  await send({
    homeName: 'Liverpool',
    awayName: 'Chelsea',
    scoreHome: 2,
    scoreAway: 0,
    period: '2º tempo',
    clock: '78:30',
    lineups: initialLineups,
    goals: [
      { key: "home|12'|1 - 0", side: 'home', minute: "12'", playerName: 'Salah M.', scoreText: '1 - 0' },
      { key: "home|55'|2 - 0", side: 'home', minute: "55'", playerName: 'Nunez D.', scoreText: '2 - 0' }
    ],
    substitutions: [
      { key: "home|60'|diaz|gakpo", side: 'home', minute: "60'", outName: 'Diaz L.', inName: 'Gakpo C.' },
      { key: "home|65'|mac_allister|jones", side: 'home', minute: "65'", outName: 'Mac Allister A.', inName: 'Jones C.' },
      { key: "home|78'|nunez|jota", side: 'home', minute: "78'", outName: 'Nunez D.', inName: 'Jota D.' }
    ]
  });

  state = await json('/api/state');
  assert.ok(state.lineups.home.starters.some(p => p.name.includes('Jota')), 'Jota deve entrar nos titulares');
  assert.ok(state.visual.subShow.id > initialSubShowId, 'DEVE disparar subShow para substituição ao vivo');
  assert.equal(state.visual.subShow.side, 'home');
  assert.equal(state.visual.subShow.pairs.length, 1);
  assert.equal(state.visual.subShow.pairs[0].outName, 'Nunez D.');
  assert.equal(state.visual.subShow.pairs[0].inName, 'Jota D.');
  const liveSubShowId = state.visual.subShow.id;

  // 3ª leitura: Flashscore corrige o minuto da substituição do Jota para 77'
  await send({
    homeName: 'Liverpool',
    awayName: 'Chelsea',
    scoreHome: 2,
    scoreAway: 0,
    period: '2º tempo',
    clock: '79:10',
    lineups: initialLineups,
    goals: [
      { key: "home|12'|1 - 0", side: 'home', minute: "12'", playerName: 'Salah M.', scoreText: '1 - 0' },
      { key: "home|55'|2 - 0", side: 'home', minute: "55'", playerName: 'Nunez D.', scoreText: '2 - 0' }
    ],
    substitutions: [
      { key: "home|60'|diaz|gakpo", side: 'home', minute: "60'", outName: 'Diaz L.', inName: 'Gakpo C.' },
      { key: "home|65'|mac_allister|jones", side: 'home', minute: "65'", outName: 'Mac Allister A.', inName: 'Jones C.' },
      { key: "home|77'|nunez|jota", side: 'home', minute: "77'", outName: 'Nunez D.', inName: 'Jota D.' }
    ]
  });

  state = await json('/api/state');
  assert.equal(state.lineups.home.subbedOff.length, 3, 'não deve duplicar jogador substituído');
  assert.equal(state.visual.subShow.id, liveSubShowId, 'correção de minuto NÃO deve re-disparar subShow');
});






test('alimentadores: cartão Tabelas com as chaves da rodada e da tabela oficial do SofaScore (v1.0.48)', async () => {
  const html = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const id of ['tableFeedToggle', 'tableFeedInfo', 'tableFeedRegister', 'tableOfficialToggle', 'tableOfficialInfo']) assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.ok(html.includes('js/round-feed.js?v=1.0.48'));
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.ok(!html.includes('?v=1.0.47') && !overlay.includes('?v=1.0.47'));
});
