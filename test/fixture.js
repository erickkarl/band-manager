// Ensaio sintético com tempos conhecidos: conversa, afinação e três músicas.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { FFMPEG } from '../server/media.js';

export const SONGS = [[25, 115], [150, 260], [275, 355]]; // segundos; a 2ª tem uma parte calma, a 3ª começa 15 s depois
export const TOTAL = 380;
const R = 16000;

export function makeWav(file) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff) - 1;
  const n = TOTAL * R, pcm = new Int16Array(n);
  const inSong = (t) => SONGS.findIndex(([a, b]) => t >= a && t < b);
  for (let i = 0; i < n; i++) {
    const t = i / R, s = inSong(t);
    let v = rnd() * 0.003; // chiado da sala
    if (s >= 0) {
      const u = t - SONGS[s][0], beat = u % 0.5, root = [110, 82.4, 98][s] * [1, 1.335, 1.5, 1.19][Math.floor(u / 2) % 4];
      const calm = s === 1 && u > 50 && u < 62 ? 0.3 : 1;
      const guitar = [1, 1.5, 2, 2.52].reduce((x, k) => x + Math.sin(2 * Math.PI * root * k * t), 0) * 0.07;
      const kick = Math.sin(2 * Math.PI * 55 * beat) * Math.exp(-beat * 18) * 0.5;
      const hat = rnd() * Math.exp(-(u % 0.25) * 40) * 0.12;
      v += calm * (guitar + (calm < 1 ? 0 : kick + hat));
    } else {
      const last = SONGS.findLast(([, b]) => t >= b);
      if (last && t - last[1] < 2) v += Math.sin(2 * Math.PI * 110 * t) * 0.15 * Math.exp(-(t - last[1]) * 2.5); // acorde final soando
      const talk = Math.sin(t * 1.3) + Math.sin(t * 0.47) > -0.4 && t % 40 > 6;
      if (talk) { // sílabas com pausas
        const syl = Math.max(0, Math.sin(2 * Math.PI * 3.1 * t)) * (Math.sin(t * 2.1) > -0.5 ? 1 : 0);
        v += syl * (Math.sin(2 * Math.PI * 170 * t) + 0.5 * Math.sin(2 * Math.PI * 510 * t)) * 0.13;
      }
      if (t > 128 && t < 140 && t % 3 < 1.4) v += Math.sin(2 * Math.PI * 146.8 * t) * 0.2 * Math.exp(-(t % 3) * 2); // afinando
    }
    pcm[i] = Math.max(-1, Math.min(1, v)) * 32767;
  }
  const h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(36 + n * 2, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(R, 24); h.writeUInt32LE(R * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(n * 2, 40);
  fs.writeFileSync(file, Buffer.concat([h, Buffer.from(pcm.buffer)]));
}

export function makeVideo(wav, out, codec = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p']) {
  const r = spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `testsrc2=s=1280x720:r=24:d=${TOTAL}`, '-i', wav, ...codec, '-c:a', 'aac', '-shortest', out]);
  if (r.status) throw new Error(r.stderr.toString());
}
