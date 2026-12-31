// Baixa a cópia pública do banco do LRCLIB (https://lrclib.net/db-dumps) já descompactando.
//   node baixar.mjs <url do .sqlite3.gz | ultimo> <pasta de saída> [GB livres mínimos, padrão 25]
// Aberto, o banco passa de 145 GB. Aqui ele fica em blocos de 64 páginas comprimidos com zstd, sem as páginas de
// índice (que não usamos): cerca de um terço. Quem lê é banco.mjs. Se a conexão cai, repete só o pedaço que faltou.
import fs from 'node:fs'
import path from 'node:path'
import { once } from 'node:events'
import { promisify } from 'node:util'
import zlib from 'node:zlib'

const LISTA = 'https://lrclib-db-dumps.bu3nnyut4y9jfkdg.workers.dev'
const AGENTE = { 'user-agent': 'BandManager/0.2' }
export const PAGINA = 4096, POR_BLOCO = 64
const comprimir = promisify(zlib.zstdCompress), nivel = { params: { [zlib.constants.ZSTD_c_compressionLevel]: 1 } }

let [url, pasta, minimo = 25] = process.argv.slice(2)
if (!pasta) { console.error('uso: node baixar.mjs <url | ultimo> <pasta> [GB livres mínimos]'); process.exit(2) }
if (url === 'ultimo') { // a "classic" traz só faixas e letras e tem metade do tamanho da completa
  const l = (await (await fetch(LISTA, { headers: AGENTE })).json()).objects.map(o => o.key).filter(k => k.includes('-classic-')).sort()
  url = 'https://db-dumps.lrclib.net/' + l.at(-1)
}
console.log(url)
fs.mkdirSync(pasta, { recursive: true })
const dados = fs.createWriteStream(path.join(pasta, 'paginas.bin'), { highWaterMark: 1 << 24 }), posicoes = []
const gz = zlib.createGunzip({ chunkSize: 1 << 18 })
let lido = 0, total = Infinity, escrito = 0, aberto = 0
const t0 = Date.now(), livre = () => { const s = fs.statfsSync(pasta); return s.bavail * s.bsize / 1e9 }
const aviso = setInterval(() => {
  console.log(`${(lido / 1e9).toFixed(1)}/${(total / 1e9).toFixed(1)} GB baixados, ${(aberto / 1e9).toFixed(1)} GB abertos, ${(escrito / 1e9).toFixed(1)} GB no disco, ${livre().toFixed(0)} GB livres, ${Math.round((Date.now() - t0) / 1000)} s`)
  if (livre() < minimo) { fs.rmSync(path.join(pasta, 'paginas.bin'), { force: true }); console.error(`disco abaixo de ${minimo} GB livres: parei e apaguei`); process.exit(1) }
}, 20000)

// Quatro pedaços por vez, entregues em ordem: uma conexão só fica bem abaixo da rede e do processador.
const PEDACO = 24 << 20
async function pedaco(i) {
  for (let quedas = 0; ;) {
    try {
      const r = await fetch(url, { headers: { ...AGENTE, range: `bytes=${i}-${i + PEDACO - 1}` }, signal: AbortSignal.timeout(180000) })
      if (r.status !== 206) throw new Error('HTTP ' + r.status)
      total = Number(r.headers.get('content-range').split('/')[1])
      return Buffer.from(await r.arrayBuffer())
    } catch (e) {
      if (++quedas > 20) { console.error('desisti:', e.message); process.exit(1) }
      console.log('queda:', e.message); await new Promise(r => setTimeout(r, Math.min(60000, 1000 * 2 ** quedas)))
    }
  }
}
async function rede() {
  const vindo = [pedaco(0)]; let proximo = PEDACO
  while (vindo.length) {
    const b = await vindo.shift()
    while (vindo.length < 4 && proximo < total) { vindo.push(pedaco(proximo)); proximo += PEDACO }
    lido += b.length
    for (let i = 0; i < b.length; i += 1 << 20) if (!gz.write(b.subarray(i, i + (1 << 20)))) await once(gz, 'drain')
  }
  gz.end()
}
// bloco = [máscara de 8 bytes: páginas guardadas][zstd das páginas guardadas]
async function guardar(b) {
  const n = Math.ceil(b.length / PAGINA), fica = Buffer.alloc(b.length); let m = 0n, k = 0
  for (let i = 0; i < n; i++) if (b[i * PAGINA] !== 0x0a) { m |= 1n << BigInt(i); b.copy(fica, k * PAGINA, i * PAGINA, (i + 1) * PAGINA); k++ }
  const c = Buffer.alloc(8); c.writeBigUInt64LE(m)
  return Buffer.concat([c, k ? await comprimir(fica.subarray(0, k * PAGINA), nivel) : Buffer.alloc(0)])
}
const fila = []
const tirar = async () => { const b = await fila.shift(); posicoes.push(escrito); escrito += b.length; if (!dados.write(b)) await once(dados, 'drain') }
rede()
const TAM = PAGINA * POR_BLOCO; let atual = Buffer.allocUnsafe(TAM), n = 0
for await (const b of gz) {
  aberto += b.length
  for (let i = 0; i < b.length;) {
    const k = Math.min(TAM - n, b.length - i); b.copy(atual, n, i, i + k); n += k; i += k
    if (n === TAM) { fila.push(guardar(atual)); atual = Buffer.allocUnsafe(TAM); n = 0; if (fila.length >= 12) await tirar() }
  }
}
if (n) fila.push(guardar(atual.subarray(0, n)))
while (fila.length) await tirar()
posicoes.push(escrito)
dados.end(); await once(dados, 'finish'); clearInterval(aviso)
fs.writeFileSync(path.join(pasta, 'posicoes.bin'), new Uint8Array(Float64Array.from(posicoes).buffer))
fs.writeFileSync(path.join(pasta, 'origem.json'), JSON.stringify({ url, em: new Date().toISOString(), abertos: aberto }))
console.log(`pronto em ${Math.round((Date.now() - t0) / 1000)} s: ${(aberto / 1e9).toFixed(1)} GB abertos em ${(escrito / 1e9).toFixed(1)} GB`)
