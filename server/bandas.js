// Contas, bandas, convites, integrantes e o Google Drive de cada banda.
import { all, get, run, patch, setting, setSetting } from './db.js';
import { on, need, text } from './http.js';
import { DAY, token, sha, isLocal, createUser, startSession, endSession, login, checkPass, hashPass } from './contas.js';
import * as google from './drive.js';
import { driveOf, folderLink } from './drive.js';
import { enqueue, cutsWithAudio } from './jobs.js';
import { disk } from './espaco.js';
import { canHear, canWrite, musica, researcher } from './pesquisa.js';
import { toInstruments, cleanName } from './nomes.js';
import { watching, lookSoon } from './vigia.js';
import { ADMIN } from './acesso.js';

const REDIRECT = `${process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 4310}`}/api/drive/callback`;
const ROLES = ['admin', 'membro'];
const list = (s) => s.split(',').filter(Boolean);
const bandsOf = (userId) => all('SELECT b.*, m.role, m.instruments, m.seen FROM members m JOIN bands b ON b.id = m.band_id WHERE m.user_id = ? ORDER BY b.name COLLATE NOCASE', userId).map((b) => {
  const d = driveOf(b.id);
  return { id: b.id, name: b.name, role: b.role, auto: watching(b), instruments: list(b.instruments), drive: { connected: d.connected, ready: d.ready, path: b.drive_path, link: folderLink(b.drive_root) },
    unread: get('SELECT COUNT(*) AS n FROM comments c JOIN rehearsals r ON r.id = c.rehearsal_id WHERE r.band_id = ? AND c.id > ? AND c.user_id IS NOT ?', b.id, b.seen, userId).n };
});
const newBand = (name, userId, instruments) => {
  const id = Number(run('INSERT INTO bands (name) VALUES (?)', name).lastInsertRowid);
  run("INSERT INTO members (band_id, user_id, role, instruments) VALUES (?, ?, 'admin', ?)", id, userId, toInstruments(instruments));
  return id;
};

on('GET', '/api/me', 'open', ({ user, req }) => ({
  user: user && { id: user.id, name: user.name, login: user.login, owner: Boolean(user.owner) },
  setup: get('SELECT 1 FROM users') ? '' : isLocal(req) ? 'aqui' : 'remoto',
  bands: user ? bandsOf(user.id) : [], google: google.configured(), hears: canHear(), searches: Boolean(musica), url: process.env.PUBLIC_URL || '',
}));
on('POST', '/api/setup', 'open', async ({ req, res, body }) => {
  need(isLocal(req), 'A primeira conta só pode ser criada no computador onde o Band Manager está instalado.', 403);
  const free = () => need(!get('SELECT 1 FROM users'), 'O Band Manager já foi configurado.', 409);
  free();
  need(text(body.band), 'Escreva o nome da banda.');
  const id = await createUser(body, 1);
  newBand(text(body.band, 80), id, body.instruments);
  startSession(req, res, id);
  return { ok: true };
});
on('POST', '/api/login', 'open', async ({ req, res, body }) => { await login(req, res, body); return { ok: true }; });
on('POST', '/api/logout', 'user', ({ req, res }) => { endSession(req, res); return { ok: true }; });
on('PATCH', '/api/me', 'user', async ({ user, body }) => {
  if (body.newPass) {
    need(await checkPass(body.pass, user.pass), 'A senha atual está incorreta.', 403);
    run('UPDATE users SET pass = ? WHERE id = ?', await hashPass(String(body.newPass)), user.id);
    run('DELETE FROM sessions WHERE user_id = ?', user.id);
    dropResets(user.id);
    return { relogin: true };
  }
  need(text(body.name), 'Escreva seu nome.');
  run('UPDATE users SET name = ? WHERE id = ?', text(body.name, 60), user.id);
  return { ok: true };
});

/* convites: entrar numa banda, ou trocar a senha esquecida */
const invite = (t) => { const i = get('SELECT * FROM invites WHERE hash = ? AND expires > ?', sha(t), Date.now()); need(i, 'Este link venceu ou já foi usado. Peça outro.', 410); return i; };
const makeInvite = (band, role, user, days) => {
  const t = token();
  run('DELETE FROM invites WHERE expires < ?', Date.now());
  run('INSERT INTO invites (hash, band_id, role, user_id, expires) VALUES (?, ?, ?, ?, ?)', sha(t), band, role, user, Date.now() + days * DAY);
  return { path: `/#/convite/${t}` };
};
/** Links de senha ainda abertos deixam de valer quando a senha muda ou quando sai um link mais novo. */
const dropResets = (id) => run('DELETE FROM invites WHERE user_id = ?', id);
/** Quem deixa de administrar não pode voltar com um convite que tenha guardado. */
const dropInvites = (band) => run('DELETE FROM invites WHERE band_id = ?', band);
const join = (i, userId, instruments) => run('INSERT INTO members (band_id, user_id, role, instruments) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', i.band_id, userId, i.role, toInstruments(instruments));
on('GET', '/api/invite/:t', 'open', ({ p, user }) => {
  const i = invite(p.t);
  if (i.user_id) return { reset: get('SELECT login FROM users WHERE id = ?', i.user_id).login };
  return { band: get('SELECT name FROM bands WHERE id = ?', i.band_id).name, band_id: i.band_id, member: Boolean(user && get('SELECT 1 FROM members WHERE band_id = ? AND user_id = ?', i.band_id, user.id)) };
});
on('POST', '/api/invite/:t', 'open', async ({ req, res, p, body, user }) => {
  const i = invite(p.t);
  /** O link vale uma vez, mesmo que duas pessoas o abram no mesmo instante. */
  const use = () => need(run('DELETE FROM invites WHERE hash = ?', i.hash).changes === 1, 'Este link venceu ou já foi usado. Peça outro.', 410);
  if (i.user_id) {
    const hash = await hashPass(String(body.pass ?? ''));
    use();
    run('UPDATE users SET pass = ? WHERE id = ?', hash, i.user_id);
    run('DELETE FROM sessions WHERE user_id = ?', i.user_id);
    dropResets(i.user_id);
    startSession(req, res, i.user_id);
    return { ok: true };
  }
  if (user) {
    if (!get('SELECT 1 FROM members WHERE band_id = ? AND user_id = ?', i.band_id, user.id)) { use(); join(i, user.id, body.instruments); }
    return { ok: true, band: i.band_id };
  }
  use();
  let id;
  try { id = await createUser(body); } catch (e) { run('INSERT INTO invites (hash, band_id, role, user_id, expires) SELECT ?, id, ?, NULL, ? FROM bands WHERE id = ?', i.hash, i.role, i.expires, i.band_id); throw e; }
  join(i, id, body.instruments);
  startSession(req, res, id);
  return { ok: true, band: i.band_id };
});
on('POST', '/api/invites', 'admin', ({ band, body }) => { const role = body.role || 'membro'; need(ROLES.includes(role), 'Papel inválido.'); return makeInvite(band.id, role, null, 7); });
on('GET', '/api/invites', 'admin', ({ band }) => all('SELECT substr(hash, 1, 16) AS id, expires FROM invites WHERE band_id = ? AND user_id IS NULL AND expires > ? ORDER BY expires', band.id, Date.now()));
on('DELETE', '/api/invites/:id', 'admin', ({ band, p }) => { run('DELETE FROM invites WHERE band_id = ? AND substr(hash, 1, 16) = ?', band.id, p.id); return { ok: true }; });

