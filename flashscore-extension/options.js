'use strict';

const $ = (selector, root = document) => root.querySelector(selector);
let polling = 0;

function message(type, payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, payload }, response => {
      if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
      if (!response || !response.ok) return reject(new Error(response && response.message || 'Não foi possível concluir a operação.'));
      resolve(response);
    });
  });
}

function setStatus(kind, title, detail = '') {
  const status = $('#status');
  status.className = `status ${kind || ''}`.trim();
  $('strong', status).textContent = title;
  $('small', status).textContent = detail;
}

async function refreshGames(selectedId = '') {
  const result = await message('remote-games');
  const select = $('#targetGameId');
  const games = Array.isArray(result.games) ? result.games : [];
  select.textContent = '';
  games.forEach(game => {
    const option = document.createElement('option');
    option.value = game.id;
    option.textContent = game.name || game.id;
    select.appendChild(option);
  });
  if (!select.children.length) {
    const option = document.createElement('option');
    option.value = selectedId || 'game_1';
    option.textContent = 'Jogo selecionado';
    select.appendChild(option);
  }
  select.value = [...select.options].some(option => option.value === selectedId) ? selectedId : select.options[0].value;
}

async function load() {
  const settings = await message('remote-config:get');
  $('#serverUrl').value = settings.serverUrl || 'http://127.0.0.1:4567';
  $('#deviceName').value = settings.deviceName || 'Extensão do navegador';
  try { await refreshGames(settings.targetGameId || 'game_1'); }
  catch { $('#targetGameId').value = settings.targetGameId || 'game_1'; }
  if (settings.token) setStatus('ok', 'Aparelho autorizado', 'A conexão segura está salva neste navegador.');
  else if (settings.pairingId) {
    setStatus('pending', 'Aguardando autorização', 'Confirme o pedido no computador principal.');
    startPolling();
  } else if (/127\.0\.0\.1|localhost/i.test(settings.serverUrl || '')) setStatus('ok', 'Modo local', 'A extensão enviará para este mesmo computador.');
  else setStatus('', 'Ainda não autorizado', 'Salve o endereço e solicite autorização.');
}

async function save() {
  const settings = await message('remote-config:save', {
    serverUrl: $('#serverUrl').value,
    deviceName: $('#deviceName').value,
    targetGameId: $('#targetGameId').value
  });
  if (settings.token) setStatus('ok', 'Configuração salva', 'Este aparelho continua autorizado.');
  else setStatus('', 'Configuração salva', 'Agora solicite autorização no computador principal.');
  try { await refreshGames(settings.targetGameId); } catch {}
  return settings;
}

function startPolling() {
  clearInterval(polling);
  polling = setInterval(checkPairing, 1200);
}

async function checkPairing() {
  try {
    const result = await message('remote-pair:status');
    if (result.status === 'approved') {
      clearInterval(polling);
      setStatus('ok', 'Aparelho autorizado', 'A conexão segura foi salva automaticamente.');
    } else if (result.status === 'pending') {
      setStatus('pending', 'Aguardando autorização', 'Confirme o pedido na guia Remoto do computador principal.');
    } else if (result.status === 'rejected' || result.status === 'expired') {
      clearInterval(polling);
      setStatus('error', 'Pedido não autorizado', result.message || 'Solicite novamente.');
    }
  } catch (error) {
    clearInterval(polling);
    setStatus('error', 'Falha ao consultar autorização', error.message);
  }
}

$('#save').addEventListener('click', async () => {
  try { await save(); } catch (error) { setStatus('error', 'Não foi possível salvar', error.message); }
});

$('#pair').addEventListener('click', async () => {
  try {
    await save();
    const result = await message('remote-pair:request');
    if (result.status === 'local') return setStatus('ok', 'Modo local', 'Nenhuma autorização é necessária neste computador.');
    setStatus('pending', 'Pedido enviado', 'Abra a guia Remoto no computador principal e clique em Autorizar.');
    startPolling();
  } catch (error) {
    setStatus('error', 'Não foi possível solicitar acesso', error.message);
  }
});

$('#test').addEventListener('click', async () => {
  try {
    await save();
    const result = await message('remote-test');
    if (result.games) await refreshGames($('#targetGameId').value);
    setStatus('ok', 'Conexão funcionando', `Os dados serão enviados para ${$('#targetGameId').selectedOptions[0].textContent}.`);
  } catch (error) {
    setStatus('error', 'Falha na conexão', error.message);
  }
});

load().catch(error => setStatus('error', 'Falha ao carregar', error.message));
