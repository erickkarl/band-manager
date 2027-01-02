// O vigia da pasta: vídeo que aparece no Drive vira ensaio sozinho.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { makeWav, makeVideo } from './fixture.js';
import { fakeGoogle } from './fake-google.js';
import { readFileName, fileHour, localDay } from '../server/nomes.js';

test('data e título pelo nome do arquivo', () => {
  const at = '2026-12-20T22:00:00Z', r = (n, c = at) => { const x = readFileName(n, c); return [x.title, x.date, x.sure]; };
  assert.deepEqual(r('ensaio 19-12.mp4'), ['Ensaio', '2026-12-19', true]);
  assert.deepEqual(r('Ensaio 05.12.2026 garagem.MOV'), ['Ensaio garagem', '2026-12-05', true]);
  assert.deepEqual(r('VID_20261219_203011.mp4'), ['Ensaio', '2026-12-19', true]);
  assert.deepEqual(r('20261219203011.mp4'), ['Ensaio', '2026-12-19', true]);
  assert.deepEqual(r('PXL_20261219_203011123.mp4').slice(1), [localDay('2026-12-19T20:30:11Z'), true]);
  assert.deepEqual(r('PXL_20261220_003011123.mp4').slice(1), [localDay('2026-12-20T00:30:11Z'), true], 'o Pixel escreve a hora UTC');
  assert.deepEqual(r('2026-12-19 pré-produção.mp4'), ['Pré-produção', '2026-12-19', true]);
  assert.deepEqual(r('WhatsApp Video 2026-12-19 at 20.30.11.mp4'), ['Ensaio', '2026-12-19', true]);
  assert.deepEqual(r('ensaio dia 19 de dezembro.mp4').slice(1), ['2026-12-19', true]);
  assert.deepEqual(r('ensaio 19 dez 2025.mp4'), ['Ensaio', '2025-12-19', true]);
  assert.deepEqual(r('ensaio 28-12.mp4', '2027-01-03T12:00:00Z'), ['Ensaio', '2026-12-28', true], 'virada do ano');
  assert.deepEqual(r('GX010042.MP4'), ['Ensaio', '2026-12-20', false]);
  assert.deepEqual(r('take 1-2.mp4'), ['Take 1-2', '2026-12-20', false], 'número de take não é data');
  assert.deepEqual(r('ensaio 31-02-2026.mp4').slice(1), ['2026-12-20', false], 'dia que não existe');
  assert.deepEqual(r('ensaio 25-12-2030.mp4').slice(1), ['2026-12-20', false], 'dia que não chegou');
  assert.deepEqual(r(''), ['Ensaio', '2026-12-20', false]);
});

test('hora da gravação pelo nome do arquivo', () => {
  assert.deepEqual(['20261125_215222.mp4', 'VID_20261219_203011.mp4', '20261219_203011123.mp4', 'WhatsApp Video 2026-12-19 at 20.30.11.mp4', '2026-12-19 20-30-11.mkv'].map(fileHour), ['21h52', '20h30', '20h30', '20h30', '20h30']);
  assert.deepEqual(['ensaio 19-12.mp4', 'GX010042.MP4', '20261219_993011.mp4', '', undefined].map(fileHour), ['', '', '', '', '']);
  const d = new Date('2026-12-19T20:30:11Z'); assert.equal(fileHour('PXL_20261219_203011123.mp4'), `${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`);
});