/* bandas */
on('POST', '/api/bands', 'owner', ({ user, body }) => { need(text(body.name), 'Escreva o nome da banda.'); return { id: newBand(text(body.name, 80), user.id, body.instruments) }; });
on('GET', '/api/band', 'member', ({ band, member, user }) => ({
  name: band.name, role: member.role, owner: Boolean(user.owner),
  members: all('SELECT u.id, u.name, u.login, m.role, m.instruments FROM members m JOIN users u ON u.id = m.user_id WHERE m.band_id = ? ORDER BY u.name COLLATE NOCASE', band.id).map((m) => ({ ...m, instruments: list(m.instruments) })),
  settings: { sensitivity: band.sensitivity, min_song: band.min_song, max_gap: band.max_gap, auto_id: Boolean(band.auto_id), auto_add: Boolean(band.auto_add) },
  drive: { configured: google.configured(), connected: driveOf(band.id).connected, ready: driveOf(band.id).ready, account: member.role === 'admin' ? band.google_account : '', path: band.drive_path, link: folderLink(band.drive_root), root: member.role === 'admin' ? band.drive_root : '' },
  failed: member.role === 'admin' ? [...new Set(failedOf(band.id).map((j) => j.error))].slice(0, 5) : [],
}));
const failedOf = (id) => all(`SELECT j.type, j.ref, j.error FROM jobs j WHERE j.status = 'erro' AND ((j.type = 'original' AND j.ref IN (SELECT id FROM rehearsals WHERE band_id = ?1))
  OR (j.type = 'textos' AND j.ref IN (SELECT id FROM songs WHERE band_id = ?1)) OR (j.type = 'descrever' AND j.ref IN (SELECT g.id FROM segments g JOIN rehearsals r ON r.id = g.rehearsal_id WHERE r.band_id = ?1)) OR (j.type = 'material' AND j.ref IN (SELECT m.id FROM materials m JOIN songs s ON s.id = m.song_id WHERE s.band_id = ?1)))`, id);
