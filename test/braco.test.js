// Desenho do instrumento: leitura das notas do alphaTab, janela de casas e atualização sem recriar o desenho.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Página de mentira: só o que o módulo usa.
let criados = 0;
class No {
  constructor(tag) { criados++; this.tag = tag; this.attrs = new Map(); this.filhos = []; this.style = {}; this.dataset = {}; this.texto = ''; const nomes = new Set(); this.classes = nomes; this.classList = { toggle: (c, v) => { v ? nomes.add(c) : nomes.delete(c); }, add: (c) => nomes.add(c), remove: (c) => nomes.delete(c) }; }
  setAttribute(k, v) { this.attrs.set(k, String(v)); if (k === 'class') { this.classes.clear(); String(v).split(' ').forEach((c) => this.classes.add(c)); } }
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  get className() { return [...this.classes].join(' '); } set className(v) { this.setAttribute('class', v); }
  get textContent() { return this.texto; } set textContent(v) { this.texto = v; }
  append(...f) { this.filhos.push(...f); } replaceChildren(...f) { this.filhos = f; }
  addEventListener(t, f) { this[`on_${t}`] = f; }
  animate() { this.pulsos = (this.pulsos || 0) + 1; }
  get clientWidth() { return 0; }
  acha(...cs) { return [...(cs.every((c) => this.classes.has(c)) ? [this] : []), ...this.filhos.flatMap((f) => f.acha?.(...cs) || [])]; }
}
globalThis.document = { createElement: (t) => new No(t), createElementNS: (_, t) => new No(t) };
globalThis.requestAnimationFrame = (f) => f();
const { instrumento, notasDoTempo, daPauta, janela, extensao, nomeNota, pecaDe } = await import('../public/braco.js');

const at = createRequire(import.meta.url)('@coderline/alphatab');
const pauta = (tex) => { const r = new at.importer.AlphaTexImporter(); r.initFromString(tex, new at.Settings()); return r.readScore().tracks[0].staves[0]; };
const tempo = (p, i = 0) => p.bars[0].voices[0].beats[i];
const textos = (raiz, ...cs) => raiz.acha(...cs).map((m) => m.filhos[0].filhos[1].textContent);

