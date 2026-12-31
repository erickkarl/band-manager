import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { criar, mesmoTitulo, mesmoArtista, outraVersao, semelhancaLetra, afinacao, instrumentoSongsterr, compararLetra, quase, limparLetra, lerHarmonia, normal } from '../musica.js'

const gravado = JSON.parse(fs.readFileSync(new URL('./gravado.json', import.meta.url), 'utf8'))
const semEspera = async () => {}
const falso = (mudar = () => null) => async url => {
  const m = mudar(url); if (m) return m
  const g = gravado[url]
  if (!g) throw new Error('sem gravação: ' + url)
  return new Response(g.corpo, { status: g.status })
}
const novo = mudar => criar({ fetch: falso(mudar), espera: semEspera })

test('títulos: acento, parênteses, apóstrofo e remasterização não atrapalham', () => {
  assert.ok(mesmoTitulo('À Sua Maneira', 'a sua maneira'))
  assert.ok(mesmoTitulo('Primeiros Erros', 'Primeiros Erros (Chove)'))
  assert.ok(mesmoTitulo('I Love Rock ’n’ Roll', "I Love Rock 'N Roll"))
  assert.ok(mesmoTitulo('Tempo Perdido - Remasterizado 2011', 'Tempo Perdido'))
  assert.ok(!mesmoTitulo('Eu Sei', 'Eu Sei Que Vou Te Amar'))
})
test('artistas: "The", participação e banda de apoio', () => {
  assert.ok(mesmoArtista('The Beatles', 'Beatles'))
  assert.ok(mesmoArtista('Bob Marley & The Wailers', 'Bob Marley'))
  assert.ok(mesmoArtista('Titas', 'Titãs'))
  assert.ok(!mesmoArtista('Gilberto Gil', 'Gilberto'))
  assert.ok(!mesmoArtista('Hello Adele Tribute', 'Hello Adele'))
})
test('versões: rejeita ao vivo e cover, aceita remasterizada e título que contém a palavra', () => {
  for (const t of ['Layla (Acoustic Live)', 'Tempo Perdido (Ao Vivo)', 'Hurt - Karaoke Version', 'X (Acústico)', 'X - Remix', 'Tudo Que Vai / Tempo Perdido Ao Vivo', 'Tempo Perdido (Versão Reggae)']) assert.ok(outraVersao(t), t)
  for (const t of ['Tempo Perdido (Remasterizado)', 'Live and Let Die', 'Live Forever', 'Primeiros Erros (Chove)', 'X - 2011 Remaster', 'X (Versão do Álbum)', 'X (Original Studio Mix)', 'X (Album Version)']) assert.ok(!outraVersao(t), t)
  assert.ok(outraVersao('Hurt', 'live, 1995-10-11'))
})
test('semelhança de letra e limpeza', () => {
  const a = 'um dois tres quatro cinco seis sete oito nove dez onze doze'
  assert.equal(semelhancaLetra(a, a.toUpperCase()), 1)
  assert.equal(semelhancaLetra(a, 'nada a ver com a outra letra que foi escrita aqui em cima agora mesmo'), 0)
  assert.equal(limparLetra('a  \r\n\r\n\r\n\r\n b\u200b '), 'a\n\nb')
})
test('Songsterr: afinação e instrumentos', () => {
  assert.equal(afinacao([64, 59, 55, 50, 45, 40]), 'E A D G B E')
  assert.equal(afinacao([43, 38, 33, 28]), 'E A D G')
  assert.equal(afinacao([63, 58, 54, 49, 44, 39]), 'Eb Ab C# F# Bb Eb')
  assert.equal(instrumentoSongsterr({ instrumentId: 66, name: 'Renato Russo (Vocal)' }), 'voz')
  assert.equal(instrumentoSongsterr({ instrumentId: 34, name: 'x' }), 'baixo')
  assert.equal(instrumentoSongsterr({ instrumentId: 1024, name: 'Dave | Drums' }), 'bateria')
  assert.equal(instrumentoSongsterr({ instrumentId: 1024, name: 'Alan White | Shaker' }), 'percussao')
  assert.equal(instrumentoSongsterr({ instrumentId: 25, name: '' }), 'violao')
})

