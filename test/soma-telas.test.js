'use strict';

// Modelo Soma, lotes 2 e 3: retratos, desenho e ligação das telas grandes, do pé e dos cantos.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const plain = value => JSON.parse(JSON.stringify(value));
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, URL, RegExp, parseFloat });
['common', 'standings', 'knockout', 'overlay-geometrico', 'geo-countdown', 'geo-groups', 'geo-round', 'geo-cup', 'geo-h2h', 'geo-scorers', 'geo-ticker', 'geo-motm-venue', 'tv-texts', 'tv-next', 'tv-promo', 'tv-officials', 'sportv-table', 'sportv-screens', 'sportv-more', 'sportv-texts', 'sportv-gcs', 'sportv-lineup', 'overlay-soma', 'soma-views', 'soma-art']
  .forEach(file => vm.runInContext(fs.readFileSync(path.join(root, 'public/js', `${file}.js`), 'utf8'), context, { filename: file }));
const V = window.PlacarSomaViews;
const A = window.PlacarSomaArtRules;
const team = (id, name, abbr, primary) => ({ id, name, abbr, primary, crest: `/img/${id}.png` });
const catalog = {
  teams: [team('fla', 'Flamengo', 'FLA', '#e10600'), team('pal', 'Palmeiras', 'PAL', '#0f8a4b'), team('cru', 'Cruzeiro', 'CRU', '#0033cc')],
  competitions: [{ id: 'br', name: 'Campeonato Brasileiro', format: { groups: [] }, standings: {}, scorers: [{ name: 'Pedro', goals: 21, teamId: 'fla' }, { name: 'Roque', goals: 18, teamId: 'pal' }] }]
};
const game = (match = {}) => ({ id: 'game_1', teams: { home: { ...catalog.teams[0], catalogTeamId: 'fla' }, away: { ...catalog.teams[1], catalogTeamId: 'pal' } }, match: { scoreHome: 1, scoreAway: 0, period: 'SECOND_HALF', competition: 'Campeonato Brasileiro', round: '38ª rodada', stadium: 'Maracanã', city: 'Rio', catalogCompetitionId: 'br', officials: { referee: 'Wilton', refereeCountry: 'BRA', var: 'Toski' }, ...match } });

test('apresentação: hora do jogo antes de começar; depois, AGORA', () => {
  const now = new Date(2026, 11, 1, 12).getTime();
  assert.equal(V.introView(game({ period: 'PRE_GAME', kickoff: '21:30' }), now).line, 'HOJE · 21:30');
  const view = V.introView(game(), now);
  assert.equal(view.line, 'AGORA');
  assert.equal(view.title, 'Brasileirão');
  assert.equal(view.home.color, '#e10600');
});

test('cor do quadro: time do jogo, time do Banco pelo escudo ou pelo nome', () => {
  assert.equal(V.colorOf({ crest: '/img/cru.png' }, game(), catalog), '#0033cc');
  assert.equal(V.colorOf({ name: 'PALMEIRAS' }, game(), catalog), '#0f8a4b');
  assert.equal(V.colorOf({ name: 'Nenhum' }, game(), catalog), '');
});

test('rodada: placar separado, ao vivo aceso e jogo marcado com dia e hora; 8 por página', () => {
  const at = new Date(2026, 11, 2, 16).getTime() / 1000;
  const games = [{ id: '1', homeId: 'fla', awayId: 'pal', status: 'live', minute: 30, homeScore: 2, awayScore: 1 }, { id: '2', homeId: 'cru', awayId: 'pal', status: 'scheduled', startAt: at }, ...Array.from({ length: 8 }, (_, i) => ({ id: `x${i}`, homeName: 'A', awayName: 'B', status: 'finished', homeScore: 0, awayScore: 0 }))];
  const view = plain(V.roundView({ competitionId: 'br' }, game(), catalog, { br: { feed: { games, round: 38 } } }));
  assert.equal(view.pages.length, 2);
  assert.deepEqual(view.pages[0][0].score, ['2', '1']);
  assert.equal(view.pages[0][0].on, true);
  assert.deepEqual(view.pages[0][1].score, ['', '']);
  assert.match(view.pages[0][1].note, /02\/12 · 16:00$/);
  assert.equal(view.sub, 'CAMPEONATO BRASILEIRO · RODADA 38'.replace('CAMPEONATO BRASILEIRO', 'Brasileirão'));
});

test('pé: nome, entrevista, notícia, arbitragem e blocos só com o que está preenchido', () => {
  assert.equal(V.nameView({ name: 'Ana', line: '@ana', people: [] }, game()).people[0].slot, 'left');
  assert.deepEqual(plain(V.nameView({ people: [{ name: 'A' }, { name: 'B' }] }, game()).people.map(item => item.slot)), ['left', 'right']);
  assert.equal(V.interviewView({ name: 'Roque', role: 'Atacante', side: 'away', people: [] }, game()).people[0].crest, '/img/pal.png');
  assert.equal(V.newsView({ body: '' }, game()), null);
  assert.deepEqual(plain(V.officialsView(game()).rows), [{ label: 'ÁRBITRO', name: 'WILTON (BRA)' }, { label: 'VAR', name: 'TOSKI' }]);
  assert.deepEqual(plain(V.venueView(game({ weather: '', attendance: '61402' })).blocks), [{ label: 'ESTÁDIO', value: 'Maracanã · Rio' }, { label: 'PÚBLICO', value: '61.402' }]);
  assert.equal(V.venueView({ match: {} }), null);
});

