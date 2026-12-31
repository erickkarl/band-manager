// Regrava as respostas usadas nos testes: node testes/gravar.mjs   (usa a internet)
// Páginas são reduzidas ao que o módulo lê e cada palavra de letra vira uma palavra
// inventada, sorteada na hora e não guardada: a repetição continua igual (é o que os testes usam), a letra não volta.
import fs from 'node:fs'
import crypto from 'node:crypto'
import { criar, estado } from '../musica.js'

export const PEDIDOS = [
  { title: 'Tempo Perdido', artist: 'Legião Urbana' }, { title: 'Primeiros Erros', artist: 'Capital Inicial' },
  { title: 'Hello', artist: 'Adele' }, { title: 'Hurt', artist: 'Johnny Cash' },
]
const SILABAS = 'ba be bi bo ca ce co da de do fa fe fi ga go la le li lo ma me mi mo na ne no pa pe po ra re ri ro sa se si so ta te ti to va ve vi vo'.split(' '), trocas = new Map(), usadas = new Set()
const cod = w => {
  w = w.toLowerCase(); if (trocas.has(w)) return trocas.get(w)
  let n; do n = Array.from({ length: 2 + crypto.randomInt(3) }, () => SILABAS[crypto.randomInt(SILABAS.length)]).join(''); while (usadas.has(n))
  usadas.add(n); trocas.set(w, n); return n
}
const esconder = t => t && t.split('\n').map(l => { const m = /^(\s*\[[^\]]*\])?(.*)$/.exec(l); return (m[1] ?? '') + (m[2].trim() ? ' ' + m[2].trim().split(/\s+/).map(cod).join(' ') : '') }).join('\n').trim()
function reduzirHtml(url, h) {
  if (url.includes('songsterr')) {
    const s = estado(h), x = { songs: { songs: { list: (s?.songs?.songs?.list ?? []).slice(0, 12) } }, meta: { current: s?.meta?.current ? { ...s.meta.current, author: undefined } : null } }
    return [...new Set(h.match(/href="\/a\/wsa\/[^"]+"/g) ?? [])].slice(0, 20).join(' ') + `<script id="state" type="application/json">${JSON.stringify(x)}</script>`
  }
  if (url.includes('youtube')) return h.match(/"lengthSeconds":"\d+"/)?.[0] ?? ''
  return [...new Set(h.match(/href="https:\/\/www\.cifras\.com\.br\/cifra\/[^"]+"/g) ?? [])].slice(0, 400).join(' ')
}
const escolher = (o, ks) => Object.fromEntries(ks.filter(k => o?.[k] !== undefined).map(k => [k, o[k]]))
// Só os campos que o módulo lê: a gravação cai de 9 MB para cerca de 2 MB.
export function reduzirJson(url, d) {
  if (url.includes('acousticbrainz')) return Object.fromEntries(Object.entries(d).filter(([, v]) => v?.[0]).map(([k, v]) => [k, { 0: { tonal: escolher(v[0].tonal, ['key_key', 'key_scale', 'key_strength']), rhythm: escolher(v[0].rhythm, ['bpm']), metadata: { audio_properties: escolher(v[0].metadata?.audio_properties, ['length']) } } }]))
  if (d?.recordings) return { count: d.count, recordings: d.recordings.map(r => ({ ...escolher(r, ['id', 'title', 'disambiguation', 'video', 'length', 'first-release-date', 'isrcs']), 'artist-credit': (r['artist-credit'] ?? []).map(a => ({ name: a.name, joinphrase: a.joinphrase, artist: { name: a.artist?.name } })), releases: (r.releases ?? []).map(l => ({ ...escolher(l, ['title', 'date', 'status']), 'release-group': escolher(l['release-group'], ['id', 'title', 'primary-type', 'secondary-types']) })) })) }
  if (d?.relations) return { id: d.id, relations: d.relations.map(x => ({ attributes: x.attributes, work: x.work && { id: x.work.id }, recording: x.recording && { id: x.recording.id }, url: x.url && { resource: x.url.resource } })) }
  if (url.includes('api.deezer.com/track/')) return escolher(d, ['id', 'title', 'isrc', 'bpm', 'duration', 'release_date'])
  if (d?.data && url.includes('deezer')) return { data: d.data.map(x => ({ ...escolher(x, ['id', 'title', 'duration', 'isrc', 'link']), artist: { name: x.artist?.name }, album: escolher(x.album, ['title', 'cover_big']) })) }
  if (d?.results) return { results: d.results.map(x => escolher(x, ['trackName', 'artistName', 'collectionName', 'releaseDate', 'trackTimeMillis', 'artworkUrl100', 'trackViewUrl'])) }
  return d
}
if (process.argv[1]?.endsWith('gravar.mjs')) {
  const g = {}
  const gravador = async (url, o) => {
    const r = await fetch(url, o)
    if (r.status === 503 || r.status === 429) return r
    if (!r.ok) { g[url] = { status: r.status, corpo: '' }; return r }
    let t = await r.text(), c = t
    if (url.includes('lrclib')) c = t = JSON.stringify(JSON.parse(t).slice(0, 12).map(x => ({ ...escolher(x, ['id', 'trackName', 'artistName', 'albumName', 'duration', 'instrumental']), plainLyrics: esconder(x.plainLyrics), syncedLyrics: esconder(x.syncedLyrics) })))
    else if (!/^\s*[{[]/.test(t)) c = reduzirHtml(url, t)
    else c = t = JSON.stringify(reduzirJson(url, JSON.parse(t)))
    g[url] = { status: 200, corpo: c }
    return new Response(c, { status: 200 })
  }
  const m = criar({ fetch: gravador })
  for (const p of PEDIDOS) { const r = await m.referencia(p); console.log(p.title, '->', r?.artist, r?.album, r?.year, r?.confidence); if (r) { await m.letra(r); console.log((await m.materiais(r)).length, 'materiais') } }
  await m.candidatas('tempo perdido')
  fs.writeFileSync(new URL('./gravado.json', import.meta.url), JSON.stringify(g))
  console.log(Object.keys(g).length, 'respostas')
}
