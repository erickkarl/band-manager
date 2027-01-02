// Cifra em um formato só: acordes entre colchetes no meio da letra ([Em]A rua dorme [G]cedo), padrão ChordPro.
// Funções puras, usadas pela tela e pelo servidor.
const ROOT = '[A-G](?:#|b)?';
const CHORD = new RegExp(`^\\(?${ROOT}(?:maj|min|dim|aug|sus|add|m|M|[0-9]|[#b](?=[0-9])|[°ºø+\\-(),]|/(?=[0-9]))*(?:/${ROOT})?\\)?$`);
export const isChord = (s) => CHORD.test(s);
const FILLER = /^(?:\||\|\||%|-|–|\/|:|x\d+|\d+x|\(\d*x?\d*\)|N\.?C\.?)$/i;
const chordLine = (l) => { if (l.length > 2000) return false; const w = l.trim().split(/\s+/).filter(Boolean); return w.length > 0 && w.some(isChord) && w.every((x) => isChord(x) || FILLER.test(x)); };
const words = (t) => t.trim().split(/\s+/).filter(Boolean), marks = (t) => words(t).length > 0 && words(t).every((x) => FILLER.test(x)); // só barras, pausas e repetições
const ALONE = /\d|n\.?c/i, HITS = /[/%–-]/; // "(2x)" e "N.C." valem sozinhos; "/ / / /" e "%" marcam o tempo dos acordes de cima
const tabLine = (l) => /^\s*[A-Ga-g]?[#b]?\s*\|[-\dhpbrx/\\~()|\s^.*<>=tTsS]{6,}$/.test(l) && /-{2}/.test(l);
const SECTION = /^(?:intro|introdu|verso|estrofe|pr[ée]|refr|chorus|verse|bridge|ponte|solo|final|outro|coda|parte|interl|instrumental|passagem|riff)/i;

/** Sequência curta de acordes de uma parte ("G D | Em C 2x"). Devolve vazio se houver algo que não seja acorde. */
export function progression(text) {
  const w = String(text || '').replace(/\s[–—-]+\s|[–—-](?=[A-G])/g, ' ').replace(/\|/g, ' | ').trim().split(/\s+/).filter(Boolean);
  return w.length <= 40 && w.some(isChord) && w.every((x) => isChord(x) || /^(?:\||%|\(?\d{1,2}x\)?|\(?x\d{1,2}\)?)$/i.test(x)) ? w.join(' ') : '';
}
/** Mapa de acordes: uma linha por parte da música, no mesmo formato da cifra. */
export const chart = (structure) => structure.filter((x) => x.acordes).map((x) => `{c: ${x.parte.replace(/[{}]/g, '')}}\n${x.acordes}`).join('\n\n');
/** O texto traz acordes? Aceita os dois jeitos: acima da letra ou entre colchetes. */
export function isSheet(text) {
  const lines = String(text).split('\n');
  return lines.filter(chordLine).length >= 2 || [...String(text).matchAll(/\[([^\]\n]{1,14})\]/g)].filter((m) => isChord(m[1])).length >= 3;
}

