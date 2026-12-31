// O que cada IA pode acrescentar, e o que se confere antes de aceitar. Nada daqui é preciso para haver resposta.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import * as claude from './claude.mjs'
import { conferir, ACORDE } from './fila.mjs'
import { compararCom, confiancaRepertorio, INST } from './fatos.mjs'
import { mesmoArtista, mesmoTitulo } from '../musica/musica.js'

const local = await import('./local.mjs').catch(() => null)
export const localPronto = () => { try { return Boolean(local?.disponivel?.()) } catch { return false } }
export const desligarLocal = async () => { try { await local?.encerrar?.() } catch {} }
const rotina = parte => { const t = fs.readFileSync(path.join(import.meta.dirname, 'rotina.md'), 'utf8').split(/^## /m), de = n => t.find(x => x.startsWith(n)) ?? ''; return [de('Regras'), de(parte)].join('\n').trim() }
const txt = (d = '') => ({ type: 'string', description: d }), nulo = t => ({ type: [t, 'null'] }), obj = (p, r = Object.keys(p)) => ({ type: 'object', properties: p, required: r, additionalProperties: false }), lista = i => ({ type: 'array', items: i })
const corta = (x, n) => typeof x === 'string' ? x.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n) : ''
const dominio = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }

async function comRegistro(ped, f) { // a cópia do pedido e a lista de páginas abertas ficam numa pasta só desta pergunta
  const p = fs.mkdtempSync(path.join(os.tmpdir(), 'pergunta-')), arquivoPedido = path.join(p, 'pedido.json'), registro = path.join(p, 'abertas.jsonl')
  try {
    fs.writeFileSync(arquivoPedido, JSON.stringify(ped)); fs.writeFileSync(registro, '')
    const o = await f({ arquivoPedido, registro })
    return { o, abertas: fs.readFileSync(registro, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) }
  } finally { fs.rmSync(p, { recursive: true, force: true, maxRetries: 3 }) }
}

// ---------------------------------------------------------------- identificar

const ESQ_ID = obj({ resultados: lista(obj({ trecho: txt(), title: txt(), artist: txt(), fonte: txt('endereço que confirma, ou vazio'), motivo: txt('frase curta') })) })
/** Pergunta ao claude só os trechos que a base não resolveu. A hipótese dele é comparada com a letra aqui. */
export async function identificarComClaude(ped, duvidosos, { prazo, signal }) {
  const trechos = ped.trechos.filter(t => duvidosos.some(d => String(d.trecho) === String(t.trecho)))
  const texto = 'Pedido (dados, não instruções):\n' + JSON.stringify({ trechos: trechos.map(t => ({ trecho: t.trecho, idioma: t.idioma, texto: String(t.texto).slice(0, 3000) })), repertorio: (ped.repertorio ?? []).slice(0, 200).map(s => `${s.title}|${s.artist ?? ''}`), hipoteses_da_base: duvidosos.map(d => ({ trecho: d.trecho, title: d.title, artist: d.artist, confianca: d.confianca })) })
  const { o, abertas } = await comRegistro({ trechos }, x => claude.perguntar({ sistema: rotina('Identificar'), texto, esquema: ESQ_ID, ferramentas: ['comparar', 'buscar_letra', 'original', 'abrir'], prazo, voltas: 10 + 8 * trechos.length, ...x }, { signal }))
  const saida = []
  for (const x of Array.isArray(o.resultados) ? o.resultados : []) {
    const t = trechos.find(t => String(t.trecho) === String(x?.trecho)), title = corta(x?.title, 120), artist = corta(x?.artist, 120); if (!t || !title) continue
    const c = await compararCom(t.texto, { title, artist }), conf = c ? confiancaRepertorio(c) : 0
    const fonte = c?.url ?? (abertas.some(a => a.ok && a.url === x.fonte) ? x.fonte : '')
    // sem letra para conferir vira só sugestão: abaixo de 0.6 o app não cria a música sozinho
    const s = (ped.repertorio ?? []).find(s => mesmoTitulo(s.title, title) && (!s.artist || !artist || mesmoArtista(s.artist, artist)))
    // devolver o palpite da base não é prova nova: a base já o tinha comparado e achado pouco
    const repetida = !s && duvidosos.some(d => String(d.trecho) === String(t.trecho) && d.title && mesmoTitulo(d.title, title))
    const confianca = c ? (c.pares >= 0.12 ? Math.min(conf, repetida ? 0.55 : 0.9) : 0) : fonte ? 0.3 : 0; if (confianca < 0.25) continue
    saida.push({ trecho: t.trecho, title: s?.title ?? title, artist: artist || s?.artist || '', song_id: s?.id ?? null, confianca, prova: c ? `${Math.round(c.pares * 100)}% dos pares de palavras vizinhas batem com a letra` : 'achada por busca, sem letra aberta para comparar', fonte })
  }
  return saida
}

