// Do que o app ouviu em um take (batidas e acordes) para o que um músico lê: compassos, cifra e andamento. Funções puras.
import { isChord, pitch } from '../public/cifra.js';

/** Batidas por compasso. Em 6/8 cada batida ouvida é uma colcheia. */
export const perBar = (time) => { const t = String(time || '').replace(/\s/g, ''), n = Number(/^(\d+)\/4$/.exec(t)?.[1]); return t === '6/8' ? 6 : n >= 2 && n <= 7 ? n : 4; };
const median = (l) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

/** O baixo do acorde e as variantes raras são quase sempre ruído da sala: fica o acorde mais simples que a banda repete. */
export function limpar(chords) {
  const list = (chords || []).map((c) => ({ start: c.start, end: c.end, chord: isChord(c.chord || '') ? c.chord.replace(/^\((.*)\)$/, '$1').replace(/\/[A-G][#b]?$/, '') : '' })).filter((c) => c.end > c.start);
  const family = (n) => { const m = /^([A-G][#b]?)(m7\(b5\)|dim|[°º]|m(?!aj))?/.exec(n); return m ? `${pitch(m[1])}${/^[°º]$/.test(m[2] || '') ? 'dim' : m[2] || ''}` : ''; }, time = new Map();
  for (const c of list) if (c.chord) { const f = family(c.chord), t = time.get(f) || new Map(); t.set(c.chord, (t.get(c.chord) || 0) + c.end - c.start); time.set(f, t); }
  const out = [];
  for (const c of list) {
    let name = c.chord;
    if (name) { const t = [...time.get(family(name))].sort((a, b) => b[1] - a[1]), all = t.reduce((a, [, s]) => a + s, 0); if ((time.get(family(name)).get(name) || 0) < all * 0.3) name = t[0][0]; }
    if (out.at(-1)?.chord === name) out.at(-1).end = c.end; else out.push({ ...c, chord: name });
  }
  return out;
}

/**
 * Onde cada compasso começa. Segue os tempos fortes ouvidos, mas prefere compassos do mesmo tamanho: um erro do detector
 * não desloca o resto da música. -> índices em `beats`, o último é o fim do último compasso.
 */
export function inicios(beats, downbeats, n = 4) {
  const N = beats.length; if (N < n + 1) return [];
  const gap = median(beats.slice(1).map((b, i) => b - beats[i])) || 0.5, strong = new Uint8Array(N);
  for (const d of downbeats || []) { let k = 0; for (let i = 1; i < N; i++) if (Math.abs(beats[i] - d) < Math.abs(beats[k] - d)) k = i; if (Math.abs(beats[k] - d) < gap * 0.45) strong[k] = 1; }
  const best = new Array(N).fill(-Infinity), from = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    if (i < n + 2) best[i] = strong[i] - i * 0.3; // onde começa: pular tempos do início custa pouco
    for (const len of [n, n - 1, n + 1, n + 2, n - 2]) if (len > 1 && i - len >= 0) { const s = best[i - len] + strong[i] - (len === n ? 0 : 2.5); if (s > best[i]) { best[i] = s; from[i] = i - len; } }
  }
  let end = N - 1; for (let i = N - 1; i >= Math.max(0, N - n); i--) if (best[i] > best[end]) end = i;
  const out = []; for (let i = end; i >= 0; i = from[i]) out.unshift(i);
  return out;
}

/** -> [{ at, chords: ['Am'] ou ['C', 'G'] }]: no máximo uma troca, no meio do compasso. '' é silêncio. */
export function compassos({ beats = [], downbeats = [], chords = [], time = '' }) {
  const n = perBar(time), cut = inicios(beats, downbeats, n), clean = limpar(chords);
  const most = (a, b) => { const t = new Map(); for (const c of clean) { const s = Math.min(b, c.end) - Math.max(a, c.start); if (s > 0) t.set(c.chord, (t.get(c.chord) || 0) + s); } return [...t].sort((x, y) => y[1] - x[1])[0]?.[0] || ''; };
  return cut.slice(0, -1).map((i, k) => {
    const a = beats[i], b = beats[cut[k + 1]], mid = n % 2 || cut[k + 1] - i < 4 ? null : beats[i + ((cut[k + 1] - i) >> 1)];
    const parts = mid ? [most(a, mid), most(mid, b)] : [most(a, b)];
    return { at: a, chords: parts[0] === parts[1] ? [parts[0]] : parts };
  });
}

const NADA = 'N.C.', bar = (b, wrap) => b.chords.map((c) => (c ? wrap(c) : NADA)).join(' '), same = (a, b) => a.chords.join() === b.chords.join();
/** Sequência para montar a base: todos os compassos, um por um. */
export const sequencia = (bars) => bars.map((b) => bar(b, (c) => c)).join(' | ');
/** Cifra só de acordes, quatro compassos por linha; o que se repete vira "(4x)". */
export function cifraDoTake(bars, title) {
  const out = []; let loose = [];
  const line = (l) => `| ${l.map((b) => bar(b, (c) => c)).join(' | ')} |`, flush = () => { for (let i = 0; i < loose.length; i += 4) out.push(line(loose.slice(i, i + 4))); loose = []; };
  while (bars.length && bars[0].chords.every((c) => !c)) bars = bars.slice(1);
  while (bars.length && bars.at(-1).chords.every((c) => !c)) bars = bars.slice(0, -1);
  for (let i = 0; i < bars.length;) {
    let pick = null;
    for (const p of [1, 2, 4]) { let r = 1; while (i + (r + 1) * p <= bars.length && bars.slice(i, i + p).every((b, k) => same(b, bars[i + r * p + k]))) r++; if (r > 1 && r * p >= 4 && (!pick || r * p > pick.r * pick.p)) pick = { p, r }; }
    if (pick && (loose.length % 4 === 0 || pick.p * pick.r >= 8)) {
      flush();
      for (let r = pick.r; r > 0; r -= 16) out.push(`${line(bars.slice(i, i + pick.p))}${r > 1 ? ` (${Math.min(16, r)}x)` : ''}`); // quem lê a cifra aceita até 16 voltas por vez
      i += pick.p * pick.r;
    } else loose.push(bars[i++]);
  }
  flush();
  return out.length ? `{c: ${title}}\n${out.join('\n')}` : '';
}

/** Andamento do take: o geral, o do começo e o do fim. `null` sem batidas que bastem. */
export function andamento(beats = []) {
  const gaps = beats.slice(1).map((b, i) => b - beats[i]), mid = median(gaps);
  if (gaps.length < 24 || !mid) return null;
  // só os trechos em que o pulso é firme: uma batida perdida dobra o intervalo e não é a banda que desacelerou
  const bpm = (l) => { const ok = l.filter((g) => Math.abs(g / mid - 1) < 0.25); return ok.length < 8 ? null : Math.round(600 * ok.length / ok.reduce((a, g) => a + g, 0)) / 10; }, third = Math.floor(gaps.length / 3);
  return { bpm: bpm(gaps), start: bpm(gaps.slice(0, third)), end: bpm(gaps.slice(-third)) };
}
/** O BPM da ficha na mesma contagem do ouvido (71 e 142 são o mesmo andamento). `null` quando não dá para comparar. */
export function mesmoPulso(ref, bpm) {
  const r = Number(String(ref ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/)?.[0]);
  if (!r || !bpm) return null;
  const x = [r / 2, r, r * 2].sort((a, b) => Math.abs(Math.log(a / bpm)) - Math.abs(Math.log(b / bpm)))[0];
  return Math.abs(x / bpm - 1) < 0.25 ? Math.round(x * 10) / 10 : null;
}