const inline = (line) => {
  const parts = []; let last = 0, chord = '';
  for (const m of line.matchAll(/\[([^\]]{1,14})\]/g)) {
    if (!isChord(m[1])) continue;
    if (m.index > last || chord) parts.push({ chord, text: line.slice(last, m.index) });
    chord = m[1]; last = m.index + m[0].length;
  }
  parts.push({ chord, text: line.slice(last) });
  return parts.filter((p) => p.chord || p.text);
};
/** Acordes escritos na linha de cima: cada um cai na letra que está embaixo dele. */
function over(top, text) {
  const marks = [...top.matchAll(/\S+/g)].filter((m) => isChord(m[0])), parts = [];
  const wide = text.padEnd((marks.at(-1)?.index ?? 0) + 1);
  if (marks[0]?.index) parts.push({ chord: '', text: wide.slice(0, marks[0].index) });
  marks.forEach((m, i) => parts.push({ chord: m[0], text: wide.slice(m.index, marks[i + 1]?.index) }));
  parts.at(-1).text = parts.at(-1).text.trimEnd();
  // acorde no espaço logo antes da palavra pertence à palavra
  for (let i = 1; i < parts.length; i++) if (/^ \S/.test(parts[i].text)) { parts[i - 1].text += ' '; parts[i].text = parts[i].text.slice(1); }
  return parts.filter((p) => p.chord || p.text);
}
/** -> [{ kind: 'section'|'line'|'tab'|'blank', text?, parts?: [{ chord, text }] }] */
export function parseSheet(source) {
  const lines = String(source).replace(/\r/g, '').replace(/\t/g, '    ').split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trimEnd(), t = l.trim();
    if (!t) { if (out.length && out.at(-1).kind !== 'blank') out.push({ kind: 'blank' }); continue; }
    if (l.length > 2000) { out.push({ kind: 'line', parts: [{ chord: '', text: l }] }); continue; } // nenhuma linha de cifra é assim
    const dir = /^\{\s*(\w+)\s*(?::([^}]*))?\}$/.exec(t);
    if (dir) {
      const k = dir[1], v = dir[2]?.trim();
      if (/^(c|comment|ci|highlight)$/.test(k) && v) out.push({ kind: 'section', text: v });
      else if (/^(soc|start_of_chorus)$/.test(k)) out.push({ kind: 'section', text: v || 'Refrão' });
      else if (/^(sov|start_of_verse|sob|start_of_bridge)$/.test(k)) out.push({ kind: 'section', text: v || (/b/.test(k.slice(-6)) && /bridge|sob/.test(k) ? 'Ponte' : 'Verso') });
      continue;
    }
    const head = /^\[([^\]]+)\]\s*(.*)$/.exec(t);
    if (head && !isChord(head[1])) { out.push({ kind: 'section', text: head[1].trim() }); if (head[2]) lines.splice(i + 1, 0, head[2]); continue; }
    if (/^[^[\]]{2,40}:$/.test(t) && SECTION.test(t)) { out.push({ kind: 'section', text: t.slice(0, -1) }); continue; }
    const named = /^([^[\]:]{2,30}):\s+(.+)$/.exec(t); // "Intro: Em C G D"
    if (named && SECTION.test(named[1]) && chordLine(named[2])) { out.push({ kind: 'section', text: named[1] }); lines.splice(i + 1, 0, named[2]); continue; }
    if (tabLine(l)) { out.push({ kind: 'tab', text: l }); continue; }
    if (chordLine(l) || (marks(l) && l.includes('|') && (ALONE.test(l) || /[%/]/.test(l)) && out.at(-1)?.kind !== 'tab')) {
      const next = lines[i + 1] ?? '';
      if (chordLine(l) && next.trim() && !chordLine(next) && !(marks(next) && (l.includes('|') || (ALONE.test(next) && !HITS.test(next)))) && !tabLine(next) && !/^\s*[[{]/.test(next)) { out.push({ kind: 'line', parts: over(l, next.trimEnd()) }); i++; }
      else out.push({ kind: 'line', parts: t.split(/\s+/).map((w) => (isChord(w) ? { chord: w, text: ' ' } : { chord: '', text: `${w} ` })) });
      continue;
    }
    out.push({ kind: 'line', parts: inline(l) });
  }
  while (out.at(-1)?.kind === 'blank') out.pop();
  return out;
}
const plainLine = (l) => l.parts.map((p) => p.text).join('');
export const lineText = plainLine;
export const hasChords = (l) => l.parts?.some((p) => p.chord);
/** Linha só de acordes, barras, pausas e repetições, sem letra nenhuma. Um "(2x)" sozinho é da letra. */
export const onlyChords = (l) => Boolean(hasChords(l) || l.parts?.some((p) => /\||N\.?C\.?|%/i.test(p.text))) && l.parts.every((p) => p.text.trim().split(/\s+/).every((w) => !w || FILLER.test(w)));
/** A cifra traz a letra junto? */
export const hasWords = (source) => parseSheet(source).some((l) => l.kind === 'line' && !onlyChords(l) && plainLine(l).trim());

