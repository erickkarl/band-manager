import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { makeWav, makeVideo, SONGS } from './fixture.js';
import { fakeGoogle } from './fake-google.js';
import { LETRA } from './fake-musica.js';
import { makeGp } from './exemplo.js';
import { probe } from '../server/media.js';

const PORT = 4399, ORIGIN = `http://localhost:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-')), queue = path.join(dir, 'fila');
let google, proc, oembed, out = '';
function client() {
  let cookie = '';
  const c = async (method, url, body, headers = {}) => {
    const r = await fetch(ORIGIN + '/api' + url, { method, redirect: 'manual', headers: { origin: ORIGIN, cookie, ...(c.band ? { 'x-band': String(c.band) } : {}), ...(method === 'GET' ? {} : { 'content-type': 'application/json' }), ...headers }, body: method === 'GET' ? undefined : body instanceof Buffer ? body : JSON.stringify(body || {}) });
    const k = r.headers.get('set-cookie'); if (k) cookie = k.split(';')[0];
    const buf = Buffer.from(await r.arrayBuffer());
    return { status: r.status, headers: r.headers, buf, json: /json/.test(r.headers.get('content-type')) ? JSON.parse(buf) : null };
  };
  c.ok = async (...a) => { const r = await c(...a); assert.equal(r.status, 200, `${a[0]} ${a[1]}: ${r.status} ${r.json?.error}`); return r.json; };
  return c;
}
const wait = async (fn, what = '', ms = 240_000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`tempo esgotado ${what}\n${out.slice(-3000)}`); await new Promise((r) => setTimeout(r, 200)); } };
const status = async (c, m, u, code, b) => { const r = await c(m, u, b); assert.equal(r.status, code, `${m} ${u} deveria dar ${code}: ${r.json?.error}`); return r; };
const admin = client(), member = client(), stranger = client(), rival = client();
const here = import.meta.dirname;
async function start() {
  proc = spawn(process.execPath, ['server/index.js'], { cwd: path.join(here, '..'), env: { ...process.env, PORT, BM_DATA: path.join(dir, 'data'), BM_GOOGLE_API: google.base, BM_GOOGLE_TOKEN: google.base + '/token', BM_PARADO: 2000, BM_VIGIA: 0, BM_LOTE: 2, BM_OUVIR: path.join(here, 'fake-ouvir.js'), BM_CORTES: path.join(here, 'fake-cortes.js'), BM_MUSICA: path.join(here, 'fake-musica.js'), BM_QUEUE: queue, BM_POLL: '200', BM_OEMBED: `http://127.0.0.1:${oembed.address().port}/` } });
  proc.stdout.on('data', (d) => { out += d; }); proc.stderr.on('data', (d) => { out += d; });
  await wait(() => fetch(ORIGIN).then(() => true, () => false), 'servidor', 15_000);
}
/** Faz o papel do Pesquisador: espera o pedido e responde. */
async function answer(type, ref, fn) {
  const d = path.join(queue, 'pedidos'), f = await wait(() => fs.existsSync(d) && fs.readdirSync(d).find((x) => x.startsWith(`${type}-${ref}-`) && x.endsWith('.json')), `pedido ${type} ${ref}`, 60_000);
  const ask = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'));
  fs.mkdirSync(path.join(queue, 'respostas'), { recursive: true });
  fs.writeFileSync(path.join(queue, 'respostas', f), typeof fn(ask) === 'string' ? fn(ask) : JSON.stringify({ id: ask.id, tipo: type, ...fn(ask) }));
  return ask;
}
const idle = () => wait(async () => { const d = await import('node:sqlite').then(({ DatabaseSync }) => new DatabaseSync(path.join(dir, 'data', 'band.db'), { readOnly: true })); const n = d.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status != 'erro' AND after < ?").get(Date.now() + 20_000).n; d.close(); return !n; }, 'fila parada');

test.before(async () => {
  makeWav(path.join(dir, 'a.wav'));
  makeVideo(path.join(dir, 'a.wav'), path.join(dir, 'ensaio.mp4'));
  google = await fakeGoogle(path.join(dir, 'ensaio.mp4'));
  oembed = http.createServer((q, r) => { r.statusCode = /inexistent/.test(q.url) ? 404 : 200; r.end('{}'); });
  await new Promise((r) => oembed.listen(0, '127.0.0.1', r));
  await start();
});
test.after(async () => { proc?.kill(); google?.close(); oembed?.close(); await new Promise((r) => setTimeout(r, 500)); fs.rmSync(dir, { recursive: true, force: true }); });

test('contas, convites e permissões', async () => {
  await status(stranger, 'GET', '/rehearsals', 401);
  await status(admin, 'POST', '/setup', 400, { band: 'Banda Teste', name: 'Ana', login: 'ana', pass: '123' });
  await admin.ok('POST', '/setup', { band: 'Banda Teste', name: 'Ana', login: 'ana', pass: 'senha-forte', instruments: ['voz', 'guitarra'] });
  await status(stranger, 'POST', '/setup', 409, { band: 'x', name: 'x', login: 'xxx', pass: '12345678' });
  const me = await admin.ok('GET', '/me');
  admin.band = member.band = me.bands[0].id;
  assert.deepEqual(me.bands[0].instruments.sort(), ['guitarra', 'voz']);
  const inv = (await admin.ok('POST', '/invites')).path.split('/').pop();
  await member.ok('POST', `/invite/${inv}`, { name: 'Beto', login: 'beto', pass: 'outra-senha', instruments: ['baixo'] });
  await status(stranger, 'POST', `/invite/${inv}`, 410, { name: 'C', login: 'ccc', pass: '12345678' });
  for (const [m, u] of [['POST', '/invites'], ['PATCH', '/band'], ['POST', '/drive/connect'], ['GET', '/google'], ['POST', '/bands']]) await status(member, m, u, 403);
  assert.equal((await admin('POST', '/invites', {}, { origin: 'https://mal.example' })).status, 403);
  assert.ok(!JSON.stringify(await admin.ok('GET', '/band')).includes('pass'));
  // o mesmo link, duas pessoas no mesmo instante: só uma entra
  const twice = (await admin.ok('POST', '/invites')).path.split('/').pop(), got = await Promise.all(['dora', 'edu'].map((login) => client()('POST', `/invite/${twice}`, { name: login, login, pass: 'senha-longa' })));
  assert.deepEqual(got.map((r) => r.status).sort(), [200, 410]);
  const extra = (await admin.ok('GET', '/band')).members.find((m) => ['dora', 'edu'].includes(m.login)); await admin.ok('DELETE', `/members/${extra.id}`);
  const undo = (await admin.ok('POST', '/invites')).path.split('/').pop(), [open] = await admin.ok('GET', '/invites');
  assert.equal(undo.startsWith(open.id), false); await status(member, 'GET', '/invites', 403);
  assert.equal((await stranger('POST', `/invite/${undo}`, { name: 'B', login: 'beto', pass: '12345678' })).status, 409); // nome de usuário repetido não gasta o convite
  assert.equal((await admin.ok('GET', '/invites')).length, 1);
  await admin.ok('DELETE', `/invites/${open.id}`); await status(stranger, 'POST', `/invite/${undo}`, 410, { name: 'F', login: 'fff', pass: '12345678' });
  // link de senha: só o mais novo vale, e nenhum sobrevive à troca
  const people = (await admin.ok('GET', '/band')).members, beto = people.find((m) => m.login === 'beto').id, link = async () => (await admin.ok('POST', `/members/${beto}/reset`)).path.split('/').pop();
  const old = await link(), fresh = await link(), again = client(); await status(stranger, 'POST', `/invite/${old}`, 410, { pass: 'roubada-123' });
  await again.ok('POST', `/invite/${fresh}`, { pass: 'outra-senha' }); await status(stranger, 'POST', `/invite/${fresh}`, 410, { pass: 'roubada-123' });
  const late = await link(); await again.ok('PATCH', '/me', { pass: 'outra-senha', newPass: 'outra-senha-2' }); await status(stranger, 'POST', `/invite/${late}`, 410, { pass: 'roubada-123' });
  await member.ok('POST', '/login', { login: 'beto', pass: 'outra-senha-2' });
  // quem deixa de administrar não volta com um convite guardado
  await admin.ok('PATCH', `/members/${beto}`, { role: 'admin' }); const kept = (await member.ok('POST', '/invites', { role: 'admin' })).path.split('/').pop();
  await admin.ok('PATCH', `/members/${beto}`, { role: 'membro' }); await status(stranger, 'POST', `/invite/${kept}`, 410, { name: 'G', login: 'ggg', pass: '12345678' });
  for (let i = 0; i < 8; i++) await status(stranger, 'POST', '/login', 401, { login: 'beto', pass: 'errada' });
  await status(stranger, 'POST', '/login', 429, { login: 'beto', pass: 'outra-senha-2' });
  for (const u of ['/..%2fserver%2findex.js', '/..%5cserver%5cindex.js', '/..%2fdata%2fband.db']) assert.equal((await fetch(ORIGIN + u)).status, 404);
});

test('sem Drive nada entra; a banda escolhe a pasta', async () => {
  for (const [u, b] of [['/songs', { title: 'X' }], ['/rehearsals/drive', { drive_id: 'video1', date: '2026-12-12' }]]) assert.match((await status(member, 'POST', u, 409, b)).json.error, /Drive/);
  await status(admin, 'PATCH', '/google', 400, { google_id: 'errado', google_secret: 'x' });
  await admin.ok('PATCH', '/google', { google_id: 'abc.apps.googleusercontent.com', google_secret: 'segredo' });
  const state = new URL((await admin.ok('POST', '/drive/connect')).url).searchParams.get('state');
  assert.match(decodeURIComponent((await admin('GET', '/drive/callback?code=x&state=falso')).headers.get('location')), /venceu/);
  assert.match((await admin('GET', `/drive/callback?code=x&state=${state}`)).headers.get('location'), /drive=ok&banda=1$/);
  assert.match((await status(member, 'POST', '/songs', 409, { title: 'X' })).json.error, /pasta/);
  await status(member, 'GET', '/drive/list?parent=root', 403);
  await status(member, 'POST', '/drive/root', 403, { id: 'banda1' });
  assert.ok((await admin.ok('GET', '/drive/list?parent=root&videos=0')).files.some((f) => f.name === 'Banda Teste' && f.folder));
  await status(admin, 'POST', '/drive/root', 502, { id: 'sologeral' });
  assert.equal((await admin.ok('POST', '/drive/root', { id: 'banda1' })).path, 'Meu Drive / Banda Teste');
  const b = await member.ok('GET', '/band');
  assert.equal(b.drive.ready, true); assert.equal(b.drive.account, ''); assert.equal(b.drive.link, 'https://drive.google.com/drive/folders/banda1');
  assert.ok(!(await admin('GET', '/google')).buf.toString().includes('segredo'));
});

test('integrante só enxerga a pasta da banda no Drive', async () => {
  assert.deepEqual((await member.ok('GET', '/drive/list')).files.map((f) => f.name), ['Gravações']);
  await status(member, 'GET', '/drive/list?parent=pessoal', 403);
  assert.equal((await member.ok('GET', '/drive/list?q=anivers')).files.length, 0);
  await status(member, 'POST', '/rehearsals/drive', 403, { drive_id: 'segredo', date: '2026-12-12' });
  assert.deepEqual((await member.ok('GET', '/rehearsals/new')).map((f) => f.id), ['video2']);
});

let song;
test('pesquisa sozinha a música, na versão original, e organiza no Drive', async () => {
  assert.equal((await member.ok('GET', '/search?q=rua')).at(0).artist, 'Os Exemplos');
  song = (await member.ok('POST', '/songs', { title: 'Rua Molhada', artist: 'Os Exemplos', key: 'Dm' })).id;
  await status(member, 'POST', '/songs', 409, { title: 'RUA MOLHADA (ao vivo)', artist: 'os exemplos' });
  const ask = await answer('pesquisar', song, () => ({
    referencia: { key: 'Em', time: '4/4', tuning: 'E A D G B E', bpm: 500 },
    estrutura: [{ parte: 'Introdução', inicio: 0, nota: 'Só guitarra' }, { parte: 'Refrão', inicio: 26, acordes: 'Em - C | G D/F# 2x' }, { parte: 'Final', inicio: 90, acordes: 'baixe em example.com' }],
    guias: [{ instrument: 'baixo', tuning: 'E A D G', difficulty: 9, resumo: 'Linha em semínimas.', dicas: ['Entre com o bumbo'], fontes: ['https://example.com/baixo', 'javascript:1'] }, { instrument: 'tuba', resumo: 'x' }],
    materiais: [{ kind: 'tutorial', instrument: 'baixo', title: 'Aula de baixo', url: 'https://www.youtube.com/watch?v=abcdefghijk' }, { kind: 'tutorial', instrument: 'voz', title: 'Sumiu', url: 'https://www.youtube.com/watch?v=inexistente' }, { kind: 'cifra', title: 'Local', url: 'https://127.0.0.1/x' }, { kind: 'tablatura', instrument: 'baixo', title: 'Tab baixo', url: 'https://example.com/tab-baixo', verificado: false }],
    fontes: [{ name: 'Exemplo', url: 'https://example.com' }], duvidas: ['O tom varia no final.'],
  }));
  assert.deepEqual(ask.instrumentos.sort(), ['baixo', 'guitarra', 'voz']); assert.equal(ask.tem.letra, true);
  assert.ok(!JSON.stringify(ask).includes('Banda Teste') && !JSON.stringify(ask).includes('Beto')); // nada pessoal sai daqui
  const s = await wait(async () => { const x = await member.ok('GET', `/songs/${song}`); return x.research === 'pronta' && x; }, 'pesquisa');
  assert.deepEqual(s.structure.map((x) => x.acordes), ['', 'Em C | G D/F# 2x', '']);
  assert.equal(s.lyrics, LETRA); assert.equal(s.key, 'Dm'); // o que a pessoa escreveu fica
  assert.equal(s.bpm, '122'); assert.equal(s.time, '4/4'); assert.equal(s.year, '1994');
  assert.deepEqual(s.links, { deezer: 'https://www.deezer.com/track/1' });
  assert.deepEqual(s.materials.map((m) => m.title).sort(), ['Aula de baixo', 'Tab baixo', 'Tablatura de guitarra']);
  assert.equal(s.materials.find((m) => m.title === 'Tab baixo').verified, false);
  assert.equal(s.guides.length, 1); assert.equal(s.guides[0].difficulty, null); assert.deepEqual(s.guides[0].fontes, ['https://example.com/baixo']);
  await idle();
  const t = google.tree('banda1');
  assert.deepEqual(Object.keys(t['Músicas']), ['Rua Molhada']);
  assert.deepEqual(Object.keys(t['Músicas']['Rua Molhada']).sort(), ['Cifras e letras', 'Ficha - Rua Molhada', 'Outros', 'Partituras', 'Tablaturas', 'Tutoriais', 'Vídeos', 'Áudios'].sort());
  assert.deepEqual(Object.keys(t['Músicas']['Rua Molhada'].Tablaturas), ['Links - Rua Molhada']);
  assert.match(google.find('Ficha - Rua Molhada')[0].data.toString(), /Dm[\s\S]*Introdução[\s\S]*Linha em semínimas[\s\S]*A rua dorme cedo/);
});

let rid, segs;
test('importa do Drive, mesmo com a conexão caindo, separa e reconhece as músicas', async () => {
  rid = (await admin.ok('POST', '/rehearsals/drive', { drive_id: 'video1', date: '2026-12-12', title: 'Ensaio geral', location: 'Garagem' })).id;
  await status(member, 'POST', '/rehearsals/drive', 403, { drive_id: 'video1', date: '2026-12-12' });
  const ask = await answer('identificar', rid, (a) => ({ resultados: [{ trecho: a.trechos[0].trecho, title: 'Farol', artist: 'Os Exemplos', song_id: null, confianca: 0.9, prova: 'refrão', fonte: 'https://example.com/farol' }, { trecho: 999999, title: 'Intrusa', confianca: 1 }] }));
  assert.equal(ask.trechos.length, 1);
  const r = await wait(async () => { const x = await member.ok('GET', `/rehearsals/${rid}`); assert.notEqual(x.status, 'erro', x.error); return x.status === 'pronto' && x.segments.filter((s) => s.song_id).length === 2 && x; }, 'reconhecimento');
  assert.equal(google.log.drops, 1);
  assert.equal(r.segments.length, SONGS.length);
  assert.ok(fs.readdirSync(path.join(dir, 'data'), { recursive: true }).some((f) => f.endsWith('perfil.json'))); // decidiu ouvindo, não só pelo volume
  segs = r.segments;
  assert.equal(segs[0].song_id, song); // pela letra do repertório, sem perguntar
  assert.equal(segs[1].guess.title, 'Farol');
  assert.equal(segs[2].song_id, null); assert.match(segs[2].check_note, /Sem voz/);
  const list = await member.ok('GET', '/songs');
  assert.deepEqual(list.map((s) => s.title), ['Farol', 'Rua Molhada']);
  assert.match(r.lineup, /Ana \(voz e guitarra\), Beto \(baixo\)|Ana \(guitarra e voz\), Beto \(baixo\)/);
  assert.equal((await member.ok('POST', `/segments/${segs[1].id}/accept`)).id, segs[1].song_id);
  await answer('pesquisar', segs[1].song_id, () => 'isto não é JSON');
  await wait(async () => (await member.ok('GET', `/songs/${segs[1].song_id}`)).research === 'erro', 'resposta ruim');
  const v = await member('GET', `/rehearsals/${rid}/video`, null, { range: 'bytes=100-199' });
  assert.equal(v.status, 206); assert.equal(v.buf.length, 100);
});

test('corta, cria thumbnail e descrição na pasta da música', async () => {
  await status(member, 'POST', `/rehearsals/${rid}/cut`, 400, { ids: [segs[2].id] }); // sem nome
  await member.ok('PATCH', `/songs/${song}`, { title: 'Céu: "Azul" 100%', artist: "D'Ávila", key: 'Em', bpm: '120', lyrics: 'Letra nossa' });
  await member.ok('PATCH', `/segments/${segs[0].id}`, { start: 25.5, end: 40.5 });
  await member.ok('PATCH', `/segments/${segs[1].id}`, { song_id: song, start: 150, end: 160 });
  await status(member, 'PATCH', `/segments/${segs[1].id}`, 400, { start: 170 });
  await member.ok('POST', `/rehearsals/${rid}/cut`, { ids: [segs[0].id, segs[1].id] });
  const r = await wait(async () => { const x = await member.ok('GET', `/rehearsals/${rid}`); const bad = x.segments.find((s) => s.status === 'erro'); assert.ok(!bad, bad?.error); return x.segments.slice(0, 2).every((s) => s.status === 'pronto') && x; }, 'corte');
  assert.equal(r.segments[1].take, 2);
  const clip = await member('GET', `/segments/${segs[0].id}/clip`), f = path.join(dir, 'clip.mp4');
  fs.writeFileSync(f, clip.buf);
  const p = await probe(f);
  assert.ok(Math.abs(p.duration - 15) < 0.15, `duração ${p.duration}`);
  assert.ok((await member('GET', `/segments/${segs[0].id}/thumb`)).buf.length > 10_000);
  await answer('pesquisar', song, () => ({ referencia: {} })); // mudou de música: pesquisa refeita
  await idle();
  const t = google.tree('banda1'), own = t['Músicas']['Céu Azul 100%'];
  assert.ok(own, Object.keys(t['Músicas'])); assert.ok(!t['Músicas']['Rua Molhada']); // a pasta foi renomeada, não duplicada
  const n = 'Céu Azul 100% - 2026-12-12';
  assert.deepEqual(own['Vídeos'], Object.fromEntries([[`${n} (take 2).jpg`, 'image/jpeg'], [`${n} (take 2).mp4`, 'video/mp4'], [`${n} (take 2).txt`, 'text/plain'], [`${n}.jpg`, 'image/jpeg'], [`${n}.mp4`, 'video/mp4'], [`${n}.txt`, 'text/plain']]));
  assert.deepEqual(t.Ensaios['2026-12-12 - Ensaio geral'], { [n]: `-> ${n}.mp4`, [`${n} (take 2)`]: `-> ${n} (take 2).mp4`, 'Ensaio completo - 2026-12-12': '-> ensaio 12-12.mp4' });
  assert.match(google.find(`${n}.mp4`)[0].description, /Céu: "Azul" 100% — D'Ávila\nEnsaio de 12\/12\/2026 · Garagem\nTake 1 · Duração 0:15\nTom: Em · 120 BPM\nInstrumentos: Ana/);
  assert.ok(google.find(`${n}.mp4`)[0].data.equals(clip.buf));
  assert.equal(google.log.cut, 1); // o envio caiu uma vez e continuou de onde o Google parou
  assert.equal((await member.ok('GET', `/songs/${song}`)).lyrics, 'Letra nossa'); // a letra da banda sobrevive à nova pesquisa
});

test('cortar de novo atualiza o mesmo arquivo', async () => {
  const n = google.files.size;
  await member.ok('PATCH', `/segments/${segs[0].id}`, { end: 35.5 });
  assert.equal((await member.ok('GET', `/rehearsals/${rid}`)).segments[0].status, 'alterado');
  await member.ok('POST', `/rehearsals/${rid}/cut`, { ids: [segs[0].id] });
  await wait(async () => (await member.ok('GET', `/rehearsals/${rid}`)).segments[0].status === 'pronto', 'recorte');
  assert.equal(google.files.size, n);
  await member.ok('POST', `/rehearsals/${rid}/suggest`);
  const s = (await member.ok('GET', `/rehearsals/${rid}`)).segments;
  assert.equal(s.length, 3); assert.equal(s[0].id, segs[0].id); assert.equal(s[0].end, 35.5); // o editado fica
});

test('observações no vídeo, visíveis para a banda', async () => {
  const id = (await member.ok('POST', `/rehearsals/${rid}/comments`, { at: 30.2, text: 'Baixo entrou atrasado', instrument: 'baixo' })).id;
  await status(member, 'POST', `/rehearsals/${rid}/comments`, 400, { at: 99999, text: 'x' });
  await status(member, 'POST', `/rehearsals/${rid}/comments`, 400, { at: 1, text: ' ' });
  const c = (await admin.ok('GET', `/rehearsals/${rid}/comments`))[0];
  assert.equal(c.author, 'Beto'); assert.equal(c.mine, false); assert.equal(c.seg_id, segs[0].id); assert.equal(c.at, 30.2);
  assert.equal((await admin.ok('GET', '/me')).bands[0].unread, 1);
  await status(admin, 'PATCH', `/comments/${id}`, 403, { text: 'mudei' });
  await admin.ok('PATCH', `/comments/${id}`, { done: true });
  assert.equal((await member.ok('GET', `/songs/${song}/comments`))[0].done, true);
  await admin.ok('PATCH', '/me/band', { seen: id });
  assert.equal((await admin.ok('GET', '/me')).bands[0].unread, 0);
  const take = await member.ok('GET', `/segments/${segs[0].id}`);
  assert.deepEqual([take.play.offset, take.play.to, take.comments], [25.5, 35.5, undefined]);
  // Melhor take: um por música, e muda de lugar quando outro é marcado.
  const best = async () => (await admin.ok('GET', `/songs/${song}`)).takes.filter((t) => t.best).map((t) => t.id);
  await member.ok('POST', `/segments/${segs[0].id}/best`, { best: true }); await admin.ok('POST', `/segments/${segs[1].id}/best`, { best: true });
  assert.deepEqual(await best(), [segs[1].id]); assert.equal((await member.ok('GET', `/segments/${segs[1].id}`)).best, true);
  await member.ok('POST', `/segments/${segs[1].id}/best`, { best: false }); assert.deepEqual(await best(), []);
  await status(member, 'POST', `/segments/${segs[2].id}/best`, 400, { best: true }); // ainda sem música
});

test('uma banda não vê nem altera nada da outra', async () => {
  const other = (await admin.ok('POST', '/bands', { name: 'Outra banda' })).id;
  admin.band = other;
  assert.equal((await admin.ok('GET', '/me')).bands.length, 2);
  const inv = (await admin.ok('POST', '/invites')).path.split('/').pop();
  await rival.ok('POST', `/invite/${inv}`, { name: 'Rui', login: 'rui', pass: 'senha-do-rui', instruments: ['bateria'] });
  rival.band = other;
  assert.deepEqual(await rival.ok('GET', '/songs'), []); assert.deepEqual(await rival.ok('GET', '/rehearsals'), []); assert.deepEqual((await rival.ok('GET', '/comments')).list, []);
  assert.equal((await rival.ok('GET', '/band')).drive.path, '');
  const cid = (await member.ok('GET', `/rehearsals/${rid}/comments`))[0].id, mid = (await member.ok('GET', `/songs/${song}`)).materials[0].id;
  for (const [m, u] of [['GET', `/songs/${song}`], ['PATCH', `/songs/${song}`], ['DELETE', `/songs/${song}`], ['PATCH', `/songs/${song}/ready`], ['POST', `/songs/${song}/chords`], ['POST', `/songs/${song}/chords/ok`], ['GET', `/materials/${mid}/info`], ['POST', `/segments/${segs[0].id}/best`], ['GET', `/rehearsals/${rid}`], ['GET', `/rehearsals/${rid}/video`], ['GET', `/rehearsals/${rid}/comments`], ['POST', `/rehearsals/${rid}/comments`], ['POST', `/rehearsals/${rid}/cut`], ['GET', `/segments/${segs[0].id}/clip`], ['GET', `/segments/${segs[0].id}`], ['PATCH', `/segments/${segs[0].id}`], ['DELETE', `/comments/${cid}`], ['PATCH', `/materials/${mid}`], ['DELETE', `/materials/${mid}`]]) await status(rival, m, u, 404);
  rival.band = member.band;
  for (const u of ['/songs', '/rehearsals', '/band', '/comments', '/setlists', '/drive/list']) await status(rival, 'GET', u, 403);
  rival.band = other; admin.band = member.band;
  await status(member, 'POST', `/rehearsals/${rid}/segments`, 400, { start: 5, end: 5 });
});

test('materiais, análise do áudio e listas de show', async () => {
  await status(member, 'POST', `/songs/${song}/links`, 400, { url: 'javascript:alert(1)', kind: 'cifra' });
  await member.ok('POST', `/songs/${song}/links`, { url: 'https://example.com/minha', kind: 'cifra' });
  const up = (n, k, b) => member.ok('POST', `/songs/${song}/files?kind=${k}&name=${encodeURIComponent(n)}`, b, { 'content-type': 'application/octet-stream' });
  const html = (await up('voz.html', 'partitura', Buffer.from('<script>1</script>'))).id, audio = (await up('original.wav', 'audio', fs.readFileSync(path.join(dir, 'a.wav')).subarray(0, 200_000))).id;
  assert.match((await member('GET', `/materials/${html}`)).headers.get('content-disposition'), /^attachment/); // HTML nunca abre dentro do site
  const m = await wait(async () => (await member.ok('GET', `/songs/${song}`)).materials.find((x) => x.id === audio && x.analysis), 'análise');
  assert.deepEqual(m.stems, ['voz', 'bateria', 'baixo']);
  assert.equal((await member('GET', `/materials/${audio}/stems/voz`)).status, 200);
  await status(member, 'GET', `/materials/${audio}/stems/fora`, 404);
  // Rascunho de tablatura: só para quem toca na banda, em Guitar Pro, e nunca por cima do que alguém conferiu.
  const S = () => member.ok('GET', `/songs/${song}`), drafts = (s) => s.materials.filter((x) => x.source === 'Rascunho automático'), quiet = () => wait(async () => { const s = await S(); return !s.materials.some((x) => x.job) && s; }, 'tablatura');
  let d = drafts(await quiet());
  assert.deepEqual(d.map((x) => [x.kind, x.instrument, x.ext, x.verified, x.auto]), [['tablatura', 'baixo', 'gp', false, true]]);
  assert.match(d[0].note, /confira.*Oitavas/); assert.equal((await member('GET', `/materials/${d[0].id}`)).buf?.subarray(0, 2).toString() ?? 'PK', 'PK');
  assert.ok(google.find('Céu Azul 100% (baixo).gp').length);
  await member.ok('POST', `/materials/${audio}/analyze`, { write: true }); assert.equal(drafts(await quiet()).length, 1); assert.equal(drafts(await S())[0].id, d[0].id);
  await member.ok('PATCH', `/materials/${d[0].id}`, { verified: true }); await member.ok('DELETE', `/materials/${d[0].id}`);
  await member.ok('POST', `/materials/${audio}/analyze`, { write: true }); assert.equal(drafts(await quiet()).length, 0);
  await wait(() => google.find('voz.html').length && google.find('original.wav').length, 'materiais no Drive');
  const l = (await member.ok('POST', '/setlists', { name: 'Show', date: '2027-01-09' })).id;
  await member.ok('PATCH', `/setlists/${l}`, { items: [{ song_id: song, note: 'começa a guitarra' }, { title: 'Intervalo' }, { song_id: segs[1].song_id }] });
  assert.deepEqual((await admin.ok('GET', `/setlists/${l}`)).items.map((i) => i.title), ['Céu: "Azul" 100%', 'Intervalo', 'Farol']);
  await status(rival, 'GET', `/setlists/${l}`, 404);
  await status(member, 'PATCH', `/setlists/${l}`, 404, { items: [{ song_id: 99999 }] });
});

test('o que a banda conferiu fica, e uma música nova não herda nada da apagada', async () => {
  await status(member, 'POST', `/songs/${song}/links`, 400, { url: 'https://example.com/x', kind: 'constructor' });
  const id = (await member.ok('POST', '/songs', { title: 'Pais e Filhs', artist: 'Falha' })).id, S = () => member.ok('GET', `/songs/${id}`);
  const link = { kind: 'tablatura', title: 'Achada', url: 'https://example.com/achada' }, other = { kind: 'cifra', title: 'Outra', url: 'https://example.com/outra' };
  // resposta lida enquanto ainda está sendo escrita
  await answer('pesquisar', id, (a) => JSON.stringify({ id: a.id, tipo: 'pesquisar', materiais: [link, other] }).slice(0, 40));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await S()).research, 'aprofundando');
  await answer('pesquisar', id, () => ({ materiais: [link, other] }));
  const s = await wait(async () => { const x = await S(); return x.research === 'pronta' && x; }, 'materiais');
  const m = s.materials.find((x) => x.title === 'Achada'); assert.equal(m.auto, true);
  await member.ok('PATCH', `/materials/${m.id}`, { title: 'A que a banda usa', note: 'capo 2' });
  await member.ok('PATCH', `/songs/${id}`, { title: 'Pais e Filhos' });
  assert.deepEqual((await S()).materials.filter((x) => x.title !== 'Tablatura de guitarra').map((x) => [x.title, x.auto]), [['A que a banda usa', false]]);
  await idle();
  const folders = google.find('Pais e Filhos').length; assert.equal(folders, 1);
  await admin.ok('DELETE', `/songs/${id}`);
  const n = (await member.ok('POST', '/songs', { title: 'Falha Nova' })).id; assert.ok(n > id); await idle();
  assert.equal(google.find('Pais e Filhos').length, 1); assert.equal(google.find('Falha Nova').length, 1);
  await admin.ok('DELETE', `/songs/${n}`);
});

test('várias músicas de uma vez, sem repetir', async () => {
  await status(member, 'POST', '/songs/bulk', 400, { items: [] }); await status(member, 'POST', '/songs/bulk', 400, { items: [{ title: 'Boa' }, { title: ' ' }] });
  const r = await member.ok('POST', '/songs/bulk', { status: 'ensaiando', items: [{ title: 'Falha Um', artist: 'A' }, { title: 'falha um', artist: 'a' }, { title: 'Falha Dois' }, { title: 'Farol' }] });
  assert.deepEqual(r, { added: 2, had: ['falha um', 'Farol'] });
  assert.deepEqual((await member.ok('GET', '/songs')).filter((s) => s.title.startsWith('Falha ')).map((s) => [s.title, s.status]), [['Falha Dois', 'ensaiando'], ['Falha Um', 'ensaiando']]);
});

test('cifra: rascunho pelo áudio, formato único e respeito ao que a banda escreveu', async () => {
  const song = (await member.ok('POST', '/songs', { title: 'Rua Molhada', artist: 'Os Exemplos' })).id, S = () => member.ok('GET', `/songs/${song}`);
  await wait(async () => (await S()).synced, 'letra');
  assert.equal((await S()).chords, ''); await status(member, 'POST', `/songs/${song}/chords`, 400);
  await member.ok('POST', `/songs/${song}/files?kind=audio&name=original.wav`, fs.readFileSync(path.join(dir, 'a.wav')).subarray(0, 200_000), { 'content-type': 'application/octet-stream' });
  let s = await wait(async () => { const x = await S(); return x.chords && x; }, 'rascunho');
  assert.equal(s.chords_draft, true); assert.match(s.chords, /\[Em\]|\[C\]/); assert.match(s.chords, /muro/);
  await wait(() => google.find('Cifra - Rua Molhada.txt').length, 'cifra no Drive');
  await member.ok('POST', `/songs/${song}/chords/ok`);
  assert.equal((await S()).chords_draft, false);
  await member.ok('PATCH', `/songs/${song}`, { chords: '[Refrão]\nAm           F\nLiga a luz da sala' });
  s = await S(); assert.equal(s.chords, '{c: Refrão}\n[Am]Liga a luz da [F]sala'); assert.equal(s.lyrics.includes('A rua dorme cedo'), true);
  const audio = s.materials.find((m) => m.kind === 'audio' && m.file).id;
  await member.ok('POST', `/materials/${audio}/analyze`);
  await wait(async () => (await S()).materials.find((m) => m.id === audio && m.job?.type !== 'analisar'), 'nova análise');
  assert.equal((await S()).chords, s.chords); // a cifra da banda não muda
  await status(member, 'POST', `/songs/${song}/chords`, 409);
  await member.ok('PATCH', `/songs/${song}`, { chords: '' });
  assert.equal((await S()).can_draft, true);
  await member.ok('POST', `/songs/${song}/chords`); assert.equal((await S()).chords_draft, true);
  // cifra colada no campo da letra vira letra e cifra
  const n = (await member.ok('POST', '/songs', { title: 'Só Cifra', artist: 'Falha', lyrics: 'G        D\nUma linha\nEm       C\nOutra linha\nG' })).id, x = await member.ok('GET', `/songs/${n}`);
  assert.deepEqual([x.lyrics, x.chords, x.key], ['Uma linha\nOutra linha', '[G]Uma linha[D]\n[Em]Outra lin[C]ha\n[G]', 'G']);
  assert.equal((await member.ok('GET', '/songs')).find((y) => y.id === n).has_chords, 1);
});

test('partitura que toca, preparo de cada um e agenda', async () => {
  const raw = makeGp(), gp = (await member.ok('POST', `/songs/${song}/files?kind=tablatura&name=completa.gp`, raw, { 'content-type': 'application/octet-stream' })).id;
  const i = await member.ok('GET', `/materials/${gp}/info`);
  assert.deepEqual([i.ext, i.kind, i.song.id, i.mine, i.auto], ['gp', 'tablatura', song, ['baixo'], false]);
  assert.ok((await member('GET', `/materials/${gp}`)).buf.equals(raw));
  const legal = await fetch(ORIGIN + '/privacidade.html'); // o Google exige esta página, aberta a quem não tem conta
  assert.equal(legal.status, 200);
  assert.match(await legal.text(), /Google Drive/);
  const page = await fetch(ORIGIN + '/partitura.html');
  assert.equal(page.status, 200); assert.match(page.headers.get('content-security-policy'), /style-src 'self' 'unsafe-inline'/);
  assert.ok(!/unsafe-inline/.test((await fetch(ORIGIN + '/')).headers.get('content-security-policy')));
  assert.equal((await fetch(ORIGIN + '/alphatab/alphaTab.min.js')).status, 200);
  for (const u of ['/alphatab/..%2f..%2f..%2f..%2fpackage.json', '/alphatab/..%5c..%5c..%5cpackage.json', '/alphatab/']) assert.equal((await fetch(ORIGIN + u)).status, 404, u);

  await status(member, 'PATCH', `/songs/${song}/ready`, 400, { level: 3 });
  await member.ok('PATCH', `/songs/${song}/ready`, { level: 1 }); await member.ok('PATCH', `/songs/${song}/ready`, { level: 2 });
  assert.deepEqual((await admin.ok('GET', `/songs/${song}`)).ready.map((r) => [r.name, r.level, Boolean(r.me)]).filter((r) => r[1] !== null), [['Beto', 2, false]]);
  assert.equal((await member.ok('GET', '/songs')).find((s) => s.id === song).mine, 2);
  await status(member, 'POST', '/setlists', 400, { name: 'X', kind: 'festa' });
  const l = (await member.ok('POST', '/setlists', { name: 'Quinta', kind: 'ensaio', date: '2027-01-07' })).id;
  await member.ok('PATCH', `/setlists/${l}`, { items: [{ song_id: song }] });
  const d = await admin.ok('GET', `/setlists/${l}`);
  assert.deepEqual([d.kind, d.items[0].ready, d.members, d.items[0].mine], ['ensaio', 1, 2, null]);
});

test('dividir, juntar e não deixar uma música entrar na outra', async () => {
  const get = async () => (await member.ok('GET', `/rehearsals/${rid}`)).segments, base = await get();
  await status(member, 'PATCH', `/segments/${segs[0].id}`, 409, { end: base[1].start + 5 }); // invade a vizinha
  await status(member, 'POST', `/rehearsals/${rid}/segments`, 409, { start: base[1].start + 1, end: base[1].start + 4 });
  const gap = Math.ceil(base[2].end) + 1, id = (await member.ok('POST', `/rehearsals/${rid}/segments`, { start: gap, end: gap + 10 })).id;
  await member.ok('PATCH', `/segments/${id}`, { title: 'Emendada', notes: 'solo longo' });
  await status(member, 'POST', `/segments/${id}/split`, 400, { at: gap + 0.4 });
  const b = (await member.ok('POST', `/segments/${id}/split`, { at: gap + 6 })).id;
  let now = await get();
  assert.deepEqual(now.filter((s) => [id, b].includes(s.id)).map((s) => [s.start, s.end, s.title]), [[gap, gap + 6, 'Emendada'], [gap + 6, gap + 10, '']]);
  await member.ok('PATCH', `/segments/${b}`, { notes: 'final' });
  await member.ok('POST', `/segments/${id}/join`); now = await get();
  assert.equal(now.length, base.length + 1); assert.deepEqual([now.at(-1).id, now.at(-1).end, now.at(-1).notes], [id, gap + 10, 'solo longo\nfinal']);
  await status(member, 'POST', `/segments/${id}/join`, 400);
  await member.ok('DELETE', `/segments/${id}`);
});

test('anotar uma música cortada muda só a descrição no Drive, sem cortar de novo', async () => {
  await idle();
  const s = (await member.ok('GET', `/rehearsals/${rid}`)).segments.find((x) => x.status === 'pronto'), f = google.files.get(s.drive_link.match(/[-\w]{4,}(?=\/view)/)?.[0] || [...google.files.keys()].find((k) => s.drive_link.includes(k))), v = s.version, n = google.files.size;
  await member.ok('PATCH', `/segments/${s.id}`, { notes: 'Este ficou ótimo' }); await idle();
  const d = (await member.ok('GET', `/rehearsals/${rid}`)).segments.find((x) => x.id === s.id);
  assert.deepEqual([d.status, d.version], ['pronto', v]); assert.match(f.description, /Este ficou ótimo/); assert.equal(google.files.size, n);
});

test('responder a uma observação avisa quem escreveu', async () => {
  const root = (await member.ok('GET', `/rehearsals/${rid}/comments`)).find((c) => c.mine), post = (c, parent, text) => c.ok('POST', `/rehearsals/${rid}/comments`, { parent, text });
  const a = (await post(admin, root.id, 'Vou estudar essa entrada')).id, b = (await post(member, a, 'Boa')).id;
  const list = (await member.ok('GET', '/comments')).list, one = list.find((c) => c.id === a);
  assert.deepEqual([one.parent, one.to_me, one.at, one.instrument], [root.id, true, root.at, root.instrument]);
  assert.equal(list.find((c) => c.id === b).parent, root.id); // resposta de resposta fica na mesma conversa
  await status(member, 'POST', `/rehearsals/${rid}/comments`, 404, { parent: 99999, text: 'x' });
  await admin.ok('DELETE', `/comments/${a}`);
});

test('dados da música são conferidos e a pessoa pode desmarcar o que sabe', async () => {
  for (const x of [{ key: 'Mi menor' }, { bpm: '900' }, { time: 'valsa' }, { year: '95' }]) await status(member, 'PATCH', `/songs/${song}`, 400, x);
  await member.ok('PATCH', `/songs/${song}`, { key: 'f#m' }); assert.equal((await member.ok('GET', `/songs/${song}`)).key, 'F#m');
  await member.ok('PATCH', `/songs/${song}/ready`, { level: null });
  assert.equal((await member.ok('GET', '/songs')).find((s) => s.id === song).mine, null);
});

test('cópia diária dos dados abre e tem tudo', async () => {
  const { DatabaseSync } = await import('node:sqlite'), c = path.join(dir, 'data', 'copias'), [f, ...rest] = fs.readdirSync(c);
  assert.equal(rest.length, 0); assert.match(f, /^band-\d{4}-\d\d-\d\d\.db$/);
  const d = new DatabaseSync(path.join(c, f), { readOnly: true }); assert.equal(d.prepare('PRAGMA integrity_check').get().integrity_check, 'ok'); d.close();
});

test('trocar a pasta leva junto o que o app criou', async () => {
  await idle();
  const folder = (await admin.ok('POST', '/drive/folder', { name: 'Banda nova', parent: 'raiz' })).id, n = google.files.size;
  await admin.ok('POST', '/drive/root', { id: folder });
  assert.deepEqual(Object.keys(google.tree(folder)), ['Ensaios', 'Músicas']);
  assert.deepEqual(Object.keys(google.tree('banda1')), ['Gravações']);
  assert.equal(google.files.size, n);
});

test('continua depois de reiniciar e libera espaço sem perder o original', async () => {
  proc.kill(); await new Promise((r) => setTimeout(r, 500)); await start();
  const there = google.files.get('video1'), size = there.size;
  there.trashed = true; await status(admin, 'POST', `/rehearsals/${rid}/free`, 409); there.trashed = false; // sem cópia no Drive, não apaga
  there.size = '10'; await status(admin, 'POST', `/rehearsals/${rid}/free`, 409); there.size = size;
  assert.equal((await member.ok('GET', `/rehearsals/${rid}`)).local, true);
  await admin.ok('POST', `/rehearsals/${rid}/free`);
  assert.equal((await member.ok('GET', `/rehearsals/${rid}`)).local, false);
  await member.ok('PATCH', `/segments/${segs[2].id}`, { title: 'Final', start: 300, end: 305 });
  await member.ok('POST', `/rehearsals/${rid}/cut`, { ids: [segs[2].id] });
  await wait(async () => { const s = (await member.ok('GET', `/rehearsals/${rid}`)).segments[2]; assert.notEqual(s.status, 'erro', s.error); return s.status === 'pronto'; }, 'baixar de novo');
  await status(member, 'DELETE', `/rehearsals/${rid}`, 403);
  await admin.ok('DELETE', `/rehearsals/${rid}`);
  assert.ok(google.files.has('video1'));
});

test('quem instalou vê como o servidor está; os outros, não', async () => {
  await status(member, 'GET', '/status', 403); await status(stranger, 'GET', '/status', 401);
  assert.equal((await admin.ok('GET', '/status')).researcher.alive, false);
  fs.writeFileSync(path.join(queue, 'estado.json'), JSON.stringify({ em: Date.now(), motor: 'local', letras: true, aviso: '' }));
  const s = await admin.ok('GET', '/status');
  assert.deepEqual([s.researcher.alive, s.researcher.engine, s.researcher.lyrics, s.hears], [true, 'local', true, true]); assert.ok(s.disk.free > 0);
  fs.writeFileSync(path.join(queue, 'estado.json'), JSON.stringify({ em: Date.now() - 3600_000, motor: 'local' }));
  assert.equal((await admin.ok('GET', '/status')).researcher.alive, false);
});

test('no Drive, o app só altera o que é dele e nunca apaga', () => {
  assert.deepEqual(google.log.foreign, []); assert.equal(google.log.deletes, 0);
});