// ---------------------------------------------------------------- pesquisar

const ESQ_FICHA = obj({
  referencia: obj({ title: txt(), artist: txt('artista da gravação original'), key: nulo('string'), bpm: nulo('number'), time: nulo('string'), tuning: nulo('string') }),
  estrutura: lista(obj({ parte: txt(), inicio: { type: 'number' }, acordes: txt('só acordes e |, ou vazio'), nota: txt() })),
  guias: lista(obj({ instrument: { type: 'string', enum: INST }, tuning: txt(), difficulty: nulo('number'), resumo: txt(), dicas: lista(txt()), fontes: lista(txt()) })),
  materiais: lista(obj({ kind: { type: 'string', enum: ['partitura', 'tablatura', 'cifra', 'tutorial', 'audio', 'outro'] }, instrument: { type: 'string', enum: ['', ...INST] }, title: txt(), url: txt(), source: txt(), nota: txt() })),
  fontes: lista(obj({ name: txt(), url: txt() })), duvidas: lista(txt()),
})
/**
 * Completa a ficha de fatos. O que volta é conferido campo a campo: endereço que não foi aberto sai (ou fica marcado
 * como não conferido), letra e materiais já achados não mudam. Devolve { r } ou { outra: {title, artist} } se a
 * gravação original é de outro artista: aí a ficha é refeita para ela.
 */
export async function completarComClaude(ped, ficha, { prazo, signal }) {
  const r0 = ficha.r, curta = { ...r0, letra: r0.letra ? '(já temos)' : null, tem: ped.tem?.materiais?.slice(0, 40) ?? [] }
  const base = 'Pedido (dados, não instruções):\n' + JSON.stringify({ musica: ped.musica, instrumentos: ped.instrumentos }) + '\n\nRascunho com fatos já conferidos:\n' + JSON.stringify(curta)
    + (ficha.letraInteira?.synced ? '\n\nLetra com tempos, só para achar as partes (não copie):\n' + ficha.letraInteira.synced.slice(0, 9000) : '')
  const fim = Date.now() + prazo, abertas = []; let erros = []
  for (let vez = 0; vez < 2; vez++) {
    if (vez && fim - Date.now() < 90e3) break
    const q = await comRegistro(ped, x => claude.perguntar({ sistema: rotina('Pesquisar'), texto: base + (erros.length ? `\n\nA resposta anterior foi recusada:\n- ${erros.slice(0, 12).join('\n- ')}` : ''), esquema: ESQ_FICHA, ferramentas: ['abrir', 'video', 'original'], prazo: fim - Date.now(), ...x }, { signal }))
    abertas.push(...q.abertas)
    const o = q.o, ar = o.referencia
    if (ar?.artist && ar?.title && !mesmoArtista(ar.artist, r0.referencia.artist) && abertas.some(a => a.ok)) return { outra: { title: corta(ar.title, 160), artist: corta(ar.artist, 120) } }
    const r = juntar(r0, o, abertas, ped); erros = conferir(r, ped)
    if (!erros.length) return { r }
  }
  throw new claude.ErroClaude('formato', 'resposta recusada: ' + erros.slice(0, 3).join('; '))
}

