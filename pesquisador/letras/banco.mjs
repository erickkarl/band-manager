// Lê o banco SQLite guardado por baixar.mjs (páginas em blocos comprimidos). Só o que o índice precisa: percorrer
// uma tabela inteira na ordem em que está gravada. Formato: https://www.sqlite.org/fileformat.html
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const PAGINA = 4096, POR_BLOCO = 64, UTIL = PAGINA, MAXLOCAL = UTIL - 35, MINLOCAL = Math.floor((UTIL - 12) * 32 / 255) - 23

export function abrir(pasta, { blocos = 160 } = {}) {
  const fd = fs.openSync(path.join(pasta, 'paginas.bin'), 'r'), p = fs.readFileSync(path.join(pasta, 'posicoes.bin'))
  const pos = new Float64Array(p.buffer, p.byteOffset, p.length / 8), cache = new Map()
  function bloco(i) {
    let b = cache.get(i); if (b) return b
    const n = pos[i + 1] - pos[i], cru = Buffer.allocUnsafe(n); fs.readSync(fd, cru, 0, n, pos[i])
    b = { m: cru.readBigUInt64LE(0), d: n > 8 ? zlib.zstdDecompressSync(cru.subarray(8)) : Buffer.alloc(0), onde: null }
    b.onde = new Int32Array(POR_BLOCO).fill(-1)
    for (let k = 0, j = 0; k < POR_BLOCO; k++) if (b.m >> BigInt(k) & 1n) b.onde[k] = PAGINA * j++
    if (cache.size >= blocos) cache.delete(cache.keys().next().value) // o mais antigo: a leitura é quase em ordem
    cache.set(i, b)
    return b
  }
  function pagina(n) { // páginas contam de 1
    const b = bloco(Math.floor((n - 1) / POR_BLOCO)), o = b.onde[(n - 1) % POR_BLOCO]
    if (o < 0) throw new Error('página de índice: ' + n)
    return b.d.subarray(o, o + PAGINA)
  }
  let vp = 0
  function varint(b, i) {
    let v = 0
    for (let k = 0; k < 8; k++) { const x = b[i++]; v = v * 128 + (x & 127); if (x < 128) { vp = i; return v } }
    vp = i + 1; return v * 256 + b[i]
  }
  // devolve [colunas pedidas] de cada linha da folha; para de seguir as páginas extras quando já tem o que precisa
  function* linhas(n, quer) {
    const b = pagina(n), c0 = n === 1 ? 100 : 0
    if (b[c0] !== 13) throw new Error('não é folha: ' + n)
    const q = b.readUInt16BE(c0 + 3), ate = Math.max(...quer)
    for (let k = 0; k < q; k++) {
      const total = varint(b, b.readUInt16BE(c0 + 8 + 2 * k)), id = varint(b, vp), ini = vp
      let local = total
      if (total > MAXLOCAL) { const x = MINLOCAL + (total - MINLOCAL) % (UTIL - 4); local = x <= MAXLOCAL ? x : MINLOCAL }
      let corpo = b.subarray(ini, ini + local), prox = local < total ? b.readUInt32BE(ini + local) : 0
      const cab = varint(corpo, 0), tipos = []; let i = vp
      while (i < cab && tipos.length <= ate) { tipos.push(varint(corpo, i)); i = vp }
      const tam = t => t >= 12 ? (t - 12) >> 1 : [0, 1, 2, 3, 4, 6, 8, 8, 0, 0][t]
      let fim = cab; for (const t of tipos) fim += tam(t)
      if (fim > corpo.length) {
        const partes = [corpo]; let n = corpo.length
        while (prox && n < fim) { const e = pagina(prox); prox = e.readUInt32BE(0); partes.push(Buffer.from(e.subarray(4, Math.min(PAGINA, 4 + total - n)))); n += partes.at(-1).length }
        corpo = Buffer.concat(partes)
      }
      const r = [id]; let o = cab
      for (let c = 0; c < tipos.length; c++) {
        const t = tipos[c], z = tam(t)
        if (quer.includes(c)) r.push(t === 0 ? null : t === 8 ? 0 : t === 9 ? 1 : t === 7 ? corpo.readDoubleBE(o) : t < 7 ? corpo.readIntBE(o, Math.min(z, 6)) : t & 1 ? corpo.toString('utf8', o, o + z) : null)
        o += z
      }
      while (r.length <= quer.length) r.push(null) // colunas criadas depois da linha
      yield r
    }
  }
  /** Páginas-folha de uma tabela, na ordem das chaves. */
  function folhas(raiz) {
    const saida = []
    const descer = n => {
      const b = pagina(n), c0 = n === 1 ? 100 : 0
      if (b[c0] === 13) return void saida.push(n)
      if (b[c0] !== 5) throw new Error(`página ${n} do tipo ${b[c0]}`)
      const filhos = [], q = b.readUInt16BE(c0 + 3)
      for (let k = 0; k < q; k++) filhos.push(b.readUInt32BE(b.readUInt16BE(c0 + 12 + 2 * k)))
      filhos.push(b.readUInt32BE(c0 + 8))
      // os filhos de uma mesma página estão todos no mesmo nível: basta abrir um para saber se já são folhas
      if (pagina(filhos[0])[0] === 13) for (const f of filhos) saida.push(f)
      else for (const f of filhos) descer(f)
    }
    descer(raiz)
    return Int32Array.from(saida)
  }
  function tabela(nome) {
    for (const n of folhas(1)) for (const [, tipo, t, raiz, sql] of linhas(n, [0, 1, 3, 4])) if (tipo === 'table' && t === nome) return { raiz, sql }
    throw new Error('sem a tabela ' + nome)
  }
  return { linhas, folhas, tabela }
}
