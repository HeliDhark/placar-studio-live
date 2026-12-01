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
  const set = (selector,value) => { const input=$(selector); input.value=value; input.dispatchEvent(new Event('change',{bubbles:true})); };
  const ids = ['a','b','c','d'];
  const teams = ids.map(id => ({id,name:id.toUpperCase(),abbr:id.toUpperCase(),placeId:'other',playerIds:[]}));
  const format = window.PlacarStandings.applyTemplate({}, 'blank');
  format.groups = ['A','B'].map(id => ({id,name:'Grupo '+id}));
  const row = (teamId,w) => ({teamId,w,d:0,l:0,gf:0,ga:0});
  const comp = {id:'liga', name:'Copa local', participantIds:ids, placeId:'world', format, standings:{A:[row('a',3),row('b',1)],B:[row('c',3),row('d',1)]}};
  const state = {catalog:{competitions:[comp],teams,players:[],coaches:[],places:[]}};
  const scene = {match:{},teams:{home:{},away:{}},lineups:{home:{},away:{}}};
  window.PlacarCatalog.init({getState:()=>state, activeGame:()=>scene, queuePatch:patch=>Object.assign(state,patch), toast:()=>{}});
  document.querySelectorAll('.page').forEach(page=>page.classList.toggle('active',page.dataset.page==='library'));
  $('[data-open-competition="liga"]').click();
  $('[data-competition-tab="knockout"]').click();
  $('#catalogKnockoutEnabled').click();
  const manualHidden = getComputedStyle($('#catalogKnockoutGroupSettings')).display === 'none';
  set('#catalogKnockoutSeeding','groups');
  $('#catalogKnockoutApplyTemplate').click();
  const selects = () => [...document.querySelectorAll('.knockout-slot select')];
  const labels = () => selects().map(s=>s.selectedOptions[0].textContent);
  const before = labels();
  $('#catalogKnockoutGroupsFinished').click();
  const confirmed = labels();
  const themes = [];
  for (const theme of ['padrao','sportv']) {
    document.documentElement.dataset.panelTheme = theme;
    const slots = [...document.querySelectorAll('.knockout-slot')];
    const handle = slots[0].querySelector('button');
    const visible = handle.getBoundingClientRect().width > 0 && $('#catalogKnockoutGroupSettings').getBoundingClientRect().width > 0;
    if (theme === 'padrao') {
      const dataTransfer = new DataTransfer();
      handle.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer}));
      slots[3].dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer}));
    } else {
      handle.click();
      document.querySelectorAll('.knockout-slot button')[3].click();
    }
    themes.push({visible,labels:labels()});
  }
  set('.knockout-slot select','b');
  $('[data-catalog-save="competitions"]').click();
  $('#catalogCompetitionClose').click();
  $('[data-open-competition="liga"]').click();
  $('[data-competition-tab="knockout"]').click();
  return {manualHidden,before,confirmed,themes,saved:state.catalog.competitions[0].knockout,reopened:labels()};
}

const browser = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(candidate => candidate && fs.existsSync(candidate));

test('Banco resolve e troca vagas da copa nos dois temas', { skip: !browser && 'sem Chrome/Edge' }, t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-copa-grupos-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 }));
  const panel = path.resolve(__dirname, '../public/control.html');
  const scripts = ['common', 'control-rules', 'catalog-apply', 'standings', 'catalog-standings', 'catalog-matches', 'knockout', 'catalog-knockout', 'catalog-tree', 'catalog-people-tree', 'sofascore-import', 'team-field', 'catalog'];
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
  assert.equal(result.manualHidden,true);
  assert.equal(result.before.length,4);
  assert.equal(result.before[0],'1º · Grupo A');
  assert.equal(result.confirmed[0],'1º · Grupo A · A');
  for (const theme of result.themes) assert.equal(theme.visible,true);
  assert.equal(result.themes[0].labels[0],result.confirmed[3]);
  assert.deepEqual(result.themes[1].labels,result.confirmed);
  assert.equal(result.saved.startPhase,'sf');
  assert.equal(result.saved.seeding,'groups');
  assert.equal(result.saved.ties.sf[0].homeId,'b');
  assert.equal(result.saved.ties.sf[0].awayId,'');
  assert.equal(result.reopened[0],'B');
});