test('Tempo Perdido: álbum original, não a coletânea', async () => {
  const m = novo(), r = await m.referencia({ title: 'Tempo Perdido', artist: 'Legião Urbana' })
  assert.equal(r.album, 'Dois'); assert.equal(r.year, 1986); assert.equal(r.artist, 'Legião Urbana')
  assert.ok(Math.abs(r.duration - 301) <= 2); assert.equal(r.isrc, 'BREMI8600025'); assert.ok(r.confidence > 0.8); assert.equal(r.original, true)
  for (const k of ['deezer', 'apple']) assert.match(r.links[k], /^https:/)
  const l = await m.letra(r)
  assert.ok(l.plain.length > 100); assert.match(l.synced, /^\[\d\d:\d\d/); assert.equal(l.source.name, 'LRCLIB')
  const x = await m.materiais(r)
  for (const i of ['guitarra', 'baixo', 'bateria']) assert.equal(x.filter(y => y.kind === 'tablatura' && y.instrument === i).length, 1, i)
  assert.ok(x.some(y => y.source === 'YouTube')); assert.equal(x.find(y => y.source === 'Cifras.com.br').verificado, false)
  for (const y of x) assert.ok(y.title && y.url && y.source && 'tuning' in y && 'difficulty' in y)
})
test('Primeiros Erros pedido como Capital Inicial volta para Kiko Zambianchi', async () => {
  const r = await novo().referencia({ title: 'Primeiros Erros', artist: 'Capital Inicial' })
  assert.equal(r.artist, 'Kiko Zambianchi'); assert.equal(r.album, 'Choque'); assert.equal(r.year, 1985)
  assert.equal(r.original, false); assert.equal(r.pedido.artist, 'Capital Inicial'); assert.match(r.avisos[0], /regravação/)
})
test('Hurt pedido como Johnny Cash volta para Nine Inch Nails', async () => {
  const r = await novo().referencia({ title: 'Hurt', artist: 'Johnny Cash' })
  assert.equal(r.artist, 'Nine Inch Nails'); assert.equal(r.album, 'The Downward Spiral'); assert.equal(r.year, 1994)
})
test('homônima: Hello da Adele não vira Lionel Richie', async () => {
  const r = await novo().referencia({ title: 'Hello', artist: 'Adele' })
  assert.equal(r.artist, 'Adele'); assert.equal(r.album, '25'); assert.equal(r.year, 2015)
})
test('sem a data de quem foi pedido, gravação "anterior" vira aviso e não troca o artista', async () => {
  // MusicBrainz só falha na busca do artista pedido
  const m = novo(u => u.includes('musicbrainz') && u.includes('artist%3A%22Johnny') && !u.includes('NOT') ? new Response('', { status: 503 }) : u in gravado ? null : new Response('{"data":[],"results":[],"recordings":[]}'))
  const r = await m.referencia({ title: 'Hurt', artist: 'Johnny Cash' })
  assert.equal(r.artist, 'Johnny Cash'); assert.ok(r.confidence < 0.6); assert.ok(r.avisos.length)
})
test('só há relançamento tardio no MusicBrainz: procura a original antes do ano do iTunes', async () => {
  const rec = (id, artist, date, n = 1) => ({ id, title: 'Canção Nova', length: 200000, 'first-release-date': date, 'artist-credit': [{ name: artist, artist: { name: artist } }], releases: Array.from({ length: n }, () => ({ title: 'Disco', date, status: 'Official', 'release-group': { id: id + 'g', title: 'Disco', 'primary-type': 'Album' } })) })
  const obscuros = Array.from({ length: 9 }, (_, i) => rec('o' + i, 'Homônimo ' + i, String(1960 + i))), letra = Array.from({ length: 60 }, (_, i) => 'palavra' + i).join(' ')
  const m = criar({ espera: semEspera, fetch: async url => {
    const u = decodeURIComponent(url), j = x => new Response(JSON.stringify(x))
    if (u.includes('/recording?')) {
      if (!u.includes('NOT artist')) return j({ count: 1, recordings: u.includes('Banda B') ? [rec('b', 'Banda B', '2006', 3)] : [rec('a', 'Banda A', '2025')] })
      const teto = Number(/TO (\d+)/.exec(u)[1]); return j({ count: 9, recordings: [...obscuros, rec('b', 'Banda B', '2006', 3), rec('c', 'Banda C', '2017', 3)].filter(x => Number(x['first-release-date']) <= teto) })
    }
    if (u.includes('itunes')) return j({ results: u.includes('Banda A') ? [{ trackName: 'Canção Nova', artistName: 'Banda A', releaseDate: '2007-01-01', trackTimeMillis: 200000 }] : [] })
    if (u.includes('lrclib')) { const a = new URL(url).searchParams.get('artist_name'); return j(/^Banda/.test(a) ? [{ trackName: 'Canção Nova', artistName: a, plainLyrics: letra }] : []) }
    return j({ data: [] })
  } })
  const r = await m.referencia({ title: 'Canção Nova', artist: 'Banda A' })
  assert.equal(r.artist, 'Banda B'); assert.equal(r.year, 2006); assert.equal(r.original, false); assert.equal(r.pedido.artist, 'Banda A')
})
test('duas gravações no ano mais antigo: a original é de quem mais gravou a obra', async () => {
  const rec = (id, artist, date, title = 'Canção Nova', releases = []) => ({ id, title, length: 200000, 'first-release-date': date, 'artist-credit': [{ name: artist, artist: { name: artist } }], releases })
  const disco = date => [{ title: 'Disco', date, status: 'Official', 'release-group': { id: 'g' + date, title: 'Disco', 'primary-type': 'Album' } }]
  const obra = [rec('v', 'Vizinha', '1973'), rec('t', 'Autor', '1973'), rec('t2', 'Autor', '1975', 'Canção Nova (live)'), rec('t3', 'Autor', '1980', 'Canção Nova (live)')]
  const m = criar({ espera: semEspera, fetch: async url => {
    const u = decodeURIComponent(url), j = x => new Response(JSON.stringify(x))
    if (u.includes('recording?work=')) return j({ 'recording-count': 4, recordings: obra })
    if (u.includes('/recording?')) return j({ count: 1, recordings: u.includes('NOT artist') ? [] : u.includes('Autor') ? [rec('t', 'Autor', '1973', 'Canção Nova', disco('1973'))] : u.includes('Vizinha') ? [rec('v', 'Vizinha', '1973', 'Canção Nova', disco('1973'))] : [rec('b', 'Banda B', '1991', 'Canção Nova', disco('1991'))] })
    if (u.includes('/recording/')) return j({ relations: [{ work: { id: 'w' }, attributes: ['cover'] }] })
    if (u.includes('/work/')) return j({ relations: obra.map(r => ({ recording: { id: r.id }, attributes: r.id.length > 1 ? ['live'] : [] })) })
    return j(u.includes('lrclib') ? [] : { data: [], results: [] })
  } })
  const r = await m.referencia({ title: 'Canção Nova', artist: 'Banda B' })
  assert.equal(r.artist, 'Autor'); assert.equal(r.year, 1973); assert.ok(r.avisos.some(a => /Vizinha/.test(a)))
})
test('letra só sai se a duração bate com a original', async () => {
  const m = novo(), r = await m.referencia({ title: 'Tempo Perdido', artist: 'Legião Urbana' })
  assert.equal(await m.letra({ ...r, duration: 500 }), null)
  assert.equal(await m.letra({ ...r, duration: null }), null)
  assert.equal(await m.letra(null), null)
})
test('candidatas: sem versões, com capa', async () => {
  const c = await novo().candidatas('tempo perdido')
  assert.ok(c.length >= 1); assert.equal(normal(c[0].artist), 'legiao urbana')
  for (const x of c) { assert.deepEqual(Object.keys(x), ['title', 'artist', 'album', 'year', 'duration', 'cover']); assert.ok(!/ao vivo|live/i.test(x.title)) }
  assert.deepEqual(await novo().candidatas('  '), [])
})
for (const fora of ['api.deezer.com', 'itunes.apple.com', 'musicbrainz.org', 'lrclib.net', 'www.songsterr.com', 'www.cifras.com.br']) {
  test(`queda de ${fora} não derruba o resto`, async () => {
    const m = novo(u => u.includes(fora) ? new Response('{}', { status: 503 }) : u in gravado ? null : new Response('{"data":[],"results":[],"recordings":[]}', { status: 200 }))
    const r = await m.referencia({ title: 'Tempo Perdido', artist: 'Legião Urbana' })
    assert.ok(r); assert.equal(r.artist, 'Legião Urbana')
    if (fora === 'musicbrainz.org') { assert.ok(r.confidence < 0.6); assert.ok(r.avisos.length) }
    await m.letra(r); assert.ok(Array.isArray(await m.materiais(r)))
  })
}
test('tudo fora do ar: null e listas vazias, sem exceção', async () => {
  const m = criar({ fetch: async () => { throw new Error('sem rede') }, espera: semEspera })
  assert.equal(await m.referencia({ title: 'X', artist: 'Y' }), null)
  assert.deepEqual(await m.candidatas('x'), []); assert.deepEqual(await m.materiais({ title: 'X', artist: 'Y', links: {} }), [])
  assert.equal(await m.letra({ title: 'X', artist: 'Y', duration: 100 }), null)
})
test('repete em 503 respeitando Retry-After e envia o User-Agent combinado', async () => {
  let n = 0; const pausas = []; let ua = ''
  const m = criar({ espera: async ms => { pausas.push(ms) }, fetch: async (u, o) => { ua = o.headers['user-agent']; if (!u.includes('deezer')) return new Response('{"results":[]}'); return ++n < 3 ? new Response('', { status: 503, headers: { 'retry-after': '3' } }) : new Response('{"data":[{"id":1,"title":"A","artist":{"name":"B"},"album":{"title":"C"},"duration":100}]}') } })
  assert.equal((await m.candidatas('a')).length, 1); assert.equal(n, 3); assert.ok(pausas.filter(p => p === 3000).length === 2); assert.equal(ua, 'BandManager/0.2')
})

// MusicBrainz de mentira, só para as regras de desempate e de título comum.
const gravacao = (id, artist, date, n = 1) => ({ id, title: 'Canção', length: 200000, 'first-release-date': date, isrcs: [], 'artist-credit': [{ name: artist, artist: { name: artist } }], releases: Array.from({ length: n }, () => ({ title: 'Disco de ' + artist, date, status: 'Official', 'release-group': { id: 'd' + id, title: 'Disco de ' + artist, 'primary-type': 'Album' } })) })
const acervo = ({ antes = [], obra = null, porArtista, letras = null }) => criar({ espera: semEspera, fetch: async u => {
  u = decodeURIComponent(u); const j = x => new Response(JSON.stringify(x))
  if (u.includes('lrclib') && letras) return j((letras[/artist_name=([^&]*)/.exec(u)?.[1]] ?? []).map(l => ({ trackName: 'Canção', artistName: /artist_name=([^&]*)/.exec(u)[1], plainLyrics: l[0], syncedLyrics: l[1] ?? null })))
  if (u.includes('lrclib')) return j([{ id: 1, trackName: 'Canção', artistName: /artist_name=([^&]*)/.exec(u)?.[1] ?? '', albumName: '', duration: 200, plainLyrics: 'um dois tres quatro cinco seis sete oito nove dez onze doze' }])
  if (!u.includes('musicbrainz')) return j({ data: [], results: [] })
  if (u.includes('recording?work=')) return j({ 'recording-count': obra.length, recordings: obra })
  if (u.includes('/work/')) return j({ relations: obra.map(g => ({ recording: { id: g.id }, attributes: [] })) })
  if (u.includes('/recording/')) return j({ relations: obra ? [{ work: { id: 'w' }, attributes: ['cover'] }] : [] })
  if (u.includes('NOT artist')) return j({ count: antes.length, recordings: antes })
  const a = Object.keys(porArtista).find(x => u.includes(`artist:"${x}"`))
  return j({ count: 1, recordings: a ? [porArtista[a]] : [] })
} })
test('duas gravações no mesmo ano: fica a mais lançada e o empate vira aviso', async () => {
  const obscura = gravacao('1', 'Banda Obscura', '1967-01'), autor = gravacao('2', 'Autora', '1967-12', 9), famosa = gravacao('3', 'Famoso', '1968')
  const r = await acervo({ antes: [obscura, autor], porArtista: { 'Banda Obscura': obscura, Autora: autor, Famoso: famosa } }).referencia({ title: 'Canção', artist: 'Famoso' })
  assert.equal(r.artist, 'Autora'); assert.match(r.avisos[0], /regravação/); assert.ok(r.avisos.some(a => a.includes('Banda Obscura')))
})
test('homônima mais antiga com a letra colada por engano não vira a original', async () => {
  const certa = Array.from({ length: 40 }, (_, i) => 'palavra' + i).join(' '), dela = Array.from({ length: 40 }, (_, i) => '[00:1' + i % 10 + '.00] verso' + i).join('\n')
  const homonima = gravacao('1', 'Homônimo', '1991', 3), famosa = gravacao('3', 'Famoso', '2006', 9), com = (h, n = 30) => acervo({ antes: [homonima], porArtista: { Homônimo: homonima, Famoso: famosa }, letras: { Famoso: Array(n).fill([certa]), Homônimo: h } }).referencia({ title: 'Canção', artist: 'Famoso' })
  for (const [h, n, quem] of [
    [[[certa, dela], [certa, dela], [certa]], 30, 'Famoso'], // o texto diz uma coisa, a letra com tempos diz outra
    [[[certa]], 30, 'Famoso'], // um registro solto contra 30
    [[[certa], [certa]], 30, 'Homônimo'], [[[certa]], 3, 'Homônimo'], // regravação de verdade continua sendo achada
  ]) { const r = await com(h, n); assert.equal(r.artist, quem, JSON.stringify([h.length, n])); assert.equal(r.original !== false, quem === 'Famoso') }
})
test('título comum: a original vem da lista de gravações da obra', async () => {
  const autor = gravacao('2', 'Autora', '1984'), famosa = gravacao('3', 'Famoso', '1994')
  const r = await acervo({ antes: [], obra: [famosa, autor], porArtista: { Autora: autor, Famoso: famosa } }).referencia({ title: 'Canção', artist: 'Famoso' })
  assert.equal(r.artist, 'Autora'); assert.equal(r.year, 1984); assert.equal(r.pedido.artist, 'Famoso')
})
test('materiais de estudo: faixa sem o instrumento e só com ele, ligadas pelo Songsterr', async () => {
  const m = novo(), r = await m.referencia({ title: 'Hurt', artist: 'Johnny Cash' }), x = await m.materiais(r), e = x.filter(y => /tocar junto|tirar de ouvido/.test(y.nota ?? ''))
  for (const y of e) { assert.equal(y.kind, 'audio'); assert.ok(y.instrument); assert.match(y.url, /^https:\/\/www\.youtube\.com\/watch\?v=/) }
  assert.equal(new Set(e.map(y => y.nota.split(';')[0] + y.instrument)).size, e.length)
})
test('harmonia: tom, BPM, compasso e progressão curta de cada parte; página de outra música não serve', () => {
  const html = "<title>Rua Vazia by Banda Teste Chords, Melody, and Music Theory Analysis - Hooktheory</title> Rua Vazia Chords and Melody by Banda Teste All Sections <b>Verse</b> Chorus Solo 2 Verse chords, key of F# minor, 4/4: [i7 – III – VIIsus4] 3 times, then VI(add9) – VIIsus4 ([F#m7 – A – Esus4] 3 times, then D(add9) – Esus4). Chorus chords, key of F# minor, 4/4: VI – VII6 – i (D – E/G# – F#m). Solo 2 chords, key of A major, 4/4: (nada). Related Music Concepts Song Stats Key F ♯ Minor Tempo 87 BPM Meter 4/4 Key F ♯ Minor Tempo 87 BPM Meter 4/4 Key A Major Tempo 90 BPM Meter 4/4"
  const h = lerHarmonia(html, { title: 'Rua vazia', artist: 'Banda Teste' })
  assert.deepEqual(h, { key: 'F#m', modal: false, bpm: 87, bpmVaria: false, time: '4/4', partes: [{ parte: 'Verse', acordes: 'F#m7 A Esus4 | D(add9) Esus4' }, { parte: 'Chorus', acordes: 'D E/G# F#m' }] })
  const em = b => `<p>Key E Minor Tempo ${b} BPM Meter 4/4</p>`, varia = lerHarmonia('<title>Rua vazia by Banda Teste Chords, x</title>' + [74, 74, 83, 83, 84].map(em).join(' '), { title: 'Rua vazia', artist: 'Banda Teste' })
  assert.equal(varia.bpm, 83); assert.equal(varia.bpmVaria, true)
  assert.equal(lerHarmonia(html, { title: 'Rua vazia', artist: 'Outra' }), null); assert.equal(lerHarmonia('<title>404</title>', { title: 'x', artist: 'y' }), null)
})

test('refrão repetido é uma prova só', () => {
  const canto = 'pela primeira vez '.repeat(12) + 'ninguem mais escuta o vento daquela janela aberta', outra = 'eu sei que foi pela primeira vez que o barco voltou ao porto'
  const c = compararLetra(canto, outra); assert.ok(c.pares > 0.5); assert.ok(c.novos < 0.3, `${c.novos}`)
  assert.equal(compararLetra(canto, canto).novos, 1)
})

test('título ou artista escrito errado é tolerado; outra música do mesmo artista, não', () => {
  assert.ok(quase('Legiao Urbna', 'Legião Urbana')); assert.ok(quase('Tenpo Perdido', 'Tempo Perdido'))
  assert.ok(!quase('Grande Sucesso', 'Musica Rara')); assert.ok(!quase('Hello', 'Help')); assert.ok(!quase('', 'x'))
})
