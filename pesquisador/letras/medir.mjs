// Mede a busca na base de verdade: corta pedaços de letras, estraga como a transcrição estraga e procura.
//   node medir.mjs [quantas músicas, padrão 400] [semente]      (BM_LETRAS aponta a base)
// Metade das buscas é feita fingindo que a música não está na base: ali o certo é não responder.
// --repertorio mede só a comparação com uma lista de 40 músicas (confiancaRepertorio), sem procurar na base inteira.
// Os pesos de `confianca` são recalculados com colher.mjs e ajustar.mjs.
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { buscar, letraDe, resumo, trios, cobre, confianca } from '../letras.mjs'
import { palavras, compararLetra } from '../../musica/musica.js'
import { confiancaRepertorio } from '../fatos.mjs'

const quantas = Number(process.argv[2]) || 400; let s = Number(process.argv[3]) || 1
const r = () => { s = Math.imul(s ^ s >>> 15, 2246822519) + 0x6d2b79f5 | 0; return ((s ^ s >>> 14) >>> 0) / 4294967296 }, um = v => v[Math.floor(r() * v.length)]
const d = new DatabaseSync(path.join(process.env.BM_LETRAS, 'faixas.sqlite'), { readOnly: true }), total = d.prepare('SELECT MAX(id) AS n FROM faixas').get().n
const pega = d.prepare('SELECT id, titulo, artista, letra, doc FROM faixas WHERE id >= ? LIMIT 1')
const PT = new Set('que nao voce uma meu minha pra eu mais tudo quando ela ele com'.split(' ')), EN = new Set('the you and my your me is it that on in of to'.split(' '))
const idioma = p => { const n = c => p.filter(x => c.has(x)).length / p.length, a = n(PT), b = n(EN); return a > 0.08 && a > b * 1.5 ? 'pt' : b > 0.1 && b > a * 1.5 ? 'en' : '' }
const musicas = { pt: [], en: [] }, vistos = new Set()
for (let i = 0; (musicas.pt.length < quantas / 2 || musicas.en.length < quantas / 2) && i < quantas * 200; i++) {
  const f = pega.get(Math.floor(r() * total)); if (!f || vistos.has(f.doc)) continue; vistos.add(f.doc)
  const { plain } = letraDe(f), p = palavras(plain), l = p.length >= 60 && idioma(p); if (l && musicas[l].length < quantas / 2) musicas[l].push({ ...f, plain, p, l })
}
const vocab = { pt: musicas.pt.flatMap(m => m.p), en: musicas.en.flatMap(m => m.p) }, LETRAS = 'aeiourstnmldcp'
const torta = w => { const v = [...w], i = Math.floor(r() * v.length), x = r(); if (x < 0.4) v[i] = um(LETRAS); else if (x < 0.7) v.splice(i, 1); else v.splice(i, 0, um(LETRAS)); return v.join('') || w }
// metade dos erros é palavra que some, metade é trocada: por uma parecida ou por outra comum da língua; às vezes sobra uma
const estragar = (p, l, erro) => p.flatMap(w => { const x = r(); return x < erro * 0.45 ? [] : x < erro ? [r() < 0.5 ? torta(torta(w)) : um(vocab[l])] : r() < 0.03 ? [w, um(vocab[l])] : [w] })
// --conversa põe fala de ensaio antes e depois da letra
const FALAS = ['vamos de novo do começo mais devagar', 'presta atenção na virada aí', 'o baixo entra junto com a bateria', 'tá bom um dois três e', 'peraí que eu errei a entrada do refrão', 'o som da guitarra tá muito alto abaixa um pouco', 'agora sim vai de novo', 'vocês querem parar pra tomar água', 'a gente passa mais uma vez beleza', 'então bora', 'quem que puxa essa', 'acho que ficou melhor assim', 'faz só a voz agora', 'segura esse acorde até o final', 'não não é na outra parte', 'mais uma e a gente vai embora']
const fala = () => process.argv.includes('--conversa') ? Array.from({ length: 5 }, () => um(FALAS)).join(' ') + ' ' : ''
const casos = [], tempos = []
const lista = [...musicas.pt, ...musicas.en]
if (process.argv.includes('--repertorio')) {
  const pontos = [] // [erro, está na lista?, confiança, acertou?]
  for (const m of lista) for (const erro of [0.2, 0.35, 0.5, 0.65]) {
    const n = 40 + Math.floor(r() * 81), ini = Math.floor(r() * Math.max(1, m.p.length - n)), T = estragar(m.p.slice(ini, ini + n), m.l, erro)
    const v = [m, ...Array.from({ length: 40 }, () => um(musicas[m.l])).filter(x => x !== m && x.titulo !== m.titulo)].map(x => ({ x, c: compararLetra(T, x.plain) })).sort((a, b) => b.c.pares + b.c.ordem - a.c.pares - a.c.ordem), fora = v.find(y => y.x !== m)
    pontos.push([erro, true, confiancaRepertorio(v[0].c), v[0].x === m], [erro, false, confiancaRepertorio(fora.c), false])
  }
  console.log('erro   na lista e aceita (>=0.6)   na lista, aceita outra   fora da lista e aceita')
  for (const e of [0.2, 0.35, 0.5, 0.65]) { const a = pontos.filter(p => p[0] === e && p[1]), b = pontos.filter(p => p[0] === e && !p[1]), q = (v, f) => (100 * v.filter(f).length / v.length).toFixed(1) + '%'; console.log(`${e}   ${q(a, p => p[3] && p[2] >= 0.6)}   ${q(a, p => !p[3] && p[2] >= 0.6)}   ${q(b, p => p[2] >= 0.6)}`) }
  process.exit()
}
lista.forEach(m => {
  const t = trios(m.plain)
  for (const erro of [0.2, 0.35, 0.5, 0.65]) for (const falta of [false, true]) {
    const n = 40 + Math.floor(r() * 81), ini = Math.floor(r() * Math.max(1, m.p.length - n)), texto = fala() + estragar(m.p.slice(ini, ini + n), m.l, erro).join(' ') + ' ' + fala(), t0 = performance.now()
    const a = buscar(texto, { quantas: 5, bruto: true, ...(falta ? { sem: { trios: t, titulo: m.titulo }, candidatos: 120 } : {}) }); if (!falta) tempos.push(performance.now() - t0)
    const certa = x => x.docs.includes(m.doc) || cobre(t, trios(letraDe({ letra: d.prepare('SELECT letra FROM faixas WHERE doc = ? LIMIT 1').get(x.docs[0]).letra }).plain)), pos = falta ? -1 : a.findIndex(certa)
    casos.push({ m, l: m.l, erro, falta, pos, a: a[0], n })
  }
})
const conf = c => c.a ? confianca(c.a) : 0
const teste = casos, pct = (a, b) => b ? (100 * a / b).toFixed(1).padStart(5) + '%' : '-'
console.log(`base: ${JSON.stringify(resumo())}\n${lista.length} músicas; ${teste.length} buscas medidas`)
console.log('idioma erro  certa em 1º  entre 5  | aceita e certa  aceita e errada | desconhecida aceita (>=0.6)')
for (const l of ['pt', 'en']) for (const e of [0.2, 0.35, 0.5, 0.65]) {
  const c = teste.filter(c => c.l === l && c.erro === e), s = c.filter(c => !c.falta), f = c.filter(c => c.falta)
  console.log(`${l}     ${String(e).padEnd(5)}   ${pct(s.filter(c => c.pos === 0).length, s.length)}     ${pct(s.filter(c => c.pos >= 0).length, s.length)}  |     ${pct(s.filter(c => c.pos === 0 && conf(c) >= 0.6).length, s.length)}          ${pct(s.filter(c => c.pos !== 0 && conf(c) >= 0.6).length, s.length)}      |      ${pct(f.filter(c => conf(c) >= 0.6).length, f.length)}`)
}
console.log('confiança dada -> certa de verdade:'); for (const [a, b] of [[0, 0.1], [0.1, 0.25], [0.25, 0.4], [0.4, 0.6], [0.6, 0.8], [0.8, 0.95], [0.95, 1.01]]) { const c = teste.filter(c => conf(c) >= a && conf(c) < b); console.log(`  ${a}-${Math.min(b, 1)}: ${c.length} buscas, ${pct(c.filter(c => c.pos === 0).length, c.length)}`) }
console.log('aceitas quando a música "não estava" (confira se não é outra gravação da mesma):'); for (const c of teste.filter(c => c.falta && conf(c) >= 0.6).slice(0, 25)) console.log(`  ${c.m.titulo} | ${c.m.artista}  ->  ${c.a.title} | ${c.a.artist}  (erro ${c.erro}, pares ${c.a.pares}, ordem ${c.a.ordem}, confiança ${conf(c).toFixed(2)})`)
const curtos = teste.filter(c => !c.falta && c.n < 60); console.log(`trechos de 40 a 59 palavras: certa em 1º ${pct(curtos.filter(c => c.pos === 0).length, curtos.length)}`)
tempos.sort((a, b) => a - b); console.log(`tempo por busca: mediana ${tempos[tempos.length >> 1].toFixed(0)} ms, 95% até ${tempos[Math.floor(tempos.length * 0.95)].toFixed(0)} ms; memória ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`)
