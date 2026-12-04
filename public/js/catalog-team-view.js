(function () {
  'use strict';

  // Banco didático: selos do time (usados no cartão do lugar) e, na ficha do time, as abas Resumo / Cadastro / Elenco /
  // Versões / Trilha, o Resumo (o que o time tem e o que acontece no placar se faltar) e o campo com os titulares padrão.
  // Tudo aqui só LÊ o formulário da ficha e marca/desmarca as caixas que já existem; quem salva continua sendo catalog.js.
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const esc = value => String(value || '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const POS = { GK: 'GOL', DF: 'DEF', MF: 'MEI', FW: 'ATA' };
  const hex = (value, fallback) => /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : fallback;

  // Cor que o placar usa de verdade na sigla (o placar troca sozinho quando a cadastrada não dá leitura).
  function shownText(primary, text, secondary) {
    const P = window.Placar;
    const p = hex(primary, '#e33b2f');
    const t = hex(text, '#ffffff');
    return P && P.teamContrastColor ? String(P.teamContrastColor(p, t, hex(secondary, '')) || t).toLowerCase() : t;
  }

  // Selos do time a partir do cadastro salvo: o que falta e o que o programa ajusta sozinho.
  function status(catalog, team) {
    const A = window.PlacarCatalogApply;
    const roster = A ? A.rosterForTeam(catalog, team) : [];
    const coaches = A ? A.coachesForTeam(catalog, team) : [];
    const missing = [];
    const info = [];
    if (!team.crest && !(team.type === 'national' && team.flagShield !== false)) missing.push('Sem escudo');
    if (!roster.length) missing.push('Sem elenco');
    if (!coaches.length) missing.push('Sem técnico');
    const text = shownText(team.primary, team.textColor, team.secondary);
    if (text !== hex(team.textColor, '#ffffff')) info.push('Texto ajustado sozinho');
    return { ready: !missing.length, missing, info, roster: roster.length, text };
  }

  function create(options) {
    let tab = 'details';
    let teamKey = null;
    let frame = 0;
    const root = () => $('[data-catalog-editor="teams"]');

    function setTab(next) {
      tab = next;
      const box = root();
      if (!box) return;
      $$('[data-team-tab]', box).forEach(button => {
        button.classList.toggle('active', button.dataset.teamTab === tab);
        button.setAttribute('aria-pressed', String(button.dataset.teamTab === tab));
      });
      $$('[data-team-pane]', box).forEach(pane => pane.classList.toggle('team-pane-off', pane.dataset.teamPane !== tab));
      schedule();
    }

    // Elenco como está no formulário agora (inclusive o que ainda não foi salvo).
    function roster() {
      return $$('#catalogTeamRoster .catalog-roster-row').map(row => {
        const member = $('.roster-member', row);
        const starter = $('.roster-starter', row);
        return member ? { id: member.value, name: row.dataset.name || '', number: row.dataset.number || '', pos: row.dataset.pos || '', starter: Boolean(starter && starter.checked), row, input: starter } : null;
      }).filter(Boolean);
    }

    function numberIssues(list) {
      const byNumber = new Map();
      list.forEach(player => { if (player.number) byNumber.set(player.number, [...(byNumber.get(player.number) || []), player.name]); });
      return {
        dup: [...byNumber].filter(([, names]) => names.length > 1),
        none: list.filter(player => !player.number).map(player => player.name)
      };
    }

    const mini = (bg, color, abbr, shape) => `<div class="tv-score ${shape}"><span style="background:${bg};color:${color}">${esc(abbr || '???')}</span><span>2</span><span>1</span><span>ADV</span></div>`;
    const line = (state, title, text, action = '') => `<div class="tv-check"><span class="tv-dot ${state}">${state === 'ok' ? '✓' : state === 'auto' ? 'i' : '!'}</span><b>${esc(title)}</b><span class="hint">${text}</span>${action}</div>`;
    const go = (target, label) => `<button type="button" class="button small" data-team-go="${target}">${esc(label)}</button>`;

    function renderSummary() {
      const box = $('#catalogTeamSummary');
      if (!box) return;
      const name = $('#catalogTeamName').value.trim();
      const abbr = $('#catalogTeamAbbr').value.trim().toUpperCase();
      const primary = $('#catalogTeamPrimary').value;
      const secondary = $('#catalogTeamSecondary').value;
      const text = $('#catalogTeamTextColor').value;
      const shown = shownText(primary, text, secondary);
      const national = $('#catalogTeamType').value === 'national';
      const crest = Boolean($('#catalogTeamCrestPreview').getAttribute('src')) || (national && $('#catalogTeamFlagShield').checked);
      const list = roster();
      const issues = numberIssues(list);
      const starters = list.filter(player => player.starter).length;
      const coaches = $$('#catalogTeamCoaches input:checked').map(input => {
        // Nome do técnico = primeiro texto da linha (a nacionalidade vem depois, em <small>).
        const span = input.parentElement.querySelector('span');
        return span && span.firstChild ? span.firstChild.textContent.trim() : '';
      }).filter(Boolean);
      const count = pos => list.filter(player => player.pos === pos).length;
      const sofa = $('#catalogTeamIdSofascore').value.trim();
      const track = $('#catalogTeamTrackName').textContent.trim();
      const warns = [];
      const rows = [];
      rows.push(line(name && abbr ? 'ok' : 'mis', 'Nome e sigla', name && abbr ? `${esc(name)} · ${esc(abbr)}` : 'falta o nome ou a sigla · o placar mostra só o que tiver', name && abbr ? '' : go('details', 'Preencher')));
      if (!(name && abbr)) warns.push('falta nome ou sigla');
      rows.push(line(crest ? 'ok' : 'mis', 'Escudo', crest ? 'aparece no placar, na tabela e na chave' : 'sem escudo · o placar mostra só a sigla', crest ? '' : go('details', 'Enviar escudo')));
      if (!crest) warns.push('sem escudo');
      rows.push(shown === hex(text, '#ffffff')
        ? line('ok', 'Cores', 'a sigla fica legível no placar')
        : line('auto', 'Cor do texto', `a cor do texto cadastrada não dá leitura nesse fundo; o placar troca sozinho para <b style="color:${shown};background:${primary};padding:0 6px;border-radius:4px">${shown === hex(secondary, '') ? 'a secundária' : shown === '#ffffff' ? 'branco' : 'escuro'}</b>. Só mude se quiser outra.`, `<button type="button" class="button small" data-team-text="${shown}">Usar essa cor</button>`));
      rows.push(line(coaches.length ? 'ok' : 'mis', 'Técnico', coaches.length ? `${esc(coaches.join(', '))} · sai na escalação` : 'nenhum marcado · a escalação sai sem técnico', coaches.length ? '' : go('roster', 'Escolher')));
      if (!coaches.length) warns.push('sem técnico');
      rows.push(line(list.length ? 'ok' : 'mis', 'Elenco', list.length ? `${list.length} jogadores (${count('GK')} GOL, ${count('DF')} DEF, ${count('MF')} MEI, ${count('FW')} ATA)` : 'nenhum jogador · dá para jogar, mas escalação e faixa de gol ficam sem nome', list.length ? '' : go(sofa ? 'details' : 'roster', sofa ? 'Puxar do SofaScore' : 'Adicionar')));
      if (!list.length) warns.push('sem elenco');
      if (list.length) {
        const parts = [...issues.dup.map(([number, names]) => `número ${esc(number)} em ${esc(names.join(' e '))}`), ...(issues.none.length ? [`${esc(issues.none.slice(0, 3).join(', '))}${issues.none.length > 3 ? ` e mais ${issues.none.length - 3}` : ''} sem número`] : [])];
        rows.push(line(parts.length ? 'mis' : 'ok', 'Números', parts.length ? `${parts.join('; ')} · o placar mostra o mesmo número (ou nenhum)` : 'cada jogador com o seu número', parts.length ? go('roster', 'Corrigir') : ''));
        if (issues.dup.length) warns.push(`${issues.dup.length === 1 ? `número ${issues.dup[0][0]} repetido` : `${issues.dup.length} números repetidos`}`);
        if (issues.none.length) warns.push(`${issues.none.length} sem número`);
        rows.push(line(starters === 11 ? 'ok' : 'mis', 'Titulares padrão', starters === 11 ? '11 marcados · o Preparar jogo já começa com eles' : `${starters} de 11 marcados · ao escolher o time no jogo, você completa na hora`, starters === 11 ? '' : go('roster', 'Escolher 11')));
        if (starters !== 11) warns.push(starters ? `${starters} de 11 titulares padrão` : 'nenhum titular padrão');
      }
      rows.push(line(sofa ? 'ok' : 'auto', 'SofaScore', sofa ? `ligado (ID ${esc(sofa)}) · elenco, técnico e jogos podem vir de lá` : 'sem ID · tudo fica à mão (cole o link na aba Cadastro para ligar)', sofa ? '' : go('details', 'Ligar')));
      rows.push(line('ok', 'Trilha de gol', esc(track || 'trilha padrão do Banco'), go('track', 'Trocar')));
      const title = name || 'O time';
      const blocking = !(name && abbr) || !list.length;
      const banner = !warns.length ? `<div class="tv-banner ok">✓ <span><b>${esc(title)} está pronto para o jogo.</b> Tudo o que o placar usa está cadastrado.</span></div>`
        : `<div class="tv-banner ${blocking ? 'warn' : 'warn'}">! <span><b>${esc(title)} ${blocking ? 'ainda não está completo' : 'está pronto para o jogo'}</b>, ${blocking ? 'falta' : 'com avisos'}: ${esc(warns.join(', '))}.</span></div>`;
      box.innerHTML = `${banner}<div class="tv-grid"><div class="tv-card"><h3>O que o time tem</h3><p class="hint">Cada linha diz se está tudo certo e o que acontece no placar se faltar.</p><div class="tv-list">${rows.join('')}</div></div>
        <div class="tv-card"><h3>Como sai no placar</h3><p class="hint">Prévia com as cores do cadastro. Muda na hora quando você troca uma cor.</p>
        <div class="tv-previews"><div>${mini(primary, shown, abbr, 'flat')}<small>Padrão</small></div><div>${mini(primary, shown, abbr, 'square')}<small>TV</small></div><div>${mini(primary, shown, abbr, 'round')}<small>SporTV</small></div></div>
        <div class="tv-swatches"><button type="button" data-team-go="details"><i style="background:${primary}"></i>Principal<br>${esc(primary)}</button><button type="button" data-team-go="details"><i style="background:${secondary}"></i>Secundária<br>${esc(secondary)}</button><button type="button" data-team-go="details"><i style="background:${text}"></i>Texto<br>${esc(text)}</button></div></div></div>`;
    }

    // Linhas do campo pela formação: goleiro + números da formação (ex.: 4-3-3 → 1, 4, 3, 3).
    function lines() {
      const typed = $('#catalogTeamFormation').value.trim();
      const counts = /^\d(-\d){1,4}$/.test(typed) && typed.split('-').map(Number).reduce((a, b) => a + b, 0) === 10 ? typed.split('-').map(Number) : [4, 3, 3];
      return [1, ...counts];
    }

    function renderPitch() {
      const box = $('#catalogTeamPitch');
      if (!box) return;
      const list = roster();
      if (!list.length) { box.innerHTML = '<div class="tv-banner warn">! <span>Sem elenco ainda. Adicione jogadores aqui embaixo ou puxe do SofaScore na aba Cadastro; depois os titulares aparecem no campo.</span></div>'; return; }
      const issues = numberIssues(list);
      const order = { GK: 0, DF: 1, MF: 2, FW: 3 };
      const starters = list.filter(player => player.starter).sort((a, b) => (order[a.pos] ?? 2) - (order[b.pos] ?? 2));
      const rowsCount = lines();
      let index = 0;
      const dots = [];
      rowsCount.forEach((amount, lineIndex) => {
        const y = 90 - lineIndex * (76 / (rowsCount.length - 1));
        for (let k = 0; k < amount; k += 1) {
          const player = starters[index];
          index += 1;
          const x = (k + 1) * 100 / (amount + 1);
          dots.push(player
            ? `<button type="button" class="tv-player" style="left:${x}%;top:${y}%" data-pitch-out="${esc(player.id)}" title="Tirar dos titulares"><i>${esc(player.number || '?')}</i><span>${esc(player.name)}</span></button>`
            : `<span class="tv-player empty" style="left:${x}%;top:${y}%"><i>+</i><span>vaga</span></span>`);
        }
      });
      const extra = starters.slice(index);
      const warn = [...issues.dup.map(([number, names]) => `Número ${esc(number)}: ${esc(names.join(' e '))}`), ...(issues.none.length ? [`Sem número: ${esc(issues.none.join(', '))}`] : [])];
      box.innerHTML = `<div class="tv-pitch-head"><div><h3>Titulares padrão · ${esc(rowsCount.slice(1).join('-'))}</h3><p class="hint">Arraste um jogador da lista para o campo, ou marque "titular". Clique no campo para tirar. É com eles que o Preparar jogo começa. A formação fica na aba Cadastro.</p></div><div class="button-row no-margin"><button type="button" class="button small" data-pitch-suggest>Sugerir 11</button><button type="button" class="button small ghost" data-pitch-clear>Limpar</button></div></div>
        <div class="tv-pitch" data-pitch-drop>${dots.join('')}</div>
        ${extra.length ? `<p class="hint">Mais de 11 marcados: ${esc(extra.map(player => player.name).join(', '))}. Só 11 são salvos.</p>` : ''}
        ${warn.length ? `<div class="tv-banner warn">! <span>${warn.join(' · ')} — o placar mostra o mesmo número (ou nenhum). Use "Limpar elenco" ou corrija o número na ficha do jogador.</span></div>` : ''}`;
      list.forEach(player => { player.row.draggable = true; player.row.dataset.dragPlayer = player.id; });
    }

    function setStarter(id, on) {
      const player = roster().find(item => item.id === id);
      if (!player || !player.input || player.input.checked === on) return;
      if (on && roster().filter(item => item.starter).length >= 11) { options.toast('Já há 11 titulares. Tire um do campo antes.', true); return; }
      player.input.checked = on;
      player.input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // Sugestão: os primeiros de cada posição na ordem do elenco, completando com quem sobrar. Não salva sozinho.
    function suggest() {
      const list = roster();
      const [gk, ...counts] = lines();
      const need = { GK: gk, DF: counts[0] || 0, MF: counts.slice(1, -1).reduce((a, b) => a + b, 0), FW: counts.length > 1 ? counts[counts.length - 1] : 0 };
      const picked = [];
      // Pelo número da camisa (1, 2, 3…): costuma ser o time-base; sem número fica por último.
      list.sort((a, b) => (Number(a.number) || 999) - (Number(b.number) || 999));
      Object.entries(need).forEach(([pos, amount]) => list.filter(player => player.pos === pos).slice(0, amount).forEach(player => picked.push(player.id)));
      list.filter(player => !picked.includes(player.id) && player.pos !== 'GK').forEach(player => { if (picked.length < 11) picked.push(player.id); });
      list.forEach(player => { if (player.input) player.input.checked = picked.includes(player.id); });
      const first = list[0] && list[0].input;
      if (first) first.dispatchEvent(new Event('change', { bubbles: true }));
      options.toast('Sugestão marcada. Confira e clique em Salvar para guardar.');
    }

    function render() {
      frame = 0;
      if (!root() || root().hidden) return;
      renderSummary();
      renderPitch();
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(render); }

    // Chamado depois que a ficha é preenchida: time novo abre em Cadastro; time salvo abre no Resumo.
    function refresh(team) {
      const key = team && team.id ? team.id : '';
      if (key !== teamKey) { teamKey = key; setTab(key ? 'summary' : 'details'); }
      schedule();
    }

    function bind() {
      const box = root();
      if (!box) return;
      $$('[data-team-tab]', box).forEach(button => button.addEventListener('click', () => setTab(button.dataset.teamTab)));
      box.addEventListener('click', event => {
        const goTo = event.target.closest('[data-team-go]');
        if (goTo) { setTab(goTo.dataset.teamGo); return; }
        const textButton = event.target.closest('[data-team-text]');
        if (textButton) { const input = $('#catalogTeamTextColor'); input.value = textButton.dataset.teamText; input.dispatchEvent(new Event('input', { bubbles: true })); schedule(); return; }
        const out = event.target.closest('[data-pitch-out]');
        if (out) { setStarter(out.dataset.pitchOut, false); return; }
        if (event.target.closest('[data-pitch-suggest]')) { suggest(); return; }
        if (event.target.closest('[data-pitch-clear]')) { const list = roster(); list.forEach(player => { if (player.input) player.input.checked = false; }); if (list[0] && list[0].input) list[0].input.dispatchEvent(new Event('change', { bubbles: true })); }
      });
      box.addEventListener('dragstart', event => { const row = event.target.closest && event.target.closest('[data-drag-player]'); if (row) event.dataTransfer.setData('text/plain', row.dataset.dragPlayer); });
      box.addEventListener('dragover', event => { if (event.target.closest('[data-pitch-drop]')) event.preventDefault(); });
      box.addEventListener('drop', event => { if (!event.target.closest('[data-pitch-drop]')) return; event.preventDefault(); setStarter(event.dataTransfer.getData('text/plain'), true); });
      ['input', 'change'].forEach(type => box.addEventListener(type, event => { if (!event.target.closest('#catalogTeamSummary, #catalogTeamPitch')) schedule(); }));
      const watch = new MutationObserver(schedule);
      ['#catalogTeamRoster', '#catalogTeamCoaches', '#catalogTeamTrackName'].forEach(selector => { const node = $(selector); if (node) watch.observe(node, { childList: true, subtree: true, characterData: true }); });
      const crest = $('#catalogTeamCrestPreview');
      if (crest) watch.observe(crest, { attributes: true, attributeFilter: ['src'] });
      new MutationObserver(schedule).observe(box, { attributes: true, attributeFilter: ['hidden'] });
    }

    return { bind, refresh, setTab, render };
  }

  window.PlacarTeamView = { create, status, shownText };
})();