/** Qualquer cifra colada vira o formato padrão. */
export const toPro = (source) => parseSheet(source).map((l) => (l.kind === 'blank' ? '' : l.kind === 'section' ? `{c: ${l.text}}` : l.kind === 'tab' ? l.text : l.parts.map((p) => (p.chord ? `[${p.chord}]` : '') + p.text).join('').trimEnd())).join('\n');
/** Só a letra, sem acordes, tablaturas ou nomes de parte. */
export const toLyrics = (source) => parseSheet(source).filter((l) => l.kind === 'blank' || (l.kind === 'line' && !onlyChords(l) && plainLine(l).trim())).map((l) => (l.kind === 'blank' ? '' : plainLine(l).replace(/ {2,}/g, ' ').trim())).join('\n').replace(/\n{3,}/g, '\n\n').trim();
/** Acordes acima da letra, para ler em qualquer editor. */
export const toText = (source, shift = 0, key = '') => parseSheet(source).map((l) => {
  if (l.kind === 'blank') return '';
  if (l.kind === 'section') return `[${l.text}]`;
  if (l.kind === 'tab') return l.text;
  if (hasChords(l) && onlyChords(l) && l.parts.some((p) => p.text.includes('|'))) return l.parts.flatMap((p) => [p.chord && transpose(p.chord, shift, flats(key, shift)), p.text.trim()]).filter(Boolean).join(' ');
  let a = '', b = '';
  for (const p of l.parts) { const c = p.chord ? transpose(p.chord, shift, flats(key, shift)) : ''; if (c) { if (a.length > b.length) b = b.padEnd(a.length); a = `${a.padEnd(b.length)}${c} `; } b += p.text; }
  return [a.trimEnd(), b.trimEnd()].filter(Boolean).join('\n');
}).join('\n');

