// Pastas por música, notas de 1 a 10, presença na agenda e as rotas do visualizador de tablaturas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { makeGp } from './exemplo.js';

const PORT = 4397, O = `http://localhost:${PORT}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-notas-'));
let proc, db, out = '';
function client() {
  let cookie = '';
  const c = async (method, url, body) => {
    const raw = body instanceof Buffer, r = await fetch(`${O}/api${url}`, { method, headers: { origin: O, cookie, 'x-band': '1', ...(method === 'GET' ? {} : { 'content-type': raw ? 'application/octet-stream' : 'application/json' }) }, body: method === 'GET' ? undefined : raw ? body : JSON.stringify(body || {}) });
    const k = r.headers.get('set-cookie'); if (k) cookie = k.split(';')[0];
    const buf = Buffer.from(await r.arrayBuffer());
    return { status: r.status, buf, json: /json/.test(r.headers.get('content-type')) ? JSON.parse(buf) : null };
  };
  c.ok = async (...a) => { const r = await c(...a); assert.equal(r.status, 200, `${a[0]} ${a[1]}: ${r.status} ${r.json?.error}`); return r.json ?? r.buf; };
  return c;
}
const ana = client(), beto = client(), fora = client();
const add = (sql, ...p) => Number(db.prepare(sql).run(...p).lastInsertRowid);
const seg = (date, song, start = 10, hour = '214758') => { const r = add("INSERT INTO rehearsals (band_id, title, date, duration, status, original_name) VALUES (1, 'Ensaio', ?, 400, 'pronto', ?)", date, `${date.replaceAll('-', '')}_${hour}.mp4`); return add("INSERT INTO segments (rehearsal_id, song_id, start, end) VALUES (?, ?, ?, ?)", r, song, start, start + 200); };
let farol, rua;

test.before(async () => {
  proc = spawn(process.execPath, ['server/index.js'], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, PORT, BM_DATA: dir, BM_VIGIA: 0, BM_GOOGLE_API: 'http://127.0.0.1:9', BM_GOOGLE_TOKEN: 'http://127.0.0.1:9/token', BM_MUSICA: path.join(import.meta.dirname, 'fake-musica.js'), BM_OUVIR: path.join(import.meta.dirname, 'fake-ouvir.js') } });
  proc.stdout.on('data', (d) => { out += d; }); proc.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !await fetch(O).then(() => 1, () => 0); i++) await new Promise((r) => setTimeout(r, 100));
  await ana.ok('POST', '/setup', { band: 'Banda', name: 'Ana', login: 'ana', pass: 'senha-teste', instruments: ['guitarra'] });
  const join = async (c, name) => { const { path: p } = await ana.ok('POST', '/invites'); await c.ok('POST', `/invite/${p.split('/').pop()}`, { name, login: name.toLowerCase(), pass: 'senha-teste', instruments: ['baixo'] }); };
  await join(beto, 'Beto'); await join(fora, 'Fora');
  db = new DatabaseSync(path.join(dir, 'band.db'));
  db.exec("PRAGMA busy_timeout = 5000; INSERT INTO bands (name) VALUES ('Outra'); DELETE FROM members WHERE user_id = 3; INSERT INTO members (band_id, user_id) VALUES (2, 3); UPDATE bands SET google_refresh = 'x', drive_root = 'raiz'");
  db.exec("INSERT INTO settings (key, value) VALUES ('google_id', 'a'), ('google_secret', 'b')");
  farol = add("INSERT INTO songs (band_id, title, artist, bpm) VALUES (1, 'Farol', 'Os Exemplos', '96')"); rua = add("INSERT INTO songs (band_id, title) VALUES (1, 'Rua')");
});
test.after(() => { proc.kill(); db.close(); });

test('cada integrante dá a sua nota e a média só conta quem é da banda', async () => {
  const a = seg('2026-10-01', farol), b = seg('2026-11-05', farol), c = seg('2026-09-10', rua); seg('2026-09-10', null, 10);
  let r = await ana.ok('PUT', `/segments/${a}/rating`, { score: 9 });
  assert.deepEqual([r.avg, r.votes, r.mine], [9, 1, 9]);
  r = await beto.ok('PUT', `/segments/${a}/rating`, { score: 6 });
  assert.deepEqual([r.avg, r.votes, r.mine], [7.5, 2, 6]);
  assert.deepEqual(r.scores.map((s) => [s.name, s.score, s.me]), [['Beto', 6, true], ['Ana', 9, false]]);
  await beto.ok('PUT', `/segments/${b}/rating`, { score: 10 });
  for (const score of [0, 11, 7.5, '8', undefined]) assert.equal((await ana('PUT', `/segments/${a}/rating`, { score })).status, 400, `nota ${score}`);
  assert.equal((await fora('PUT', `/segments/${a}/rating`, { score: 1 })).status, 404);
  db.prepare('INSERT INTO ratings (segment_id, user_id, score) VALUES (?, 3, 1)').run(a); // alguém que saiu da banda
  const f = await ana.ok('GET', '/folders');
  assert.deepEqual(f.songs.map((s) => [s.title, s.takes, s.avg, s.top, s.unrated, s.last]), [['Farol', 2, 8.75, 10, 1, '2026-11-05'], ['Rua', 1, null, null, 1, '2026-09-10']]);
  assert.equal(f.loose, 1);
  const one = await ana.ok('GET', `/folders/${farol}`);
  assert.deepEqual(one.takes.map((t) => [t.id, t.date, t.hour, t.avg, t.votes, t.mine]), [[b, '2026-11-05', '21h47', 10, 1, null], [a, '2026-10-01', '21h47', 7.5, 2, 9]]);
  assert.equal((await ana.ok('GET', '/folders/loose')).takes.length, 1);
  assert.equal((await fora('GET', `/folders/${farol}`)).status, 404);
  assert.deepEqual((await ana.ok('GET', '/ratings/pending')).list.map((t) => t.id), [b, c]);
  assert.equal((await ana.ok('GET', `/segments/${a}`)).avg, 7.5);
  assert.equal((await ana.ok('GET', '/songs')).find((s) => s.id === farol).avg, 8.75); // a mesma conta da pasta
  await ana.ok('PUT', `/segments/${a}/rating`, { score: null });
  assert.equal((await ana.ok('GET', `/folders/${farol}`)).takes[1].mine, null);
});

test('juntar dois trechos mantém as notas', async () => {
  const a = seg('2026-12-01', farol), { rehearsal_id } = db.prepare('SELECT rehearsal_id FROM segments WHERE id = ?').get(a), b = add('INSERT INTO segments (rehearsal_id, start, end) VALUES (?, 250, 300)', rehearsal_id);
  await ana.ok('PUT', `/segments/${b}/rating`, { score: 4 }); await beto.ok('PUT', `/segments/${a}/rating`, { score: 8 }); await beto.ok('PUT', `/segments/${b}/rating`, { score: 2 });
  await ana.ok('POST', `/segments/${a}/join`);
  assert.deepEqual((await ana.ok('GET', `/segments/${a}`)).scores.map((s) => s.score), [4, 8]);
  const c = seg('2026-12-02', farol), d = add('INSERT INTO segments (rehearsal_id, song_id, start, end) VALUES ((SELECT rehearsal_id FROM segments WHERE id = ?), ?, 250, 300)', c, rua);
  await beto.ok('PUT', `/segments/${d}/rating`, { score: 2 });
  await ana.ok('POST', `/segments/${c}/join`);
  assert.equal((await ana.ok('GET', `/segments/${c}`)).avg, null); // a nota era de outra música
  for (const x of [a, c]) db.prepare('DELETE FROM rehearsals WHERE id = (SELECT rehearsal_id FROM segments WHERE id = ?)').run(x);
});

test('no mesmo dia vale a hora da gravação, não a ordem em que os vídeos chegaram', async () => {
  const song = add("INSERT INTO songs (band_id, title) VALUES (1, 'Várias')"), late = seg('2026-11-20', song, 10, '221000'), early = seg('2026-11-20', song, 10, '203000');
  assert.deepEqual((await ana.ok('GET', `/folders/${song}`)).takes.map((t) => t.id), [late, early]);
  assert.deepEqual((await ana.ok('GET', '/ratings/pending')).list.filter((t) => t.song_id === song).map((t) => t.id), [late, early]);
  const mat = (f) => add("INSERT INTO materials (song_id, kind, title, file) VALUES (?, 'partitura', 'x', ?)", song, f), pdf = mat('materiais/a.pdf');
  assert.equal((await ana.ok('GET', `/folders/${song}`)).tab, null); // PDF não abre no visualizador
  const gp = mat('materiais/b.gp'); assert.equal((await ana.ok('GET', `/folders/${song}`)).tab, gp);
  db.prepare('DELETE FROM materials WHERE id IN (?, ?)').run(pdf, gp); db.prepare('DELETE FROM rehearsals WHERE date = ?').run('2026-11-20'); db.prepare('DELETE FROM songs WHERE id = ?').run(song);
});

test('presença na agenda', async () => {
  const { id } = await ana.ok('POST', '/setlists', { name: 'Ensaio de quinta', kind: 'ensaio', date: '2027-01-14' });
  await ana.ok('PUT', `/setlists/${id}/presence`, { answer: 'vou' }); await beto.ok('PUT', `/setlists/${id}/presence`, { answer: 'talvez', note: 'saio às 21h' });
  assert.equal((await ana('PUT', `/setlists/${id}/presence`, { answer: 'sei lá' })).status, 400);
  assert.equal((await fora('PUT', `/setlists/${id}/presence`, { answer: 'vou' })).status, 404);
  assert.deepEqual((await ana.ok('GET', `/setlists/${id}`)).presence.map((p) => [p.name, p.answer, p.note, p.me]), [['Ana', 'vou', '', true], ['Beto', 'talvez', 'saio às 21h', false]]);
  const l = (await beto.ok('GET', '/setlists'))[0];
  assert.deepEqual([l.going, l.yes, l.members], ['talvez', 1, 2]);
});

test('tablatura: criar de texto, corrigir, desfazer, sincronizar e deixar recado', async () => {
  const tex = '\\title "x" \\tempo 96 . \\track "Baixo" \\tuning G2 D2 A1 E1 3.3.4 3.3.4 3.3.4 3.3.4 | 0.4.1';
  const { id } = await ana.ok('POST', `/songs/${farol}/tab`, { tex, title: 'Linha do baixo', instrument: 'baixo', origin: 'texto' }); seg('2026-12-01', farol);
  db.prepare('UPDATE materials SET auto = 1, verified = 0 WHERE id = ?').run(id); // como um rascunho do áudio
  assert.equal((await ana('POST', `/songs/${farol}/tab`, { tex: '\\track "a" r.1', origin: 'texto' })).status, 400);
  assert.equal((await ana('POST', `/songs/${farol}/tab`, { tex: 'isto ( não é', origin: 'texto' })).status, 400);
  assert.equal((await fora('POST', `/songs/${farol}/tab`, { tex, origin: 'texto' })).status, 404);
  const first = await ana.ok('GET', `/materials/${id}`);
  const at = createRequire(import.meta.url)('@coderline/alphatab'), score = at.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(first), new at.Settings());
  assert.equal(score.title, 'Farol'); assert.equal(score.tracks[0].name, 'Baixo');
  let i = await ana.ok('GET', `/materials/${id}/info`);
  assert.deepEqual([i.source, i.undo, i.tabs.length, i.takes.length], ['Colada pela banda', false, 1, 3]);
  await ana.ok('POST', `/materials/${id}/file`, makeGp());
  i = await ana.ok('GET', `/materials/${id}/info`); assert.deepEqual([i.undo, i.auto, i.verified], [true, false, true]);
  assert.notDeepEqual(await ana.ok('GET', `/materials/${id}`), first);
  await ana.ok('POST', `/materials/${id}/undo`);
  assert.deepEqual(await ana.ok('GET', `/materials/${id}`), first);
  i = await ana.ok('GET', `/materials/${id}/info`); assert.deepEqual([i.auto, i.verified], [true, false]); // voltou a ser o rascunho que ninguém conferiu
  const t = i.takes[0].id;
  await ana.ok('PUT', `/materials/${id}/sync`, { key: `take:${t}`, points: [{ bar: 0, ms: 1200.4 }, { bar: 1, pos: 0.5, ms: 4000 }] });
  assert.equal((await ana('PUT', `/materials/${id}/sync`, { key: 'take:9999', points: [{ bar: 0, ms: 1 }] })).status, 404);
  assert.equal((await ana('PUT', `/materials/${id}/sync`, { key: `take:${t}`, points: [{ bar: -1, ms: 1 }] })).status, 400);
  const n = await beto.ok('POST', `/materials/${id}/notes`, { bar: 1, text: 'Segurar a nota' });
  i = await ana.ok('GET', `/materials/${id}/info`);
  assert.deepEqual(i.sync, { [`take:${t}`]: [{ bar: 0, occ: 0, pos: 0, ms: 1200 }, { bar: 1, occ: 0, pos: 0.5, ms: 4000 }] });
  await ana.ok('PATCH', `/segments/${t}`, { start: 8.5 }); // o take passou a começar 1,5 s antes: os pontos acompanham
  assert.deepEqual((await ana.ok('GET', `/materials/${id}/info`)).sync[`take:${t}`].map((p) => p.ms), [2700, 5500]);
  assert.deepEqual(i.notes.map((x) => [x.bar, x.text, x.author, x.mine]), [[1, 'Segurar a nota', 'Beto', false]]);
  assert.equal((await fora('DELETE', `/bar-notes/${n.id}`)).status, 404);
  // um compasso novo antes do recado: ele e a sincronia acompanham, e desfazer devolve os dois
  const bars = async () => { const x = await ana.ok('GET', `/materials/${id}/info`); return [x.notes[0].bar, x.sync[`take:${t}`].length]; };
  await ana.ok('POST', `/materials/${id}/file`, makeGp());
  assert.equal((await fora('PUT', `/materials/${id}/notes`, { bars: [1, 2] })).status, 404);
  await ana.ok('PUT', `/materials/${id}/notes`, { bars: [0, 2] }); await ana.ok('PUT', `/materials/${id}/sync`, { key: `take:${t}`, points: [{ bar: 2, ms: 10 }] });
  assert.deepEqual(await bars(), [2, 1]);
  await ana.ok('POST', `/materials/${id}/undo`);
  assert.deepEqual(await bars(), [1, 2]);
  await ana.ok('DELETE', `/bar-notes/${n.id}`); // quem administra pode
  db.prepare('UPDATE materials SET auto = 0 WHERE id = ?').run(id);
  await ana.ok('DELETE', `/materials/${id}`);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(fs.readdirSync(path.join(dir, 'materiais')), []);
});

test('a observação pode mudar de momento, e as respostas vão junto', async () => {
  const s = seg('2026-12-20', farol), { rehearsal_id: r } = db.prepare('SELECT rehearsal_id FROM segments WHERE id = ?').get(s);
  const c = await ana.ok('POST', `/rehearsals/${r}/comments`, { at: 50, text: 'Aqui', instrument: 'baixo' });
  await beto.ok('POST', `/rehearsals/${r}/comments`, { parent: c.id, text: 'Certo' });
  await ana.ok('PATCH', `/comments/${c.id}`, { at: 72.5 });
  assert.deepEqual((await ana.ok('GET', `/rehearsals/${r}/comments`)).map((x) => [x.at, x.text]), [[72.5, 'Aqui'], [72.5, 'Certo']]);
  assert.equal((await ana('PATCH', `/comments/${c.id}`, { at: 9000 })).status, 400);
  assert.equal((await beto('PATCH', `/comments/${c.id}`, { at: 10 })).status, 403);
});
test('o mesmo vídeo inteiro e recortado conta uma vez só para dar nota', async () => {
  const song = add("INSERT INTO songs (band_id, title) VALUES (1, 'Duas vezes')"), whole = seg('2026-11-21', song), cut = seg('2026-11-21', song, 50); db.prepare('UPDATE segments SET end = 200 WHERE id = ?').run(cut);
  const far = seg('2026-11-22', song), takes = async () => (await ana.ok('GET', `/folders/${song}`)).takes, pend = async () => (await ana.ok('GET', '/ratings/pending')).list.filter((t) => t.song_id === song).map((t) => t.id).sort();
  assert.deepEqual((await takes()).filter((t) => t.copy).map((t) => t.id), [cut]); assert.deepEqual(await pend(), [whole, far].sort());
  const f = (await ana.ok('GET', '/folders')).songs.find((s) => s.id === song); assert.deepEqual([f.takes, f.copies, f.unrated], [3, 1, 2]);
  // tocaram duas vezes no mesmo vídeo: não dá para saber qual é a repetida, então nenhuma some
  add('INSERT INTO segments (rehearsal_id, song_id, start, end) VALUES ((SELECT rehearsal_id FROM segments WHERE id = ?), ?, 220, 380)', whole, song); assert.equal((await takes()).some((t) => t.copy), false); assert.equal((await pend()).length, 4);
});
