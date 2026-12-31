import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeWav, SONGS, TOTAL } from './fixture.js';
import { readEnvelope, detectSongs, wrapTitle, probe, makeThumb, FFMPEG } from '../server/media.js';

test('acha as três músicas com erro menor que 2 s em cada borda', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-'));
  makeWav(path.join(dir, 'a.wav'));
  const levels = await readEnvelope(path.join(dir, 'a.wav'), TOTAL);
  assert.ok(Math.abs(levels.length * 0.25 - TOTAL) < 1);
  const found = detectSongs(levels);
  console.log(found, SONGS);
  assert.equal(found.length, 3);
  found.forEach((f, i) => {
    assert.ok(f.start <= SONGS[i][0] && SONGS[i][0] - f.start < 2, `início ${i}: ${f.start}`);
    const ring = SONGS[i][1] + 2; // o acorde final soa por 2 s
    assert.ok(f.end >= SONGS[i][1] && f.end - ring <= 2, `fim ${i}: ${f.end}`);
  });
  fs.rmSync(dir, { recursive: true });
});
test('nome e lugar vêm do arquivo quando ele traz; coordenadas não viram lugar', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-')), make = (name, ...tags) => { const f = path.join(dir, name); spawnSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=d=1:s=160x90', '-f', 'lavfi', '-i', 'sine=d=1', '-shortest', ...tags.flatMap((t) => ['-metadata', t]), f]); return f; };
  const a = await probe(make('a.mkv', 'title=Ensaio aberto', 'location=Estúdio da esquina')); assert.deepEqual([a.title, a.place], ['Ensaio aberto', 'Estúdio da esquina']);
  const b = await probe(make('b.mkv', 'location=+12.3456-045.6789/')); assert.deepEqual([b.title, b.place], ['', '']);
  fs.rmSync(dir, { recursive: true });
});
test('uma lista de reprodução disfarçada de vídeo não abre outros arquivos', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-')), secret = path.join(dir, 'outra.ts'), trick = path.join(dir, 'x.mp4');
  spawnSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=d=2:s=160x90', '-f', 'lavfi', '-i', 'sine=d=2', '-shortest', secret]);
  assert.ok((await probe(secret)).duration > 1);
  for (const text of [`#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\n${secret.replaceAll('\\', '/')}\n#EXT-X-ENDLIST\n`, `ffconcat version 1.0\nfile '${secret.replaceAll('\\', '/')}'\n`]) {
    fs.writeFileSync(trick, text);
    await assert.rejects(probe(trick), (e) => /Não consegui ler/.test(e.message) && !e.message.includes(dir));
  }
  fs.rmSync(dir, { recursive: true });
});
test('silêncio não vira música; som contínuo vira uma só', () => {
  assert.deepEqual(detectSongs(new Array(1000).fill(-80)), []);
  assert.equal(detectSongs(new Array(1000).fill(-20)).length, 1);
});
test('títulos longos cabem em duas linhas', () => {
  assert.deepEqual(wrapTitle('Tempo Perdido'), ['Tempo Perdido']);
  assert.equal(wrapTitle('Uma música com um nome realmente comprido demais para caber').length, 2);
});