/* ---------- tom ---------- */
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
export const pitch = (n) => { const i = SHARP.indexOf(n); return i >= 0 ? i : FLAT.indexOf(n) >= 0 ? FLAT.indexOf(n) : { 'E#': 5, 'B#': 0, Cb: 11, Fb: 4 }[n]; };
const KEY = /^([A-G][#b]?)(m(?!aj)|min)?/;
/** O tom pedido se escreve com bemóis? */
export function flats(key, shift = 0) {
  const m = KEY.exec(key || '');
  if (!m) return false;
  const n = (((pitch(m[1]) + shift + (m[2] ? 3 : 0)) % 12) + 12) % 12; // relativo maior
  return [5, 10, 3, 8, 1].includes(n) || (n === 6 && /b/.test(m[1]));
}
export function transpose(chord, shift, flat = false) {
  if (!(((shift % 12) + 12) % 12)) return chord;
  const move = (n) => (flat ? FLAT : SHARP)[(((pitch(n) + shift) % 12) + 12) % 12];
  return chord.replace(/^(\(?)([A-G][#b]?)/, (_, p, n) => p + move(n)).replace(/\/([A-G][#b]?)(\)?)$/, (_, n, p) => `/${move(n)}${p}`);
}
/** Quantos semitons a guitarra ou o violão está fora da afinação comum (-1 = meio tom abaixo). Só a corda mais grave pode destoar (drop). */
export function tuned(tuning) {
  const n = String(tuning || '').trim().split(/[\s,-]+/).map((x) => (/^[A-G][#b]?$/i.test(x) ? 'C D EF G A B'.indexOf(x[0].toUpperCase()) + (x[1] === '#' ? 1 : x[1] === 'b' ? -1 : 0) : NaN));
  if (n.length !== 6 || n.some(Number.isNaN)) return 0;
  const off = n.map((x, i) => ((x - [4, 9, 2, 7, 11, 4][i] + 18) % 12) - 6);
  return off.slice(1).every((x) => x === off[1]) && Math.abs(off[1]) < 5 ? off[1] : 0;
}
export const keyAt = (key, shift) => (KEY.test(key || '') ? transpose(KEY.exec(key)[0], shift, flats(key, shift)) : '');
/** Tom de uma cifra sem tom informado: o acorde maior ou menor cuja escala explica mais acordes. */
export function guessKey(source) {
  const list = parseSheet(source).flatMap((l) => l.parts || []).map((p) => KEY.exec(p.chord.replace(/^\(/, ''))).filter(Boolean).map((m) => [pitch(m[1]), Boolean(m[2])]);
  if (list.length < 3) return '';
  const DEG = [[0, false], [2, true], [4, true], [5, false], [7, false], [9, true]];
  let best = ['', -1];
  for (let k = 0; k < 12; k++) for (const minor of [false, true]) {
    const base = minor ? (k + 3) % 12 : k, fit = list.filter(([p, m]) => DEG.some(([d, x]) => (base + d) % 12 === p && x === m)).length;
    const home = list.filter(([p, m]) => p === k && m === minor).length + (list[0][0] === k && list[0][1] === minor ? 1 : 0) + (list.at(-1)[0] === k && list.at(-1)[1] === minor ? 1.5 : 0);
    const score = fit + home * 0.5;
    if (score > best[1]) best = [([5, 10, 3, 8, 1].includes(base) ? FLAT : SHARP)[k] + (minor ? 'm' : ''), score];
  }
  return best[0];
}

/* ---------- rascunho a partir do áudio ---------- */
export const parseLrc = (synced) => String(synced || '').split('\n').map((l) => /^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/.exec(l.trim())).filter(Boolean).map((m) => ({ t: m[1] * 60 + Number(m[2]), text: m[3].trim() }));
/**
 * Junta a letra com tempo e os acordes ouvidos na gravação. A posição dentro da linha é estimada:
 * a letra com tempo só diz quando cada linha começa.
 */
export function draftSheet({ synced, chords, structure = [], duration = 0 }) {
  const lines = parseLrc(synced), heard = [];
  for (const c of [...chords].sort((a, b) => a.start - b.start)) {
    if (!isChord(c.chord) || c.end - c.start < 0.5) continue;
    if (heard.at(-1)?.chord === c.chord) heard.at(-1).end = c.end; else heard.push({ ...c });
  }
  const sung = lines.filter((l) => l.text);
  if (sung.length < 4 || heard.length < 3) return '';
  const out = [], heads = structure.filter((x) => x.parte && x.inicio !== null && x.inicio !== undefined).sort((a, b) => a.inicio - b.inicio);
  const at = (t) => heard.findLast((c) => c.start <= t + 0.15);
  const band = (from, to) => { // trecho sem voz
    const cs = heard.filter((c) => c.end > from + 0.6 && c.start < to - 0.6).map((c) => c.chord);
    for (let n = 1; n <= cs.length / 2; n++) if (cs.length % n === 0 && cs.every((c, i) => c === cs[i % n])) return `${cs.slice(0, n).map((c) => `[${c}]`).join(' ')}${cs.length > n ? ` (${cs.length / n}x)` : ''}`;
    return cs.map((c) => `[${c}]`).join(' ');
  };
  const head = (from, to, fallback) => {
    const i = heads.findIndex((x) => x.inicio >= from && x.inicio < to);
    const name = i >= 0 ? heads.splice(0, i + 1).at(-1).parte : fallback;
    if (name) { if (out.length && out.at(-1) !== '') out.push(''); out.push(`{c: ${name}}`); }
  };
  if (sung[0].t > 4) { head(-1, sung[0].t - 2, 'Introdução'); const b = band(0, sung[0].t); if (b) out.push(b); }
  let said = '';
  lines.forEach((l, i) => {
    if (!l.text) return;
    const next = lines[i + 1]?.t ?? (duration || l.t + 6), voice = Math.min(next, l.t + Math.max(1.6, l.text.length / 11)), gap = next - voice;
    const prev = lines[i - 1];
    head(l.t - 2.5, l.t + 1.5, prev && !prev.text && out.length && out.at(-1) !== '' ? '' : null);
    if (prev && !prev.text && out.length && !['', undefined].includes(out.at(-1)) && !out.at(-1).startsWith('{c:')) out.push('');
    const starts = [0, ...[...l.text.matchAll(/\s+/g)].map((m) => m.index + m[0].length)], marks = [];
    const long = gap > 7, until = long ? voice + 0.4 : next;
    const first = at(l.t);
    if (first && (first.chord !== said || out.at(-1)?.startsWith?.('{c:') || out.at(-1) === '')) marks.push([0, first.chord]);
    for (const c of heard) if (c.start > l.t + 0.15 && c.start < until - 0.15) {
      const x = (c.start - l.t) / (voice - l.t) * l.text.length;
      marks.push([x >= l.text.length ? l.text.length : starts.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a)), c.chord]);
    }
    let s = '', last = 0;
    for (const [p, c] of marks) { s += l.text.slice(last, p) + (p === l.text.length ? ' ' : '') + `[${c}]`; last = p; }
    out.push(s + l.text.slice(last));
    said = at(until - 0.2)?.chord || said;
    if (long) { const b = band(voice + 0.4, next); if (b) { head(voice - 1, next - 2.5, 'Instrumental'); out.push(b, ''); said = ''; } }
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------- desenho do acorde no braço ---------- */
const OPEN = { C: 'x32010', D: 'xx0232', E: '022100', G: '320003', A: 'x02220', Am: 'x02210', Em: '022000', Dm: 'xx0231', E7: '020100', A7: 'x02020', D7: 'xx0212', G7: '320001', C7: 'x32310', B7: 'x21202', Am7: 'x02010', Em7: '022030', Dm7: 'xx0211', C7M: 'x32000', D7M: 'xx0222', G7M: '320002', A7M: 'x02120', E4: '022200', A4: 'x02230', D4: 'xx0233', D9: 'xx0230', A9: 'x02200', 'D/F#': '200232', 'G/B': 'x20003', 'C/G': '332010', 'A/C#': 'x42220', 'C/E': '032010', 'Am/G': '3x2210', F7M: 'xx3210' };
const SHAPES = { E: { '': '022100', m: '022000', 7: '020100', m7: '020000', '7M': '021100', 4: '022200', 5: '022xxx' }, A: { '': 'x02220', m: 'x02210', 7: 'x02020', m7: 'x02010', '7M': 'x02120', 4: 'x02230', 5: 'x022xx', 9: 'x02200', 'm7(b5)': 'x0101x' } };
const SAME = { M: '', maj: '', min: 'm', maj7: '7M', M7: '7M', '7+': '7M', sus4: '4', sus: '4', sus2: '9', add9: '9', '2': '9', 'm7/5-': 'm7(b5)', 'm7b5': 'm7(b5)', 'ø': 'm7(b5)', min7: 'm7' };
/** -> [corda6..corda1] com a casa, 0 = solta e null = não toca; ou null quando o app não sabe a posição. */
export function frets(chord) {
  const m = /^\(?([A-G][#b]?)([^/]*(?:\/\d[^/]*)?)(?:\/([A-G][#b]?))?\)?$/.exec(chord);
  if (!m) return null;
  const kind = SAME[m[2]] ?? m[2], read = (s, add = 0) => [...s].map((c) => (c === 'x' ? null : Number(c) + add));
  const open = OPEN[`${m[1]}${kind}${m[3] ? `/${m[3]}` : ''}`];
  if (open) return read(open);
  if (m[3]) return null; // com baixo trocado, só as posições conferidas acima
  const p = pitch(m[1]), e = (p - 4 + 12) % 12, a = (p - 9 + 12) % 12, se = SHAPES.E[kind], sa = SHAPES.A[kind];
  if (se && (e <= a || !sa)) return read(se, e);
  return sa ? read(sa, a) : null;
}