test('placar embaixo: fim, intervalo e autores dos dois lados', () => {
  const events = [{ gameId: 'game_1', type: 'goal', minute: '23', data: { side: 'home', scorer: { name: 'Pedro', number: '9' } } }];
  const view = plain(V.lowView(game({ period: 'HALF_TIME' }), events));
  assert.equal(view.tab, 'INTERVALO');
  assert.deepEqual(view.goals, [["9 PEDRO 23'"], []]);
  assert.equal(V.lowView(game({ period: 'FINISHED' }), events).tab, 'FIM DE JOGO');
});

test('artilharia e contagem: cheia e de canto em canais diferentes', () => {
  assert.equal(V.scorersView({ kind: 'full' }, game(), catalog).kind, 'scorers');
  assert.equal(V.scorersView({ kind: 'corner' }, game(), catalog).kind, 'corner-scorers');
  const R = A.READ;
  const ctx = { game: game(), catalog, liveRounds: {}, events: [] };
  assert.equal(R.full.scorersShow({ kind: 'corner' }, ctx, V), null);
  assert.ok(R.corner.scorersShow({ kind: 'corner' }, ctx, V));
  const endsAt = Date.now() + 60000;
  assert.ok(R.full.countdownShow({ endsAt, pos: 'center' }, ctx, V));
  assert.equal(R.corner.countdownShow({ endsAt, pos: 'center' }, ctx, V), null);
  assert.equal(R.corner.countdownShow({ endsAt, pos: 'topLeft' }, ctx, V).pos, 'topLeft');
  assert.equal(R.full.countdownShow({ endsAt: Date.now() - 1 }, ctx, V), null);
});

test('pedidos: novo aparece, repetido não; ao abrir só volta o fixo (e a contagem)', () => {
  assert.equal(A.changedRequest(false, 5, { id: 6, action: 'show' }, 'nameShow'), true);
  assert.equal(A.changedRequest(false, 6, { id: 6, action: 'show' }, 'nameShow'), false);
  assert.equal(A.changedRequest(true, undefined, { id: 6, action: 'show' }, 'nameShow'), false);
  assert.equal(A.changedRequest(true, undefined, { id: 6, action: 'show', fixed: true }, 'nameShow'), true);
  assert.equal(A.changedRequest(true, undefined, { id: 6, action: 'show' }, 'countdownShow'), true);
  assert.equal(A.changedRequest(true, undefined, { id: 6, action: 'hide', fixed: true }, 'nameShow'), false);
});

test('desenho: texto digitado nunca vira HTML', () => {
  const bad = '<img src=x onerror=alert(1)>"';
  [V.nameView({ name: bad, line: bad, people: [] }, game()), V.newsView({ topic: bad, body: bad, top: bad }, game()), V.promoView({ title: bad, line: bad, logo: '"><script>' }), V.pollView({ question: bad, options: [{ label: bad, value: '10' }] })].forEach(view => {
    const html = V.html(view, 0);
    assert.doesNotMatch(html, /<img src=x/i);
    assert.doesNotMatch(html, /<script>/i);
  });
});

test('escalação: linha, campo e listas, com capitão e amarelos', () => {
  const player = (number, extra = {}) => ({ number: String(number), card: `J${number}`, list: `JOGADOR ${number}`, photo: '', captain: false, cards: 0, ...extra });
  const snap = { name: 'FLA', crest: '', formation: '4-3-3', coach: 'TITE', lines: [[player(1)], [player(2), player(3, { captain: true, cards: 2 })], [player(4)], [player(5)]], bench: [player(12)] };
  assert.match(V.lineupHtml(snap, { kind: 'line', line: 0 }, '#e10600'), /GOLEIRO/);
  assert.match(V.lineupHtml(snap, { kind: 'line', line: 1 }, '#e10600'), /DEFESA/);
  const lists = V.lineupHtml(snap, { kind: 'lists' }, '#e10600');
  assert.match(lists, /Reservas/);
  assert.equal(lists.split('sm-yc').length - 1, 2);
  assert.equal(V.lineupHtml(snap, { kind: 'field' }, '#e10600').split('class="sm-mp"').length - 1, 5);
});

test('todo pedido das telas tem nome na Mesa e o overlay carrega os arquivos', () => {
  Object.values(A.READ).forEach(group => Object.keys(group).forEach(key => assert.ok(A.LABELS[key], key)));
  const html = fs.readFileSync(path.join(root, 'public/overlay.html'), 'utf8');
  ['soma-views.js', 'soma-art.js', 'overlay-soma-art.css', 'somaArtRoot'].forEach(name => assert.ok(html.includes(name), name));
  const overlay = fs.readFileSync(path.join(root, 'public/js/overlay.js'), 'utf8');
  assert.match(overlay, /template !== 'soma' && window\.PlacarSomaArt\) window\.PlacarSomaArt\.update\(visual, \{ active: false/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'public/js/control-rules.js'), 'utf8'), /Modelo Soma não tem essa arte/);
});
