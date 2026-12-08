const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function load() {
  const context = { window: {}, console };
  context.window.window = context.window;
  vm.createContext(context);
  for (const file of ['public/js/knockout.js', 'public/js/real-games.js']) vm.runInContext(read(file), context, { filename: file });
  return context.window;
}

test('Jogos da rodada · Fase da Copa: fases da chave (ida e volta), mando invertido na volta, placar de quem já jogou', () => {
  const w = load();
  const R = w.PlacarRealGames;
  const teams = ['a', 'b', 'c', 'd'].map(id => ({ id, name: id.toUpperCase(), stadium: `Estádio ${id}`, city: 'Cidade' }));
  const competition = { id: 'copa', name: 'Copa', knockout: { enabled: true, startPhase: 'sf', legs: { sf: 2, final: 1 }, thirdPlace: false, ties: {
    sf: [{ id: 'sf_1', homeId: 'a', awayId: 'b', leg1: { home: 2, away: 1 }, leg2: null, startAt: 1800000000, nextLeg: 2 }, { id: 'sf_2', homeId: 'c', awayId: 'd', leg1: null, leg2: null, startAt: 1800001000, nextLeg: 1 }]
  } } };
  const state = { catalog: { teams, competitions: [competition] } };
  const phases = JSON.parse(JSON.stringify(R.cupPhases(state, 'copa')));
  assert.deepEqual(phases.map(item => [item.key, item.label, item.open]), [['sf|1', 'Semifinal · ida', true], ['sf|2', 'Semifinal · volta', true]]);
  const ida = JSON.parse(JSON.stringify(R.cupPhaseRound(state, 'copa', 'sf', 1)));
  assert.equal(ida.stage, 'Semifinal · ida');
  assert.deepEqual(ida.games.map(g => [g.homeId, g.awayId, g.status, g.homeScore, g.startAt]), [['a', 'b', 'finished', 2, 0], ['c', 'd', 'pending', undefined, 1800001000]]);
  const volta = JSON.parse(JSON.stringify(R.cupPhaseRound(state, 'copa', 'sf', 2)));
  assert.deepEqual(volta.games.map(g => [g.homeId, g.awayId, g.status, g.startAt, g.stadium]), [['b', 'a', 'pending', 1800000000, 'Estádio b'], ['d', 'c', 'pending', 0, 'Estádio d']]);
  assert.deepEqual(JSON.parse(JSON.stringify(R.cupPhases({ catalog: { teams, competitions: [{ id: 'liga' }] } }, 'liga'))), []);
});

test('Jogos da rodada · Fase da Copa: opção no painel e jogo encerrado aceito pelo servidor', () => {
  assert.match(read('public/control.html'), /<option value="cup">Fase da Copa/);
  assert.match(read('public/js/live.js'), /cupPhaseRound\(state\(\), competitionId, phase/);
  assert.match(read('server.js'), /Fase da Copa: jogo já jogado vem encerrado/);
});

test('Nome da fase do SofaScore em português e Apresentação grande não entra no ar ao trocar o desenho', () => {
  const { roundNamePt } = require('../public/js/round-names');
  assert.deepEqual(['Quarterfinals', 'Semifinals', 'Round of 16', 'Round 35', 'Group B', '35ª rodada', 'Final'].map(roundNamePt),
    ['Quartas de final', 'Semifinal', 'Oitavas de final', '35ª rodada', 'Grupo B', '35ª rodada', 'Final']);
  assert.match(read('server.js'), /match\.round = cleanText\(roundNamePt\(match\.round\), 60\)/);
  // O pedido da Apresentação vai sempre para a arte grande (escondido quando o desenho é o outro): o id não muda ao trocar.
  assert.match(read('public/js/overlay.js'), /presentation: \(visual\.sportvIntro \|\| \{\}\)\.style === 'big' \? visual\.introShow \|\| \{\} : \{ \.\.\.\(visual\.introShow \|\| \{\}\), action: 'hide' \}/);
});

test('Resultado: "Jogo encerrado" põe Encerrado no título; Jogos da rodada filtra a rodada do calendário pelo grupo', () => {
  assert.match(read('public/control.html'), /id="resultFinished"/);
  assert.match(read('public/js/live.js'), /finished: Boolean\(\$\('#resultFinished'\)/);
  assert.match(read('server.js'), /finished: resultRaw\.finished === true/);
  assert.match(read('public/js/tv-texts.js'), /req\.finished === true && !\/ENCERRAD\/\.test\(title\)/);
  assert.match(read('public/js/sportv-texts.js'), /request\.finished === true && !\/encerrad\/i\.test\(title\)/);
  assert.match(read('public/js/live.js'), /function calendarRoundInGroup/);
  assert.match(read('public/control.html'), /js\/round-names\.js/);
});

test('Placar do fim (SporTV): jogo de tempo único junta os gols num bloco só, sem a etiqueta 1T; Melhor em campo tem os jogadores da partida', () => {
  const vm = require('node:vm');
  const ctx = { window: {}, Math, Date, Number, String, Object, Array, Set, Map, JSON };
  vm.createContext(ctx);
  for (const file of ['public/js/common.js', 'public/js/sportv-gcs.js']) vm.runInContext(read(file), ctx, { filename: file });
  const goalList = [{ side: 'home', number: '10', name: 'Biel', minute: '6' }, { side: 'away', number: '10', name: 'Gregox', minute: '4' }, { side: 'away', number: '9', name: 'Tom', minute: '2' }];
  const game = halves => ({ id: 'g', teams: { home: { name: 'A' }, away: { name: 'B' } }, match: { period: 'FINISHED', scoreHome: 1, scoreAway: 2, halves }, sofascore: { goalList } });
  const one = JSON.parse(JSON.stringify(ctx.window.PlacarSportvGcRules.resultView(game(1), [])));
  assert.deepEqual(one.sections.map(s => s.tag), ['']);
  assert.deepEqual(one.rows.map(r => r.minute), ["6'", "4'", "2'"]);
  const two = JSON.parse(JSON.stringify(ctx.window.PlacarSportvGcRules.resultView(game(2), [])));
  assert.deepEqual(two.sections.map(s => s.tag), ['1T']);
  assert.match(read('public/control.html'), /id="motmLineup"/);
  assert.match(read('public/js/live.js'), /function renderMotmLineup/);
});
