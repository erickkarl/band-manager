// Fontes musicais abertas do Band Manager, sem IA e sem dependências (Node 22+, ESM).
//
//   import { criar } from './musica.js'
//   const m = criar()
//   const ref = await m.referencia({ title: 'Tempo Perdido', artist: 'Legião Urbana' })
//
// A referência é sempre a gravação original do artista original. Veja LEIA-ME.md.

const AGENTE = 'BandManager/0.2'
const MB = 'https://musicbrainz.org/ws/2/'
const DEEZER = 'https://api.deezer.com/'
const ITUNES = 'https://itunes.apple.com/search?country=BR&entity=song&'
const LRCLIB = 'https://lrclib.net/api/search?'
const ACOUSTIC = 'https://acousticbrainz.org/api/v1/low-level?recording_ids='
const SONGSTERR = 'https://www.songsterr.com/'
const CIFRAS = 'https://www.cifras.com.br/'
const HOOK = 'https://www.hooktheory.com/theorytab/view/'

// ---------------------------------------------------------------- texto

export function normal(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[’'`´]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}
const semParenteses = s => String(s ?? '').replace(/\s*[([{][^)\]}]*[)\]}]/g, ' ').trim()
const semSufixo = s => String(s ?? '').split(/\s+[-–—]\s+/)[0].trim()

function chavesTitulo(t) {
  return new Set([t, semParenteses(t), semSufixo(t), semParenteses(semSufixo(t))].map(normal).filter(Boolean))
}
export function mesmoTitulo(a, b) {
  const A = chavesTitulo(a)
  for (const k of chavesTitulo(b)) if (A.has(k)) return true
  // "Rock n Roll" x "Rock and Roll", "Pra" x "Para": compara sem as palavras que variam
  const solto = s => normal(semParenteses(semSufixo(s))).replace(/\b(and|n|e)\b/g, '').replace(/\bpra\b/g, 'para').replace(/\s+/g, '')
  return !!solto(a) && solto(a) === solto(b)
}
const LIGACAO = /^(and|feat|ft|featuring|with|com|e|y|part|participacao)\b/
const nomeArtista = s => normal(s).replace(/^(the|os|as) /, '')
export function mesmoArtista(a, b) {
  const A = nomeArtista(a), B = nomeArtista(b)
  if (!A || !B) return false
  if (A === B || A.replace(/ /g, '') === B.replace(/ /g, '')) return true
  const [c, l] = A.length < B.length ? [A, B] : [B, A]
  return l.startsWith(c + ' ') && LIGACAO.test(l.slice(c.length + 1))
}

/** Escrito quase igual ("Legiao Urbna"): até um quarto das letras diferentes. */
export function quase(a, b) {
  a = normal(semParenteses(a)).replace(/ /g, ''); b = normal(semParenteses(b)).replace(/ /g, ''); if (!a || !b) return false
  let v = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) { const w = [i]; for (let j = 1; j <= b.length; j++) w[j] = Math.min(v[j] + 1, w[j - 1] + 1, v[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); v = w }
  return v[b.length] <= Math.max(a.length, b.length) / 4
}

// O que indica que não é a gravação original. Remasterização é a mesma gravação, então passa.
const OUTRA_VERSAO = /\b(ao vivo|en vivo|live|acustic[oa]|acoustic|unplugged|remix|rmx|mix|karaoke|playback|cover|tribut[eo]|homenagem|instrumental|demo|rehearsal|ensaio|outtake|alternate|alternative|take \d+|sessions?|re ?recorded|regravac\w+|rerecorded|taylors version|(?:nova )?versao|new version|sped up|slowed|nightcore|8d|lullaby|made famous|originally performed|in the style of|edit|extended|orchestral|sinfonic\w*|a ?cappella|dub|medley|pot pourri|\d{4} version|luau)\b/
const MESMA_GRAVACAO = /\b(original|album|studio|stereo|mono|single|lp) (studio |album |stereo |mono |single )?(mix|version|take|edit)\b|\bversao (original|do album|de estudio)\b/g
export function outraVersao(titulo, extra = '', pedido = '') {
  const partes = [...String(titulo ?? '').matchAll(/[([{]([^)\]}]*)[)\]}]/g)].map(m => m[1])
  const corte = String(titulo ?? '').split(/\s+[-–—]\s+/)
  partes.push(...corte.slice(1), extra ?? '')
  const p = normal(pedido)
  if (/\S (ao vivo|en vivo|karaoke)$/.test(normal(titulo)) && !/(ao vivo|en vivo|karaoke)$/.test(p)) return true
  return partes.some(x => { const m = normal(x).replace(MESMA_GRAVACAO, ' ').match(OUTRA_VERSAO); return !!m && !p.includes(m[0]) })
}
const ALBUM_VERSAO = /\b(ao vivo|live|acustico|acoustic|unplugged|karaoke|tribut[eo]|homenagem|covers?|remix\w*|luau|multishow|rock in rio|made famous|playback)\b/
const COLETANEA = /\b(greatest hits|best of|the very best|o melhor|melhores|sucessos|hits|colet\w+|mais do mesmo|anthology|antologia|perfil|serie|colecao|collection|essenci\w+|essential|anos \d\d|years|super ?stars?|box|raridades|flashback|now thats)\b/

const ano = d => { const m = /^(\d{4})/.exec(d ?? ''); return m && +m[1] > 1880 ? +m[1] : null }
const mediana = v => { const o = v.filter(x => x > 0).sort((a, b) => a - b); return o.length ? o[(o.length - 1) >> 1] : null }

export function semelhancaLetra(a, b) {
  const pares = t => {
    const p = normal(String(t ?? '').replace(/\[[^\]]*\]/g, ' ')).split(' ').filter(Boolean)
    const s = new Set(); for (let i = 0; i + 1 < p.length; i++) s.add(p[i] + ' ' + p[i + 1])
    return s
  }
  const A = pares(a), B = pares(b)
  if (A.size < 8 || B.size < 8) return 0
  let n = 0; for (const x of A) if (B.has(x)) n++
  return n / Math.min(A.size, B.size)
}

