// Google Drive de cada banda.
// Permissão pedida: `drive`, porque o app grava dentro de uma pasta que a banda escolheu. O limite fica aqui:
// só altera arquivos que ele mesmo criou (marcados com appProperties.bandmanager) e nunca apaga nada.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { get, run, setting, setSetting } from './db.js';

const API = process.env.BM_GOOGLE_API || 'https://www.googleapis.com';
const TOKEN = process.env.BM_GOOGLE_TOKEN || 'https://oauth2.googleapis.com/token';
const AUTH = process.env.BM_GOOGLE_AUTH || 'https://accounts.google.com/o/oauth2/v2/auth';
const SCOPE = 'https://www.googleapis.com/auth/drive';
const FOLDER = 'application/vnd.google-apps.folder', SHORTCUT = 'application/vnd.google-apps.shortcut';
const ALL = 'supportsAllDrives=true';
const LISTED = 'id,name,mimeType,size,createdTime,modifiedTime,parents,appProperties,videoMediaMetadata(durationMillis)';
const CHUNK = 8 * 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jsonBody = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const q = (s) => `'${String(s).replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

export const configured = () => Boolean(setting('google_id') && setting('google_secret'));
export const authUrl = (redirect, state) => `${AUTH}?${new URLSearchParams({ client_id: setting('google_id'), redirect_uri: redirect, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state })}`;
export const folderLink = (id) => (id ? `https://drive.google.com/drive/folders/${id}` : '');

const tokens = new Map(); // banda -> { token, until }
const inside = new Map(); // o que já se sabe estar na pasta da banda
const checked = new Map(); // pastas conferidas há pouco
const locks = new Map();
/** Um de cada vez por chave: duas tarefas não podem criar a mesma pasta. */
function lock(key, fn) {
  const p = (locks.get(key) || Promise.resolve()).then(fn, fn);
  locks.set(key, p.catch(() => {}));
  return p;
}
/** Marca desta instalação, para reconhecer no Drive um arquivo que ela enviou e não teve tempo de anotar. */
const install = setting('install') || crypto.randomBytes(9).toString('base64url');
setSetting('install', install);
const drives = new Map();
export const driveOf = (id) => { if (!drives.has(id)) drives.set(id, new Drive(id)); return drives.get(id); };

class Drive {
  constructor(id) { this.id = id; }
  get band() { return get('SELECT * FROM bands WHERE id = ?', this.id) || {}; }
  get connected() { return Boolean(configured() && this.band.google_refresh); }
  get ready() { return Boolean(this.connected && this.band.drive_root); }

