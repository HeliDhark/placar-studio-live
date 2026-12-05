'use strict';

// Botões (Stream Deck, Ampligame): comandos, chave, toque duplo, painel e arquivos. Nada usa a porta 4567.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { create, COMMANDS, patchFor, scriptFor, panelRules } = require('../botoes');

const root = path.resolve(__dirname, '..');
const plain = value => JSON.parse(JSON.stringify(value));
const loaded = panelRules(root);
const command = id => COMMANDS.find(item => item.id === id);
const build = (sofascore = {}) => ({
  games: { activeId: 'game_2', items: [{ id: 'game_1', match: { scoreHome: 0, scoreAway: 0, clock: {} } }, { id: 'game_2', sofascore, match: { scoreHome: 1, scoreAway: 0, clock: { running: true, seconds: 10, startedAt: 1000, mode: 'countup' } } }] },
  visual: { scoreboardVisible: true, tableShow: { id: 5, action: 'hide', competitionId: 'c' }, introShow: { id: 0, action: 'hide' }, nameReveal: { id: 1, locked: false } }
});
const ask = (id, state = build(), options = {}) => plain(patchFor(command(id), state, { ...loaded, now: 61000, ...options }));

test('todo comando tem nome, id e arquivo próprios', () => {
  assert.equal(new Set(COMMANDS.map(item => item.id)).size, COMMANDS.length);
  assert.equal(new Set(COMMANDS.map(item => `${item.group}/${item.label}`)).size, COMMANDS.length);
  COMMANDS.forEach(item => { assert.match(item.id, /^[a-z0-9-]+$/); assert.doesNotMatch(item.label, /[\\/:*?"<>|]/); });
});

test('gol: só o jogo em uso; com o alimentador ligado o placar passa a manual, como no painel', () => {
  const { patch } = ask('gol-casa');
  assert.equal(patch.gamePatches.game_2.match.scoreHome, 2);
  assert.equal(patch.gamePatches.game_1, undefined);
  const auto = ask('gol-fora', build({ enabled: true, url: 'https://www.sofascore.com/pt/football/match/a-b/x#id:1', feederMode: 'auto', sync: { score: true } })).patch;
  assert.equal(auto.gamePatches.game_2.match.scoreAway, 1);
  assert.equal(auto.gamePatches.game_2.sofascore.sync.score, false);
  assert.equal(ask('tirar-gol-fora').patch.gamePatches.game_2.match.scoreAway, 0);
});

test('relógio, placar e trilha', () => {
  const clock = ask('relogio').patch.gamePatches.game_2.match.clock;
  assert.equal(clock.running, false);
  assert.equal(clock.seconds, 70);
  assert.deepEqual(ask('placar').patch, { visual: { scoreboardVisible: false } });
  assert.deepEqual(ask('trilha-fora').patch.visual.trackShow, { id: 61000, action: 'play', side: 'away' });
});

test('arte: repete o último conteúdo, retira se está no ar e avisa se nunca foi usada', () => {
  assert.deepEqual(ask('arte-table').patch.visual.tableShow, { id: 61000, action: 'show', competitionId: 'c' });
  assert.deepEqual(ask('arte-table', build(), { onAir: ['tableShow'] }).patch.visual.tableShow, { id: 61000, action: 'hide' });
  assert.match(ask('arte-intro').error, /painel primeiro/);
  assert.deepEqual(ask('limpar-artes', build(), { onAir: ['scoreboard', 'statShow', 'cupShow'] }).patch.visual, { statShow: { id: 61000, active: false }, cupShow: { id: 61000, action: 'hide' } });
});

function open(options = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-botoes-'));
  const sent = [];
  return { folder, sent, buttons: create({ folder, root, port: 48999, getState: () => build(), send: async patch => { sent.push(plain(patch)); }, onAir: () => [], ...options }) };
}

test('chave: guardada, conferida e trocada; arquivos com o endereço novo', () => {
  const { buttons, folder } = open();
  const key = new URL(buttons.address('gol-casa')).searchParams.get('chave');
  assert.ok(buttons.allowed(key));
  ['', 'x', key.slice(1), `${key}0`, null].forEach(value => assert.equal(buttons.allowed(value), false));
  const made = buttons.writeFiles();
  assert.equal(made.count, COMMANDS.length);
  const file = path.join(folder, 'botoes', 'Jogo', 'Gol casa.vbs');
  assert.ok(fs.readFileSync(file, 'utf8').includes(`/botao/gol-casa?chave=${key}`));
  buttons.newKey();
  assert.equal(buttons.allowed(key), false);
  buttons.writeFiles();
  assert.ok(!fs.readFileSync(file, 'utf8').includes(key));
});

test('toque duplo conta um só; comando que não existe é recusado', async () => {
  const { buttons, sent } = open();
  await Promise.all([buttons.run('gol-casa'), buttons.run('gol-casa')]);
  assert.equal(sent.length, 1);
  assert.equal((await buttons.run('apagar-tudo')).status, 404);
});

const panel = () => ({ body: '', writableEnded: false, on() {}, writeHead() {}, end(text) { this.body = text; this.writableEnded = true; } });
test('Mesa e OBS: um painel só recebe; sem painel avisa; a vinheta sai mesmo sem painel', async () => {
  const { buttons, sent } = open();
  assert.match((await buttons.run('replay')).message, /Abra o painel/);
  const [a, b] = [panel(), panel()];
  buttons.wait(a, true);
  buttons.wait(b, true);
  const asked = buttons.run('ar');
  assert.equal(a.body, '');
  const { event } = JSON.parse(b.body);
  assert.equal(event.id, 'ar');
  buttons.ack({ turn: event.turn, ok: true, message: 'Feito.' });
  assert.deepEqual(plain(await asked), { status: 200, ok: true, message: 'Feito.' });
  buttons.run('fade');
  const other = JSON.parse(a.body).event;
  buttons.ack({ turn: other.turn, ok: true });
  assert.equal((await buttons.run('vinheta-intervalo')).ok, true);
  assert.equal(sent[0].visual.vinhetaShow.kind, 'halftime');
});

test('arquivo pronto: sem janela e só o endereço local', () => {
  const text = scriptFor('http://127.0.0.1:1/botao/x?chave=1');
  assert.doesNotMatch(text, /Run|Shell|cmd/);
  assert.ok(text.includes('"GET", "http://127.0.0.1:1/botao/x?chave=1"'));
});

test('servidor: só o computador do placar, com chave; o programa compartilhado leva o arquivo, sem a chave', () => {
  const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert.match(server, /PACKAGE_FILES = \[[^\]]*'botoes\.js'/);
  const route = server.slice(server.indexOf("url.pathname.startsWith('/botao/')"), server.indexOf("url.pathname.startsWith('/botao/')") + 500);
  assert.match(route, /isLoopback\(req\) \|\| !localAccess/);
  assert.match(route, /buttons\.allowed/);
  assert.doesNotMatch(server, /addFolder\([^)]*botoes/);
});

test('botões: escalação casa, visitante, dois times e retirar na cena principal', () => {
  const base = build();
  base.visuals = { mainId: 'visual_1', activeId: 'visual_1', items: [{ id: 'visual_1', name: 'Cena 1', modules: { lineup: { showBench: false } } }] };
  const casa = ask('escalacao-casa', base);
  const lineup = casa.patch.visuals.items[0].modules.lineup;
  assert.equal(lineup.enabled, true);
  assert.equal(lineup.mode, 'home');
  assert.equal(lineup.presentation, 'sequence');
  assert.equal(lineup.showBench, false);
  assert.equal(ask('escalacao-fora', base).patch.visuals.items[0].modules.lineup.mode, 'away');
  const dois = ask('escalacao-dois', base).patch.visuals.items[0].modules.lineup;
  assert.deepEqual([dois.mode, dois.presentation], ['both', 'board']);
  const fora = ask('escalacao-retirar', base);
  assert.equal(fora.patch.visuals.items[0].modules.lineup.enabled, false);
  assert.equal(fora.patch.visual.lineupBarShow.action, 'hide');
});