// Compara um trecho transcrito (com erros) com uma letra. pares: 0..1, parte dos pares de palavras vizinhas que batem.
// Nos testes a música certa deu 0.32 a 0.88 e as erradas até 0.04.
export const palavras = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean)
const L0 = new Uint8Array(64), L1 = new Uint8Array(64)
function parecidas(a, b) {
  if (a === b) return true
  const m = a.length, n = b.length, maior = Math.max(m, n), teto = Math.floor(maior * 0.34)
  if (Math.min(m, n) < 4 || Math.abs(m - n) > Math.min(2, teto) || maior > 60) return false
  let v = L0, w = L1; for (let j = 0; j <= n; j++) v[j] = j
  for (let i = 1; i <= m; i++) {
    const c = a.charCodeAt(i - 1); let menor = w[0] = i
    for (let j = 1; j <= n; j++) { let x = v[j - 1] + (c === b.charCodeAt(j - 1) ? 0 : 1); if (v[j] + 1 < x) x = v[j] + 1; if (w[j - 1] + 1 < x) x = w[j - 1] + 1; w[j] = x; if (x < menor) menor = x }
    if (menor > teto) return false // já passou do limite: não precisa terminar
    const t = v; v = w; w = t
  }
  return v[n] <= teto
}
export function compararLetra(transcrito, letra) {
  const T = Array.isArray(transcrito) ? transcrito : palavras(transcrito), L = palavras(letra)
  if (T.length < 5 || !L.length) return { pares: 0, ordem: 0, novos: 0, provas: 0 }
  // cada par de palavras diferentes é comparado uma vez só
  const nT = new Map(), nL = new Map(), num = (m, v) => v.map(x => m.get(x) ?? (m.set(x, m.size), m.size - 1)), t = num(nT, T), l = num(nL, L), W = nL.size
  const igual = new Uint8Array(nT.size * W), kL = [...nL.keys()]
  let i = 0; for (const a of nT.keys()) { for (let j = 0; j < W; j++) if (parecidas(a, kL[j])) igual[i * W + j] = 1; i++ }
  let n = 0; const visto = new Map() // refrão repetido é uma prova só: `novos` conta cada par diferente uma vez
  for (let i = 0; i + 1 < t.length; i++) { const k = t[i] * nT.size + t[i + 1]; if (!visto.has(k)) { const a = t[i] * W, b = t[i + 1] * W; let tem = 0; for (let j = 0; j + 1 < l.length; j++) if (igual[a + l[j]] && igual[b + l[j + 1]]) { tem = 1; break } visto.set(k, tem) } n += visto.get(k) }
  let provas = 0; for (const x of visto.values()) provas += x
  let v = new Uint16Array(l.length + 1), w = new Uint16Array(l.length + 1)
  for (const x of t) { const a = x * W; for (let j = 1; j <= l.length; j++) w[j] = igual[a + l[j - 1]] ? v[j - 1] + 1 : v[j] > w[j - 1] ? v[j] : w[j - 1]; [v, w] = [w, v] }
  return { pares: n / (t.length - 1), ordem: v[l.length] / t.length, novos: provas / visto.size, provas }
}

// ---------------------------------------------------------------- rede

class Falha extends Error {}

function rede(fetchDado, espera) {
  const fila = new Map(), cache = new Map()
  const intervalo = { 'musicbrainz.org': 1100, 'itunes.apple.com': 350 }

  async function tentar(url, { tipo, tentativas, limite }) {
    const casa = new URL(url).host
    let erro
    for (let i = 0; i < tentativas; i++) {
      let pausa = Math.min(1100 + i * 300, 2500)
      try {
        const r = await fetchDado(url, { headers: { 'user-agent': AGENTE, accept: tipo === 'json' ? 'application/json' : 'text/html' }, signal: AbortSignal.timeout(limite) })
        if (r.ok) {
          const corpo = tipo === 'json' ? await r.json() : await r.text()
          if (tipo === 'json' && corpo?.error?.code === 4) { erro = new Falha(`${casa}: limite de pedidos`) } // Deezer responde 200 com erro
          else return corpo
        } else if (r.status === 429 || r.status >= 500) {
          erro = new Falha(`${casa}: ${r.status}`)
          const s = Number(r.headers?.get?.('retry-after'))
          if (s > 0) pausa = Math.max(pausa, Math.min(s, 15) * 1000)
        } else throw Object.assign(new Falha(`${casa}: ${r.status}`), { definitiva: true })
      } catch (e) {
        if (e.definitiva) throw e
        erro = e
      }
      if (i + 1 < tentativas) await espera(pausa)
    }
    throw erro
  }

  // Um pedido por vez em cada site, com intervalo onde o site pede.
  return function pedir(url, { tipo = 'json', tentativas = 3, limite = 12000 } = {}) {
    if (cache.has(url)) return cache.get(url)
    const casa = new URL(url).host
    const antes = fila.get(casa) ?? Promise.resolve()
    const p = antes.then(() => tentar(url, { tipo, tentativas, limite }))
    fila.set(casa, p.catch(() => {}).then(() => intervalo[casa] ? espera(intervalo[casa]) : undefined))
    cache.set(url, p)
    p.catch(() => cache.delete(url))
    if (cache.size > 300) cache.delete(cache.keys().next().value)
    return p
  }
}

// ---------------------------------------------------------------- módulo

