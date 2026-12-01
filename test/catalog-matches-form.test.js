'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');

async function exercise() {
  const $ = selector => document.querySelector(selector);
  const set = (selector, value) => {
    $(selector).value = value;
    $(selector).dispatchEvent(new Event('change', { bubbles: true }));
  };
  const click = selector => $(selector).click();
  const open = '[data-open-competition="liga"]', games = '[data-competition-tab="matches"]';
  const save = '[data-catalog-save="competitions"]', edit = '[data-match-edit]';
  const teams = ['Alfa', 'Beta', 'Livre'].map((name, i) => ({ id: String(i + 1), name, placeId: 'other', playerIds: [] }));
  const original = { id: 'liga', name: 'Liga municipal', participantIds: ['1', '2'], placeId: 'world', externalIds: { test: '42' }, extra: 'preservar' };
  const state = { catalog: { competitions: [original], teams, players: [], coaches: [], places: [] } };
  const scene = { match: {}, teams: { home: {}, away: {} }, lineups: { home: {}, away: {} } };
  let writes = 0;
  window.PlacarCatalog.init({ getState: () => state, activeGame: () => scene, queuePatch: patch => { writes++; Object.assign(state, patch); }, toast: () => {} });
  document.querySelectorAll('.page').forEach(page => page.classList.toggle('active', page.dataset.page === 'library'));
  click(open);
  click(games);
  const legacy = $('#catalogCompetitionTableMode').value;
  set('#catalogCompetitionTableMode', 'matches');
  click('#catalogMatchNew');
  set('#catalogMatchRound', '2');
  set('#catalogMatchHome', 'Alfa');
  set('#catalogMatchAway', 'Livre');
  click('#catalogMatchApply');
  const outsider = $('#catalogMatchFeedback').textContent;
  set('#catalogMatchAway', 'Beta');
  set('#catalogMatchStatus', 'finished');
  set('#catalogMatchStart', '2026-11-29T16:00');
  set('#catalogMatchHomeScore', '0');
  set('#catalogMatchAwayScore', '2');
  window.PlacarCatalog.render(true);
  const form = [$('#catalogMatchForm').hidden, $('#catalogMatchHome').value, $('#catalogMatchAwayScore').value, $('#catalogMatchStart').value];
  click('#catalogMatchApply');
  click('[data-competition-tab="standings"]');
  click(games);
  window.PlacarCatalog.render(true);
  const beforeSave = [writes, Boolean(state.catalog.competitions[0].matches), $('#catalogMatchList').textContent];
  const mobile = ['padrao', 'sportv'].map(theme => {
    document.documentElement.dataset.panelTheme = theme;
    const visible = selector => {
      const rect = $(selector).getBoundingClientRect();
      return rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth;
    };
    return [games, '#catalogMatchNew', edit, '#catalogCompetitionTableMode'].every(visible);
  });
  click(save);
  click('#catalogCompetitionClose');
  click(open);
  click(games);
  const saved = JSON.parse(JSON.stringify(state.catalog.competitions[0]));
  click(edit);
  set('#catalogMatchStatus', 'notPlayed');
  click(save);
  const notPlayed = state.catalog.competitions[0].matches[0];
  click(edit);
  click('#catalogMatchDelete');
  const draftDeletion = state.catalog.competitions[0].matches.length;
  click(save);
  const deleted = state.catalog.competitions[0].matches.length;
  $('#catalogMatchGenerate').closest('details').open = true;
  set('#catalogMatchLegs', 'double');
  click('#catalogMatchGenerate');
  click('#catalogMatchGenerate');
  const duplicateGeneration = $('#catalogMatchFeedback').textContent;
  click(save);
  const schedule = state.catalog.competitions[0].matches;
  click('[data-competition-tab="standings"]');
  const row = id => document.querySelector('[data-standings-team="' + id + '"]');
  const order = () => [...document.querySelectorAll('[data-standings-team]')].map(node => node.dataset.standingsTeam);
  const point = (id, title, value) => {
    const input = row(id).querySelector('input[aria-label^="' + title + '"]');
    input.value = value;
    input.dispatchEvent(new Event('change', {bubbles:true}));
  };
  point('1','Ajuste','-3');
  point('2','P fixos','0');
  const calculated = order();
  const controls = ['padrao','sportv'].map(theme => {
    document.documentElement.dataset.panelTheme = theme;
    const button = row('1').querySelector('[title="Subir posição"]');
    const rect = button.getBoundingClientRect();
    button.click();
    const moved = order();
    document.querySelector('.standings-restore').click();
    return { visible: rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth, moved, restored: order() };
  });
  const dragged = row('1');
  const target = row('2');
  const transfer = new DataTransfer();
  const onlyHandle = !dragged.draggable;
  dragged.querySelector('.standings-handle').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
  dragged.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:transfer}));
  target.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:transfer}));
  click(save);
  click('#catalogCompetitionClose');
  click(open);
  click('[data-competition-tab="standings"]');
  const reopened = order();
  document.querySelector('.standings-restore').click();
  click(save);
  const standings = state.catalog.competitions[0];
  const ranking = { calculated, controls, onlyHandle, reopened, restored: order(), fixedOrder: standings.fixedOrder, points: standings.standings.main };
  return { ranking, legacy, outsider, form, beforeSave, mobile, saved, notPlayed, draftDeletion, deleted, schedule, duplicateGeneration,
    localEpoch: new Date('2026-11-29T16:00').getTime() / 1000 };
}

