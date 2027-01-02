// Conta pura do afinador: de um pedaço de som para a nota. Sem tela, para poder testar.
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Afinações, da corda mais grave para a mais aguda, em números MIDI. */
export const TUNINGS = { 'Guitarra e violão': [40, 45, 50, 55, 59, 64], 'Meio tom abaixo': [39, 44, 49, 54, 58, 63], 'Drop D': [38, 45, 50, 55, 59, 64], 'Um tom abaixo': [38, 43, 48, 53, 57, 62], 'Baixo': [28, 33, 38, 43], 'Baixo de 5 cordas': [23, 28, 33, 38, 43], 'Ukulele': [67, 60, 64, 69] };
export const name = (midi) => `${NOTES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
export const toMidi = (hz, a4 = 440) => 69 + 12 * Math.log2(hz / a4);
/** Frequência fundamental (YIN). Devolve null quando é só ruído ou silêncio. */
export function pitch(buf, rate, { min = 27, max = 1200 } = {}) {
  let power = 0; for (const v of buf) power += v * v;
  if (Math.sqrt(power / buf.length) < 0.004) return null;
  const from = Math.max(2, Math.floor(rate / max)), to = Math.min(Math.floor(buf.length / 2), Math.ceil(rate / min)), size = buf.length - to, d = new Float32Array(to + 1);
  let sum = 0, found = 0;
  for (let lag = 1; lag <= to; lag++) {
    let x = 0; for (let i = 0; i < size; i++) { const y = buf[i] - buf[i + lag]; x += y * y; }
    sum += x; d[lag] = sum ? x * lag / sum : 1;
  }
  for (let lag = from; lag < to; lag++) if (d[lag] < 0.15) { while (lag + 1 < to && d[lag + 1] < d[lag]) lag++; found = lag; break; }
  if (!found) return null;
  const a = d[found - 1], b = d[found], c = d[found + 1], k = a + c - 2 * b; // vértice da parábola: fração de amostra
  return rate / (found + (k ? (a - c) / (2 * k) : 0));
}
