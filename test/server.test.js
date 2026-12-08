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

test('duas abas conciliam resultados independentes e um fechamento conflitante mantém a rodada aberta', async () => {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'public/js/patch-queue.js'), 'utf8'), { window });
  const guarded = window.PlacarPatchQueue.competitionRequest;
  const post = body => fetch(origin + '/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const teams = ['a', 'b', 'c', 'd'].map(id => ({ id, name: id.toUpperCase() }));
  const typed = { id: 'digitado', groupId: 'main', homeId: 'a', awayId: 'b', round: 1, homeScore: 2, awayScore: 1, status: 'finished' };
  const initial = await (await post({ catalog: { teams, competitions: [{ id: 'liga', name: 'Liga', tableMode: 'matches', participantIds: teams.map(team => team.id) }] },
    visual: { liveRounds: { liga: { games: [typed] } } } })).json();
  const game = (id, homeId, awayId) => ({ ...typed, id, homeId, awayId, startAt: 0, source: 'manual', eventId: '' });
  const saved = game('jogo', 'a', 'b');
  const independent = game('outro', 'c', 'd');
  const change = (base, matches, extra) => guarded(base, { catalog: { ...base.catalog, competitions: [{ ...base.catalog.competitions[0], matches }] }, ...extra });
  const response = await Promise.all([post(change(initial, [saved])), post(change(initial, [independent]))]);
  assert.deepEqual(response.map(item => item.status), [200, 200]);
  const both = await json('/api/state');
  assert.deepEqual(both.catalog.competitions[0].matches.map(item => item.id).sort(), ['jogo', 'outro']);
  assert.equal((await post(change(initial, [{ ...saved, homeScore: 9 }], { visual: { liveRounds: { liga: { games: [], closedGameId: 'fechado' } } } }))).status, 409);
  const conflict = await post(change(initial, [game('choque', 'a', 'd')]));
  assert.equal(conflict.status, 409);
  const latest = await conflict.json();
  assert.equal(latest.code, 'competition_conflict');
  assert.equal(latest.state.visual.liveRounds.liga.games.length, 1);
  assert.equal(latest.state.visual.liveRounds.liga.closedGameId, '');
  assert.equal(latest.state.catalog.competitions[0].matches.find(item => item.id === 'jogo').homeScore, 2);
  const legacy = await (await post({ catalog: { competitions: [{ id: 'liga', name: 'Novo nome' }] } })).json();
  assert.equal(legacy.catalog.competitions[0].matches.length, 2);
  assert.equal(legacy.catalog.competitions[0].tableMode, 'matches');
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
  assert.equal(state.version, 15);
  assert.equal(state.catalog.version, 2);
  assert.equal(state.catalog.places.length, 6, 'Banco novo com os continentes');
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
  assert.equal(state.visuals.items[0].modules.scoreboard.template, 'tv');
  assert.equal(state.visuals.items[1].modules.scoreboard.template, 'tv');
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
  assert.equal(state.sofascore.sync.abbreviations, true);
  assert.equal(state.sofascore.sync.competition, true);
  assert.equal(state.sofascore.sync.redCards, true);
  assert.equal(state.penalties.rounds.length, 1);
});

test('overlay contém o Modelo 3, background e chat (o placar Padrão/Simplificado saiu)', async () => {
  const html = await (await fetch(`${origin}/overlay.html`)).text();
  assert.match(html, /id="model3Root"/);
  assert.match(html, /id="model3TableRoot"/);
  assert.match(html, /id="model3CupRoot"/);
  assert.doesNotMatch(html, /id="(normalScore|penaltyScore|simplifiedScore|scoreStage|lineupStage)"/);
  assert.doesNotMatch(html, /overlay-slim\.css/);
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

test('painel mantém os controles de relógio, pênaltis e escalação; overlay desenha o background', async () => {
  const [script, baseCss, control] = await Promise.all([
    fetch(`${origin}/js/overlay.js`).then(response => response.text()),
    fetch(`${origin}/css/overlay.css`).then(response => response.text()),
    fetch(`${origin}/control.html`).then(response => response.text())
  ]);
  assert.equal((await fetch(`${origin}/css/overlay-slim.css`)).status, 404);
  assert.doesNotMatch(script, /renderSurface|style\.zoom|function lineupSequencePanel|queueGoal/);
  assert.doesNotMatch(baseCss, /\.score-stage|\.lineup-stage/);
  assert.match(control, /data-bind="match\.clock\.displayMode"/);
  assert.match(control, /Corrido — 90 minutos/);
  assert.match(control, /Por tempo — 45 minutos/);
  assert.match(control, /id="waitPenalties"/);
  assert.match(control, /data-period-step="1"/);
  assert.match(control, /data-bind="penalties\.autoEnter"/);
  assert.match(control, /data-bind="penalties\.autoExit"/);
  assert.match(control, /data-page="prepare"/);
  assert.match(control, /id="lineupSourceMode"/);
  assert.match(control, /data-page="library"/);
  assert.match(control, /data-page="scenes"/);
  assert.match(control, /data-page="settings"/);
  assert.match(control, /id="livePenaltyPanel"/);
  assert.match(control, /id="lineupStarterList"/);
  assert.match(control, /id="visualLineupMode"/);
  assert.match(control, /id="visualLineupPresentation"/);
  assert.match(control, /id="visualLineupReplay"/);
  assert.match(control, /id="visualBackgroundEnabled"/);
  assert.match(control, /id="backgroundFollowScoreboardGame"/);
  assert.match(control, /id="backgroundChatUrl"/);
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
  assert.equal(state.visuals.items[1].modules.scoreboard.template, 'tv');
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
  const firstUrl = 'https://www.sofascore.com/pt/football/match/leao-sparta/feed-1#id:feed-1';
  const secondUrl = 'https://www.sofascore.com/pt/football/match/nijmegen-olympiakos/feed-2#id:feed-2';
  const initial = await json('/api/state');
  initial.games.items[0].sofascore.url = firstUrl;
  initial.games.items[1].sofascore.url = secondUrl;
  initial.visuals.items[0].modules.scoreboard.gameId = 'game_1';
  initial.visuals.items[1].modules.scoreboard.gameId = 'game_2';
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ games: { items: initial.games.items }, visuals: { items: initial.visuals.items } })
  });
  await json('/api/sofascore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: firstUrl, homeName: 'Leão', awayName: 'Sparta Braga', scoreHome: 1, scoreAway: 0 })
  });
  await json('/api/sofascore', {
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

test('migra backup anterior para duas cenas no Modelo 3 (posição antiga do Padrão não vale para ele)', async () => {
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
  assert.equal(migrated.catalog.version, 2);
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
  assert.equal(migrated.visuals.items[0].modules.scoreboard.template, 'tv');
  assert.equal(migrated.visuals.items[0].modules.scoreboard.x, 0);
  assert.equal(migrated.visuals.items[0].modules.scoreboard.y, 0);
  assert.equal(migrated.visuals.items[0].modules.scoreboard.scale, 1);
  assert.equal(migrated.visuals.items[0].modules.scoreboard.width, undefined);
  assert.equal(migrated.visuals.items[1].modules.scoreboard.template, 'tv');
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

test('salva e normaliza o Banco em árvore: lugares, time no país e competição no lugar', async () => {
  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  const current = await json('/api/state');
  const catalog = {
    ...current.catalog,
    places: [...current.catalog.places, { id: 'brazil', kind: 'country', name: 'Brasil', parentId: 'continent_america_sul', flag: logo }],
    competitions: [{ id: 'libertadores', name: 'Libertadores', logo, placeId: 'continent_america_sul', participantType: 'club', participantIds: ['time-a'] }],
    teams: [{ id: 'time-a', type: 'club', name: 'Time A', abbr: 'taa', placeId: 'brazil', category: 'principal', crest: logo, formation: '4-2-3-1', playerIds: ['jogador-a'], defaultStarterIds: ['jogador-a'], coachIds: ['tecnico-a'], sourceProvider: 'sofascore', externalId: 'TeamA123' }],
    players: [{ id: 'jogador-a', name: 'Jogador A', nationalityCountryId: 'brazil', number: '10', position: 'meia', photo: logo, memberships: [{ teamId: 'time-a', number: '8', position: 'midfielder', photo: logo }], sourceProvider: 'sofascore', externalId: 'PlayerA1' }],
    coaches: [{ id: 'tecnico-a', name: 'Técnico A', nationalityCountryId: 'brazil', photo: logo, teamIds: ['time-a'], sourceProvider: 'sofascore', externalId: 'CoachA1', importedAt: 123456 }]
  };
  const saved = await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catalog })
  });
  const brazil = saved.catalog.places.find(place => place.id === 'brazil');
  assert.deepEqual([brazil.kind, brazil.parentId, brazil.flag], ['country', 'continent_america_sul', logo]);
  assert.deepEqual([saved.catalog.teams[0].abbr, saved.catalog.teams[0].placeId], ['TAA', 'brazil']);
  assert.equal(saved.catalog.competitions[0].placeId, 'continent_america_sul');
  assert.equal(saved.catalog.players[0].position, 'MF');
  assert.equal(saved.catalog.players[0].memberships[0].position, 'MF');
  assert.equal(saved.catalog.players[0].nationalityCountryId, 'brazil');
  assert.equal(saved.catalog.teams[0].externalId, 'TeamA123');
  assert.equal(saved.catalog.coaches[0].sourceProvider, 'sofascore');
});