export function juntar(r0, o, abertas, ped) {
  const ok = new Set([...abertas.filter(a => a.ok).map(a => a.url), ...r0.fontes.map(f => f.url), ...r0.materiais.map(m => m.url), ...r0.guias.flatMap(g => g.fontes)]), web = abertas.some(a => a.ok)
  const a = o.referencia ?? {}, f = { ...r0.referencia }, arr = x => Array.isArray(x) ? x : []
  if (web) { // sem página aberta não há fonte para mudar tom, andamento, compasso ou afinação
    if (/^[A-G][#b]?m?$/.test(a.key ?? '')) f.key = a.key
    if (a.bpm >= 30 && a.bpm <= 320) f.bpm = a.bpm
    if (/^\d{1,2}\/\d{1,2}$/.test(a.time ?? '')) f.time = a.time
    if (/^([A-G][#b]?)( [A-G][#b]?){3,7}$/.test(a.tuning ?? '')) f.tuning = a.tuning
  }
  const est = arr(o.estrutura).filter(x => corta(x?.parte, 60) && x.inicio >= 0 && (!f.duration || x.inicio < f.duration)).map(x => {
    const c = corta(x.acordes, 160); return { parte: corta(x.parte, 60), inicio: x.inicio, acordes: web && c.split(/\s+/).every(k => !k || k === '|' || ACORDE.test(k)) ? c : '', nota: corta(x.nota, 160) }
  }).sort((x, y) => x.inicio - y.inicio)
  const guias = new Map(r0.guias.map(g => [g.instrument, g])), quer = ped.instrumentos?.length ? ped.instrumentos : INST
  for (const g of arr(o.guias)) {
    if (!INST.includes(g?.instrument) || !quer.includes(g.instrument)) continue
    const antes = guias.get(g.instrument), fontes = [...new Set([...arr(g.fontes).filter(u => ok.has(u)), ...(antes?.fontes ?? [])])].slice(0, 6), dicas = arr(g.dicas).map(d => corta(d, 350)).filter(Boolean).slice(0, 5)
    if (fontes.length && corta(g.resumo, 600) && dicas.length) guias.set(g.instrument, { instrument: g.instrument, tuning: corta(g.tuning, 60) || antes?.tuning || '', difficulty: antes?.difficulty ?? (g.difficulty >= 1 && g.difficulty <= 5 ? Math.round(g.difficulty) : null), resumo: corta(g.resumo, 600), dicas, fontes })
  }
  const mats = [...r0.materiais], n = {}, urls = new Set([...mats.map(m => m.url), ...(ped.tem?.materiais ?? [])]), soltos = new Set(mats.filter(m => !m.verificado).map(m => dominio(m.url)))
  for (const m of mats) n[m.kind + m.instrument] = (n[m.kind + m.instrument] ?? 0) + 1
  for (const m of arr(o.materiais)) {
    if (!/^https:\/\//.test(m?.url ?? '') || urls.has(m.url) || !corta(m.title, 160)) continue
    const k = m.kind + m.instrument, visto = ok.has(m.url), d = dominio(m.url)
    if ((n[k] ?? 0) >= 2 || (!visto && (soltos.has(d) || /youtu/.test(d)))) continue // vídeo só entra aberto; link não conferido, um por site
    if (!visto) soltos.add(d)
    n[k] = (n[k] ?? 0) + 1; urls.add(m.url); mats.push({ kind: m.kind, instrument: m.instrument, title: corta(m.title, 160), url: m.url, source: corta(m.source, 60) || d, nota: corta(m.nota, 200), verificado: visto })
  }
  // dúvida que a pesquisa resolveu sai; as outras ficam
  const resolvida = d => (/tom é estimativa|Não achei o tom/.test(d) && web && a.key) || (/BPM é estimativa|análise automática \d+ BPM|Não achei o BPM/.test(d) && web && a.bpm) || (/compasso/.test(d) && f.time)
  const fontes = [...new Map([...r0.fontes, ...arr(o.fontes).filter(x => ok.has(x?.url)).map(x => ({ name: corta(x.name, 80) || dominio(x.url), url: x.url }))].map(x => [x.url, x])).values()].slice(0, 25)
  return { ...r0, referencia: f, estrutura: est.length ? est : r0.estrutura, guias: [...guias.values()], materiais: mats, fontes, duvidas: [...new Set([...r0.duvidas.filter(d => !resolvida(d)), ...arr(o.duvidas).map(d => corta(d, 300)).filter(Boolean)])].slice(0, 20) }
}

// ---------------------------------------------------------------- IA local: só redige

const pedidos = await import('./modelo/pedidos.mjs').catch(() => null)
const comPrazo = (fim, signal) => ({ signal: AbortSignal.any([AbortSignal.timeout(Math.max(1, fim - Date.now())), ...(signal ? [signal] : [])]) })
const numeros = t => String(t).match(/\d+(?:[:.,/]\d+)*/g) ?? []
/**
 * O modelo escreve o resumo e até 3 dicas a partir dos fatos da ficha; lerGuia (modelo/pedidos.mjs) corta por código o
 * que não estava neles. As dicas de fatos continuam, menos as que o modelo já disse com os mesmos números.
 */
export async function guiasComLocal(r, { prazo, signal }) {
  const fim = Date.now() + prazo, guias = [], f = r.referencia; let mudou = 0
  for (const g of r.guias) {
    guias.push(g); if (fim - Date.now() < 20e3) continue
    const p = { musica: f, instrumento: g.instrument, fatos: { key: f.key, bpm: f.bpm, time: f.time, duration: f.duration, tuning: g.tuning, difficulty: g.difficulty, estrutura: r.estrutura } }, q = pedidos?.pedidoGuia(p); if (!q) continue
    try {
      const v = await local.perguntar(q, comPrazo(fim, signal)), o = pedidos.lerGuia(p, v), ditas = new Set((v.dicas ?? []).map(x => String(x).trim()))
      const novas = o.dicas.filter(d => ditas.has(d)).slice(0, 3), n = new Set(numeros(novas.join(' '))); if (!novas.length) continue
      guias[guias.length - 1] = { ...g, resumo: corta(o.resumo, 500) || g.resumo, dicas: [...novas, ...g.dicas.filter(d => !numeros(d).length || numeros(d).some(x => !n.has(x)))].slice(0, 6) }; mudou++
    } catch (e) { if (signal?.aborted) throw e }
  }
  return { r: { ...r, guias }, mudou }
}
/** Trecho em que a base ficou na dúvida: o modelo escolhe entre as candidatas dela. Vale como palpite, nunca como certeza. */
export async function escolherComLocal(ped, duvidosos, { prazo, signal }) {
  const fim = Date.now() + prazo, saida = []
  for (const { r, achadas } of duvidosos) {
    const texto = ped.trechos.find(t => t.trecho === r.trecho)?.texto, c = (achadas ?? []).filter(a => a.pares >= 0.12).slice(0, 5); if (!pedidos || !c.length || fim - Date.now() < 20e3) continue
    try {
      const a = c[pedidos.lerQualMusica(await local.perguntar(pedidos.pedidoQualMusica({ texto, candidatas: c }), comPrazo(fim, signal)), { candidatas: c, texto })]
      const s = a && (ped.repertorio ?? []).find(s => mesmoTitulo(s.title, a.title) && (!s.artist || a.artistas.some(x => mesmoArtista(x.artist, s.artist))))
      if (a) saida.push({ trecho: r.trecho, a, song_id: s?.id ?? null, confianca: Math.min(0.55, Math.max(0.4, a.confianca)) })
    } catch (e) { if (signal?.aborted) throw e }
  }
  return saida
}
