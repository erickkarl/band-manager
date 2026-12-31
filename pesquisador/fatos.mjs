// O que dá para responder sem IA: que música é (base de letras), de quem é a gravação original e a ficha feita só de
// dados conferidos (musica.js), das partes tiradas da letra e de contas simples de tom, andamento e afinação.
import { criar, compararLetra, palavras, mesmoArtista, mesmoTitulo, outraVersao, normal } from '../musica/musica.js'
import * as letras from './letras.mjs'
import { estrutura, resumoPartes, relogio } from './partes.mjs'

export const INST = ['voz', 'guitarra', 'violao', 'baixo', 'bateria', 'percussao', 'teclado', 'sopro', 'outro']
export const noPrazo = (p, ms, vazio) => { let t; return Promise.race([Promise.resolve(p).catch(() => vazio), new Promise(ok => { t = setTimeout(ok, Math.max(0, ms), vazio) })]).finally(() => clearTimeout(t)) }

/** musica.js com a base local respondendo pelo LRCLIB: mais rápido e sem pesar no site. O que não está nela vai à rede. */
export function criarMusica({ fetch: rede = globalThis.fetch } = {}) {
  return criar({ fetch: async (url, o) => {
    if (url.startsWith('https://lrclib.net/api/search?track_name=') && letras.disponivel()) {
      const q = new URL(url).searchParams, l = letras.porTitulo(q.get('track_name'), q.get('artist_name') ?? '').slice(0, 40)
      if (l.length) return new Response(JSON.stringify(l.map(letras.comoLrclib)))
    }
    return rede(url, o)
  } })
}

// ---------------------------------------------------------------- que música é

/** Letras abertas de uma música: base local e, se ela não tem, o site. */
export async function letrasDe({ title, artist }, rede = globalThis.fetch) {
  const vistos = new Set(), juntar = l => l.filter(f => !vistos.has(f.doc) && vistos.add(f.doc)).slice(0, 10).map(f => ({ ...f, plain: letras.letraDe(f)?.plain ?? '' }))
  let l = juntar(letras.porTitulo(title, artist)); if (!l.length && artist) l = juntar(letras.porTitulo(title))
  for (const q of l.length ? [] : [artist && { track_name: title, artist_name: artist }, { track_name: title }].filter(Boolean)) {
    try {
      const r = await rede('https://lrclib.net/api/search?' + new URLSearchParams(q), { headers: { 'user-agent': 'BandManager/0.2' }, signal: AbortSignal.timeout(20000) })
      l = r.ok ? (await r.json()).filter(x => x.plainLyrics).slice(0, 8).map(x => ({ title: x.trackName, artist: x.artistName, duration: x.duration, id: x.id, plain: x.plainLyrics })) : []
    } catch { l = [] }
    if (l.length) break
  }
  return l
}
export async function compararCom(texto, musica, rede, lidas = letrasDe(musica, rede)) {
  const T = palavras(texto).slice(0, 400)
  const m = (await lidas).map(f => ({ ...f, ...compararLetra(T, f.plain) })).sort((a, b) => b.pares + b.ordem - a.pares - a.ordem)[0]
  return m ? { title: m.title, artist: m.artist, duration: m.duration, id: m.id, pares: m.pares, novos: m.novos, ordem: m.ordem, n: T.length, url: 'https://lrclib.net/api/get/' + m.id } : null
}
// O repertório é uma lista curta: a chance de acertar por acaso é bem menor que na base inteira.
export const confiancaRepertorio = c => Math.min(0.99, Math.round(1000 / (1 + Math.exp(-(-6.5 + 16 * c.novos + 6 * c.ordem)))) / 1000)

const pct = x => Math.round(x * 100) + '%'
const provaDe = c => `${pct(c.pares)} dos pares de palavras vizinhas batem com a letra`
const SEMVOZ = 'trecho sem voz: não dá para reconhecer pela letra'