test('tabelas: servidor normaliza formato, classificação e IDs nas plataformas', async () => {
  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  const teams = ['a', 'b', 'c'].map(id => ({ id: 'time-' + id, type: 'club', name: 'Time ' + id.toUpperCase(), abbr: id + id + id, crest: logo }));
  teams[1].externalIds = { sofascore: '5981', scores365: '1234', outro: 'x' };
  const catalog = {
    version: 1,
    teams,
    competitions: [
      { id: 'velha', name: 'Velha', logo, participantType: 'club', participantIds: ['time-a'] },
      { id: 'liga', name: 'Liga', logo, participantType: 'club', participantIds: ['time-a', 'time-b', 'time-c'], externalIds: { flashscore: 'bra1', sofascore: '325' },
        format: { template: 'brasileirao', points: { win: 3, draw: 1 }, tiebreakers: ['wins', 'xx', 'wins', 'goalDiff', 'headToHead'], zones: [{ name: 'Rebaixamento', from: 20, to: 17, color: 'vermelho' }], groups: [{ id: 'g1', name: 'Grupo A' }] },
        standings: { main: [{ teamId: 'time-a', pointsAdjust: -120, pointsFixed: '', w: -2, d: 1500, l: 1, gf: 3, ga: 2 }, { teamId: 'fantasma', w: 1 }], g1: [{ teamId: 'time-b', pointsFixed: 0, w: 1, d: 0, l: 0, gf: 2, ga: 0 }], g9: [{ teamId: 'time-c', w: 1 }] },
        manualOrder: { main: ['time-b', 'fantasma', 'time-a'] }, fixedOrder: { g1: ['time-b','fantasma','time-b'] } }
    ]
  };
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catalog }) });
  const [old, liga] = saved.catalog.competitions;
  assert.deepEqual(old.format, { template: 'blank', points: { win: 3, draw: 1 }, tiebreakers: [], zones: [], groups: [] });
  assert.deepEqual(old.standings, {});
  assert.deepEqual(old.manualOrder, {});
  assert.deepEqual(old.round, { games: [] });
  assert.deepEqual(old.externalIds, { sofascore: '' });
  assert.equal(liga.format.template, 'brasileirao');
  assert.deepEqual(liga.format.tiebreakers, ['wins', 'goalDiff', 'headToHead']);
  assert.deepEqual(liga.format.zones, [{ name: 'Rebaixamento', from: 17, to: 20, color: '#888888' }]);
  assert.deepEqual(liga.format.groups, [{ id: 'g1', name: 'Grupo A' }]);
  assert.deepEqual(liga.standings.main, [{ teamId: 'time-a', pointsAdjust: -99, w: 0, d: 999, l: 1, gf: 3, ga: 2 }]);
  assert.deepEqual(liga.fixedOrder, {g1:['time-b']});
  assert.deepEqual(liga.standings.g1, [{ teamId: 'time-b', pointsFixed: 0, w: 1, d: 0, l: 0, gf: 2, ga: 0 }]);
  assert.equal(liga.standings.g9, undefined, 'grupo removido sai');
  assert.deepEqual(liga.manualOrder.main, ['time-b', 'time-a']);
  assert.deepEqual(liga.externalIds, { sofascore: '325' }, 'IDs de outras plataformas saem');
  assert.deepEqual(saved.catalog.teams[0].externalIds, { sofascore: '' });
  assert.deepEqual(saved.catalog.teams[1].externalIds, { sofascore: '5981' });
});

test('copas: servidor normaliza o mata-mata da competição', async () => {
  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  const teams = ['a', 'b', 'c'].map(id => ({ id: 'time-' + id, type: 'club', name: 'Time ' + id, abbr: id + id + id, crest: logo }));
  const catalog = { version: 1, teams, competitions: [
    { id: 'velha', name: 'Velha', logo, participantType: 'club' },
    { id: 'copa', name: 'Copa', logo, participantType: 'club', knockout: {
      enabled: true, startPhase: 'qf', seeding: 'groups', groupsFinished: true, slots: { qf: [{ home: { group: 'grupo_a', position: 1 }, away: { thirdRank: 3 } }] }, thirdPlace: true, legs: { qf: 2, sf: 7, final: 1 },
      ties: {
        r16: [{ homeId: 'time-a' }],
        qf: [{ id: 'x', homeId: 'time-a', awayId: 'fantasma', leg1: { home: 2, away: 150 }, leg2: { home: 1 }, penalties: { home: -1, away: 3 }, winnerId: 'time-a' }],
        sf: 'lixo'
      } } }
  ] };
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catalog }) });
  const [velha, copa] = saved.catalog.competitions;
  assert.deepEqual(velha.knockout, { seeding: 'manual', groupsFinished: false, slots: {}, enabled: false, startPhase: 'r16', legs: { r64: 1, r32: 1, r16: 2, qf: 2, sf: 2, final: 1, third: 1 }, thirdPlace: false, ties: {} });
  const k = copa.knockout;
  assert.equal(k.startPhase, 'qf');
  for (const enabled of [true, false]) {
    const toggled = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visual: { liveRounds: { copa: { cup: { enabled } } } } }) });
    const stored = toggled.catalog.competitions.find(item => item.id === 'copa');
    assert.equal(Boolean(stored.sofaCupEnabled), enabled, 'a chave do SofaScore tem prioridade desde o acionamento');
    assert.deepEqual(stored.knockout.slots, k.slots);
  }
  assert.equal(k.seeding, 'groups');
  assert.equal(k.groupsFinished, true);
  assert.deepEqual(k.slots, { qf: [{ home: { group: 'grupo_a', position: 1 }, away: { thirdRank: 3 } }] });
  assert.equal(k.legs.sf, 2, 'pernas inválidas voltam ao padrão');
  assert.deepEqual(Object.keys(k.ties).sort(), ['final', 'qf', 'sf', 'third'], 'fase fora da lista sai');
  assert.deepEqual(Object.values(k.ties).map(list => list.length).sort(), [1, 1, 2, 4]);
  assert.deepEqual(k.ties.qf[0], { id: 'qf_1', homeId: 'time-a', awayId: '', leg1: { home: 2, away: 99 }, leg2: null, penalties: { home: 0, away: 3 }, winnerId: 'time-a', startAt: 0, nextLeg: 0 }, 'time inexistente fica vazio');
  assert.deepEqual(k.ties.sf[1], { id: 'sf_2', homeId: '', awayId: '', leg1: null, leg2: null, penalties: null, winnerId: '', startAt: 0, nextLeg: 0 });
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
  assert.deepEqual(saved.visual.cupShow, { id: 5, action: 'show', competitionId: 'copa', kind: 'bracket', phase: 'r16', from: '', tieIds: ['r16_1', 'r16_2'], seconds: 120, fixed: true });
  const html = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const id of ['cupCompetition', 'cupKind', 'cupPhase', 'cupFrom', 'cupTies', 'cupSeconds', 'cupFixed', 'cupShowButton', 'cupHideButton']) assert.match(html, new RegExp('id="' + id + '"'), id);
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
  for (const id of ['catalogCompetitionTemplate', 'catalogCompetitionTemplateApply', 'catalogCompetitionPointsWin', 'catalogCompetitionPointsDraw', 'catalogCompetitionTiebreakers', 'catalogCompetitionZones', 'catalogCompetitionGroups', 'catalogStandings', 'catalogStandingsGroup', 'catalogCompetitionIdSofascore', 'catalogTeamIdSofascore']) assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.ok(!/IdFlashscore|IdScores365/.test(html), 'só o ID do SofaScore');
  assert.ok(html.includes('js/catalog-standings.js'));
});

