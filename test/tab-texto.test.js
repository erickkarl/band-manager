// Tablatura em texto -> alphaTex -> alphaTab. Todos os exemplos foram inventados para o teste.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { lerTab, paraTex } from '../public/tab-texto.js';
import { texToGp } from '../server/tablatura.js';

const at = createRequire(import.meta.url)('@coderline/alphatab');
const abrir = (tex) => { const r = new at.importer.AlphaTexImporter(); r.initFromString(tex, new at.Settings()); return r.readScore(); };
const barras = (score) => score.tracks[0].staves[0].bars;
/** Notas como no texto: corda 1 é a mais aguda. O alphaTab conta da grave. */
const notas = (bar) => bar.voices[0].beats.flatMap((b) => b.notes.filter((n) => !n.isTieDestination).map((n) => `${n.beat.voice.bar.staff.tuning.length - n.string + 1}:${n.isDead ? 'x' : n.fret}`));
const tempos = (bar) => bar.voices[0].beats.filter((b) => b.notes.some((n) => !n.isTieDestination)).map((b) => b.playbackStart);
function confere(texto, opcoes) {
  const lida = lerTab(texto);
  assert.equal(lida.erro, '');
  assert.ok(lida.ok && lida.avisos.at(-1).includes('ritmo foi estimado'));
  const tex = paraTex(lida, opcoes), score = abrir(tex), bs = barras(score);
  assert.equal(bs.length, lida.compassos, tex);
  for (const b of bs) assert.equal(b.voices[0].beats.reduce((a, x) => a + x.playbackDuration, 0), b.masterBar.calculateDuration(), `compasso ${b.index + 1} não soma:\n${tex}`);
  assert.equal(bs.flatMap(notas).length, lida.medidas.reduce((a, m) => a + new Set(m.notas.map((n) => `${n.col}-${n.corda}`)).size, 0), 'nota perdida');
  return { lida, tex, score, bs };
}
const seis = (...l) => ['e', 'B', 'G', 'D', 'A', 'E'].map((n, i) => `${n}|${l[i] ?? l[0].replace(/[^|]/g, '-')}|`).join('\n');
const erro = (t) => { const r = lerTab(t); assert.equal(r.ok, false); return r.erro; };

