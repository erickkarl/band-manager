// Servidor de ferramentas (MCP por entrada e saída padrão) que o motor "claude" recebe no lugar de um terminal.
// Anota em BM_REGISTRO cada página aberta: o serviço só aceita endereço que está ali.
import fs from 'node:fs'
import readline from 'node:readline'
import { abrir, video, ler } from './fila.mjs'
import { compararCom, criarMusica } from './fatos.mjs'
import { buscar } from './letras.mjs'
import { palavras } from '../musica/musica.js'

const s = (description, extra = {}) => ({ type: 'string', description, ...extra }), ped = process.env.BM_PEDIDO ? ler(process.env.BM_PEDIDO) : {}
const anotar = o => { if (process.env.BM_REGISTRO) fs.appendFileSync(process.env.BM_REGISTRO, JSON.stringify(o) + '\n') }
const m = criarMusica(), trecho = n => (ped.trechos ?? []).find(t => String(t.trecho) === String(n))?.texto
export const FERRAMENTAS = {
  abrir: ['Abre uma página pública e devolve o texto. Respeita o robots.txt do site: bloqueado é bloqueado.', { url: s('endereço https'), procurar: s('mostra a partir de onde este texto aparece (opcional)') }, ['url'], async a => {
    const r = await abrir(a.url, { max: 6000, procurar: a.procurar, tambem: ['claude-user'] }); if (!r.bloqueado) { anotar({ url: a.url, ok: r.status < 400, titulo: r.titulo }); if (r.url !== a.url) anotar({ url: r.url, ok: r.status < 400, titulo: r.titulo }) } return r
  }],
  video: ['Confere um vídeo do YouTube: título, canal, duração e descrição.', { url: s('endereço do vídeo') }, ['url'], async a => { const r = await video(a.url); if (!r.erro) { anotar({ url: r.url, ok: true, titulo: r.titulo, video: true }); anotar({ url: a.url, ok: true, titulo: r.titulo, video: true }) } return r }],
  original: ['Gravação original segundo as fontes abertas (leva até 2 minutos).', { titulo: s('título'), artista: s('artista') }, ['titulo', 'artista'], async a => { const r = await m.referencia({ title: a.titulo, artist: a.artista }); return r ? { title: r.title, artist: r.artist, album: r.album, year: r.year, duration: r.duration, confidence: r.confidence, avisos: r.avisos } : 'não encontrada' }],
  comparar: ['Compara um trecho do pedido com a letra de músicas que você supõe. pares >= 0.3 é a música; menos de 0.12 é outra.', { trecho: s('número do trecho'), hipoteses: { type: 'array', maxItems: 8, items: s('"Título|Artista"') } }, ['trecho', 'hipoteses'], async a => {
    const t = trecho(a.trecho); if (!t) return 'trecho não existe'
    const v = []; for (const h of a.hipoteses.slice(0, 8)) { const [title, artist] = String(h).split('|'), c = await compararCom(t, { title, artist }); v.push(c ? { hipotese: h, title: c.title, artist: c.artist, pares: Math.round(c.pares * 100) / 100, ordem: Math.round(c.ordem * 100) / 100, fonte: c.url } : { hipotese: h, erro: 'sem letra aberta' }) } return v
  }],
  buscar_letra: ['Procura na base local de letras um texto (use quando corrigir palavras mal ouvidas).', { texto: s('8 palavras ou mais') }, ['texto'], async a => palavras(a.texto).length < 6 ? 'texto curto demais' : buscar(a.texto, { quantas: 5 }).map(c => ({ title: c.title, artist: c.artist, pares: Math.round(c.pares * 100) / 100, confianca: c.confianca, fonte: c.url }))],
}
const so = (process.env.BM_SO ?? '').split(',').filter(Boolean), pode = Object.keys(FERRAMENTAS).filter(k => !so.length || so.includes(k))
const mandar = o => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n')
for await (const l of readline.createInterface({ input: process.stdin })) {
  let q; try { q = JSON.parse(l) } catch { continue }
  if (q.id === undefined) continue // aviso, sem resposta
  if (q.method === 'initialize') mandar({ id: q.id, result: { protocolVersion: q.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fila', version: '1' } } })
  else if (q.method === 'ping') mandar({ id: q.id, result: {} })
  else if (q.method === 'tools/list') mandar({ id: q.id, result: { tools: pode.map(k => { const [description, properties, required] = FERRAMENTAS[k]; return { name: k, description, inputSchema: { type: 'object', properties, required, additionalProperties: false } } }) } })
  else if (q.method === 'tools/call') {
    const f = pode.includes(q.params?.name) && FERRAMENTAS[q.params.name]
    // sem await: uma ferramenta demorada não segura as outras
    Promise.resolve().then(() => { if (!f) throw new Error('ferramenta desconhecida'); return f[3](q.params.arguments ?? {}) })
      .then(r => mandar({ id: q.id, result: { content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r) }] } }), e => mandar({ id: q.id, result: { isError: true, content: [{ type: 'text', text: String(e.message).slice(0, 300) }] } }))
  } else mandar({ id: q.id, error: { code: -32601, message: 'método desconhecido' } })
}