test('banco em árvore: lista de lugares, cartão do lugar e editores abertos pelo lugar (v1.0.50)', async () => {
  const html = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const id of ['catalogTree', 'catalogPlaceCard', 'catalogPlaceAddChild', 'catalogPlaceNewCompetition', 'catalogPlaceNewClub', 'catalogPlaceNewNational', 'catalogCompetitionCopyFrom', 'catalogCompetitionOutside', 'catalogCompetitionNewTeam', 'catalogTeamClose', 'sofascoreBancoStatus', 'catalogCompetitionImport', 'catalogCompetitionImportStatus']) assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.ok(html.includes('js/catalog-tree.js?v=1.0.186'));
  assert.ok(!/data-catalog-panel="structure"|catalogTeamCountry|catalogCompetitionOrganizer|catalogCompetitionGuests/.test(html), 'sai a estrutura antiga');
});

test('tabelas: pedido da tela normalizado e vaga garantida guardada', async () => {
  const shown = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { tableShow: { id: 5, action: 'x', competitionId: 'liga', groupId: 'g1', kind: 'x', mode: 'x', page: 99, top: 0, teamIds: ['a', 'b'], seconds: 500, fixed: 1 } } }) });
  assert.deepEqual(shown.visual.tableShow, { id: 5, action: 'hide', competitionId: 'liga', groupId: 'g1', kind: 'mini', mode: 'page', page: 10, top: 4, teamIds: ['a', 'b'], seconds: 120, fixed: true, live: false, style: 'table', season: '', heading: '' });
  const around = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { tableShow: { id: 6, action: 'show', mode: 'around' } } }) });
  assert.equal(around.visual.tableShow.mode, 'around', 'Ao redor do jogo');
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

test('trocar o link do SofaScore preserva escalação carregada do banco', async () => {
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
    body: JSON.stringify({ sofascore: { url: 'https://www.sofascore.com/pt/football/match/a-b/catalogo-preservado#id:catalogo-preservado' } })
  });
  assert.equal(changed.lineups.home.source, 'catalog');
  assert.equal(changed.lineups.home.coach, 'Técnico salvo');
  assert.equal(changed.lineups.home.starters[0].name, 'Atleta salvo');
  assert.equal(changed.lineups.home.starters.length, 11);
});

test('recebe e normaliza dados visíveis do SofaScore', async () => {
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/kairat-levski/partida-1#id:partida-1';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: selectedUrl } })
  });
  await json('/api/sofascore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl,
      homeName: 'Kairat Almaty (KAZ)',
      awayName: 'Levski (BUL)',
      homeCrest: 'https://img.sofascore.com/home.png',
      awayCrest: 'https://img.sofascore.com/away.png',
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
  assert.equal(state.match.competition, 'Liga dos Campeões - Qualificação', 'competição vazia é preenchida pelo SofaScore');
  assert.equal(state.match.scoreHome, 0);
  assert.equal(state.match.scoreAway, 1);
  assert.equal(state.match.period, 'SECOND_HALF');
  assert.equal(state.match.clock.seconds, 3787);
  assert.equal(state.match.clock.mode, 'countup');
  assert.equal(state.match.clock.running, true);
  assert.equal(state.match.clock.precision, 'seconds');
  assert.equal(state.match.additionalTime, 4);
  assert.ok(state.sofascore.lastUpdate > 0);
});

test('sincroniza escalações e preserva a edição manual do operador', async () => {
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/casa-fora/escalacoes#id:escalacoes';
  const positions = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'];
  const players = prefix => positions.map((position, index) => ({ number: String(index + 1), name: `${prefix} ${index + 1}`, position }));
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: selectedUrl } })
  });
  await json('/api/sofascore', {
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
  await json('/api/sofascore', {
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

test('mantém o relógio correndo em segundos mesmo quando o SofaScore fornece apenas minutos', async () => {
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/casa-fora/minutos#id:minutos';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: selectedUrl } })
  });
  await json('/api/sofascore', {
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
  assert.equal(state.match.clock.seconds, 3720, "63' = 63º minuto em andamento: começa em 62:00");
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
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/bodo-royale-union/agregado#id:agregado';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: selectedUrl }, match: { aggregateEnabled: true } })
  });
  await json('/api/sofascore', {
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

test('automatiza expulsões e preserva o preenchimento manual quando a opção é desligada', async () => {
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/zalgiris-dinamo-zagreb/vermelhos#id:vermelhos';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: selectedUrl } })
  });
  await json('/api/sofascore', {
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
      sofascore: { sync: { redCards: false } },
      teams: { home: { redCards: 2 }, away: { redCards: 0 } }
    })
  });
  await json('/api/sofascore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, redCardsHome: 0, redCardsAway: 3 })
  });
  state = await json('/api/state');
  assert.equal(state.teams.home.redCards, 2);
  assert.equal(state.teams.away.redCards, 0);
});

test('identifica a etapa da prorrogação pelo cronômetro quando o SofaScore usa rótulo genérico', async () => {
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/casa-fora/prorrogacao#id:prorrogacao';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: selectedUrl } })
  });
  await json('/api/sofascore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, period: 'PRORROGAÇÃO', clock: '103:18' })
  });
  let state = await json('/api/state');
  assert.equal(state.match.period, 'EXTRA_FIRST');
  assert.equal(state.match.clock.seconds, 6198);

  await json('/api/sofascore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, period: 'PRORROGAÇÃO', clock: '108:04' })
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'EXTRA_SECOND');
  assert.equal(state.match.clock.seconds, 6484);

  await json('/api/sofascore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, period: 'Intervalo', clock: '105:00' })
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'EXTRA_INTERVAL');
});

test('mostra Penalidades antes da primeira cobrança e abre o marcador quando o PÊN sai de 0 a 0', async () => {
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/apia-sydney/disputa-penaltis#id:disputa-penaltis';
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: selectedUrl } })
  });

  await json('/api/sofascore', {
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
  assert.equal(state.sofascore.lastStatus, 'Penalidades · aguardando a primeira cobrança');

  await json('/api/sofascore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl, period: 'Após prorrogação', clock: '123:33',
      penaltyShootoutDetected: true, penaltyShootoutActive: true,
      penaltyScoreHome: 1, penaltyScoreAway: 0
    })
  });
  state = await json('/api/state');
  assert.equal(state.match.period, 'PENALTIES');
  assert.equal(state.sofascore.penaltyScoreHome, 1);
  assert.equal(state.sofascore.penaltyScoreAway, 0);
  assert.equal(state.sofascore.lastStatus, 'Pênaltis em andamento · 1 × 0');

  await json('/api/sofascore', {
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
  assert.equal(state.sofascore.lastStatus, 'Encerrado após pênaltis · 5 × 4');
});

test('permite comandar manualmente a entrada e a saída do placar de pênaltis', async () => {
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/casa-fora/penaltis-manuais#id:penaltis-manuais';
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sofascore: { url: selectedUrl },
      penalties: { autoEnter: false, autoExit: false }
    })
  });

  await json('/api/sofascore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: selectedUrl, period: 'Após prorrogação', clock: '123:33',
      penaltyShootoutDetected: true, penaltyShootoutActive: true,
      penaltyScoreHome: 1, penaltyScoreAway: 0
    })
  });
  let state = await json('/api/state');
  assert.equal(state.match.period, 'PRE_GAME');
  assert.equal(state.sofascore.penaltyScoreHome, 1);
  assert.equal(state.sofascore.lastStatus, 'Pênaltis detectados · 1 × 0 · aguardando exibição manual');

  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ match: { period: 'PENALTIES' } })
  });
  await json('/api/sofascore', {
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
  assert.equal(state.sofascore.lastStatus, 'Pênaltis encerrados · 5 × 4 · aguardando comando manual');

  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ match: { period: 'FINISHED' } })
  });
  await json('/api/sofascore', {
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
  await json('/api/sofascore', {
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
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/casa-fora/selecionada#id:selecionada';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: selectedUrl } })
  });
  await json('/api/sofascore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, scoreHome: 1, scoreAway: 0, period: '2º tempo', clock: '56:43' })
  });
  const before = await json('/api/state');
  const ignored = await json('/api/sofascore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: 'https://www.sofascore.com/pt/football/match/outro-jogo/outra-partida#id:outra-partida',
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
  assert.equal(after.sofascore.lastPage, selectedUrl);
  assert.equal(after.sofascore.lastUpdate, before.sofascore.lastUpdate);
});

