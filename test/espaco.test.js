// Liberar espaço sozinho: só o que já está inteiro no Drive, e primeiro o que já foi cortado.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-espaco-'));
process.env.BM_DATA = dir;
const { db, run, get, abs } = await import('../server/db.js');
const { makeRoom } = await import('../server/espaco.js');
test.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const sizes = {}; // o que o Drive de mentira diz ter
globalThis.fetch = async (url) => {
  if (String(url).includes('/token')) return Response.json({ access_token: 't', expires_in: 3600 });
  const id = /files\/([\w-]+)/.exec(url)?.[1];
  return id in sizes ? Response.json({ id, size: String(sizes[id]), trashed: false }) : Response.json({ error: { message: 'não existe' } }, { status: 404 });
};
run("INSERT INTO bands (id, name, google_refresh, drive_root) VALUES (1, 'Teste', 'r', 'raiz')");
for (const k of ['google_id', 'google_secret']) run('INSERT INTO settings (key, value) VALUES (?, ?)', k, 'x');
function rehearsal(id, { created, seg = 'pronto', drive = 10, bytes = 10 }) {
  const f = `r${id}.mp4`;
  fs.writeFileSync(abs(f), Buffer.alloc(bytes));
  const when = new Date(`${created.replace(' ', 'T')}Z`); fs.utimesSync(abs(f), when, when);
  if (drive !== null) sizes[`d${id}`] = drive;
  run("INSERT INTO rehearsals (id, band_id, title, date, source, drive_id, status, created) VALUES (?, 1, 'E', '2026-01-01', ?, ?, 'pronto', ?)", id, f, `d${id}`, created);
  run('INSERT INTO segments (rehearsal_id, start, end, status) VALUES (?, 0, 60, ?)', id, seg);
}
const left = () => [1, 2, 3, 4, 5].filter((i) => fs.existsSync(abs(`r${i}.mp4`)));
const now = new Date().toISOString().slice(0, 19).replace('T', ' ');

test('libera na ordem certa e para quando já há espaço', async () => {
  rehearsal(1, { created: '2026-01-01 10:00:00', seg: 'sugerido' }); // falta revisar, mas parado há muito tempo
  rehearsal(2, { created: '2026-02-01 10:00:00' });
  rehearsal(3, { created: '2026-03-01 10:00:00', drive: 4 }); // cópia do Drive incompleta: não pode sair
  rehearsal(4, { created: now, seg: 'sugerido' }); // chegou agora e ninguém revisou
  rehearsal(6, { created: '2026-01-15 10:00:00', seg: 'sugerido' }); fs.utimesSync(abs('r6.mp4'), new Date(), new Date()); // antigo, mas baixado de novo agora
  rehearsal(5, { created: '2026-04-01 10:00:00', drive: null }); // sumiu do Drive
  let free = 0;
  assert.equal(await makeRoom(0, () => free), 0); // desligado
  assert.equal(await makeRoom(100, () => (left().includes(2) ? 0 : 200)), 1);
  assert.deepEqual(left(), [1, 3, 4, 5]);
  assert.equal(await makeRoom(100, () => free), 1);
  assert.deepEqual(left(), [3, 4, 5]);
  assert.equal(get('SELECT source FROM rehearsals WHERE id = 1').source, '');
  run("INSERT INTO jobs (type, ref) VALUES ('escutar', 3)"); sizes.d3 = 10;
  assert.equal(await makeRoom(100, () => free), 0); // ainda há trabalho com este vídeo
  assert.deepEqual(left(), [3, 4, 5]);
  assert.ok(fs.existsSync(abs('r6.mp4')));
  fs.writeFileSync(abs('leve4.mp4'), 'x'); run("UPDATE rehearsals SET proxy = 'leve4.mp4' WHERE id = 4");
  assert.equal(await makeRoom(100, () => free), 1); // sem revisar, mas com cópia leve: continua abrindo sem o original
  assert.deepEqual(left(), [3, 5]);
});
