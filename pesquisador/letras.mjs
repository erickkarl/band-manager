// Que música é esta? Procura um pedaço de letra mal transcrito na base local (letras/indexar.mjs), sem IA e sem rede.
//   buscar(texto) -> [{ title, artist, duration, id, pares, ordem, confianca, artistas, faixas }], da mais provável para a menos
// Uma busca lê poucos MB do disco; na memória só ficam os arquivos abertos.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
import { codigos, marcas, lerGuardada, chaveTitulo, BALDES } from './letras/texto.mjs'
import { compararLetra, palavras, mesmoArtista, mesmoTitulo, outraVersao } from '../musica/musica.js'

const PASTA = () => process.env.BM_LETRAS || path.join(import.meta.dirname, 'letras', 'base')
let base = null

export function disponivel(pasta = PASTA()) { return fs.existsSync(path.join(pasta, 'base.json')) }
function abrir(pasta = PASTA()) {
  const quando = fs.statSync(path.join(pasta, 'base.json')).mtimeMs
  if (base?.pasta === pasta && base.quando === quando) return base
  fechar() // base trocada por outra mais nova com o serviço no ar
  const abre = f => fs.openSync(path.join(pasta, f), 'r')
  base = {
    pasta, quando, resumo: JSON.parse(fs.readFileSync(path.join(pasta, 'base.json'), 'utf8')), marcas: new Map(), letras: new Map(), local: abre('local.bin'), doc: abre('doc.bin'), abre,
    d: new DatabaseSync(path.join(pasta, 'faixas.sqlite'), { readOnly: true }),
  }
  base.porDoc = base.d.prepare('SELECT id, titulo, artista, album, duracao, letra, doc FROM faixas WHERE doc = ? LIMIT 400')
  base.porChave = base.d.prepare('SELECT id, titulo, artista, album, duracao, letra, doc FROM faixas WHERE chave = ? LIMIT 3000')
  base.porId = base.d.prepare('SELECT id, titulo, artista, album, duracao, letra, doc FROM faixas WHERE id = ?')
  return base
}
export function fechar() {
  if (!base) return
  for (const f of [base.local, base.doc, ...base.marcas.values(), ...base.letras.values()]) fs.closeSync(f)
  base.d.close(); base = null
}
const ler = (fd, n, pos) => { const b = Buffer.allocUnsafe(n), k = fs.readSync(fd, b, 0, n, pos); return k === n ? b : b.subarray(0, k) }
const arquivo = (m, k, nome) => { if (!m.has(k)) m.set(k, base.abre(nome)); return m.get(k) }

/** Textos que têm a marca, ou null quando ela é comum demais para ajudar (ou não existe). */
function lista(p, h) {
  const fd = arquivo(base.marcas, p, `marcas/${p}.bin`), balde = h >>> 14, conf = h & 0x3fff
  const c = ler(fd, 8, balde * 4), ini = c.readUInt32LE(0), fim = c.readUInt32LE(4); if (fim === ini) return null
  const b = ler(fd, fim - ini, (BALDES + 1) * 4 + ini); let o = 0
  const vi = () => { let v = 0, s = 0, x; do { x = b[o++]; v += (x & 127) * 2 ** s; s += 7 } while (x > 127); return v }
  while (o < b.length) {
    const k = b.readUInt16LE(o), q = k & 3; o += 2; const meu = k >>> 2 === conf
    if (k >>> 2 > conf) return null
    if (q < 3) { if (meu) return Array.from({ length: q }, (_, i) => b.readUIntLE(o + 3 * i, 3)); o += 3 * q; continue }
    const n = vi(); if (!meu) { for (let i = 0; i < n; i++) while (b[o++] > 127); continue }
    const v = new Array(n); let a = 0; for (let i = 0; i < n; i++) v[i] = a += vi()
    return v
  }
  return null
}
function guardada(letra) {
  const l = ler(base.local, 8, letra * 8).readDoubleLE(0), eu = Math.floor(l / 2 ** 44), resto = l - eu * 2 ** 44, i = resto % 64, pos = (resto - i) / 64
  const fd = arquivo(base.letras, eu, `letras-${eu}.bin`), t = ler(fd, 4, pos).readUInt32LE(0), b = zlib.zstdDecompressSync(ler(fd, t, pos + 4)), n = b.readUInt32LE(0)
  let o = 4 + 4 * n; for (let k = 0; k < i; k++) o += b.readUInt32LE(4 + 4 * k)
  return lerGuardada(b.toString('utf8', o, o + b.readUInt32LE(4 + 4 * i)))
}
const faixa = r => ({ title: r.titulo, artist: r.artista, album: r.album, duration: Math.round(r.duracao) || null, id: r.id, letra: r.letra, doc: r.doc })