export function criar({ fetch: f = globalThis.fetch, espera = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const pedir = rede((u, o) => f(u, o), espera)
  const calmo = (p, vazio) => p.catch(() => vazio)
  const q = encodeURIComponent
  const lucene = s => String(s).replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim()
  const mb = caminho => pedir(MB + caminho + (caminho.includes('?') ? '&' : '?') + 'fmt=json', { tentativas: 20, limite: 15000 }) // costuma responder 503 em 3 de cada 4 pedidos

  // ------------------------------------------------ buscas básicas

  async function deezerBusca(texto) {
    const d = await pedir(`${DEEZER}search?limit=50&q=${q(texto)}`)
    return (d?.data ?? []).map(x => ({
      id: x.id, title: x.title, artist: x.artist?.name ?? '', album: x.album?.title ?? '', duration: x.duration || null,
      isrc: x.isrc || null, cover: x.album?.cover_big ?? x.album?.cover_medium ?? null, link: x.link ?? `https://www.deezer.com/track/${x.id}`,
    }))
  }
  async function itunesBusca(termo, extra = '') {
    const d = await pedir(`${ITUNES}limit=100&term=${q(termo)}${extra}`)
    return (d?.results ?? []).filter(x => x.trackName).map(x => ({
      title: x.trackName, artist: x.artistName, album: String(x.collectionName ?? '').replace(/ - (Single|EP)$/, ''), year: ano(x.releaseDate),
      duration: x.trackTimeMillis ? Math.round(x.trackTimeMillis / 1000) : null,
      cover: x.artworkUrl100?.replace(/100x100bb/, '600x600bb') ?? null, link: x.trackViewUrl?.split('&uo=')[0] ?? null,
      single: / - Single$/.test(x.collectionName ?? ''),
    }))
  }
  async function lrclibBusca(title, artist) {
    const d = await pedir(`${LRCLIB}track_name=${q(semParenteses(semSufixo(title)) || title)}${artist ? `&artist_name=${q(artist)}` : ''}`)
    return Array.isArray(d) ? d : []
  }
  async function mbBusca(consulta, paginas = 1) {
    const d = await mb(`recording?limit=100&query=${q(consulta)}`)
    const lista = [...(d?.recordings ?? [])]
    for (let p = 1; p < paginas && d.count > p * 100; p++) lista.push(...((await calmo(mb(`recording?limit=100&offset=${p * 100}&query=${q(consulta)}`), null))?.recordings ?? []))
    return lista.map(r => ({
      id: r.id, title: r.title, extra: r.disambiguation ?? '', video: !!r.video, duration: r.length ? Math.round(r.length / 1000) : null,
      date: r['first-release-date'] ?? '', isrcs: r.isrcs ?? [],
      artist: (r['artist-credit'] ?? []).map(a => a.name + (a.joinphrase ?? '')).join(''), principal: r['artist-credit']?.[0]?.artist?.name ?? r['artist-credit']?.[0]?.name ?? '',
      releases: (r.releases ?? []).map(l => ({
        title: l['release-group']?.title ?? l.title, date: l.date ?? '', status: l.status ?? '',
        tipo: l['release-group']?.['primary-type'] ?? '', outros: l['release-group']?.['secondary-types'] ?? [], grupo: l['release-group']?.id ?? '',
      })),
    }))
  }
  async function gravacoesDaObra(id) {
    const lista = []
    for (let p = 0, total = 1; p * 100 < total && p < 10; p++) {
      const d = await mb(`recording?work=${id}&limit=100&offset=${p * 100}&inc=artist-credits`)
      total = d?.['recording-count'] ?? 0
      lista.push(...(d?.recordings ?? []))
    }
    return lista.map(r => ({ id: r.id, title: r.title, extra: r.disambiguation ?? '', date: r['first-release-date'] ?? '', artist: (r['artist-credit'] ?? []).map(a => a.name + (a.joinphrase ?? '')).join(''), principal: r['artist-credit']?.[0]?.artist?.name ?? '', releases: [] }))
  }
  const doArtista = (r, artist) => mesmoArtista(r.artist, artist) || mesmoArtista(r.principal, artist)

  // ------------------------------------------------ candidatas

  async function candidatas(texto) {
    const t = String(texto ?? '').trim()
    if (!t) return []
    const [dz, it] = await Promise.all([calmo(deezerBusca(t), []), calmo(itunesBusca(t), [])])
    const grupos = new Map()
    const por = (x, origem) => {
      if (outraVersao(x.title, '', t) || /karaok|tribut|cover|made famous/i.test(x.artist + ' ' + x.album)) return
      const chave = normal(semParenteses(x.title)) + '|' + nomeArtista(x.artist)
      if (!grupos.has(chave)) grupos.set(chave, { dz: [], it: [], ordem: grupos.size })
      grupos.get(chave)[origem].push(x)
    }
    // intercala as duas fontes para uma não esconder a outra
    for (let i = 0; i < Math.max(dz.length, it.length); i++) { if (dz[i]) por(dz[i], 'dz'); if (it[i]) por(it[i], 'it') }
    const nota = x => (ALBUM_VERSAO.test(normal(x.album)) ? 4 : 0) + (COLETANEA.test(normal(x.album)) ? 2 : 0) + (x.single ? 1 : 0)
    return [...grupos.values()].map(g => {
      const todos = [...g.it, ...g.dz].sort((a, b) => nota(a) - nota(b))
      const m = todos[0]
      return {
        title: m.title, artist: m.artist, album: m.album || null, year: Math.min(...g.it.map(x => x.year ?? 9999), 9999) % 9999 || null,
        duration: m.duration, cover: m.cover ?? todos.find(x => x.cover)?.cover ?? null, _o: g.ordem - (g.dz.length && g.it.length ? 3 : 0),
      }
    }).sort((a, b) => a._o - b._o).slice(0, 12).map(({ _o, ...c }) => c)
  }

  // ------------------------------------------------ gravação original de um artista

  const RUINS = new Set(['Live', 'Compilation', 'Remix', 'DJ-mix', 'Mixtape/Street', 'Demo', 'Interview', 'Audiobook', 'Spokenword', 'Field recording'])

  const limpo = l => !!ano(l.date) && l.status !== 'Bootleg' && l.status !== 'Pseudo-Release' && !l.outros.some(o => RUINS.has(o)) && !ALBUM_VERSAO.test(normal(l.title))

  function escolherLancamento(gravacoes) {
    const pares = []
    for (const g of gravacoes) for (const l of g.releases) {
      if (l.status === 'Bootleg' || l.status === 'Pseudo-Release' || !ano(l.date)) continue
      pares.push({ g, l, ano: ano(l.date), limpo: limpo(l) })
    }
    if (!pares.length) return null
    const bons = pares.filter(p => p.limpo)
    const base = bons.length ? bons : pares
    const primeiro = Math.min(...base.map(p => p.ano))
    const cedo = (a, b) => a.l.date.slice(0, 4).localeCompare(b.l.date.slice(0, 4)) || (b.g.isrcs.length - a.g.isrcs.length) || (b.g.releases.length - a.g.releases.length)
    const album = base.filter(p => p.l.tipo === 'Album' && p.ano <= primeiro + 2).sort(cedo)[0]
    const outro = base.filter(p => p.ano === primeiro).sort(cedo)[0]
    const e = album ?? outro
    const mesmos = base.filter(p => p.l.grupo === e.l.grupo).map(p => p.g)
    return { album: e.l.title, tipo: e.l.tipo, year: e.ano, primeiro, limpo: bons.length > 0, gravacoes: [...new Set(mesmos)], escolhida: e.g }
  }

  async function doMesmoArtista(title, artist) {
    const t = lucene(semParenteses(semSufixo(title)) || title)
    const base = `recording:"${t}" AND artist:"${lucene(artist)}"`
    const serve = x => mesmoTitulo(x.title, title) && doArtista(x, artist) && !x.video
    const estudio = r => r.filter(x => !outraVersao(x.title, x.extra, title))
    // Primeiro só álbuns oficiais: na busca aberta, centenas de gravações ao vivo empurram a de estúdio para fora da lista.
    const deAlbum = (await mbBusca(base + ' AND primarytype:album AND status:official', 3)).filter(serve)
    if (estudio(deAlbum).some(g => g.releases.some(l => l.tipo === 'Album' && limpo(l)))) return { estudio: estudio(deAlbum), todas: deAlbum }
    const r = [...new Map([...deAlbum, ...(await mbBusca(base, 3)).filter(serve)].map(x => [x.id, x])).values()]
    return { estudio: estudio(r), todas: r }
  }

  // ------------------------------------------------ existe gravação anterior de outro artista?

  // Entre as gravações do ano mais antigo, fica o artista com mais lançamentos (uma regravação obscura do mesmo ano não vence a original).
  // `todas` (gravações da obra, sem lançamentos): empatou, fica quem mais gravou a música, contando os shows: quase sempre o autor.
  function desempate(lista, todas = []) {
    if (!lista.length) return null
    const primeiro = Math.min(...lista.map(x => ano(x.date))), por = new Map()
    for (const x of lista) if (ano(x.date) === primeiro) { const k = nomeArtista(x.principal); const g = por.get(k) ?? { x, n: 0 }; g.n += x.releases.length; por.set(k, g) }
    const quantas = g => todas.filter(t => nomeArtista(t.principal) === nomeArtista(g.x.principal)).length
    const [a, ...resto] = [...por.values()].sort((a, b) => b.n - a.n || quantas(b) - quantas(a))
    return { artist: a.x.principal, title: a.x.title, year: primeiro, empate: resto.map(r => r.x.principal).slice(0, 3) }
  }

  async function procurarAnterior(title, artist, anoDele, id) {
    const t = lucene(semParenteses(semSufixo(title)) || title)
    const teto = (anoDele ?? new Date().getFullYear() + 1) - 1
    const [anteriores, minhas, ficha] = await Promise.all([
      calmo(mbBusca(`recording:"${t}" AND firstreleasedate:[1900 TO ${teto}] AND NOT artist:"${lucene(artist)}"`, 4), null),
      calmo(lrclibBusca(title, artist), []),
      id ? calmo(mb(`recording/${id}?inc=work-rels+url-rels+artist-credits`), null) : null,
    ])
    const rel = (ficha?.relations ?? []).filter(x => x.work)
    const marcadaCover = rel.some(x => x.attributes?.includes('cover'))
    const videos = (ficha?.relations ?? []).map(x => x.url?.resource).filter(u => /youtube\.com\/watch/.test(u ?? ''))
    const saida = { achada: null, marcadaCover, videos, falhou: anteriores === null, suspeita: null }
    const anterior = x => mesmoTitulo(x.title, title) && !doArtista(x, artist) && !outraVersao(x.title, x.extra, title) && ano(x.date) && ano(x.date) <= teto && !/^\[/.test(x.principal) && x.releases.some(l => limpo(l) && ano(l.date) <= teto)
    const cand = (anteriores ?? []).filter(anterior).sort((a, b) => a.date.localeCompare(b.date))
    // Prova 1: MusicBrainz liga as duas gravações à mesma obra.
    if (rel[0] && (cand.length || marcadaCover)) {
      const obra = await calmo(mb(`work/${rel[0].work.id}?inc=recording-rels`), null)
      const atributos = new Map((obra?.relations ?? []).filter(x => x.recording).map(x => [x.recording.id, x.attributes ?? []]))
      const propria = x => atributos.has(x.id) && !atributos.get(x.id).some(v => /cover|live|medley|partial|instrumental|karaoke/.test(v))
      const serveObra = x => propria(x) && ano(x.date) && mesmoTitulo(x.title, title) && !doArtista(x, artist) && !outraVersao(x.title, x.extra, title) && !/^\[/.test(x.principal)
      const c = desempate(cand.filter(propria))
      if (c) return { ...saida, achada: { ...c, prova: 'mesma obra no MusicBrainz' } }
      // Títulos comuns (Hallelujah) têm milhares de gravações e a certa pode ficar fora da busca: percorre as gravações da obra.
      if (marcadaCover) {
        const todas = await calmo(gravacoesDaObra(rel[0].work.id), []), o = desempate(todas.filter(x => ano(x.date) <= teto && serveObra(x)), todas)
        if (o) return { ...saida, achada: { ...o, prova: 'mesma obra no MusicBrainz' } }
      }
    }
    // Prova 2: mesma letra no LRCLIB. Serve para as muitas obras brasileiras sem essa ligação.
    const doPedido = minhas.filter(x => mesmoTitulo(x.trackName, title) && mesmoArtista(x.artistName, artist) && x.plainLyrics), letra = doPedido[0]?.plainLyrics
    // Homônima com a letra colada por engano não é prova ("You Only Live Once", do Master P, com a letra dos Strokes): vale a letra com
    // tempos, que é feita ouvindo a gravação, na maioria dos registros dele; e um registro solto não desmente dezenas.
    const mesmaLetra = (l, quem) => {
      const dele = l.filter(x => mesmoTitulo(x.trackName, title) && mesmoArtista(x.artistName, quem) && (x.syncedLyrics || x.plainLyrics)), sim = dele.filter(x => semelhancaLetra(x.syncedLyrics || x.plainLyrics, letra) >= 0.55).length
      return sim > 0 && sim * 2 > dele.length && sim >= doPedido.length * 0.05
    }
    if (letra) {
      const vistos = new Set(), iguais = [], discos = new Map()
      // título comum: os 8 mais antigos podem ser todos homônimos obscuros, então entram também os 6 mais lançados
      for (const c of cand) { const k = nomeArtista(c.principal); discos.set(k, (discos.get(k) ?? 0) + c.releases.length) }
      const olhar = new Set([...[...discos.keys()].slice(0, 8), ...[...discos].sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0])])
      for (const c of cand) {
        const k = nomeArtista(c.principal)
        if (iguais.length && ano(c.date) > ano(iguais[0].date)) break
        if (vistos.has(k) || !olhar.has(k)) continue
        vistos.add(k)
        const l = await calmo(lrclibBusca(title, c.principal), [])
        if (mesmaLetra(l, c.principal)) {
          iguais.push(...cand.filter(x => nomeArtista(x.principal) === k))
        }
      }
      const c = desempate(iguais)
      if (c) return { ...saida, achada: { ...c, prova: 'mesma letra no LRCLIB e data anterior no MusicBrainz' } }
      // Só o iTunes aponta gravação anterior: vira aviso, não troca (as datas dele falham).
      const outros = (await calmo(itunesBusca(semParenteses(semSufixo(title)) || title, '&attribute=songTerm'), []))
        .filter(x => x.year && x.year <= teto && mesmoTitulo(x.title, title) && !mesmoArtista(x.artist, artist) && !outraVersao(x.title, '', title) && !vistos.has(nomeArtista(x.artist)))
        .sort((a, b) => a.year - b.year)
      const nomes = new Map(outros.map(x => [nomeArtista(x.artist), x]))
      for (const o of [...nomes.values()].slice(0, 5)) {
        const l = await calmo(lrclibBusca(title, o.artist), [])
        if (mesmaLetra(l, o.artist)) return { ...saida, suspeita: o }
      }
    }
    return saida
  }

  // ------------------------------------------------ referência

  async function referencia({ title, artist } = {}) {
    title = String(title ?? '').trim(); artist = String(artist ?? '').trim()
    if (!title) return null
    const avisos = []
    let certeza = 1
    if (!artist) {
      const c = (await candidatas(title)).find(x => mesmoTitulo(x.title, title))
      if (!c) return null
      artist = c.artist; certeza = 0.6
      avisos.push(`Pedido sem artista: foi usada a gravação mais conhecida com esse título, de ${artist}. Confira se é essa.`)
    }

    let grav = await calmo(doMesmoArtista(title, artist), null)
    const mbFora = grav === null
    if (grav && !grav.todas.length) {
      // título ou nome escrito de outro jeito: a busca do Deezer tolera erros
      const c = (await calmo(deezerBusca(`${artist} ${title}`), [])).find(x => !outraVersao(x.title, '', title) && (mesmoArtista(x.artist, artist) || quase(x.artist, artist)) && (mesmoTitulo(x.title, title) || quase(x.title, title)))
      if (c && !(mesmoArtista(c.artist, artist) && mesmoTitulo(c.title, title))) {
        const g2 = await calmo(doMesmoArtista(c.title, c.artist), null)
        if (g2?.todas.length) {
          avisos.push(`O pedido "${title}" (${artist}) foi entendido como "${semParenteses(c.title)}", de ${c.artist}.`)
          grav = g2; title = semParenteses(c.title); artist = c.artist; certeza *= 0.8
        }
      }
    }
    let lanc = grav && (escolherLancamento(grav.estudio) ?? null)

    const pedido = { title, artist }
    const itPedido = await calmo(itunesBusca(`${artist} ${title}`), [])
    const anoIt = Math.min(...itPedido.filter(x => mesmoTitulo(x.title, title) && mesmoArtista(x.artist, artist) && x.year && !outraVersao(x.title, '', title)).map(x => x.year), 9999)
    const anoDele = lanc?.primeiro ?? anoIt // o iTunes às vezes data errado: só vale sem o MusicBrainz
    const idDele = lanc?.escolhida.id ?? grav?.estudio[0]?.id ?? grav?.todas[0]?.id
    let ant = await procurarAnterior(title, artist, anoDele === 9999 ? null : anoDele, idDele)
    // O MusicBrainz só tem um relançamento de décadas depois: com esse teto a original se perde entre milhares de homônimas.
    let tardio = !!lanc && anoIt < lanc.primeiro - 10 && !(ant.achada?.year <= anoIt)
    if (tardio) ant = await procurarAnterior(title, artist, anoIt, idDele)
    let videos = ant.videos
    // Só troca de artista se a data de quem foi pedido é conhecida e é mesmo posterior; senão vira aviso.
    if (ant.achada && (mbFora || anoDele === 9999 || anoIt < ant.achada.year)) {
      ant.suspeita = { ...ant.achada, base: 'MusicBrainz' }; ant.achada = null
    }
    if (ant.achada) {
      const g = await calmo(doMesmoArtista(ant.achada.title, ant.achada.artist), null)
      const l = g && escolherLancamento(g.estudio)
      artist = ant.achada.artist; title = semParenteses(ant.achada.title) || ant.achada.title
      grav = g; lanc = l; videos = []; tardio = false
      certeza *= 0.95
      if (ant.achada.empate.length) { certeza *= 0.8; avisos.push(`No mesmo ano (${ant.achada.year}) também gravaram: ${ant.achada.empate.join(', ')}. Confira qual saiu primeiro.`) }
      avisos.unshift(`A gravação de ${pedido.artist} é regravação. A original é de ${artist} (${l?.primeiro ?? ant.achada.year}); prova: ${ant.achada.prova}.`)
    } else if (ant.marcadaCover) {
      certeza *= 0.5
      avisos.push(`O MusicBrainz marca a gravação de ${artist} como regravação, mas a original não foi identificada com segurança.`)
    } else if (ant.suspeita) {
      certeza *= 0.7
      avisos.push(`Pode haver gravação anterior: o ${ant.suspeita.base ?? 'iTunes'} data a de ${ant.suspeita.artist} em ${ant.suspeita.year}, com a mesma letra. Confira qual é a original.`)
    } else if (ant.falhou || mbFora) {
      certeza *= 0.75
      avisos.push('O MusicBrainz não respondeu: não deu para conferir se existe gravação anterior de outro artista.')
    }

    // Deezer e iTunes da gravação escolhida
    const [dz1, dz2, it] = await Promise.all([
      calmo(deezerBusca(`artist:"${lucene(artist)}" track:"${lucene(title)}"`), []),
      calmo(deezerBusca(`${artist} ${title}`), []),
      ant.achada ? calmo(itunesBusca(`${artist} ${title}`), []) : itPedido,
    ])
    const serve = x => mesmoTitulo(x.title, title) && mesmoArtista(x.artist, artist) && !outraVersao(x.title, '', title) && !(ALBUM_VERSAO.test(normal(x.album)) && !mesmoAlbum(x.album, lanc?.album))
    const mbDur = lanc ? mediana(lanc.gravacoes.map(g => g.duration)) : null
    const isrcs = new Set((lanc?.gravacoes ?? []).flatMap(g => g.isrcs))
    const nota = x => (mesmoAlbum(x.album, lanc?.album) ? 6 : 0) + (x.isrc && isrcs.has(x.isrc) ? 4 : 0) + (mbDur && x.duration ? (Math.abs(x.duration - mbDur) <= 4 ? 3 : Math.abs(x.duration - mbDur) > 20 ? -6 : -1) : 0)
      - (COLETANEA.test(normal(x.album)) ? 1 : 0) - (x.single ? 1 : 0)
    const melhor = v => v.filter(serve).map((x, i) => ({ x, n: nota(x) - i * 0.01 })).sort((a, b) => b.n - a.n)[0]
    const dzM = melhor([...new Map([...dz1, ...dz2].map(x => [x.id, x])).values()])
    const itM = melhor(it)
    // Duração muito diferente da original = outra gravação sem aviso no título: não vira link.
    const aceita = m => m && m.n > -3 ? m.x : null
    const d = aceita(dzM), a = aceita(itM)
    if (!lanc && !d && !a) return null

    const faixa = d ? await calmo(pedir(`${DEEZER}track/${d.id}`), null) : null
    const anosIt = it.filter(serve).map(x => x.year).filter(Boolean)
    const anoItunes = anosIt.length ? Math.min(...anosIt) : null
    const album = (tardio ? null : lanc?.album) ?? (a && !COLETANEA.test(normal(a.album)) ? a.album : null) ?? (d && !COLETANEA.test(normal(d.album)) ? d.album : null)
    const duracoes = [mbDur, d?.duration, a?.duration].filter(Boolean)
    const duration = mediana(duracoes)

    let c = 0
    if (lanc) c += lanc.limpo ? 0.5 : 0.3
    if (d) c += 0.17
    if (a) c += 0.13
    if (lanc && anoItunes && Math.abs(anoItunes - lanc.year) <= 1) c += 0.12
    if (duracoes.length > 1 && Math.max(...duracoes) - Math.min(...duracoes) <= 5) c += 0.06
    if (lanc && !lanc.limpo) avisos.push('Só foi encontrado lançamento ao vivo, coletânea ou similar: confira o álbum e o ano.')
    if (lanc && anoItunes && anoItunes < lanc.year - 1) { c -= 0.1; avisos.push(tardio ? `No MusicBrainz só há um relançamento de ${lanc.year}; o ano ${anoItunes} é do iTunes.` : `O iTunes indica ${anoItunes} e o MusicBrainz ${lanc.year} para o lançamento.`) }
    if (!lanc) avisos.push('Álbum e ano sem confirmação no MusicBrainz.')

    const sources = []
    const idFinal = lanc?.escolhida.id
    if (idFinal) sources.push({ name: 'MusicBrainz', url: `https://musicbrainz.org/recording/${idFinal}` })
    if (d) sources.push({ name: 'Deezer', url: d.link })
    if (a?.link) sources.push({ name: 'Apple Music', url: a.link })
    const som = lanc ? await calmo(analiseAberta(lanc.gravacoes, duration), null) : null
    if (som) sources.push({ name: 'AcousticBrainz', url: `https://acousticbrainz.org/${som.id}` })
    const bpm = Number(faixa?.bpm) > 30 ? Math.round(faixa.bpm * 10) / 10 : som?.bpm ?? null
    return {
      title: grafia(lanc?.escolhida.title, a?.title, d?.title), artist: lanc?.escolhida.principal || (a ?? d)?.artist || artist,
      album, year: (tardio ? anoItunes ?? anoIt : lanc?.year) ?? anoItunes ?? ano(faixa?.release_date), duration, isrc: d?.isrc ?? faixa?.isrc ?? [...isrcs][0] ?? null, bpm,
      key: som?.key ?? null, // além do contrato: estimativa de análise de áudio, só quando é forte
      cover: a?.cover ?? d?.cover ?? null, links: { deezer: d?.link ?? null, apple: a?.link ?? null },
      confidence: Math.max(0.05, Math.min(0.98, Math.round(c * certeza * 100) / 100)), sources,
      // além do contrato:
      original: !ant.achada, pedido: ant.achada ? pedido : null, tipo: lanc?.tipo || null, mbid: idFinal ?? null, videos, avisos,
    }
  }

  // Análise de áudio pública das mesmas gravações (AcousticBrainz, parado em 2022: faltam músicas novas).
  async function analiseAberta(gravacoes, duracao) {
    const ids = gravacoes.map(g => g.id).slice(0, 20)
    const d = await pedir(ACOUSTIC + ids.join(';'), { tentativas: 1, limite: 9000 }) // o site está parado e às vezes nem responde
    const l = ids.map(id => ({ id, x: d?.[id]?.[0] })).filter(({ x }) => x?.tonal && (!duracao || Math.abs((x.metadata?.audio_properties?.length ?? duracao) - duracao) <= 5))
    if (!l.length) return null
    const votos = new Map()
    for (const { x } of l) { const k = NOTA_CIFRA[x.tonal.key_key] ?? x.tonal.key_key; const c = k + (x.tonal.key_scale === 'minor' ? 'm' : ''); votos.set(c, (votos.get(c) ?? 0) + (x.tonal.key_strength ?? 0)) }
    const [key, forca] = [...votos].sort((a, b) => b[1] - a[1])[0]
    const bpm = mediana(l.map(({ x }) => x.rhythm?.bpm))
    return { id: l[0].id, key: forca / l.length >= 0.6 ? key : null, bpm: bpm ? Math.round(bpm * 10) / 10 : null }
  }

  function mesmoAlbum(a, b) {
    if (!a || !b) return false
    const l = s => normal(semParenteses(s))
    const c = s => normal(semParenteses(s).split(/:|\s\/\s/)[0])
    return l(a) === l(b) || normal(a) === normal(b) || (c(a).length > 3 && c(a) === c(b))
  }
  function grafia(...t) {
    const l = t.filter(Boolean).map(tituloLimpo)
    const maiusculas = x => (x.match(/(^|\s)\p{Lu}/gu) ?? []).length
    return l.filter(x => normal(x) === normal(l[0])).sort((a, b) => maiusculas(b) - maiusculas(a))[0]
  }
  // tira "(Remasterizado)", "- 2011 Remaster", mas deixa parênteses que são do título
  function tituloLimpo(t) {
    return String(t).replace(/\s*[([][^)\]]*(remaster|feat\.|deluxe|album version|versão do álbum)[^)\]]*[)\]]/gi, '').replace(/\s+[-–—]\s+[^-–—]*remaster[^-–—]*$/i, '').trim()
  }

  // ------------------------------------------------ letra

  async function letra(ref) {
    if (!ref?.title || !ref?.artist || !ref?.duration) return null
    const buscas = await Promise.all([calmo(lrclibBusca(ref.title, ref.artist), []), ref.album ? calmo(pedir(`${LRCLIB}q=${q(`${ref.title} ${ref.artist} ${ref.album}`)}`), []) : []])
    const todos = [...new Map(buscas.flat().filter(Boolean).map(x => [x.id, x])).values()]
      .filter(x => mesmoTitulo(x.trackName, ref.title) && mesmoArtista(x.artistName, ref.artist) && !outraVersao(x.trackName, '', ref.title) && !x.instrumental && x.plainLyrics?.trim())
    const bate = todos.filter(x => Math.abs(x.duration - ref.duration) <= 3 && !(ALBUM_VERSAO.test(normal(x.albumName)) && !mesmoAlbum(x.albumName, ref.album)))
    if (!bate.length) return null
    const nota = x => {
      const ps = bate.filter(y => y !== x).map(y => semelhancaLetra(x.plainLyrics, y.plainLyrics))
      const acordo = ps.length ? ps.reduce((s, v) => s + v, 0) / ps.length : 0.5
      const fim = ultimoTempo(x.syncedLyrics)
      return acordo * 6 + (x.syncedLyrics && fim && fim <= ref.duration + 2 ? 3 : 0) + (mesmoAlbum(x.albumName, ref.album) ? 1.5 : 0) - Math.abs(x.duration - ref.duration) * 0.3
    }
    const m = bate.map(x => ({ x, n: nota(x) })).sort((a, b) => b.n - a.n)[0].x
    const fim = ultimoTempo(m.syncedLyrics)
    const synced = fim && fim <= ref.duration + 2 ? limparLetra(m.syncedLyrics) : null
    return { plain: limparLetra(m.plainLyrics), synced, source: { name: 'LRCLIB', url: `https://lrclib.net/api/get/${m.id}` } }
  }

  // ------------------------------------------------ materiais

  async function songsterr(ref) {
    const html = await pedir(`${SONGSTERR}?pattern=${q(`${ref.artist} ${ref.title}`)}`, { tipo: 'html', limite: 20000 })
    const lista = estado(html)?.songs?.songs?.list ?? []
    const boas = lista.filter(s => mesmoArtista(s.artist, ref.artist) && mesmoTitulo(s.title, ref.title) && !outraVersao(s.title, '', ref.title)
      && !s.isJunk && s.tracks?.length && (!s.work || (['main', 'variant'].includes(s.work.role) && (s.work.recording ?? 'album') === 'album')))
    if (!boas.length) return null
    const vistas = s => s.tracks.reduce((t, x) => t + (x.views ?? 0), 0)
    const s = boas.sort((a, b) => ((b.work?.role === 'main') - (a.work?.role === 'main')) || vistas(b) - vistas(a))[0]
    const caminho = html.match(new RegExp(`/a/wsa/([a-z0-9-]+)-tab-s${s.songId}"`))?.[1] ?? 'musica'
    const url = (meio = '', fim = '') => `${SONGSTERR}a/wsa/${caminho}${meio}-tab-s${s.songId}${fim}`
    // a página é aberta para confirmar que existe e que é mesmo esta música
    const pagina = await calmo(pedir(url(), { tipo: 'html', limite: 20000 }), null)
    const m = estado(pagina)?.meta?.current
    if (!m || !mesmoTitulo(m.title, ref.title) || !mesmoArtista(m.artist, ref.artist)) return null
    return { s, url, m, caminho }
  }

  async function youtubeOficial(ref, ids) {
    let n = 0
    for (const id of new Set(ids)) {
      if (++n > 10) break
      const url = `https://www.youtube.com/watch?v=${id}`
      const o = await calmo(pedir(`https://www.youtube.com/oembed?format=json&url=${q(url)}`, { tentativas: 2 }), null)
      if (!o) continue
      const canal = normal(o.author_name).replace(/\b(topic|vevo|oficial|official|canal)\b/g, '').replace(/vevo$/, '').replace(/ /g, '')
      const artista = nomeArtista(ref.artist).replace(/ /g, '')
      if (canal !== artista && canal !== 'the' + artista && canal.replace(/(official|oficial|vevo|tv|band)$/, '') !== artista) continue
      if (outraVersao(o.title, '', ref.title) || /\b(ao vivo|live)\b/.test(normal(o.title)) && !/\b(ao vivo|live)\b/.test(normal(ref.title))) continue
      if (!normal(o.title).includes(normal(semParenteses(ref.title)))) continue
      const pagina = await calmo(pedir(url, { tipo: 'html', limite: 15000, tentativas: 2 }), '')
      const s = Number(pagina.match(/"lengthSeconds":"(\d+)"/)?.[1]) || null
      const topico = / - Topic$/i.test(o.author_name)
      // o vídeo oficial pode ter abertura; o áudio do álbum tem de ter a mesma duração
      if (!s || !ref.duration || Math.abs(s - ref.duration) > (topico ? 4 : 25)) continue
      return { kind: 'audio', instrument: '', title: `${ref.title} (${topico ? 'áudio oficial' : 'vídeo oficial'})`, url, source: 'YouTube', tuning: null, difficulty: null }
    }
    return null
  }

  // O Songsterr liga vídeos à música: aulas e a própria gravação sem um instrumento (tocar junto) ou só com ele (tirar de ouvido).
  async function estudo(ref, videos) {
    const saida = [], ja = new Set()
    for (const v of videos.slice(0, 24)) {
      const url = `https://www.youtube.com/watch?v=${v.videoId}`, o = await calmo(pedir(`https://www.youtube.com/oembed?format=json&url=${q(url)}`, { tentativas: 2 }), null)
      const t = normal(o?.title), nome = normal(semParenteses(ref.title))
      if (!t.includes(nome) || /\bcover\b/.test(t)) continue
      const aula = AULA.test(t.replace(nome, '')), tipo = aula ? 'aula' : v.feature === 'backing' || v.feature === 'solo' ? v.feature : null, resto = t.replace(nome, '')
      const inst = tipo && Object.keys(TOCA).find(k => TOCA[k].test(resto))
      if (!inst || ja.has(tipo + inst)) continue
      ja.add(tipo + inst)
      saida.push({ kind: aula ? 'tutorial' : 'audio', instrument: inst, title: String(o.title).slice(0, 140), url, source: 'YouTube', tuning: null, difficulty: null, nota: `${aula ? 'aula' : tipo === 'backing' ? 'para tocar junto: a gravação sem o instrumento' : 'para tirar de ouvido: o instrumento em destaque'}; canal ${o.author_name}` })
    }
    return saida
  }

  async function cifras(ref) {
    // A página da cifra recusa acesso automático; a do artista é aberta e lista o endereço certo.
    const nome = normal(ref.artist).replace(/ /g, '-')
    const html = await pedir(`${CIFRAS}${nome}`, { tipo: 'html', limite: 15000, tentativas: 2 })
    const alvo = new Set([ref.title, semParenteses(ref.title)].map(t => normal(t).replace(/ /g, '-')))
    for (const m of html.matchAll(/href="(https:\/\/www\.cifras\.com\.br\/cifra\/[^"/]+\/([^"/]+))"/g)) {
      if (alvo.has(m[2])) return { kind: 'cifra', instrument: '', title: `${ref.title} (cifra)`, url: m[1], source: 'Cifras.com.br', tuning: null, difficulty: null, verificado: false }
    }
    return null
  }

  async function materiais(ref) {
    if (!ref?.title || !ref?.artist) return []
    const saida = []
    const [ss, cf] = await Promise.all([calmo(songsterr(ref), null), calmo(cifras(ref), null)])
    const ids = [...(ref.videos ?? []).map(u => u.match(/[?&]v=([\w-]{11})/)?.[1]).filter(Boolean),
      ...(ss?.m.videos ?? []).filter(v => !v.feature || v.feature === 'alternative').sort((a, b) => !!a.feature - !!b.feature).map(v => v.videoId)]
    const yt = await calmo(youtubeOficial(ref, ids), null)
    if (yt) saida.push(yt)
    if (ref.links?.deezer) saida.push({ kind: 'audio', instrument: '', title: `${ref.title} (gravação original)`, url: ref.links.deezer, source: 'Deezer', tuning: null, difficulty: null })
    if (ss) {
      const por = new Map()
      ss.m.tracks.forEach((t, i) => {
        const inst = instrumentoSongsterr(t)
        if (!inst || t.isEmpty) return
        const v = { t, i: t.partId ?? i }
        if (!por.has(inst) || (t.views ?? 0) > (por.get(inst).t.views ?? 0)) por.set(inst, v)
      })
      const violaoSo = por.has('violao') && !por.has('guitarra')
      for (const [inst, { t, i }] of por) {
        const principal = inst === 'guitarra' || (inst === 'violao' && violaoSo)
        const url = inst === 'baixo' ? ss.url('-bass') : inst === 'bateria' ? ss.url('-drum') : principal ? ss.url() : ss.url('', `t${i}`)
        saida.push({
          kind: 'tablatura', instrument: inst, title: `${ref.title}: ${NOMES[inst]}`, url, source: 'Songsterr',
          tuning: ['guitarra', 'violao', 'baixo'].includes(inst) ? afinacao(t.tuning) : null, difficulty: t.difficulty ?? null,
          ...(ss.m.aiGenerated ? { nota: 'Transcrição gerada por computador: confira de ouvido.' } : {}),
        })
      }
      if (ss.s.hasChords) saida.push({ kind: 'cifra', instrument: '', title: `${ref.title} (cifra)`, url: `${SONGSTERR}a/wsa/${ss.caminho}-chords-s${ss.s.songId}`, source: 'Songsterr', tuning: null, difficulty: null })
    }
    if (cf) saida.push(cf)
    if (ss) saida.push(...await calmo(estudo(ref, (ss.m.videos ?? []).filter(v => /^[\w-]{11}$/.test(v.videoId ?? '') && !yt?.url.endsWith(v.videoId)).sort((a, b) => (a.feature === 'alternative') - (b.feature === 'alternative'))), []))
    return saida
  }

  // ------------------------------------------------ tom, andamento, compasso e progressões por parte

  // Páginas públicas do Hooktheory (robots.txt permite citar trechos com link): só os dados e a progressão curta de cada parte.
  async function harmonia(ref) {
    if (!ref?.title || !ref?.artist) return null
    const nome = s => normal(s).replace(/ /g, '-'), a = nome(ref.artist), titulos = [...new Set([semParenteses(ref.title), ref.title].map(nome))]
    for (const url of [...new Set([a, a.replace(/^the-/, '')])].flatMap(x => titulos.map(t => `${HOOK}${x}/${t}`))) {
      const h = lerHarmonia(await calmo(pedir(url, { tipo: 'html', limite: 15000, tentativas: 2 }), null), ref)
      if (h) return { ...h, source: { name: 'Hooktheory', url } }
    }
    return null
  }

  return { candidatas, referencia, letra, materiais, harmonia }
}