const browser = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(candidate => candidate && fs.existsSync(candidate));

test('Banco edita a liga em rascunho, preserva a ficha antiga e permite excluir e gerar jogos', { skip: !browser && 'sem Chrome/Edge' }, t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-jogos-manual-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 }));
  const panel = path.resolve(__dirname, '../public/control.html');
  const scripts = ['common', 'control-rules', 'catalog-apply', 'standings', 'catalog-standings', 'catalog-matches', 'catalog-tree', 'catalog-people-tree', 'sofascore-import', 'team-field', 'catalog'];
  const html = fs.readFileSync(panel, 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
    .replace('<head>', '<head><base href="' + pathToFileURL(panel).href + '">')
    .replace('</body>', scripts.map(name => '<script src="js/' + name + '.js"></script>').join('') + '<script>(' + exercise.toString() +
      ')().then(result => document.body.textContent = "RESULT=" + JSON.stringify(result), error => document.body.textContent = "ERROR=" + error.stack)</script></body>');
  const page = path.join(tmp, 'editor.html');
  fs.writeFileSync(page, html);
  const output = execFileSync(browser, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--dump-dom',
    '--window-size=412,860', '--virtual-time-budget=5000', '--user-data-dir=' + path.join(tmp, 'perfil'), pathToFileURL(page).href], {
    encoding: 'utf8', timeout: 30000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']
  });
  const match = output.match(/<body[^>]*>RESULT=(.*?)<\/body>/s);
  assert.ok(match, output.match(/<body[^>]*>ERROR=(.*?)<\/body>/s)?.[1] || 'O navegador não retornou os dados do editor');
  const result = JSON.parse(match[1]);
  const r = result.ranking;
  assert.deepEqual(r.calculated,['2','1']);
  assert.deepEqual(r.controls, Array(2).fill({ visible:true, moved:['1','2'], restored:['2','1'] }));
  assert.equal(r.onlyHandle,true);
  assert.deepEqual(r.reopened,['1','2']);
  assert.deepEqual(r.restored,['2','1']);
  assert.deepEqual(r.fixedOrder,{});
  assert.equal(r.points.find(row => row.teamId === '1').pointsAdjust,-3);
  assert.equal(r.points.find(row => row.teamId === '2').pointsFixed,0);
  assert.equal(result.legacy, 'manual');
  assert.match(result.outsider, /participantes/);
  assert.deepEqual(result.form, [false, 'Alfa', '2', '2026-11-29T16:00']);
  assert.deepEqual(result.beforeSave.slice(0, 2), [0, false]);
  assert.match(result.beforeSave[2], /2ª rodada.*Alfa.*0 × 2.*Beta.*Encerrado/s);
  assert.deepEqual(result.mobile, [true, true]);
  assert.equal(result.saved.extra, 'preservar');
  assert.equal(result.saved.externalIds.test, '42');
  assert.equal(result.saved.tableMode, 'matches');
  const first = result.saved.matches[0];
  assert.ok(first.id);
  assert.deepEqual(first, { id: first.id, groupId: 'main', round: 2, homeId: '1', awayId: '2', startAt: result.localEpoch,
    status: 'finished', homeScore: 0, awayScore: 2, source: 'manual', eventId: '' });
  assert.deepEqual(result.notPlayed, { ...first, status: 'notPlayed', homeScore: null, awayScore: null });
  assert.equal(result.draftDeletion, 1);
  assert.equal(result.deleted, 0);
  assert.equal(result.schedule.length, 2);
  assert.match(result.duplicateGeneration, /já tem partidas/);
});