/** Primeira passada: só texto contra letras. `folga` diz o que ainda vale perguntar a uma IA. */
export async function identificar(ped, { rede } = {}) {
  const rep = (ped.repertorio ?? []).slice(0, 200), prontos = [], lidas = new Map(), de = s => lidas.get(s) ?? lidas.set(s, letrasDe(s, rede)).get(s)
  for (const t of ped.trechos ?? []) {
    const base = { trecho: t.trecho, title: '', artist: '', song_id: null, confianca: 0, prova: '', fonte: '' }, n = palavras(t.texto).length
    if (n < 5) { prontos.push({ r: { ...base, prova: n ? 'poucas palavras ouvidas: não dá para reconhecer pela letra' : SEMVOZ } }); continue }
    const achadas = letras.buscar(t.texto, { quantas: 5 }), a = achadas[0]
    let meu = null
    for (const s of rep) { const c = s.title && await compararCom(t.texto, s, rede, de(s)); if (c && (!meu || c.pares + c.ordem > meu.c.pares + meu.c.ordem)) meu = { s, c, conf: confiancaRepertorio(c) } }
    // vale a do repertório se é a mesma que a base achou ou se bate quase tão bem quanto ela
    const mesma = meu && a && mesmoTitulo(meu.c.title, a.title)
    if (meu && meu.conf >= 0.5 && (mesma || !a || meu.c.pares >= a.pares * 0.8)) {
      prontos.push({ r: { ...base, title: meu.s.title, artist: meu.s.artist ?? '', song_id: meu.s.id, confianca: Math.max(meu.conf, mesma ? a.confianca : 0), prova: provaDe(meu.c), fonte: meu.c.url }, candidatos: mesma ? a.artistas : [] })
    } else if (a && a.confianca >= 0.25) {
      const s = rep.find(s => mesmoTitulo(s.title, a.title) && (!s.artist || a.artistas.some(x => mesmoArtista(x.artist, s.artist))))
      prontos.push({ r: { ...base, title: a.title, artist: a.artist, song_id: s?.id ?? null, confianca: a.confianca, prova: provaDe(a) + (a.confianca < 0.6 ? '; é pouco para ter certeza' : ''), fonte: a.url }, candidatos: a.artistas, achadas })
    } else prontos.push({ r: { ...base, confianca: a ? Math.min(0.2, a.confianca) : 0, prova: letras.disponivel() ? 'nenhuma letra conhecida bate com o que foi ouvido' : 'base de letras indisponível e nada do repertório bate' }, achadas })
  }
  return prontos
}

/**
 * De quem é a gravação original, entre os artistas que têm essa letra. Pergunta ao musica.js pelo mais gravado; se ele
 * não tem certeza, pelos seguintes, e fica com a gravação mais antiga.
 */
export async function original(titulo, candidatos, m, { prazo = 90000, guardar } = {}) {
  const fim = Date.now() + prazo, refs = [], ordem = [...candidatos].sort((a, b) => b.n - a.n), maior = ordem[0]?.n ?? 0
  for (const c of ordem.slice(0, 3)) {
    if (refs.length && (c.n < maior * 0.15 || Date.now() > fim - 15000)) break
    if (refs.some(r => mesmoArtista(r.artist, c.artist))) continue
    const t = c.title && mesmoTitulo(c.title, titulo) && !outraVersao(c.title, '', titulo) ? c.title : titulo, k = `${normal(t)}|${normal(c.artist)}`
    let r = guardar?.ler(k)
    // passou do prazo: a busca termina sozinha e o que ela achar fica guardado para o próximo pedido
    if (!r) r = await noPrazo(Promise.resolve(m.referencia({ title: t, artist: c.artist })).then(r => { if (r && r.confidence >= 0.5) guardar?.por(k, r); return r }), fim - Date.now(), null)
    const de = r?.pedido ?? r // resposta sobre outra música ou outro artista não serve
    if (r && !(mesmoTitulo(de.title, titulo) && mesmoArtista(de.artist, c.artist) && mesmoTitulo(r.title, titulo))) r = null
    if (r) refs.push(r)
    if (r && r.confidence >= 0.8 && !r.avisos?.length) break
    if (r && r.original === false && r.confidence >= 0.6) break // já achou uma anterior com prova
  }
  if (!refs.length) return null
  // ano igual ou desconhecido não decide: fica a mais segura
  const com = refs.filter(r => r.year && r.confidence >= 0.4), v = com.sort((a, b) => a.year - b.year || b.confidence - a.confidence)[0] ?? refs.sort((a, b) => b.confidence - a.confidence)[0]
  const outra = refs.find(r => r !== v && r.year === v.year && !mesmoArtista(r.artist, v.artist))
  return { ...v, avisos: [...(v.avisos ?? []), ...(outra ? [`"${v.title}" saiu no mesmo ano (${v.year}) com ${v.artist} e com ${outra.artist}: confira qual é a original.`] : [])] }
}

