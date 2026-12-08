(function () {
  'use strict';

  // Ajustes › Botões: pasta de arquivos prontos, endereços e os comandos que precisam deste painel (Mesa e OBS).
  const control = window.PlacarControl;
  if (!control || !document.getElementById('buttonsCard')) return;
  const $ = selector => document.querySelector(selector);
  const toast = (message, bad) => control.toast(message, bad);
  const ask = async (body) => {
    const reply = await fetch('/api/botoes', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    const data = await reply.json();
    if (!reply.ok) throw new Error(data.message || 'Não foi possível.');
    return data;
  };
  let commands = [];

  async function load() {
    const data = await ask();
    commands = data.commands;
    const select = $('#buttonsCommand');
    const groups = [...new Set(commands.map(item => item.group))];
    const keep = select.value;
    select.replaceChildren(...groups.map(group => {
      const node = document.createElement('optgroup');
      node.label = group;
      commands.filter(item => item.group === group).forEach(item => node.appendChild(new Option(`${item.label}${item.where === 'panel' ? ' (painel aberto e OBS conectado)' : ''}`, item.id)));
      return node;
    }));
    if (keep) select.value = keep;
    $('#buttonsFolder').textContent = data.hasFiles ? data.folder : 'A pasta ainda não foi criada.';
    $('#buttonsOpen').disabled = !data.hasFiles;
    if ($('#buttonsPluginOpen')) $('#buttonsPluginOpen').disabled = !data.hasPlugin;
    if ($('#buttonsPluginState')) $('#buttonsPluginState').textContent = data.hasPlugin ? `Pronto em: ${data.pluginFolder}` : 'Ainda não gerado.';
    if ($('#buttonsIconsOpen')) $('#buttonsIconsOpen').disabled = !data.hasIcons;
    if ($('#buttonsIconsState')) $('#buttonsIconsState').textContent = data.hasIcons ? `Pronto em: ${data.iconsFolder}` : (data.obsBridgeReady ? 'Ponte do OBS ligada: funciona também com o painel fechado.' : 'Ainda não gerado.');
  }
  const run = (selector, work) => {
    const target = $(selector);
    if (!target) return;
    target.addEventListener('click', async event => {
      const node = event.currentTarget;
      node.disabled = true;
      try { await work(); } catch (error) { toast(error.message, true); } finally { node.disabled = false; await load().catch(() => {}); }
    });
  };
  run('#buttonsMake', async () => { const data = await ask({ action: 'files' }); toast(`${data.count} arquivos prontos. No teclado: ação "Abrir" e escolha o arquivo.`); });
  run('#buttonsOpen', () => ask({ action: 'open' }));
  run('#buttonsPluginMake', async () => { const data = await ask({ action: 'plugin' }); toast(`Plugin do Stream Deck gerado em ${data.folder}.`); });
  run('#buttonsPluginOpen', () => ask({ action: 'open-plugin' }));
  run('#buttonsIconsMake', async () => { const data = await ask({ action: 'icons' }); toast(`${data.count} ícones PNG no tema SporTV gerados (inclui pasta Ampligame 6 teclas).`); });
  run('#buttonsIconsOpen', () => ask({ action: 'open-icons' }));
  run('#buttonsDeckCopy', async () => {
    const link = `${window.location.origin}/deck.html`;
    await navigator.clipboard.writeText(link);
    toast('Link da tela Stream Deck copiado.');
  });
  run('#buttonsCopy', async () => {
    const { address } = await ask({ action: 'address', id: $('#buttonsCommand').value });
    await navigator.clipboard.writeText(address);
    toast('Endereço copiado. Ele só funciona neste computador.');
  });
  run('#buttonsTest', async () => { const result = await ask({ action: 'run', id: $('#buttonsCommand').value }); toast(result.message, !result.ok); });
  run('#buttonsKey', async () => {
    if (!confirm('Trocar a chave? Os botões e endereços antigos param de funcionar (os arquivos da pasta são refeitos).')) return;
    await ask({ action: 'key' });
    toast('Chave trocada.');
  });

  // ---- Comandos que precisam do painel ----
  const connected = () => Boolean(window.PlacarObsLink && window.PlacarObsLink.connected());
  const CLICKS = {
    ar: '#mesaTake', corte: '[data-mesa-take="cut"]', fade: '[data-mesa-take="fade"]', 'faixa-ciano': '[data-mesa-take="cyan"]', 'faixa-roxa': '[data-mesa-take="purple"]',
    replay: '#mesaReplaySave', 'vinheta-melhores': '#mesaVinhetaA', 'vinheta-intervalo': '#mesaVinhetaB', 'vinheta-institucional': '#mesaVinhetaC', 'vinheta-institucional-2': '#mesaVinhetaE', 'vinheta-premiere': '#mesaVinhetaD'
  };
  async function perform(id) {
    if (!connected()) throw new Error('OBS não conectado.');
    const scene = /^cena-(\d)$/.exec(id);
    if (scene) {
      if (!window.PlacarMesa || !window.PlacarMesa.next(Number(scene[1]))) throw new Error(`Não há cena ${scene[1]} na Mesa.`);
      return 'Próxima cena escolhida.';
    }
    const mute = /^mudo-(\d)$/.exec(id);
    if (mute) {
      const name = window.PlacarMesa && window.PlacarMesa.channel(Number(mute[1]));
      if (!name) throw new Error(`Não há canal ${mute[1]} no áudio da Mesa.`);
      await window.PlacarObsLink.request('ToggleInputMute', { inputName: name });
      return `${name}: mudo trocado.`;
    }
    const node = CLICKS[id] && $(CLICKS[id]);
    if (!node) throw new Error('Comando desconhecido.');
    if (node.disabled) throw new Error(`"${node.textContent.trim()}" não está disponível agora.`);
    node.click();
    return 'Feito.';
  }
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  // Um pedido aberto esperando: funciona mesmo com a aba do painel atrás de outra.
  async function listen() {
    for (;;) {
      try {
        if (!connected()) { await sleep(1500); continue; }
        const { event } = await (await fetch('/api/botoes/fila', { cache: 'no-store' })).json();
        if (!event) continue;
        let result;
        try { result = { ok: true, message: await perform(event.id) }; } catch (error) { result = { ok: false, message: error.message }; toast(error.message, true); }
        fetch('/api/botoes/fila', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turn: event.turn, ...result }) }).catch(() => {});
      } catch { await sleep(2000); }
    }
  }
  listen();
  control.registerArea('buttons', { onOpen: () => load().catch(() => {}) });
  document.querySelectorAll('[data-page-target="settings"]').forEach(node => node.addEventListener('click', () => load().catch(() => {})));
})();
