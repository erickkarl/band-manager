// O editor de tablaturas: cada mudança no modelo, desfazer, e o arquivo salvo que abre igual.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeGp } from './exemplo.js';
import { texToGp } from '../server/tablatura.js';
import { Obra, emTempos, PECAS } from '../public/editor-modelo.js';

const at = createRequire(import.meta.url)('@coderline/alphatab');
const abrir = () => Obra.abrir(at, new Uint8Array(makeGp()));
/** Retrato do que importa para quem toca, para comparar antes e depois de salvar. */
const ver = (score) => ({
  mestres: score.masterBars.map((m) => [m.timeSignatureNumerator, m.timeSignatureDenominator, m.section?.text || '', m.tempoAutomations.map((a) => a.value)]),
  faixas: score.tracks.map((t) => [t.name, t.playbackInfo.program, t.staves.map((s) => [s.isPercussion, s.isPercussion ? [] : s.tuning, s.capo, s.bars.map((b) => b.voices.filter((v) => v.beats.some((x) => !x.isEmpty)).map((v) => v.beats.map((x) => [x.isRest ? 'r' : x.notes.map((n) => [
    s.isPercussion ? n.getPercussionArticulation()?.outputMidiNumber : n.isStringed ? `${n.fret}.${n.string}` : n.realValue, n.isTieDestination && 'liga', n.isHammerPullOrigin && 'h', n.slideOutType, n.slideInType, n.isPalmMute && 'pm', n.isDead && 'x', n.vibrato, n.bendPoints?.map((p) => `${p.offset}:${p.value}`).join(' '),
  ].filter(Boolean).join(',')).sort(), x.duration, x.dots, x.tupletNumerator, x.text || '', x.chord?.name || ''])))])]),
});
const igual = (o, msg) => {
  const antes = ver(o.score);
  assert.deepEqual(ver(Obra.abrir(at, o.bytes()).score), antes, `${msg || ''} (Guitar Pro)`);
  assert.deepEqual(ver(Obra.abrir(at, new Uint8Array(texToGp(o.tex(), { title: 'a', artist: 'b' }))).score), antes, `${msg || ''} (texto)`);
  assert.deepEqual(ver(o.score), antes, 'salvar não muda nada');
};
const ok = (r) => { assert.ok(!r?.erro, r?.erro); return r; };

test('abre o exemplo e salva igual', () => { const o = abrir(); assert.equal(o.score.masterBars.length, 8); assert.deepEqual(o.errados(), []); igual(o); assert.equal(o.sujo, false); });

test('escreve do zero, com duração, e salva igual', () => {
  const o = Obra.nova(at, { titulo: 'Nova "aspas"', bpm: 96, compasso: '3/4', instrumento: 'baixo' });
  assert.deepEqual(o.pauta().tuning, [43, 38, 33, 28]); assert.equal(o.score.masterBars.length, 8); assert.equal(o.total(0), 2880); assert.equal(o.bpmEm(), 96); assert.equal(o.tipo(), 'cordas');
  o.ir({ corda: 4 }); o.duracao({ duration: 4 }); ok(o.por(3)); assert.equal(o.batida().duration, 4); assert.equal(o.batidas().length, 1);
  assert.deepEqual(o.errados(), [{ c: 0, v: 0, falta: 2 }]);
  o.andar(1); assert.equal(o.pos.b, 1); assert.equal(o.batida(), null); ok(o.por(5)); o.andar(1); ok(o.por(12)); o.andar(1);
  assert.deepEqual([o.pos.c, o.pos.b], [1, 0]); assert.deepEqual(o.errados(), []);
  assert.deepEqual(o.batidas(0).map((b) => b.notes[0].fret), [3, 5, 12]); assert.equal(o.batidas(0)[0].notes[0].string, 1);
  igual(o);
});

test('todos os instrumentos novos abrem e guardam o que foi escrito', () => {
  for (const [i, tipo] of [['guitarra', 'cordas'], ['violao', 'cordas'], ['baixo', 'cordas'], ['bateria', 'bateria'], ['percussao', 'bateria'], ['teclado', 'altura'], ['voz', 'altura'], ['sopro', 'altura'], ['outro', 'altura']]) {
    const o = Obra.nova(at, { instrumento: i, titulo: 'T' }); assert.equal(o.tipo(), tipo, i); assert.equal(o.score.masterBars.length, 8);
    if (tipo === 'cordas') ok(o.por(2)); else if (tipo === 'bateria') { for (const [id] of PECAS) { ok(o.peca(id)); assert.equal(o.pecaDe(o.batida().notes.at(-1)), id); o.andar(1); } } else { ok(o.altura(60)); ok(o.altura(64)); assert.deepEqual(o.batida().notes.map((n) => n.realValue), [60, 64]); for (const n of [28, 48, 96]) { o.andar(1); ok(o.altura(n)); } }
    ok(o.completar(o.errados().map((x) => x.c))); igual(o, i);
  }
});

