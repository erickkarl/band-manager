// Google Drive de mentira, só com o que o app usa. Guarda tudo na memória.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';

const FOLDER = 'application/vnd.google-apps.folder';
export async function fakeGoogle(video, port = 0) {
  const size = String(fs.statSync(video).size), vid = (id, name, parent, extra) => [id, { id, name, mimeType: 'video/mp4', parents: [parent], size, createdTime: '2026-12-12T22:00:00Z', capabilities: { canDownload: true }, ...extra }];
  const dir = (id, name, parent, extra) => [id, { id, name, mimeType: FOLDER, ...(parent && { parents: [parent] }), capabilities: { canAddChildren: true }, ...extra }];
  const files = new Map([dir('raiz', 'My Drive'), dir('pasta1', 'Ensaios antigos', 'raiz'), dir('banda1', 'Banda Teste', 'raiz'), dir('brutos', 'Gravações', 'banda1'), dir('sologeral', 'Só leitura', 'raiz', { capabilities: { canAddChildren: false } }), dir('pessoal', 'Coisas pessoais', 'raiz'),
    vid('video1', 'ensaio 12-12.mp4', 'pasta1'), vid('video2', 'ensaio 19-12.mp4', 'brutos', { createdTime: '2026-12-19T22:00:00Z' }), vid('segredo', 'aniversário.mp4', 'pessoal')]);
  const sessions = new Map(), log = { drops: 0, denied: 0, deletes: 0, foreign: [], cut: 0, down: false };
  let base;
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, base), parts = [];
    for await (const c of req) parts.push(c);
    const body = Buffer.concat(parts);
    const json = (o, s = 200, h = {}) => { res.writeHead(s, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
    const bad = (s, message) => json({ error: { message } }, s);
    if (u.pathname === '/auth') { res.writeHead(302, { location: `${u.searchParams.get('redirect_uri')}?code=ok&state=${u.searchParams.get('state')}` }); return res.end(); }
    if (u.pathname === '/token') {
      const f = new URLSearchParams(body.toString());
      if (f.get('client_secret') !== 'segredo') return json({ error: 'invalid_client' }, 401);
      return json({ access_token: 'tok', expires_in: 3600, ...(f.get('code') ? { refresh_token: 'ref', scope: 'https://www.googleapis.com/auth/drive' } : {}) });
    }
    if (req.headers.authorization !== 'Bearer tok') { log.denied++; return bad(401, 'no auth'); }
    if (req.method === 'DELETE') { log.deletes++; return bad(403, 'o app nunca deve apagar'); }
    if (u.pathname === '/drive/v3/about') return json({ user: { emailAddress: 'banda@example.com' } });
    if (u.pathname === '/drive/v3/drives') return json({ drives: [{ id: 'compartilhado', name: 'Drive da banda' }] });
    const view = (f) => ({ ...f, data: undefined, trashed: Boolean(f.trashed), webViewLink: `https://drive.google.com/file/d/${f.id}/view` });
    const move = (f) => {
      const rem = (u.searchParams.get('removeParents') || '').split(',').filter(Boolean), add = u.searchParams.get('addParents');
      if (add || rem.length) f.parents = [...(f.parents || []).filter((p) => !rem.includes(p)), ...(add ? [add] : [])];
    };
    if (u.pathname.startsWith('/session/')) {
      const s = sessions.get(u.pathname.slice(9)), range = req.headers['content-range'], total = Number(range.split('/')[1]);
      const status = () => { res.writeHead(308, s.data.length ? { range: `bytes=0-${s.data.length - 1}` } : {}); res.end(); };
      if (/\*\//.test(range)) return status();
      const [, a, b] = /bytes (\d+)-(\d+)/.exec(range).map(Number);
      if (a !== s.data.length) return bad(400, 'offset');
      if (total > 1e6 && !log.cut) { log.cut++; s.data = Buffer.concat([s.data, body.subarray(0, 262144)]); return bad(503, 'caiu'); } // recebeu só um pedaço
      s.data = Buffer.concat([s.data, body]);
      if (b + 1 < total) return status();
      const f = { ...(files.get(s.file.id) || {}), ...s.file, data: s.data, size: String(total) };
      files.set(f.id, f);
      return json(view(f));
    }
    const id = decodeURIComponent(u.pathname.split('/files/')[1] || '') || null, own = (f) => { if (f.appProperties?.bandmanager !== '1') log.foreign.push(f.id); };
    if (u.pathname.startsWith('/upload/')) {
      if (id && !files.has(id)) return bad(404, 'File not found');
      const sid = crypto.randomUUID(), meta = JSON.parse(body), f = id ? { ...files.get(id), ...meta } : { id: crypto.randomUUID(), mimeType: req.headers['x-upload-content-type'], ...meta };
      if (id) own(f);
      move(f);
      if (f.parents?.length !== 1 || !files.has(f.parents[0])) return bad(400, 'parents');
      sessions.set(sid, { file: f, data: Buffer.alloc(0) });
      return json({}, 200, { location: `${base}/session/${sid}` });
    }
    if (req.method === 'POST') { const f = { id: crypto.randomUUID(), capabilities: { canAddChildren: true }, ...JSON.parse(body) }; if (f.parents?.length !== 1) return bad(400, 'parents'); files.set(f.id, f); return json(view(f)); }
    if (id) {
      const f = files.get(id === 'root' ? 'raiz' : id);
      if (!f) return bad(404, 'File not found');
      if (req.method === 'PATCH') { own(f); Object.assign(f, JSON.parse(body)); move(f); return json(view(f)); }
      if (u.searchParams.get('alt') !== 'media') return json(view(f));
      const from = Number(/bytes=(\d+)-/.exec(req.headers.range || '')?.[1] || 0), buf = fs.readFileSync(video);
      res.writeHead(from ? 206 : 200, { 'content-length': buf.length - from });
      if (!log.drops) { log.drops++; res.write(buf.subarray(from, from + 1e6)); return setTimeout(() => res.destroy(), 200); } // cai no meio
      return res.end(buf.subarray(from));
    }
    const q = u.searchParams.get('q'), un = (s) => s?.replaceAll("\\'", "'"), parents = [...q.matchAll(/'((?:\\'|[^'])+)' in parents/g)].map((m) => (m[1] === 'root' ? 'raiz' : m[1]));
    const has = un(/name contains '((?:\\'|[^'])+)'/.exec(q)?.[1]), exact = un(/name = '((?:\\'|[^'])+)'/.exec(q)?.[1]), videos = q.includes("'video/'");
    if (/\\|["]/.test(exact || '')) return bad(400, 'nome');
    const ref = /key='bmref' and value='([^']+)'/.exec(q)?.[1];
    if (ref) return json({ files: [...files.values()].filter((f) => !f.trashed && f.appProperties?.bmref === ref).map(view) });
    const found = [...files.values()].filter((f) => !f.trashed && (f.mimeType === FOLDER || (videos && /^video/.test(f.mimeType))) && (has ? f.name.toLowerCase().includes(has.toLowerCase()) : parents.length ? parents.some((p) => f.parents?.includes(p)) : false) && (!exact || f.name === exact)).map(view), from = Number(u.searchParams.get('pageToken') || 0), to = from + Number(u.searchParams.get('pageSize') || 100);
    json({ files: found.slice(from, to), ...(to < found.length && { nextPageToken: String(to) }) });
  });
  await new Promise((r) => srv.listen(port, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  const under = (id) => [...files.values()].filter((f) => f.parents?.includes(id));
  /** { nome: conteúdo } de uma pasta, para conferir a organização de uma vez. */
  const tree = (id) => Object.fromEntries(under(id).map((f) => [f.name, f.mimeType === FOLDER ? tree(f.id) : f.mimeType.includes('shortcut') ? `-> ${files.get(f.shortcutDetails.targetId)?.name}` : f.mimeType]).sort(([a], [b]) => a.localeCompare(b)));
  return { base, files, log, tree, find: (name) => [...files.values()].filter((f) => f.name === name), close: () => { srv.close(); srv.closeAllConnections(); } };
}