test('limpa contexto antigo assim que o link selecionado muda', async () => {
  const firstUrl = 'https://www.sofascore.com/pt/football/match/primeira-partida/primeira#id:primeira';
  const nextUrl = 'https://www.sofascore.com/pt/football/match/nova-partida/nova#id:nova';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: firstUrl }, match: { clock: { displayMode: 'period' } }, teams: { home: { redCards: 1 }, away: { redCards: 2 } } })
  });
  await json('/api/sofascore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: firstUrl, scoreHome: 2, scoreAway: 1, aggregateHomeBase: 3, aggregateAwayBase: 0, period: '2º tempo', clock: '73:19', additionalTime: 5 })
  });
  const changed = await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: nextUrl } })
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
  assert.equal(changed.sofascore.lastUpdate, 0);
  assert.equal(changed.sofascore.lastPage, '');
});

test('partida ainda não iniciada não herda relógio ou período anteriores', async () => {
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/boca-recife/futura#id:futura';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: selectedUrl } })
  });
  const response = await json('/api/sofascore', {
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
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/casa-fora/pausada#id:pausada';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sofascore: { enabled: false, url: selectedUrl },
      match: { scoreHome: 0, scoreAway: 1, period: 'SECOND_HALF' }
    })
  });
  await json('/api/sofascore', {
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
  const firstUrl = 'https://www.sofascore.com/pt/football/match/windows-um/windows-1#id:windows-1';
  const secondUrl = 'https://www.sofascore.com/pt/football/match/windows-dois/windows-2#id:windows-2';
  const initial = await json('/api/state');
  initial.games.items[0].sofascore.url = firstUrl;
  initial.games.items[0].sofascore.feederMode = 'windows';
  initial.games.items[1].sofascore.url = secondUrl;
  initial.games.items[1].sofascore.feederMode = 'windows';
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ windowsFeeder: { enabled: true, maxConcurrent: 8 }, games: { items: initial.games.items } })
  });
  const assignments = await json('/api/windows-feeder/assignments');
  assert.equal(assignments.enabled, true);
  assert.equal(assignments.assignments.length, 2);
  assert.deepEqual(assignments.assignments.map(item => item.gameId), ['game_1', 'game_2']);

  const browser = await json('/api/sofascore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetGameId: 'game_1', url: firstUrl, scoreHome: 9 })
  });
  assert.equal(browser.accepted, false);
  assert.equal(browser.reason, 'standby_feeder');

  const windows = await json('/api/sofascore', {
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

test('autoriza sem senha, liga o link do jogo escolhido e permite revogar o aparelho', async () => {
  const disabled = await fetch(`${origin}/api/remote/request`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: 'android-test-device', name: 'Celular teste', platform: 'Android' })
  });
  assert.equal(disabled.status, 403);

  const selectedUrl = 'https://www.sofascore.com/pt/football/match/remoto-visitante/remote-game-2#id:remote-game-2';
  const initial = await json('/api/state');
  initial.games.items[1].sofascore.url = selectedUrl;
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

  const phoneUrl = 'https://www.sofascore.com/pt/football/match/remoto-nova-partida/remote-phone#id:remote-phone';
  const linked = await json('/api/remote/link', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${approved.token}` },
    body: JSON.stringify({ targetGameId: 'game_2', url: phoneUrl })
  });
  assert.equal(linked.changed, true);
  assert.equal(linked.assignment.url, phoneUrl);
  assert.ok(linked.assignment.urlRevision > heartbeat.assignment.urlRevision);
  const state = await json('/api/state');
  assert.equal(state.games.items[1].sofascore.url, phoneUrl);
  assert.equal(state.games.items[1].sofascore.urlUpdatedBy, 'device:android-test-device');
  assert.equal(state.games.items[0].match.scoreHome, 0);
  const oldRoute = await fetch(`${origin}/api/remote/flashscore`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${approved.token}` }, body: '{}'
  });
  assert.equal(oldRoute.status, 404, 'a leitura do Flashscore pelo celular saiu');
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
  assert.equal(game.sofascore.sync.additionalTime, true);
  assert.equal(game.sofascore.sync.homeTeam, true);
  assert.equal(game.sofascore.sync.awayTeam, true);
  assert.equal(game.teams.home.source, 'sofascore');
  assert.equal(game.teams.away.source, 'sofascore');
  assert.equal(game.match.competitionSource, 'sofascore');
});

test('backup 1.0.27 com Banco só na casa vira catalog/manual', async () => {
  const backup = await json('/api/state');
  const game = backup.games.items[0];
  game.sofascore.sync = { ...game.sofascore.sync, teams: false, clock: false };
  delete game.sofascore.sync.homeTeam; delete game.sofascore.sync.awayTeam; delete game.sofascore.sync.additionalTime;
  game.teams.home.catalogTeamId = 'flamengo'; game.teams.away.catalogTeamId = '';
  delete game.teams.home.source; delete game.teams.away.source; delete backup.visuals.mainId;
  backup.visuals.activeId = 'visual_2';
  const restored = await jsonPost('/api/state', backup);
  const migrated = restored.games.items[0];
  assert.equal(migrated.teams.home.source, 'catalog');
  assert.equal(migrated.teams.away.source, 'manual');
  assert.equal(migrated.sofascore.sync.homeTeam, false);
  assert.equal(migrated.sofascore.sync.awayTeam, false);
  assert.equal(migrated.sofascore.sync.additionalTime, false);
  assert.equal(restored.visuals.mainId, 'visual_2');
});

// Estado salvo antes da simplificação (Flashscore e 365Scores): carrega sem erro e tudo passa para o SofaScore.
test('estado de antes da simplificação: escolhas do Flashscore viram SofaScore e o bloco antigo sai', async () => {
  const original = await json('/api/state');
  const backup = JSON.parse(JSON.stringify(original));
  const [game, second] = backup.games.items;
  game.flashscore = { url: 'https://www.flashscore.com.br/jogo/futebol/a/b/?mid=antigo', sync: { scorerAuto: false, subAuto: true, cardAuto: false, stats: false } };
  game.feedSources = { ...game.feedSources, score: 'flashscore', clock: 'flashscore', stats: 'scores365' };
  game.teams.home.source = 'flashscore';
  game.lineups.away.source = 'flashscore';
  game.match.competitionSource = 'flashscore';
  second.flashscore = { url: 'https://www.sofascore.com/pt/football/match/casa-fora/guardado#id:guardado' };
  second.sofascore = { ...second.sofascore, url: '', feederMode: 'device', feederDeviceId: 'celular' };
  backup.flashscore = { url: 'qualquer' };
  const restored = await jsonPost('/api/state', backup);
  const [migrated, migratedSecond] = restored.games.items;
  assert.equal('flashscore' in restored, false);
  assert.equal('flashscore' in migrated, false);
  assert.deepEqual([migrated.feedSources.score, migrated.feedSources.clock, migrated.feedSources.stats], ['sofascore', 'sofascore', 'sofascore']);
  assert.deepEqual([migrated.teams.home.source, migrated.lineups.away.source, migrated.match.competitionSource], ['sofascore', 'sofascore', 'sofascore']);
  const sync = migrated.sofascore.sync;
  assert.deepEqual([sync.scorerAuto, sync.subAuto, sync.cardAuto, sync.stats], [false, true, false, false], 'chaves de automação do painel continuam como estavam');
  assert.equal(migratedSecond.sofascore.url, 'https://www.sofascore.com/pt/football/match/casa-fora/guardado#id:guardado', 'link do SofaScore guardado no lugar antigo passa para o SofaScore');
  assert.equal(migratedSecond.sofascore.feederMode, 'auto', 'aparelhos não alimentam mais: volta para Automático');
  await jsonPost('/api/state', original);
});

