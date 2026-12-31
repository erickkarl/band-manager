// Serviço do pesquisador: olha a fila (BM_FILA/pedidos) e responde tudo (BM_FILA/respostas).  node servico.mjs
// Cada pedido começa com uma resposta mínima válida, que vai sendo trocada por uma melhor: fatos, depois a IA que houver
// (claude, senão a local). Quando o prazo acaba, ou algo falha, sai a melhor que se tem. Pedido nunca fica sem resposta.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { pendentes, pedidos, respostas, ler, publicar, BASE } from './fila.mjs'
import * as fatos from './fatos.mjs'
import * as claude from './claude.mjs'
import * as motores from './motores.mjs'
import * as letras from './letras.mjs'
import { semelhancaLetra } from '../musica/musica.js'

const MIN = 60e3, n = (k, p) => Number(process.env[k]) || p
export const PRAZOS = { identificar: n('BM_PRAZO_IDENTIFICAR', 12 * MIN), pesquisar: n('BM_PRAZO_PESQUISAR', 25 * MIN) }
const ESTADO = () => path.resolve(process.env.BM_ESTADO || path.join(import.meta.dirname, 'estado'))
const diga = (...t) => console.log(new Date().toISOString(), ...t)
const gravar = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(o)); fs.renameSync(f + '.tmp', f) }
const tenta = (f, v) => { try { return f() } catch { return v } }

/** Gravações originais já achadas, por 30 dias: o mesmo nome volta no identificar e no pesquisar. */
export function memoria(arq = path.join(ESTADO(), 'referencias.json')) {
  const m = new Map(tenta(() => ler(arq), [])), DIAS = 30 * 86400e3
  return {
    ler: k => { const x = m.get(k); return x && Date.now() - x.em < DIAS ? structuredClone(x.r) : null },
    por: (k, r) => { m.delete(k); m.set(k, { em: Date.now(), r }); while (m.size > 2000) m.delete(m.keys().next().value); tenta(() => gravar(arq, [...m])) },
  }
}

export function minima(ped) {
  if (ped.tipo === 'pesquisar') {
    const m = ped.musica ?? {}, s = (x, v) => typeof x === 'string' && x.trim() ? x : v
    return { id: ped.id, tipo: 'pesquisar', referencia: { title: s(m.title, '(sem título)'), artist: s(m.artist, ''), album: null, year: null, duration: null, key: null, bpm: null, time: null, tuning: null }, estrutura: [], guias: [], materiais: [], letra: null, fontes: [], duvidas: ['A pesquisa não terminou: nenhuma fonte respondeu a tempo. Peça de novo mais tarde.'] }
  }
  return { id: ped.id, tipo: ped.tipo, resultados: (ped.trechos ?? []).map(t => ({ trecho: t.trecho, title: '', artist: '', song_id: null, confianca: 0, prova: 'o reconhecimento não terminou', fonte: '' })), duvidas: [] }
}

// Cada passo melhora a resposta e a entrega em `por`. `teto` é a hora de parar.
async function identificar(ped, { por, teto, signal, m, guardar, comIA }) {
  const itens = await fatos.identificar(ped), monta = (duvidas = []) => ({ id: ped.id, tipo: ped.tipo, resultados: itens.map(x => x.r), duvidas }), avisos = new Map()
  por(monta(), 'fatos')
  const incertos = itens.filter(x => x.r.confianca < 0.6 && String((ped.trechos.find(t => t.trecho === x.r.trecho) ?? {}).texto).split(/\s+/).length >= 8)
  if (comIA && incertos.length && claude.disponivel()) try {
    for (const r of await motores.identificarComClaude(ped, incertos.map(x => x.r), { prazo: Math.min(5 * MIN, teto - Date.now() - 3 * MIN), signal })) {
      const x = itens.find(x => String(x.r.trecho) === String(r.trecho)); if (r.confianca > x.r.confianca) { x.r = { ...x.r, ...r, trecho: x.r.trecho }; x.candidatos = [{ artist: r.artist, title: r.title, n: 1 }] }
    }
    por(monta(), 'claude')
  } catch (e) { if (signal.aborted) throw e; diga(ped.id, 'claude:', e.tipo ?? '', e.message) }
  const duvida = incertos.filter(x => x.r.confianca < 0.4 && x.achadas?.length)
  if (comIA && duvida.length && motores.localPronto()) try {
    for (const { trecho, a, confianca, song_id } of await motores.escolherComLocal(ped, duvida, { prazo: Math.min(3 * MIN, teto - Date.now() - 3 * MIN), signal })) {
      const x = itens.find(x => x.r.trecho === trecho)
      x.r = { ...x.r, title: a.title, artist: a.artist, song_id, confianca, prova: `${Math.round(a.pares * 100)}% dos pares de palavras batem; escolhida pelo modelo local entre as mais parecidas: confira`, fonte: a.url }; x.candidatos = a.artistas
    }
    por(monta(), 'local')
  } catch (e) { if (signal.aborted) throw e; diga(ped.id, 'local:', e.message) }
  // a mesma música em vários trechos é procurada uma vez; as que não são do repertório primeiro (o app vai criá-las)
  const grupos = new Map()
  for (const x of itens) if (x.r.title && x.candidatos?.length) { const k = x.r.title + '|' + x.r.artist; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(x) }
  const fila = [...grupos.values()].sort((a, b) => !!a[0].r.song_id - !!b[0].r.song_id || b[0].r.confianca - a[0].r.confianca)
  // a pessoa está esperando o nome: 7 min para as originais; a que faltar sai na ficha, que procura de novo
  const fimOrig = Math.min(teto - 5000, Date.now() + 7 * MIN)
  const passo = async () => {
    for (let g; (g = fila.shift());) {
      const resta = fimOrig - Date.now(); if (signal.aborted) return
      if (resta < 10e3) { avisos.set(`${g[0].r.title}: não houve tempo de confirmar de quem é a gravação original; fica o artista mais comum com essa letra (${g[0].r.artist}).`, 1); por(monta([...avisos.keys()].slice(0, 20))); continue }
      const o = await fatos.original(g[0].r.title, g[0].candidatos, m, { prazo: Math.min(150e3, resta), guardar })
      for (const x of g) {
        if (o) { x.r = { ...x.r, artist: o.artist, ...(x.r.song_id ? {} : { title: o.title }) }; for (const a of o.avisos ?? []) avisos.set(`${o.title}: ${a}`, 1) }
        else avisos.set(`${x.r.title}: não deu para confirmar de quem é a gravação original; fica o artista mais comum com essa letra (${x.r.artist}).`, 1)
      }
      por(monta([...avisos.keys()].slice(0, 20)))
    }
  }
  await passo() // uma por vez: o MusicBrainz aceita um pedido por segundo e recusa muitos; em paralelo todas passavam do prazo
}