// ---------------------------------------------------------------- teoria: contas, não opinião

const MAIOR = { C: 'C D E F G A B', G: 'G A B C D E F#', D: 'D E F# G A B C#', A: 'A B C# D E F# G#', E: 'E F# G# A B C# D#', B: 'B C# D# E F# G# A#', 'F#': 'F# G# A# B C# D# E#', 'C#': 'Db Eb F Gb Ab Bb C', Db: 'Db Eb F Gb Ab Bb C', Ab: 'Ab Bb C Db Eb F G', Eb: 'Eb F G Ab Bb C D', Bb: 'Bb C D Eb F G A', F: 'F G A Bb C D E' }
const RELATIVA = { Am: 'C', Em: 'G', Bm: 'D', 'F#m': 'A', 'C#m': 'E', 'G#m': 'B', Abm: 'B', 'D#m': 'F#', Ebm: 'F#', Bbm: 'Db', Fm: 'Ab', Cm: 'Eb', Gm: 'Bb', Dm: 'F' }
export function campo(tom) {
  const menor = /m$/.test(tom ?? ''), e = MAIOR[menor ? RELATIVA[tom] : tom]?.split(' '); if (!e) return null
  const q = ['', 'm', 'm', '', '', 'm', '°'], ac = e.map((n, i) => n + q[i]), g = menor ? 5 : 0, gira = v => [...v.slice(g), ...v.slice(0, g)]
  return { notas: gira(e), acordes: gira(ac) }
}
const SEMI = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 }
export function lerAfinacao(t) {
  const v = String(t ?? '').split(' ').map(x => SEMI[x]), padrao = { 6: [4, 9, 2, 7, 11, 4], 7: [11, 4, 9, 2, 7, 11, 4], 4: [4, 9, 2, 7], 5: [11, 4, 9, 2, 7] }[v.length]
  if (!padrao || v.some(x => x === undefined)) return ''
  const d = v.map((x, i) => (x - padrao[i] + 18) % 12 - 6), alto = d.at(-1), tons = n => n === 1 ? 'meio tom' : n === 2 ? '1 tom' : n % 2 ? `${(n - 1) / 2} tom e meio`.replace(/^(\d+) tom/, (_, k) => k > 1 ? `${k} tons` : '1 tom') : `${n / 2} tons`
  if (d.every(x => x === 0)) return 'afinação padrão'
  const geral = alto ? `${tons(Math.abs(alto))} ${alto < 0 ? 'abaixo' : 'acima'} da padrão` : ''
  if (d.every(x => x === alto)) return geral
  if (d.slice(1).every(x => x === alto) && d[0] === alto - 2) return `corda mais grave solta 1 tom abaixo das outras (drop)${geral ? ', tudo ' + geral : ''}`
  return 'afinação alternativa: confira corda por corda'
}

// Nome da parte no Hooktheory -> nas nossas. A progressão é ligada pelo nome, não pelo tempo.
const PARTE = [[/^intro/i, 'Introdução'], [/^pre-?chorus$/i, 'Pré-refrão'], [/^chorus$/i, 'Refrão'], [/^verse$/i, 'Verso'], [/^bridge$/i, 'Ponte'], [/^(instrumental|solo)( 1)?$/i, 'Instrumental'], [/^outro$/i, 'Final'], [/^verse and pre-?chorus$/i, 'Verso'], [/^pre-?chorus and chorus$/i, 'Refrão']]
export function porAcordes(est, harm) {
  const de = new Map(); for (const [re, nome] of PARTE) for (const p of harm?.partes ?? []) if (re.test(p.parte) && !de.has(nome)) de.set(nome, p.acordes)
  return est.map(x => ({ ...x, acordes: de.get(x.parte.replace(/ \d+$/, '')) ?? '' }))
}