test('mainId inválido ou de cena excluída cai para a primeira cena', async () => {
  const state = await jsonPost('/api/patch', { visuals: { mainId: 'nao_existe' } });
  assert.equal(state.visuals.mainId, state.visuals.items[0].id);
});

async function prepareSofaScoreGame(mid, extra = {}) {
  const url = `https://www.sofascore.com/pt/football/match/casa-fora/${mid}#id:${mid}`;
  await jsonPost('/api/patch', { sofascore: { url } });
  if (Object.keys(extra).length) await jsonPost('/api/patch', extra);
  return reading => jsonPost('/api/sofascore', { url, ...reading });
}

test('casa do Banco e visitante do SofaScore: só o visitante muda de nome', async () => {
  const read = await prepareSofaScoreGame('lados', {
    sofascore: { sync: { homeTeam: false } },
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
  const read = await prepareSofaScoreGame('acrescimo', { sofascore: { sync: { additionalTime: false } }, match: { additionalTime: 5 } });
  await read({ period: '2º tempo', clock: '47:10', additionalTime: 2 });
  const state = await json('/api/state');
  assert.equal(state.match.additionalTime, 5);
  assert.equal(state.match.clock.seconds, 2830);
});

test('valor manual permanece mesmo com leitura logo depois do clique', async () => {
  const read = await prepareSofaScoreGame('manual');
  await jsonPost('/api/patch', { match: { scoreHome: 3 }, sofascore: { sync: { score: false } } });
  await read({ scoreHome: 1, scoreAway: 0 });
  assert.equal((await json('/api/state')).match.scoreHome, 3);
  await jsonPost('/api/patch', { sofascore: { sync: { score: true } } });
  await read({ scoreHome: 1, scoreAway: 0 });
  assert.equal((await json('/api/state')).match.scoreHome, 1);
});

test('menu do painel tem as sete áreas na ordem e nomes únicos', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  const menu = html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/)[0];
  const targets = [...menu.matchAll(/data-page-target="([a-z]+)"/g)].map(match => match[1]);
  assert.deepEqual(targets, ['live', 'mesa', 'prepare', 'scenes', 'library', 'obsremove', 'settings']);
  for (const label of ['Ao vivo', 'Mesa', 'Preparar jogo', 'Cenas do OBS', 'Banco esportivo', 'OBS', 'Ajustes']) assert.match(menu, new RegExp(`>${label}<`));
  assert.doesNotMatch(menu, />Partidas</);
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
    'id="playLineupSequence"', 'id="showLineupBoard"', 'id="showLineupBoth"', 'id="replayLineup"', 'id="hideLineup"',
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
    'data-source="sofascore"', 'data-source="catalog"', 'data-source="manual"',
    'id="teamSearchHome"', 'id="teamSearchAway"', 'id="competitionSearch"', 'id="teamSuggestHome"', 'id="teamSuggestAway"',
    'data-bind="match.clock.displayMode"', 'data-bind="match.clock.mode"', 'id="lineupSourceMode"', 'id="addGame"'
  ];
  for (const fragment of required) assert.ok(prepare.includes(fragment), `falta ${fragment} em Preparar jogo`);
  for (const removed of ['id="catalogHomeTeam"', 'id="applyCatalogGame"', 'manual-identity-panel']) assert.ok(!html.includes(removed), `${removed} deveria ter saído`);
  assert.match(html, /js\/prepare\.js/);
});

test('Cenas do OBS tem lista com cena principal; sem escolha de modelo nem ajustes do placar antigo', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  const scenes = pageSection(html, 'scenes');
  for (const fragment of ['id="sceneList"', 'id="makeMainScene"', 'data-scene-panel="scoreboard"', 'data-scene-panel="lineup"', 'data-scene-panel="background"',
    'data-visual-field="x"', 'data-visual-field="scale"', 'id="visualTvOptions"', 'id="copyVisualUrl"']) {
    assert.ok(scenes.includes(fragment), `falta ${fragment} em Cenas do OBS`);
  }
  for (const fragment of ['data-scene-panel="penalties"', 'data-visual-field="penaltyX"', 'data-visual-field="width"', 'penalties.homeBarColor', 'visual.fontSharpness', 'data-scoreboard-preset', 'data-lineup-visual-field']) {
    assert.ok(!html.includes(fragment), `sobrou ${fragment}`);
  }
  assert.match(html, /js\/scenes\.js/);
});

test('Ajustes: Cloudflare no topo e opções raras em Avançado', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  const settings = pageSection(html, 'settings');
  const order = ['id="startRemotePanel"', 'windows-feeder-card', 'id="exportState"', 'id="settingsAdvanced"'].map(fragment => settings.indexOf(fragment));
  assert.ok(order.every(index => index >= 0), `faltam elementos: ${order}`);
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'ordem errada em Ajustes');
  const advanced = settings.slice(settings.indexOf('id="settingsAdvanced"'));
  for (const fragment of ['data-bind="remote.enabled"', 'id="remotePendingList"', 'id="remoteApprovedList"', 'id="resetState"']) {
    assert.ok(advanced.includes(fragment), `${fragment} deveria estar em Avançado`);
  }
});

test('link novo volta a receber placar e relógio do SofaScore mesmo após edição manual', async () => {
  const read = await prepareSofaScoreGame('semana1', { sofascore: { sync: { homeTeam: false } }, teams: { home: { name: 'FLAMENGO BANCO' } } });
  await read({ scoreHome: 1, scoreAway: 0, period: '2º tempo', clock: '60:00' });
  await jsonPost('/api/patch', { match: { scoreHome: 3, additionalTime: 4 }, teams: { away: { redCards: 2 } },
    sofascore: { sync: { score: false, clock: false, period: false, redCards: false, additionalTime: false } } });
  const nextUrl = 'https://www.sofascore.com/pt/football/match/casa-fora/semana2#id:semana2';
  await jsonPost('/api/patch', { sofascore: { url: nextUrl } });
  await jsonPost('/api/sofascore', { url: nextUrl, homeName: 'Outro', awayName: 'Rival', scoreHome: 2, scoreAway: 1, period: '1º tempo', clock: '30:00', additionalTime: 1, redCardsHome: 0, redCardsAway: 1 });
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

test('escalação tem fonte por lado: casa do Banco e visitante do SofaScore', async () => {
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/banco-flash/fonte-por-lado#id:fonte-por-lado';
  const positions = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'];
  const players = prefix => positions.map((position, index) => ({ number: String(index + 1), name: `${prefix} ${index + 1}`, position }));
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: selectedUrl } })
  });
  await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lineups: { home: { source: 'catalog', coach: 'Técnico do Banco', starters: players('Banco') }, away: { source: 'sofascore' } } })
  });
  await json('/api/sofascore', {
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
  assert.equal(state.lineups.away.source, 'sofascore');
  assert.equal(state.lineups.home.coach, 'Técnico do Banco');
  assert.equal(state.lineups.home.starters[0].name, 'Banco 1');
  assert.equal(state.lineups.away.coach, 'Técnico Fora');
  assert.equal(state.lineups.away.starters[0].name, 'Flash fora 1');
  assert.equal(state.lineups.sourceMode, 'mixed');
  assert.equal(state.lineups.sync, true);

  const changed = await json('/api/patch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: 'https://www.sofascore.com/pt/football/match/outro-jogo/fonte-por-lado-2#id:fonte-por-lado-2' } })
  });
  assert.equal(changed.lineups.home.starters[0].name, 'Banco 1');
  assert.equal(changed.lineups.away.starters[0].name, '');
  assert.equal(changed.lineups.away.source, 'sofascore');
});

