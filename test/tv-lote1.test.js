'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(file) {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js', file), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array, Date, Map, Set }));
  return window;
}
const plain = value => JSON.parse(JSON.stringify(value));
const at = (y, m, d, h, min) => Math.floor(new Date(y, m - 1, d, h, min).getTime() / 1000);

test('jogos da rodada (Modelo TV): nomes inteiros, situação, dia só para jogo de outro dia, 8 por página', () => {
  const { PlacarTvRoundRules: R } = load('tv-round.js');
  const catalog = { competitions: [{ id: 'br', name: 'Brasileirão' }], teams: [{ id: 'fla', name: 'Flamengo', abbr: 'FLA' }, { id: 'pal', name: 'Palmeiras', abbr: 'PAL' }] };
  const now = new Date(2026, 10, 9, 15, 0).getTime();
  const games = [
    { homeId: 'fla', awayId: 'pal', status: 'finished', homeScore: 2, awayScore: 1, startAt: at(2026, 11, 8, 16, 0) },
    { homeName: 'Cruzeiro', awayName: 'Atlético-MG', status: 'live', homeScore: 1, awayScore: 2, minute: 67, startAt: at(2026, 11, 9, 14, 0) },
    { homeName: 'Botafogo', awayName: 'Vasco', status: 'notstarted', startAt: at(2026, 11, 9, 16, 0) },
    { homeName: 'Santos', awayName: 'Fortaleza', status: 'notstarted', startAt: at(2026, 11, 10, 20, 0) },
    { homeName: 'Ceará', awayName: 'Vitória', status: 'notstarted' }
  ];
  const view = plain(R.tvRoundView(catalog, { br: { feed: { enabled: true, round: 32, games } } }, 'br', null, now));
  assert.equal(view.title, 'BRASILEIRÃO');
  assert.equal(view.round, 'RODADA 32');
  assert.deepEqual(view.pages[0].map(row => [row.home, row.away, row.state, row.homeScore, row.awayScore, row.tag, row.day]), [
    ['FLAMENGO', 'PALMEIRAS', 'finished', 2, 1, 'FIM', 'DOM · 08/11'],
    ['CRUZEIRO', 'ATLÉTICO-MG', 'live', 1, 2, "67'", ''],
    ['BOTAFOGO', 'VASCO', 'scheduled', null, null, '16:00', ''],
    ['SANTOS', 'FORTALEZA', 'scheduled', null, null, '20:00', 'TER · 10/11'],
    ['CEARÁ', 'VITÓRIA', 'scheduled', null, null, 'A DEFINIR', '']
  ]);
  const many = Array.from({ length: 10 }, (_, i) => ({ homeName: `Casa ${i}`, awayName: `Fora ${i}`, status: 'finished', homeScore: 0, awayScore: 0 }));
  assert.deepEqual(plain(R.tvRoundView(catalog, { br: { games: many } }, 'br', null, now).pages.map(page => page.length)), [8, 2], 'sem leitura: os digitados; 8 por página');
  assert.equal(R.tvRoundView(catalog, {}, 'br', null, now), null, 'sem jogos: não entra');
});

test('estatísticas do intervalo (Modelo TV): quem lidera e o tamanho das barras', () => {
  const { PlacarTvHalfStatsRules: R } = load('tv-halfstats.js');
  assert.deepEqual(plain(R.rowShape({ home: '58%', away: '42%' })), { lead: 'home', homeShare: 0.58, awayShare: 0.42 });
  assert.deepEqual(plain(R.rowShape({ home: '0,31', away: '1,12' })).lead, 'away', 'vírgula decimal');
  assert.deepEqual(plain(R.rowShape({ home: '0', away: '0' })), { lead: '', homeShare: 0, awayShare: 0 }, 'sem números: sem barra e sem destaque');
});

test('letreiro do Modelo TV: o retrato do Geométrico leva a cor dos times', () => {
  const { PlacarGeoTickerRules: R } = load('geo-ticker.js');
  const catalog = { competitions: [{ id: 'br', name: 'Brasileirão' }], teams: [{ id: 'fla', name: 'Flamengo', abbr: 'FLA', primary: '#c3281e' }] };
  const view = R.tickerView(catalog, { br: { feed: { enabled: true, games: [{ eventId: 1, homeId: 'fla', awayName: 'Palmeiras', status: 'finished', homeScore: 1, awayScore: 0 }] } } }, 'br', null);
  assert.equal(view.games[0].home.primary, '#c3281e');
  assert.equal(view.games[0].away.primary, '', 'time fora do Banco: sem cor (o desenho usa a padrão)');
});

