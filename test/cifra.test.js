import test from 'node:test';
import assert from 'node:assert/strict';
test('acordes de cada parte: aceita só acordes', () => {
  assert.equal(progression('G - D/F# – Em | C 2x'), 'G D/F# Em | C 2x'); assert.equal(progression('G-D-Em'), 'G D Em'); assert.equal(progression('C- F7'), 'C- F7');
  for (const x of ['', null, 'veja o site', '| 2x', 'G D javascript:1', 'A '.repeat(60)]) assert.equal(progression(x), '');
  const rows = parseSheet(chart([{ parte: 'Verso {1}', acordes: 'Em C' }, { parte: 'Solo', acordes: '' }, { parte: 'Refrão', acordes: 'G | D' }]));
  assert.deepEqual(rows.filter((r) => r.kind === 'section').map((r) => r.text), ['Verso 1', 'Refrão']); assert.deepEqual(rows[1].parts.map((p) => p.chord), ['Em', 'C']);
});
test('uma linha gigante não trava a leitura', () => {
  const t = Date.now();
  for (const x of ['{' + ' '.repeat(60_000), 'e|' + '-'.repeat(60_000), 'A '.repeat(30_000), '[A]'.repeat(20_000), '{c:' + ' '.repeat(1900)]) parseSheet(x + '\nfim');
  assert.ok(Date.now() - t < 1000, `${Date.now() - t} ms`);
});
import { isChord, isSheet, parseSheet, toPro, toLyrics, toText, transpose, flats, keyAt, guessKey, tuned, draftSheet, frets, pitch, progression, chart, hasWords } from '../public/cifra.js';

