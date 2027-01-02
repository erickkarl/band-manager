// As contas do visualizador de tablaturas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { instrumentoDa, minhasFaixas, ordemTocada, posicao, partes, passagem, treino, tons, casasNaFolha, arrumar, preencher, completar, tempoDo, ajustar, paraAlphaTab, porCompasso, nomeAfinacao } from '../public/partitura-contas.js';

const faixa = (name, program = 0, isPercussion = false) => ({ name, isPercussion, playbackInfo: { program } });
test('cada um cai na própria faixa', () => {
  const tipos = [faixa('Lead Vocal'), faixa('', 27), faixa('Steel Guitar'), faixa('Kit', 0, true), faixa('Bass')].map(instrumentoDa);
  assert.deepEqual(tipos, ['voz', 'guitarra', 'violao', 'bateria', 'baixo']);
  assert.deepEqual(minhasFaixas(tipos, ['teclado', 'baixo']), [4]);
  assert.deepEqual(minhasFaixas(['guitarra', 'baixo', 'guitarra'], ['guitarra']), [0, 2]);
  assert.deepEqual(minhasFaixas(tipos, ['sopro']), []);
});
test('repetições abertas e partes', () => {
  const ordem = ordemTocada([0, 1, 2, 1, 2, 3]);
  assert.deepEqual(ordem[3], { bar: 1, occ: 1 });
  assert.equal(posicao([0, 100, 200], 199), 1); assert.equal(posicao([0, 100, 200], 200), 2); assert.equal(posicao([0, 100], -5), 0);
  const p = partes(['', 'Verso', '', 'Refrão'], 4);
  assert.deepEqual(p.map((x) => [x.nome, x.de, x.ate]), [['Início', 0, 0], ['Verso', 1, 2], ['Refrão', 3, 3]]);
  assert.deepEqual(passagem(ordem, p[1]), { de: 1, ate: 4 });
  assert.deepEqual(passagem(ordemTocada([0, 1, 0, 1]), { de: 1, ate: 1 }, 3), { de: 3, ate: 3 });
  assert.equal(passagem(ordem, { de: 9, ate: 9 }), null);
  assert.deepEqual(partes(Array(20).fill(''), 20).map((x) => x.nome), ['1 a 8', '9 a 16', '17 a 20']);
  assert.deepEqual(partes(['', ''], 2), []);
});
test('treino sobe a cada tantas voltas e para no alvo', () => {
  const t = treino({ de: 60, sobe: 15, cada: 2, ate: 85 }), v = [];
  for (let i = 0; i < 6; i++) { v.push(t.vel); t.volta(); }
  assert.deepEqual(v, [60, 60, 75, 75, 85, 85]);
  assert.equal(treino({ de: 120, sobe: 5, cada: 1, ate: 100 }).vel, 100);
});
test('transpor muda de corda quando a casa não existe', () => {
  assert.equal(tons(-3), '1 tom e meio abaixo'); assert.equal(tons(1), 'meio tom acima'); assert.equal(tons(4), '2 tons acima');
  assert.deepEqual(['Guitar Standard Tuning', 'Bass Tune down ½ step', 'Guitar Dropped D Tuning', 'Ukulele C'].map(nomeAfinacao), ['Afinação padrão', 'Afinação meio tom abaixo', 'Afinação Drop D', 'Ukulele C']);
  const at = createRequire(import.meta.url)('@coderline/alphatab');
  const casas = (tex, n, cab = '') => { const r = new at.importer.AlphaTexImporter(); r.initFromString(`\\tuning (E4 B3 G3 D3 A2 E2) ${cab}\\ts (4 4) ${tex}`, new at.Settings()); const p = r.readScore().tracks[0].staves[0], m = casasNaFolha(p, n); return p.bars.flatMap((b) => b.voices[0].beats).map((b) => b.notes.map((k) => { const o = m.get(k.id); return o ? `${o.corda}:${o.casa}` : '-'; }).sort().join(' ')); };
  assert.deepEqual(casas('3.5.1', 2), ['5:5']);
  assert.deepEqual(casas('0.1.1', -2), ['2:3']);
  assert.deepEqual(casas('0.6.1', -1), ['-']); // mais grave que o instrumento
  // valores lidos do desenho do alphaTab: o acorde vai para as cordas de baixo e a mão fica junta
  assert.deepEqual(casas('12.5.2 (2.1 3.2 2.3 0.4).2', -5), ['5:7', '3:6 4:7 5:7 6:5']);
  assert.deepEqual(casas('0.1.4 1.1.4 3.1.2', -2, '\\capo 2 '), ['2:3', '2:4', '1:1']);
  // ligado: as duas notas mudam de corda juntas
  const [a, b] = casas('1.3{h}.2 3.3.2', -2); assert.equal(a[0], b[0]);
});
const quatro = (n, bpm = 120) => Array.from({ length: n }, (_, bar) => ({ bar, occ: 0, seminimas: 4, bpm }));
test('compasso 1 marcado preenche o resto pelas batidas', () => {
  const batidas = Array.from({ length: 40 }, (_, i) => 1.02 + i * 0.49), p = preencher(quatro(6), { inicio: 1100, batidas, bpm: 122.4 });
  assert.equal(p[0].ms, 1020);
  for (const [i, x] of p.entries()) assert.ok(Math.abs(x.ms - (1020 + i * 1960)) < 3, `${i}: ${x.ms}`);
  // sem batidas, só o andamento; medido no dobro do arquivo
  assert.deepEqual(preencher(quatro(3, 60), { inicio: 500, bpm: 120 }).map((x) => x.ms), [500, 4500, 8500]);
  // mudança de andamento no arquivo
  assert.deepEqual(preencher([{ bar: 0, occ: 0, seminimas: 4, bpm: 120 }, { bar: 1, occ: 0, seminimas: 4, bpm: 60 }, { bar: 2, occ: 0, seminimas: 3, bpm: 60 }], { inicio: 0, bpm: 120 }).map((x) => x.ms), [0, 2000, 6000]);
});
test('batida à mão completa o final no mesmo andamento', () => {
  const p = completar([{ bar: 0, ms: 1000 }, { bar: 1, ms: 3200 }, { bar: 2, ms: 5400 }], quatro(5));
  assert.deepEqual(p.map((x) => x.ms), [1000, 3200, 5400, 7600, 9800]);
  assert.deepEqual(completar([], quatro(3)), []);
  assert.deepEqual(completar([{ bar: 0, ms: 0 }], quatro(2)).map((x) => x.ms), [0, 2000]);
});
test('ajuste fino, interpolação e limpeza', () => {
  const o = quatro(4), p = [{ bar: 0, occ: 0, pos: 0, ms: 0 }, { bar: 3, occ: 0, pos: 0, ms: 6000 }];
  assert.equal(tempoDo(p, o, 1), 2000); assert.equal(tempoDo([], o, 1), null);
  assert.deepEqual(ajustar(p, o, 1, 50).map((x) => x.ms), [0, 2050, 6000]);
  assert.deepEqual(ajustar(p, o, 1, -10, 'frente').map((x) => x.ms), [0, 1990, 5990]);
  assert.deepEqual(ajustar(p, o, 1, 10, 'tudo').map((x) => x.ms), [10, 6010]);
  assert.equal(ajustar(p, o, 3, -6000), null);
  assert.deepEqual(arrumar([{ bar: 2, ms: 10 }, { bar: 1, ms: 20 }, { bar: 99, ms: 5 }], o).map((x) => x.bar), [1]);
  assert.deepEqual(paraAlphaTab(p)[1], { barIndex: 3, barOccurence: 0, barPosition: 0, millisecondOffset: 6000 });
  assert.equal(porCompasso([{ bar: 1, id: 1 }, { bar: 1, id: 2 }, { bar: 4, id: 3 }]).get(1).length, 2);
});