const retryDrive = (id) => failedOf(id).forEach((j) => enqueue(j.type, j.ref));
on('PATCH', '/api/band', 'admin', ({ band, body }) => {
  const d = {};
  for (const [k, lo, hi] of [['sensitivity', 0, 1], ['min_song', 10, 600], ['max_gap', 1, 60]]) if (body[k] !== undefined) { const n = Number(body[k]); need(n >= lo && n <= hi, 'Valor fora do limite.'); d[k] = n; }
  if (body.name !== undefined) { need(text(body.name), 'Escreva o nome da banda.'); d.name = text(body.name, 80); }
  for (const k of ['auto_id', 'auto_add']) if (body[k] !== undefined) d[k] = body[k] ? 1 : 0;
  patch('bands', band.id, d, Object.keys(d));
  if (d.auto_add) lookSoon(band.id);
  return { ok: true };
});
on('DELETE', '/api/band', 'owner', ({ user, req }) => {
  const id = Number(req.headers['x-band']), n = get('SELECT (SELECT COUNT(*) FROM songs WHERE band_id = ?1) + (SELECT COUNT(*) FROM rehearsals WHERE band_id = ?1) AS n', id).n;
  need(get('SELECT 1 FROM members WHERE band_id = ? AND user_id = ?', id, user.id), 'Você não faz parte desta banda.', 403);
  need(!n, 'Só dá para remover uma banda vazia. Remova antes os ensaios e as músicas.', 409);
  run('DELETE FROM bands WHERE id = ?', id);
  return { ok: true };
});

/* integrantes */
const memberOf = (band, id) => { const m = get('SELECT * FROM members WHERE band_id = ? AND user_id = ?', band.id, Number(id)); need(m, 'Integrante não encontrado.', 404); return m; };
on('PATCH', '/api/me/band', 'member', ({ band, user, body }) => {
  const d = {};
  if (body.instruments !== undefined) d.instruments = toInstruments(body.instruments);
  if (body.seen !== undefined) d.seen = Math.max(0, Math.floor(Number(body.seen)) || 0);
  for (const [k, v] of Object.entries(d)) run(`UPDATE members SET ${k} = ? WHERE band_id = ? AND user_id = ?`, v, band.id, user.id);
  return { ok: true };
});
on('PATCH', '/api/members/:id', 'admin', ({ band, p, body }) => {
  const m = memberOf(band, p.id);
  if (body.instruments !== undefined) run('UPDATE members SET instruments = ? WHERE band_id = ? AND user_id = ?', toInstruments(body.instruments), band.id, m.user_id);
  if (body.role !== undefined) {
    need(ROLES.includes(body.role), 'Papel inválido.');
    need(body.role === 'admin' || get("SELECT 1 FROM members WHERE band_id = ? AND role = 'admin' AND user_id != ?", band.id, m.user_id), 'A banda precisa de pelo menos uma pessoa que administra.', 409);
    run('UPDATE members SET role = ? WHERE band_id = ? AND user_id = ?', body.role, band.id, m.user_id);
    if (m.role === 'admin' && body.role !== 'admin') dropInvites(band.id);
  }
  return { ok: true };
});
on('DELETE', '/api/members/:id', 'admin', ({ band, p, user }) => {
  const m = memberOf(band, p.id);
  need(m.user_id !== user.id, 'Você não pode remover a si mesmo.');
  run('DELETE FROM members WHERE band_id = ? AND user_id = ?', band.id, m.user_id);
  if (m.role === 'admin') dropInvites(band.id);
  return { ok: true };
});
on('POST', '/api/members/:id/reset', 'admin', ({ band, p, user }) => { need(user.owner, 'Só quem instalou o Band Manager pode fazer isso.', 403); const id = memberOf(band, p.id).user_id; dropResets(id); return makeInvite(null, 'membro', id, 1); });

/** Como está a instalação. Junta todas as bandas, então mostra só números e etapas, nada do conteúdo. */
on('GET', '/api/status', 'owner', () => ({
  disk: disk(), hears: canHear(), writes: canWrite(), cuts: cutsWithAudio(), searches: Boolean(musica), researcher: researcher(),
  running: all("SELECT step, progress FROM jobs WHERE status = 'rodando' ORDER BY id"), queued: get("SELECT COUNT(*) AS n FROM jobs WHERE status = 'fila'").n,
  errors: all("SELECT error, COUNT(*) AS n FROM jobs WHERE status = 'erro' AND error != '' GROUP BY error ORDER BY n DESC LIMIT 5"),
}));

