// A cifra na tela: acorde em cima da sílaba, tom e capotraste de cada pessoa, desenho dos acordes.
import { h } from './ui.js';
import { chart, parseSheet, transpose, flats, keyAt, guessKey, tuned, frets, hasChords, onlyChords } from './cifra.js';

const load = (id) => { try { return JSON.parse(localStorage.getItem(`bm-tom-${id}`)) || {}; } catch { return {}; } };
const wrap = (n) => ((n + 17) % 12) - 5; // -5 a +6
/** "meio tom abaixo", "1 tom acima"... */
const steps = (n) => { const s = Math.abs(n), w = Math.floor(s / 2); return `${[w && `${w} ${w > 1 ? 'tons' : 'tom'}`, s % 2 && 'meio'].filter(Boolean).join(' e ')}${w ? '' : ' tom'} ${n < 0 ? 'abaixo' : 'acima'}`; };
/** Tom e capotraste ficam guardados neste aparelho, por música. */
export function tone(song) {
  const key = song.key || guessKey(song.chords || chart(song.structure || [])), low = Math.min(0, tuned(song.tuning)), t = { shift: 0, capo: 0, ...load(song.id) }, subs = [];
  if (t.capo < 0 && t.capo !== low) t.capo = 0; // a afinação da música mudou
  const save = () => { if (t.shift || t.capo) localStorage.setItem(`bm-tom-${song.id}`, JSON.stringify(t)); else localStorage.removeItem(`bm-tom-${song.id}`); show(); subs.forEach((f) => f()); };
  const name = h('b', { class: 'num' }), b = (label, d, text) => h('button', { type: 'button', class: 'sm', 'aria-label': label, onclick: () => { t.shift = wrap(t.shift + d); save(); } }, text);
  const back = h('button', { type: 'button', class: 'sm quiet', onclick: () => { t.shift = 0; t.capo = 0; capo.value = 0; save(); } }, 'Original');
  const capo = h('select', { class: 'mini', 'aria-label': 'Capotraste', onchange: () => { t.capo = Number(capo.value); save(); } }, [0, ...(low ? [low] : []), 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n, i) => h('option', { value: n, selected: n === t.capo }, !n ? 'Sem capo' : low && i === 1 ? `Posição da mão com a afinação ${steps(low)}` : `Capo na ${n}ª casa`)));
  const show = () => { name.textContent = keyAt(key, t.shift) || (t.shift > 0 ? `+${t.shift}` : t.shift); back.hidden = !t.shift && !t.capo; };
  show();
  return { bar: h('div', { class: 'row tone' }, h('span', {}, 'Tom '), b('Meio tom abaixo', -1, '−'), name, b('Meio tom acima', 1, '+'), capo, back), chord: (c) => transpose(c, t.shift - t.capo, flats(key, t.shift - t.capo)), change: (f) => subs.push(f) };
}
const unit = (chord, text) => h('span', { class: 'u' }, h('b', {}, chord || '\u200b'), h('span', {}, text || '\u00a0'));
/** Uma linha: palavras inteiras não quebram, mesmo com acorde no meio. */
function line(l, chord) {
  if (!hasChords(l)) return [l.parts.map((p) => p.text).join('')];
  const words = [[]];
  for (const p of l.parts) {
    const bits = p.text.match(/\s*\S+\s*|\s+/g) || [''];
    bits.forEach((x, i) => { words.at(-1).push(unit(i ? '' : p.chord && chord(p.chord), x)); if (/\s$/.test(x)) words.push([]); });
  }
  return words.filter((w) => w.length).map((w) => h('span', { class: 'w' }, w));
}
/** Só acordes, com barras: cada compasso vira uma casa de tamanho igual, para acompanhar contando. */
function barsRow(l, chord) {
  const row = []; let cell = null, bars = 0, held = true; // `held`: a próxima barra não fecha compasso nenhum
  const put = (x) => { if (!cell) { cell = []; row.push(cell); bars++; } cell.push(x); };
  for (const p of l.parts) {
    if (p.chord) put(chord(p.chord));
    for (const w of p.text.trim().split(/\s+/).filter(Boolean)) {
      if (/^\|+$/.test(w)) { if (!cell && !held) { row.push(['%']); bars++; } cell = null; held = false; } // casa vazia: continua o mesmo acorde
      else if (/\d/.test(w) && /x/i.test(w)) { cell = null; held = true; row.push(`${w.replace(/[^\d]/g, '')}x`); } // a repetição fica onde foi escrita
      else put(/^n/i.test(w) ? '–' : w);
    }
  }
  if (!bars || row.every((c) => c[0] === '%' && !l.parts.some((p) => p.text.includes('%')))) return null; // só barras: o risco do ritmo embaixo de uma tablatura
  return h('p', { class: `ch bars${bars > 4 ? ' many' : ''}` }, row.map((c) => (typeof c === 'string' ? h('i', { class: 'times' }, c) : h('span', { class: 'casa' }, c.map((x) => h('b', {}, x))))));
}
export const sheetRows = (chords, chord, click) => parseSheet(chords).map((l) => {
  const el = l.kind === 'blank' ? h('p', { class: 'gap' }) : l.kind === 'section' ? h('p', { class: 'part' }, l.text) : l.kind === 'tab' ? h('p', { class: 'tabl' }, l.text) : (onlyChords(l) && l.parts.some((p) => p.text.includes('|')) && barsRow(l, chord)) || h('p', { class: !hasChords(l) ? null : l.parts.some((p) => /[\p{L}\p{N}]/u.test(p.text)) ? 'ch' : 'ch only' }, line(l, chord));
  return { ...l, el, words: l.parts?.map((p) => p.text).join('').trim() || '' };
});