const NOMES = { voz: 'voz', guitarra: 'guitarra', violao: 'violão', baixo: 'baixo', bateria: 'bateria', percussao: 'percussão', teclado: 'teclado', sopro: 'sopro', outro: 'outros' }
/** Guias por instrumento só com fatos. `fatos` é o que uma IA local pode reescrever, sem acrescentar nada. */
export function guias(ref, est, letra, materiais, quer) {
  const p = resumoPartes(letra, est, ref.duration), c = ref.modal ? null : campo(ref.key), saida = [], h = relogio
  const url = n => (ref.sources ?? []).find(s => n.test(s.name))?.url
  const bpm = ref.bpm && Math.round(ref.bpm), lista = v => v.length > 1 ? v.slice(0, -1).join(', ') + ' e ' + v.at(-1) : v[0]
  const treino = bpm && `Comece com o metrônomo em ${Math.round(bpm * 0.7)} BPM e suba até ${bpm} BPM, o andamento da gravação.`
  const refr = p?.refroes.length ? (p.refroes.length > 1 ? `O refrão começa em ${lista(p.refroes.map(h))}: decore uma vez e repita.` : `O refrão começa em ${h(p.refroes[0])}.`) : ''
  const inst = p?.instrumentais.length ? `Há trecho sem voz em ${lista(p.instrumentais.map(x => `${h(x.inicio)} (${x.nota.replace(' sem voz', '')})`))}: é onde costuma ficar o solo.` : ''
  for (const i of quer.length ? quer : ['guitarra', 'baixo', 'bateria', 'voz']) {
    const tabs = materiais.filter(x => x.kind === 'tablatura'), t = tabs.find(x => x.instrument === i) ?? (i === 'violao' ? tabs.find(x => x.instrument === 'guitarra') : null)
    const af = t?.tuning ?? '', dif = t?.difficulty ? Math.min(5, Math.max(1, Math.round(t.difficulty))) : null, dica = [], fontes = new Set()
    const usa = (texto, ...f) => { const u = f.filter(Boolean); if (texto && u.length) { dica.push(texto); u.forEach(x => fontes.add(x)) } }
    const uTom = url(/Hook/) ?? url(/Acoustic/), uBpm = url(/Hook/) ?? url(/Deezer|Acoustic/), uLetra = letra?.source?.url
    if (af) usa(`Afine em ${af} (${lerAfinacao(af) || 'confira corda por corda'}).`, t.url)
    if (c && ['guitarra', 'violao', 'baixo', 'teclado', 'sopro', 'outro'].includes(i)) usa(['baixo', 'sopro'].includes(i) ? `No tom de ${ref.key}, as notas da escala são ${c.notas.join(' ')}: use-as para achar as linhas de ouvido.` : `Tom de ${ref.key}: os acordes desse tom são ${c.acordes.join(' ')}. Teste por eles primeiro.`, uTom)
    if (i === 'voz' && p) { usa(`Sua entrada é em ${h(p.entrada)}${p.entrada >= 3 ? `, depois de ${Math.round(p.entrada)} s de introdução` : ''}.`, uLetra); if (p.ritmo) usa(`São cerca de ${p.ritmo} palavras por minuto quando canta: ${p.ritmo > 130 ? 'treine a letra falada, no tempo, antes de cantar' : 'há espaço para respirar entre as frases'}.`, uLetra) }
    if (['bateria', 'percussao'].includes(i)) usa(p && est.length > 2 ? `Marque as viradas nas trocas de parte: ${est.filter(x => x.inicio > 0).slice(0, 6).map(x => `${x.parte.toLowerCase()} em ${h(x.inicio)}`).join(', ')}.` : '', uLetra)
    if (['guitarra', 'teclado', 'sopro', 'outro'].includes(i)) usa(inst, uLetra)
    const prog = est.find(x => x.parte === 'Refrão' && x.acordes) ?? est.find(x => x.acordes)
    if (prog && ['guitarra', 'violao', 'baixo', 'teclado'].includes(i)) usa(`${i === 'baixo' ? 'Siga as tônicas de' : 'Treine em laço a progressão de'} ${prog.parte.toLowerCase().replace(/ \d+$/, '')}: ${prog.acordes}.`, url(/Hook/))
    usa(refr, uLetra)
    if (i !== 'voz') usa(treino, uBpm)
    if (t && t.instrument !== i) usa('A tablatura aberta é a da guitarra: adapte para o violão.', t.url)
    const resumo = [`${ref.key ? `Tom de ${ref.key}` : ''}${ref.key && bpm ? ', ' : ''}${bpm ? `${bpm} BPM` : ''}`, dif ? `Dificuldade ${dif} de 5 no Songsterr` : '', p && !dif && est.length ? `${est.length} partes na gravação` : ''].filter(Boolean).join('. ')
    if (t && dif) fontes.add(t.url)
    if (ref.key && uTom) fontes.add(uTom); else if (bpm && uBpm) fontes.add(uBpm)
    if (!fontes.size && uLetra) fontes.add(uLetra)
    if (!fontes.size || (!resumo && !dica.length)) continue
    saida.push({ instrument: i, tuning: af, difficulty: dif, resumo: resumo ? resumo[0].toUpperCase() + resumo.slice(1) + '.' : `Dados abertos para ${NOMES[i]}.`, dicas: dica.slice(0, 6), fontes: [...fontes].slice(0, 6) })
  }
  return saida
}

