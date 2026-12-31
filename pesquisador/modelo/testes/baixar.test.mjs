import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { baixar } from '../baixar.mjs';

test('baixa, confere e não deixa arquivo ruim para trás', async t => {
  const corpo = Buffer.from('peso de mentira'.repeat(1000)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-peso-')); let n = 0;
  const s = http.createServer((q, r) => { assert.equal(q.headers['user-agent'], 'BandManager/0.2'); if (q.url === '/') return r.writeHead(302, { location: '/a' }).end(); if (q.url !== '/a') return r.writeHead(404).end(); n++; r.end(corpo); });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  t.after(() => { s.closeAllConnections(); s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const peso = { arquivo: 'a.gguf', url: `http://127.0.0.1:${s.address().port}/`, bytes: corpo.length, sha256: createHash('sha256').update(corpo).digest('hex') };
  await assert.rejects(baixar(dir, { ...peso, sha256: '0'.repeat(64) }), /não confere/); await assert.rejects(baixar(dir, { ...peso, bytes: 10 }), /maior/);
  await assert.rejects(baixar(dir, { ...peso, url: peso.url + 'nada' }), /404/);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal((await baixar(dir, peso)).novo, true); assert.equal((await baixar(dir, peso)).novo, false); assert.equal(n, 3);
  fs.writeFileSync(path.join(dir, 'a.gguf'), 'x'); await assert.rejects(baixar(dir, peso), /já existe/);
});
