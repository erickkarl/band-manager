// Monta a base local de letras a partir do que baixar.mjs guardou:
//   node --max-old-space-size=3000 indexar.mjs <pasta do banco> <pasta de saída> [processos, padrão 3]
// Saída (cerca de 1/7 do banco aberto; escreve numa pasta .nova e só troca no fim):
//   letras-N.bin   letras comprimidas em blocos        local.bin  letra -> onde está      doc.bin  texto -> uma letra
//   marcas/PPP.bin marca (pares e trios de palavras) -> textos que a têm; marca comum demais fica de fora
//   faixas.sqlite  faixa do LRCLIB: título, artista, álbum, duração, letra e texto        base.json   resumo
// "Texto" é a letra sem acento, pontuação e quebras: gravações e regravações com as mesmas palavras dividem um só.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { Worker, isMainThread, parentPort, workerData as W } from 'node:worker_threads'
import { DatabaseSync } from 'node:sqlite'
import { abrir } from './banco.mjs'
import { codigos, marcas, guardar, chaveTitulo, PASTAS, BALDES } from './texto.mjs'

const COMUM = 4000, MINPALAVRAS = 15, BLOCO = 32768
const TETO = 1 << 24 // textos: o índice guarda o número em 3 bytes

if (!isMainThread) await (W.fase === 'ler' ? ler() : ordenar())
else await principal()

