// node --test pesquisador/testes      tudo sem internet, com letras inventadas
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { montar, inventar, comTempos, sorteio } from './base.mjs'

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-pesq-')), neto = path.join(T, 'neto.txt')
Object.assign(process.env, { BM_FILA: path.join(T, 'fila'), BM_ESTADO: path.join(T, 'estado'), BM_LETRAS: path.join(T, 'letras'), BM_CLAUDE_BIN: path.join(import.meta.dirname, 'claude-falso.mjs'), FALSO_DIARIO: path.join(T, 'diario.jsonl'), FALSO_NETO: neto })
delete process.env.CLAUDE_CODE_OAUTH_TOKEN; delete process.env.ANTHROPIC_API_KEY
globalThis.fetch = async () => { throw new Error('sem rede nos testes') }
const letras = await import('../letras.mjs'), fila = await import('../fila.mjs'), partes = await import('../partes.mjs'), fatos = await import('../fatos.mjs'), motores = await import('../motores.mjs'), claude = await import('../claude.mjs'), { iniciar, memoria } = await import('../servico.mjs'), texto = await import('../letras/texto.mjs')

const letra = inventar(7), synced = comTempos(letra)
const espera = async (f, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms;) { const x = f(); if (x) return x; await new Promise(r => setTimeout(r, 30)) } throw new Error('não aconteceu a tempo') }
// como a transcrição erra: some palavra, troca palavra
const estragar = (t, erro, semente = 5) => { const r = sorteio(semente); return t.split(/\s+/).flatMap(w => { const x = r(); return x < erro / 2 ? [] : x < erro ? ['zumba'] : [w] }).join(' ') }
const pedir = o => { fs.mkdirSync(fila.pedidos(), { recursive: true }); fs.writeFileSync(path.join(fila.pedidos(), o.id + '.json'), typeof o.cru === 'string' ? o.cru : JSON.stringify(o)) }
const resposta = id => espera(() => { const f = path.join(fila.respostas(), id + '.json'); return fs.existsSync(f) && JSON.parse(fs.readFileSync(f, 'utf8')) })
const REF = { title: 'Canção 6', artist: 'Artista 6', album: 'Primeiro', year: 1990, duration: 200, bpm: 120, key: 'Em', confidence: 0.95, original: true, avisos: [], sources: [{ name: 'AcousticBrainz', url: 'https://acousticbrainz.org/x' }, { name: 'Deezer', url: 'https://www.deezer.com/track/1' }] }
const FALSA = { referencia: async () => structuredClone(REF), letra: async () => ({ plain: letra, synced, source: { name: 'LRCLIB', url: 'https://lrclib.net/api/get/7' } }), materiais: async () => [{ kind: 'tablatura', instrument: 'guitarra', title: 'Canção 6: guitarra', url: 'https://www.songsterr.com/a/wsa/x-tab-s1', source: 'Songsterr', tuning: 'Eb Ab C# F# Bb Eb', difficulty: 6 }, { kind: 'audio', instrument: '', title: 'gravação', url: 'https://www.deezer.com/track/1', source: 'Deezer' }] }
const PED = { tipo: 'pesquisar', musica: { title: 'Canção 6', artist: 'Artista 6', album: '', duration: null }, instrumentos: ['guitarra', 'voz', 'bateria', 'baixo'], tem: { letra: false, materiais: [] } }

before(async () => {
  const f = Array.from({ length: 260 }, (_, i) => { const plain = inventar(i + 1, { versos: i % 40 === 3 ? 60 : 6 }); return { title: `Canção ${i}`, artist: `Artista ${i}`, duration: 200, plain, synced: i % 3 ? comTempos(plain) : null } })
  f.push({ title: 'Canção 6 (Ao Vivo)', artist: 'Artista 6', duration: 260, plain: letra.toUpperCase().replace(/\n/g, ',\n') }, { title: 'Canção 6', artist: 'Regravadora', duration: 190, plain: letra, antiga: inventar(5000) }, { title: 'Sem voz', artist: 'X', duration: 100, instrumental: true }, { title: '無題', artist: 'Y', duration: 100, plain: '無題の歌をここに書く '.repeat(30) })
  const p = path.join(T, 'monta'); fs.mkdirSync(p); fs.renameSync(await montar(p, f), process.env.BM_LETRAS)
})
after(() => { letras.fechar(); fs.rmSync(T, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) })

