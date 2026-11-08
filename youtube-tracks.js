'use strict';

// Trilhas de gol direto do YouTube: o yt-dlp (data/ferramentas/yt-dlp.exe, baixado do GitHub oficial na primeira vez)
// baixa só o áudio em M4A, que o placar já toca; não precisa do ffmpeg. Vídeos até 10 minutos, sem lives, até 30 MB.
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { spawn } = require('child_process');

const RELEASE_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';
const MAX_SECONDS = 600;
const MAX_BYTES = 30 * 1024 * 1024;
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be']);

// ID do vídeo (11 caracteres) de um link do YouTube; '' se não for link do YouTube.
// O yt-dlp recebe só o link montado a partir do ID (nada do texto colado vai para a linha de comando).
function youtubeId(text) {
  let url;
  try { url = new URL(String(text || '').trim()); } catch { return ''; }
  if (!/^https?:$/.test(url.protocol) || !HOSTS.has(url.hostname.toLowerCase())) return '';
  const valid = id => (/^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : '');
  if (url.hostname.toLowerCase().endsWith('youtu.be')) return valid(url.pathname.split('/')[1]);
  if (url.pathname === '/watch') return valid(url.searchParams.get('v'));
  const match = /^\/(shorts|live|embed|v)\/([^/?#]+)/.exec(url.pathname);
  return match ? valid(match[2]) : '';
}

// Baixa um arquivo (segue redirecionamentos do GitHub) para dest, via .part + rename.
function downloadFile(source, dest, redirects = 5) {
  return new Promise((resolve, reject) => {
    const client = source.startsWith('https:') ? https : http;
    const request = client.get(source, { headers: { 'User-Agent': 'PlacarStudioLive' } }, response => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location && redirects > 0) {
        response.resume();
        return resolve(downloadFile(new URL(response.headers.location, source).toString(), dest, redirects - 1));
      }
      if (response.statusCode !== 200) {
        response.resume();
        return reject(new Error(`O GitHub respondeu ${response.statusCode}.`));
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const part = dest + '.part';
      const out = fs.createWriteStream(part);
      response.pipe(out);
      out.on('finish', () => out.close(() => {
        try {
          if (fs.statSync(part).size < 1024) throw new Error('O arquivo baixado veio vazio.');
          fs.renameSync(part, dest);
          resolve(dest);
        } catch (error) { try { fs.unlinkSync(part); } catch {} reject(error); }
      }));
      out.on('error', error => { try { fs.unlinkSync(part); } catch {} reject(error); });
    });
    request.setTimeout(120000, () => request.destroy(new Error('O download do yt-dlp demorou demais.')));
    request.on('error', reject);
  });
}

function installYtdlp(exe, source = RELEASE_URL) {
  return downloadFile(source, exe);
}

// Mensagem curta em português a partir do erro do yt-dlp.
function friendlyError(stderr) {
  const line = String(stderr || '').split(/\r?\n/).reverse().find(item => /ERROR:/.test(item)) || '';
  const text = line.replace(/^.*?ERROR:\s*/, '').replace(/^\[[^\]]+\]\s*[\w-]+:\s*/, '').trim();
  if (/private/i.test(text)) return 'Esse vídeo é privado.';
  // "Sign in to confirm you're not a bot" = o YouTube barrou muitos pedidos seguidos (não é restrição do vídeo).
  if (/not a bot|too many requests|HTTP Error 429/i.test(text)) return 'O YouTube barrou o download por excesso de pedidos. Espere alguns minutos e tente de novo.';
  if (/confirm your age|age[- ]restricted|inappropriate for some users/i.test(text)) return 'O YouTube pede login para esse vídeo (restrição de idade).';
  if (/sign in/i.test(text)) return 'O YouTube pediu login para esse vídeo. Tente de novo em alguns minutos.';
  if (/unavailable|not available|removed/i.test(text)) return 'Esse vídeo não está disponível.';
  if (/format.*not available|requested format/i.test(text)) return 'Esse vídeo não tem áudio em M4A.';
  return text ? `O yt-dlp não conseguiu: ${text.slice(0, 160)}` : 'O yt-dlp não conseguiu baixar esse vídeo.';
}

// Roda o yt-dlp e devolve { file, title } com o áudio salvo em outDir/<id>.m4a.
// Pedido de login (idade/robô) num vídeo público costuma ser só o caminho de acesso: tenta de novo uma vez com outros
// clientes do YouTube. jsRuntime: o node do programa (o YouTube exige um runtime de JavaScript para liberar os formatos).
function downloadAudio(options) {
  return downloadOnce(options).catch(error => {
    if (!error.ytdlpFailed || options.retried || !/sign in|confirm|not a bot/i.test(error.raw || '')) throw error;
    return downloadOnce({ ...options, retried: true, clients: 'tv_simply,web_safari,mweb' });
  });
}

function downloadOnce({ exe, videoId, outDir, id, timeoutMs = 180000, jsRuntime = '', clients = '' }) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(outDir, { recursive: true });
    const args = ['--ignore-config', '--no-playlist', '--no-warnings', '--no-progress', '--encoding', 'utf-8',
      '-f', 'bestaudio[ext=m4a]/140', '--match-filters', `duration<=${MAX_SECONDS} & !is_live`, '--max-filesize', '30M',
      '--no-mtime', '-o', path.join(outDir, `${id}.%(ext)s`), '--no-simulate', '--print', '%(title)s',
      `https://www.youtube.com/watch?v=${videoId}`];
    if (jsRuntime) args.unshift('--js-runtimes', `node:${jsRuntime}`);
    if (clients) args.unshift('--extractor-args', `youtube:player_client=${clients}`);
    // Nos testes o "yt-dlp" é um script .js rodado com o próprio node.
    const child = exe.toLowerCase().endsWith('.js')
      ? spawn(process.execPath, [exe, ...args], { windowsHide: true })
      : spawn(exe, args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    const timer = setTimeout(() => { child.kill(); }, timeoutMs);
    const cleanup = () => {
      try { fs.readdirSync(outDir).filter(name => name.startsWith(id + '.')).forEach(name => fs.unlinkSync(path.join(outDir, name))); } catch {}
    };
    child.on('error', error => { clearTimeout(timer); cleanup(); reject(new Error(`Não deu para abrir o yt-dlp: ${error.message}`)); });
    child.on('close', code => {
      clearTimeout(timer);
      const file = path.join(outDir, `${id}.m4a`);
      if (code !== 0) { cleanup(); return reject(Object.assign(new Error(friendlyError(stderr)), { ytdlpFailed: true, raw: stderr })); }
      if (!fs.existsSync(file)) { cleanup(); return reject(new Error('Vídeo longo demais (máximo de 10 minutos), ao vivo ou acima de 30 MB.')); }
      if (fs.statSync(file).size > MAX_BYTES) { cleanup(); return reject(new Error('Áudio grande demais (máximo de 30 MB).')); }
      const title = stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean).pop() || '';
      resolve({ file: `${id}.m4a`, title });
    });
  });
}

module.exports = { RELEASE_URL, MAX_SECONDS, youtubeId, installYtdlp, downloadAudio, friendlyError };
