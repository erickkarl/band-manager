import test from 'node:test';
import assert from 'node:assert/strict';
import { TUNINGS, name, toMidi, pitch } from '../public/afinacao.js';

/** Corda de mentira: fundamental fraca, harmônicos fortes, como em um microfone de celular. */
const string = (hz, rate) => Float32Array.from({ length: 4096 }, (_, i) => { const t = i / rate; return [0.25, 0.5, 0.35, 0.2, 0.1].reduce((a, g, k) => a + g * Math.sin(2 * Math.PI * hz * (k + 1) * t + k), 0) * 0.2; });
test('acha a nota de cada corda de todas as afinações, com erro menor que 3 centésimos', () => {
  for (const rate of [44100, 48000]) for (const [t, notes] of Object.entries(TUNINGS)) for (const m of notes) for (const off of [-0.3, 0, 0.2]) {
    const hz = pitch(string(440 * 2 ** ((m + off - 69) / 12), rate), rate);
    assert.ok(hz, `${t} ${name(m)} ${rate}`);
    assert.ok(Math.abs(toMidi(hz) - m - off) < 0.03, `${t} ${name(m)}${off}: ${name(Math.round(toMidi(hz)))} ${toMidi(hz) - m - off}`);
  }
});
test('silêncio e chiado não viram nota', () => {
  assert.equal(pitch(new Float32Array(4096), 48000), null);
  let s = 1; const noise = Float32Array.from({ length: 4096 }, () => ((s = (s * 16807) % 2147483647) / 1073741823 - 1) * 0.3);
  assert.equal(pitch(noise, 48000), null);
});
test('nomes das notas', () => { assert.deepEqual([40, 64, 69, 28].map(name), ['E2', 'E4', 'A4', 'E1']); });