test('letra guardada volta igual, com e sem tempos', () => {
  for (const [p, s] of [[letra, synced], [letra, null], [letra, '[00:01.00] outra coisa\n[00:03.50] que não bate'], ['', '']]) {
    const v = texto.lerGuardada(texto.guardar(p, s)); assert.equal(v.plain, p); assert.equal((v.synced ?? '').replace(/ $/gm, ''), (s ?? '').replace(/ $/gm, ''))
  }
})
test('base: junta letras iguais, tira instrumental, letra antiga e escrita sem espaços', () => {
  const r = letras.resumo(); assert.equal(r.faixas, 262); assert.equal(r.textos, 260)
  assert.equal(letras.porTitulo('Sem voz').length, 0); assert.deepEqual(letras.buscar(inventar(5000)).filter(x => x.confianca > 0.5), [])
})
test('busca: acha com 40% de erro, junta regravação e abstém-se no que não conhece', () => {
  let certas = 0
  for (let i = 0; i < 40; i++) { const w = inventar(i + 1).split(/\s+/).slice(10, 90).join(' '), a = letras.buscar(estragar(w, 0.4, i))[0]; if (a?.title === `Canção ${i}` && a.confianca >= 0.6) certas++ }
  assert.ok(certas >= 36, `${certas} de 40`)
  const a = letras.buscar(estragar(letra, 0.3))[0]
  assert.equal(a.title, 'Canção 6'); assert.deepEqual(a.artistas.map(x => x.artist).sort(), ['Artista 6', 'Regravadora']); for (const k of ['duration', 'id', 'pares', 'ordem']) assert.equal(typeof a[k], 'number')
  for (let i = 0; i < 40; i++) assert.ok((letras.buscar(estragar(inventar(9000 + i, { vocabulario: 390 }), 0.3))[0]?.confianca ?? 0) < 0.6)
  assert.deepEqual(letras.buscar(''), []); assert.deepEqual(letras.buscar('la la la'), [])
})
test('partes: refrão é o que volta, solo é o trecho sem voz', () => {
  const e = partes.estrutura({ plain: letra, synced }, 200)
  assert.deepEqual(e.map(x => x.parte), ['Introdução', 'Verso 1', 'Refrão', 'Verso 2', 'Refrão', 'Ponte', 'Instrumental', 'Refrão', 'Final'])
  assert.equal(e[0].inicio, 0); assert.equal(e[1].inicio, 12); assert.ok(e.every((x, i) => !i || x.inicio >= e[i - 1].inicio))
  // sem linhas vazias nem pausas: acha pela repetição
  const corrida = letra.replace(/\n\n/g, '\n').split('\n').map((l, i) => `[00:${String(i * 2).padStart(2, '0')}.00] ${l}`).slice(0, 24).join('\n')
  assert.equal(partes.estrutura({ plain: null, synced: corrida }, 60).filter(x => x.parte === 'Refrão').length, 3)
  assert.deepEqual(partes.estrutura({ plain: 'a', synced: null }), [])
})
test('teoria: campo do tom e afinação', () => {
  assert.equal(fatos.campo('Em').acordes.join(' '), 'Em F#° G Am Bm C D'); assert.equal(fatos.campo('Bb').notas.join(' '), 'Bb C D Eb F G A'); assert.equal(fatos.campo('H'), null)
  assert.equal(fatos.lerAfinacao('Eb Ab C# F# Bb Eb'), 'meio tom abaixo da padrão'); assert.match(fatos.lerAfinacao('D A D G B E'), /drop/); assert.equal(fatos.lerAfinacao('E A D G'), 'afinação padrão')
})
test('ficha: acordes do Hooktheory entram pelo nome da parte e tiram as dúvidas que resolvem', async () => {
  const h = { key: 'G', modal: false, bpm: 98, time: '3/4', partes: [{ parte: 'Verse', acordes: 'G D' }, { parte: 'Chorus', acordes: 'Em C' }], source: { name: 'Hooktheory', url: 'https://www.hooktheory.com/theorytab/view/a/b' } }
  const { r } = await fatos.ficha({ id: 'x', ...PED }, { ...FALSA, harmonia: async () => h })
  assert.deepEqual(fila.conferir(r, { id: 'x', ...PED }), []); assert.deepEqual([r.referencia.key, r.referencia.bpm, r.referencia.time], ['G', 98, '3/4']); assert.deepEqual(r.estrutura.slice(0, 5).map(x => x.acordes), ['', 'G D', 'Em C', 'G D', 'Em C'])
  assert.ok(r.guias[0].dicas.some(d => /refrão: Em C/.test(d))); assert.ok(r.guias[0].fontes.includes(h.source.url)); assert.ok(r.duvidas.some(d => /98 BPM e a análise/.test(d))); assert.ok(!r.duvidas.some(d => /compasso/.test(d)))
})
test('original: a gravação mais antiga entre os artistas que têm a letra; empate vira aviso', async () => {
  const anos = { A: 1995, B: 1980, C: 1980 }, m = { referencia: async ({ title, artist }) => ({ title, artist, year: anos[artist], confidence: 0.7, avisos: ['?'], original: true }) }
  const r = await fatos.original('X', [{ artist: 'A', title: 'X', n: 9 }, { artist: 'B', title: 'X', n: 4 }, { artist: 'C', title: 'X', n: 3 }], m)
  assert.equal(r.artist, 'B'); assert.ok(r.avisos.some(a => a.includes('mesmo ano')))
  assert.equal(await fatos.original('X', [{ artist: 'A', n: 1 }], { referencia: async () => { throw new Error('fora') } }), null)
  // a fonte respondeu sobre outra música, ou sobre outro artista: não troca o que a letra já disse
  for (const errada of [{ title: 'Grande Sucesso', artist: 'A' }, { title: 'X', artist: 'Outra Pessoa' }]) assert.equal(await fatos.original('X', [{ artist: 'A', n: 1 }], { referencia: async () => ({ ...errada, year: 1990, confidence: .8, avisos: [] }) }), null)
})
test('robots.txt e endereço interno', async () => {
  const r = 'User-agent: *\nDisallow: /privado\nAllow: /privado/livre\n'
  assert.equal(fila.permitido(r, '/privado/x'), false); assert.equal(fila.permitido(r, '/privado/livre'), true); assert.equal(fila.permitido(r, '/'), true)
  const g = 'User-agent: *\nAllow: /\n\nUser-agent: Robo-IA\nDisallow: /\n'; assert.equal(fila.permitido(g, '/x'), true); assert.equal(fila.permitido(g, '/x', 'robo-ia'), false)
  for (const u of ['http://exemplo.com', 'https://127.0.0.1/', 'https://localhost/', 'https://[::1]/', 'file:///etc/passwd', 'https://a:b@exemplo.com/', 'https://exemplo.com:8080/']) assert.equal(await fila.publico(u), false, u)
})
test('IA local desligada: não atrapalha e não é chamada', () => { assert.equal(motores.localPronto(), false) })