async function ler() {
  const { VAGAS, banco, saida, folhas, atuais, porLetra, chDoc, vDoc, chLet, vLet, letDoc, docLet, local, cont, eu } = W
  const b = abrir(banco), fds = Array.from({ length: PASTAS }, (_, i) => fs.openSync(path.join(saida, 'tmp', i + '.bin'), 'a'))
  const LOTE = 4096, buf = new Uint32Array(PASTAS * LOTE * 2), n = new Int32Array(PASTAS)
  const soltar = p => { const o = p * LOTE * 2; fs.writeSync(fds[p], new Uint8Array(buf.buffer, o * 4, n[p] * 8)); n[p] = 0 }
  // já vistas neste texto: tabela com carimbo, para não limpar a cada letra
  const vistoA = new Uint32Array(1 << 15), vistoP = new Uint8Array(1 << 15), vez = new Uint32Array(1 << 15); let carimbo = 0
  const f = fs.openSync(path.join(saida, `letras-${eu}.bin`), 'w'); let bloco = [], tam = 0, pos = 0
  const fechar = () => {
    if (!bloco.length) return
    const cab = Buffer.alloc(4 + 4 * bloco.length), partes = bloco.map(x => x.t); cab.writeUInt32LE(bloco.length, 0)
    partes.forEach((p, i) => cab.writeUInt32LE(p.length, 4 + 4 * i))
    const z = zlib.zstdCompressSync(Buffer.concat([cab, ...partes]), { params: { [zlib.constants.ZSTD_c_compressionLevel]: 3 } }), t = Buffer.alloc(4); t.writeUInt32LE(z.length)
    fs.writeSync(f, t); fs.writeSync(f, z)
    bloco.forEach((x, i) => { local[x.id] = eu * 2 ** 44 + pos * 64 + i })
    pos += 4 + z.length; bloco = []; tam = 0
  }
  // número único para uma chave, dividido entre os processos: [número, sou o primeiro?]
  function numero(ch, v, k, qual) {
    let i = Number(k & BigInt(VAGAS - 1))
    for (;;) {
      const x = Atomics.compareExchange(ch, i, 0n, k)
      if (x === 0n) { const id = Atomics.add(cont, qual, 1); if (id > VAGAS * 0.93) throw new Error('letras demais para a tabela: aumente VAGAS'); Atomics.store(v, i, id + 1); return [id, true] }
      if (x === k) { let r; while (!(r = Atomics.load(v, i))); return [r - 1, false] }
      i = (i + 1) & (VAGAS - 1)
    }
  }
  const chave = (v, n) => { let a = 0x811c9dc5, c = 0x9747b28c; for (let i = 0; i < n; i++) { const x = v[i]; a = Math.imul(a ^ x, 0x01000193); a ^= a >>> 13; c = Math.imul(c ^ x, 0x5bd1e995); c ^= c >>> 15 } return BigInt.asIntN(64, BigInt(a >>> 0) << 32n | BigInt(c >>> 0)) || 1n }
  const chaveTexto = (...t) => { let a = 0x811c9dc5, c = 0x9747b28c; for (const s of t) { for (let i = 0; i < s.length; i++) { const x = s.charCodeAt(i); a = Math.imul(a ^ x, 0x01000193); c = Math.imul(c ^ x, 0x5bd1e995); c ^= c >>> 15 } a ^= 0xffff } return BigInt.asIntN(64, BigInt(a >>> 0) << 32n | BigInt(c >>> 0)) || 1n }
  for (let i; (i = Atomics.add(cont, 2, 256)) < folhas.length;) {
    for (let k = i; k < Math.min(i + 256, folhas.length); k++) {
      for (const [id, simples, tempos, , instr] of b.linhas(folhas[k], [1, 2, 3, 6])) {
        if (!(atuais[id >> 5] >>> (id & 31) & 1) || instr || !(simples || tempos)) continue
        const { v, latinas } = codigos(simples || tempos)
        // sem espaço entre palavras (chinês, japonês, tailandês) esta comparação não serve; e a banda canta em alfabeto latino
        if (v.length < MINPALAVRAS || latinas < 0.5) { Atomics.add(cont, 3, 1); continue }
        const [let_, nova] = numero(chLet, vLet, chaveTexto(simples ?? '', tempos ?? ''), 1)
        porLetra[id] = let_ + 1
        if (!nova) continue
        const g = guardar(simples || tempos.replace(/^\s*\[[^\]]*\]\s?/gm, ''), tempos)
        const [doc, primeiro] = numero(chDoc, vDoc, chave(v, v.length), 0)
        letDoc[let_] = doc
        const t = Buffer.from(g); bloco.push({ id: let_, t }); tam += t.length
        if (tam > BLOCO || bloco.length === 60) fechar()
        if (!primeiro) continue
        docLet[doc] = let_; carimbo++
        if (doc >= TETO) { Atomics.add(cont, 7, 1); continue } // não cabe no índice; ainda se acha pelo título
        marcas(v, (p, h) => {
          let j = (h ^ p * 7919) & 32767
          while (vez[j] === carimbo) { if (vistoA[j] === h && vistoP[j] === p) return; j = (j + 1) & 32767 }
          vez[j] = carimbo; vistoA[j] = h; vistoP[j] = p
          const o = (p * LOTE + n[p]) * 2; buf[o] = doc; buf[o + 1] = h
          if (++n[p] === LOTE) soltar(p)
        })
      }
    }
  }
  for (let p = 0; p < PASTAS; p++) if (n[p]) soltar(p)
  fechar(); for (const x of fds) fs.closeSync(x)
  fs.closeSync(f); parentPort.postMessage('fim')
}