test('reconhece acordes e não confunde com palavras', () => {
  for (const c of ['C', 'F#m7(b5)', 'Bb', 'D/F#', 'C7M', 'G6/9', 'E5+', 'C#°', 'Am7', 'Gsus4', 'A4', 'Dm7/9', 'Bm7/5-', 'Cadd9', 'E7(#9)', '(Em)']) assert.ok(isChord(c), c);
  for (const c of ['Amor', 'Deus', 'Ela', 'Cadê', 'Refrão', 'Fim', 'Bem', 'a', 'Da', 'Eu', 'Dado']) assert.ok(!isChord(c), c);
  assert.ok(isSheet('Em        G\nA rua dorme\nC    D\nE eu')); assert.ok(isSheet('[Em]A rua [G]dorme [C]cedo')); assert.ok(!isSheet('A rua dorme cedo\nE eu acordo tarde\n[Refrão]\nA'));
});
test('cifra colada vira o formato padrão, com o acorde na sílaba certa', () => {
  const src = 'Intro: Em C G D\n\n[Refrão]\nEm           G\nLiga a luz da sala\n      C       D\nQue eu já vou chegar    \n\nE|--0--2--3--|\nB|--0--------|\n';
  const pro = toPro(src);
  assert.equal(pro, '{c: Intro}\n[Em] [C] [G] [D]\n\n{c: Refrão}\n[Em]Liga a luz da [G]sala\nQue eu [C]já vou [D]chegar\n\nE|--0--2--3--|\nB|--0--------|');
  assert.equal(toPro(pro), pro); // repetir não muda nada
  assert.equal(toLyrics(src), 'Liga a luz da sala\nQue eu já vou chegar');
  assert.match(toText(pro), /Em            G\nLiga a luz da sala/);
  const long = toText('[C#m7(b5)]a [F#]b'); // acordes mais largos que a letra não se encavalam
  assert.equal(long.split('\n')[0], 'C#m7(b5) F#');
});
test('acorde depois do fim da letra não some', () => {
  assert.equal(toPro('C                    G\nCurta\nAm\nOutra'), '[C]Curta                [G]\n[Am]Outra');
});
test('troca de tom', () => {
  assert.equal(transpose('D/F#', 2), 'E/G#'); assert.equal(transpose('F#m7(b5)', -1), 'Fm7(b5)'); assert.equal(transpose('(Bb7)', 2), '(C7)');
  assert.equal(keyAt('Em', -2), 'Dm'); assert.equal(keyAt('Em', 1), 'Fm'); assert.equal(keyAt('G', 1), 'G#'.replace('G#', 'Ab')); assert.equal(flats('Em', -2), true); assert.equal(flats('C', 2), false);
  assert.equal(transpose('A', 1, flats('E', 1)), 'Bb'); assert.equal(transpose('C', 12), 'C');
  assert.equal(guessKey('[Em]a [C]b [G]c [D]d [Em]e'), 'Em'); assert.equal(guessKey('[G]a [D]b [Em]c [C]d [G]e'), 'G');
});
test('rascunho com letra sincronizada e acordes do áudio', () => {
  const chords = []; for (let t = 0, i = 0; t < 60; t += 2, i++) chords.push({ start: t, end: t + 2, chord: ['Em', 'C', 'G', 'D'][i % 4] });
  chords.push({ start: 60, end: 60.2, chord: 'F' });
  const synced = '[00:16.00] A rua dorme cedo\n[00:20.00] E eu acordo tarde\n[00:24.00] \n[00:40.00] Liga a luz da sala\n[00:44.00] Que eu já vou chegar\n[00:48.00]';
  const d = draftSheet({ synced, chords, structure: [{ parte: 'Introdução', inicio: 0 }, { parte: 'Verso', inicio: 16 }, { parte: 'Refrão', inicio: 40 }], duration: 60 });
  assert.match(d, /^\{c: Introdução\}\n\[Em\] \[C\] \[G\] \[D\] \(2x\)\n\n\{c: Verso\}\n\[Em\]A rua/);
  assert.match(d, /\{c: Refrão\}\n\[Em\]Liga a luz/); assert.ok(!d.includes('[F]'));
  assert.equal(toLyrics(d).replace(/\n+/g, '\n').replace(/\(\dx\)\n?/g, ''), 'A rua dorme cedo\nE eu acordo tarde\nLiga a luz da sala\nQue eu já vou chegar');
  assert.equal(draftSheet({ synced: '', chords }), '');
});
test('desenhos de acorde soam as notas do acorde', () => {
  const NOTES = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], '7M': [0, 4, 7, 11], 4: [0, 5, 7], 5: [0, 7], 9: [0, 2, 4, 7], 'm7(b5)': [0, 3, 6, 10] }, TUNE = [4, 9, 2, 7, 11, 4];
  for (const r of ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']) for (const [k, want] of Object.entries(NOTES)) {
    const f = frets(r + k); assert.ok(f, r + k);
    const got = [...new Set(f.map((x, i) => (x === null ? null : (TUNE[i] + x - pitch(r) + 24) % 12)).filter((x) => x !== null))];
    assert.ok(got.every((n) => want.includes(n)), `${r}${k}: ${got}`); assert.ok(got.includes(0) && (got.includes(7) || k === 'm7(b5)' || r + k === 'C7'), `${r}${k} incompleto: ${got}`);
    const used = f.filter((x) => x > 0); assert.ok(!used.length || Math.max(...used) - Math.min(...used) <= 4, `${r}${k} abre demais`);
  }
  for (const [c, bass] of [['D/F#', 6], ['G/B', 11], ['C/G', 7], ['A/C#', 1], ['C/E', 4], ['Am/G', 7]]) { const f = frets(c), i = f.findIndex((x) => x !== null); assert.equal((TUNE[i] + f[i]) % 12, bass, c); }
  assert.equal(frets('F/A'), null);
});
test('o que fica guardado para usar sem internet existe', async () => {
  const fs = await import('node:fs'), code = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  const base = new Function(`${/const BASE = [\s\S]*?;\n/.exec(code)[0]} return BASE;`)();
  for (const u of base) if (u !== '/') assert.ok(fs.existsSync(new URL(`../public${u}`, import.meta.url)), u);
  const used = fs.readdirSync(new URL('../public/', import.meta.url)).filter((f) => f.endsWith('.js') && f !== 'sw.js' && !/^(partitura|braco|editor)/.test(f)); // o visualizador fica guardado quando é aberto; o editor precisa do servidor
  for (const f of used) assert.ok(base.includes(`/${f}`), `${f} falta em sw.js`);
});

