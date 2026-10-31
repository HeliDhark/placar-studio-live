(function () {
  'use strict';

  // Ajustes: controle remoto pela internet, alimentadores do Windows, aparelhos remotos e backup.
  const control = window.PlacarControl;
  const { $, $$, queuePatch, patchPath, toast, activeGame, activeVisual, patchActiveVisual, cloneVisualItems, displayImage, clone, deepMerge, inputValue, openPage, renderAll, resizePreview, safeObject } = control;
  const { api, readPath, fileToDataUrl, gameItems, resolveGame, visualItems, resolveVisual } = window.Placar;
  const state = () => control.getState();
  let remoteSnapshot = control.shared.remoteSnapshot = null;
  let remotePollBusy = false;
  let remotePanelSnapshot = null;
  let remotePanelPollBusy = false;
  let remotePanelActionBusy = false;
  let windowsFeederSnapshot = null;
  let windowsFeederPollBusy = false;

  function renderWindowsFeeder() {
    if (!windowsFeederSnapshot) return;
    const panel = $('#windowsFeederConnection');
    const title = $('strong', panel);
    const detail = $('small', panel);
    panel.classList.remove('connected', 'stale');
    if (!windowsFeederSnapshot.supported) {
      title.textContent = 'Disponível no pacote para Windows';
      detail.textContent = 'O alimentador invisível é iniciado automaticamente no Windows.';
    } else if (!windowsFeederSnapshot.enabled) {
      title.textContent = 'Alimentador Windows desativado';
      detail.textContent = 'Ative para manter vários jogos rodando em segundo plano.';
    } else if (windowsFeederSnapshot.running) {
      panel.classList.add('connected');
      title.textContent = 'Alimentador Windows em execução';
      detail.textContent = `Até ${windowsFeederSnapshot.maxConcurrent} jogo(s) simultâneos no mesmo programa.`;
    } else {
      panel.classList.add('stale');
      title.textContent = 'Inicializando o alimentador Windows';
      detail.textContent = 'Aguarde alguns segundos. Se persistir, use Reiniciar alimentadores.';
    }
    const list = $('#windowsFeederList');
    list.textContent = '';
    (windowsFeederSnapshot.games || []).filter(game => game.configured || game.status !== 'offline').forEach(game => {
      const row = document.createElement('div');
      row.className = 'feeder-game-row';
      const info = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = game.name;
      const detailLine = document.createElement('small');
      const labels = { feeding: 'Alimentando agora', loading: 'Carregando o jogo', standby: 'Em espera', waiting: 'Aguardando', error: 'Erro', offline: 'Ainda não iniciado' };
      detailLine.textContent = `${labels[game.status] || game.status}${game.message ? ` · ${game.message}` : ''}`;
      info.append(name, detailLine);
      const badge = document.createElement('span');
      badge.className = `remote-status ${game.status === 'feeding' ? 'connected' : game.status === 'error' ? 'stale' : ''}`;
      badge.textContent = game.ownsLease ? 'Ativo' : game.status === 'standby' ? 'Reserva' : 'Preparando';
      row.append(info, badge);
      list.appendChild(row);
    });
    if (!list.children.length) {
      const empty = document.createElement('p');
      empty.className = 'remote-empty';
      empty.textContent = 'Nenhum jogo atribuído ao Windows.';
      list.appendChild(empty);
    }
  }

  async function pollWindowsFeeder() {
    if (windowsFeederPollBusy) return;
    windowsFeederPollBusy = true;
    try {
      windowsFeederSnapshot = await api.windowsFeederStatus();
      renderWindowsFeeder();
    } catch {
      windowsFeederSnapshot = null;
    } finally {
      windowsFeederPollBusy = false;
    }
  }

  function remoteDeviceRow(device, pending = false) {
    const row = document.createElement('div');
    row.className = 'remote-device-row';
    const info = document.createElement('div');
    info.className = 'remote-device-info';
    const title = document.createElement('strong');
    title.textContent = device.name || 'Dispositivo remoto';
    const detail = document.createElement('small');
    const gameLabel = device.gameId ? ` · ${device.gameId.replace('game_', 'Jogo ')}` : '';
    detail.textContent = `${device.platform || 'Dispositivo'}${device.address ? ` · ${device.address}` : ''}${gameLabel}`;
    info.append(title, detail);
    const actions = document.createElement('div');
    actions.className = 'button-row no-margin';
    if (pending) {
      const approve = document.createElement('button');
      approve.className = 'button success';
      approve.textContent = 'Autorizar';
      approve.dataset.remoteApprove = device.pairingId;
      const reject = document.createElement('button');
      reject.className = 'button danger ghost';
      reject.textContent = 'Recusar';
      reject.dataset.remoteReject = device.pairingId;
      actions.append(approve, reject);
    } else {
      const badge = document.createElement('span');
      badge.className = `remote-status ${device.status || 'offline'}`;
      badge.textContent = device.status === 'connected' ? 'Conectado' : device.status === 'stale' ? 'Instável' : 'Offline';
      const revoke = document.createElement('button');
      revoke.className = 'button danger ghost';
      revoke.textContent = 'Revogar';
      revoke.dataset.remoteRevoke = device.id;
      actions.append(badge, revoke);
    }
    row.append(info, actions);
    return row;
  }

  function renderRemote() {
    if (!remoteSnapshot) return;
    const panel = $('#remoteServerStatus');
    const title = $('strong', panel);
    const detail = $('small', panel);
    panel.classList.toggle('connected', remoteSnapshot.enabled);
    if (remoteSnapshot.enabled) {
      title.textContent = 'Acesso remoto ativo';
      detail.textContent = 'Somente aparelhos autorizados podem usar o painel remoto.';
    } else {
      title.textContent = 'Acesso remoto desativado';
      detail.textContent = 'Ative somente quando for conectar um aparelho.';
    }
    const addresses = $('#remoteAddresses');
    addresses.textContent = '';
    (remoteSnapshot.addresses || []).forEach(item => {
      const code = document.createElement('code');
      code.textContent = item.url;
      addresses.appendChild(code);
    });
    if (!addresses.children.length) {
      const empty = document.createElement('p');
      empty.className = 'remote-empty';
      empty.textContent = 'Nenhum endereço de rede encontrado. Verifique o Wi-Fi ou o cabo de rede.';
      addresses.appendChild(empty);
    }
    const pending = $('#remotePendingList');
    pending.textContent = '';
    (remoteSnapshot.pending || []).forEach(device => pending.appendChild(remoteDeviceRow(device, true)));
    if (!pending.children.length) {
      const empty = document.createElement('p');
      empty.className = 'remote-empty';
      empty.textContent = 'Nenhum aparelho aguardando autorização.';
      pending.appendChild(empty);
    }
    const approved = $('#remoteApprovedList');
    approved.textContent = '';
    (remoteSnapshot.approved || []).forEach(device => approved.appendChild(remoteDeviceRow(device, false)));
    if (!approved.children.length) {
      const empty = document.createElement('p');
      empty.className = 'remote-empty';
      empty.textContent = 'Nenhum aparelho autorizado.';
      approved.appendChild(empty);
    }
    if (control.shared.renderFeederOptions) control.shared.renderFeederOptions();
  }

  async function pollRemote() {
    if (remotePollBusy) return;
    remotePollBusy = true;
    try {
      remoteSnapshot = control.shared.remoteSnapshot = await api.remoteDevices();
      renderRemote();
    } catch {
      remoteSnapshot = control.shared.remoteSnapshot = null;
    } finally {
      remotePollBusy = false;
    }
  }

  function renderRemotePanel() {
    if (!remotePanelSnapshot) return;
    const panel = $('#remotePanelStatus');
    const title = $('strong', panel);
    const detail = $('small', panel);
    const phase = remotePanelSnapshot.phase || 'off';
    const active = ['starting', 'tunnel', 'ready'].includes(phase);
    const ready = phase === 'ready' && Boolean(remotePanelSnapshot.url);
    const labels = {
      off: 'Controle pela internet desligado',
      starting: 'Preparando acesso protegido…',
      tunnel: 'Criando endereço do Cloudflare…',
      ready: 'Controle remoto disponível',
      failed: 'Não foi possível criar o link'
    };
    title.textContent = labels[phase] || labels.off;
    detail.textContent = remotePanelSnapshot.detail || 'Crie um link somente quando for usar.';
    panel.classList.toggle('connected', ready);
    const linkBox = $('#remotePanelLinkBox');
    linkBox.hidden = !ready;
    $('#remotePanelUrl').value = ready ? remotePanelSnapshot.url : '';
    $('#copyRemotePanelUrl').disabled = !ready;
    $('#openRemotePanelUrl').disabled = !ready;
    $('#startRemotePanel').disabled = remotePanelActionBusy || active || remotePanelSnapshot.available === false;
    $('#stopRemotePanel').disabled = remotePanelActionBusy || !active;
  }

  async function pollRemotePanel() {
    if (remotePanelPollBusy) return;
    remotePanelPollBusy = true;
    try {
      remotePanelSnapshot = await api.remotePanelStatus();
      renderRemotePanel();
    } catch {
      remotePanelSnapshot = null;
    } finally {
      remotePanelPollBusy = false;
    }
  }

  control.shared.pollWindowsFeeder = pollWindowsFeeder;

  function render() {
    if (!state()) return;
    renderWindowsFeeder();
    renderRemote();
    renderRemotePanel();
  }

  function bind() {
    // O pacote leva o programa inteiro: só o PC do placar pode baixar.
    if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(location.hostname)) {
      const exportLink = $('#exportPackage');
      exportLink.removeAttribute('href');
      exportLink.setAttribute('aria-disabled', 'true');
      exportLink.classList.add('disabled');
      $('#exportPackageRemote').hidden = false;
    }
    $('[data-bind="remote.enabled"]').addEventListener('change', () => setTimeout(pollRemote, 180));
    $('[data-bind="windowsFeeder.enabled"]').addEventListener('change', () => setTimeout(pollWindowsFeeder, 500));

    $('#restartWindowsFeeder').addEventListener('click', async () => {
      try {
        windowsFeederSnapshot = await api.restartWindowsFeeder();
        renderWindowsFeeder();
        toast('Alimentadores Windows reiniciados.');
      } catch (error) { toast(error.message, true); }
    });

    $('#refreshRemoteDevices').addEventListener('click', pollRemote);
    $('#settingsWorkspace').addEventListener('click', async event => {
      const approve = event.target.closest('[data-remote-approve]');
      const reject = event.target.closest('[data-remote-reject]');
      const revoke = event.target.closest('[data-remote-revoke]');
      if (!approve && !reject && !revoke) return;
      try {
        let result;
        if (approve) result = await api.remoteApprove(approve.dataset.remoteApprove);
        if (reject) result = await api.remoteReject(reject.dataset.remoteReject);
        if (revoke) {
          if (!confirm('Revogar o acesso deste aparelho? Ele precisará ser autorizado novamente.')) return;
          result = await api.remoteRevoke(revoke.dataset.remoteRevoke);
        }
        remoteSnapshot = control.shared.remoteSnapshot = result.devices || await api.remoteDevices();
        renderRemote();
        toast(approve ? 'Aparelho autorizado.' : reject ? 'Pedido recusado.' : 'Acesso revogado.');
      } catch (error) {
        toast(error.message, true);
      }
    });

    $('#startRemotePanel').addEventListener('click', async () => {
      if (remotePanelActionBusy) return;
      remotePanelActionBusy = true;
      remotePanelSnapshot = {
        ...(remotePanelSnapshot || { available: true }),
        active: true,
        phase: 'starting',
        detail: 'Preparando um acesso protegido…',
        url: ''
      };
      renderRemotePanel();
      try {
        remotePanelSnapshot = await api.remotePanelStart();
        renderRemotePanel();
        toast('Link protegido criado.');
      } catch (error) {
        toast(error.message, true);
        await pollRemotePanel();
      } finally {
        remotePanelActionBusy = false;
        renderRemotePanel();
      }
    });

    $('#stopRemotePanel').addEventListener('click', async () => {
      if (remotePanelActionBusy) return;
      remotePanelActionBusy = true;
      renderRemotePanel();
      try {
        remotePanelSnapshot = await api.remotePanelStop();
        renderRemotePanel();
        toast('Link de controle remoto encerrado.');
      } catch (error) {
        toast(error.message, true);
      } finally {
        remotePanelActionBusy = false;
        renderRemotePanel();
      }
    });

    $('#copyRemotePanelUrl').addEventListener('click', async () => {
      const url = String(remotePanelSnapshot && remotePanelSnapshot.url || '');
      if (!url) return;
      try { await navigator.clipboard.writeText(url); toast('Link protegido copiado.'); }
      catch { toast(`Copie o endereço exibido: ${url}`, true); }
    });

    $('#openRemotePanelUrl').addEventListener('click', () => {
      const url = String(remotePanelSnapshot && remotePanelSnapshot.url || '');
      if (url) window.open(url, '_blank', 'noopener');
    });

    $('#exportState').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state(), null, 2)], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `placar-studio-live-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
    });

    $('#importState').addEventListener('change', async event => {
      try {
        const parsed = JSON.parse(await event.target.files[0].text());
        if (!parsed.match || !parsed.teams || !parsed.visual || !parsed.penalties) throw new Error('Backup incompatível.');
        control.replaceState(await api.saveState(parsed));
        toast('Backup importado.');
      } catch (error) { toast(error.message, true); }
      event.target.value = '';
    });

    $('#resetState').addEventListener('click', async () => {
      if (!confirm('Restaurar jogos, cenas, configurações e todo o banco esportivo? Exporte um backup antes se quiser recuperar esses dados.')) return;
      try {
        control.replaceState(await api.reset());
        toast('Configurações restauradas.');
      } catch (error) { toast(error.message, true); }
    });

  }

  async function start() {
    await pollRemote();
    await pollRemotePanel();
    await pollWindowsFeeder();
    setInterval(pollRemote, 1000);
    setInterval(pollRemotePanel, 1500);
    setInterval(pollWindowsFeeder, 2000);
  }

  control.registerArea('settings', { render, bind, start, onOpen: () => { pollWindowsFeeder(); pollRemote(); pollRemotePanel(); } });
})();