  async #token(params) {
    let r;
    try { r = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams({ client_id: setting('google_id'), client_secret: setting('google_secret'), ...params }) }); } catch (e) { throw Object.assign(new Error('Sem conexão com o Google.', { cause: e }), { offline: true }); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (j.error === 'invalid_grant') throw new Error('A autorização do Google expirou. Conecte o Drive de novo na tela Banda.');
      throw new Error(j.error === 'invalid_client' ? 'O Google não reconheceu a chave. Confira o ID do cliente e a chave secreta.' : `O Google recusou a conexão: ${j.error_description || j.error || r.status}`);
    }
    tokens.set(this.id, { token: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 });
    return j;
  }
  async connect(code, redirect) {
    const before = this.band, old = tokens.get(this.id);
    const j = await this.#token({ code, redirect_uri: redirect, grant_type: 'authorization_code' });
    const fail = (msg) => { old ? tokens.set(this.id, old) : tokens.delete(this.id); throw new Error(msg); };
    if (!j.refresh_token) fail('O Google não enviou a autorização permanente. Tente conectar de novo.');
    if (j.scope && !j.scope.split(' ').includes(SCOPE)) fail('Faltou marcar a permissão do Drive na tela do Google. Conecte de novo e marque a caixa.');
    run('UPDATE bands SET google_refresh = ? WHERE id = ?', j.refresh_token, this.id);
    const account = (await this.#json('/drive/v3/about?fields=user(emailAddress)')).user?.emailAddress || '';
    run('UPDATE bands SET google_account = ? WHERE id = ?', account, this.id);
    if (before.google_account && before.google_account !== account) this.forget(); // outra conta: outra pasta
  }
  disconnect() { run("UPDATE bands SET google_refresh = '' WHERE id = ?", this.id); tokens.delete(this.id); }
  forget() {
    run("UPDATE bands SET drive_root = '', drive_path = '' WHERE id = ?", this.id);
    run('DELETE FROM drive_items WHERE band_id = ?', this.id);
    checked.clear();
  }

  async #call(url, opts = {}, tries = 4) {
    if (!this.connected) throw new Error('O Google Drive da banda não está conectado.');
    for (let i = 1; ; i++) {
      if (Date.now() > (tokens.get(this.id)?.until || 0)) await this.#token({ refresh_token: this.band.google_refresh, grant_type: 'refresh_token' });
      let r;
      try {
        r = await fetch(url.startsWith('http') ? url : API + url, { ...opts, headers: { ...opts.headers, authorization: `Bearer ${tokens.get(this.id).token}` } });
      } catch (e) {
        if (i >= tries) throw Object.assign(new Error('Sem conexão com o Google Drive.', { cause: e }), { offline: true });
        await sleep(1000 * 2 ** i);
        continue;
      }
      if (r.ok || r.status === 308) return r;
      const body = await r.text();
      if (r.status === 401 && i < tries) { tokens.delete(this.id); continue; }
      const limited = r.status === 403 && /rateLimitExceeded/i.test(body);
      if ((r.status === 429 || r.status >= 500 || limited) && i < tries) { await sleep(1000 * 2 ** i); continue; }
      let msg = body;
      try { msg = JSON.parse(body).error.message; } catch { /* resposta sem JSON */ }
      throw Object.assign(new Error(/storageQuotaExceeded/.test(body) ? 'O Google Drive da banda está cheio.' : `Google Drive: ${String(msg).slice(0, 300)}`), { status: r.status, offline: r.status === 429 || r.status >= 500 || limited });
    }
  }
  async #json(url, opts) { return (await this.#call(url, opts)).json(); }

  /** Pastas (e vídeos, se `videos`) dentro de uma pasta, dos compartilhados, dos drives compartilhados ou por busca. */
  async list({ parent = 'root', search = '', page = '', videos = true }) {
    if (parent === 'drives' && !search) return { files: (await this.#json('/drive/v3/drives?pageSize=100&fields=drives(id,name)')).drives.map((d) => ({ ...d, mimeType: FOLDER })) };
    const kinds = videos ? `(mimeType = '${FOLDER}' or mimeType contains 'video/')` : `mimeType = '${FOLDER}'`;
    const where = search ? `name contains ${q(search)}` : parent === 'shared' ? 'sharedWithMe = true' : `${q(parent)} in parents`;
    const p = new URLSearchParams({ q: `${where} and ${kinds} and trashed = false`, orderBy: 'folder,modifiedTime desc', pageSize: '100', fields: `nextPageToken,files(${LISTED})`, supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
    if (page) p.set('pageToken', page);
    return this.#json(`/drive/v3/files?${p}`);
  }
  info(id) { return this.#json(`/drive/v3/files/${encodeURIComponent(id)}?${ALL}&fields=id,name,mimeType,size,createdTime,trashed,parents,appProperties,capabilities(canDownload,canAddChildren)`); }
  /** Como info(), mas null se não existe mais ou está na lixeira. */
  async alive(id) {
    if (!id) return null;
    const f = await this.info(id).catch((e) => { if (e.status === 404) return null; throw e; });
    return f && !f.trashed ? f : null;
  }
  /** A pasta (ou arquivo) fica dentro da pasta da banda? Quem não administra só navega nela. */
  async within(id) {
    const root = this.band.drive_root, seen = [];
    let ok = false;
    for (let i = 0; root && id && i < 25; i++) {
      const c = inside.get(`${this.id}:${root}:${id}`);
      if (id === root || c > Date.now()) { ok = true; break; }
      seen.push(id);
      const f = await this.info(id).catch((e) => { if (e.status === 404 || e.status === 403) return null; throw e; });
      id = f?.parents?.[0];
    }
    if (ok) for (const x of seen) inside.set(`${this.id}:${root}:${x}`, Date.now() + 600_000);
    return ok;
  }
  /** Vídeos que a banda pôs na pasta dela e que não foram feitos pelo app. */
  async bandVideos() {
    const skip = this.item('musicas')?.id, videos = [];
    let level = [await this.root()];
    for (let depth = 0, seen = 0; level.length && depth < 5 && seen < 150; depth++) {
      const next = [];
      for (let i = 0; i < level.length; i += 20) {
        const group = level.slice(i, i + 20), p = new URLSearchParams({ q: `(${group.map((f) => `${q(f)} in parents`).join(' or ')}) and (mimeType = '${FOLDER}' or mimeType contains 'video/') and trashed = false`, orderBy: 'modifiedTime desc', pageSize: '200', fields: `nextPageToken,files(${LISTED})`, supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
        seen += group.length;
        for (let page = 0, more = true; more && page < 25; page++) { // 200 por vez, até 5.000
          const r = await this.#json(`/drive/v3/files?${p}`);
          for (const f of r.files) {
            if (f.id === skip || (f.mimeType !== FOLDER && this.#mine(f))) continue; // nas pastas do app a banda também põe vídeos
            if (f.mimeType === FOLDER) next.push(f.id); else videos.push(f);
          }
          if ((more = Boolean(r.nextPageToken))) p.set('pageToken', r.nextPageToken);
        }
      }
      level = next;
    }
    return videos;
  }
  /** Arquivos comuns que a banda pôs nestas pastas: os do app ficam de fora. Uma pasta que não existe mais não atrapalha as outras. */
  async filesIn(folders) {
    const out = [], read = async (group) => {
      const p = new URLSearchParams({ q: `(${group.map((f) => `${q(f)} in parents`).join(' or ')}) and mimeType != '${FOLDER}' and trashed = false`, pageSize: '200', fields: `nextPageToken,files(${LISTED})`, supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
      for (let page = 0, more = true; more && page < 25; page++) {
        const r = await this.#json(`/drive/v3/files?${p}`);
        out.push(...r.files.filter((f) => !this.#mine(f)));
        if ((more = Boolean(r.nextPageToken))) p.set('pageToken', r.nextPageToken);
      }
    };
    for (let i = 0; i < folders.length; i += 20) {
      const group = folders.slice(i, i + 20), mark = out.length;
      try { await read(group); } catch (e) {
        if (e.status !== 404) throw e;
        out.length = mark;
        for (const f of group) await read([f]).catch((x) => { if (x.status !== 404) throw x; });
      }
    }
    return out;
  }
  #mine(f) { return f?.appProperties?.bandmanager === '1'; }

  /** "Meu Drive / Banda / Vídeos". Para na pasta mais alta que a conta consegue ver. */
  async pathOf(id) {
    const names = [];
    for (let i = 0; id && i < 25; i++) {
      const f = await this.info(id).catch((e) => { if (e.status === 404 || e.status === 403) return null; throw e; });
      if (!f) break;
      names.unshift(!f.parents && f.name === 'My Drive' ? 'Meu Drive' : f.name);
      id = f.parents?.[0];
    }
    return names.join(' / ');
  }

  async makeFolder(name, parent) {
    const f = await this.#json(`/drive/v3/files?fields=id,name&${ALL}`, jsonBody('POST', { name, mimeType: FOLDER, parents: [parent], appProperties: { bandmanager: '1' } }));
    return f.id;
  }
  async #find(name, parent) {
    const p = new URLSearchParams({ q: `${q(parent)} in parents and name = ${q(name)} and mimeType = '${FOLDER}' and trashed = false`, fields: 'files(id,name)', pageSize: '1', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
    return (await this.#json(`/drive/v3/files?${p}`)).files[0]?.id;
  }

  /** Escolhe onde a banda guarda tudo. Se já havia pastas do app em outro lugar da mesma conta, leva junto. */
  async setRoot(id) {
    const f = await this.info(id);
    if (f.mimeType !== FOLDER) throw new Error('Google Drive: escolha uma pasta.');
    if (f.capabilities && !f.capabilities.canAddChildren) throw new Error('Google Drive: esta conta não pode gravar nesta pasta. Peça permissão de edição ou escolha outra.');
    const before = this.band.drive_root;
    id = f.id; // "root" vira o id verdadeiro
    if (get('SELECT 1 FROM bands WHERE id != ? AND drive_root = ?', this.id, id)) throw new Error('Outra banda já usa esta pasta. Escolha ou crie outra.');
    const where = await this.pathOf(id);
    if (before && before !== id) {
      for (const key of ['musicas', 'ensaios']) {
        const item = get('SELECT * FROM drive_items WHERE band_id = ? AND key = ?', this.id, key);
        const cur = item && await this.alive(item.id);
        if (cur && this.#mine(cur)) await this.#call(`/drive/v3/files/${item.id}?fields=id&addParents=${id}&removeParents=${(cur.parents || []).join(',')}&${ALL}`, jsonBody('PATCH', {}));
        else run('DELETE FROM drive_items WHERE band_id = ? AND key = ?', this.id, key);
      }
      checked.clear();
    }
    run('UPDATE bands SET drive_root = ?, drive_path = ? WHERE id = ?', id, where, this.id);
    return where;
  }
  /** Confere se a pasta da banda continua lá e atualiza o caminho mostrado. */
  async checkRoot() {
    const root = await this.alive(this.band.drive_root);
    if (!root) throw new Error('A pasta da banda não está mais no Google Drive. Escolha outra na tela Banda.');
    const where = await this.pathOf(root.id);
    run('UPDATE bands SET drive_path = ? WHERE id = ?', where, this.id);
    return where;
  }

  /** Garante uma pasta. `key` é o nome interno e não muda quando a música é renomeada. */
  folder(key, name, parent) {
    return lock(`${this.id}:${parent}`, async () => {
      const known = get('SELECT * FROM drive_items WHERE band_id = ? AND key = ?', this.id, key);
      const ck = `${this.id}:${key}`;
      if (known && known.name === name && checked.get(ck) > Date.now()) return known.id;
      const cur = known && await this.alive(known.id);
      let id = cur?.id;
      if (cur && known.name !== name && this.#mine(cur)) await this.#call(`/drive/v3/files/${id}?fields=id&${ALL}`, jsonBody('PATCH', { name }));
      id ??= await this.#find(name, parent) ?? await this.makeFolder(name, parent);
      this.remember(key, id, name);
      checked.set(ck, Date.now() + 300_000);
      return id;
    });
  }
  async root() {
    const root = this.band.drive_root;
    if (!root) throw new Error('Falta escolher a pasta da banda no Google Drive, na tela Banda.');
    const ck = `${this.id}:root`;
    if (!(checked.get(ck) > Date.now())) { await this.checkRoot(); checked.set(ck, Date.now() + 300_000); }
    return root;
  }
  item(key) { return get('SELECT * FROM drive_items WHERE band_id = ? AND key = ?', this.id, key); }
  remember(key, id, name = '', hash = '') { run('INSERT INTO drive_items (band_id, key, id, name, hash) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET id = excluded.id, name = excluded.name, hash = excluded.hash', this.id, key, id, name, hash); }

  /** Esquece o que sabia de uma música ou de um ensaio apagado. No Drive, nada muda. */
  drop(kinds, id) { for (const k of kinds) run('DELETE FROM drive_items WHERE band_id = ? AND (key = ? OR key LIKE ?)', this.id, `${k}:${id}`, `${k}:${id}:%`); }

  /** Baixa para o disco e continua de onde parou se a conexão cair. */
  async download(id, dest, onProgress) {
    const meta = await this.info(id);
    if (meta.capabilities && !meta.capabilities.canDownload) throw new Error('O dono deste vídeo bloqueou o download no Google Drive.');
    const total = Number(meta.size), part = `${dest}.part`;
    if (!(total > 0)) throw new Error('O Google Drive não informou o tamanho deste vídeo.');
    const { bavail, bsize } = fs.statfsSync(path.dirname(dest));
    let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    if (total - have > bavail * bsize * 0.95) throw new Error('Não há espaço livre suficiente no Band Manager para baixar este vídeo.');
    if (have > total) { fs.rmSync(part); have = 0; }
    let best = have;
    for (let i = 0; have < total; i++) {
      try {
        const r = await this.#call(`/drive/v3/files/${encodeURIComponent(id)}?alt=media&${ALL}`, { headers: have ? { range: `bytes=${have}-` } : {} });
        if (have && r.status !== 206) have = 0;
        await pipeline(Readable.fromWeb(r.body), async function* (src) {
          for await (const c of src) { have += c.length; onProgress?.(have / total); yield c; }
        }, fs.createWriteStream(part, { flags: have ? 'a' : 'w' }));
      } catch (e) {
        if (['ENOSPC', 'EACCES', 'EPERM', 'EIO', 'EBUSY', 'EISDIR', 'ENOENT'].includes(e.code)) throw new Error(e.code === 'ENOSPC' ? 'Acabou o espaço livre no Band Manager.' : 'Não consegui gravar o vídeo neste computador.', { cause: e });
        if (e.status || e.offline) throw e;
        const now = fs.existsSync(part) ? fs.statSync(part).size : 0;
        if (now > best) { best = now; i = 0; } // só desiste quando nada anda
        if (i >= 5) throw Object.assign(new Error('Sem conexão com o Google Drive.', { cause: e }), { offline: true });
        have = now;
        await sleep(2000 * (i + 1));
      }
    }
    fs.renameSync(part, dest);
    return meta;
  }

  /**
   * Envia um arquivo (`file`) ou texto (`data`). Se `id` é um arquivo do app que ainda existe, atualiza no
   * lugar (e muda de pasta se preciso) em vez de duplicar. `as` converte, por exemplo, HTML em Documento Google.
   */
  async upload({ file, data, name, mime, as, parent, description = '', id = '', ref = '' }, onProgress) {
    const size = file ? fs.statSync(file).size : data.length;
    const head = { 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': mime, 'x-upload-content-length': String(size) };
    const fields = `fields=id,webViewLink&uploadType=resumable&${ALL}`;
    ref &&= `${install}:${ref}`;
    const cur = await this.alive(id) || (ref && await this.#sent(ref));
    id = cur?.id;
    let start;
    if (cur && this.#mine(cur)) {
      const move = cur.parents && !cur.parents.includes(parent) ? `&addParents=${parent}&removeParents=${cur.parents.join(',')}` : '';
      start = await this.#call(`/upload/drive/v3/files/${id}?${fields}${move}`, { method: 'PATCH', headers: head, body: JSON.stringify({ name, description }) });
    } else {
      start = await this.#call(`/upload/drive/v3/files?${fields}`, { method: 'POST', headers: head, body: JSON.stringify({ name, description, parents: [parent], appProperties: { bandmanager: '1', ...(ref && { bmref: ref }) }, ...(as && { mimeType: as }) }) });
    }
    const session = start.headers.get('location'), fd = file && await fs.promises.open(file, 'r');
    const next = (r) => { const m = /-(\d+)$/.exec(r.headers.get('range') || ''); return m ? Number(m[1]) + 1 : 0; };
    try {
      for (let pos = 0, drops = 0; ;) {
        const n = Math.min(CHUNK, size - pos);
        const buf = file ? Buffer.alloc(n) : data.subarray(pos, pos + n);
        if (file) await fd.read(buf, 0, n, pos);
        let r;
        try {
          r = await this.#call(session, { method: 'PUT', headers: { 'content-range': `bytes ${pos}-${pos + n - 1}/${size}` }, body: buf }, 1);
        } catch (e) {
          if (!(e.offline || e.status >= 500 || e.status === 429) || ++drops > 6) throw e;
          await sleep(1000 * 2 ** drops); // pergunta ao Google quanto chegou antes de continuar
          r = await this.#call(session, { method: 'PUT', headers: { 'content-range': `bytes */${size}` } });
        }
        if (r.status !== 308) { onProgress?.(1); return await r.json(); }
        if (next(r) > pos) drops = 0; // só desiste quando nada anda
        pos = next(r);
        onProgress?.(pos / size);
      }
    } finally { await fd?.close(); }
  }
  /** Só troca a descrição de um arquivo do app. Devolve false se ele não existe mais. */
  async redescribe(id, description) {
    const cur = await this.alive(id);
    if (!cur || !this.#mine(cur)) return false;
    await this.#call(`/drive/v3/files/${id}?fields=id&${ALL}`, { method: 'PATCH', headers: { 'content-type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ description }) });
    return true;
  }
  /** Já enviado antes, mas o servidor parou sem anotar? */
  async #sent(ref) {
    const p = new URLSearchParams({ q: `appProperties has { key='bmref' and value=${q(ref)} } and trashed = false`, fields: 'files(id,parents,appProperties)', pageSize: '1', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
    return (await this.#json(`/drive/v3/files?${p}`)).files[0] || null;
  }
  /** Texto que o app mantém no Drive (ficha, letra, links). Só envia quando muda. */
  async doc(key, { html, text, name, parent }) {
    const body = html ?? text, hash = crypto.createHash('sha256').update(`${name}\n${parent}\n${body}`).digest('hex'), old = this.item(key);
    if (old?.hash === hash) return old.id;
    const up = await this.upload({ data: Buffer.from(body, 'utf8'), name, parent, id: old?.id, ref: key, ...(html ? { mime: 'text/html', as: 'application/vnd.google-apps.document' } : { mime: 'text/plain' }) });
    this.remember(key, up.id, name, hash);
    return up.id;
  }
  async shortcut(name, target, parent) { return (await this.#json(`/drive/v3/files?fields=id&${ALL}`, jsonBody('POST', { name, mimeType: SHORTCUT, parents: [parent], shortcutDetails: { targetId: target }, appProperties: { bandmanager: '1' } }))).id; }
}