async function ordenar() {
  const { saida, cont } = W
  for (let p; (p = Atomics.add(cont, 4, 1)) < PASTAS;) {
    const arq = path.join(saida, 'tmp', p + '.bin'), b = fs.readFileSync(arq), v = new BigUint64Array(b.buffer, b.byteOffset, b.length / 8)
    v.sort()
    const u = new Uint32Array(b.buffer, b.byteOffset, b.length / 4), N = v.length, inicio = new Uint32Array(BALDES + 1)
    const s = Buffer.allocUnsafe(N * 6 + 16); let o = 0, balde = 0, postos = 0
    for (let i = 0; i < N;) {
      const h = u[2 * i + 1]; let j = i + 1; while (j < N && u[2 * j + 1] === h) j++
      const q = j - i, bd = h >>> 14
      while (balde <= bd) inicio[balde++] = o
      if (q <= COMUM) {
        postos += q
        s.writeUInt16LE((h & 0x3fff) << 2 | (q > 2 ? 3 : q), o); o += 2
        if (q <= 2) for (let k = i; k < j; k++) { s.writeUIntLE(u[2 * k], o, 3); o += 3 }
        else {
          const vi = x => { while (x > 127) { s[o++] = x & 127 | 128; x >>>= 7 } s[o++] = x }
          vi(q); let a = 0; for (let k = i; k < j; k++) { const d = u[2 * k]; vi(d - a); a = d }
        }
      }
      i = j
    }
    while (balde <= BALDES) inicio[balde++] = o
    const f = fs.openSync(path.join(saida, 'marcas', p + '.bin'), 'w')
    fs.writeSync(f, new Uint8Array(inicio.buffer)); fs.writeSync(f, s, 0, o); fs.closeSync(f)
    fs.rmSync(arq)
    Atomics.add(cont, 5, postos >> 10); Atomics.add(cont, 6, N >> 10)
  }
  parentPort.postMessage('fim')
}