test('serviço sem IA: ficha útil e válida só com fatos', async () => {
  pedir({ id: 'pesquisar-1-a', ...PED }); const s = iniciar({ intervalo: 50, m: FALSA })
  const r = await resposta('pesquisar-1-a'); await s.parar()
  assert.equal(r.motor, 'fatos'); assert.equal(r.referencia.key, 'Em'); assert.equal(r.referencia.tuning, 'Eb Ab C# F# Bb Eb'); assert.ok(r.estrutura.filter(x => x.parte === 'Refrão').length === 3); assert.ok(r.letra.synced)
  assert.deepEqual(r.guias.map(g => g.instrument), ['guitarra', 'voz', 'bateria', 'baixo']); const g = r.guias[0]; assert.equal(g.difficulty, 5); assert.ok(g.dicas.some(d => /meio tom abaixo/.test(d))); assert.ok(g.dicas.some(d => /84 BPM/.test(d)))
  for (const x of r.guias) { assert.ok(x.dicas.length >= 2); assert.ok(x.fontes.length) }
  assert.deepEqual(fs.readdirSync(path.join(process.env.BM_ESTADO, 'pedidos')), [])
})
test('serviço: identificar passa na frente, com repertório, música nova, sem voz e sem sentido', async () => {
  const lento = { ...FALSA, referencia: async ({ title, artist }) => { if (title === 'Canção 99') await new Promise(r => setTimeout(r, 1500)); return { ...structuredClone(REF), title, artist } } }
  pedir({ id: 'pesquisar-2-a', ...PED, musica: { title: 'Canção 99', artist: 'Z' } })
  pedir({ id: 'identificar-1-a', tipo: 'identificar', repertorio: [{ id: 41, title: 'Canção 20', artist: 'Minha regravação' }], trechos: [{ trecho: 1, texto: estragar(inventar(21), 0.35) }, { trecho: 2, texto: estragar(letra, 0.35) }, { trecho: 3, texto: '' }, { trecho: 4, texto: inventar(7777, { vocabulario: 380 }) }] })
  const s = iniciar({ intervalo: 50, m: lento, guardar: memoria(path.join(T, 'm.json')) }), r = await resposta('identificar-1-a')
  assert.ok(!fs.existsSync(path.join(fila.respostas(), 'pesquisar-2-a.json'))); await resposta('pesquisar-2-a'); await s.parar()
  const [a, b, c, d] = r.resultados
  assert.equal(a.song_id, 41); assert.ok(a.confianca >= 0.6); assert.equal(b.title, 'Canção 6'); assert.equal(b.song_id, null); assert.ok(b.confianca >= 0.6); assert.match(b.fonte, /^https:\/\/lrclib/)
  assert.deepEqual([c.title, c.confianca, d.title], ['', 0, '']); assert.match(c.prova, /sem voz/)
})
test('serviço: pedido estragado, fonte que explode e serviço que caiu antes também têm resposta', async () => {
  const quebra = { referencia: async () => { throw new Error('x') }, letra: async () => null, materiais: async () => [] }
  pedir({ id: 'identificar-9-a', cru: '{quebrado' }); pedir({ id: 'pesquisar-9-b', cru: '[]' }); pedir({ id: 'pesquisar-9-c', ...PED }); pedir({ id: 'pesquisar-9-d', ...PED })
  fs.writeFileSync(path.join(process.env.BM_ESTADO, 'pedidos', 'pesquisar-9-d.json'), JSON.stringify({ vez: 3 }))
  fs.mkdirSync(path.join(process.env.BM_ESTADO, 'rascunhos'), { recursive: true }); fs.writeFileSync(path.join(process.env.BM_ESTADO, 'rascunhos', 'pesquisar-9-d.json'), JSON.stringify({ ...(await fatos.ficha({ id: 'pesquisar-9-d', ...PED }, FALSA)).r }))
  const s = iniciar({ intervalo: 50, m: quebra, guardar: memoria(path.join(T, 'm2.json')) })
  assert.deepEqual((await resposta('identificar-9-a')).resultados, []); assert.equal((await resposta('pesquisar-9-b')).referencia.title, '(sem título)')
  const c = await resposta('pesquisar-9-c'); assert.equal(c.referencia.title, 'Canção 6'); assert.ok(c.duvidas.length); assert.equal((await resposta('pesquisar-9-d')).referencia.key, 'Em'); await s.parar()
})
test('serviço: pedido cancelado no meio não gera resposta', async () => {
  pedir({ id: 'pesquisar-8-a', ...PED }); let chamou = false; const s = iniciar({ intervalo: 50, m: { ...FALSA, referencia: () => { chamou = true; return new Promise(() => {}) } }, guardar: memoria(path.join(T, 'm3.json')) })
  await espera(() => chamou); fs.rmSync(path.join(fila.pedidos(), 'pesquisar-8-a.json'))
  await espera(() => !fs.existsSync(path.join(process.env.BM_ESTADO, 'pedidos', 'pesquisar-8-a.json'))); await s.parar(); assert.ok(!fs.existsSync(path.join(fila.respostas(), 'pesquisar-8-a.json')))
})

