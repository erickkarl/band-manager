// Fila de pedidos do Band Manager: ler, conferir e publicar. Também abre páginas da web com as regras do contrato.
// O serviço (servico.mjs) usa as funções; à mão:  node fila.mjs listar | mostrar <id> | apoio <id> | identificar <id> |
//   comparar <id> ["Título|Artista"...] | original "<título>" "<artista>" | abrir <url> [n] [texto] | video <url> | publicar <arquivo>
import fs from 'node:fs'
import path from 'node:path'
import dns from 'node:dns/promises'
import net from 'node:net'

export const BASE = () => path.resolve(process.env.BM_FILA || process.env.BM_QUEUE || path.join(import.meta.dirname, '..', 'data', 'fila'))
export const pedidos = () => path.join(BASE(), 'pedidos'), respostas = () => path.join(BASE(), 'respostas')
const INST = ['voz', 'guitarra', 'violao', 'baixo', 'bateria', 'percussao', 'teclado', 'sopro', 'outro', '']
const KIND = ['partitura', 'tablatura', 'cifra', 'letra', 'tutorial', 'audio', 'outro']
export const ACORDE = /^[A-G][#b]?(m|min|maj|M|dim|aug|sus|add|º|°|ø|\+|-)?[0-9]{0,2}(M|maj|sus|add|b|#|\(|\)|\+|-|[0-9])*(\/[A-G0-9][#b]?[0-9]?)?$/
export const ler = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\ufeff/, ''))
export const idBom = id => typeof id === 'string' && /^[\w.-]{1,120}$/.test(id) && !id.includes('..')
export const pedido = id => { if (!idBom(id)) throw new Error('id inválido'); return ler(path.join(pedidos(), id + '.json')) }

/** Pedidos sem resposta: identificar primeiro (há gente esperando), depois os mais antigos. */
export function pendentes() {
  let l; try { l = fs.readdirSync(pedidos()) } catch { return [] }
  return l.filter(f => f.endsWith('.json') && idBom(f.slice(0, -5)) && !fs.existsSync(path.join(respostas(), f))).flatMap(f => {
    let desde; try { desde = fs.statSync(path.join(pedidos(), f)).mtimeMs } catch { return [] } // cancelado agora
    const o = { id: f.slice(0, -5), desde }; try { o.tipo = ler(path.join(pedidos(), f)).tipo } catch { o.erro = 'JSON inválido' }
    return [o]
  }).sort((a, b) => (a.tipo === 'identificar' ? 0 : 1) - (b.tipo === 'identificar' ? 0 : 1) || a.desde - b.desde)
}
/** Confere e grava a resposta (.tmp e depois troca o nome: o app nunca lê pela metade). Devolve os erros. */
export function publicar(r, ped) {
  const erros = idBom(r?.id) ? conferir(r, ped) : ['id inválido']; if (erros.length) return erros
  fs.mkdirSync(respostas(), { recursive: true })
  const tmp = path.join(respostas(), r.id + '.tmp'); fs.writeFileSync(tmp, JSON.stringify(r, null, 2) + '\n'); fs.renameSync(tmp, path.join(respostas(), r.id + '.json'))
  return []
}

