// As partes da música (introdução, versos, refrão, solo, final) tiradas dos tempos da letra. Sem IA: refrão é o
// bloco que volta, instrumental é o trecho sem voz. Parte que a letra não mostra fica de fora.
import { palavras } from '../musica/musica.js'

const TEMPO = /^\s*\[(\d+):(\d{1,2}(?:\.\d+)?)\]\s*(.*)$/
export const relogio = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const r1 = x => Math.round(x * 10) / 10

function parecidas(a, b) { // duas linhas com quase as mesmas palavras
  if (a.join() === b.join()) return true
  if (a.length < 3 || b.length < 3) return false
  const B = new Set(b); let n = 0; for (const x of new Set(a)) if (B.has(x)) n++
  return n / Math.max(new Set(a).size, B.size) >= 0.7
}

/** Linhas cantadas, com começo e fim estimado, divididas em blocos. */
export function blocos({ plain, synced }) {
  const l = []; let ultimo = null
  const linhas = String(synced ?? '').split('\n').map(x => TEMPO.exec(x)).filter(Boolean).map(m => ({ t: Number(m[1]) * 60 + Number(m[2]), p: palavras(m[3]) })).sort((a, b) => a.t - b.t) // há letras com estrofes fora de ordem
  for (const { t, p } of linhas) {
    if (ultimo && ultimo.fim === null) ultimo.fim = Math.min(t, ultimo.t + Math.max(3, ultimo.p.length * 0.8))
    if (p.length) l.push(ultimo = { t, p, fim: null })
  }
  if (!l.length) return []
  if (ultimo.fim === null) ultimo.fim = ultimo.t + Math.max(3, ultimo.p.length * 0.6)
  // estrofe nova onde a letra simples tem linha vazia (se as duas têm as mesmas linhas)
  const abre = new Set([0]); let i = 0, vazia = false; const cheias = []
  for (const x of String(plain ?? '').split('\n')) { if (!palavras(x).length) { vazia = true; continue } if (vazia) abre.add(i); vazia = false; cheias.push(x); i++ }
  if (cheias.length !== l.length) { abre.clear(); abre.add(0) }
  for (let k = 1; k < l.length; k++) if (l[k].t - l[k - 1].fim > 6) abre.add(k)
  // letra corrida, sem estrofes: corta onde começa e termina o trecho que se repete
  const ini = [...abre].sort((a, b) => a - b), grande = ini.some((x, k) => (ini[k + 1] ?? l.length) - x > 12)
  if (grande || ini.length < 3) {
    const n = l.length, igual = (a, b) => parecidas(l[a].p, l[b].p); let melhor = null
    const corrida = Array.from({ length: n + 1 }, () => new Uint16Array(n + 1))
    for (let a = n - 1; a >= 0; a--) for (let b = n - 1; b > a; b--) if (igual(a, b)) corrida[a][b] = corrida[a + 1][b + 1] + 1
    for (let a = 0; a < n; a++) {
      const v = []; for (let b = a + 1; b < n; b++) if (corrida[a][b] >= 2) v.push([b, corrida[a][b]])
      if (!v.length) continue
      const tam = Math.min(12, ...v.map(x => x[1]), v[0][0] - a), onde = [a]
      for (const [b] of v) if (b >= onde.at(-1) + tam) onde.push(b)
      const nota = onde.length > 1 && tam >= 2 ? tam * (onde.length - 1) : 0
      if (nota && (!melhor || nota > melhor.nota)) melhor = { nota, tam, onde }
    }
    if (melhor) for (const o of melhor.onde) { abre.add(o); if (o + melhor.tam < n) abre.add(o + melhor.tam) }
  }
  const c = [...abre].sort((a, b) => a - b)
  return c.map((x, k) => { const v = l.slice(x, c[k + 1] ?? l.length); return { inicio: v[0].t, fim: v.at(-1).fim, linhas: v.map(y => y.p) } })
}

export function estrutura(letra, duracao) {
  const b = blocos(letra ?? {}); if (!b.length) return []
  // blocos com a mesma letra ficam no mesmo grupo
  const grupos = []
  for (const x of b) {
    const g = grupos.find(g => { const y = g[0], [m, n] = x.linhas.length < y.linhas.length ? [x, y] : [y, x]; return m.linhas.filter(a => n.linhas.some(c => parecidas(a, c))).length / m.linhas.length >= 0.6 && n.linhas.length <= m.linhas.length * 2.5 })
    if (g) g.push(x); else grupos.push([x])
    x.g = g ?? grupos.at(-1)
  }
  const linhas = g => g.reduce((s, x) => s + x.linhas.length, 0)
  const refrao = grupos.filter(g => g.length > 1).sort((a, c) => linhas(c) - linhas(a) || c[0].inicio - a[0].inicio)[0] ?? null
  const pre = refrao && grupos.find(g => g !== refrao && g.length > 1 && g.every(x => b[b.indexOf(x) + 1]?.g === refrao))
  // estrofes curtas em seguida, que não se repetem, contam como um verso só (senão a lista vira "Verso 10")
  for (let i = 1; i < b.length; i++) {
    const a = b[i - 1], x = b[i]
    if (a.g.length === 1 && x.g.length === 1 && x.inicio - a.fim < 4 && a.linhas.length + x.linhas.length <= 8) { a.linhas.push(...x.linhas); a.fim = x.fim; b.splice(i--, 1) }
  }
  const s = []; let versos = 0, refroes = 0
  const por = (parte, inicio, nota = '') => s.push({ parte, inicio: r1(inicio), acordes: '', nota })
  if (b[0].inicio >= 3) por('Introdução', 0, `a voz entra em ${relogio(b[0].inicio)}`)
  b.forEach((x, i) => {
    const antes = b[i - 1], pausa = antes ? x.inicio - antes.fim : 0
    if (pausa >= 10) por('Instrumental', antes.fim, `${Math.round(pausa)} s sem voz`)
    if (x.g === refrao) {
      if (antes?.g === refrao && pausa < 10) { s.at(-1).nota = 'repete em seguida'; return }
      refroes++; por('Refrão', x.inicio)
    } else if (x.g === pre) por('Pré-refrão', x.inicio)
    else if (refrao && refroes >= 2 && x.g.length === 1 && b.slice(i + 1).some(y => y.g === refrao)) por('Ponte', x.inicio, 'letra que só aparece aqui')
    else por(`Verso ${++versos}`, x.inicio, x.g[0] !== x ? `mesma letra de ${relogio(x.g[0].inicio)}` : '')
  })
  if (duracao && duracao - b.at(-1).fim >= 8) por('Final', b.at(-1).fim, `${Math.round(duracao - b.at(-1).fim)} s sem voz até acabar`)
  return s
}
/** Números que as dicas usam. */
export function resumoPartes(letra, est, duracao) {
  const b = blocos(letra ?? {}); if (!b.length) return null
  const cantado = b.reduce((s, x) => s + x.fim - x.inicio, 0), n = b.reduce((s, x) => s + x.linhas.reduce((a, l) => a + l.length, 0), 0)
  return { entrada: b[0].inicio, refroes: est.filter(x => x.parte === 'Refrão').map(x => x.inicio), instrumentais: est.filter(x => x.parte === 'Instrumental'), ritmo: Math.round(n / cantado * 60), fim: b.at(-1).fim, duracao }
}