test('afinação mais baixa: quantos semitons a mão compensa', () => {
  assert.equal(tuned('E A D G B E'), 0);
  assert.equal(tuned('D A D G B E'), 0); // só a sexta corda
  assert.equal(tuned('Eb Ab Db Gb Bb Eb'), -1);
  assert.equal(tuned('D# G# C# F# A# D#'), -1);
  assert.equal(tuned('D G C F A D'), -2);
  assert.equal(tuned('C G C F A D'), -2);
  assert.equal(tuned('E A D G'), 0);
  assert.equal(tuned('D A D F# A D'), 0);
  assert.equal(tuned(''), 0);
});
test('cifra só com compassos: lê, transpõe e não vira letra', () => {
  const t = '{c: Ensaio}\n| Em | C G | N.C. | D | (4x)\n| A |';
  assert.equal(hasWords(t), false); assert.equal(hasWords('[Em]A rua dorme'), true); assert.equal(toLyrics(t), '');
  assert.equal(toText(t, 2), '[Ensaio]\n| F#m | D A | N.C. | E | (4x)\n| B |');
});
test('acordes em cima do ritmo continuam no lugar, e o risco embaixo da tablatura não vira compasso', () => {
  assert.equal(toPro('  G         D\n| / / / / | / / / / |').split('\n').length, 1); assert.match(toPro('  G         D\n| / / / / | / / / / |'), /\[G\].*\[D\]/);
  const tab = 'e|--0--2--3--5--|\nB|--0--3--0--5--|\n   |  |  |  |'; assert.equal(toPro(tab), tab); assert.equal(toText(tab), tab);
  assert.equal(toPro('G D\n(2x)').split('\n').length, 2); assert.equal(toPro('| G | D |\n| N.C. | (4x)').split('\n').length, 2);
});
test('na tela, cada compasso vira uma casa e a repetição fica onde foi escrita', async () => {
  class El { constructor(tag) { this.tag = tag; this.kids = []; this.className = ''; this.style = {}; this.dataset = {}; } append(...k) { this.kids.push(...k.flat(Infinity)); } appendChild(k) { this.kids.push(k); } setAttribute(k, v) { if (k === 'class') this.className = v; } addEventListener() {} }
  const before = { document: globalThis.document, Node: globalThis.Node };
  globalThis.Node = El; globalThis.document = { createElement: (t) => new El(t), createTextNode: (t) => String(t), addEventListener() {}, querySelector: () => new El('x'), getElementById: () => new El('x'), documentElement: new El('html'), body: new El('body') };
  try {
    const { sheetRows } = await import('../public/folha.js'), text = (x) => (x instanceof El ? x.kids.map(text).join(x.className.startsWith('casa') ? '+' : '') : String(x));
    const draw = (l) => sheetRows(l, (c) => c)[0].el.kids.filter((x) => x instanceof El).map((x) => (x.className === 'times' ? `(${text(x)})` : text(x))).join(' ');
    assert.equal(draw('| Em | C | (3x)'), 'Em C (3x)'); assert.equal(draw('G D (2x) | Em C (4x)'), 'G+D (2x) Em+C (4x)'); assert.equal(draw('| Em | C | (2x) | G | D |'), 'Em C (2x) G D');
    assert.equal(draw('| Em | | C | |'), 'Em % C %'); assert.equal(draw('| Em | C | (1) G | (2) D |'), 'Em C (1)+G (2)+D'); assert.equal(draw('| N.C. | (8x)'), '– (8x)');
  } finally { Object.assign(globalThis, before); }
});
