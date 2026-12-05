(function () {
  'use strict';

  // Artes salvas (Ao vivo): cada cartão de arte com botão Mostrar ganha "Salvar esta". A arte salva guarda o que estava
  // preenchido no cartão (campos e pessoas extras) e, ao clicar nela, volta para o cartão e entra no ar SOZINHA,
  // sem juntar com as outras salvas. Fica no estado do placar (visual.savedArts), então aparece em qualquer painel.

  // ---- Regras puras (testadas) ----
  const MAX = 30;
  const clean = (value, max) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
  // Nome do botão: o primeiro texto preenchido (nome, assunto, título...).
  function labelOf(snapshot, fallback) {
    const first = Object.values((snapshot && snapshot.fields) || {}).find(value => typeof value === 'string' && clean(value, 40) && !/^#[0-9a-f]{6}$/i.test(value) && !/^\d+$/.test(value));
    return clean(first, 40) || fallback;
  }
  function addSaved(list, snapshot, now = Date.now()) {
    const items = Array.isArray(list) ? list.slice() : [];
    const label = labelOf(snapshot, `Arte ${items.length + 1}`);
    items.push({ id: `s${now.toString(36)}`, label, fields: snapshot.fields || {}, extras: snapshot.extras || [] });
    return items.slice(-MAX);
  }
  const removeSaved = (list, id) => (Array.isArray(list) ? list : []).filter(item => item.id !== id);

  window.PlacarSavedArtsRules = { labelOf, addSaved, removeSaved, MAX };
  if (typeof document === 'undefined') return;

  // ---- Painel ----
  const control = window.PlacarControl;
  if (!control) return;
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const savedOf = art => (((control.getState() || {}).visual || {}).savedArts || {})[art] || [];
  const fieldsOf = card => $$('input[id], select[id], textarea[id]', card).filter(node => node.type !== 'file' && !node.closest('.saved-arts'));
  const extrasBox = card => card.querySelector('[id$="ExtraPeople"]');

  function snapshot(card) {
    const fields = {};
    fieldsOf(card).forEach(node => { fields[node.id] = node.type === 'checkbox' ? node.checked : node.value; });
    const box = extrasBox(card);
    const extras = box ? $$('.gc-person', box).map(row => Object.fromEntries($$('[data-field]', row).map(node => [node.dataset.field, node.value]))) : [];
    return { fields, extras };
  }

  function restore(card, item) {
    const box = extrasBox(card);
    if (box) {
      // Só as pessoas desta arte: tira as extras do cartão e põe as que foram salvas.
      $$('.gc-person', box).forEach(row => { const remove = $$('button', row).pop(); if (remove) remove.click(); else row.remove(); });
      const add = card.querySelector('[id$="AddPerson"]');
      (item.extras || []).forEach(person => {
        if (!add || add.disabled) return;
        add.click();
        const row = $$('.gc-person', box).pop();
        Object.entries(person).forEach(([field, value]) => { const node = row && row.querySelector(`[data-field="${field}"]`); if (node && field !== 'player') node.value = value; });
      });
    }
    Object.entries(item.fields || {}).forEach(([id, value]) => {
      const node = document.getElementById(id);
      if (!node || !card.contains(node)) return;
      if (node.type === 'checkbox') node.checked = value === true;
      else node.value = value;
      node.dispatchEvent(new Event('input', { bubbles: true }));
      node.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  function render(card) {
    const art = card.dataset.liveArt;
    const box = card.querySelector('.saved-arts-list');
    const items = savedOf(art);
    const key = JSON.stringify(items.map(item => [item.id, item.label]));
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.replaceChildren(...items.map(item => {
      const chip = document.createElement('span');
      chip.className = 'saved-art';
      const play = document.createElement('button');
      play.type = 'button';
      play.className = 'chip saved-art-play';
      play.textContent = `▶ ${item.label}`;
      play.title = 'Põe só esta arte no ar';
      play.addEventListener('click', () => {
        const current = savedOf(art).find(value => value.id === item.id);
        if (!current) return;
        restore(card, current);
        const show = card.querySelector('.stat-footer .button.success');
        if (show) show.click();
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'chip saved-art-remove';
      remove.textContent = '×';
      remove.title = 'Apagar esta arte salva';
      remove.addEventListener('click', () => control.queuePatch({ visual: { savedArts: { [art]: removeSaved(savedOf(art), item.id) } } }));
      chip.append(play, remove);
      return chip;
    }));
    card.querySelector('.saved-arts-empty').hidden = items.length > 0;
  }

  function bind() {
    $$('[data-live-art]').forEach(card => {
      const show = card.querySelector('.stat-footer .button.success');
      if (!show || card.querySelector('.saved-arts') || !fieldsOf(card).length) return;
      const bar = document.createElement('div');
      bar.className = 'saved-arts';
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'chip saved-arts-save';
      save.textContent = '+ Salvar esta';
      save.title = 'Guarda o que está preenchido para pôr no ar depois, sozinha';
      save.addEventListener('click', () => {
        const art = card.dataset.liveArt;
        if (savedOf(art).length >= MAX) return control.toast(`Até ${MAX} artes salvas por cartão. Apague alguma.`, true);
        const next = addSaved(savedOf(art), snapshot(card));
        control.queuePatch({ visual: { savedArts: { [art]: next } } });
        control.toast(`Arte salva: ${next[next.length - 1].label}.`);
      });
      const empty = document.createElement('span');
      empty.className = 'hint saved-arts-empty';
      empty.textContent = 'Salve para pôr no ar depois, uma de cada vez.';
      const list = document.createElement('span');
      list.className = 'saved-arts-list';
      bar.append(save, list, empty);
      show.closest('.stat-footer').after(bar);
      render(card);
    });
  }

  control.registerArea('savedArts', { render: () => { if (control.getState()) $$('[data-live-art]').forEach(card => { if (card.querySelector('.saved-arts')) render(card); }); } });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
