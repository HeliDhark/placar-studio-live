'use strict';

// Jogador Roblox: nicks, conta e imagem (com o Roblox de mentira), cadastro no Banco e busca.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { create, parseNicks } = require('../roblox-players');

const root = path.resolve(__dirname, '..');
const plain = value => JSON.parse(JSON.stringify(value));
const reply = (body, type = 'application/json') => ({ ok: true, status: 200, headers: { get: () => type }, json: async () => body, arrayBuffer: async () => Buffer.from('PNG') });

test('o programa compartilhado leva o arquivo do Roblox', () => {
  assert.match(fs.readFileSync(path.join(root, 'server.js'), 'utf8'), /PACKAGE_FILES = \[[^\]]*'roblox-players\.js'/);
});

test('nicks: um por linha, vírgula ou @; repetidos e inválidos saem', () => {
  assert.deepEqual(parseNicks('builderman\n@Roblox, ab ; BUILDERMAN nick com-traço Um_Nick9'), ['builderman', 'Roblox', 'nick', 'Um_Nick9']);
  assert.deepEqual(parseNicks(''), []);
});

test('busca: conta, imagem guardada, imagem ainda sendo gerada e nick que não existe', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-roblox-'));
  let thumbs = 0;
  const request = async url => {
    if (url.includes('usernames')) return reply({ data: [{ requestedUsername: 'builderman', id: 156, name: 'builderman', displayName: 'Construtor' }] });
    if (url.includes('avatar-bust')) { thumbs += 1; return reply({ data: [{ targetId: 156, state: thumbs === 1 ? 'Pending' : 'Completed', imageUrl: 'https://tr.rbxcdn.com/x' }] }); }
    return reply(null, 'image/png');
  };
  const roblox = create({ folder, request, wait: async () => {} });
  const list = await roblox.find('builderman naoexiste');
  assert.equal(thumbs, 2, 'tentou de novo');
  assert.deepEqual([list[0].found, list[0].id, list[0].displayName, /^\/api\/roblox\/photo\/156\?v=/.test(list[0].photo)], [true, '156', 'Construtor', true]);
  assert.deepEqual(list[1], { nick: 'naoexiste', found: false });
  assert.equal(String(await roblox.photo('156')), 'PNG');
  assert.equal(await roblox.photo('../x'), null);
  await assert.rejects(() => roblox.find('a!'), /nick/);
  const bad = create({ folder, request: async () => ({ ok: false, status: 429 }), wait: async () => {} });
  await assert.rejects(() => bad.find('builderman'), /esperar/);
  const evil = create({ folder: fs.mkdtempSync(path.join(os.tmpdir(), 'placar-roblox-')), request: async url => (url.includes('usernames') ? reply({ data: [{ requestedUsername: 'abc', id: 9, name: 'abc' }] }) : reply({ data: [{ targetId: 9, state: 'Completed', imageUrl: 'http://127.0.0.1/x' }] })), wait: async () => {} });
  assert.equal((await evil.find('abc'))[0].photo, '', 'só imagem do Roblox');
});

test('Banco: cria, atualiza só a imagem, põe no time e "roblox" acha todos', () => {
  const window = {};
  const context = vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Map, Date, parseInt, parseFloat, RegExp, encodeURIComponent, Infinity, Intl });
  for (const file of ['common', 'control-rules', 'catalog-apply', 'catalog-people-tree']) vm.runInContext(fs.readFileSync(path.join(root, `public/js/${file}.js`), 'utf8'), context);
  const A = window.PlacarCatalogApply;
  const c = { teams: [{ id: 't', name: 'Time', type: 'club', playerIds: [] }], players: [{ id: 'p', name: 'Robson', memberships: [] }], coaches: [], places: [] };
  const item = { found: true, id: '156', nick: 'builderman', displayName: 'Construtor', photo: '/a' };
  assert.deepEqual(plain(A.upsertRoblox(c, [item, { nick: 'x', found: false }], { display: true, teamId: 't' })).created, 1);
  const made = c.players[1];
  assert.deepEqual([made.name, made.nick, made.sourceProvider, made.externalId, made.nationalityCountryId, A.rosterForTeam(c, c.teams[0]).length], ['Construtor', 'builderman', 'roblox', '156', '', 1]);
  made.name = 'Meu nome';
  const again = A.upsertRoblox(c, [{ ...item, photo: '/b' }]);
  assert.deepEqual([again.updated, c.players.length, made.name, made.photo], [1, 2, 'Meu nome', '/b']);
  const find = text => plain(window.PlacarPeopleTree.searchPeople(c, 'players', text, '')).map(player => player.id);
  assert.deepEqual(find('roblox'), [made.id]);
  assert.deepEqual(find('builder'), [made.id]);
  assert.deepEqual(find('robson'), ['p']);
  assert.equal(A.playerSnapshot(made, c.teams[0]).photo, '/b');
});