test('ordem das cordas, casas e afinação comum', () => {
  const { lida, score, bs } = confere(seis('-1-------', '---2-----', '-----3---', '-------4-', '-5-------', '---6-----'), { titulo: 'Exercício "um"', bpm: 88 });
  assert.deepEqual(lida.afinacao, ['E', 'B', 'G', 'D', 'A', 'E']);
  assert.deepEqual(score.tracks[0].staves[0].tuning, [64, 59, 55, 50, 45, 40]);
  assert.deepEqual(notas(bs[0]).sort(), ['1:1', '2:2', '3:3', '4:4', '5:5', '6:6']);
  assert.deepEqual(tempos(bs[0]), [0, 960, 1920, 2880]);
  assert.deepEqual([score.title, score.tempo, score.tracks[0].name], ["Exercício 'um'", 88, 'Guitarra']);
  assert.equal(bs[0].voices[0].beats[0].notes.find((n) => n.fret === 5).realValue, 50);
});
test('números de dois dígitos e casas coladas', () => {
  const { bs } = confere(seis('-10-12-10-8-'));
  assert.deepEqual(notas(bs[0]), ['1:10', '1:12', '1:10', '1:8']);
  assert.deepEqual(tempos(bs[0]), [0, 960, 1920, 2880]);
  assert.deepEqual(notas(confere(seis('-0-57-1224-02-')).bs[0]), ['1:0', '1:5', '1:7', '1:12', '1:24', '1:0', '1:2']);
});
test('ritmo pela distância: semínimas, colcheias, semicolcheias, tercinas e síncope', () => {
  const t = (linha, o) => tempos(confere(seis(linha), o).bs[0]).map((x) => x / 240);
  assert.deepEqual(t('0---3---5---7---'), [0, 4, 8, 12]);
  assert.deepEqual(t('-0---3---5---7---'), [0, 4, 8, 12]);
  assert.deepEqual(t('-0-2-3-5-7-5-3-2-'), [0, 2, 4, 6, 8, 10, 12, 14]);
  assert.deepEqual(t('5757858775758587'), Array.from({ length: 16 }, (_, i) => i));
  assert.deepEqual(t('-0--2--3--0--2--3--0--2--3--0--2--3--').map((x) => Math.round(x * 3) / 4), Array.from({ length: 12 }, (_, i) => i));
  assert.deepEqual(t('-5--5--5-5--5--5-'), [0, 3, 6, 8, 11, 14]);
  assert.deepEqual(t('-3-------5-------'), [0, 8]);
  assert.deepEqual(t('-0-0-3-3-2-'), [0, 2, 4, 6, 8]);
});
test('compassos 3/4, 6/8, 7/8 e 5/4 somam certo', () => {
  const t = (linha, compasso) => tempos(confere(seis(linha), { compasso }).bs[0]).map((x) => x / 240);
  assert.deepEqual(t('-0---3---5---', '3/4'), [0, 4, 8]);
  assert.deepEqual(t('-0-1-3-0-1-3-', '6/8'), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(t('-0-1-3-0-1-3-5-', '7/8'), [0, 2, 4, 6, 8, 10, 12]);
  assert.deepEqual(t('-0---1---3---0---1---', '5/4'), [0, 4, 8, 12, 16]);
});
test('ritmo igual e grade mínima', () => {
  assert.deepEqual(tempos(confere(seis('-0--2-3----5---'), { ritmo: 'igual' }).bs[0]), [0, 960, 1920, 2880]);
  for (const x of tempos(confere(seis('-0--2-3----5---'), { ritmo: 8 }).bs[0])) assert.equal(x % 480, 0);
});
test('ligados, deslizados, bends, vibrato, abafadas, harmônicos e fantasma', () => {
  const { bs } = confere(seis('-5h7p5---8b10r8---', '-5/7---9\\7---7b9--', '-7~---x---(5)-----', '-<12>---7b8---/9--', '-3/---------------', '-7b---------------'));
  const todas = bs[0].voices[0].beats.flatMap((b) => b.notes), n = (c, f) => todas.find((x) => !x.isTieDestination && x.string === 7 - c && x.fret === f), fim = (c, f) => todas.findLast((x) => x.string === 7 - c && x.fret === f); // nota longa vira notas ligadas: o deslizado sai da última
  assert.ok(n(1, 5).isHammerPullOrigin && n(1, 7).isHammerPullOrigin);
  assert.deepEqual([n(1, 8).bendType, n(1, 8).maxBendPoint.value], [at.model.BendType.BendRelease, 4]);
  assert.equal(fim(2, 5).slideOutType, at.model.SlideOutType.Legato);
  assert.equal(fim(2, 9).slideOutType, at.model.SlideOutType.Legato);
  assert.ok(n(3, 7).vibrato && n(3, 0).isDead && n(3, 5).isGhost);
  assert.equal(n(4, 12).harmonicType, at.model.HarmonicType.Natural);
  assert.equal(n(4, 7).maxBendPoint.value, 2);
  assert.equal(n(4, 9).slideInType, at.model.SlideInType.IntoFromBelow);
  assert.equal(fim(5, 3).slideOutType, at.model.SlideOutType.OutUp);
  assert.equal(n(6, 7).maxBendPoint.value, 4);
  assert.equal(notas(bs[0]).filter((x) => x === '1:10').length, 0); // o destino do bend não é outra nota
});
test('ligação que atravessa a barra', () => {
  const { bs } = confere(seis('-0---5/|7-------'));
  assert.equal(bs[0].voices[0].beats.at(-1).notes[0].slideOutType, at.model.SlideOutType.Legato);
});
test('letra, acordes, partes e repetições', () => {
  const texto = `Uma música inventada\nBPM: 96\n\n[Intro] x2\n  Am      C\n${seis('-0---0---|-3---3---')}\n\n[Refrão]\nhoje a chuva cai - e eu fico aqui\n${seis('|:-5-7-|-8-7-:')}  x4\n\nSolo:\n${seis('-5-7-')}\n(3x)\n`;
  const { lida, score, bs } = confere(texto);
  assert.deepEqual(lida.partes.map((p) => [p.nome, p.compasso]), [['Intro', 0], ['Refrão', 2], ['Solo', 4]]);
  assert.deepEqual([...new Set(bs[0].voices[0].beats.filter((b) => b.chord).map((b) => b.chord.name))], ['Am']);
  assert.deepEqual(bs[1].voices[0].beats.map((b) => b.chord?.name || ''), ['C', '']);
  assert.equal(score.tempo, 96);
  assert.deepEqual(score.masterBars.map((m) => [m.section?.text || '', m.isRepeatStart, m.repeatCount]), [['Intro', true, 0], ['', false, 2], ['Refrão', true, 0], ['', false, 4], ['Solo', true, 3]]);
});
test('enfeites comuns: barras duplas, abafado, contagem, legenda e nome da parte com repetição', () => {
  const r = confere(`Tuning: Standard (EADGBe)\nTempo: 132 bpm\n--------------------------\n\nRiff 1 (x2)\n   PM- - - - -|   PM---|\n   1 + 2 + 3 + 4 +\n${seis('|-0-0-0-3-|-5-----|')}\n\nLegenda:\nh  hammer-on\n| b | bend\n~  vibrato`);
  assert.deepEqual([r.lida.compassos, r.lida.partes.map((p) => p.nome), r.score.tempo, r.score.masterBars[1].repeatCount], [2, ['Riff 1'], 132, 2]);
  assert.equal(confere(`[Solo (violão) 2x]\n${seis('-0-')}`).lida.partes[0].nome, 'Solo (violão)');
});
test('repetição com asterisco e fim sem começo', () => {
  const r = confere(`${seis('-0-0-|-2-2-')}\n\n${seis('-5-5-|-7-7-:')}`);
  assert.deepEqual(r.score.masterBars.map((m) => [m.isRepeatStart, m.repeatCount]), [[false, 0], [false, 0], [true, 0], [false, 2]]);
  const e = confere('D|------|------|\nA|*-3-3-|-5-5-*| 3x\nE|*-----|------*|\nB|------|-------|');
  assert.deepEqual(e.score.masterBars.map((m) => [m.isRepeatStart, m.repeatCount]), [[true, 0], [false, 3]]);
  assert.deepEqual(e.bs.map(notas), [['2:3', '2:3'], ['2:5', '2:5']]);
});
test('afinação pelo cabeçalho, pelos nomes e com capotraste', () => {
  const bloco = seis('-0---3---', undefined, undefined, undefined, undefined, '-0---3---'), afin = (t) => confere(t).score.tracks[0].staves[0].tuning;
  for (const [cabeca, tuning] of [
    ['Tuning: D A D G B E', [64, 59, 55, 50, 45, 38]], ['Afinação: DADGBE', [64, 59, 55, 50, 45, 38]], ['Afinação: Drop D', [64, 59, 55, 50, 45, 38]], ['Tuning: Eb Ab Db Gb Bb Eb', [63, 58, 54, 49, 44, 39]],
    ['Afinação: meio tom abaixo', [63, 58, 54, 49, 44, 39]], ['Tuning: half step down', [63, 58, 54, 49, 44, 39]], ['Afinação: um tom abaixo', [62, 57, 53, 48, 43, 38]], ['Drop C#', [63, 58, 54, 49, 44, 37]], ['Tuning: Drop C', [62, 57, 53, 48, 43, 36]],
    ['Tuning: Standard', [64, 59, 55, 50, 45, 40]], ['Tuning: e B G D A E', [64, 59, 55, 50, 45, 40]], ['Afinação - D A D G A D', [62, 57, 55, 50, 45, 38]],
  ]) assert.deepEqual(afin(`${cabeca}\n\n${bloco}`), tuning, cabeca);
  assert.deepEqual(afin('D|-0-\nA|-0-\nG|-0-\nD|-0-\nA|-0-\nD|-0-'), [62, 57, 55, 50, 45, 38]);
  const c = confere(`Capotraste na 2ª casa\n${bloco}`);
  assert.equal(c.score.tracks[0].staves[0].capo, 2);
  assert.equal(c.bs[0].voices[0].beats[0].notes[0].realValue % 12, 6);
});
test('baixo, cavaquinho, sete e oito cordas', () => {
  const b = confere('G|---------|\nD|---------|\nA|-----2-3-|\nE|-0-0-----|');
  assert.deepEqual(b.score.tracks[0].staves[0].tuning, [43, 38, 33, 28]);
  assert.equal(b.score.tracks[0].name, 'Baixo');
  assert.deepEqual(notas(b.bs[0]), ['4:0', '4:0', '3:2', '3:3']);
  assert.deepEqual(confere('G|---0--|\nD|-2----|\nA|------|\nE|------|\nB|-0----|').score.tracks[0].staves[0].tuning, [43, 38, 33, 28, 23]);
  assert.deepEqual(confere('D|-0-2-|\nB|-0-3-|\nG|-0-2-|\nD|-0-0-|', { instrumento: 'violao' }).score.tracks[0].staves[0].tuning, [74, 71, 67, 62]);
  assert.deepEqual(confere(`${seis('-0-2-')}\nB|-0-3-|`).score.tracks[0].staves[0].tuning, [64, 59, 55, 50, 45, 40, 35]);
  const oito = confere(`${seis('-0-2-')}\nB|-0-3-|\nF#|-0-1-|`);
  assert.deepEqual(oito.score.tracks[0].staves[0].tuning.slice(6), [35, 30]);
  assert.ok(notas(oito.bs[0]).includes('8:1'));
});
test('baixo escrito só com duas cordas', () => {
  const r = confere('A|-----3-3-2-|\nE|-0-0-------|', { instrumento: 'baixo' });
  assert.deepEqual(r.score.tracks[0].staves[0].tuning, [43, 38, 33, 28]);
  assert.deepEqual(notas(r.bs[0]), ['4:0', '4:0', '3:3', '3:3', '3:2']);
});
test('sem nomes de corda, e linhas em branco entre as cordas', () => {
  const r = confere('|-3---3---|\n|-1---1---|\n|---------|\n|---------|\n|---------|\n|-0---0---|');
  assert.ok(r.lida.avisos.some((a) => a.includes('sem nome')));
  assert.deepEqual(notas(r.bs[0]).sort(), ['1:3', '1:3', '2:1', '2:1', '6:0', '6:0']);
  assert.equal(confere(seis('-0-3-|-5-7-').split('\n').join('\n\n')).lida.compassos, 2);
  assert.equal(confere('-----0-----0---\n---1-----1-----\n-----------2---\n---------------\n---------------\n-3-------------').lida.afinacao.length, 6);
});
test('cordas escritas da grave para a aguda são viradas', () => {
  const r = confere('E|-3---|\nA|-2---|\nD|-0---|\nG|-0---|\nB|-0---|\ne|---3-|');
  assert.ok(r.lida.avisos.some((a) => a.includes('Virei')));
  assert.deepEqual(notas(r.bs[0]).sort(), ['1:3', '2:0', '3:0', '4:0', '5:2', '6:3']);
});
test('blocos colados e blocos sem barras de compasso', () => {
  assert.equal(confere(`${seis('-0-3-')}\n${seis('-5-7-')}\n${seis('-8-7-')}`).lida.compassos, 3);
  const linha = '-0-2-3-5-3-2-0-2-3-5-7-8-7-5-3-2-', r = confere(['e', 'B', 'G', 'D', 'A', 'E'].map((n, i) => `${n}|${i ? linha.replace(/\d/g, '-') : linha}`).join('\n'));
  assert.equal(r.lida.compassos, 2);
  assert.ok(r.lida.avisos.some((a) => a.includes('não tem barras')));
  assert.deepEqual(tempos(r.bs[1]).length, 8);
});
test('blocos tortos: dois dígitos sem acertar as outras cordas, barra faltando e linha curta', () => {
  const a = confere('e|-10---12---|\nB|-9---9---|\nG|---------|\nD|---------|\nA|---------|\nE|---------|');
  assert.deepEqual(a.bs[0].voices[0].beats.map((b) => b.notes.length), [2, 2]);
  assert.equal(a.lida.avisos.length, 1);
  const b = confere('e|-0-3-5-|-5--|\nB|-------|----|\nG|-------|----|\nD|--------2---|\nA|-------|----|\nE|-------|----|');
  assert.ok(b.lida.avisos.some((x) => x.startsWith('Linha 4: as barras')));
  assert.deepEqual(notas(b.bs[1]).sort(), ['1:5', '4:2']);
  assert.ok(confere('e|-0---3---\nB|-1---\nG|---------\nD|---------\nA|---------\nE|---------').lida.avisos.some((x) => x.startsWith('Linha 2')));
});
test('bateria em texto', () => {
  const r = confere('[Levada]\nCC|X---------------|----------------|\nHH|--x-x-x-x-x-x-o-|x-x-x-x-x-x-x-x-|\nSD|----o-------o---|----o--g----@---|\nBD|o-------o-o-----|o-------o-------|  x2');
  assert.equal(r.lida.tipo, 'bateria');
  assert.ok(r.bs.every((b) => b.clef === at.model.Clef.Neutral));
  assert.ok(r.score.tracks[0].staves[0].isPercussion);
  const midi = r.bs[0].voices[0].beats.map((b) => b.notes.map((n) => n.realValue).sort().join('+'));
  assert.deepEqual(midi, ['36+49', '42', '38+42', '42', '36+42', '36+42', '38+42', '46']);
  assert.deepEqual(r.score.masterBars.map((m) => m.repeatCount), [0, 2]);
  assert.deepEqual(r.lida.afinacao, []);
  const pt = confere('Chimbal|x-x-x-x-|\nCaixa  |--o---o-|\nBumbo  |o---o---|\nPanela |x-------|');
  assert.ok(pt.lida.avisos.some((a) => a.includes('Linha 4') && a.includes('Panela')));
  assert.equal(confere('C|x-------|\nH|--x-x-x-|\nS|--o---o-|\nB|o---o---|').lida.tipo, 'bateria');
});
test('trecho de outro instrumento fica de fora, com aviso', () => {
  const r = confere(`${seis('-0-3-|-5-7-')}\n\nC|---|\nD|---|\nA|-2-|\nE|---|\n`);
  assert.ok(r.lida.avisos.some((a) => a.startsWith('Linha 8') && a.includes('Ficou de fora')));
  assert.equal(r.lida.compassos, 2);
});
test('trecho só com algumas cordas entra no lugar certo', () => {
  const r = confere(`${seis('-0-3-')}\n\nD|-2-2-|\nA|-2-2-|\nE|-0-0-|`);
  assert.deepEqual(notas(r.bs[1]).slice(0, 3).sort(), ['4:2', '5:2', '6:0']);
});
test('erros em linguagem simples, com a linha', () => {
  assert.match(erro(''), /Cole a tablatura/);
  assert.match(erro('[Em]A rua dorme [G]cedo\nAm  C  G\noutra linha - qualquer'), /Não achei nenhuma linha/);
  assert.match(erro('| Am | F |\n|---|---|'), /Não achei nenhuma linha/);
  assert.match(erro('oi\n\n---3---3---\n---1---1---'), /^Linha 3: .*só 2 linhas/);
  assert.match(erro(seis('---------')), /^Linha 1: .*nenhuma nota/);
  assert.match(erro(Array.from({ length: 11 }, (_, i) => `|----${i % 9}----|`).join('\n')), /^Linha 1: há 11 linhas/);
  assert.match(erro('x'.repeat(500000)), /grande demais/);
  assert.throws(() => paraTex(lerTab('nada')), /Não achei/);
  assert.ok(confere(seis('-0-q-3-')).lida.avisos.some((a) => a.startsWith('Linha 1') && a.includes('“q”')));
});
test('travessões, barras desenhadas, tabulação e quebra do Windows', () => {
  const r = confere(seis('-0---3---').replaceAll('-', '–').replaceAll('|', '│').replaceAll('\n', '\r\n'));
  assert.deepEqual(notas(r.bs[0]), ['1:0', '1:3']);
});
test('notas demais em um compasso viram dois', () => {
  const r = lerTab(seis('5787'.repeat(20))), bs = barras(abrir(paraTex(r)));
  assert.ok(bs.length > 1);
  assert.equal(bs.flatMap(notas).length, 80);
});
test('vira arquivo Guitar Pro e volta com as mesmas notas', () => {
  const { tex, bs } = confere(seis('-0-3-5h7-|-10--12-', '-1-------|--------'));
  const gp = texToGp(tex, { title: 'T', artist: 'A' }), volta = at.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(gp), new at.Settings());
  assert.deepEqual(barras(volta).map(notas), bs.map(notas));
  const bat = texToGp(paraTex(lerTab('HH|x-x-x-x-|\nSD|--o---o-|\nBD|o---o---|')), { title: 'T', artist: 'A' });
  assert.ok(barras(at.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(bat), new at.Settings()))[0].voices[0].beats[0].notes.some((n) => n.realValue === 36));
});
test('textos sorteados: nunca quebra, sempre soma, nunca perde nota', () => {
  let s = 7; const r = (n) => (s = (s * 48271) % 2147483647) % n, pega = (t) => t[r(t.length)];
  for (let k = 0; k < 250; k++) {
    const comp = pega(['4/4', '3/4', '6/8', '12/8', '5/4', '7/8', '2/4', '2/2']), n = 4 + r(5), nomes = 'eBGDAEBF'.slice(0, n).split(''), larguras = Array.from({ length: 1 + r(3) }, () => 4 + r(40));
    const texto = nomes.map((x) => `${x}|${larguras.map((w) => { let t = ''; while (t.length < w) t += pega(['-', '-', '-', '-', '--', '---', '0', '5', '12', '7h9', '5/7', '7b9r7', 'x', '(3)', '~', '\\2']); return t.slice(0, w); }).join('|')}|`).join('\n');
    const lida = lerTab(texto);
    if (!lida.ok) { assert.ok(lida.erro); continue; }
    const tex = paraTex(lida, { compasso: comp, ritmo: pega(['auto', 'igual', 8, 16]) }), bs = barras(abrir(tex));
    for (const b of bs) assert.equal(b.voices[0].beats.reduce((a, x) => a + x.playbackDuration, 0), b.masterBar.calculateDuration(), `${texto}\n${tex}`);
    assert.equal(bs.flatMap(notas).length, lida.notas, `${texto}\n${tex}`);
  }
});
test('texto enorme e linha esquisita não travam', () => {
  const t0 = Date.now();
  lerTab(`${'a '.repeat(900)}\n`.repeat(200)); lerTab(`e|${'-'.repeat(1900)}x`.repeat(1)); lerTab(`${' '.repeat(1900)}x\n`.repeat(100)); lerTab(`${'(('.repeat(900)}\n`.repeat(100)); lerTab(`${'D '.repeat(900)}\n`.repeat(100));
  const grande = Array.from({ length: 150 }, () => seis('-0-2-3-5-7-5-3-2-|-0---3---5---7---')).join('\n\n'), lida = lerTab(grande);
  assert.equal(lida.compassos, 300); paraTex(lida);
  assert.ok(Date.now() - t0 < 4000, `${Date.now() - t0} ms`);
});
test('cordas a menos na guitarra não viram um baixo de outra afinação', () => {
  const linhas = (nomes, com) => nomes.split(' ').map((n) => `${n}|${com.includes(n) ? '-0-0-2-2-4-4-2-2-' : '-----------------'}|`).join('\n');
  for (const nomes of ['B G D A E', 'B G D A', 'E A D G B']) {
    const { lida, score, bs } = confere(linhas(nomes, 'GD'));
    assert.deepEqual(score.tracks[0].staves[0].tuning, [64, 59, 55, 50, 45, 40], nomes);
    assert.deepEqual(notas(bs[0]).slice(0, 2).sort(), ['3:0', '4:0'], nomes);
    assert.ok(lida.avisos[0].includes('guitarra ou violão de 6'));
  }
  assert.deepEqual(abrir(paraTex(lerTab(linhas('G D A E', 'D')), { instrumento: 'guitarra' })).tracks[0].staves[0].tuning, [55, 50, 45, 40]);
  assert.deepEqual(abrir(paraTex(lerTab(linhas('G D A E', 'D')), {})).tracks[0].staves[0].tuning, [43, 38, 33, 28]);
});
test('cordas escritas com espaços: as vazias contam', () => {
  const { lida, bs } = confere('e|                 |\nB| 0   1   0       |\nG| 0   0   0       |\nD| 2   2   2       |\nA| 3   3   3       |\nE|                 |');
  assert.deepEqual([lida.afinacao.length, lida.avisos.length], [6, 1]);
  assert.deepEqual(notas(bs[0]).slice(0, 4).sort(), ['2:0', '3:0', '4:2', '5:3']);
});
test('avisa quando há 1ª e 2ª vez', () => {
  const t = (cima) => confere(`${cima}\n${seis('-0-2-3-5-|-3---5---|-7---8---')}`).lida.avisos.filter((a) => a.includes('2ª vez')).length;
  assert.equal(t('   |         |1.       |2.       |'), 1);
  assert.equal(t('   1. toque leve, 2. toque forte'), 0);
});