async function principal() {
  const [banco, destino, processos = 3] = process.argv.slice(2)
  if (!destino) { console.error('uso: node indexar.mjs <pasta do banco> <pasta de saída> [processos]'); process.exit(2) }
  const saida = path.join(destino, '.nova'), t0 = Date.now(), diga = t => console.log(`[${Math.round((Date.now() - t0) / 1000)} s] ${t}`)
  fs.rmSync(saida, { recursive: true, force: true }); fs.mkdirSync(path.join(saida, 'tmp'), { recursive: true }); fs.mkdirSync(path.join(saida, 'marcas'))
  const sab = (T, n) => new T(new SharedArrayBuffer(n * T.BYTES_PER_ELEMENT))
  const b = abrir(banco), tf = b.tabela('tracks'), tl = b.tabela('lyrics')
  diga('procurando as folhas')
  // achar as folhas lê o arquivo inteiro aos saltos: fica guardado ao lado do banco para uma segunda vez
  const guardado = path.join(banco, 'folhas.json'), bin = n => { const x = fs.readFileSync(path.join(banco, n)); return new Int32Array(x.buffer.slice(x.byteOffset, x.byteOffset + x.length)) }
  let ff, fl, maior = 0, faixas = 0, atuais
  if (fs.existsSync(guardado)) { ({ maior, faixas } = JSON.parse(fs.readFileSync(guardado, 'utf8'))); ff = bin('folhas-f.bin'); fl = bin('folhas-l.bin'); const x = bin('atuais.bin'); atuais = sab(Uint32Array, x.length); atuais.set(new Uint32Array(x.buffer)) } else {
    ff = b.folhas(tf.raiz); fl = b.folhas(tl.raiz); diga(`${ff.length} folhas de faixas, ${fl.length} de letras`)
    for (const [id] of b.linhas(fl.at(-1), [3])) maior = Math.max(maior, id)
    atuais = sab(Uint32Array, (maior >> 5) + 1)
    for (const f of ff) for (const [, l] of b.linhas(f, [8])) if (l > 0 && l <= maior) { atuais[l >> 5] |= 1 << (l & 31); faixas++ }
    for (const [n, v] of [['folhas-f.bin', ff], ['folhas-l.bin', fl], ['atuais.bin', atuais]]) fs.writeFileSync(path.join(banco, n), new Uint8Array(v.buffer))
    fs.writeFileSync(guardado, JSON.stringify({ maior, faixas }))
  }
  if (process.env.BM_AMOSTRA) fl = fl.subarray(0, Number(process.env.BM_AMOSTRA)) // para testar com um pedaço
  const folhas = sab(Int32Array, fl.length); folhas.set(fl)
  diga(`${faixas} faixas com letra, maior letra ${maior}`)
  // tabelas de repetidas: umas 6 em cada 10 faixas têm letra só delas
  const VAGAS = 1 << Math.max(12, Math.ceil(Math.log2(faixas * 0.8)))
  const c = {
    VAGAS, banco, saida, folhas, atuais, porLetra: sab(Int32Array, maior + 1), chDoc: sab(BigInt64Array, VAGAS), vDoc: sab(Int32Array, VAGAS), chLet: sab(BigInt64Array, VAGAS), vLet: sab(Int32Array, VAGAS),
    letDoc: sab(Int32Array, VAGAS), docLet: sab(Int32Array, VAGAS), local: sab(Float64Array, VAGAS), cont: sab(Int32Array, 8),
  }
  const fase = nome => Promise.all(Array.from({ length: Number(processos) }, (_, eu) => new Promise((ok, erro) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { ...c, fase: nome, eu } }); w.on('error', erro); w.on('exit', x => x ? erro(new Error('saiu com ' + x)) : ok())
  })))
  const aviso = setInterval(() => diga(`folhas ${Math.min(c.cont[2], fl.length)}/${fl.length}, letras ${c.cont[1]}, textos ${c.cont[0]}, fora ${c.cont[3]}, fora do índice ${c.cont[7]}, pastas ordenadas ${Math.min(c.cont[4], PASTAS)}`), 30000)
  await fase('ler')
  const [docs, letras] = c.cont; diga(`${letras} letras, ${docs} textos diferentes`)
  fs.writeFileSync(path.join(saida, 'local.bin'), new Uint8Array(c.local.buffer, 0, letras * 8))
  fs.writeFileSync(path.join(saida, 'doc.bin'), new Uint8Array(c.docLet.buffer, 0, docs * 4))

  const d = new DatabaseSync(path.join(saida, 'faixas.sqlite'))
  d.exec('PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-400000; CREATE TABLE faixas (id INTEGER PRIMARY KEY, chave INTEGER, doc INTEGER, letra INTEGER, titulo TEXT, artista TEXT, album TEXT, duracao REAL); BEGIN')
  const ins = d.prepare('INSERT OR IGNORE INTO faixas VALUES (?, ?, ?, ?, ?, ?, ?, ?)'); let guardadas = 0
  for (const f of ff) for (const [id, titulo, artista, album, dur, l] of b.linhas(f, [1, 3, 5, 7, 8])) {
    const x = l > 0 && l <= maior ? c.porLetra[l] : 0; if (!x || !titulo) continue
    ins.run(id, chaveTitulo(titulo), c.letDoc[x - 1], x - 1, titulo.slice(0, 200), String(artista ?? '').slice(0, 200), String(album ?? '').slice(0, 200), dur); guardadas++
  }
  d.exec('COMMIT'); diga(`${guardadas} faixas guardadas`)
  d.exec('CREATE INDEX por_chave ON faixas (chave); CREATE INDEX por_doc ON faixas (doc)'); d.close(); diga('índices das faixas prontos')
  await fase('ordenar'); clearInterval(aviso)
  fs.rmSync(path.join(saida, 'tmp'), { recursive: true })
  let origem = {}; try { origem = JSON.parse(fs.readFileSync(path.join(banco, 'origem.json'), 'utf8')) } catch {}
  fs.writeFileSync(path.join(saida, 'base.json'), JSON.stringify({ versao: 1, textos: docs, letras, faixas: guardadas, marcas: c.cont[6] * 1024, guardadas: c.cont[5] * 1024, comum: COMUM, origem: origem.url ?? '', criada: new Date().toISOString() }))
  for (const f of fs.readdirSync(destino)) if (f !== '.nova') fs.rmSync(path.join(destino, f), { recursive: true })
  for (const f of fs.readdirSync(saida).sort((a, b) => (a === 'base.json') - (b === 'base.json'))) fs.renameSync(path.join(saida, f), path.join(destino, f)) // base.json por último: é o sinal de pronta
  fs.rmSync(saida, { recursive: true }); diga('pronto')
}