/* Google Drive */
on('GET', '/api/google', 'owner', () => ({ configured: google.configured(), client: setting('google_id'), redirect: REDIRECT }));
on('PATCH', '/api/google', 'owner', ({ body }) => {
  const id = text(body.google_id), secret = text(body.google_secret);
  need(/^[\w-]+\.apps\.googleusercontent\.com$/.test(id), 'O ID do cliente deve terminar em .apps.googleusercontent.com.');
  need(secret, 'Cole também a chave secreta do cliente.');
  if (id !== setting('google_id')) for (const b of all('SELECT id FROM bands')) driveOf(b.id).disconnect(); // autorizações valem só para a chave antiga
  setSetting('google_id', id); setSetting('google_secret', secret);
  return { ok: true };
});
const states = new Map();
on('POST', '/api/drive/connect', 'admin', ({ user, band }) => {
  need(google.configured(), 'Quem instalou o Band Manager precisa salvar primeiro as chaves do Google.');
  const s = token();
  for (const [k, v] of states) if (v.until < Date.now()) states.delete(k);
  states.set(s, { user: user.id, band: band.id, until: Date.now() + 600_000 });
  return { url: google.authUrl(REDIRECT, s) };
});
on('GET', '/api/drive/callback', 'user', async ({ q, user, res }) => {
  const s = states.get(q.get('state'));
  states.delete(q.get('state'));
  let msg = 'ok';
  try {
    need(s && s.user === user.id && s.until > Date.now(), 'O pedido de conexão venceu. Tente de novo.');
    need(get("SELECT 1 FROM members WHERE band_id = ? AND user_id = ? AND role = 'admin'", s.band, user.id), ADMIN, 403); // pode ter deixado de administrar no meio do caminho
    need(q.get('code'), 'A conexão foi cancelada na tela do Google.');
    await driveOf(s.band).connect(q.get('code'), REDIRECT);
  } catch (e) { msg = e.message; }
  res.writeHead(302, { location: `/#/banda?drive=${encodeURIComponent(msg)}${s ? `&banda=${s.band}` : ''}` });
  res.end();
});
on('POST', '/api/drive/disconnect', 'admin', ({ band }) => { driveOf(band.id).disconnect(); return { ok: true }; });
const FOLDER = 'application/vnd.google-apps.folder', driveId = (v) => { need(/^[\w-]{1,120}$/.test(v || ''), 'Escolha uma pasta.'); return v; };
/** Quem não administra navega só dentro da pasta da banda: o resto do Drive é de quem conectou. */
on('GET', '/api/drive/list', 'member', async ({ q, band, member }) => {
  const d = driveOf(band.id), admin = member.role === 'admin', search = text(q.get('q')), parent = driveId(q.get('parent') || band.drive_root || 'root'), videos = q.get('videos') !== '0';
  need(admin || (videos && band.drive_root), 'Só quem administra a banda pode escolher a pasta.', 403);
  if (!admin && !search) need(await d.within(parent), 'Esta pasta não é da banda.', 403);
  const r = await d.list({ parent, search, page: text(q.get('page'), 2000), videos });
  const files = admin ? r.files : (await Promise.all(r.files.map(async (f) => (!search || (await d.within(f.id)) ? f : null)))).filter(Boolean);
  return { next: r.nextPageToken || '', files: files.map((f) => driveFile(f, band.id)) };
});
export const driveFile = (f, band) => ({ id: f.id, name: f.name, folder: f.mimeType === FOLDER, size: Number(f.size || 0), created: f.createdTime, duration: Number(f.videoMediaMetadata?.durationMillis || 0) / 1000,
  rehearsal: get('SELECT id FROM rehearsals WHERE band_id = ? AND drive_id = ?', band, f.id)?.id || null });
on('POST', '/api/drive/folder', 'admin', async ({ band, body }) => {
  const name = cleanName(text(body.name, 100));
  need(text(body.name), 'Escreva o nome da pasta.');
  return { id: await driveOf(band.id).makeFolder(name, driveId(body.parent)), name };
});
on('POST', '/api/drive/root', 'admin', async ({ band, body }) => {
  const path = await driveOf(band.id).setRoot(driveId(body.id));
  lookSoon(band.id);
  return { path };
});
on('POST', '/api/drive/check', 'admin', async ({ band }) => { need(driveOf(band.id).ready, 'Escolha primeiro a pasta da banda.'); const path = await driveOf(band.id).checkRoot(); retryDrive(band.id); return { path }; });
