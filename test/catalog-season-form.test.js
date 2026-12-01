'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');

const browser = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find(candidate => candidate && fs.existsSync(candidate));

// Exercita o HTML e o editor reais, com o armazenamento em memória e um alimentador simulado.
async function useEditor() {
  const $ = selector => document.querySelector(selector);
  const click = selector => $(selector).click();
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const set = (selector, value, event = 'input') => {
    $(selector).value = value;
    $(selector).dispatchEvent(new Event(event, { bubbles: true }));
  };
  const season = '#catalogCompetitionSeason';
  const search = '#catalogCompetitionSeasonSearch';
  const auto = '#catalogCompetitionSeasonAuto';
  const query = '#catalogCompetitionSofaQuery';
  const name = '#catalogCompetitionName';
  const linked = { tournamentId: '12', id: '99', name: 'Edição antiga', autoUpdate: false };
  const competition = { id: 'existing', placeId: 'world', name: 'Copa existente', externalIds: { sofascore: '12' }, sofaSeason: linked };
  const state = { catalog: { competitions: [competition], teams: [], players: [], coaches: [], places: [] } };
  const game = { match: {}, teams: { home: {}, away: {} }, lineups: { home: {}, away: {} } };
  const jobs = [];
  const imports = {
    seasons: { seasons: [{ id: 8, name: 'Edição de teste' }] },
    competition: { externalId: '77', seasonId: '999', name: 'Copa em teste', teams: [{ externalId: '123', name: 'Equipe de outra edição', players: [] }] }
  };
  window.fetch = async (url, options) => {
    if (url === '/api/catalog/import') {
      jobs.push(JSON.parse(options.body));
      return Response.json({ job: { id: jobs.length } });
    }
    const job = jobs[Number(String(url).split('/').pop()) - 1];
    if (job) return Response.json({ job: { status: 'done', result: imports[job.kind] } });
    throw Error('URL inesperada: ' + url);
  };
  window.PlacarCatalog.init({ getState: () => state, activeGame: () => game, queuePatch: patch => Object.assign(state, patch), toast: () => {} });
  document.querySelectorAll('.page').forEach(page => page.classList.toggle('active', page.dataset.page === 'library'));
  click('[data-open-competition="existing"]');
  if (!$(season) || !$(auto) || !$(search)) return { controls: false };
  const mobileLayout = ['padrao', 'sportv'].map(theme => {
    document.documentElement.dataset.panelTheme = theme;
    return [$(season), $(search), $(auto).closest('label')].every(control => {
      const rect = control.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.right <= innerWidth && innerWidth <= 780;
    });
  });
  const offline = [$(season).value, $(season).selectedOptions[0].textContent, $(auto).checked, jobs.length];
  click(search);
  click('#catalogPlaceNewCompetition');
  await wait(1150);
  const stale = [...$(season).options].map(option => option.value);

  set(name, 'Copa em teste');
  set(query, '77');
  click('#catalogCompetitionSofaSearch');
  click(search);
  await wait(1150);
  set(season, '8', 'change');
  if (!$(auto).checked) click(auto);
  window.PlacarCatalog.render(true);
  const draft = [$(season).value, $(auto).checked, state.catalog.competitions.length];
  click('#catalogCompetitionSofaImport');
  const implicitSave = state.catalog.competitions.length;
  click('[data-catalog-save="competitions"]');
  await wait(100);
  const saved = state.catalog.competitions.find(item => item.name === 'Copa em teste');
  click('#catalogCompetitionClose');
  click('[data-open-competition="' + saved.id + '"]');
  const reopened = [$(season).value, $(auto).checked, $(season).selectedOptions[0].textContent];
  click('#catalogCompetitionImport');
  await wait(1150);
  const wrongSeason = [state.catalog.teams.length, $('#catalogCompetitionImportStatus').textContent];
  imports.competition.seasonId = '8';
  click('#catalogCompetitionImport');
  // A resposta dos times chega depois de o operador mudar de edição.
  set(season, '', 'change');
  await wait(1150);
  const beforeUnlink = state.catalog.competitions.find(item => item.id === saved.id);
  click('[data-catalog-save="competitions"]');
  const unlinked = state.catalog.competitions.find(item => item.id === saved.id);
  click('[data-open-competition="existing"]');
  set(query, '88');
  click('#catalogCompetitionSofaSearch');
  const changedTournament = [$(season).value, $(auto).disabled];
  return { controls: true, mobileLayout, offline, stale, draft, implicitSave, saved: saved.sofaSeason, reopened, jobs, wrongSeason, teams: state.catalog.teams.length,
    beforeUnlink: beforeUnlink.sofaSeason, unlinked: unlinked.sofaSeason || null, changedTournament };
}

test('Banco mantém edição em rascunho, salva explicitamente e isola a importação por competição e edição', { skip: !browser && 'sem Chrome/Edge' }, t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-banco-edicao-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 }));
  const panel = path.join(__dirname, '../public/control.html');
  const scripts = ['common', 'control-rules', 'catalog-apply', 'catalog-tree', 'catalog-people-tree', 'sofascore-import', 'catalog'];
  const source = fs.readFileSync(panel, 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
    .replace('<head>', '<head><base href="' + pathToFileURL(panel).href + '">')
    .replace('</body>', scripts.map(name => '<script src="js/' + name + '.js"></script>').join('') +
      '<script>(' + useEditor.toString() + ')().then(value => document.body.textContent = "RESULT=" + JSON.stringify(value), error => document.body.textContent = "ERROR=" + error.stack)</script></body>');
  const page = path.join(tmp, 'editor.html');
  fs.writeFileSync(page, source);
  const html = execFileSync(browser, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--dump-dom',
    '--window-size=390,844', '--virtual-time-budget=8000', '--user-data-dir=' + path.join(tmp, 'perfil'), pathToFileURL(page).href], { encoding: 'utf8', windowsHide: true, timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] });
  const result = html.match(/<body[^>]*>RESULT=(.*?)<\/body>/s);
  assert.ok(result, html.match(/<body[^>]*>ERROR=(.*?)<\/body>/s)?.[1] || 'O navegador não concluiu o cenário');
  const value = JSON.parse(result[1]);
  assert.equal(value.controls, true, 'O editor de competição oferece o seletor de edição, busca e atualização');
  assert.deepEqual(value.mobileLayout, [true, true], 'Padrão e SporTV mostram todos os controles na largura de celular');
  assert.deepEqual(value.offline, ['99', 'Edição antiga', false, 0]);
  assert.deepEqual(value.stale, ['']);
  assert.deepEqual(value.draft, ['8', true, 1]);
  assert.equal(value.implicitSave, 1);
  const linked = { tournamentId: '77', id: '8', name: 'Edição de teste', autoUpdate: true };
  assert.deepEqual(value.saved, linked);
  assert.deepEqual(value.reopened, ['8', true, 'Edição de teste']);
  assert.deepEqual(value.jobs.map(job => [job.kind, job.id, job.seasonId || '']), [['seasons', '12', ''], ['seasons', '77', ''], ['competition', '77', '8'], ['competition', '77', '8']]);
  assert.equal(value.wrongSeason[0], 0, 'O Banco recusa dados retornados de outra edição');
  assert.match(value.wrongSeason[1], /edição/i);
  assert.equal(value.teams, 0, 'Trocar a edição enquanto a importação está rodando descarta o resultado');
  assert.deepEqual(value.beforeUnlink, linked);
  assert.equal(value.unlinked, null);
  assert.deepEqual(value.changedTournament, ['', true]);
});
