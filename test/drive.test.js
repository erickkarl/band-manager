// Baixar e enviar quando algo dá errado neste computador.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fakeGoogle } from './fake-google.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-')), video = path.join(dir, 'v.mp4');
fs.writeFileSync(video, crypto.randomBytes(3_000_000));
const google = await fakeGoogle(video);
Object.assign(process.env, { BM_DATA: path.join(dir, 'data'), BM_GOOGLE_API: google.base, BM_GOOGLE_TOKEN: `${google.base}/token` });
const { db, run, get, all, setSetting } = await import('../server/db.js'), { driveOf } = await import('../server/drive.js');
setSetting('google_id', 'x'); setSetting('google_secret', 'segredo');
run("INSERT INTO bands (id, name, google_refresh, drive_root) VALUES (1, 'B', 'ref', 'banda1')");
const d = driveOf(1);
test.after(() => { google.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('disco que não aceita gravar vira erro claro, sem derrubar o servidor nem insistir', async () => {
  const dest = path.join(dir, 'a.mp4'); fs.mkdirSync(`${dest}.part`);
  await assert.rejects(d.download('video1', dest), /Não consegui gravar/);
  fs.rmdirSync(`${dest}.part`);
  await d.download('video1', dest);
  assert.ok(fs.readFileSync(dest).equals(fs.readFileSync(video)));
});
test('um envio que terminou sem ser anotado não vira arquivo repetido', async () => {
  const send = (ref, data) => d.upload({ data: Buffer.from(data), name: 'n.txt', mime: 'text/plain', parent: 'banda1', ref });
  const a = await send('texto:1', 'um'), b = await send('texto:1', 'dois'), c = await send('texto:2', 'outro');
  assert.equal(a.id, b.id); assert.notEqual(a.id, c.id);
  assert.equal(google.files.get(a.id).data.toString(), 'dois');
});
test('um endereço IPv6 conta pela rede, não pelo aparelho', async () => {
  const { network } = await import('../server/contas.js');
  assert.equal(network('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2'); assert.equal(network('2001:0db8:1:2::9'), '2001:db8:1:2'); assert.equal(network('2001:db8::1'), '2001:db8:0:0');
  assert.equal(network('203.0.113.7'), '203.0.113.7'); assert.equal(network('::ffff:203.0.113.7'), '::ffff:203.0.113.7');
});
test('nenhum número é usado de novo', () => {
  for (const t of all("SELECT sql FROM sqlite_schema WHERE type = 'table' AND sql LIKE '%id INTEGER PRIMARY KEY%'")) assert.match(t.sql, /PRIMARY KEY AUTOINCREMENT/);
  const a = run("INSERT INTO songs (band_id, title) VALUES (1, 'a')").lastInsertRowid; run('DELETE FROM songs WHERE id = ?', a);
  assert.ok(run("INSERT INTO songs (band_id, title) VALUES (1, 'b')").lastInsertRowid > a);
  assert.equal(get('PRAGMA foreign_keys').foreign_keys, 1);
});
