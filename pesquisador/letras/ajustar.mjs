// Recalcula os pesos de `confianca` (letras.mjs) com metade dos casos de colher.mjs e mede na outra metade.
//   node ajustar.mjs casos1.jsonl casos2.jsonl ...
import fs from 'node:fs'
import { confianca } from '../letras.mjs'
const C = process.argv.slice(2).flatMap(f => fs.readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l))).filter(c => c.v.length)
const X = v => [1, v.ordem, v.peso, v.folga, v.inteiro, Math.log1p(v.provas)], sig = z => 1 / (1 + Math.exp(-z)), vezes = (x, w) => x.reduce((s, a, i) => s + a * w[i], 0)
// como em buscar(): o texto todo, se dá certeza; senão, a janela mais segura
const escolhe = (c, conf) => conf(c.v[0]) >= 0.9 ? c.v[0] : c.v.reduce((m, v) => conf(v) > conf(m) ? v : m)
const metade = k => C.filter((_, i) => (i >> 2) % 2 === k), prova = metade(1)
let w = [-8, 2, 4, 9, 5, 0.7]
for (let volta = 0; volta < 6; volta++) { // a janela escolhida depende dos pesos
  const D = metade(0).map(c => escolhe(c, v => sig(vezes(X(v), w)))).map(v => ({ x: X(v), y: v.ok ? 1 : 0 }))
  for (let k = 0; k < 15000; k++) { const g = w.map(() => 0); for (const { x, y } of D) { const e = sig(vezes(x, w)) - y; for (let i = 0; i < g.length; i++) g[i] += e * x[i] } w = w.map((a, i) => a - g[i] / D.length - (i ? 0.0004 * a : 0)) }
}
console.log(`${C.length} casos\npesos (constante, ordem, peso, folga, inteiro, ln(1+provas)): ${w.map(x => x.toFixed(2)).join(' ')}\ncom os pesos que estão em letras.mjs:`)
const pct = (v, f) => v.length ? `${(100 * v.filter(f).length / v.length).toFixed(1)}% de ${v.length}` : '-', a = c => { const v = escolhe(c, confianca); return { ok: v.ok, sim: confianca(v) >= 0.6, v } }
for (const inteira of [true, false]) for (const conversa of [false, true]) {
  const g = prova.filter(c => c.inteira === inteira && c.conversa === conversa), tem = g.filter(c => !c.falta)
  console.log(`${inteira ? 'letra inteira' : 'pedaço'}${conversa ? ' com conversa' : ''}: certa e aceita com 0, 20, 35, 50 e 65% de erro: ${[0, 0.2, 0.35, 0.5, 0.65].map(e => pct(tem.filter(c => c.erro === e), c => a(c).ok && a(c).sim)).join(', ')} | aceita a errada: ${pct(tem, c => !a(c).ok && a(c).sim)} | desconhecida aceita: ${pct(g.filter(c => c.falta), c => a(c).sim)}`)
}
for (const c of prova.filter(c => c.falta && a(c).sim)) console.log(`  ${c.nome} -> ${a(c).v.nome} (${confianca(a(c).v)})`)
