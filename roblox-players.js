'use strict';

// Jogador Roblox: nick → conta e imagem do avatar (do tronco para cima), pelos endereços públicos do Roblox. A imagem fica
// guardada neste computador (data/roblox), porque o endereço dela no Roblox vence.
const fs = require('node:fs');
const path = require('node:path');

const USERS = 'https://users.roblox.com/v1/usernames/users';
const BUST = 'https://thumbnails.roblox.com/v1/users/avatar-bust';

// Nick do Roblox: 3 a 20 letras, números e _. Aceita um por linha, vírgula, espaço, @nick.
function parseNicks(value) {
  const seen = new Set();
  return String(value || '').split(/[\s,;]+/).map(nick => nick.replace(/^@/, '')).filter(nick => /^[A-Za-z0-9_]{3,20}$/.test(nick) && !seen.has(nick.toLowerCase()) && seen.add(nick.toLowerCase())).slice(0, 50);
}

function create({ folder, request = fetch, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  const file = id => path.join(folder, `${id}.png`);
  const json = async (url, options) => {
    const reply = await request(url, { ...options, signal: AbortSignal.timeout(12000) });
    if (!reply.ok) throw new Error(reply.status === 429 ? 'O Roblox pediu para esperar um pouco (muitos pedidos).' : `O Roblox respondeu ${reply.status}.`);
    return reply.json();
  };
  // Endereços das imagens (o Roblox às vezes ainda está gerando: tenta de novo).
  async function busts(ids) {
    const found = new Map();
    for (let attempt = 0; attempt < 5 && found.size < ids.length; attempt += 1) {
      if (attempt) await wait(900);
      const missing = ids.filter(id => !found.has(id));
      const { data = [] } = await json(`${BUST}?userIds=${missing.join(',')}&size=420x420&format=Png&isCircular=false`);
      data.filter(item => item.state === 'Completed' && /^https:\/\/[a-z0-9.-]+\.rbxcdn\.com\//i.test(item.imageUrl || '')).forEach(item => found.set(Number(item.targetId), item.imageUrl));
    }
    return found;
  }
  async function download(id, url) {
    const reply = await request(url, { signal: AbortSignal.timeout(12000) });
    const type = reply.headers.get('content-type') || '';
    if (!reply.ok || !/^image\//i.test(type)) throw new Error('imagem');
    const buffer = Buffer.from(await reply.arrayBuffer());
    if (buffer.length > 5 * 1024 * 1024) throw new Error('imagem');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file(id), buffer);
  }
  async function photos(ids) {
    const urls = await busts(ids);
    const saved = new Set();
    await Promise.all([...urls].map(async ([id, url]) => { try { await download(id, url); saved.add(id); } catch {} }));
    return saved;
  }
  return {
    // [{ nick, found, id, name, displayName, photo }]
    async find(value) {
      const nicks = parseNicks(value);
      if (!nicks.length) throw new Error('Escreva o nick do Roblox (3 a 20 letras, números ou _).');
      const { data = [] } = await json(USERS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: nicks, excludeBannedUsers: false }) });
      const byNick = new Map(data.map(user => [String(user.requestedUsername).toLowerCase(), user]));
      const saved = await photos([...new Set(data.map(user => Number(user.id)))].filter(Boolean));
      return nicks.map(nick => {
        const user = byNick.get(nick.toLowerCase());
        if (!user) return { nick, found: false };
        const id = Number(user.id);
        return { nick: String(user.name), found: true, id: String(id), displayName: String(user.displayName || user.name), photo: saved.has(id) ? `/api/roblox/photo/${id}?v=${Date.now().toString(36)}` : '' };
      });
    },
    // A imagem guardada; se este computador não a tem (Banco trazido de outro), busca agora.
    async photo(id) {
      if (!/^\d{1,20}$/.test(String(id))) return null;
      if (!fs.existsSync(file(id))) { try { await photos([Number(id)]); } catch {} }
      try { return fs.readFileSync(file(id)); } catch { return null; }
    }
  };
}

module.exports = { create, parseNicks };