// ---------------------------------------------------------------- ficha

export async function ficha(ped, m, { prazo = 8 * 60e3, guardar } = {}) {
  const fim = Date.now() + prazo, resta = x => Math.min(x, fim - Date.now()), mus = ped.musica ?? {}
  const k = `${normal(mus.title)}|${normal(mus.artist)}`
  let ref = guardar?.ler(k)
  if (!ref) { ref = await noPrazo(m.referencia({ title: mus.title, artist: mus.artist }), resta(6 * 60e3), null); if (ref && ref.confidence >= 0.5 && !ref.avisos?.some(a => /não respondeu/.test(a))) guardar?.por(k, ref) }
  // Na dúvida, pergunta também pelos outros artistas que gravaram a mesma letra (base local): a original pode ser de um deles.
  if (ref && (ref.confidence < 0.8 || ref.avisos?.length) && ref.original !== false && letras.disponivel()) {
    const l = letras.porTitulo(ref.title, ref.artist)[0], plain = l && letras.letraDe(l)?.plain, a = plain && letras.buscar(plain.split(/\s+/).slice(0, 160).join(' '), { quantas: 1 })[0]
    const outros = a && a.pares > 0.8 ? a.artistas.filter(x => !mesmoArtista(x.artist, ref.artist)) : []
    const o = outros.length ? await original(ref.title, outros, m, { prazo: resta(150e3), guardar }) : null
    if (o?.confidence >= 0.6 && o.year && o.year < (ref.year ?? 9999)) {
      ref = { ...o, original: false, pedido: { title: ref.title, artist: ref.artist }, avisos: [`A gravação de ${ref.artist} é regravação. A original é de ${o.artist} (${o.year}); prova: mesma letra na base local e data anterior no MusicBrainz.`, ...(o.avisos ?? [])] }
      guardar?.por(k, ref)
    }
  }
  // a letra pedida pela duração da original; os tempos servem para achar as partes mesmo se a banda já tem a letra
  const [letra, mats, harm] = ref ? await Promise.all([noPrazo(m.letra(ref), resta(60e3), null), noPrazo(m.materiais(ref), resta(150e3), []), noPrazo(m.harmonia?.(ref), resta(60e3), null)]) : [null, []]
  const quer = (ped.instrumentos ?? []).filter(i => INST.includes(i)), tem = new Set(ped.tem?.materiais ?? []), n = {}, duvidas = [...(ref?.avisos ?? [])]
  if (!ref) duvidas.push('As fontes abertas não acharam esta música (ou não responderam). Confira o título e o artista.')
  const est = letra?.synced ? porAcordes(estrutura(letra, ref.duration), harm) : [], bpmAntes = ref?.bpm
  // Hooktheory é escrito por gente; Deezer e AcousticBrainz são estimativa de máquina
  if (harm) { ref = { ...ref, key: harm.key ?? ref.key, modal: harm.modal, bpm: harm.bpm ?? ref.bpm, sources: [...(ref.sources ?? []), harm.source] } }
  if (ref) {
    if (!letra) duvidas.push('Não achei letra aberta com a mesma duração da gravação original.')
    else if (!letra.synced) duvidas.push('A letra aberta não tem tempos: sem eles não dá para marcar as partes.')
    else if (!est.some(x => x.parte === 'Refrão')) duvidas.push('Não achei um refrão que se repete na letra: as partes são uma estimativa.')
    if (est.length) duvidas.push('As partes foram achadas pelos tempos e repetições da letra, sem ouvir a gravação. Confira solo e final de ouvido.')
    if (harm) {
      if (est.some(x => x.acordes)) duvidas.push('Os acordes por parte são do Hooktheory e foram ligados pelo nome da parte: confira se cada verso usa a mesma progressão.')
      if (bpmAntes && harm.bpm && Math.abs(bpmAntes / harm.bpm - 1) > 0.04) duvidas.push(`O Hooktheory indica ${harm.bpm} BPM e a análise automática ${Math.round(bpmAntes)} BPM.`)
    }
    if (harm?.key) { if (harm.modal) duvidas.push(`A harmonia em ${harm.key} usa outro modo: nem todos os acordes são os comuns do tom.`) } else if (ref.key) duvidas.push('O tom é estimativa de computador sobre a gravação: confira no instrumento.'); else duvidas.push('Não achei o tom em fonte aberta.')
    if (harm?.bpm) { if (harm.bpmVaria) duvidas.push('No Hooktheory o andamento muda de uma parte para outra: confira o BPM com o metrônomo.') } else if (ref.bpm) duvidas.push('O BPM é estimativa automática e pode vir em dobro ou pela metade.'); else duvidas.push('Não achei o BPM em fonte aberta.')
    if (!harm?.time) duvidas.push('Não achei o compasso em fonte aberta.')
    for (const i of quer) if (['guitarra', 'baixo', 'bateria'].includes(i) && !mats.some(x => x.kind === 'tablatura' && x.instrument === i)) duvidas.push(`Não achei tablatura aberta de ${NOMES[i]}.`)
  }
  return {
    ref, letraInteira: letra,
    r: {
      id: ped.id, tipo: 'pesquisar',
      referencia: { title: ref?.title ?? mus.title ?? '', artist: ref?.artist ?? mus.artist ?? '', album: ref?.album ?? null, year: ref?.year ?? null, duration: ref?.duration ?? null, key: ref?.key ?? null, bpm: ref?.bpm ?? null, time: harm?.time ?? null, tuning: mats.find(x => x.kind === 'tablatura' && x.instrument === 'guitarra')?.tuning ?? mats.find(x => x.kind === 'tablatura' && x.instrument === 'violao')?.tuning ?? null },
      estrutura: est, guias: ref ? guias(ref, est, letra, mats, quer) : [],
      materiais: mats.filter(x => (!x.instrument || !quer.length || quer.includes(x.instrument)) && !tem.has(x.url)).filter(x => { const k = x.kind + x.instrument; return (n[k] = (n[k] ?? 0) + 1) <= 2 })
        .map(x => ({ kind: x.kind, instrument: x.instrument, title: x.title, url: x.url, source: x.source, nota: x.nota ?? '', verificado: x.verificado !== false })),
      letra: ped.tem?.letra ? null : letra, fontes: [...(ref?.sources ?? []), ...(letra ? [letra.source] : [])], duvidas: [...new Set(duvidas)],
    },
  }
}