test('painel e overlay: telas do lote 1 do Modelo TV carregadas e o painel avisa que valem para o TV', () => {
  const overlay = fs.readFileSync(path.join(__dirname, '../public/overlay.html'), 'utf8');
  for (const file of ['tv-round.js', 'tv-halfstats.js', 'tv-ticker.js']) assert.match(overlay, new RegExp(file.replace('.', '\.')));
  const control = fs.readFileSync(path.join(__dirname, '../public/control.html'), 'utf8');
  assert.match(control, /Os jogos da rodada da competição \(Modelo Geométrico e Modelo TV Globo\)/);
  assert.match(control, /Modelo Geométrico e Modelo TV Globo<\/span><h2>Estatísticas do intervalo/);
});

test('lote 2 do Modelo TV: estádio com cidade e público na faixa e o clima à parte; script e painel', () => {
  const { PlacarTvLote2Rules: R } = load('tv-lote2.js');
  assert.deepEqual(plain(R.tvVenueView({ match: { stadium: 'Arena do Grêmio', city: 'Porto Alegre', attendance: '42.318 pessoas', weather: '24° ensolarado' } })),
    { stadium: 'ARENA DO GRÊMIO', line: 'PORTO ALEGRE · PÚBLICO 42.318', weather: '24° ENSOLARADO' });
  assert.deepEqual(plain(R.tvVenueView({ match: { stadium: 'Maracanã' } })), { stadium: 'MARACANÃ', line: '', weather: '' }, 'só o estádio');
  assert.equal(R.tvVenueView({ match: {} }), null, 'sem estádio: não entra');
  assert.match(fs.readFileSync(path.join(__dirname, '../public/overlay.html'), 'utf8'), /tv-lote2\.js/);
  const control = fs.readFileSync(path.join(__dirname, '../public/control.html'), 'utf8');
  assert.ok(control.includes('SporTV</span><h2>Estádio, clima e público'));
  for (const title of ['Contagem regressiva', 'Melhor em campo']) assert.match(control, new RegExp(`Modelo Geométrico e Modelo TV Globo</span><h2>${title}`));
});

test('lote 3 do Modelo TV: células do confronto, grade dos grupos e nome curto da competição', () => {
  const { PlacarTvLote3Rules: R } = load('tv-lote3.js');
  assert.deepEqual(plain(R.splitCell('3 × 0 (2023)')), { main: '3 × 0', sub: '2023', kind: 'below' });
  assert.deepEqual(plain(R.splitCell('2 de 3')), { main: '2', sub: 'de 3', kind: 'after' });
  assert.deepEqual(plain(R.splitCell('—')), { main: '—', sub: '', kind: '' });
  assert.deepEqual(plain([2, 4, 6, 8].map(count => R.groupsGrid(count, 4).cols)), [2, 2, 3, 4], 'até 4 por linha');
  const eight = R.groupsGrid(8, 4);
  assert.ok(eight.top + eight.rows * eight.blockH + (eight.rows - 1) * eight.gap <= 1080, 'oito grupos cabem na tela');
  assert.ok(eight.left >= 0 && eight.left + eight.cols * eight.width + (eight.cols - 1) * eight.colGap <= 1920);
  assert.equal(R.shortTitle('ARTILHARIA · CAMPEONATO BRASILEIRO'), 'ARTILHARIA · BRASILEIRÃO');
  assert.equal(R.shortTitle('CAMPEONATO PAULISTA · FASE DE GRUPOS'), 'PAULISTA · FASE DE GRUPOS');
  assert.match(fs.readFileSync(path.join(__dirname, '../public/overlay.html'), 'utf8'), /tv-lote3\.js/);
  const control = fs.readFileSync(path.join(__dirname, '../public/control.html'), 'utf8');
  for (const title of ['Confronto direto', 'Artilharia']) assert.match(control, new RegExp(`Modelo Geométrico e Modelo TV Globo</span><h2>${title}`));
});