test('cordas do alphaTab: numeração, casa, altura, dedo e capotraste', () => {
  const p = pauta('\\tuning (E4 B3 G3 D3 A2 E2) \\ts (4 4) (0.1 1.2{lf 2} 3.6).4 x.3.4 (12.1{nh}).2');
  assert.deepEqual(notasDoTempo(tempo(p)).sort((a, b) => a.corda - b.corda), [{ corda: 1, casa: 0, midi: 64 }, { corda: 2, casa: 1, midi: 60, dedo: 1 }, { corda: 6, casa: 3, midi: 43 }]);
  assert.deepEqual(notasDoTempo(tempo(p, 1)).map((n) => [n.corda, n.morta]), [[3, true]]);
  assert.equal(notasDoTempo(tempo(p, 2))[0].midi, 76); // a casa apertada, não o som do harmônico
  assert.deepEqual(daPauta(p), { tipo: 'cordas', afinacao: [64, 59, 55, 50, 45, 40], capo: 0 });
  const c = pauta('\\tuning (G2 D2 A1 E1) \\capo 2 \\ts (4 4) 3.4.1');
  assert.deepEqual(notasDoTempo(tempo(c)), [{ corda: 4, casa: 3, midi: 33 }]);
  assert.equal(daPauta(c).capo, 2);
  assert.deepEqual(notasDoTempo(null), []);
});
test('teclado e bateria do alphaTab', () => {
  const t = pauta('\\instrument 0 \\tuning piano \\ts (4 4) (C4 E4 G4).1');
  assert.equal(daPauta(t).tipo, 'teclas');
  assert.deepEqual(notasDoTempo(tempo(t)).map((n) => n.midi).sort(), [60, 64, 67]);
  const b = pauta('\\instrument percussion \\ts (4 4) (36 42 91).4 (92 51).4 r.2');
  assert.equal(daPauta(b).tipo, 'bateria');
  assert.deepEqual(notasDoTempo(tempo(b)).map((n) => pecaDe(n.midi).peca).sort(), ['bumbo', 'caixa', 'chimbal']);
  assert.deepEqual(notasDoTempo(tempo(b, 1)).map((n) => n.midi).sort(), [46, 51]);
  assert.deepEqual(notasDoTempo(tempo(b, 2)), []);
});
test('nomes das notas', () => {
  assert.deepEqual([60, 61, 69].map((m) => nomeNota(m, 'nome')), ['Dó', 'Dó#', 'Lá']);
  assert.deepEqual([60, 61, 69].map((m) => nomeNota(m)), ['C', 'C#', 'A']);
});
test('janela de casas só anda quando precisa', () => {
  assert.equal(janela(1, 7, [3, 5]), 1);
  assert.equal(janela(1, 7, [0]), 1);
  const a = janela(1, 7, [9]); assert.ok(a <= 9 && a + 6 >= 9);
  for (const c of [8, 9, 10, 11]) if (c >= a && c <= a + 6) assert.equal(janela(a, 7, [c]), a);
  assert.equal(janela(8, 7, [2]), 1);
  const b = janela(1, 7, [6], [9]); assert.ok(b <= 6 && b + 6 >= 9); // já abre para a próxima
  assert.equal(janela(1, 7, [3], [15]), 1); // longe demais: fica onde a mão está
  assert.equal(janela(1, 7, [24]), 18);
  let ini = 1, mudou = 0; for (const c of [5, 7, 5, 8, 7, 5, 8, 7]) { const n = janela(ini, 7, [c]); if (n !== ini) mudou++; ini = n; } assert.ok(mudou <= 1);
});
test('extensão do teclado cobre as notas e cabe na tela', () => {
  for (const [a, b, w] of [[60, 72, 360], [40, 84, 360], [60, 61, 1200], [28, 107, 800]]) { const e = extensao(a, b, w); assert.ok(e.de <= a && e.ate > b && e.de % 12 === 0 && e.tecla >= 21 && e.ate - e.de >= 24); }
});
test('acende, apaga e não recria o desenho', () => {
  const i = instrumento({ tipo: 'cordas', afinacao: [64, 59, 55, 50, 45, 40], nomes: 'nome' }), la = [{ corda: 2, casa: 1, midi: 60 }, { corda: 5, casa: 0, midi: 45 }];
  i.mostrar(la, [{ corda: 6, casa: 3, midi: 43 }]);
  assert.deepEqual(textos(i.el, 'agora', 'on').sort(), ['Dó', 'Lá']);
  assert.deepEqual(textos(i.el, 'proxima', 'on'), ['Sol']);
  assert.equal(i.el.acha('corda', 'on').length, 2);
  const antes = criados, pulsos = () => i.el.acha('agora').reduce((a, m) => a + (m.filhos[0].pulsos || 0), 0), p0 = pulsos();
  i.mostrar(la, [{ corda: 6, casa: 3, midi: 43 }]); assert.equal(pulsos(), p0); // mesma lista: nada a acender de novo
  i.mostrar([...la]); assert.equal(pulsos(), p0 + 2); // nota repetida
  i.mostrar(la.map((x, k) => ({ ...x, segue: k === 0 }))); assert.equal(pulsos(), p0 + 3); // a que já soava não pisca
  for (let k = 0; k < 500; k++) i.mostrar([{ corda: 1 + k % 6, casa: k % 20, midi: 40 + k % 20 }], [{ corda: 1 + (k + 1) % 6, casa: 3, midi: 50 }]);
  assert.equal(criados, antes);
  i.mostrar([]);
  assert.equal(i.el.acha('marca', 'on').length, 0);
});
test('troca de instrumento, canhoto, capotraste e nomes', () => {
  const i = instrumento({ tipo: 'cordas', afinacao: [43, 38, 33, 28] });
  i.mostrar([{ corda: 4, casa: 0, midi: 28 }]);
  i.espelhar(true); assert.ok(i.el.classes.has('canhoto')); assert.deepEqual(textos(i.el, 'agora', 'on'), ['E']); // continua aceso
  i.mudar({ tipo: 'cordas', afinacao: [64, 59, 55, 50, 45, 40], capo: 3 });
  assert.equal(i.el.acha('corda').length, 6); assert.equal(i.el.acha('capo').length, 1); assert.equal(i.el.acha('casa')[0].textContent, '1');
  i.el.filhos[1].on_click(); i.mostrar([{ corda: 1, casa: 2, midi: 69 }]); assert.deepEqual(textos(i.el, 'agora', 'on'), ['Lá']);
  i.mudar({ tipo: 'teclas' }); i.mostrar([{ midi: 60 }], [{ midi: 62 }]);
  assert.equal(i.el.acha('tecla', 'on').length, 1); assert.equal(i.el.acha('tecla', 'proxima').length, 1);
  i.mostrar([{ midi: 96 }]); assert.equal(i.el.acha('tecla', 'on').length, 1); // fora da extensão: o teclado cresce
  i.mudar({ tipo: 'bateria' }); i.mostrar([{ midi: 36 }, { midi: 46 }], [{ midi: 38 }]);
  assert.deepEqual(i.el.acha('peca', 'on').length, 2); assert.equal(i.el.acha('peca', 'proxima').length, 1);
  assert.equal(pecaDe(60).nome, 'Bongô'); assert.equal(pecaDe(200).peca, 'outra');
  i.mostrar([], null); assert.equal(i.el.acha('on').length, 0);
});