// Trios de palavras de uma letra; duas letras são a mesma música se a menor está quase toda na maior.
export function trios(t) { const s = new Set(); marcas(codigos(t, 1500).v, (p, h, i, tam) => { if (tam === 3) s.add(p * 4294967296 + h) }); return s }
export function cobre(a, b, quanto = 0.5) { if (a.size > b.size) [a, b] = [b, a]; if (a.size < 12) return false; let n = 0; for (const x of a) if (b.has(x)) n++; return n / a.size > quanto }

// a gravação de nome mais simples: procurar por "X (Fulano Remix)" acharia outro remix, e não a original
const limpa = v => [...v].sort((a, b) => outraVersao(a.title) - outraVersao(b.title) || a.title.length - b.title.length)[0]
const NINGUEM = /various artists|v[áa]rios artistas|unknown|desconhecido|karaok|tribute|cover/i // não é quem canta

/**
 * Quanto confiar, 0..1. Pesos de letras/ajustar.mjs, com letras corrompidas como a transcrição corrompe.
 * Conta pares diferentes, não repetidos, e quanto do texto todo a letra explica: um refrão de frase comum não basta.
 */
export function confianca({ pares, ordem, peso, folga, inteiro, provas }) {
  const z = -8.13 + 2.33 * ordem + 3.82 * peso + 9.37 * folga + 4.51 * inteiro + 0.66 * Math.log1p(provas)
  // quase nada em sequência, ou só num canto do texto: no máximo um palpite
  return Math.min(pares < 0.12 && peso < 0.05 ? 0.3 : pares < 0.12 || inteiro < 0.12 ? 0.55 : 0.99, Math.round(1000 / (1 + Math.exp(-z))) / 1000)
}

