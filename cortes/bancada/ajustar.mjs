// `centro` fica fora de propósito: ele mudaria o meio do botão de sensibilidade por uma diferença que não se repete fora do gerador.
// Procura os AJUSTES do decidir() na parte "escolha", um de cada vez até parar de melhorar: node ajustar.mjs <perfis.jsonl> <pasta dados/e>
import fs from 'node:fs'; import path from 'node:path'; import { decidir, AJUSTES } from '../cortes.js';
const [arq, pasta] = process.argv.slice(2), L = fs.readFileSync(arq, 'utf8').trim().split('\n').map(l => JSON.parse(l)).map(l => ({ ...l, g: JSON.parse(fs.readFileSync(path.join(pasta, l.nome + '.json'), 'utf8')).musicas.filter(m => m.end - m.start >= 60) }));
/** Pontos: música achada vale 1, borda certa até 1 a mais (cai com o erro), falsa ou partida desconta 1. */
export function nota(A, opts) {
  let s = 0, n = 0;
  for (const { perfil, g } of L) {
    const P = decidir(perfil, opts, A), u = P.map(() => 0); n += g.length;
    for (const m of g) {
      let q = 0, b; P.forEach((p, i) => { const c = Math.max(0, Math.min(p.end, m.end) - Math.max(p.start, m.start)), v = c / (Math.max(p.end, m.end) - Math.min(p.start, m.start)); if (c > 10) u[i]++; if (v > q) { q = v; b = p; } });
      if (q >= .5) { const e = (x, l) => 1 / (1 + (x / l) ** 2); s += 1 + .5 * e(b.start - m.start, 1) + .5 * e(b.end - m.end, 1.5); }
      s -= Math.max(0, P.filter(p => Math.min(p.end, m.end) - Math.max(p.start, m.start) > 10).length - 1);
    }
    s -= u.filter(x => !x).length + u.filter(x => x > 1).length;
  }
  return s / n;
}
const G = { troca: [15, 25, 35, 45, 60, 80, 110, 150, 200, 260], pico: [0, .3, .5, .7, .8, .9, 1], estalo: [2, 4, 6, 9, 13], antes: [0, .05, .1, .2, .3], depois: [0, .1, .2, .3, .4], alcance: [1.5, 2, 3, 4, 6], contagem: [2, 3, 4, 5, 6], cedo: [.25, .35, .45, .55, .65, .8, 1], minimo: [.05, .12, .2, .3] };
let A = { ...AJUSTES }, m = nota(A); console.log('antes', m.toFixed(4));
for (let mudou = true; mudou;) { mudou = false; for (const k in G) for (const v of G[k]) { const x = nota({ ...A, [k]: v }); if (x > m + 1e-4) { m = x; A = { ...A, [k]: v }; mudou = true; } } }
console.log('depois', m.toFixed(4), JSON.stringify(A));
