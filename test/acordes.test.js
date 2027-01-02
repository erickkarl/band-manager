// Acordes, andamento e base tirados dos takes da própria banda.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { compassos, limpar, sequencia, cifraDoTake, andamento, mesmoPulso } from '../server/compassos.js';
import { montarBase } from '../public/tab-base.js';
import { hasWords, toLyrics, toText } from '../public/cifra.js';
import { FFMPEG } from '../server/media.js';

const beats = (n, gap = 0.5, from = 0) => Array.from({ length: n }, (_, i) => from + i * gap);
const song = (names, bar = 2, from = 0) => names.map((chord, i) => ({ start: from + i * bar, end: from + (i + 1) * bar, chord }));

test('compassos seguem os tempos fortes e sobrevivem a um erro do detector', () => {
  const b = beats(65, 0.5, 1), d = b.filter((_, i) => i % 4 === 0), names = Array.from({ length: 16 }, (_, i) => ['Em', 'C', 'G', 'D'][i % 4]);
  const ok = compassos({ beats: b, downbeats: d, chords: song(names, 2, 1) });
  assert.equal(ok.length, 16); assert.deepEqual(ok.map((x) => x.chords[0]), names); assert.equal(ok[0].at, 1);
  const wrong = [...d.slice(0, 5), b[22], b[26], ...d.slice(8)]; // dois tempos fortes fora do lugar
  assert.deepEqual(compassos({ beats: b, downbeats: wrong, chords: song(names, 2, 1) }).map((x) => x.at), ok.map((x) => x.at));
  const late = b.filter((_, i) => i % 4 === 2); // a música começa no terceiro tempo
  assert.equal(compassos({ beats: b, downbeats: late, chords: [] })[0].at, 2);
  assert.deepEqual(compassos({ beats: [], downbeats: [], chords: [] }), []);
});
test('um compasso de dois acordes, o de três tempos e o silêncio', () => {
  const b = beats(33);
  assert.deepEqual(compassos({ beats: b, downbeats: b.filter((_, i) => i % 4 === 0), chords: [{ start: 0, end: 1, chord: 'C' }, { start: 1, end: 4, chord: 'G' }, { start: 4, end: 6, chord: '' }] }).slice(0, 4).map((x) => x.chords), [['C', 'G'], ['G'], [''], ['']]);
  assert.equal(compassos({ beats: beats(31), downbeats: beats(31).filter((_, i) => i % 3 === 0), time: '3/4', chords: [] }).length, 10);
});
test('limpa baixo trocado e variante rara, e mantém o que se repete', () => {
  assert.deepEqual(limpar([{ start: 0, end: 8, chord: 'Em' }, { start: 8, end: 9, chord: 'Em7' }, { start: 9, end: 12, chord: 'C/G' }, { start: 12, end: 13, chord: 'xx' }]).map((c) => [c.chord, c.start, c.end]), [['Em', 0, 9], ['C', 9, 12], ['', 12, 13]]);
  assert.deepEqual(limpar([{ start: 0, end: 4, chord: 'A7' }, { start: 4, end: 8, chord: 'A' }, { start: 8, end: 9, chord: 'Am' }]).map((c) => c.chord), ['A7', 'A', 'Am']);
});
test('a cifra do take resume o que se repete e vira a mesma quantidade de compassos', () => {
  const bars = ['', 'Em', 'C', 'Em', 'C', 'Em', 'C', 'G', 'D', 'A', 'A', 'A', 'A', 'B', ''].map((c) => ({ at: 0, chords: [c] })), t = cifraDoTake(bars, 'Ensaio');
  assert.equal(t, '{c: Ensaio}\n| Em | C | (3x)\n| G | D | A | A |\n| A | A | B |');
  assert.equal(montarBase({ bpm: 120, compasso: '4/4', cifra: t }, { instrumento: 'baixo' }).compassos, 13);
  assert.equal(sequencia([{ chords: ['C', 'G'] }, { chords: [''] }]), 'C G | N.C.');
  assert.equal(cifraDoTake([{ chords: [''] }], 'x'), '');
});
test('andamento do take e comparação com a ficha', () => {
  const b = []; let t = 0; for (let i = 0; i < 120; i++) { b.push(t); t += i < 60 ? 0.5 : 0.45; if (i === 30) t += 0.5; }
  const a = andamento(b); assert.equal(a.start, 120); assert.ok(Math.abs(a.end - 133.3) < 0.2); assert.equal(andamento(beats(10)), null);
  assert.equal(mesmoPulso('209', 97.4), 104.5); assert.equal(mesmoPulso('71', 135), 142); assert.equal(mesmoPulso('', 100), null); assert.equal(mesmoPulso('100', 140), null);
});