const comClaude = async (modo, extra, f) => {
  Object.assign(process.env, { CLAUDE_CODE_OAUTH_TOKEN: 'falso-' + modo, FALSO_MODO: modo, SEGREDO_DO_APP: 'x', ...extra }); fs.writeFileSync(process.env.FALSO_DIARIO, '')
  try { return await f(() => fs.readFileSync(process.env.FALSO_DIARIO, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))) } finally { delete process.env.CLAUDE_CODE_OAUTH_TOKEN; delete process.env.SEGREDO_DO_APP }
}
const perguntar = (o = {}) => claude.perguntar({ sistema: 'S', texto: 'T', esquema: {}, ferramentas: ['abrir'], prazo: 20000, ...o })
test('claude: chamada sem terminal, sem arquivos e sem o ambiente do serviço', () => comClaude('ficha', { FALSO_FICHA: '{"ok":1}' }, async diario => {
  assert.deepEqual(await perguntar(), { ok: 1 }); const [{ a, env, cwd }] = diario(), de = k => a[a.indexOf(k) + 1]
  assert.equal(de('--tools'), 'WebSearch'); assert.equal(de('--allowedTools'), 'WebSearch,mcp__fila__abrir'); assert.equal(de('--permission-mode'), 'dontAsk'); assert.ok(a.includes('--strict-mcp-config')); assert.ok(!a.join().includes('Bash')); assert.ok(!env.includes('SEGREDO_DO_APP')); assert.deepEqual(cwd, [])
}))
for (const [modo, tipo] of [['limite', 'limite'], ['login', 'login']]) test(`claude: ${modo} pausa por horas e a ficha sai com fatos`, () => comClaude(modo, {}, async diario => {
  pedir({ id: `pesquisar-5-${modo}`, ...PED }); const s = iniciar({ intervalo: 50, m: FALSA }), r = await resposta(`pesquisar-5-${modo}`); assert.equal(r.motor, 'fatos')
  assert.match(claude.impedimento(), new RegExp(tipo)); pedir({ id: `pesquisar-6-${modo}`, ...PED }); await resposta(`pesquisar-6-${modo}`); await s.parar(); assert.equal(diario().length, 1)
  process.env.CLAUDE_CODE_OAUTH_TOKEN = 'trocado'; assert.equal(claude.impedimento(), '')
}))
test('claude: resposta que não é JSON', () => comClaude('lixo', {}, () => assert.rejects(perguntar(), { tipo: 'formato' })))
test('claude: trava, ignora o pedido de parar e tem um filho; morre tudo no prazo', () => comClaude('trava', {}, async () => {
  const t = Date.now(); await assert.rejects(perguntar({ prazo: 1500 }), { tipo: 'tempo' }); assert.ok(Date.now() - t < 9000)
  if (process.platform === 'win32') return // o grupo de processos só existe fora do Windows
  await new Promise(r => setTimeout(r, 400)); const a = fs.readFileSync(neto, 'utf8'); await new Promise(r => setTimeout(r, 400)); assert.equal(fs.readFileSync(neto, 'utf8'), a)
}))
test('claude: resposta com campos errados é pedida de novo uma vez e não estraga a ficha', () => comClaude('invalido', {}, async diario => {
  pedir({ id: 'pesquisar-7-a', ...PED }); const s = iniciar({ intervalo: 50, m: FALSA }), r = await resposta('pesquisar-7-a'); await s.parar()
  assert.equal(r.guias.length, 4); assert.equal(r.referencia.artist, 'Artista 6'); assert.ok(diario().length <= 2)
}))
test('claude: hipótese de identificação é comparada aqui, e a ferramenta comparar funciona', () => comClaude('identificar', { FALSO_HIPOTESE: 'Canção 6|Artista 6' }, async diario => {
  const ped = { id: 'x', trechos: [{ trecho: 1, texto: estragar(letra, 0.5) }], repertorio: [] }, v = await motores.identificarComClaude(ped, [{ trecho: 1, title: '', artist: '', confianca: 0 }], { prazo: 20000 })
  assert.equal(v[0].title, 'Canção 6'); assert.ok(v[0].confianca >= 0.6); assert.match(v[0].fonte, /lrclib/); const f = diario()[1]; assert.deepEqual(f.nomes.sort(), ['abrir', 'buscar_letra', 'comparar', 'original']); assert.ok(JSON.parse(f.texto)[0].pares > 0.12)
  process.env.FALSO_HIPOTESE = 'Canção 30|Artista 30'; assert.deepEqual(await motores.identificarComClaude(ped, [{ trecho: 1 }], { prazo: 20000 }), []) // hipótese errada não passa
}))
test('juntar: endereço não aberto não vira fonte, vídeo não aberto sai, letra e materiais ficam', async () => {
  const f = (await fatos.ficha({ id: 'x', ...PED }, FALSA)).r, aula = 'https://www.youtube.com/watch?v=aaaaaaaaaaa'
  const o = { referencia: { title: 'Canção 6', artist: 'Artista 6', key: 'G', bpm: 118, time: '4/4', tuning: null }, estrutura: [{ parte: 'Verso', inicio: 9, acordes: 'Em C | G D', nota: '' }, { parte: 'Refrão', inicio: 5, acordes: 'letra aqui', nota: '' }], guias: [{ instrument: 'baixo', tuning: '', difficulty: 2, resumo: 'R', dicas: ['d'], fontes: ['https://inventado.com/x'] }], materiais: [{ kind: 'tutorial', instrument: 'baixo', title: 'Aula', url: aula, source: 'YouTube', nota: '' }, { kind: 'tutorial', instrument: 'voz', title: 'Outra', url: aula.replace('aaa', 'bbb'), source: '', nota: '' }, { kind: 'cifra', instrument: '', title: 'Cifra', url: 'https://www.cifraclub.com.br/a/b/', source: '', nota: '' }], fontes: [{ name: 'n', url: 'https://inventado.com/x' }], duvidas: [] }
  const r = motores.juntar(f, o, [{ url: aula, ok: true }], PED); assert.deepEqual(fila.conferir({ ...r, id: 'x' }, { id: 'x', ...PED }), [])
  assert.equal(r.referencia.time, '4/4'); assert.deepEqual(r.estrutura.map(x => x.acordes), ['', 'Em C | G D']); assert.deepEqual(r.materiais.slice(2).map(m => [m.kind, m.verificado]), [['tutorial', true], ['cifra', false]]); assert.ok(!JSON.stringify(r).includes('inventado')); assert.ok(r.letra)
  const sem = motores.juntar(f, o, [], PED); assert.equal(sem.referencia.key, 'Em'); assert.equal(sem.referencia.time, null)
})
