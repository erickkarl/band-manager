// Tablatura posta no Google Drive, na pasta de uma música, entra sozinha; o que o app enviou ou a banda removeu, não.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fakeGoogle } from './fake-google.js';
import { makeGp } from './exemplo.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-tabs-')), video = path.join(dir, 'v.mp4'), FOLDER = 'application/vnd.google-apps.folder';
fs.writeFileSync(video, 'x'.repeat(1000));
const google = await fakeGoogle(video), seen = { lists: 0, downloads: [], down: '' };
// O Google de mentira só lista pastas e vídeos: aqui na frente entram os arquivos comuns, com conteúdo próprio, e as falhas.
const front = http.createServer(async (req, res) => {
  const u = new URL(req.url, google.base), q = u.searchParams.get('q') || '', id = u.pathname.split('/files/')[1], f = id && google.files.get(id), json = (o, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (q.includes(`mimeType != '${FOLDER}'`)) {
    seen.lists++;
    const parents = [...q.matchAll(/'([^']+)' in parents/g)].map((m) => m[1]);
    if (seen.down && parents.some((p) => p === seen.down)) return json({ error: { message: 'sem acesso' } }, 403);
    if (parents.some((p) => !google.files.has(p))) return json({ error: { message: 'File not found: .' } }, 404);
    const found = [...google.files.values()].filter((x) => !x.trashed && x.mimeType !== FOLDER && parents.some((p) => x.parents?.includes(p))), from = Number(u.searchParams.get('pageToken') || 0);
    return json({ files: found.slice(from, from + 2).map(({ data, bytes, ...x }) => x), ...(found.length > from + 2 && { nextPageToken: String(from + 2) }) });
  }
  if (u.searchParams.get('alt') === 'media' && f?.bytes) { seen.downloads.push(f.name); if (f.broken) return json({ error: { message: 'sem permissão' } }, 403); res.writeHead(200); return res.end(f.bytes); }
  const body = []; for await (const c of req) body.push(c);
  const r = await fetch(google.base + req.url, { method: req.method, redirect: 'manual', headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => !['host', 'connection', 'content-length'].includes(k))), body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(body) });
  res.writeHead(r.status, Object.fromEntries([...r.headers].filter(([k]) => !['transfer-encoding', 'connection', 'content-length', 'content-encoding'].includes(k)))); res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((r) => front.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${front.address().port}`;
Object.assign(process.env, { BM_DATA: path.join(dir, 'data'), BM_GOOGLE_API: base, BM_GOOGLE_TOKEN: `${google.base}/token`, BM_TABS: '40', BM_VIGIA: '0' });
const timers = [], every = setInterval; globalThis.setInterval = (...x) => { const t = every(...x); timers.push(t); return t; }; // para parar as rondas no fim
const { db, run, get, all, setSetting, abs } = await import('../server/db.js'), { syncSong } = await import('../server/pastas.js'), { driveOf } = await import('../server/drive.js');
setSetting('google_id', 'x'); setSetting('google_secret', 'segredo');
google.files.set('banda2', { id: 'banda2', name: 'Outra', mimeType: FOLDER, parents: ['raiz'], capabilities: { canAddChildren: true } });
for (const n of [1, 2]) run('INSERT INTO bands (id, name, google_refresh, drive_root) VALUES (?, ?, ?, ?)', n, `B${n}`, 'ref', `banda${n}`);
const song = (band, title, artist = '') => Number(run('INSERT INTO songs (band_id, title, artist) VALUES (?, ?, ?)', band, title, artist).lastInsertRowid), a = song(1, 'Você', 'Os Exemplos'), b = song(1, 'Rua Molhada'), c = song(2, 'Farol');
const { instrumentOf } = await import('../server/tabs-drive.js');
for (const s of [a, b, c]) await syncSong(s);
const sub = (band, s, name) => driveOf(band).item(`musica:${s}:${name}`).id, gp = makeGp(), XML = Buffer.from('<?xml version="1.0"?><score-partwise version="4.0"></score-partwise>');
const put = (id, name, parent, bytes = gp, extra = {}) => google.files.set(id, { id, name, mimeType: 'application/octet-stream', parents: [parent], size: String(bytes.length), createdTime: '2026-12-20T22:00:00Z', capabilities: { canDownload: true }, bytes, ...extra });
const mats = (s) => all('SELECT * FROM materials WHERE song_id = ? ORDER BY title', s), pause = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what) => { for (const t = Date.now(); Date.now() - t < 15_000;) { const v = fn(); if (v) return v; await pause(20); } throw new Error(`tempo esgotado: ${what}`); };
/** Espera passarem `n` consultas ao Drive: dá tempo de algo errado acontecer. */
const rounds = async (n = 4) => { const to = seen.lists + n; await until(() => seen.lists >= to, 'rondas'); await pause(60); };
test.after(async () => { timers.forEach(clearInterval); await pause(400); front.close(); front.closeAllConnections(); google.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('instrumento pelo nome do arquivo', () => {
  const s = { title: 'Você', artist: 'The Basses' }, i = (n) => instrumentOf(n, s);
  assert.deepEqual(['Você - Guitarra solo', 'voce', 'você (baixo)', 'Você bass', 'voce_violao', 'Você Drums', 'Você guitarra e baixo', 'você voz', 'Você piano', 'invocação', 'The Basses - Você'].map(i), ['guitarra', '', 'baixo', 'baixo', 'violao', 'bateria', '', 'voz', 'teclado', '', '']);
});
test('o arquivo entra na música certa, com tipo e instrumento, e o resto da pasta fica de fora', async () => {
  put('t1', 'Você - guitarra.gp5', sub(1, a, 'Tablaturas')); put('t2', 'Partitura.musicxml', sub(1, a, 'Partituras'), XML); put('t3', 'rua.GPX', sub(1, b, 'Tablaturas')); put('t4', 'farol baixo.gp', sub(2, c, 'Tablaturas'));
  put('n1', 'foto.pdf', sub(1, a, 'Tablaturas')); put('n2', 'enorme.gp', sub(1, a, 'Tablaturas'), gp, { size: String(21e6) }); put('n3', 'vazio.gp', sub(1, a, 'Tablaturas'), gp, { size: '0' }); put('n4', 'config.xml', sub(1, a, 'Tablaturas'), Buffer.from('<config/>')); put('n5', 'solta.gp', 'banda1'); put('n6', 'lixo.gp', sub(1, a, 'Tablaturas'), gp, { trashed: true });
  await until(() => mats(a).length === 2 && mats(b).length === 1 && mats(c).length === 1, 'os quatro');
  await rounds();
  assert.deepEqual(mats(a).map((m) => [m.title, m.kind, m.instrument, m.drive_id, m.auto, m.verified]), [['Partitura', 'partitura', '', 't2', 0, 1], ['Você - guitarra', 'tablatura', 'guitarra', 't1', 0, 1]]);
  assert.deepEqual([mats(b)[0].title, mats(c)[0].instrument], ['rua', 'baixo']); assert.ok(fs.readFileSync(abs(mats(a)[1].file)).equals(gp)); assert.match(mats(b)[0].file, /\.gpx$/);
  assert.deepEqual(seen.downloads.toSorted(), ['Partitura.musicxml', 'Você - guitarra.gp5', 'config.xml', 'farol baixo.gp', 'rua.GPX'], 'cada um baixado uma vez só');
  assert.equal(fs.readdirSync(path.join(dir, 'data', 'materiais')).length, 4, 'nada sobra no disco');
});
test('o que o app enviou não volta como arquivo novo, mesmo antes de anotar o envio', async () => {
  const d = driveOf(1); await d.upload({ data: gp, name: 'enviada.gp', mime: 'application/octet-stream', parent: sub(1, b, 'Tablaturas'), ref: 'material:99' });
  put('k1', 'conhecida.gp', sub(1, b, 'Tablaturas')); run("UPDATE materials SET drive_id = 'k1' WHERE id = ?", mats(b)[0].id);
  await rounds(); assert.equal(mats(b).length, 1); run("UPDATE materials SET drive_id = 't3' WHERE id = ?", mats(b)[0].id); google.files.delete('k1');
});
test('removida do app, não volta; posta na pasta de outra música, entra lá', async () => {
  run('DELETE FROM materials WHERE drive_id = ?', 't1'); await rounds(); assert.deepEqual(mats(a).map((m) => m.drive_id), ['t2']);
  google.files.get('t1').parents = [sub(1, b, 'Tablaturas')]; await until(() => mats(b).length === 2, 'na outra música');
});
test('uma banda fora do ar e um arquivo com defeito não atrapalham os outros', async () => {
  const quiet = console.error, said = []; console.error = (...x) => said.push(x.join(' '));
  try {
    seen.down = sub(1, a, 'Tablaturas'); put('b1', 'da banda 1.gp', sub(1, b, 'Tablaturas')); put('b2', 'da banda 2.gp', sub(2, c, 'Tablaturas'));
    await until(() => mats(c).length === 2, 'a outra banda'); assert.equal(mats(b).length, 2);
    await pause(700); const fails = said.filter((x) => /tablaturas\] 1 /.test(x)).length; assert.ok(fails >= 1 && fails <= 5, `espera cada vez mais: ${fails} tentativas`);
    seen.down = ''; await until(() => mats(b).length === 3, 'de volta');
    put('b3', 'proibida.gp', sub(2, c, 'Tablaturas'), gp, { broken: true }); put('b4', 'boa.gp', sub(2, c, 'Tablaturas')); await until(() => mats(c).some((m) => m.title === 'boa'), 'a boa');
    google.files.delete(sub(2, c, 'Partituras')); google.files.delete('b3'); put('b5', 'depois.gp', sub(2, c, 'Tablaturas')); await until(() => mats(c).some((m) => m.title === 'depois'), 'pasta apagada no Drive não trava as outras');
  } finally { console.error = quiet; }
  assert.deepEqual(google.log.foreign, [], 'nada que a banda pôs foi alterado'); assert.equal(google.log.deletes, 0);
  assert.equal(get("SELECT COUNT(*) AS n FROM materials WHERE drive_id = 't1'").n, 1);
});