/** Braço visto de frente, da corda mais grave para a mais aguda. */
function drawing(name) {
  const f = frets(name);
  if (!f) return null;
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), put = (t, a, text) => { const el = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) el.setAttribute(k, v); if (text) el.textContent = text; svg.append(el); };
  const used = f.filter((x) => x > 0), top = Math.max(...used, 0) > 4 ? Math.min(...used) : 1, X = (i) => 14 + i * 10, Y = (n) => 16 + n * 13;
  svg.setAttribute('viewBox', '0 0 76 72'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `${name}: ${f.map((x) => x ?? 'x').join(' ')}`);
  for (let i = 0; i < 6; i++) put('line', { x1: X(i), x2: X(i), y1: Y(0), y2: Y(4), class: 'g' });
  for (let i = 0; i < 5; i++) put('line', { x1: X(0), x2: X(5), y1: Y(i), y2: Y(i), class: i || top > 1 ? 'g' : 'nut' });
  if (top > 1) put('text', { x: 9, y: Y(0) + 10, class: 'fr' }, `${top}`);
  f.forEach((x, i) => (x > 0 ? put('circle', { cx: X(i), cy: Y(x - top) + 6.5, r: 4.2 }) : x === 0 ? put('circle', { cx: X(i), cy: 9, r: 2.8, class: 'open' }) : put('text', { x: X(i), y: 12, class: 'o' }, '×')));
  return h('figure', {}, h('figcaption', {}, name), svg);
}
export function drawings(chords, chord) {
  const names = [...new Set(parseSheet(chords).flatMap((l) => l.parts || []).filter((p) => p.chord).map((p) => chord(p.chord).replace(/[()]/g, (c, i, s) => (/^\(.*\)$/.test(s) ? '' : c))))];
  return names.map(drawing).filter(Boolean);
}
/** Cifra completa para a página da música. */
export function sheet(song, { shapes }) {
  const t = tone(song), body = h('div', { class: 'cifra' }), box = h('div', { class: 'shapes' });
  const draw = () => { body.replaceChildren(...sheetRows(song.chords, t.chord).map((r) => r.el)); if (shapes) box.replaceChildren(...drawings(song.chords, t.chord)); };
  t.change(draw); draw();
  return h('div', { class: 'stack' }, t.bar, shapes && box, body);
}
