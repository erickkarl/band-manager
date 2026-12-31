// Colhe casos para recalibrar `confianca` (ajustar.mjs): pedaços e letras inteiras, estragados, com e sem conversa, e
// metade fingindo que a música não está na base. Guarda só medidas e títulos, nenhuma letra.
//   node colher.mjs <músicas por idioma> <semente> <saida.jsonl>      (BM_LETRAS aponta a base)
import path from 'node:path'; import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { procurar, letraDe, trios, cobre } from '../letras.mjs'
import { palavras } from '../../musica/musica.js'
const quantas = Number(process.argv[2]), sem0 = Number(process.argv[3]), saida = process.argv[4]; let s = sem0
const r = () => { s = Math.imul(s ^ s >>> 15, 2246822519) + 0x6d2b79f5 | 0; return ((s ^ s >>> 14) >>> 0) / 4294967296 }, um = v => v[Math.floor(r() * v.length)]
const d = new DatabaseSync(path.join(process.env.BM_LETRAS, 'faixas.sqlite'), { readOnly: true }), total = d.prepare('SELECT MAX(id) AS n FROM faixas').get().n
const pega = d.prepare('SELECT id, titulo, artista, letra, doc FROM faixas WHERE id >= ? LIMIT 1')
const L = { pt: new Set('que nao voce uma meu minha pra eu mais tudo quando ela ele com'.split(' ')), en: new Set('the you and my your me is it that on in of to'.split(' ')), es: new Set('que no tu una mi yo el la los las con por como muy'.split(' ')) }
const idioma = p => { const q = Object.entries(L).map(([k, c]) => [k, p.filter(x => c.has(x)).length / p.length]).sort((a, b) => b[1] - a[1]); return q[0][1] > .08 && q[0][1] > q[1][1] * 1.3 ? q[0][0] : '' }
const mus = { pt: [], en: [], es: [] }, vistos = new Set()
for (let i = 0; Object.values(mus).some(v => v.length < quantas) && i < quantas * 600; i++) {
  const f = pega.get(Math.floor(r() * total)); if (!f || vistos.has(f.doc)) continue; vistos.add(f.doc)
  const { plain } = letraDe(f), p = palavras(plain), l = p.length >= 60 && idioma(p); if (l && mus[l].length < quantas) mus[l].push({ ...f, plain, p, l })
}
const vocab = Object.fromEntries(Object.entries(mus).map(([k, v]) => [k, v.flatMap(m => m.p)])), LETRAS = 'aeiourstnmldcp'
const torta = w => { const v = [...w], i = Math.floor(r() * v.length), x = r(); if (x < 0.4) v[i] = um(LETRAS); else if (x < 0.7) v.splice(i, 1); else v.splice(i, 0, um(LETRAS)); return v.join('') || w }
const estragar = (p, l, e) => p.flatMap(w => { const x = r(); return x < e * 0.45 ? [] : x < e ? [r() < 0.5 ? torta(torta(w)) : um(vocab[l])] : r() < 0.03 ? [w, um(vocab[l])] : [w] })
const FALAS = ['vamos de novo do começo mais devagar', 'presta atenção na virada aí', 'o baixo entra junto com a bateria', 'tá bom um dois três e', 'peraí que eu errei a entrada do refrão', 'o som da guitarra tá muito alto abaixa um pouco', 'agora sim vai de novo', 'vocês querem parar pra tomar água', 'a gente passa mais uma vez beleza', 'então bora', 'quem que puxa essa', 'acho que ficou melhor assim', 'faz só a voz agora', 'segura esse acorde até o final', 'não não é na outra parte', 'mais uma e a gente vai embora']
const fala = () => Array.from({ length: 4 }, () => um(FALAS)).join(' ')
const W = 45, out = fs.createWriteStream(saida)
let k = 0
for (const m of Object.values(mus).flat()) {
  const t = trios(m.plain)
  for (const inteira of [true, false]) for (const falta of [true, false]) {
    const erro = um([0, .2, .35, .5, .65]), conversa = r() < .4, n = 40 + Math.floor(r() * 81), ini = Math.floor(r() * Math.max(1, m.p.length - n))
    let T = estragar(inteira ? m.p.slice(0, 380) : m.p.slice(ini, ini + n), m.l, erro).join(' '); if (conversa) T = fala() + ' ' + T + ' ' + fala()
    const o = { quantas: 3, bruto: true, todo: palavras(T).slice(0, 400), ...(falta ? { sem: { trios: t, titulo: m.titulo }, candidatos: 120 } : {}) }, p = T.split(/\s+/).filter(Boolean), v = []
    const certa = x => x.docs.includes(m.doc) || cobre(t, trios(letraDe({ letra: d.prepare('SELECT letra FROM faixas WHERE doc = ? LIMIT 1').get(x.docs[0]).letra }).plain))
    const por = (a, j) => a && v.push({ j, pares: a.pares, ordem: a.ordem, novos: a.novos, provas: a.provas, inteiro: a.inteiro, peso: a.peso, folga: a.folga, n: a.n, ok: !falta && certa(a), nome: a.title + ' | ' + a.artist })
    por(procurar(T, o)[0], -1)
    const passo = Math.max(25, Math.ceil((p.length - W) / 13)); if (p.length >= W + 10) for (let i = 0; i < p.length - 25; i += passo) por(procurar(p.slice(i, i + W).join(' '), o)[0], i)
    out.write(JSON.stringify({ q: sem0 + '-' + (k >> 2), nome: m.titulo + ' | ' + m.artista, l: m.l, inteira, falta, erro, conversa, palavras: p.length, v }) + '\n'); k++
  }
}
out.end()
