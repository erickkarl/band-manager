// Google Drive de mentira em cima de uma pasta deste computador: o que se põe nela aparece no "Drive", e o que o
// app envia aparece nela. Serve para experimentar os fluxos de verdade sem a chave do Google. Nunca apaga nada.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const FOLDER = 'application/vnd.google-apps.folder', SHORTCUT = 'application/vnd.google-apps.shortcut', DOC = 'application/vnd.google-apps.document';
const VIDEO = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo', '.m4v': 'video/x-m4v', '.webm': 'video/webm', '.mts': 'video/mp2t', '.wmv': 'video/x-ms-wmv' };
const safe = (s) => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().replace(/\.+$/, '') || 'sem nome';

export async function folderDrive(root, index, port = 0) {
  fs.mkdirSync(root, { recursive: true });
  const tmp = `${index}-envios`; fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  const files = new Map(fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, 'utf8')) : []), sessions = new Map();
  const save = () => { fs.writeFileSync(`${index}.novo`, JSON.stringify([...files])); fs.renameSync(`${index}.novo`, index); };
  files.set('raiz', { id: 'raiz', name: 'My Drive', mimeType: FOLDER, at: root });
  /** Um arquivo ainda sendo copiado muda de tamanho ou fica preso pelo Windows: só entra quando a cópia termina. */
  const sizes = new Map();
  const whole = (p) => { const { size } = fs.statSync(p), was = sizes.get(p); if (was?.size !== size) { sizes.set(p, { size, at: Date.now() }); return false; } if (Date.now() - was.at < 2000) return false; try { fs.closeSync(fs.openSync(p, 'r+')); return true; } catch { return false; } };
  function sync() {
    const known = new Map([...files.values()].filter((f) => f.at).map((f) => [f.at, f])); let changed = false;
    for (const f of files.values()) if (f.at) { const gone = !fs.existsSync(f.at); if (gone !== Boolean(f.trashed)) { f.trashed = gone; changed = true; } }
    const walk = (dir, parent) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, e.name), mime = e.isDirectory() ? FOLDER : VIDEO[path.extname(e.name).toLowerCase()];
      let f = known.get(at);
      if (!f) {
        if (!mime || (mime !== FOLDER && !whole(at))) continue;
        const s = fs.statSync(at); f = { id: crypto.randomUUID(), name: e.name, mimeType: mime, parents: [parent], at, size: String(s.size), createdTime: new Date(Math.min(s.birthtimeMs, s.mtimeMs) || s.mtimeMs).toISOString() };
        files.set(f.id, f); changed = true;
      }
      if (e.isDirectory()) walk(at, f.id);
    } };
    walk(root, 'raiz'); if (changed) save();
  }
  const free = (dir, name, self) => { const { name: b, ext } = path.parse(safe(name)); for (let i = 1; ; i++) { const p = path.join(dir, i === 1 ? `${b}${ext}` : `${b} (${i})${ext}`); if (p === self || !fs.existsSync(p)) return p; } };
  const diskName = (f) => (f.mimeType === DOC ? `${f.name}.html` : f.mimeType === SHORTCUT ? `${f.name}.url` : f.name);
  /** Deixa o arquivo no disco com o nome e a pasta que o "Drive" diz, e corrige o caminho do que está dentro. */
  function place(f) {
    const dir = files.get(f.parents[0]).at, to = f.at && path.dirname(f.at) === dir && path.basename(f.at) === safe(diskName(f)) ? f.at : free(dir, diskName(f), f.at);
    if (f.at && f.at !== to) { const from = f.at; fs.renameSync(from, to); for (const x of files.values()) if (x !== f && x.at?.startsWith(from + path.sep)) x.at = to + x.at.slice(from.length); }
    f.at = to;
  }
  let base;
  const srv = http.createServer((req, res) => handle(req, res).catch((e) => { console.error('[drive local]', e.message); if (!res.headersSent) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: e.message } })); } else res.destroy(); }));
  async function handle(req, res) {
    const u = new URL(req.url, base), parts = []; for await (const c of req) parts.push(c);
    const body = Buffer.concat(parts), json = (o, s = 200, h = {}) => { res.writeHead(s, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(o)); }, bad = (s, message) => json({ error: { message } }, s);
    if (u.pathname === '/auth') { res.writeHead(302, { location: `${u.searchParams.get('redirect_uri')}?code=ok&state=${u.searchParams.get('state')}` }); return res.end(); }
    if (u.pathname === '/token') return json({ access_token: 'tok', expires_in: 3600, refresh_token: 'ref', scope: 'https://www.googleapis.com/auth/drive' });
    const f0 = /^\/abrir\/([\w-]+)$/.exec(u.pathname), seen = f0 && files.get(f0[1]); // o que seria a página do Drive
    if (f0) { res.writeHead(seen ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }); return res.end(`<p>No Google Drive de verdade, este link abre o arquivo. No teste, ele está em:</p><pre>${String(seen?.at || 'não encontrado').replace(/[<&]/g, (c) => `&#${c.charCodeAt()};`)}</pre>`); }
    if (req.headers.authorization !== 'Bearer tok') return bad(401, 'no auth');
    if (req.method === 'DELETE') return bad(403, 'o app nunca deve apagar');
    if (u.pathname === '/drive/v3/about') return json({ user: { emailAddress: 'pasta local de teste' } });
    if (u.pathname === '/drive/v3/drives') return json({ drives: [] });
    const view = ({ at, ...f }) => ({ ...f, trashed: Boolean(f.trashed), capabilities: { canDownload: true, canAddChildren: true }, webViewLink: `${base}/abrir/${f.id}` });
    const move = (f) => { const rem = (u.searchParams.get('removeParents') || '').split(',').filter(Boolean), add = u.searchParams.get('addParents'); if (add || rem.length) f.parents = [...(f.parents || []).filter((p) => !rem.includes(p)), ...(add ? [add] : [])]; };
    if (u.pathname.startsWith('/session/')) {
      const s = sessions.get(u.pathname.slice(9)), range = req.headers['content-range'], total = Number(range.split('/')[1]), status = () => { res.writeHead(308, s.size ? { range: `bytes=0-${s.size - 1}` } : {}); res.end(); };
      if (/\*\//.test(range)) return status();
      const [, a, b] = /bytes (\d+)-(\d+)/.exec(range).map(Number); if (a !== s.size) return bad(400, 'offset');
      fs.appendFileSync(s.tmp, body); s.size += body.length; if (b + 1 < total) return status();
      const old = files.get(s.file.id), f = { ...old, ...s.file, at: old?.at, trashed: false, size: String(total), createdTime: old?.createdTime || new Date().toISOString() };
      place(f); fs.renameSync(s.tmp, f.at); files.set(f.id, f); save(); return json(view(f));
    }
    sync();
    const id = decodeURIComponent(u.pathname.split('/files/')[1] || '') || null;
    if (u.pathname.startsWith('/upload/')) {
      if (id && !files.has(id)) return bad(404, 'File not found');
      const sid = crypto.randomUUID(), meta = JSON.parse(body), f = id ? { ...files.get(id), ...meta } : { id: crypto.randomUUID(), mimeType: req.headers['x-upload-content-type'], ...meta };
      move(f); if (f.parents?.length !== 1 || !files.has(f.parents[0])) return bad(400, 'parents');
      sessions.set(sid, { file: f, tmp: path.join(tmp, sid), size: 0 }); return json({}, 200, { location: `${base}/session/${sid}` });
    }
    if (req.method === 'POST') {
      const f = { id: crypto.randomUUID(), createdTime: new Date().toISOString(), ...JSON.parse(body) }; if (!files.has(f.parents?.[0])) return bad(400, 'parents');
      place(f); if (f.mimeType === FOLDER) fs.mkdirSync(f.at); else if (f.mimeType === SHORTCUT) fs.writeFileSync(f.at, `[InternetShortcut]\r\nURL=${pathToFileURL(files.get(f.shortcutDetails.targetId)?.at || root)}\r\n`);
      files.set(f.id, f); save(); return json(view(f));
    }
    if (id) {
      const f = files.get(id === 'root' ? 'raiz' : id); if (!f) return bad(404, 'File not found');
      if (req.method === 'PATCH') { Object.assign(f, JSON.parse(body)); move(f); place(f); save(); return json(view(f)); }
      if (u.searchParams.get('alt') !== 'media') return json(view(f));
      const from = Number(/bytes=(\d+)-/.exec(req.headers.range || '')?.[1] || 0), size = fs.statSync(f.at).size;
      res.writeHead(from ? 206 : 200, { 'content-length': size - from }); return void fs.createReadStream(f.at, { start: from }).on('error', () => res.destroy()).pipe(res);
    }
    const q = u.searchParams.get('q'), un = (s) => s?.replaceAll("\\'", "'"), parents = [...q.matchAll(/'((?:\\'|[^'])+)' in parents/g)].map((m) => (m[1] === 'root' ? 'raiz' : m[1]));
    const has = un(/name contains '((?:\\'|[^'])+)'/.exec(q)?.[1]), exact = un(/name = '((?:\\'|[^'])+)'/.exec(q)?.[1]), videos = q.includes("'video/'"), ref = /key='bmref' and value='([^']+)'/.exec(q)?.[1], live = [...files.values()].filter((f) => !f.trashed);
    if (ref) return json({ files: live.filter((f) => f.appProperties?.bmref === ref).map(view) });
    json({ files: live.filter((f) => (f.mimeType === FOLDER || (videos && /^video/.test(f.mimeType))) && (has ? f.name.toLowerCase().includes(has.toLowerCase()) : parents.some((p) => f.parents?.includes(p))) && (!exact || f.name === exact)).map(view) });
  }
  await new Promise((r) => srv.listen(port, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}`; sync(); setInterval(() => { try { sync(); } catch (e) { console.error('[drive local]', e.message); } }, 3000).unref();
  return { base, files, close: () => { srv.close(); srv.closeAllConnections(); } };
}