test('compassos de 2, 5, 6 e 7 tempos', () => {
  for (const [time, n] of [['2/4', 2], ['5/4', 5], ['6/8', 6], ['7/4', 7]]) {
    const b = beats(n * 20 + 1, 0.3), names = Array.from({ length: 20 }, (_, i) => ['Em', 'C', 'G', 'D'][i % 4]), c = compassos({ beats: b, downbeats: b.filter((_, i) => i % n === 0), time, chords: song(names, n * 0.3) });
    assert.deepEqual(c.map((x) => x.chords.join()), names, time); assert.ok(Math.abs(c[1].at - n * 0.3) < 1e-6);
  }
});
test('nomes de acordes com parênteses e diminutos ficam inteiros', () => {
  const l = limpar([{ start: 0, end: 20, chord: 'G' }, { start: 20, end: 22, chord: 'Gdim' }, { start: 22, end: 30, chord: 'Bm7(b5)' }, { start: 30, end: 34, chord: 'A7M(9)' }, { start: 34, end: 36, chord: '(D)' }]);
  assert.deepEqual(l.map((c) => c.chord), ['G', 'Gdim', 'Bm7(b5)', 'A7M(9)', 'D']);
});
test('silêncio no meio não vira letra, e muitas voltas não se perdem', () => {
  const bars = (l) => l.map((c) => ({ at: 0, chords: [c] })), four = ['Em', 'C', 'G', 'D'], t = cifraDoTake(bars([...four, '', '', '', '', ...four]), 'x'), base = (cifra) => montarBase({ bpm: 120, compasso: '4/4', cifra }, { instrumento: 'baixo' }).compassos;
  assert.match(t, /\| N\.C\. \| \(4x\)/); assert.equal(base(t), 12); assert.equal(hasWords(t), false); assert.equal(toLyrics(t), ''); assert.match(toText(t), /^\| N\.C\. \| \(4x\)$/m);
  for (const n of [17, 45, 120]) assert.equal(base(cifraDoTake(bars(Array.from({ length: n * 2 }, (_, i) => ['Em', 'C'][i % 2])), 'x')), n * 2);
  assert.equal(base('[G] [D] [Em] [C]\n(2x)'), 8); assert.equal(base('| C | C |\n\n(2x)\n| D |'), 5); assert.equal(base('| C |\n| D | (3x)'), 4);
});