export function conferir(r, ped) {
  const e = [], t = x => typeof x === 'string', nt = x => x === null || t(x), nn = x => x === null || (typeof x === 'number' && Number.isFinite(x))
  const http = u => { try { return /^https?:$/.test(new URL(u).protocol) } catch { return false } }
  if (r.id !== ped.id) e.push('id diferente do pedido')
  if (r.tipo !== ped.tipo) e.push('tipo diferente do pedido')
  if (!Array.isArray(r.duvidas) || !r.duvidas.every(t)) e.push('duvidas deve ser lista de textos')
  if (ped.tipo === 'identificar') {
    if (!Array.isArray(r.resultados)) return [...e, 'resultados ausente']
    const quer = (ped.trechos ?? []).map(x => String(x.trecho)).sort().join(), tem = r.resultados.map(x => String(x.trecho)).sort().join()
    if (quer !== tem) e.push(`trechos: pedido [${quer}], resposta [${tem}]`)
    const rep = new Set((ped.repertorio ?? []).map(x => x.id))
    for (const x of r.resultados) {
      if (![x.title, x.artist, x.prova, x.fonte].every(t)) e.push(`trecho ${x.trecho}: title, artist, prova e fonte são texto`)
      if (x.song_id !== null && !rep.has(x.song_id)) e.push(`trecho ${x.trecho}: song_id fora do repertório`)
      if (!(x.confianca >= 0 && x.confianca <= 1)) e.push(`trecho ${x.trecho}: confianca fora de 0..1`)
      if (x.fonte && !http(x.fonte)) e.push(`trecho ${x.trecho}: fonte não é endereço`)
      if (!x.title && x.confianca > 0.4) e.push(`trecho ${x.trecho}: sem título com confiança alta`)
    }
  } else if (ped.tipo === 'pesquisar') {
    const f = r.referencia
    if (!f) e.push('referencia ausente')
    else {
      if (!t(f.title) || !f.title) e.push('referencia.title vazio')
      if (!t(f.artist) || (!f.artist && ped.musica?.artist)) e.push('referencia.artist vazio')
      for (const k of ['album', 'key', 'time', 'tuning']) if (!nt(f[k] ?? (k in f ? null : undefined))) e.push(`referencia.${k} ausente ou inválido (use null)`)
      for (const k of ['year', 'duration', 'bpm']) if (!(k in f) || !nn(f[k])) e.push(`referencia.${k} ausente ou inválido (use null)`)
    }
    for (const k of ['estrutura', 'guias', 'materiais', 'fontes']) if (!Array.isArray(r[k])) { e.push(`${k} deve ser lista`); r[k] = [] }
    let antes = -1
    for (const x of r.estrutura) { if (!t(x.parte) || !(typeof x.inicio === 'number') || !t(x.nota)) e.push('estrutura: parte, inicio (s) e nota'); if (x.inicio < antes) e.push('estrutura fora de ordem'); antes = x.inicio
      if ('acordes' in x && !(t(x.acordes) && x.acordes.trim().split(/\s+/).every(a => !a || a === '|' || ACORDE.test(a)))) e.push(`estrutura ${x.parte}: acordes só com acordes e | ("" sem fonte)`) }
    for (const x of r.guias) {
      if (!INST.includes(x.instrument)) e.push(`guia: instrumento ${x.instrument}`)
      if (!t(x.tuning) || !t(x.resumo) || !Array.isArray(x.dicas) || !Array.isArray(x.fontes) || !x.fontes.length || !x.fontes.every(http)) e.push(`guia ${x.instrument}: campos ou fontes`)
      if (!(x.difficulty === null || (x.difficulty >= 1 && x.difficulty <= 5))) e.push(`guia ${x.instrument}: difficulty 1..5 ou null`)
    }
    const n = {}, urls = new Set(), tem = new Set(ped.tem?.materiais ?? [])
    for (const x of r.materiais) {
      if (!KIND.includes(x.kind)) e.push(`material: tipo ${x.kind}`)
      if (!INST.includes(x.instrument)) e.push(`material: instrumento ${x.instrument}`)
      if (!http(x.url)) e.push(`material: endereço ${x.url}`)
      if (![x.title, x.source, x.nota].every(t) || typeof x.verificado !== 'boolean') e.push(`material ${x.url}: title, source, nota, verificado`)
      if (urls.has(x.url) || tem.has(x.url)) e.push(`material repetido: ${x.url}`)
      urls.add(x.url)
      const k = x.kind + '|' + x.instrument; n[k] = (n[k] ?? 0) + 1
      if (n[k] > 2) e.push(`mais de 2 de ${k}`)
    }
    if (!(r.letra === null || (typeof r.letra === 'object' && t(r.letra.plain)))) e.push('letra: null ou { plain, synced, source }')
    for (const x of r.fontes) if (!t(x.name) || !http(x.url)) e.push('fonte inválida')
  } else e.push(`tipo desconhecido: ${ped.tipo}`)
  return e
}