async function pesquisar(ped, { por, teto, signal, m, guardar, comIA }) {
  let f = await fatos.ficha(ped, m, { prazo: Math.min(9 * MIN, teto - Date.now() - 10e3), guardar })
  por(f.r, 'fatos'); if (signal.aborted || !comIA) return
  if (claude.disponivel()) try {
    for (let vez = 0; vez < 2; vez++) {
      const prazo = Math.min(12 * MIN, teto - Date.now() - 30e3); if (prazo < MIN) return
      const x = await motores.completarComClaude(ped, f, { prazo, signal })
      if (x.r) return por(x.r, 'claude')
      if (vez) break // achou outra original: a ficha é refeita para ela, uma vez
      const g = await fatos.ficha({ ...ped, musica: x.outra }, m, { prazo: Math.min(5 * MIN, teto - Date.now() - MIN), guardar }); if (!g.ref) break
      // a palavra da IA não basta para trocar de gravação: precisa ser a mesma letra e ser mais antiga
      if (!(semelhancaLetra(f.letraInteira?.plain, g.letraInteira?.plain) >= 0.55 && g.ref.year && g.ref.year < (f.ref?.year ?? 9999))) { f.r.duvidas.unshift(`Pode haver uma gravação original de ${g.r.referencia.artist}: confira.`); por(f.r); break }
      g.r.duvidas.unshift(`A gravação de ${f.r.referencia.artist} é regravação: a original achada é de ${g.r.referencia.artist}.`); f = g; por(f.r)
    }
  } catch (e) { if (signal.aborted) throw e; diga(ped.id, 'claude:', e.tipo ?? '', e.message) }
  if (motores.localPronto() && f.r.guias.length) {
    const x = await motores.guiasComLocal(f.r, { prazo: Math.min(10 * MIN, teto - Date.now() - 10e3), signal }); if (x.mudou) por(x.r, 'local')
  }
}