test('efeitos, ligadura e duração sobrevivem a salvar e reabrir', () => {
  const o = Obra.nova(at, { instrumento: 'guitarra' }); o.ir({ corda: 3 }); o.duracao({ duration: 8 });
  for (const casa of [5, 7, 5, 7, 9, 7]) { ok(o.por(casa)); o.andar(1); }
  o.ir({ c: 0, b: 0 }); ok(o.alternar('isHammerPullOrigin')); assert.ok(o.nota().hammerPullDestination === o.batidas()[1].notes[0]);
  o.ir({ b: 1 }); ok(o.bend(1)); assert.deepEqual(o.bendDe(o.nota()), [1, false]); o.ir({ b: 2 }); ok(o.slide(1)); o.ir({ b: 3 }); ok(o.alternar('isPalmMute')); o.ir({ b: 4 }); ok(o.alternar('vibrato')); ok(o.bend(0.5, true)); assert.deepEqual(o.bendDe(o.nota()), [0.5, true]); o.ir({ b: 5 }); ok(o.alternar('isDead'));
  o.ir({ b: 6 }); assert.equal(o.batida(), null); ok(o.por(4)); o.andar(1); ok(o.ligar()); assert.equal(o.nota().fret, 4); assert.ok(o.nota().tieOrigin);
  assert.deepEqual(o.errados(), []); igual(o);
  // trocar a casa de origem leva a nota ligada junto
  o.ir({ b: 6 }); ok(o.por(8)); assert.equal(o.batidas()[7].notes[0].fret, 8); o.desfazer(); assert.equal(o.batidas()[7].notes[0].fret, 4);
  assert.match(o.ir({ b: 7, corda: 1 }) && o.alternar('isDead').erro, /em cima de uma nota/);
  // ligadura que atravessa o compasso
  o.ir({ c: 1, b: 0, corda: 3 }); ok(o.ligar()); assert.equal(o.nota().fret, 4); ok(o.completar()); igual(o, 'ligada entre compassos');
  o.ir({ c: 0, b: 7 }); ok(o.pausa()); igual(o); o.desfazer(); assert.ok(o.batidas(1)[0].notes[0].isTieDestination);
});

test('ponto, tercina, pausa e completar', () => {
  const o = Obra.nova(at, { instrumento: 'guitarra' }); o.duracao({ duration: 8, tercina: true }); ok(o.por(1)); o.andar(1); ok(o.por(2));
  assert.equal(Math.round(o.falta(0)), 3200); ok(o.completar());
  assert.deepEqual(o.batidas().map((b) => [b.isRest, b.duration, b.tupletNumerator]), [[false, 8, 3], [false, 8, 3], [true, 8, 3], [true, 4, -1], [true, 2, -1]]); assert.deepEqual(o.errados(), []); igual(o);
  o.ir({ c: 1, b: 0 }); o.duracao({ duration: 4, dots: 1, tercina: false }); ok(o.por(3)); assert.equal(o.ticks(o.batida()), 1440); ok(o.pausa()); assert.ok(o.batida().isRest); assert.equal(o.batida().dots, 1);
  ok(o.completar()); assert.equal(o.falta(1), 0); igual(o);
  o.ir({ c: 0, b: 4 }); ok(o.duracao({ duration: 1 })); assert.equal(o.errados()[0].falta, -2); ok(o.completar()); assert.equal(o.errados().length, 1, 'pausa não conserta o que sobra');
});