test('escalação antiga sem fonte por lado herda o modo do jogo', async () => {
  const cases = [
    [{ sourceMode: 'catalog', sync: false }, 'catalog'],
    [{ sync: false }, 'manual'],
    [{ sourceMode: 'sofascore', sync: true }, 'sofascore']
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
    assert.equal(lineups.sync, expected === 'sofascore');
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
  assert.equal(state.visuals.items[1].modules.scoreboard.template, 'tv');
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
  assert.ok(control.includes('<select id="visualScoreboardTemplate"><option value="tv">Modelo TV Globo</option><option value="linha">Modelo Linha</option><option value="geometrico">Modelo Geométrico</option><option value="soma">Modelo Soma</option><option value="sportv">Modelo SporTV</option></select>'));
  for (const id of ['visualTvOptions', 'visualTvOpenOnEnter', 'visualTvTextFont', 'visualTvNumberFont']) assert.match(control, new RegExp(`id="${id}"`));
});

test('autor do gol: pedido guardado e limpo', async () => {
  let state = await json('/api/state');
  assert.deepEqual(state.visual.scorerShow, { id: 0, side: 'home', catalogPlayerId: '', number: '', name: '', withGoal: false, ownGoal: false });
  state = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { scorerShow: { id: 5, side: 'meio', catalogPlayerId: '../x', number: '10123', name: 'A'.repeat(200) } } }) });
  const show = state.visual.scorerShow;
  assert.equal(show.id, 5);
  assert.equal(show.side, 'home');
  assert.ok(show.number.length <= 4);
  assert.ok(show.name.length <= 80);
  assert.match(show.catalogPlayerId, /^[a-z0-9_-]*$/);
  state = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { scorerShow: { id: 6, side: 'away', catalogPlayerId: 'player_10', number: '10', name: 'Arrascaeta' } } }) });
  assert.deepEqual(state.visual.scorerShow, { id: 6, side: 'away', catalogPlayerId: 'player_10', number: '10', name: 'Arrascaeta', withGoal: false, ownGoal: false });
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
  assert.deepEqual(saved.visual.cardShow, { id: 5, side: 'home', type: 'yellow', catalogPlayerId: 'player_1', number: '1234', name: 'Arrascaeta', role: '', suspended: false });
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
  // Substituição manual enviada depois de uma leva automática em events não deve reaproveitar o events antigo (ex.: lado oposto).
  await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { subShow: { id: 8, side: 'away', pairs: [{ outNumber: '11', outName: 'Rodrygo', inNumber: '15', inName: 'Güler' }], events: [{ side: 'away', pairs: [{ outNumber: '11', outName: 'Rodrygo', inNumber: '15', inName: 'Güler' }] }] } } }) });
  const manualAfterAuto = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { subShow: { id: 9, side: 'home', pairs: [{ outNumber: '9', outName: 'Lewandowski', inNumber: '6', inName: 'Gavi' }] } } }) });
  assert.equal(manualAfterAuto.visual.subShow.side, 'home');
  assert.deepEqual(manualAfterAuto.visual.subShow.events, [{ side: 'home', pairs: [{ outNumber: '9', outName: 'Lewandowski', inNumber: '6', inName: 'Gavi' }] }]);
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
  const selectedUrl = 'https://www.sofascore.com/pt/football/match/leverkusen-freiburg/acrescimos#id:acrescimos';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: selectedUrl }, match: { additionalTime: 5 } })
  });

  // 1) Leitura em minutos ("88'"): inicia countup e preserva a segunda leitura no mesmo minuto sem zerar startedAt.
  await json('/api/sofascore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, period: '2º Tempo', clock: "88'", clockPrecision: 'minutes', additionalTime: 0 })
  });
  const first = await json('/api/state');
  assert.equal(first.match.period, 'SECOND_HALF');
  assert.equal(first.match.clock.seconds, 87 * 60, "88' = 88º minuto em andamento: começa em 87:00");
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

  await json('/api/sofascore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, period: '2º Tempo', clock: "88'", clockPrecision: 'minutes' })
  });
  const sameMinute = await json('/api/state');
  assert.equal(sameMinute.match.clock.startedAt, backdated, 'mantém startedAt quando o minuto ainda é 88');

  // 2) Acréscimos ("90+3'" e "90+3:18") mesmo sem texto explícito de período após 4 leituras seguidas:
  for (const reading of ["90+1'", "90+2'", "90+3'", '90+3:18']) {
    await json('/api/sofascore', {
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
  await json('/api/sofascore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: selectedUrl, period: 'Encerrado', clock: '' })
  });
  const finished = await json('/api/state');
  assert.equal(finished.match.period, 'FINISHED');
  assert.equal(finished.match.clock.running, false);
});

test('placa de acréscimo (+9) não soma minutos ao relógio base (90:00)', async () => {
  const matchUrl = 'https://www.sofascore.com/pt/football/match/fluminense-santos/flu-san#id:flu-san';
  await json('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sofascore: { url: matchUrl } })
  });
  await json('/api/sofascore', {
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

test('escalação automática do SofaScore casa time, titulares, reservas e técnico com o Banco esportivo', async () => {
  await jsonPost('/api/patch', {
    catalog: {
      teams: [{
        id: 'leverkusen',
        name: 'Bayer Leverkusen',
        abbr: 'LEV',
        externalIds: { sofascore: '4jcj2zMd' },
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

  const send = await prepareSofaScoreGame('lev001');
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

test('gols automáticos com autor: toca gol com autor imediato, espera até 5 s quando o nome atrasa e respeita o botão Automático', async () => {
  await jsonPost('/api/patch', {
    catalog: {
      teams: [{
        id: 'leverkusen',
        name: 'Bayer Leverkusen',
        abbr: 'LEV',
        externalIds: { sofascore: '4jcj2zMd' },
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

  const send = await prepareSofaScoreGame('lev_goals_01');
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
  await jsonPost('/api/patch', { sofascore: { sync: { scorerAuto: false } } });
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
  assert.equal(current.sofascore.lastScorer.side, 'away');
  assert.equal(current.sofascore.lastScorer.name, 'Grifo V.');
});

test('substituições automáticas: atualiza escalação em levas, emite subShow quando Automático está ligado e painel tem os botões Automático', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  assert.match(html, /id="scorerAuto"/, 'painel deve ter o botão Automático na linha de Autor do gol');
  assert.match(html, /id="subAuto"/, 'painel deve ter o botão Automático na linha de Substituição');

  const send = await prepareSofaScoreGame('lev_subs_01');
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
  await jsonPost('/api/patch', { sofascore: { sync: { subAuto: false } } });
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
  await jsonPost('/api/patch', { sofascore: { sync: { subAuto: true } } });
});

test('substituições automáticas simultâneas de mandante e visitante: emite subShow com events para ambos os lados sem sobrescrita', async () => {
  const send = await prepareSofaScoreGame('simultaneous_subs_01');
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

test('substituições retroativas e correção de minutos: suprime animações na conexão inicial e ignora mudança de minuto do SofaScore', async () => {
  const send = await prepareSofaScoreGame('retroactive_subs_01');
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

  // 3ª leitura: SofaScore corrige o minuto da substituição do Jota para 77'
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
  assert.ok(html.includes('js/round-feed.js?v=1.0.186'));
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.ok(!html.includes('?v=1.0.51') && !overlay.includes('?v=1.0.51'));
});

test('apresentação: data, hora e cidade do time limpas no jogo; cidade guardada no Banco', async () => {
  const state = await json('/api/state');
  const items = state.games.items.map((game, index) => index === 0 ? { ...game, match: { ...game.match, date: '  SÁB 26 ABR 2025  ', time: ' 16:00 ' }, teams: { ...game.teams, home: { ...game.teams.home, city: '  Rio de Janeiro - RJ ' } } } : game);
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ games: { ...state.games, items } }) });
  const game = saved.games.items[0];
  assert.deepEqual([game.match.date, game.match.time, game.teams.home.city, game.teams.away.city], ['SÁB 26 ABR 2025', '16:00', 'Rio de Janeiro - RJ', '']);
  const withTeam = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catalog: { teams: [{ id: 'pal', name: 'Palmeiras', abbr: 'PAL', city: ' São Paulo - SP ' }] } }) });
  assert.equal(withTeam.catalog.teams.find(team => team.id === 'pal').city, 'São Paulo - SP');
});

test('arbitragem (Modelo TV): servidor normaliza o pedido e o painel tem a aba e o cartão', async () => {
  const odd = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { officialsShow: { id: 5, action: 'x', seconds: 500, fixed: 1 } } }) });
  assert.deepEqual(odd.visual.officialsShow, { id: 5, action: 'hide', seconds: 120, fixed: true });
  const plain = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { officialsShow: { id: 6, action: 'show', seconds: 0, fixed: false } } }) });
  assert.deepEqual(plain.visual.officialsShow, { id: 6, action: 'show', seconds: 10, fixed: false });
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/data-live-art="officials"/, /id="officialsShow"/, /id="officialsSeconds"/, /id="officialsFixed"/, /id="officialsHide"/, /id="officialsEmpty"/]) assert.match(control, pattern);
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.match(overlay, /tv-officials.js/);
});