// ---------------------------------------------------------------- páginas da web

const UA = { 'user-agent': 'BandManager/0.2' }
const FECHADOS = /(^|\.)(cifraclub\.com(\.br)?|letras\.mus\.br)$/ // recusam acesso automático (contrato): só link, verificado: false
const interno = ip => net.isIPv4(ip) ? /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|2(2[4-9]|[3-5]\d))\./.test(ip) : /^(::|fc|fd|fe[89ab]|ff)/i.test(ip)
/** Só endereço público, por https: uma página não pode mandar o serviço olhar a rede de dentro da máquina. */
export async function publico(u) {
  let x; try { x = new URL(u) } catch { return false }
  if (x.protocol !== 'https:' || x.username || x.port || !x.hostname.includes('.') || net.isIP(x.hostname.replace(/[[\]]/g, ''))) return false
  const l = await dns.lookup(x.hostname, { all: true }).catch(() => []); return l.length > 0 && l.every(a => !interno(a.address))
}
async function baixar(u, ms = 20000, saltos = 4) {
  if (!(await publico(u))) throw new Error('endereço não permitido')
  const r = await fetch(u, { headers: UA, redirect: 'manual', signal: AbortSignal.timeout(ms) }), l = r.headers.get('location')
  if (r.status >= 300 && r.status < 400 && l && saltos) { await r.body?.cancel(); const v = new URL(l, u).href; if (new URL(v).host !== new URL(u).host && !(await podeAbrir(v))) throw new Error('leva a um site que não permite acesso automático'); return baixar(v, ms, saltos - 1) }
  const p = []; let n = 0; if (r.body) for await (const b of r.body) { p.push(b); if ((n += b.length) > 3e6) break }
  return { ok: r.ok, status: r.status, url: u, corpo: Buffer.concat(p).toString('utf8') }
}
const texto = h => h.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim()
const regras = new Map()
/** `tambem`: outros nomes de robô cuja proibição também vale (o conteúdo vai para uma IA, por exemplo). */
export async function podeAbrir(u, tambem = []) {
  if (FECHADOS.test(new URL(u).hostname)) return false
  const { origin, pathname, search } = new URL(u)
  let t = regras.get(origin)
  if (t === undefined) {
    const r = await baixar(origin + '/robots.txt', 12000).catch(() => null)
    if (!r || r.status >= 500 || [401, 403, 429].includes(r.status)) return false // sem saber a regra, não abre
    if (regras.size > 200) regras.clear()
    regras.set(origin, t = r.ok ? r.corpo : '')
  }
  return permitido(t, pathname + search) && tambem.every(n => permitido(t, pathname + search, n))
}
/** Texto de uma página, só se o robots.txt deixa. */
export async function abrir(u, { max = 2500, procurar, tambem } = {}) {
  if (!(await publico(u))) return { bloqueado: true, motivo: 'endereço inválido ou interno' }
  if (!(await podeAbrir(u, tambem))) return { bloqueado: true, motivo: 'bloqueado pelo site (robots.txt ou 403): não abrir por outro caminho' }
  const r = await baixar(u), t = texto(r.corpo), i = procurar ? t.toLowerCase().indexOf(String(procurar).toLowerCase()) : 0
  return { status: r.status, url: r.url, titulo: texto(r.corpo.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').slice(0, 300), texto: i < 0 ? `(não contém "${procurar}")` : t.slice(Math.max(0, i - 200), i + Math.min(max, 12000)) }
}
/** Confere um vídeo do YouTube: título, canal, duração, data e descrição. */
export async function video(u) {
  const id = /(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/.exec(u)?.[1]; if (!id) return { erro: 'endereço de vídeo inválido' }
  const url = 'https://www.youtube.com/watch?v=' + id, o = await baixar('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(url))
  if (!o.ok) return { erro: 'indisponível: HTTP ' + o.status }
  const j = JSON.parse(o.corpo), h = (await baixar(url).catch(() => ({ corpo: '' }))).corpo
  const c = k => { const m = h.match(new RegExp('"' + k + '":"((?:[^"\\\\]|\\\\.)*)"')); try { return m ? JSON.parse('"' + m[1] + '"') : '' } catch { return '' } }
  return { url, titulo: j.title, canal: j.author_name, segundos: Number(c('lengthSeconds')) || null, visualizacoes: Number(c('viewCount')) || null, publicado: c('publishDate').slice(0, 10), descricao: c('shortDescription').slice(0, 900) }
}

export function permitido(robots, caminho, nome = 'bandmanager') {
  // o grupo com o nosso nome, se houver; senão o "*". Vence a regra mais longa
  let grupo = [], proprias = [], gerais = [], fechou = true, tem = false
  for (const l of robots.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*(#.*)?$/.exec(l); if (!m) continue
    const k = m[1].toLowerCase()
    if (k === 'user-agent') { if (fechou) { grupo = []; fechou = false } grupo.push(m[2].toLowerCase()); tem ||= grupo.includes(nome) } else {
      fechou = true
      if ((k === 'allow' || k === 'disallow') && m[2]) for (const [n, v] of [[nome, proprias], ['*', gerais]]) if (grupo.includes(n)) v.push([k === 'allow', m[2]])
    }
  }
  const casa = p => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')).test(caminho)
  const v = (tem ? proprias : gerais).filter(r => casa(r[1])).sort((a, b) => b[1].length - a[1].length || b[0] - a[0])[0]
  return v ? v[0] : true
}
// ---------------------------------------------------------------- à mão

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const [cmd, arg, ...resto] = process.argv.slice(2), mostra = x => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 1))
  const f = await import('./fatos.mjs')
  if (cmd === 'listar') mostra(pendentes().map(x => ({ ...x, desde: new Date(x.desde).toISOString() })))
  else if (cmd === 'mostrar') mostra(pedido(arg))
  else if (cmd === 'apoio') { const x = await f.ficha(pedido(arg), f.criarMusica()); mostra({ ...x.r, letra: x.r.letra ? '(achada)' : null }) }
  else if (cmd === 'identificar') mostra((await f.identificar(pedido(arg))).map(x => x.r))
  else if (cmd === 'original') mostra(await f.criarMusica().referencia({ title: arg, artist: resto[0] }) ?? 'não encontrada')
  else if (cmd === 'comparar') {
    // cada trecho com a base de letras e com o repertório (ou com as hipóteses dadas)
    const { buscar } = await import('./letras.mjs'), p = pedido(arg), hip = resto.length ? resto.map(h => { const [title, artist] = h.split('|'); return { title, artist } }) : (p.repertorio ?? []).slice(0, 80)
    for (const t of p.trechos ?? []) {
      const l = []; for (const s of hip) { const c = await f.compararCom(t.texto, s); if (c) l.push({ ...c, song_id: s.id ?? null }) }
      console.log('trecho ' + t.trecho + ':')
      for (const c of [...l.sort((a, b) => b.pares - a.pares).slice(0, 5), ...buscar(t.texto, { quantas: 3 }).map(c => ({ ...c, base: true }))]) console.log(`  pares ${c.pares.toFixed(2)} ordem ${c.ordem.toFixed(2)} | ${c.title} | ${c.artist} | ${c.base ? 'base, confiança ' + c.confianca : 'song_id ' + c.song_id} | ${c.url}`)
    }
  } else if (cmd === 'abrir') mostra(await abrir(arg, { max: Number(resto[0]) || 2500, procurar: resto[1] }))
  else if (cmd === 'video') mostra(await video(arg))
  else if (cmd === 'publicar') { const r = ler(arg), e = publicar(r, pedido(r.id)); if (e.length) { console.error('NÃO PUBLICADO:\n- ' + e.join('\n- ')); process.exitCode = 1 } else mostra('publicado: ' + r.id) }
  else { console.error('uso: listar | mostrar <id> | apoio <id> | identificar <id> | comparar <id> ["Título|Artista"...] | original "<título>" "<artista>" | abrir <url> [n] [texto] | video <url> | publicar <arquivo>'); process.exitCode = 2 }
}