/* ---------- no app ---------- */
const PORT = 4396, O = `http://localhost:${PORT}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-acordes-'));
let proc, db, cookie = '', out = '', farol, rua;
async function api(method, url, body) {
  const r = await fetch(`${O}/api${url}`, { method, headers: { origin: O, cookie, 'x-band': '1', ...(method === 'GET' ? {} : { 'content-type': 'application/json' }) }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
  const k = r.headers.get('set-cookie'); if (k) cookie = k.split(';')[0];
  const j = await r.json(); if (r.status !== 200) throw Object.assign(new Error(`${method} ${url}: ${r.status} ${j.error}`), { status: r.status }); return j;
}
const add = (sql, ...p) => Number(db.prepare(sql).run(...p).lastInsertRowid), one = (sql, ...p) => db.prepare(sql).get(...p);
const until = async (f, what) => { for (let i = 0; i < 150; i++) { const x = await f(); if (x) return x; await new Promise((r) => setTimeout(r, 100)); } assert.fail(`${what} não aconteceu\n${out}`); };
function take(date, songId, len = 120, start = 10) {
  const r = add("INSERT INTO rehearsals (band_id, title, date, duration, status) VALUES (1, 'Ensaio', ?, 200, 'preparando')", date), d = path.join(dir, 'ensaios', String(r));
  fs.mkdirSync(d, { recursive: true }); fs.copyFileSync(path.join(dir, 'som.wav'), path.join(d, 'leve.mp4'));
  db.prepare("UPDATE rehearsals SET proxy = ?, status = 'pronto' WHERE id = ?").run(`ensaios/${r}/leve.mp4`, r);
  return add('INSERT INTO segments (rehearsal_id, song_id, start, end) VALUES (?, ?, ?, ?)', r, songId, start, start + len);
}
test.before(async () => {
  spawnSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=220:duration=200:sample_rate=8000', path.join(dir, 'som.wav')]);
  proc = spawn(process.execPath, ['server/index.js'], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, PORT, BM_DATA: dir, BM_VIGIA: 0, BM_ACORDES: 150, BM_GOOGLE_API: 'http://127.0.0.1:9', BM_GOOGLE_TOKEN: 'http://127.0.0.1:9/token', BM_MUSICA: path.join(import.meta.dirname, 'fake-musica.js'), BM_OUVIR: path.join(import.meta.dirname, 'fake-ouvir.js') } });
  proc.stdout.on('data', (d) => { out += d; }); proc.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !await fetch(O).then(() => 1, () => 0); i++) await new Promise((r) => setTimeout(r, 100));
  await api('POST', '/setup', { band: 'Banda', name: 'Ana', login: 'ana', pass: 'senha-teste', instruments: ['guitarra'] });
  db = new DatabaseSync(path.join(dir, 'band.db'));
  db.exec("PRAGMA busy_timeout = 5000; UPDATE bands SET google_refresh = 'x', drive_root = 'raiz'; INSERT INTO settings (key, value) VALUES ('google_id', 'a'), ('google_secret', 'b')");
  farol = add("INSERT INTO songs (band_id, title, artist, bpm) VALUES (1, 'Farol', 'Os Exemplos', '62')"); rua = add("INSERT INTO songs (band_id, title, chords) VALUES (1, 'Rua', '[C]Escrita à mão')");
});
test.after(() => { proc.kill(); db.close(); });

test('a música ganha sozinha uma base ligada ao vídeo e uma cifra de rascunho', async () => {
  const a = take('2026-10-01', farol), mat = await until(() => one("SELECT * FROM materials WHERE song_id = ? AND source = 'Tirada do ensaio'", farol), 'a base');
  assert.equal(mat.auto, 1); assert.ok(fs.existsSync(path.join(dir, mat.file)));
  const points = JSON.parse(mat.sync)[`take:${a}`]; assert.equal(points.length, 59); assert.deepEqual(points.slice(0, 2).map((p) => p.ms), [0, 2000]); // do começo do take, não do ensaio
  const s = await api('GET', `/segments/${a}`);
  assert.equal(s.base, mat.id); assert.equal(s.sound.bpm.bpm, 120); assert.equal(s.sound.ref, 124); assert.equal(s.sound.key, 'Em'); assert.deepEqual(s.sound.chords.slice(0, 2), [{ start: 10, chord: 'Em' }, { start: 12, chord: 'C' }]); assert.equal(s.analysis, undefined);
  const song = await api('GET', `/songs/${farol}`);
  assert.equal(song.chords_draft, true); assert.match(song.chords, /^\{c: Como a banda tocou em 01\/10\/2026\}\n\| Em \| C \| G \| D \| \(14x\)/);
  assert.equal((await api('GET', `/folders/${farol}`)).takes[0].bpm, 120);
  const info = await api('GET', `/materials/${mat.id}/info`); assert.ok(info.sync[`take:${a}`]); assert.equal(info.takes[0].id, a);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'ensaios', String(s.rehearsal_id))).filter((f) => f.endsWith('.wav')), []);
});
test('nunca por cima do que alguém escreveu, e o que a banda apagou não volta', async () => {
  take('2026-10-02', rua); const m = await until(() => one("SELECT * FROM materials WHERE song_id = ? AND source = 'Tirada do ensaio'", rua), 'a base');
  assert.equal(one('SELECT chords FROM songs WHERE id = ?', rua).chords, '[C]Escrita à mão');
  await until(() => !one("SELECT 1 FROM jobs WHERE type = 'material' AND status = 'rodando'"), 'o envio'); await api('DELETE', `/materials/${m.id}`);
  const again = take('2026-10-03', rua); await until(async () => (await api('GET', `/segments/${again}`)).sound, 'ouvir o segundo take'); await new Promise((r) => setTimeout(r, 400));
  assert.equal(one('SELECT COUNT(*) AS n FROM materials WHERE song_id = ? AND hidden = 0', rua).n, 0); assert.equal((await api('GET', `/segments/${again}`)).base, null);
  const { base } = await api('POST', `/segments/${again}/chords`); assert.equal((await api('GET', `/segments/${again}`)).base, base); // pedida, volta
});
test('o take era de outra música: o que foi tirado dele sai da errada e vai para a certa', async () => {
  const x = add("INSERT INTO songs (band_id, title) VALUES (1, 'Errada')"), y = add("INSERT INTO songs (band_id, title) VALUES (1, 'Certa')"), g = take('2026-10-04', x);
  const m = await until(() => one('SELECT * FROM materials WHERE song_id = ?', x), 'a base'); await until(() => one("SELECT 1 FROM songs WHERE id = ? AND chords != ''", x), 'a cifra');
  await api('PATCH', `/segments/${g}`, { song_id: y });
  assert.equal(one('SELECT COUNT(*) AS n FROM materials WHERE song_id = ?', x).n, 0); assert.equal(one('SELECT chords FROM songs WHERE id = ?', x).chords, ''); assert.ok(!fs.existsSync(path.join(dir, m.file)));
  await until(() => one('SELECT 1 FROM materials WHERE song_id = ?', y), 'a base na música certa');
});
test('take sem acordes não trava a fila: outro da mesma música serve', async () => {
  const s = add("INSERT INTO songs (band_id, title, duration) VALUES (1, 'Difícil', 99)"), bad = take('2026-10-05', s, 99), good = take('2026-10-06', s, 130);
  const m = await until(() => one('SELECT * FROM materials WHERE song_id = ?', s), 'a base pelo segundo take'); assert.ok(JSON.parse(m.sync)[`take:${good}`]);
  await assert.rejects(api('POST', `/segments/${bad}/chords`), /Não deu para entender/);
  assert.deepEqual((await api('GET', `/segments/${bad}`)).sound.chords, []);
});
test('aumentar o trecho pede para ouvir de novo; encolher, não', async () => {
  const g = take('2026-10-07', farol); await until(async () => (await api('GET', `/segments/${g}`)).sound, 'ouvir');
  await api('PATCH', `/segments/${g}`, { start: 20 }); const s = await api('GET', `/segments/${g}`); assert.equal(s.sound.chords[0].start, 20);
  await api('PATCH', `/segments/${g}`, { start: 5 }); assert.equal(one('SELECT analysis FROM segments WHERE id = ?', g).analysis, '');
  await until(async () => (await api('GET', `/segments/${g}`)).sound, 'ouvir de novo');
});
const song_ = (title) => add('INSERT INTO songs (band_id, title) VALUES (1, ?)', title), baseIn = (id) => one("SELECT * FROM materials WHERE song_id = ? AND source = 'Tirada do ensaio' AND hidden = 0", id), fresh = (id) => one('SELECT * FROM materials WHERE id = ?', id);
test('base com recado ou sincronia acertada à mão não se perde quando o take muda de música', async () => {
  const x = song_('De antes'), y = song_('De depois'), g = take('2026-10-08', x), m = await until(() => baseIn(x), 'a base');
  await api('POST', `/materials/${m.id}/notes`, { bar: 3, text: 'Segura aqui' });
  await api('PATCH', `/segments/${g}`, { song_id: null }); assert.equal(fresh(m.id).hidden, 0); assert.equal(fresh(m.id).song_id, x); assert.equal(one('SELECT chords FROM songs WHERE id = ?', x).chords, '');
  await api('PATCH', `/segments/${g}`, { song_id: y }); assert.equal(fresh(m.id).song_id, y); assert.equal(fresh(m.id).hidden, 0); assert.equal((await api('GET', `/materials/${m.id}/notes`)).length, 1); assert.equal((await api('GET', `/segments/${g}`)).base, m.id);
  await api('PUT', `/materials/${m.id}/sync`, { key: `take:${g}`, points: [{ bar: 0, occ: 0, pos: 0, ms: 777 }] });
  await api('POST', `/segments/${g}/chords`); assert.equal(JSON.parse(fresh(m.id).sync)[`take:${g}`][0].ms, 777); // refazer não passa por cima
  await api('PATCH', `/segments/${g}`, { song_id: null }); await api('PATCH', `/segments/${g}`, { start: 12 }); await api('PATCH', `/segments/${g}`, { song_id: y }); assert.equal(JSON.parse(fresh(m.id).sync)[`take:${g}`][0].ms, -1223); // o início mudou enquanto estava sem nome
  await api('DELETE', `/segments/${g}`); const left = fresh(m.id); assert.equal(left.hidden, 0); assert.equal(left.take_id, null); assert.equal(left.sync, '{}');
});
test('tablatura da banda sincronizada com um take não é confundida com a que o app tirou dele', async () => {
  const x = song_('Com duas'), y = song_('Outra'), a = take('2026-10-09', x), m = await until(() => baseIn(x), 'a base'), b = take('2026-10-10', x);
  await api('PUT', `/materials/${m.id}/sync`, { key: `take:${b}`, points: [{ bar: 0, occ: 0, pos: 0, ms: 5 }] });
  await api('PATCH', `/segments/${b}`, { song_id: y }); assert.equal(fresh(m.id).song_id, x); assert.equal(fresh(m.id).take_id, a);
});
test('apagar o take leva a base e a cifra que vieram dele, e outro take toma o lugar', async () => {
  const x = song_('Apagada'), a = take('2026-10-11', x), m = await until(() => baseIn(x), 'a base'); await until(() => one("SELECT 1 FROM songs WHERE id = ? AND chords != ''", x), 'a cifra');
  await api('DELETE', `/rehearsals/${one('SELECT rehearsal_id AS r FROM segments WHERE id = ?', a).r}`); assert.equal(fresh(m.id), undefined); assert.equal(one('SELECT chords FROM songs WHERE id = ?', x).chords, '');
  const b = take('2026-10-12', x); assert.equal((await until(() => baseIn(x), 'a base nova')).take_id, b);
});
test('dividir, encolher e esticar refazem a base no mesmo lugar', async () => {
  const x = song_('Emendada'), g = take('2026-10-13', x), m = await until(() => baseIn(x), 'a base'), points = () => JSON.parse(fresh(m.id).sync)[`take:${g}`].length; assert.equal(points(), 59);
  const { id: second } = await api('POST', `/segments/${g}/split`, { at: 70 }); assert.ok(points() < 31); assert.match(one('SELECT chords FROM songs WHERE id = ?', x).chords, /\(7x\)/); assert.ok(one('SELECT analysis FROM segments WHERE id = ?', second).analysis);
  await api('POST', `/segments/${g}/join`); await until(() => points() === 59 && one('SELECT analysis FROM segments WHERE id = ?', g).analysis, 'a base do trecho inteiro'); assert.equal(baseIn(x).id, m.id);
});
test('trocar o nome da música não joga fora os acordes do ensaio', async () => {
  const x = song_('Nome erado'); take('2026-10-14', x); await until(() => baseIn(x), 'a base'); const { chords } = await until(() => one("SELECT chords FROM songs WHERE id = ? AND chords != ''", x), 'a cifra');
  await api('PATCH', `/songs/${x}`, { title: 'Outro nome' }); const s = await api('GET', `/songs/${x}`); assert.equal(s.chords, chords); assert.equal(s.chords_draft, true); assert.equal(s.chords_take, true);
});
test('falha ao ouvir não condena o take nem queima os outros', async () => {
  const x = song_('Com defeito'), g = take('2026-10-15', x, 98);
  await until(() => one("SELECT 1 FROM jobs WHERE type = 'acordes' AND ref = ? AND status = 'erro'", g), 'a falha'); const y = song_('Seguinte'); take('2026-10-16', y);
  await until(() => baseIn(y), 'a base da outra, depois da pausa'); fs.writeFileSync(path.join(dir, 'consertado'), ''); await api('POST', `/segments/${g}/chords`); await until(() => baseIn(x), 'a base depois do conserto');
});
test('dividir no lugar errado e desfazer devolve a base e a cifra', async () => {
  const x = song_('Dividida errado'), g = take('2026-10-17', x); await until(() => baseIn(x), 'a base');
  await api('POST', `/segments/${g}/split`, { at: 20 }); assert.equal(baseIn(x), undefined); await api('POST', `/segments/${g}/join`);
  await until(() => baseIn(x) && one("SELECT 1 FROM songs WHERE id = ? AND chords != ''", x), 'a base de volta');
});
test('a cifra de ensaio que a banda apagou não volta nem trocando o nome da música', async () => {
  const x = song_('Farool'), g = take('2026-10-18', x); await until(() => one("SELECT 1 FROM songs WHERE id = ? AND chords != ''", x), 'a cifra');
  await api('PATCH', `/songs/${x}`, { chords: '' }); await api('PATCH', `/songs/${x}`, { title: 'Faroleiro' }); await api('PATCH', `/segments/${g}`, { end: 110 }); assert.equal(one('SELECT chords FROM songs WHERE id = ?', x).chords, '');
});
test('sai o take da cifra e fica a do outro; a sincronia com outro take sobrevive a uma música errada', async () => {
  const x = song_('Dois takes'), y = song_('Engano'), a = take('2026-10-19', x), m = await until(() => baseIn(x), 'a base'), b = take('2026-10-20', x); await until(async () => (await api('GET', `/segments/${b}`)).sound, 'ouvir');
  await api('POST', `/segments/${b}/chords`); assert.match(one('SELECT chords FROM songs WHERE id = ?', x).chords, /20\/10\/2026/); await api('DELETE', `/segments/${b}`); assert.match(one('SELECT chords FROM songs WHERE id = ?', x).chords, /19\/10\/2026/);
  const c = take('2026-10-21', x); await api('PUT', `/materials/${m.id}/sync`, { key: `take:${c}`, points: [{ bar: 0, occ: 0, pos: 0, ms: 9 }] });
  await api('PATCH', `/segments/${a}`, { song_id: y }); assert.notEqual(one('SELECT chords FROM songs WHERE id = ?', y).chords, ''); await api('PATCH', `/segments/${a}`, { song_id: x }); assert.equal(fresh(m.id).song_id, x); assert.equal(JSON.parse(fresh(m.id).sync)[`take:${c}`][0].ms, 9);
});
test('um take esperando o Drive voltar não segura os outros', async () => {
  const x = song_('Só no Drive'), g = take('2026-10-22', x); db.prepare("UPDATE rehearsals SET proxy = '', drive_id = 'longe' WHERE id = (SELECT rehearsal_id FROM segments WHERE id = ?)").run(g);
  if (!baseIn(x)) { db.prepare("DELETE FROM jobs WHERE type = 'acordes' AND ref = ?").run(g); add("INSERT INTO jobs (type, ref, status, after) VALUES ('acordes', ?, 'fila', ?)", g, Date.now() + 300_000); }
  const y = song_('No servidor'); take('2026-10-23', y); await until(() => baseIn(y), 'a base do take local');
});
test('com a fila de vídeos cheia, as músicas sem base ainda têm a sua vez', async () => {
  const job = add("INSERT INTO jobs (type, ref, status) VALUES ('escutar', 999999, 'rodando')"), x = song_('No meio da fila'); take('2026-10-24', x);
  await until(() => baseIn(x), 'a base com a fila cheia'); db.prepare('DELETE FROM jobs WHERE id = ?').run(job);
});