export function lerHarmonia(html, ref) {
  if (!html) return null
  let t = html.replace(/<(script|style|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&#0?39;|&#x27;/gi, "'").replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ')
  const [, titulo, artista] = /<title[^>]*>\s*([\s\S]*?) by ([\s\S]*?) Chords,/.exec(html.replace(/&#0?39;|&#x27;/gi, "'").replace(/&amp;/g, '&')) ?? []
  if (!titulo || !mesmoTitulo(titulo, ref.title) || !mesmoArtista(artista, ref.artist)) return null
  // antes da primeira parte vem a lista de todas ("Verse Chorus Bridge Verse chords, key of"): fica só o nome dela
  t = t.replace(/All Sections (.{2,400}?) chords, key of/, (tudo, l) => { const w = l.split(' '); for (let k = Math.floor(w.length / 2); k; k--) if (w.slice(0, k).join() === w.slice(-k).join()) return `. ${w.slice(0, k).join(' ')} chords, key of`; return tudo })
  const maisVisto = v => { const n = new Map(); for (const x of v) n.set(x, (n.get(x) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null }
  const tons = [], modos = [], tempos = [], compassos = [], partes = []
  for (const m of t.matchAll(/Key ([A-G]) ?([♯♭#b]?) ([A-Z][a-z]+) Tempo (\d+(?:\.\d+)?) BPM Meter (\d+\/\d+)/g)) {
    const nota = m[1] + m[2].replace('♯', '#').replace('♭', 'b'), modo = m[3].toLowerCase()
    tons.push(nota + (/minor|dorian|phrygian|locrian/.test(modo) ? 'm' : '')); if (!/^(major|minor)$/.test(modo)) modos.push(modo)
    tempos.push(Number(m[4])); compassos.push(m[5])
  }
  for (const m of t.matchAll(/([A-Z][A-Za-z0-9 -]{2,40}?) chords, key of [A-G][#b♯♭]? [A-Za-z]+, \d+\/\d+: (.*?)(?= [A-Z][A-Za-z0-9 -]{2,40}? chords, key of | Related Music Concepts|$)/g)) {
    // depois dos graus vem, entre parênteses, a mesma coisa em acordes; os parênteses de D(add9) não contam
    const x = m[2].slice(0, 900); let n = 0, ini = -1, ac = ''
    for (let i = 0; i < x.length; i++) { if (x[i] === '(') { if (!n++ && x[i - 1] === ' ') ini = i + 1 } else if (x[i] === ')' && !--n && ini >= 0) { ac = x.slice(ini, i); ini = -1 } }
    const p = ac.replace(/(\d+) times/g, ' ').replace(/,|\bthen\b|[[\]]/g, ' | ').replace(/[–—]|\s-\s/g, ' ').replace(/[♯]/g, '#').replace(/♭/g, 'b').replace(/\s+/g, ' ').replace(/(\| ?)+/g, '| ').trim().replace(/^\| ?|\s*\|$/g, '').trim(), c = p.split(' ')
    if (c.length >= 2 && c.length <= 20 && c.every(k => k === '|' || ACORDE_HOOK.test(k))) partes.push({ parte: m[1].trim(), acordes: p })
  }
  // cada parte é anotada por uma pessoa: 83 e 84 BPM são o mesmo andamento e votam juntos
  const perto = tempos.map(x => tempos.filter(y => Math.abs(y / x - 1) < 0.03)), bpm = maisVisto(perto.sort((a, b) => b.length - a.length)[0] ?? [])
  return tempos.length ? { key: maisVisto(tons), modal: modos.length * 2 > tons.length, bpm, bpmVaria: Math.max(...tempos) / Math.min(...tempos) > 1.04, time: maisVisto(compassos), partes } : null
}
const ACORDE_HOOK = /^[A-G][#b]?(m|maj|M|dim|aug|sus|add|ø|°|\+)?\d{0,2}(maj|sus|add|b|#|\(|\)|\+|\d)*(\/[A-G][#b]?)?$/

// ---------------------------------------------------------------- ajuda dos materiais

const AULA = /\b(aula|como tocar|aprenda|passo a passo|tutorial|lesson|how to play)\b/
const TOCA = { baixo: /\b(baixo|bass)\b/, bateria: /\b(bateria|drums?)\b/, violao: /\b(violao|acoustic guitar)\b/, guitarra: /\b(guitarra|guitar)\b/, teclado: /\b(teclado|piano|keyboards?|keys)\b/, voz: /\b(voz|vocals?|canto)\b/ }
const NOMES = { voz: 'voz', guitarra: 'guitarra', violao: 'violão', baixo: 'baixo', bateria: 'bateria', percussao: 'percussão', teclado: 'teclado', sopro: 'sopro', outro: 'outros' }

export function estado(html) {
  const m = /<script id="state" type="application\/json">([\s\S]*?)<\/script>/.exec(html ?? '')
  try { return m ? JSON.parse(m[1]) : null } catch { return null }
}

export function instrumentoSongsterr(t) {
  const n = normal(t.name)
  if (t.isVocalTrack || /\b(vocals?|voz|vocais|voice|singer|backing vox)\b/.test(n)) return 'voz'
  const i = t.instrumentId
  if (t.isDrums || i === 1024) return /\b(shaker|tambourine|pandeiro|percuss\w*|congas?|bongos?|cowbell|claps?|meia lua)\b/.test(n) && !/\bdrums?|bateria\b/.test(n.replace(/\bdrums$/, '')) ? 'percussao' : 'bateria'
  if (t.isBassGuitar || (i >= 32 && i <= 39)) return 'baixo'
  if (i === 24 || i === 25) return 'violao'
  if (t.isGuitar || (i >= 26 && i <= 31)) return 'guitarra'
  if (i <= 7 || (i >= 16 && i <= 23) || (i >= 80 && i <= 95)) return 'teclado'
  if (i >= 56 && i <= 79) return 'sopro'
  if (i >= 112 && i <= 119) return 'percussao'
  return null
}

const NOTA_CIFRA = { 'D#': 'Eb', 'G#': 'Ab', 'A#': 'Bb', Db: 'C#', Gb: 'F#' }
const NOTAS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
/** [64,59,55,50,45,40] -> "E A D G B E" (da corda mais grave para a mais aguda) */
export function afinacao(v) {
  return Array.isArray(v) && v.length >= 4 && v.every(Number.isInteger) ? [...v].reverse().map(n => NOTAS[((n % 12) + 12) % 12]).join(' ') : null
}

function ultimoTempo(lrc) {
  let u = 0
  for (const m of String(lrc ?? '').matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) u = Math.max(u, +m[1] * 60 + +m[2])
  return u
}
/** Quebras de linha iguais, sem espaços sobrando, no máximo uma linha vazia entre estrofes. */
export function limparLetra(t) {
  return String(t ?? '').replace(/\r\n?/g, '\n').replace(/[\u200b\ufeff]/g, '').split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
