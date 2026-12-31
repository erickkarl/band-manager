// O que o índice e a busca precisam fazer exatamente igual: palavras, n-gramas e o formato em que a letra é guardada.

// Cada letra vira a forma simples (sem acento, minúscula). 0 separa palavras, 1 é ignorado (apóstrofo, acento solto).
const SIMPLES = new Uint16Array(65536)
for (let c = 0; c < 65536; c++) {
  if (c >= 0xd800 && c <= 0xdfff) continue
  const s = String.fromCharCode(c)
  if (/[\u0300-\u036f'’`´\u200b]/.test(s)) { SIMPLES[c] = 1; continue }
  const f = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (/^[\p{L}\p{N}]/u.test(f)) SIMPLES[c] = f.charCodeAt(0)
}
// A transcrição escreve de um jeito, a letra de outro.
const TROCAS = [['para', 'pra'], ['esta', 'ta'], ['estou', 'to'], ['estava', 'tava'], ['estao', 'tao'], ['because', 'cause'], ['voces', 'voce'], ['okay', 'ok']]

const w = new Uint16Array(64)
function codigo(n) {
  let i = 0, m = n
  if (w[0] === 104 && n > 2) i = 1 // h mudo
  if (m > 3 && w[m - 1] === 115) m-- // s final
  let h = 0x811c9dc5, antes = 0
  for (; i < m; i++) {
    let c = w[i]
    if (c === 121) c = 105; else if (c === 122) c = 115; else if (c === 107) c = 99 // y=i, z=s, k=c
    if (c === antes) continue // letra dobrada
    antes = c
    h = Math.imul(h ^ c, 0x01000193); h ^= h >>> 15
  }
  return h | 0
}
const TROCA = new Map(TROCAS.map(([a, b]) => { const c = s => { for (let i = 0; i < s.length; i++) w[i] = s.charCodeAt(i); return codigo(s.length) }; return [c(a), c(b)] }))

/** Códigos das palavras de um texto. `latinas` recebe a parte (0..1) das letras que são do alfabeto latino. */
export function codigos(texto, maximo = 4000) {
  const v = new Int32Array(Math.min(maximo, (texto.length >> 1) + 1)); let k = 0, n = 0, l = 0, lat = 0, dentro = false
  for (let i = 0; i <= texto.length && k < v.length; i++) {
    const c = i < texto.length ? texto.charCodeAt(i) : 32
    if (c === 91) dentro = true // [01:23.45] ou [Refrão]
    else if (c === 93) { dentro = false; continue } else if (c === 10) dentro = false
    const s = dentro ? 0 : SIMPLES[c]
    if (s === 1) continue
    if (s) { l++; if (s < 0x250) lat++; if (n < 40) w[n++] = s; continue }
    if (n) { const h = codigo(n); v[k++] = TROCA.get(h) ?? h; n = 0 }
  }
  return { v: v.subarray(0, k), latinas: l ? lat / l : 0 }
}

// Marcas de um texto: pares de palavras a até 2 posições (aguentam uma palavra trocada, a mais ou a menos) e trios.
// Cada marca são 40 bits: pasta (8) + balde (18) + conferência (14).
export const PASTAS = 256, BALDES = 1 << 18
const mistura = h => { h = Math.imul(h ^ h >>> 16, 0x85ebca6b); h = Math.imul(h ^ h >>> 13, 0xc2b2ae35); return h ^ h >>> 16 }
export function marcas(v, emitir) {
  for (let i = 0; i + 1 < v.length; i++) {
    const a = v[i], b = v[i + 1], m = mistura(Math.imul(a, 0x9e3779b1) + 0x51ed27)
    let h = mistura(m + b | 0); emitir(h >>> 24, (h & 0xffffff) * 256 + (mistura(h ^ Math.imul(b, 31) ^ a) & 255), i, 2)
    if (i + 2 >= v.length) continue
    const c = v[i + 2]
    h = mistura(m + c | 0); emitir(h >>> 24, (h & 0xffffff) * 256 + (mistura(h ^ Math.imul(c, 31) ^ a) & 255), i, 2)
    h = mistura(mistura(m + b | 0) + Math.imul(c, 0x27d4eb2f) + 7 | 0); emitir(h >>> 24, (h & 0xffffff) * 256 + (mistura(h ^ c ^ Math.imul(a, 17)) & 255), i, 3)
  }
}

// ------------------------------------------------ letra guardada
// Quase sempre a letra com tempos repete a simples: guarda-se a simples e só os tempos.
const TEMPO = /^\s*\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]\s?(.*)$/
const seg = m => Number(m[1]) * 6000 + Number(m[2]) * 100 + Math.round(Number('0.' + (m[3] ?? 0)) * 100)
export function guardar(simples, tempos) {
  simples = (simples ?? '').replace(/\r\n?/g, '\n').replace(/\0/g, ''); tempos = (tempos ?? '').replace(/\r\n?/g, '\n').replace(/\0/g, '')
  if (!tempos.trim()) return simples
  const cheias = simples.split('\n').map(l => l.trim()).filter(Boolean), t = []; let i = 0, antes = 0
  for (const l of tempos.split('\n')) {
    if (!l.trim()) continue
    const m = TEMPO.exec(l), s = m && seg(m)
    if (!m || s < antes || (m[4].trim() && m[4].trim() !== cheias[i++])) return simples + '\0' + tempos
    t.push((s - antes).toString(36) + (m[4].trim() ? '' : '-')); antes = s
  }
  return i === cheias.length ? simples + '\0\0' + t.join(' ') : simples + '\0' + tempos
}
export function lerGuardada(g) {
  const i = g.indexOf('\0'); if (i < 0) return { plain: g, synced: null }
  const plain = g.slice(0, i)
  if (g[i + 1] !== '\0') return { plain, synced: g.slice(i + 1) }
  const cheias = plain.split('\n').map(l => l.trim()).filter(Boolean); let k = 0, s = 0
  const synced = g.slice(i + 2).split(' ').map(x => {
    s += parseInt(x, 36); const d = (n, z = 2) => String(n).padStart(z, '0')
    return `[${d(Math.floor(s / 6000))}:${d(Math.floor(s / 100) % 60)}.${d(s % 100)}]` + (x.endsWith('-') ? '' : ' ' + cheias[k++])
  }).join('\n')
  return { plain, synced }
}

/** Título sem acento, parênteses nem sufixo (" - Ao Vivo"), num número: é por ele que a base acha uma música pelo nome. */
export function chaveTitulo(t) {
  const n = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'`´]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, '')
  t = String(t ?? '')
  const s = n(t.replace(/\s*[([{][^)\]}]*[)\]}]/g, ' ').split(/\s+[-–—]\s+/)[0]) || n(t)
  let a = 0x811c9dc5, b = 5381
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b, 33) ^ c }
  return (b & 0x1fffff) * 4294967296 + (a >>> 0)
}