const PORT = 4393, O = `http://localhost:${PORT}`, here = import.meta.dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-vigia-'));
let google, proc, out = '', cookie = '', band = '1';
const api = async (method, url, body) => {
  const r = await fetch(`${O}/api${url}`, { method, redirect: 'manual', headers: { origin: O, cookie, 'x-band': band, ...(method !== 'GET' && { 'content-type': 'application/json' }) }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
  const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
  const t = await r.text(); if (r.status >= 400) throw new Error(`${method} ${url}: ${t}`);
  return /json/.test(r.headers.get('content-type')) ? JSON.parse(t) : null;
};
const until = async (fn, what) => { for (const t = Date.now(); Date.now() - t < 120_000;) { const v = await fn().catch(() => null); if (v) return v; await new Promise((r) => setTimeout(r, 150)); } throw new Error(`tempo esgotado: ${what}\n${out.slice(-3000)}`); };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const put = (id, name, createdTime, extra) => google.files.set(id, { id, name, mimeType: 'video/mp4', parents: ['brutos'], size: google.files.get('video2').size, createdTime, capabilities: { canDownload: true }, ...extra });

test.before(async () => {
  makeWav(path.join(dir, 'a.wav')); makeVideo(path.join(dir, 'a.wav'), path.join(dir, 'ensaio.mp4'));
  google = await fakeGoogle(path.join(dir, 'ensaio.mp4'));
  proc = spawn(process.execPath, ['server/index.js'], { cwd: path.join(here, '..'), env: { ...process.env, PORT, BM_DATA: path.join(dir, 'data'), BM_GOOGLE_API: google.base, BM_GOOGLE_TOKEN: `${google.base}/token`, BM_VIGIA: '200', BM_OUVIR: path.join(here, 'fake-ouvir.js'), BM_CORTES: path.join(here, 'fake-cortes.js'), BM_MUSICA: path.join(here, 'fake-musica.js'), BM_QUEUE: path.join(dir, 'fila') } });
  proc.stdout.on('data', (d) => { out += d; }); proc.stderr.on('data', (d) => { out += d; });
  await until(() => fetch(O), 'servidor');
  await api('POST', '/setup', { band: 'Banda Teste', name: 'Ana', login: 'ana', pass: 'senha-forte', instruments: ['voz'] });
  await api('PATCH', '/google', { google_id: 'abc.apps.googleusercontent.com', google_secret: 'segredo' });
  const s = new URL((await api('POST', '/drive/connect')).url).searchParams.get('state'); await api('GET', `/drive/callback?code=x&state=${s}`);
});
test.after(async () => { proc?.kill(); google?.close(); await pause(500); fs.rmSync(dir, { recursive: true, force: true }); });
const ready = async (n) => { const l = await api('GET', '/rehearsals'); return l.length === n && l.every((r) => r.status === 'pronto') && l; };

test('os vídeos que já estavam na pasta entram sozinhos, um por vez, com as músicas separadas', async () => {
  put('antigo', 'GX010001.MP4', '2026-11-02T22:00:00Z'); put('curto', 'afinando.mp4', '2026-12-20T22:00:00Z', { videoMediaMetadata: { durationMillis: '9000' } });
  await pause(600); assert.deepEqual(await api('GET', '/rehearsals'), [], 'sem pasta escolhida, nada entra');
  await api('POST', '/drive/root', { id: 'banda1' });
  let most = 0; const list = await until(async () => { const l = await api('GET', '/rehearsals'); most = Math.max(most, l.filter((r) => r.status !== 'pronto').length); return l.length === 2 && l.every((r) => r.status === 'pronto') && l; }, 'dois ensaios');
  assert.equal(most, 1, 'um de cada vez');
  assert.deepEqual(list.map((r) => [r.title, r.date, r.id]), [['Ensaio', '2026-12-19', 1], ['Ensaio', '2026-11-02', 2]], 'o mais novo primeiro');
  assert.ok(list.every((r) => r.total >= 2), 'as músicas foram separadas');
  const one = await until(async () => { const r = await api('GET', '/rehearsals/1'); return r.asking && r; }, 'pedido do nome das músicas');
  assert.equal(one.auto, 1); assert.equal((await api('GET', '/rehearsals/2')).auto, 2, 'sem data no nome: a tela pede para conferir');
  assert.ok(one.segments.every((s) => s.status === 'sugerido'), 'cortar e enviar continua sendo decisão da banda');
  const left = await api('GET', '/rehearsals/new'); assert.deepEqual(left.map((f) => [f.id, f.alone]), [['curto', false]], 'curto demais espera alguém decidir');
  assert.ok(!google.log.foreign.length);
});
test('corrigir a data tira o aviso; remover o ensaio não faz o vídeo voltar', async () => {
  await api('PATCH', '/rehearsals/2', { date: '2026-11-01' }); assert.equal((await api('GET', '/rehearsals/2')).auto, 1);
  await until(async () => { await api('DELETE', '/rehearsals/2'); return true; }, 'remover');
  await pause(1500); assert.equal((await api('GET', '/rehearsals')).length, 1);
  assert.ok(!(await api('GET', '/rehearsals/new?agora')).some((f) => f.id === 'antigo'));
});
test('vídeo novo entra; com o vigia desligado, espera; ao ligar, entra', async () => {
  put('novo', 'ensaio 26-12.mp4', '2026-12-26T23:00:00Z');
  assert.equal((await until(() => ready(2), 'vídeo novo'))[0].date, '2026-12-26');
  await api('PATCH', '/band', { auto_add: false }); assert.equal((await api('GET', '/me')).bands[0].auto, false);
  put('outro', 'ensaio 28-12.mp4', '2026-12-28T23:00:00Z'); await pause(1800);
  assert.equal((await api('GET', '/rehearsals')).length, 2);
  assert.deepEqual((await api('GET', '/rehearsals/new?agora')).find((f) => f.id === 'outro')?.alone, false);
  await api('PATCH', '/band', { auto_add: true }); await until(() => ready(3), 'ao ligar');
});
test('quem adiciona só escolhe o vídeo: a data vem do arquivo e nada é perguntado', async () => {
  await api('PATCH', '/band', { auto_add: false });
  put('mao1', 'ensaio 27-12.mp4', '2026-12-28T10:00:00Z'); put('mao2', 'GX010099.MP4', '2026-12-27T15:00:00Z');
  const a = await api('POST', '/rehearsals/drive', { drive_id: 'mao1' }), b = await api('POST', '/rehearsals/drive', { drive_id: 'mao2' });
  const x = await api('GET', `/rehearsals/${a.id}`), y = await api('GET', `/rehearsals/${b.id}`);
  assert.deepEqual([x.title, x.date, x.location, x.auto], ['Ensaio', '2026-12-27', '', 0]); assert.deepEqual([y.date, y.auto], ['2026-12-27', 3]);
  await until(() => ready(5), 'os dois'); await api('PATCH', `/rehearsals/${b.id}`, { date: '2026-12-26' }); assert.equal((await api('GET', `/rehearsals/${b.id}`)).auto, 0);
  for (const r of [a, b]) await api('DELETE', `/rehearsals/${r.id}`);
  await api('PATCH', '/band', { auto_add: true });
});
test('o que o app gravou no Drive não volta como vídeo novo', async () => {
  const { segments: [g] } = await api('GET', '/rehearsals/1'); await api('PATCH', `/segments/${g.id}`, { title: 'Rua Molhada' }); await api('POST', '/rehearsals/1/cut', { ids: [g.id] });
  await until(async () => (await api('GET', '/rehearsals/1')).segments.some((s) => s.status === 'pronto'), 'corte'); await pause(1500);
  assert.equal((await api('GET', '/rehearsals')).length, 3); assert.equal(google.log.deletes, 0); assert.deepEqual(google.log.foreign, []);
  // mas o que a banda põe dentro de uma pasta criada pelo app entra
  const made = [...google.files.values()].find((f) => f.name === 'Ensaios' && f.appProperties?.bandmanager); assert.ok(made);
  put('dentro', 'ensaio 18-12.mp4', '2026-12-18T22:00:00Z', { parents: [made.id] });
  await until(() => ready(4), 'vídeo posto na pasta Ensaios');
});
test('um arquivo por música no mesmo dia: uma pasta só, takes em sequência e cada um com a sua hora', async () => {
  put('m1', '20261210_215222.mp4', '2026-12-10T23:00:00Z'); put('m2', '20261210_221500.mp4', '2026-12-10T23:30:00Z');
  const two = (await until(() => ready(6), 'os dois do dia')).filter((r) => r.date === '2026-12-10');
  assert.deepEqual(two.map((r) => r.hour), ['22h15', '21h52']);
  const { id: song } = await api('POST', '/songs', { title: 'Mesma Música' }), segs = [];
  for (const r of [two[1], two[0]]) { const [g] = (await api('GET', `/rehearsals/${r.id}`)).segments; await api('PATCH', `/segments/${g.id}`, { song_id: song }); segs.push(g.id); }
  assert.deepEqual((await api('GET', '/rehearsals')).filter((r) => r.date === '2026-12-10').map((r) => r.waiting), [1, 1]);
  await assert.rejects(api('POST', '/rehearsals/cut', { date: '2026-12-09' }), /Nenhuma música/); await assert.rejects(api('POST', '/rehearsals/cut', { date: 'ontem' }), /Data inválida/);
  assert.deepEqual(await api('POST', '/rehearsals/cut', { date: '2026-12-10' }), { count: 2 }, 'corta o dia de uma vez, só o que tem nome');
  const at = async (id) => (await api('GET', `/segments/${id}`)); await until(async () => (await Promise.all(segs.map(at))).every((s) => s.status === 'pronto'), 'cortes do dia');
  assert.deepEqual((await Promise.all(segs.map(at))).map((s) => s.take), [1, 2]);
  const days = () => google.tree('banda1').Ensaios, n = 'Mesma Música - 2026-12-10';
  assert.deepEqual(Object.keys(days()).filter((k) => k.startsWith('2026-12-10')), ['2026-12-10 - Ensaio']);
  assert.deepEqual(Object.keys(days()['2026-12-10 - Ensaio']).sort(), ['Ensaio completo - 2026-12-10 21h52', 'Ensaio completo - 2026-12-10 22h15', n, `${n} (take 2)`].sort());
  // Dar nome a um deles não muda o nome da pasta dos outros.
  await api('PATCH', `/rehearsals/${two[0].id}`, { title: 'Pré-show' }); await api('POST', `/rehearsals/${two[0].id}/cut`, { ids: [segs[1]] });
  await until(async () => (await at(segs[1])).version === 2 && (await at(segs[1])).status === 'pronto', 'cortar de novo');
  assert.deepEqual(Object.keys(days()).filter((k) => k.startsWith('2026-12-10')).sort(), ['2026-12-10 - Ensaio', '2026-12-10 - Pré-show']);
});
test('pasta com mais de 200 vídeos: todos aparecem', async () => {
  const before = (await api('GET', '/rehearsals/new?agora')).length;
  for (let i = 0; i < 230; i++) put(`muitos${i}`, `trecho ${i}.mp4`, '2026-12-01T22:00:00Z', { videoMediaMetadata: { durationMillis: '9000' } });
  assert.equal((await api('GET', '/rehearsals/new?agora')).length, before + 230);
});