export async function atender(p, ctx) {
  const t0 = Date.now(), conta = path.join(ESTADO(), 'pedidos', p.id + '.json'), rasc = path.join(ESTADO(), 'rascunhos', p.id + '.json'), ainda = () => fs.existsSync(path.join(pedidos(), p.id + '.json'))
  const vez = (tenta(() => ler(conta), {}).vez ?? 0) + 1; gravar(conta, { vez, em: t0 })
  let ped = tenta(() => ler(path.join(pedidos(), p.id + '.json')), null)
  if (!ainda()) { fs.rmSync(conta, { force: true }); return 'cancelado' }
  // pedido ilegível também recebe resposta: vazia, mas válida
  if (!ped || typeof ped !== 'object' || !['identificar', 'pesquisar'].includes(ped.tipo)) ped = { tipo: p.id.startsWith('identificar') ? 'identificar' : 'pesquisar' }
  ped = { ...ped, id: p.id, trechos: Array.isArray(ped.trechos) ? ped.trechos.filter(t => t && t.trecho !== undefined) : [], repertorio: Array.isArray(ped.repertorio) ? ped.repertorio.filter(s => s && typeof s.title === 'string') : [] }
  let melhor = minima(ped), motor = 'nenhum'
  const antes = vez > 1 && tenta(() => ler(rasc), null); if (antes?.id === ped.id) melhor = antes // o que já se tinha quando o serviço caiu
  const ac = new AbortController(), teto = t0 + PRAZOS[ped.tipo], parar = m => ac.abort(new Error(m))
  const fim = setTimeout(parar, PRAZOS[ped.tipo], 'prazo'), olho = setInterval(() => { if (!ainda()) parar('cancelado') }, 3000)
  const fora = () => parar('parada'); ctx.parada?.addEventListener('abort', fora, { once: true })
  const por = (r, qual) => { if (ac.signal.aborted) return; melhor = structuredClone(r); if (qual) motor = qual; tenta(() => gravar(rasc, melhor)) }
  try {
    // 3ª vez: a IA pode ser o que derruba o serviço, então vai só com fatos. 4ª: publica o que há.
    if (vez <= 3) await Promise.race([(ped.tipo === 'identificar' ? identificar : pesquisar)(ped, { por, teto, signal: ac.signal, comIA: vez <= 2, ...ctx }), new Promise((_, no) => ac.signal.addEventListener('abort', () => no(ac.signal.reason), { once: true }))])
  } catch (e) { diga(p.id, 'parou:', e?.message); if (!ac.signal.aborted) diga(e?.stack) } finally { clearTimeout(fim); clearInterval(olho); ctx.parada?.removeEventListener('abort', fora); if (!ac.signal.aborted) parar('fim') }
  if (ac.signal.reason?.message === 'parada') { gravar(conta, { vez: vez - 1, em: t0 }); return 'interrompido' } // desligar não conta como falha
  if (ainda()) {
    let e = publicar({ ...melhor, motor }, ped)
    if (e.length) { diga(p.id, 'resposta recusada:', e.slice(0, 5).join('; ')); motor = 'nenhum'; e = publicar(minima(ped), ped); if (e.length) diga(p.id, 'NEM A MÍNIMA PASSOU:', e.join('; ')) }
  } else motor = 'cancelado'
  fs.rmSync(conta, { force: true }); fs.rmSync(rasc, { force: true })
  diga(p.id, motor, `${Math.round((Date.now() - t0) / 1000)} s`)
  return motor
}

/** Recado para o app mostrar como o pesquisador está (docs/CONTRATO.md, seção 3). */
export function recado() {
  const nao = claude.impedimento(), local = motores.localPronto()
  const aviso = !nao || nao === 'sem token' ? '' : /login/.test(nao) ? 'O Claude recusou o token: crie outro com "claude setup-token".' : 'O Claude está em pausa por limite de uso ou falha; volta sozinho.'
  tenta(() => gravar(path.join(BASE(), 'estado.json'), { em: Date.now(), motor: !nao ? 'claude' : local ? 'local' : 'nenhum', letras: letras.disponivel(), aviso }))
}

export function iniciar({ intervalo = n('BM_SONDA', 3000), m = fatos.criarMusica(), guardar = memoria() } = {}) {
  for (const d of [pedidos(), respostas(), path.join(ESTADO(), 'pedidos')]) tenta(() => fs.mkdirSync(d, { recursive: true }))
  // sobras de pedidos cancelados com o serviço parado
  for (const d of ['pedidos', 'rascunhos']) for (const f of tenta(() => fs.readdirSync(path.join(ESTADO(), d)), [])) if (!fs.existsSync(path.join(pedidos(), f))) fs.rmSync(path.join(ESTADO(), d, f), { force: true })
  const parada = new AbortController(), ctx = { m, guardar, parada: parada.signal }, ocupada = { identificar: null, pesquisar: null }, vistos = new Map()
  let ultima = 0
  const volta = () => {
    if (parada.signal.aborted) return
    const l = pendentes()
    if (Date.now() - ultima > 15000) { ultima = Date.now(); recado(); tenta(() => gravar(path.join(ESTADO(), 'vivo.json'), { em: ultima, pendentes: l.length, claude: claude.impedimento() || 'pronto', local: motores.localPronto(), letras: letras.disponivel() })) }
    // duas filas: quem espera um nome não fica atrás de uma ficha de 25 minutos
    for (const p of l) {
      const faixa = p.tipo === 'identificar' || (!p.tipo && p.id.startsWith('identificar')) ? 'identificar' : 'pesquisar'
      if (ocupada[faixa] || vistos.get(p.id) > Date.now()) continue
      ocupada[faixa] = atender(p, ctx).catch(e => { diga(p.id, 'erro:', e.stack); vistos.set(p.id, Date.now() + MIN) }).finally(() => { ocupada[faixa] = null; volta() })
    }
    for (const [k, v] of vistos) if (v < Date.now()) vistos.delete(k)
  }
  const relogio = setInterval(volta, intervalo); volta()
  return { async parar() { parada.abort(); clearInterval(relogio); await Promise.all(Object.values(ocupada)); letras.fechar(); await motores.desligarLocal() } }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  diga('fila', BASE(), '| letras:', letras.disponivel() ? `${letras.resumo().textos} textos` : 'sem base', '| claude:', claude.impedimento() || 'pronto', '| local:', motores.localPronto() ? 'pronto' : 'não')
  const s = iniciar()
  for (const x of ['SIGTERM', 'SIGINT']) process.on(x, () => { diga('desligando'); setTimeout(() => process.exit(0), 8000).unref(); s.parar().then(() => process.exit(0)) })
}
