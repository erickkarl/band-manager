// Peças de HTTP: erros, corpo, arquivos com Range e o servidor em si.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

export class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export const need = (cond, msg, status = 400) => { if (!cond) throw new Fail(status, msg); };
export const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};
async function readJson(req) {
  need(/^application\/json/.test(req.headers['content-type'] || ''), 'Formato inválido.', 415);
  const parts = [], slow = setTimeout(() => req.destroy(), 30_000); let n = 0;
  try { for await (const c of req) { n += c.length; need(n < 2e6, 'Conteúdo grande demais.', 413); parts.push(c); } } finally { clearTimeout(slow); }
  try { const j = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); need(j && typeof j === 'object' && !Array.isArray(j), 'Formato inválido.'); return j; } catch { throw new Fail(400, 'Formato inválido.'); }
}
export const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
  '.mp4': 'video/mp4', '.mov': 'video/mp4', '.m4v': 'video/mp4', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.pdf': 'application/pdf', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.aac': 'audio/aac', '.mjs': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const INLINE = new Set(['.mp4', '.mov', '.m4v', '.jpg', '.jpeg', '.png', '.webp', '.pdf', '.mp3', '.m4a', '.wav', '.flac', '.ogg', '.aac', '.txt']);

export async function sendFile(req, res, file, { name, cache = 'private, max-age=3600', forceDownload } = {}) {
  const st = await fs.promises.stat(file).catch(() => null);
  need(st?.isFile(), 'Arquivo não encontrado.', 404);
  const ext = path.extname(file).toLowerCase(), tag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
  const h = { 'content-type': MIME[ext] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': cache, etag: tag };
  if (name) h['content-disposition'] = `${INLINE.has(ext) && !forceDownload ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`;
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, h); return res.end(); }
  let start = 0, end = st.size - 1, status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2]) && st.size) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else start = Math.max(0, st.size - Number(m[2]));
    if (start > end) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
    status = 206;
    h['content-range'] = `bytes ${start}-${end}/${st.size}`;
  }
  h['content-length'] = st.size ? end - start + 1 : 0;
  res.writeHead(status, h);
  if (req.method === 'HEAD' || !st.size) return res.end();
  await pipeline(fs.createReadStream(file, { start, end }), res).catch(() => {}); // o navegador fecha ao pular no vídeo
}
const RESERVE = 2e9; // sempre sobra espaço para o banco e para os cortes
const room = (dest, more = 0) => { const d = fs.statfsSync(path.dirname(dest)); need(d.bavail * d.bsize - more > RESERVE, 'Não há espaço livre suficiente no Band Manager.', 507); };
export async function receiveFile(req, dest, max) {
  let n = 0, check = 0;
  room(dest, Number(req.headers['content-length'] || 0));
  try {
    await pipeline(req, async function* (src) {
      for await (const c of src) {
        n += c.length; need(n <= max, 'Arquivo grande demais.', 413);
        if (n > check) { room(dest); check = n + 64e6; } // outros envios podem estar chegando ao mesmo tempo
        yield c;
      }
    }, fs.createWriteStream(dest));
    need(n, 'O arquivo está vazio.');
  } catch (e) { fs.rmSync(dest, { force: true }); throw e; }
}

const routes = [];
/**
 * access: 'open' (qualquer um), 'user' (com conta), 'member'/'admin' (banda do cabeçalho x-band), 'owner'
 * (dono da instalação). Rotas com :id recebem 'user' e conferem a banda pela própria linha do banco.
 * `raw` recebe o corpo sem ler (arquivos).
 */
export const on = (method, pattern, access, fn, raw = false) => routes.push({ method, access, fn, raw, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[\\w-]+)') + '$') });

export function serve({ port, host, dir, mounts = {}, authorize, ready }) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      res.setHeader('x-content-type-options', 'nosniff');
      res.setHeader('referrer-policy', 'strict-origin-when-cross-origin'); // o player do YouTube exige a origem
      res.setHeader('x-frame-options', 'SAMEORIGIN');
      res.setHeader('content-security-policy', "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; frame-src 'self' https://www.youtube-nocookie.com; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'" + (['/partitura.html', '/editor.html'].includes(url.pathname) ? "; style-src 'self' 'unsafe-inline'" : '')); // só o desenho da partitura cria estilos na hora
      if (!url.pathname.startsWith('/api/')) {
        need(['GET', 'HEAD'].includes(req.method), 'Método inválido.', 405);
        let p; try { p = decodeURIComponent(url.pathname); } catch { throw new Fail(400, 'Endereço inválido.'); }
        const mount = Object.keys(mounts).find((m) => p.startsWith(m)), root = mount ? mounts[mount] : dir;
        const file = path.join(root, path.normalize(mount ? p.slice(mount.length - 1) : p === '/' ? '/index.html' : p));
        need(file.startsWith(root + path.sep), 'Não encontrado.', 404);
        return await sendFile(req, res, file, { cache: /\.(woff2|sf3)$/.test(file) ? 'public, max-age=31536000' : 'no-cache' });
      }
      if (!['GET', 'HEAD'].includes(req.method)) {
        const o = req.headers.origin; let from = ''; try { from = new URL(o).host; } catch { /* sem origem */ }
        need(from && from === req.headers.host, 'Pedido de outra origem recusado.', 403);
      }
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      for (const r of routes) {
        const m = r.method === method && r.re.exec(url.pathname);
        if (!m) continue;
        const ctx = { req, res, url, q: url.searchParams, p: m.groups || {} };
        authorize(ctx, r.access);
        ctx.body = method === 'GET' || r.raw ? null : await readJson(req);
        const out = await r.fn(ctx);
        if (!res.headersSent && out !== undefined) send(res, 200, out);
        return;
      }
      throw new Fail(404, 'Não encontrado.');
    } catch (e) {
      if (!e.status || e.status >= 500) console.error(req.method, req.url.split('?')[0], e);
      if (res.headersSent) return res.destroy();
      const known = e instanceof Fail || /Google/.test(e.message);
      send(res, e instanceof Fail ? e.status : known ? 502 : 500, { error: known ? e.message : 'Algo deu errado no servidor. Tente de novo.' });
    }
  });
  server.requestTimeout = 0; // envios de vídeo podem levar horas
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `A porta ${port} já está em uso. O Band Manager já deve estar aberto.` : e); process.exit(1); });
  server.listen(port, host, () => { console.log(`Band Manager em http://localhost:${port}`); ready?.(); });
  return server;
}