test('duração do tempo e da prorrogação: servidor guarda por jogo (1 a 60, padrão 45 e 15) e o painel tem os campos', async () => {
  const save = async match => {
    const state = await json('/api/state');
    const items = state.games.items.map((item, index) => index === 0 ? { ...item, match: { ...item.match, ...match } } : item);
    return (await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ games: { ...state.games, items } }) })).games.items[0].match;
  };
  let match = await save({ halfMinutes: 20, extraMinutes: 5 });
  assert.deepEqual([match.halfMinutes, match.extraMinutes], [20, 5]);
  match = await save({ halfMinutes: 99, extraMinutes: 'x' });
  assert.deepEqual([match.halfMinutes, match.extraMinutes], [60, 15]);
  match = await save({ halfMinutes: 0, extraMinutes: -3 });
  assert.deepEqual([match.halfMinutes, match.extraMinutes], [45, 15]);
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/data-bind="match.halfMinutes"/, /data-bind="match.extraMinutes"/]) assert.match(control, pattern);
});

test('cores dos times: com a chave ligada o Banco manda (SofaScore não sobrescreve e o jogo segue o Banco)', async () => {
  const post = body => json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let state = await json('/api/state');
  assert.equal(state.settings.teamColorsBank, true, 'ligada por padrão');
  const bankTeam = { id: 'team_cores', name: 'Time Cores', abbr: 'TCO', primary: '#112233', secondary: '#445566', textColor: '#ffffff', crest: '', placeId: 'world' };
  state = await post({ catalog: { ...state.catalog, teams: [...state.catalog.teams, bankTeam] } });
  const url = 'https://www.sofascore.com/pt/football/match/time-cores-outro/xyz#id:777001';
  const items = state.games.items.map((game, index) => index === 0 ? { ...game, sofascore: { ...game.sofascore, url }, teams: { ...game.teams, home: { ...game.teams.home, name: 'Time Cores', catalogTeamId: 'team_cores', source: 'catalog', primary: '#000000' } } } : game);
  state = await post({ games: { ...state.games, items } });
  const home = () => state.games.items[0].teams.home;
  assert.deepEqual([home().primary, home().secondary, home().textColor], ['#112233', '#445566', '#ffffff'], 'jogo ligado puxa as cores do Banco');
  const feed = { url, provider: 'sofascore', homeName: 'Time Cores', awayName: 'Outro', homeColors: { primary: '#ff0000', secondary: '#00ff00', text: '#00ff00' } };
  await json('/api/sofascore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(feed) });
  state = await json('/api/state');
  assert.equal(home().primary, '#112233', 'SofaScore não sobrescreve time ligado ao Banco');
  // Corrigir no Banco: o jogo acompanha.
  state = await post({ catalog: { ...state.catalog, teams: state.catalog.teams.map(team => team.id === 'team_cores' ? { ...team, primary: '#000000' } : team) } });
  assert.equal(home().primary, '#000000');
  // Chave desligada: como antes (o SofaScore escreve as cores no jogo).
  state = await post({ settings: { ...state.settings, teamColorsBank: false } });
  await json('/api/sofascore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(feed) });
  state = await json('/api/state');
  assert.equal(home().primary, '#ff0000');
  await post({ settings: { ...state.settings, teamColorsBank: true } });
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  assert.match(control, /data-bind="settings.teamColorsBank"/);
});

test('placar embaixo (Modelo TV): servidor normaliza o pedido e a chave do automático; painel tem a aba e o cartão', async () => {
  const post = body => json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const odd = await post({ visual: { lowScoreShow: { id: 7, action: 'x', seconds: 500, fixed: 1 } } });
  assert.deepEqual(odd.visual.lowScoreShow, { id: 7, action: 'hide', seconds: 120, fixed: true });
  assert.equal(odd.visual.lowScoreAuto, true, 'automático ligado por padrão');
  const off = await post({ visual: { lowScoreAuto: false, lowScoreShow: { id: 8, action: 'show', seconds: 0 } } });
  assert.deepEqual([off.visual.lowScoreAuto, off.visual.lowScoreShow.seconds], [false, 10]);
  await post({ visual: { lowScoreAuto: true } });
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/data-live-art="lowscore"/, /id="lowScoreShow"/, /id="lowScoreSeconds"/, /id="lowScoreFixed"/, /id="lowScoreHide"/, /data-bind="visual.lowScoreAuto"/]) assert.match(control, pattern);
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.match(overlay, /tv-lowscore.js/);
});

test('textos (Modelo TV): servidor normaliza o GC de nome e o lower third; painel tem a aba e os cartões', async () => {
  const post = body => json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const saved = await post({ visual: {
    nameShow: { id: 3, action: 'show', seconds: 500, fixed: 1, name: 'N'.repeat(90), line: 'L'.repeat(120) },
    textShow: { id: 4, action: 'x', seconds: 0, fixed: false, topic: 'T'.repeat(80), body: 'B'.repeat(300) }
  } });
  assert.deepEqual(saved.visual.nameShow, { id: 3, action: 'show', seconds: 120, fixed: true, name: 'N'.repeat(60), line: 'L'.repeat(80), side: 'home', position: 'auto', people: [], style: 'reporter' });
  assert.deepEqual(saved.visual.textShow, { id: 4, action: 'hide', seconds: 10, fixed: false, topic: 'T'.repeat(50), body: 'B'.repeat(160), top: '', side: '' });
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/data-live-art="name"/, /id="nameShowName"/, /id="nameShowLine"/, /id="nameShowButton"/, /id="nameHideButton"/, /id="textShowTopic"/, /id="textShowBody"/, /id="textShowButton"/, /id="textHideButton"/]) assert.match(control, pattern);
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.match(overlay, /tv-texts.js/);
});

test('faixa de escalação (Modelo TV): servidor normaliza o pedido; botão no painel; script no overlay', async () => {
  const post = body => json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.deepEqual((await post({ visual: { lineupBarShow: { id: 5.7, action: 'show', mode: 'both' } } })).visual.lineupBarShow, { id: 5, action: 'show', mode: 'both' });
  assert.deepEqual((await post({ visual: { lineupBarShow: { id: 6, action: 'x', mode: 'nada' } } })).visual.lineupBarShow, { id: 6, action: 'hide', mode: 'home' });
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  assert.match(control, /id="showLineupBar"/);
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.match(overlay, /tv-lineup-bar.js/);
});

test('próximos jogos (Modelo TV): servidor normaliza o pedido; painel tem a aba e o cartão', async () => {
  const post = body => json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const saved = await post({ visual: { nextShow: { id: 9, action: 'show', seconds: 0, fixed: 1, games: [{ homeId: 'a', awayId: 'b', when: 'Sábado 16:00' }, { homeId: 'c', awayId: 'd' }, 'x', { homeId: 'e', awayId: 'f', when: 'D'.repeat(40) }, { homeId: 'g', awayId: 'h' }, { homeId: 'i', awayId: 'j' }], title: 'T'.repeat(60), when: 'W'.repeat(60) } } });
  // Até 4 jogos (Geométrico), cada um com o seu dia e hora (até 30 letras).
  assert.deepEqual(saved.visual.nextShow, { id: 9, action: 'show', seconds: 10, fixed: true, games: [{ homeId: 'a', awayId: 'b', when: 'Sábado 16:00' }, { homeId: 'c', awayId: 'd', when: '' }, { homeId: 'e', awayId: 'f', when: 'D'.repeat(30) }, { homeId: 'g', awayId: 'h', when: '' }, { homeId: 'i', awayId: 'j', when: '' }], title: 'T'.repeat(40), when: 'W'.repeat(40) });
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/data-live-art="next"/, /id="nextTeamList"/, /id="nextHome1"/, /id="nextAway2"/, /id="nextTitle"/, /id="nextWhen"/, /id="nextShowButton"/, /id="nextHideButton"/]) assert.match(control, pattern);
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.match(overlay, /tv-next.js/);
});

