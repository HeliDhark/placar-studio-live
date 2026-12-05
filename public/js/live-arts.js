(function () {
  'use strict';

  // Ao vivo: "Como vai entrar" da tabela e da copa, ranking com time e valor em campos, e confronto direto digitado.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  // Formato escolhido pelos desenhos ↔ os campos do pedido (tipo, desenho e grupo).
  const FORMATS = { mini: { kind: 'mini', style: 'table' }, mini2: { kind: 'mini', style: 'mini2' }, full: { kind: 'full', style: 'table' }, columns: { kind: 'full', style: 'columns' }, groups: { kind: 'full', style: 'table', group: 'grid' } };
  const formatOf = (kind, style, group) => (group === 'grid' ? 'groups' : style === 'columns' ? 'columns' : style === 'mini2' ? 'mini2' : kind === 'full' ? 'full' : 'mini');
  // Valor do ranking: só o número digitado vira "57%", "57" ou o texto como está.
  function rankValue(value, unit) {
    const raw = text(value);
    if (!raw || unit === 'text') return raw;
    const number = raw.replace(/%/g, '').trim();
    return unit === 'percent' && /^-?\d+([.,]\d+)?$/.test(number) ? `${number}%` : number;
  }
  const isNumber = value => /^-?\d+([.,]\d+)?$/.test(value);
  function unitOf(rows) {
    const values = (rows || []).map(row => text(row.value)).filter(Boolean);
    if (values.length && values.every(isNumber)) return 'number';
    return values.some(value => !/%$/.test(value)) ? 'text' : 'percent';
  }
  const numberOf = value => { const found = text(value).replace(',', '.').match(/-?\d+(\.\d+)?/); return found ? Number(found[0]) : -Infinity; };
  const sortRows = rows => rows.slice().sort((a, b) => (numberOf(b.value) === numberOf(a.value) ? 0 : numberOf(b.value) - numberOf(a.value)));
  const linesOf = (rows, unit) => rows.filter(row => text(row.name)).map(row => `${text(row.name).replace(/;/g, ',')}; ${rankValue(row.value, unit)}`).join('\n');

  window.PlacarLiveArtsRules = { FORMATS, formatOf, rankValue, unitOf, sortRows, linesOf };
  if (typeof document === 'undefined' || !document.getElementById('tablePreview')) return;

  // ---- Painel ----
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const control = window.PlacarControl;
  const state = () => control.getState();
  const game = () => control.activeGame();
  const el = (tag, className, content) => { const node = document.createElement(tag); if (className) node.className = className; if (content !== undefined) node.textContent = content; return node; };
  const shown = id => { const card = $(`.card[data-live-art="${id}"]`); return Boolean(card && card.offsetParent); };
  const crest = src => { const image = el('img'); image.alt = ''; if (src) control.displayImage(image, src); else image.style.visibility = 'hidden'; return image; };

  // Tabela: formatos em desenhos e a tabela como vai entrar.
  $$('[data-table-format]').forEach(node => node.addEventListener('click', () => {
    const format = FORMATS[node.dataset.tableFormat];
    $(`[data-table-kind="${format.kind}"]`).click();
    $('#tableStyle').value = format.style;
    const group = $('#tableGroup');
    if (format.group && [...group.options].some(option => option.value === 'grid')) group.value = 'grid';
    else if (group.value === 'grid') group.selectedIndex = 0;
    group.dispatchEvent(new Event('change'));
  }));
  let tableToken = '';
  function renderTable() {
    if (!shown('table')) return;
    const request = control.shared.tableRequest();
    const format = formatOf(request.kind, request.style, request.groupId);
    const grid = [...$('#tableGroup').options].some(option => option.value === 'grid');
    $$('[data-table-format]').forEach(node => {
      node.classList.toggle('active', node.dataset.tableFormat === format);
      if (node.dataset.tableFormat === 'groups') node.disabled = !grid;
    });
    const asked = format === 'groups' ? { ...request, groupId: 'all' } : format === 'columns' ? { ...request, mode: 'page', page: 1 } : request;
    const snapshot = window.PlacarStandings.tableSnapshot(state().catalog, asked, game(), state().visual.liveRounds || {}, { detail: true });
    const token = JSON.stringify([format, snapshot && snapshot.pages, snapshot && snapshot.pageTitles]);
    if (token === tableToken) return;
    tableToken = token;
    const root = $('#tablePreview');
    root.classList.toggle('is-groups', format === 'groups');
    root.classList.toggle('is-columns', format === 'columns');
    if (!snapshot) { root.replaceChildren(el('p', 'hint', 'Escolha a competição (ou ligue o jogo a uma em Preparar jogo). Sem times neste recorte, nada entra.')); return; }
    const mine = snapshot.highlightTeams === false ? new Set() : new Set(['home', 'away'].map(side => ((game().teams || {})[side] || {}).catalogTeamId).filter(Boolean));
    const parts = (format === 'groups' ? snapshot.pages : snapshot.pages.slice(0, 1)).map((rows, index) => {
      const box = el('div', 'tp-table');
      const head = el('div', 'tp-row tp-head');
      head.append(el('b', '', snapshot.pageTitles[index] || snapshot.title), ...['P', 'J', 'V', 'SG'].map(label => el('i', '', label)));
      box.append(head, ...rows.map(row => {
        const line = el('div', `tp-row${mine.has(row.teamId) ? ' is-mine' : ''}`);
        const position = el('em', '', row.position);
        if (row.color) position.style.setProperty('--zone', row.color);
        const name = el('b');
        name.append(crest(row.crest), row.name);
        line.append(position, name, ...[row.p, row.j, row.w, row.sg].map(value => el('i', '', value)));
        return line;
      }));
      return box;
    });
    if (format !== 'groups' && snapshot.pages.length > 1) parts.push(el('p', 'hint', `Primeira de ${snapshot.pages.length} páginas.`));
    root.replaceChildren(...parts);
  }

  // Copa: os confrontos da fase (ou das fases da chave).
  let cupToken = '';
  function renderCup() {
    if (!shown('cup')) return;
    const K = window.PlacarKnockout;
    const id = $('#cupCompetition').value || game().match.catalogCompetitionId || '';
    const competition = ((state().catalog || {}).competitions || []).find(item => item.id === id);
    const enabled = competition && competition.knockout && competition.knockout.enabled;
    const phases = enabled ? K.resolveKnockout(competition, state().catalog).phases : [];
    const kind = $('#cupKind').value;
    const from = phases.findIndex(phase => phase.key === ($('#cupFrom').value || ''));
    const wanted = kind === 'phase' ? phases.filter(phase => phase.key === $('#cupPhase').value) : phases.slice(Math.max(0, from));
    const list = wanted.map(phase => K.phaseSnapshot(competition, state().catalog, phase.key)).filter(Boolean);
    const token = JSON.stringify([kind, list]);
    if (token === cupToken) return;
    cupToken = token;
    const root = $('#cupPreview');
    if (kind === 'tie') { root.replaceChildren(el('p', 'hint', 'Só o confronto do jogo, com o placar do painel.')); return; }
    if (!list.length) { root.replaceChildren(el('p', 'hint', 'Essa competição não tem mata-mata para mostrar.')); return; }
    root.replaceChildren(...list.map(phase => {
      const box = el('div', 'tp-phase');
      box.append(el('b', 'tp-title', phase.phaseTitle), ...[].concat(...phase.pages).map(pair => {
        const row = el('div', 'tp-tie');
        ['home', 'away'].forEach(side => {
          const slot = pair[side];
          const line = el('div', `tp-slot${pair.winner === side ? ' is-win' : ''}`);
          const score = slot ? `${slot.aggregate || slot.score || ''}${slot.penalties !== '' ? ` (${slot.penalties})` : ''}` : '';
          line.append(crest(slot && slot.crest), el('span', '', slot ? slot.name : 'A definir'), el('i', '', score));
          row.append(line);
        });
        return row;
      }));
      return box;
    }));
  }

  // Ranking: uma linha por time; o campo aceita time do Banco ou nome digitado.
  let rank = { unit: 'percent', rows: [{ name: '', value: '' }, { name: '', value: '' }, { name: '', value: '' }] };
  let rankReady = false;
  function syncRank() {
    const apply = window.PlacarCatalogApply;
    const named = rank.rows.map(row => { const team = apply && apply.typedTeam(state().catalog || {}, row.name); return { name: team ? team.name : row.name, value: row.value }; });
    $('#rankingRows').value = linesOf(named, rank.unit);
  }
  function drawRank() {
    $$('[data-rank-unit]').forEach(node => node.classList.toggle('is-current', node.dataset.rankUnit === rank.unit));
    const lines = rank.rows.map((row, index) => {
      const line = el('div', 'rank-row');
      const name = el('input');
      name.placeholder = 'Escolha o time ou digite o nome';
      name.maxLength = 30;
      name.value = row.name;
      name.setAttribute('aria-label', `Time ${index + 1}`);
      ['input', 'change'].forEach(type => name.addEventListener(type, () => { row.name = name.value; syncRank(); }));
      const value = el('input', 'rank-value');
      value.placeholder = rank.unit === 'text' ? 'Valor' : '0';
      value.maxLength = 10;
      if (rank.unit !== 'text') value.inputMode = 'decimal';
      value.value = rank.unit === 'text' ? text(row.value) : text(row.value).replace(/%/g, '');
      value.setAttribute('aria-label', `Valor ${index + 1}`);
      value.addEventListener('input', () => { row.value = value.value; syncRank(); });
      const remove = el('button', 'chip', '×');
      remove.type = 'button';
      remove.title = 'Tirar esta linha';
      remove.disabled = rank.rows.length === 1;
      remove.addEventListener('click', () => { rank.rows.splice(index, 1); drawRank(); });
      line.append(el('b', '', index + 1), name, value, el('span', '', rank.unit === 'percent' ? '%' : ''), remove);
      return line;
    });
    $('#rankingList').replaceChildren(...lines);
    if (window.PlacarTeamField) lines.forEach(line => window.PlacarTeamField.attach(line.querySelector('input'), () => state().catalog));
    $('#rankAdd').disabled = rank.rows.length >= 6;
    syncRank();
  }
  function startRank() {
    if (rankReady || !state()) return;
    rankReady = true;
    const last = state().visual.rankingShow || {};
    if ((last.rows || []).length) {
      rank = { unit: unitOf(last.rows), rows: last.rows.map(row => ({ name: row.name, value: text(row.value).replace(/%$/, '') })) };
      if (!$('#rankingTitle').value) {
        $('#rankingTitle').value = last.title || '';
        if (last.column) $('#rankingColumn').value = last.column;
        $('#rankingSource').value = last.source || '';
      }
    }
    drawRank();
  }
  $$('[data-rank-unit]').forEach(node => node.addEventListener('click', () => { rank.unit = node.dataset.rankUnit; drawRank(); }));
  $('#rankAdd').addEventListener('click', () => { if (rank.rows.length < 6) rank.rows.push({ name: '', value: '' }); drawRank(); });
  $('#rankTeams').addEventListener('click', () => {
    const teams = ['home', 'away'].map(side => text(((game().teams || {})[side] || {}).name)).filter(Boolean);
    const rest = rank.rows.filter(row => text(row.name) && !teams.includes(row.name));
    rank.rows = [...teams.map(name => rank.rows.find(row => row.name === name) || { name, value: '' }), ...rest].slice(0, 6);
    drawRank();
  });
  $('#rankSort').addEventListener('click', () => { rank.rows = sortRows(rank.rows); drawRank(); });

  // Confronto direto digitado (guardado neste jogo).
  const manual = () => ((game().match.h2h || {}).manual) || {};
  let mode = 'sofascore';
  function renderH2h() {
    const abbr = side => text(((game().teams || {})[side] || {}).abbr) || (side === 'home' ? 'Casa' : 'Visitante');
    $$('[data-h2h-side]').forEach(node => { const label = `${node.dataset.h2hLabel} ${abbr(node.dataset.h2hSide)}`; if (node.textContent !== label) node.textContent = label; });
    $$('[data-h2h-mode]').forEach(node => node.classList.toggle('is-current', node.dataset.h2hMode === mode));
    $('#h2hSofa').hidden = mode === 'manual';
    $('#h2hManual').hidden = mode !== 'manual';
    $$('[data-h2h-field]').forEach(input => { if (document.activeElement !== input) input.value = text(manual()[input.dataset.h2hField]); });
    const games = manual().games || [];
    const root = $('#h2hGames');
    if (root.contains(document.activeElement)) return;
    const token = JSON.stringify([games, abbr('home'), abbr('away')]);
    if (root.dataset.token === token) return;
    root.dataset.token = token;
    root.replaceChildren(...Array.from({ length: Math.min(6, games.length + 1) }, (_, index) => {
      const item = games[index] || {};
      const row = el('div', 'h2h-game');
      const field = (key, placeholder, size) => { const input = el('input'); input.placeholder = placeholder; input.maxLength = size; input.value = text(item[key]); input.dataset.key = key; return input; };
      const inputs = [field('date', 'Data', 8), field('comp', 'Competição', 24), field('hs', abbr('home'), 2), field('as', abbr('away'), 2)];
      inputs.forEach(input => input.addEventListener('change', () => {
        const list = (manual().games || []).slice();
        list[index] = Object.fromEntries(inputs.map(node => [node.dataset.key, node.value.trim()]));
        control.queuePatch({ match: { h2h: { manual: { games: list.filter(entry => entry && (entry.date || entry.comp || entry.hs || entry.as)) } } } });
      }));
      row.append(...inputs);
      return row;
    }));
  }
  $$('[data-h2h-field]').forEach(input => input.addEventListener('change', () => control.queuePatch({ match: { h2h: { manual: { [input.dataset.h2hField]: input.value.trim() } } } })));
  $$('[data-h2h-mode]').forEach(node => node.addEventListener('click', () => { mode = node.dataset.h2hMode; renderH2h(); }));
  control.shared.h2hManual = () => mode === 'manual';

  function render() {
    if (!state() || !control.liveShown()) return;
    startRank();
    renderTable();
    renderCup();
    if (shown('h2h')) renderH2h();
  }
  ['#cupCompetition', '#cupKind', '#cupFrom', '#cupPhase', '#tableCompetition', '#tableGroup', '#tableMode', '#tablePage', '#tableTop', '#tableTeams', '#tableLive', '#tableHighlightTeams'].forEach(selector => { const node = $(selector); if (node) node.addEventListener('change', () => setTimeout(render, 0)); });
  document.addEventListener('placar:live-art', () => setTimeout(render, 0));
  control.registerArea('liveArts', { render });
})();
