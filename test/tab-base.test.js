// A base feita pelos acordes: abre no alphaTab, os compassos somam e as notas são as do acorde.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { montarBase, acorde, desenho, ESTILOS } from '../public/tab-base.js';
import { texToGp } from '../server/tablatura.js';

const at = createRequire(import.meta.url)('@coderline/alphatab');
function abrir(tex) {
  const imp = new at.importer.AlphaTexImporter(); imp.initFromString(tex, new at.Settings());
  try { return imp.readScore(); } catch (e) { const c = e.cause || e; throw new Error(`${[c.lexerDiagnostics, c.parserDiagnostics, c.semanticDiagnostics].flatMap((b) => b?.items || []).map((d) => `${d.message} (${d.start?.line}:${d.start?.col})`).slice(0, 5).join('\n')}\n${tex.slice(0, 1500)}`); }
}
const mod = (n) => ((n % 12) + 12) % 12, set = (l) => [...new Set(l)].sort((a, b) => a - b), pcs = (s) => s.split(' ').map((x) => 'C C#D D#E F F#G G#A A#B '.match(/../g).map((y) => y.trim()).indexOf(x)).sort((a, b) => a - b);
/** Confere que cada voz enche o compasso e devolve as notas de cada compasso por faixa. */
function conferir(r, [num, den] = [4, 4]) {
  const s = abrir(r.tex); assert.equal(s.masterBars.length, r.compassos);
  for (const t of s.tracks) for (const st of t.staves) {
    assert.equal(st.bars.length, r.compassos, t.name);
    for (const b of st.bars) { const sum = b.voices[0].beats.reduce((a, x) => a + 3840 / x.duration * (x.dots ? 1.5 : 1), 0); assert.equal(sum, 3840 * num / den, `${t.name}, compasso ${b.index + 1}`); }
  }
  return s;
}
const notas = (t, i) => t.staves.flatMap((st) => st.bars[i].voices[0].beats.flatMap((b) => b.notes.map((n) => n.realValue)));