// Conversa de ensaio antes ou depois do canto também se parece com alguma letra e esconde a música. Quando o texto inteiro
// não dá certeza, procura também em janelas dele e fica com a que teve a resposta mais segura.
const JANELA = 45, PASSO = 25, JANELAS = 14
// `inteiro` diz quanto do texto todo a letra sustenta: uma frase comum repetida no refrão enche a janela, mas não o resto.
export function buscar(texto, o = {}) {
  o = { ...o, todo: palavras(texto).slice(0, 400) }
  const tudo = procurar(texto, o), p = String(texto ?? '').split(/\s+/).filter(Boolean); if (!disponivel() || tudo[0]?.confianca >= 0.9 || p.length < JANELA + 10) return tudo
  let melhor = tudo; const passo = Math.max(PASSO, Math.ceil((p.length - JANELA) / (JANELAS - 1)))
  for (let i = 0; i < p.length - PASSO; i += passo) { const v = procurar(p.slice(i, i + JANELA).join(' '), o); if ((v[0]?.confianca ?? 0) > (melhor[0]?.confianca ?? 0)) melhor = v }
  return melhor
}
// `sem` ({ trios, titulo }) faz de conta que essa música não está na base, nem outra gravação dela nem pot-pourri que a
// contenha: é como medir.mjs vê o que acontece com música desconhecida.
export function procurar(texto, { quantas = 8, candidatos = 30, bruto = false, sem = null, todo = null } = {}) {
  if (!disponivel()) return []
  abrir()
  const { v } = codigos(String(texto ?? ''), 700); if (v.length < 6) return []
  const N = base.resumo.textos, pontos = new Map(), vistas = new Set(); let maximo = 0
  marcas(v, (p, h, i, tam) => {
    const k = p * 4294967296 + h; if (vistas.has(k)) return; vistas.add(k)
    const l = lista(p, h), peso = l ? Math.log(N / l.length) * (tam === 3 ? 1.5 : 1) : 0
    if (!l) { maximo += tam === 3 ? 0 : 3; return } // marca que nenhuma letra tem: conta contra, pouco
    maximo += peso; for (const d of l) pontos.set(d, (pontos.get(d) ?? 0) + peso)
  })
  // os melhores pelo peso das marcas; depois a comparação fina, palavra a palavra
  let corte = 0; const melhores = []
  for (const [d, s] of pontos) if (s > corte) { melhores.push([d, s]); if (melhores.length > 400) { melhores.sort((a, b) => b[1] - a[1]); melhores.length = candidatos; corte = melhores.at(-1)[1] } }
  melhores.sort((a, b) => b[1] - a[1]); melhores.length = Math.min(melhores.length, candidatos)
  const T = palavras(texto).slice(0, 400), grupos = []
  for (const [d, s] of melhores) {
    const linhas = base.porDoc.all(d).map(faixa); if (!linhas.length) continue
    const { plain } = guardada(linhas[0].letra); if (sem && (linhas.some(l => mesmoTitulo(l.title, sem.titulo)) || cobre(sem.trios, trios(plain), 0.12))) continue
    const c = compararLetra(T, plain)
    const x = { ...c, peso: maximo ? s / maximo : 0, linhas, plain, nota: c.pares + c.ordem + (maximo ? s / maximo : 0) }
    // mesma música: título igual ou letra que se cobre (regravação com outro título)
    const trio = trios(plain), ch = new Set(linhas.map(l => chaveTitulo(l.title))), g = grupos.find(g => [...ch].some(k => g.ch.has(k)) || cobre(trio, g.trio))
    if (g) { g.itens.push(x); for (const k of ch) g.ch.add(k) } else grupos.push({ ch, trio, itens: [x] })
  }
  for (const g of grupos) { g.itens.sort((a, b) => b.nota - a.nota); g.nota = g.itens[0].nota }
  grupos.sort((a, b) => b.nota - a.nota)
  const saida = grupos.slice(0, quantas).map((g, i) => {
    const m = g.itens[0], rival = grupos[i ? 0 : 1]?.nota ?? 0, folga = Math.max(-1, Math.min(1, (g.nota - rival) / Math.max(g.nota, 0.01)))
    // quem canta: os artistas com essa letra, do que aparece em mais discos para o que aparece em menos
    // título: o da maioria; faixa com nome trocado no LRCLIB não batiza a música
    let faixas = g.itens.filter(x => x.nota >= m.nota * 0.75).flatMap(x => x.linhas); const por = new Map(), nomes = new Map()
    for (const f of faixas) { const k = chaveTitulo(f.title); nomes.set(k, (nomes.get(k) ?? 0) + (outraVersao(f.title) ? 0.3 : 1)) }
    const maioria = [...nomes].sort((a, b) => b[1] - a[1])[0][0]; faixas = faixas.filter(f => chaveTitulo(f.title) === maioria)
    for (const f of faixas) { const k = f.artist.toLowerCase(), a = por.get(k) ?? { artist: f.artist, n: 0, faixas: [] }; a.n += (outraVersao(f.title) ? 0.3 : 1) * (NINGUEM.test(f.artist) ? 0.05 : 1); a.faixas.push(f); por.set(k, a) }
    const artistas = [...por.values()].sort((a, b) => b.n - a.n), doDono = artistas[0].faixas
    // nome para mostrar: o título mais comum entre as gravações dele, na escrita mais usada (sem "Remastered", "feat.")
    const serve = doDono.filter(f => !outraVersao(f.title)), quem = serve.length ? serve : doDono, vezes = new Map(); for (const f of quem) { const k = chaveTitulo(f.title); vezes.set(k, (vezes.get(k) ?? 0) + 1) }
    const comum = [...vezes].sort((a, b) => b[1] - a[1])[0][0], iguais = quem.filter(f => chaveTitulo(f.title) === comum), r = iguais[0], escritas = new Map()
    for (const f of iguais) { const t = f.title.trim(), k = /[([]| - |feat/i.test(t) ? 0.01 : 1; escritas.set(t, (escritas.get(t) ?? 0) + k) }
    const nome = [...escritas].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0]
    const o = { title: nome, artist: r.artist, duration: r.duration, id: r.id, pares: m.pares, ordem: m.ordem, novos: m.novos, provas: m.provas, inteiro: !todo || todo.length <= T.length ? m.novos : i ? 0 : compararLetra(todo, m.plain).novos, peso: m.peso, folga, n: T.length }
    return { ...o, confianca: confianca(o), url: 'https://lrclib.net/api/get/' + r.id, artistas: artistas.slice(0, 12).map(a => { const f = limpa(a.faixas); return { artist: a.artist, title: f.title, n: Math.round(a.n * 10) / 10, duration: f.duration, id: f.id } }), ...(bruto ? { docs: g.itens.map(x => x.linhas[0].doc) } : {}) }
  })
  return saida
}

/** Faixas pelo nome. Sem artista, todas com o título; as que são ao vivo, karaokê etc. vão para o fim. */
export function porTitulo(title, artist = '') {
  if (!disponivel() || !title) return []
  abrir()
  return base.porChave.all(chaveTitulo(title)).map(faixa).filter(f => mesmoTitulo(f.title, title) && (!artist || mesmoArtista(f.artist, artist)))
    .sort((a, b) => outraVersao(a.title, '', title) - outraVersao(b.title, '', title))
}
export function letraDe(f) {
  if (!disponivel()) return null
  abrir()
  const r = typeof f === 'object' ? f : faixa(base.porId.get(f) ?? {})
  return Number.isInteger(r.letra) ? guardada(r.letra) : null
}
/** No formato da API do LRCLIB, para o musica.js usar a base local quando o site não responde. */
export const comoLrclib = f => { const l = letraDe(f); return { id: f.id, trackName: f.title, artistName: f.artist, albumName: f.album, duration: f.duration, instrumental: false, plainLyrics: l?.plain ?? '', syncedLyrics: l?.synced ?? null } }
export const resumo = () => disponivel() ? abrir().resumo : null