test('compassos: inserir, duplicar, remover, copiar, colar, seção, BPM e fórmula', () => {
  const o = abrir(), casas = (c, t = 0) => o.score.tracks[t].staves[0].bars[c].voices[0].beats.map((b) => b.notes.map((n) => n.fret).join('/')).join(' '), intro = casas(0), baixo = casas(1, 1), v0 = ver(o.score);
  ok(o.inserir(false)); assert.equal(o.score.masterBars.length, 9); assert.equal(o.bpmEm(0), 96); assert.equal(casas(1), intro); igual(o);
  ok(o.remover()); assert.deepEqual(ver(o.score).mestres, v0.mestres);
  o.ir({ c: 0 }); ok(o.duplicar(0, 1)); assert.equal(o.score.masterBars.length, 10); assert.equal(casas(2), intro); assert.equal(casas(3, 1), baixo); assert.equal(o.score.masterBars[2].section, null); assert.equal(o.pos.c, 2); igual(o);
  ok(o.remover(0, 1)); assert.equal(o.score.masterBars[0].section.text, 'Introdução'); assert.deepEqual(ver(o.score), v0, 'remover o original deixa a cópia igual');
  const clip = o.copiar(0, 1); o.ir({ c: 7 }); ok(o.colar(clip)); assert.equal(o.score.masterBars.length, 9); assert.equal(casas(7), intro); assert.equal(casas(7, 1).split(' ').length, 4, 'o baixo não muda'); igual(o);
  o.ir({ c: 2 }); ok(o.secao('Ponte')); ok(o.bpm(140)); assert.equal(o.bpmEm(5), 140); assert.equal(o.bpmEm(1), 96); igual(o); ok(o.bpm(null)); assert.equal(o.bpmEm(5), 96); assert.ok(o.bpm(5).erro);
  o.ir({ c: 1 }); ok(o.formula(3, 4, 'um')); assert.deepEqual(o.errados().map((x) => [x.c, x.falta]), [[1, -1]]); igual(o); ok(o.formula(6, 8, 'tudo')); assert.ok(o.score.masterBars.every((m) => m.timeSignatureNumerator === 6)); igual(o);
  ok(o.esvaziar(0, 2)); assert.equal(casas(0), ''); igual(o);
  while (o.passado.length) o.desfazer(); assert.deepEqual(ver(o.score), v0); assert.equal(o.sujo, false);
  while (o.futuro.length) o.refazer(); assert.equal(casas(0), ''); igual(o);
});

test('faixas, afinação, capotraste, acorde e texto', () => {
  const o = abrir(), v0 = ver(o.score);
  ok(o.acima({ acorde: 'F#m7', texto: 'deixar soar' })); assert.equal(o.batida().chord.name, 'F#m7'); igual(o); o.ir({ b: 3 }); assert.equal(o.quando(), 2.5); o.ir({ b: 0 });
  ok(o.afinar([62, 57, 53, 48, 43, 38], 2)); assert.equal(o.batidas()[0].notes[0].fret, 0); igual(o); o.desfazer();
  ok(o.afinar([64, 59, 55, 50, 45, 38], 0, true)); assert.equal(o.batidas()[0].notes[0].fret, 2, 'mesmo som, duas casas acima'); igual(o); o.desfazer();
  ok(o.afinar([64, 59, 55, 50, 45, 40, 35], 0)); assert.equal(o.batidas()[0].notes[0].string, 2); assert.equal(o.batidas()[0].notes[0].realValue, 40); igual(o); o.desfazer();
  ok(o.novaFaixa('bateria', 'Batera')); assert.equal(o.pos.t, 2); ok(o.peca(36)); ok(o.peca(42)); ok(o.completar()); igual(o); ok(o.peca(36)); assert.equal(o.batida().notes.length, 1);
  ok(o.novaFaixa('teclado')); ok(o.altura(61)); ok(o.transpor(2)); assert.equal(o.batida().notes[0].realValue, 63); igual(o);
  assert.equal(new Set(o.score.tracks.map((t) => t.playbackInfo.primaryChannel)).size, 4);
  ok(o.renomear(0, 'Guitarra do João')); ok(o.tirarFaixa(2)); assert.deepEqual(o.score.tracks.map((t) => t.name), ['Guitarra do João', 'Baixo', 'Teclado']); igual(o);
  while (o.passado.length) o.desfazer(); assert.deepEqual(ver(o.score), v0);
  ok(o.tirarFaixa(1)); assert.ok(o.tirarFaixa(0).erro);
});