test('as notas de cada tipo de acorde', () => {
  const ok = (n, s) => { const a = acorde(n); assert.deepEqual(set(a.notas), pcs(s), n); assert.ok(a.certo, n); };
  ok('C', 'C E G'); ok('F#m', 'F# A C#'); ok('Bm7b5', 'B D F A'); ok('Bm7(b5)', 'B D F A'); ok('Bm7/5-', 'B D F A'); ok('Bø', 'B D F A'); ok('Cadd9', 'C D E G'); ok('C9', 'C D E G'); ok('D7/9', 'D E F# A C'); ok('G7(b9)', 'G G# B D F'); ok('E7#9', 'E G# B D G');
  ok('C7M', 'C E G B'); ok('Cmaj7', 'C E G B'); ok('C7+', 'C E G B'); ok('Cmaj9', 'C D E G B'); ok('Cm7M', 'C D# G B'); ok('Csus2', 'C D G'); ok('A4', 'A D E'); ok('Asus4', 'A D E'); ok('A7sus4', 'A D E G'); ok('A7(4)', 'A D E G'); ok('G5', 'G D'); ok('C+', 'C E G#'); ok('Caug', 'C E G#'); ok('C7(#5)', 'C E G# A#'); ok('C7+5', 'C E G# A#');
  ok('Cdim', 'C D# F#'); ok('C°', 'C D# F#'); ok('C°7', 'C D# F# A'); ok('C6', 'C E G A'); ok('C6/9', 'C D E G A'); ok('Am7/11', 'A C D E G'); ok('C7(13)', 'C E G A A#'); ok('(Em)', 'E G B'); ok('CM', 'C E G'); ok('Ebm7', 'D# F# A# C#');
  assert.equal(acorde('D/F#').baixo, 6); assert.deepEqual(set(acorde('D/F#').notas), pcs('D F# A')); assert.equal(acorde('Bm7(b5)/F').baixo, 5); assert.equal(acorde('abc'), null); assert.equal(acorde('N.C.'), null);
});
test('o desenho cabe na mão, começa no baixo certo e tem as notas do acorde, em todos os tons e em outras afinações', () => {
  const roots = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'], kinds = ['', 'm', '7', 'm7', '7M', 'm7M', 'm7b5', 'dim', '°7', 'aug', 'sus2', 'sus4', '7sus4', 'add9', 'madd9', '6', 'm6', '7/9', 'm7/9', '7(b9)', '7(#9)', '5', '7M(9)', '6/9'], STD = [40, 45, 50, 55, 59, 64];
  for (const tun of [STD, STD.map((x) => x - 1), [38, 45, 50, 55, 59, 64], [36, 43, 48, 53, 57, 62], [38, 45, 50, 55, 57, 62]]) for (const r of roots) for (const k of kinds) {
    const a = acorde(r + k), f = desenho(a, tun); assert.ok(f, `${r + k} sem posição em ${tun}`);
    const sound = f.flatMap((x, i) => (x === null ? [] : [tun[i] + x])), used = f.filter((x) => x > 0), got = set(sound.map(mod));
    assert.equal(mod(Math.min(...sound)), a.baixo, r + k); assert.ok(got.every((p) => a.notas.includes(p)) && a.precisa.every((p) => got.includes(p)), `${r + k}: ${f}`); assert.ok(!used.length || Math.max(...used) - Math.min(...used) <= 3, `${r + k}: ${f}`);
  }
  assert.deepEqual(desenho(acorde('Em')), [0, 2, 2, 0, 0, 0]); assert.deepEqual(desenho(acorde('D/F#')), [2, 0, 0, 2, 3, 2]);
  assert.deepEqual(desenho(acorde('Eb'), STD.map((x) => x - 1)), [0, 2, 2, 1, 0, 0], 'meio tom abaixo, a mão faz o desenho de E');
  for (const b of ['G/B', 'C/E', 'Am/G', 'F/A', 'Bb/D', 'E/G#', 'C/Bb', 'Gm/Bb', 'D/E', 'A/C#', 'F#m/E']) { const a = acorde(b), f = desenho(a); assert.ok(f, b); assert.equal(mod(40 + [0, 5, 10, 15, 19, 24][f.findIndex((x) => x !== null)] + f.find((x) => x !== null)), a.baixo, b); }
});
test('todo instrumento e estilo abre, os compassos somam e cada um toca as notas do acorde', () => {
  const list = ['Em', 'D/F#', 'Bm7b5', 'F#m', 'Cadd9', 'N.C.', 'Bb7M', 'G5', 'Ab', 'C#m7', 'E7#9', 'Gdim'], estrutura = [{ parte: 'Introdução "A"', inicio: null, acordes: list.join(' ') }];
  for (const [instrumento, estilos] of Object.entries(ESTILOS)) for (const [estilo] of estilos) for (const compasso of ['4/4', '3/4', '6/8', '2/4', '5/4', '7/8', '12/8', '2/2']) {
    const r = montarBase({ titulo: 'Teste \\ "x"', bpm: 120, tom: 'Em', compasso, estrutura, afinacao: 'E A D G B E' }, { instrumento, estilo }); assert.equal(r.compassos, 12);
    const s = conferir(r, compasso.split('/').map(Number)); assert.match(s.masterBars[0].section.text, /^Introdução/);
    for (const t of s.tracks) if (!t.isPercussion) list.forEach((n, i) => {
      const a = acorde(n), ns = notas(t, i), got = set(ns.map(mod)), where = `${instrumento}/${estilo} ${t.name} ${compasso} ${n}`;
      if (!a) return assert.equal(ns.length, 0, where);
      assert.ok(ns.length, where); assert.ok(got.every((p) => p === a.baixo || a.notas.includes(p)), where);
      const mao = /Viol|Guit/.test(t.name) ? (instrumento === 'banda' ? { rock: { Violão: 'batida', Guitarra: 'power' }, pop: { Violão: 'batida', Guitarra: 'parados' }, lenta: { Violão: 'dedilhado', Guitarra: 'parados' } }[estilo][t.name] : estilo) : '';
      assert.equal(mod(t.staves.at(-1).bars[i].voices[0].beats[0].notes.reduce((m, x) => Math.min(m, x.realValue), 999)), mao === 'power' ? a.tonica : a.baixo, where);
      if (['batida', 'parados'].includes(mao) || t.name === 'Teclado') assert.ok(a.precisa.every((p) => got.includes(p)), where);
      if (mao === 'power') assert.deepEqual(got, set([a.tonica, mod(a.tonica + a.quinta)]), where);
    });
  }
});
test('todos os tons: armadura, notas e arquivo Guitar Pro', () => {
  for (const r of ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'Bb', 'B']) for (const m of ['', 'm']) {
    const b = montarBase({ titulo: 'Tom', bpm: '92,5', tom: r + m, compasso: '4/4', estrutura: [{ parte: 'A', inicio: 0, acordes: `${r + m} | ${r + m} ${r}7` }] }, { instrumento: 'banda' }), s = conferir(b);
    assert.deepEqual(set(notas(s.tracks.find((t) => t.name === 'Teclado'), 0).map(mod)), set(acorde(r + m).notas), r + m);
    const back = at.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(texToGp(b.tex, { title: 'Tom', artist: '' })));
    assert.equal(back.tracks.length, 5); assert.ok(back.tracks.at(-1).isPercussion); assert.deepEqual(back.tracks.map((t) => notas(t, 0).length), s.tracks.map((t) => notas(t, 0).length));
    s.tracks.slice(0, 4).forEach((t, i) => assert.deepEqual(notas(back.tracks[i], 1), notas(t, 1), t.name));
  }
});
test('duração pelo horário das partes, repetição, barras e partes sem acorde', () => {
  const bars = (r) => { const s = conferir(r), b = s.tracks[0].staves[0].bars; return b.map((x) => [x.masterBar.section?.text || '', x.voices[0].beats.filter((y) => y.chordId).map((y) => y.chord.name).join(' ')]); };
  // 120 BPM em 4/4: 2 s por compasso
  const r = montarBase({ titulo: 'x', bpm: 120, compasso: '4/4', duracao: 48, estrutura: [{ parte: 'Introdução', inicio: 0, acordes: 'Em C G D' }, { parte: 'Refrão 1', inicio: 16.3, acordes: 'C | D G' }, { parte: 'Solo', inicio: 24, acordes: '' }, { parte: 'Refrão 2', inicio: 32, acordes: '' }] }, { instrumento: 'violao', estilo: 'parados' });
  assert.equal(r.compassos, 24); const b = bars(r); assert.deepEqual(b.flatMap(([n], i) => (n ? [[n, i]] : [])), [['Introdução', 0], ['Refrão 1', 8], ['Solo', 12], ['Refrão 2', 16]]);
  assert.deepEqual(b.slice(0, 5).map(([, c]) => c), ['Em', 'C', 'G', 'D', 'Em']); assert.equal(b[9][1], 'D G'); assert.equal(b[13][1], ''); assert.equal(b[17][1], 'D G');
  assert.ok(r.avisos.some((a) => /Refrão 2/.test(a)) && r.avisos.some((a) => /“Solo”.*silêncio/.test(a)) && /Não é a tablatura/.test(r.avisos[0]));
  const rep = (acordes) => bars(montarBase({ bpm: 100, estrutura: [{ parte: 'A', inicio: null, acordes }] }, { instrumento: 'violao', estilo: 'parados' })).length;
  assert.equal(rep('Em C 2x'), 4); assert.equal(rep('G D | Em C (2x)'), 4); assert.equal(rep('(Em C) x3 G'), 7); assert.equal(rep('Em | % | C'), 3);
  // Acordes demais para o tempo da parte: dividem o compasso.
  const fast = montarBase({ bpm: 120, estrutura: [{ parte: 'A', inicio: 0, acordes: 'C G Am F C G F G' }, { parte: 'B', inicio: 8, acordes: 'C' }] }, { instrumento: 'baixo', estilo: 'tonica' }); assert.equal(fast.compassos, 5); assert.ok(fast.avisos.some((a) => /2 em cada um/.test(a)));
});
test('só com a cifra; sem acordes, nada', () => {
  const r = montarBase({ cifra: '{c: Verso}\n[Em]Liga a [G]luz\n[C]da sala\n\n{c: Refrão}\nEm  D | G (2x)\n\n{c: Verso 2}\nsó letra' }, { instrumento: 'teclado' }), s = conferir(r);
  assert.equal(r.compassos, 3 + 4 + 3); assert.deepEqual(s.masterBars.filter((b) => b.section).map((b) => b.section.text), ['Verso', 'Refrão', 'Verso 2']); assert.ok(r.avisos.some((a) => /BPM não informado/.test(a)) && r.avisos.some((a) => /4\/4/.test(a)));
  assert.equal(montarBase({ estrutura: [{ parte: 'Verso', inicio: 0, acordes: '' }], cifra: 'só letra\nsem acorde', bpm: 120 }, { instrumento: 'guitarra' }), null); assert.equal(montarBase({}, {}), null); assert.equal(montarBase(), null); assert.equal(montarBase({ estrutura: [{ parte: 'A', acordes: 'N.C.' }] }, {}), null);
  const odd = montarBase({ bpm: 'x', afinacao: 'qualquer coisa', estrutura: [{ parte: 'A', acordes: 'C blá G' }] }, { instrumento: 'kazoo', estilo: '?' }); assert.equal(conferir(odd).tracks.length, 5); assert.ok(odd.avisos.some((a) => /blá/.test(a)) && odd.avisos.some((a) => /afinação/.test(a)));
  const long = montarBase({ bpm: 300, estrutura: [{ parte: 'A', inicio: 0, acordes: 'C G' }, { parte: 'B', inicio: 3000, acordes: 'C' }] }, { instrumento: 'baixo' }); assert.equal(long.compassos, 400); conferir(long);
});
test('a bateria sai com clave de bateria, sozinha e na banda', () => {
  for (const instrumento of ['bateria', 'banda']) {
    const r = new at.importer.AlphaTexImporter(); r.initFromString(montarBase({ bpm: 100, compasso: '4/4', estrutura: [{ parte: 'A', acordes: 'C G' }] }, { instrumento }).tex, new at.Settings());
    assert.ok(r.readScore().tracks.at(-1).staves[0].bars.every((b) => b.clef === at.model.Clef.Neutral), instrumento);
  }
});