test('promo de evento (Modelo TV): servidor normaliza o pedido; painel tem a aba e o cartão', async () => {
  const post = body => json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const saved = await post({ visual: { promoShow: { id: 11, action: 'show', seconds: 999, fixed: 0, logo, title: 'T'.repeat(60), line: 'L'.repeat(70) } } });
  assert.deepEqual(saved.visual.promoShow, { id: 11, action: 'show', seconds: 120, fixed: false, logo, title: 'T'.repeat(40), line: 'L'.repeat(50) });
  const bad = await post({ visual: { promoShow: { id: 12, action: 'show', logo: 'javascript:alert(1)' } } });
  assert.equal(bad.visual.promoShow.logo, '', 'logo que não é imagem é descartado');
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/data-live-art="promo"/, /id="promoLogoFile"/, /id="promoTitle"/, /id="promoLine"/, /id="promoShowButton"/, /id="promoHideButton"/]) assert.match(control, pattern);
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.match(overlay, /tv-promo.js/);
});

test('entrevista e resultado (Modelo TV): servidor normaliza os pedidos; painel tem os cartões', async () => {
  const post = body => json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const saved = await post({ visual: {
    interviewShow: { id: 21, action: 'show', side: 'x', name: 'N'.repeat(80), role: 'R'.repeat(60), seconds: 0, fixed: 1 },
    resultShow: { id: 22, action: 'show', mode: 'other', homeId: 'team_a', awayId: 'team_b', homeScore: '150', awayScore: 'x', body: 'B'.repeat(200), title: 'T'.repeat(80), seconds: 5 }
  } });
  assert.deepEqual(saved.visual.interviewShow, { id: 21, action: 'show', seconds: 10, fixed: true, name: 'N'.repeat(60), role: 'R'.repeat(40), side: 'home', position: 'auto', people: [] });
  assert.deepEqual(saved.visual.resultShow, { id: 22, action: 'show', seconds: 5, fixed: false, body: 'B'.repeat(160), title: 'T'.repeat(60), mode: 'other', homeId: 'team_a', awayId: 'team_b', homeScore: 99, awayScore: '', scorer: '', scorerHome: '', scorerAway: '', finished: false });
  // Até 3 pessoas; sem nome sai; lado e posição validados.
  const many = await post({ visual: { interviewShow: { id: 24, action: 'show', people: [
    { name: 'A', role: 'Goleiro', side: 'away', position: 'center' }, { name: '', role: 'x' }, { name: 'B', side: 'x', position: 'meio' },
    { name: 'C' }, { name: 'D' }
  ] } } });
  assert.deepEqual(many.visual.interviewShow.people, [
    { name: 'A', role: 'Goleiro', side: 'away', position: 'center' }, { name: 'B', role: '', side: 'home', position: 'auto' },
    { name: 'C', role: '', side: 'home', position: 'auto' }
  ]);
  const plain = await post({ visual: { resultShow: { id: 23, action: 'show', mode: 'qualquer' } } });
  assert.equal(plain.visual.resultShow.mode, 'game');
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/id="interviewSide"/, /id="interviewPlayer"/, /id="interviewName"/, /id="interviewRole"/, /id="interviewShowButton"/, /id="resultMode"/, /id="resultHome"/, /id="resultBody"/, /id="resultShowButton"/, /id="resultHideButton"/]) assert.match(control, pattern);
});

test('escudo de seleção: Banco guarda a chave (padrão nas seleções) e o corte da bandeira', async () => {
  const state = await json('/api/state');
  const teams = [...state.catalog.teams.filter(team => !['sel_a', 'sel_b', 'sel_c'].includes(team.id)),
    { id: 'sel_a', name: 'China', abbr: 'CHN', type: 'national', placeId: 'other' },
    { id: 'sel_b', name: 'Clube', abbr: 'CLU', type: 'club', placeId: 'other' },
    { id: 'sel_c', name: 'Livre', abbr: 'LIV', type: 'club', placeId: 'other', flagShield: true, flagPosition: 'custom', flagPositionX: 150 },
    { id: 'sel_d', name: 'Errado', abbr: 'ERR', type: 'national', placeId: 'other', flagShield: false, flagPosition: 'qualquer' }];
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catalog: { ...state.catalog, teams } }) });
  const pick = id => { const team = saved.catalog.teams.find(item => item.id === id); return [team.flagShield, team.flagPosition, team.flagPositionX]; };
  assert.deepEqual(pick('sel_a'), [true, 'auto', 0]);
  assert.deepEqual(pick('sel_b'), [false, 'auto', 0]);
  assert.deepEqual(pick('sel_c'), [true, 'custom', 100]);
  assert.deepEqual(pick('sel_d'), [false, 'auto', 0]);
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/id="catalogTeamFlagShield"/, /id="catalogTeamFlagPosition"/, /value="right">Direita/, /value="custom">Livre/, /id="catalogTeamFlagX"/, /flag-shield.js/]) assert.match(control, pattern);
  assert.match(await fetch(`${origin}/overlay.html`).then(response => response.text()), /flag-shield.js/);
});

test('público no estádio (Modelo TV): servidor normaliza o pedido; painel tem o cartão', async () => {
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { crowdShow: { id: 31, action: 'show', title: 'T'.repeat(50), line: 'L'.repeat(40), number: '40.570', seconds: 0 } } }) });
  assert.deepEqual(saved.visual.crowdShow, { id: 31, action: 'show', seconds: 10, fixed: false, title: 'T'.repeat(40), line: 'L'.repeat(30), number: '40.570' });
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/id="crowdTitle"/, /id="crowdLine"/, /id="crowdNumber"/, /id="crowdShowButton"/, /id="crowdHideButton"/]) assert.match(control, pattern);
});

test('próximo jogo no centro (Modelo TV): servidor normaliza o pedido; painel tem o cartão', async () => {
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { matchupShow: { id: 41, action: 'show', homeId: 'a', awayId: 'b', homeName: 'H'.repeat(50), top: 'T'.repeat(70), bottomMode: 'x', when: 'Domingo', tag: 'Ao vivo', free: 'Livre', seconds: 0 } } }) });
  assert.deepEqual(saved.visual.matchupShow, { id: 41, action: 'show', seconds: 10, fixed: false, homeName: 'H'.repeat(40), awayName: '', top: 'T'.repeat(60), when: 'Domingo', tag: 'Ao vivo', free: 'Livre', homeId: 'a', awayId: 'b', bottomMode: 'when' });
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/id="muHome"/, /id="muAway"/, /id="muHomeName"/, /id="muTop"/, /id="muBottomMode"/, /value="now">Agora/, /id="muTag"/, /id="muFree"/, /id="muShowButton"/]) assert.match(control, pattern);
});

test('enquete (Modelo TV): servidor normaliza o pedido; painel tem o cartão', async () => {
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { pollShow: { id: 51, action: 'show', question: 'Q'.repeat(90), options: [{ label: 'A', value: '43,16' }, { label: 'B', value: '34,15' }, { label: 'C', value: '1' }, { label: 'D', value: '2' }, { label: 'E', value: '3' }], qr: 'javascript:x', qrText: 'Vote' } } }) });
  assert.equal(saved.visual.pollShow.question, 'Q'.repeat(80));
  assert.equal(saved.visual.pollShow.options.length, 4, 'no máximo 4 opções');
  assert.deepEqual(saved.visual.pollShow.options[0], { label: 'A', value: '43,16' });
  assert.equal(saved.visual.pollShow.qr, '', 'QR que não é imagem é descartado');
  const control = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const pattern of [/id="pollQuestion"/, /id="pollLabel4"/, /id="pollValue4"/, /id="pollQrFile"/, /id="pollQrText"/, /id="pollShowButton"/, /id="pollHideButton"/]) assert.match(control, pattern);
});