test('desfazer uma por uma passa por todos os estados, e dois dígitos contam como uma mudança', () => {
  const o = abrir(), fotos = [ver(o.score)]; let semente = 7; const sorte = (n) => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente % n; };
  const acoes = [() => o.por(sorte(13)), () => o.apagar(), () => o.inserirTempo(), () => o.tirarTempo(), () => o.duracao({ duration: [4, 8, 16][sorte(3)] }), () => o.ligar(), () => o.alternar('isHammerPullOrigin'), () => o.slide(1), () => o.alternar('isPalmMute'), () => o.duplicar(), () => o.remover(), () => o.colar(o.copiar(0)), () => o.pausa(), () => o.bend(1), () => o.completar(), () => o.inserir()];
  for (let i = 0; i < 400; i++) {
    o.ir({ t: sorte(2), c: sorte(o.score.masterBars.length), b: sorte(9), corda: 1 + sorte(6) }); const n = o.passado.length; acoes[sorte(acoes.length)]();
    if (o.passado.length > n) fotos.push(ver(o.score)); if (i % 40 === 0) igual(o, `passo ${i}`);
    if (o.passado.length > 250) break;
  }
  assert.ok(fotos.length > 100); igual(o);
  for (let i = fotos.length - 2; i >= 0; i--) { ok(o.desfazer()); assert.deepEqual(ver(o.score), fotos[i], `voltar ao ${i}`); }
  for (let i = 1; i < fotos.length; i++) { o.refazer(); assert.deepEqual(ver(o.score), fotos[i], `refazer o ${i}`); }
  const n = o.passado.length; o.ir({ t: 0, c: 0, b: 0, corda: 1 }); o.por(1, 'a'); o.por(12, 'a'); assert.equal(o.passado.length, n + 1); assert.equal(o.nota().fret, 12);
});

test('duas vozes e duas pautas: só a parte do cursor muda', () => {
  const tex = '\\tempo 100\n.\n\\track "Piano"\n\\instrument 0\n\\staff {score}\n\\tuning piano\n\\ts 4 4\nC4.4 E4.4 G4.4 C5.4 | C4.1\n\\staff {score}\n\\tuning piano\n\\clef F4\nC3.2 G2.2 | C3.1\n\\track "Batera"\n\\instrument percussion\n\\articulation defaults\n\\voice\n' + Array(4).fill('"Hi-Hat (closed)".4').join(' ') + ' | "Hi-Hat (closed)".1\n\\voice\n"Kick (hit)".2 "Kick (hit)".2 | "Kick (hit)".1';
  const o = new Obra(at, Obra.doTexto(at, tex)), v0 = ver(o.score), notas = (t, s, c, v) => o.score.tracks[t].staves[s].bars[c].voices[v].beats.map((b) => b.notes.length);
  o.ir({ t: 0, s: 1, c: 0, b: 1 }); assert.equal(o.tipo(), 'altura'); ok(o.altura(40)); assert.deepEqual(notas(0, 1, 0, 0), [1, 2]); assert.deepEqual(notas(0, 0, 0, 0), [1, 1, 1, 1]); igual(o, 'piano');
  o.ir({ t: 1, s: 0, v: 1, c: 0, b: 0 }); ok(o.peca(49)); assert.deepEqual(notas(1, 0, 0, 1), [2, 1]); ok(o.tirarTempo()); assert.deepEqual(o.errados().map((x) => [x.c, x.v, x.falta]), [[0, 1, 2]]); ok(o.completar()); assert.deepEqual(o.errados(), []); assert.deepEqual(notas(1, 0, 0, 0), [1, 1, 1, 1]);
  ok(o.duplicar(0, 1)); assert.equal(o.score.masterBars.length, 4); igual(o, 'duas vozes');
  while (o.passado.length) o.desfazer(); assert.deepEqual(ver(o.score), v0);
});

test('sincronia acompanha os compassos', () => {
  const o = abrir(); o.ir({ c: 2 }); ok(o.inserir(false)); ok(o.remover(0, 0));
  assert.deepEqual(o.sincronia([{ bar: 0, ms: 1 }, { bar: 1, ms: 2 }, { bar: 2, ms: 3 }, { bar: 7, ms: 9 }]), [{ bar: 0, ms: 2 }, { bar: 2, ms: 3 }, { bar: 7, ms: 9 }]);
  assert.deepEqual(o.mudancas(3), [0, 0, 2]); // o recado de um compasso removido fica no vizinho
});

test('frases de duração', () => assert.deepEqual([1, 0.5, 2.5, 0.25, 1.75, 1 / 3].map(emTempos), ['1 tempo', 'meio tempo', '2 tempos e meio', '1/4 de tempo', '1 tempo e 3/4 de tempo', '1/3 de tempo']));
