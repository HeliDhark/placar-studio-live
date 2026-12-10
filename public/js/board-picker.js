(function () {
  'use strict';

  // Barra lateral › PLACAR (modelo único, 10/12/2026): o modelo escolhido vale para todas as cenas e troca no ar na hora.
  // Plano B: lista de outros modelos (marcar e pôr em ordem). O tema do painel segue o modelo (com a abertura dele).
  const root = document.getElementById('boardPicker');
  const control = window.PlacarControl;
  const B = window.PlacarBoardModel;
  if (!root || !control || !B) return;
  const models = root.querySelector('#boardModels');
  const list = root.querySelector('#boardFallbackList');
  const summary = root.querySelector('#boardFallback > summary');
  let lastModel = null;

  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => {
      if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
    });
    children.forEach(child => child && node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child));
    return node;
  };
  const swatch = colors => el('i', { 'aria-hidden': 'true' }, colors.map(color => el('b', { style: `background:${color}` })));
  const saveFallback = next => control.queuePatch({ visual: { boardFallback: next } });

  function render() {
    const state = control.getState();
    if (!state) return;
    const model = B.boardModel(state);
    const fallback = B.cleanFallback((state.visual || {}).boardFallback, '');
    models.replaceChildren(...B.MODELS.map(item => el('button', {
      type: 'button', class: `board-option${item.id === model ? ' on' : ''}`, 'aria-pressed': String(item.id === model), 'data-board-model': item.id,
      onclick: () => { if (item.id !== model) control.queuePatch({ visual: { boardModel: item.id } }); }
    }, [swatch(item.colors), item.label, item.id === model ? el('em', { text: 'no ar' }) : null])));
    // Plano B: os marcados primeiro, na ordem; o modelo no ar fica marcado como "no ar" e é pulado.
    const order = [...fallback, ...B.MODELS.map(item => item.id).filter(id => !fallback.includes(id))];
    list.replaceChildren(...order.map(id => {
      const on = fallback.includes(id);
      const at = fallback.indexOf(id);
      const move = step => { const next = [...fallback]; next.splice(at, 1); next.splice(at + step, 0, id); saveFallback(next); };
      return el('div', { class: `board-fallback-row${id === model ? ' is-model' : ''}` }, [
        el('label', {}, [el('input', { type: 'checkbox', checked: on, 'data-board-fallback': id,
          onchange: event => saveFallback(event.target.checked ? [...fallback, id] : fallback.filter(item => item !== id)) }),
        on ? el('b', { text: `${at + 1}º` }) : null, B.labelOf(id), id === model ? el('em', { text: 'no ar' }) : null]),
        on ? el('span', {}, [
          el('button', { type: 'button', class: 'chip small', text: '↑', title: 'Subir', disabled: at === 0, onclick: () => move(-1) }),
          el('button', { type: 'button', class: 'chip small', text: '↓', title: 'Descer', disabled: at === fallback.length - 1, onclick: () => move(1) })
        ]) : null
      ]);
    }));
    const active = fallback.filter(id => id !== model);
    summary.textContent = active.length ? `Plano B: ${active.map(B.labelOf).join(' → ')}` : 'Plano B: nenhum';
    // Tema do painel segue o modelo escolhido na barra (sem escolha ainda, o tema fica como o operador deixou).
    if (model !== lastModel && B.cleanModel((state.visual || {}).boardModel)) {
      const themes = window.PlacarThemes;
      const theme = B.themeOf(model);
      if (themes && themes.pick && themes.current && themes.current() !== theme) themes.pick(theme);
      lastModel = model;
    }
  }
  control.registerArea('boardPicker', { render });
})();
