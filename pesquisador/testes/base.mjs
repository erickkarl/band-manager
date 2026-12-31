// Monta uma base de letras de mentira pelo mesmo caminho da verdadeira: SQLite -> .gz servido em pedaços -> baixar -> indexar.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import zlib from 'node:zlib'
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'

const SILABAS = 'ba be bi bo ca ce co da de do fa fe fi ga go la le li lo ma me mi mo na ne no pa pe po ra re ri ro sa se si so ta te ti to va ve vi vo'.split(' ')
export function sorteio(s) { return () => { s = Math.imul(s ^ s >>> 15, 2246822519) + 0x6d2b79f5 | 0; return ((s ^ s >>> 14) >>> 0) / 4294967296 } }
/** Letra inventada: palavras sem sentido, com refrão que volta. */
export function inventar(semente, { versos = 6, vocabulario = 400 } = {}) {
  const r = sorteio(semente), v = sorteio(99), voc = Array.from({ length: vocabulario }, () => Array.from({ length: 2 + Math.floor(v() * 2) }, () => SILABAS[Math.floor(v() * SILABAS.length)]).join(''))
  const linha = () => Array.from({ length: 6 }, () => voc[Math.floor(r() * voc.length)]).join(' '), bloco = () => [linha(), linha(), linha(), linha()].join('\n')
  const refrao = bloco(); return Array.from({ length: versos }, (_, i) => i % 2 ? refrao : bloco()).join('\n\n')
}
/** [mm:ss.cc] em cada linha, com pausa entre blocos e um solo antes do último. */
export function comTempos(letra, inicio = 12) {
  let t = inicio; const fim = letra.split('\n\n').length - 1, m = s => `[${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}]`
  return letra.split('\n\n').map((b, i) => { if (i === fim) { t += 20 } const x = b.split('\n').map(l => { const y = `${m(t)} ${l}`; t += 4; return y }).join('\n'); t += 2; return x + `\n${m(t - 2)} ` }).join('\n')
}
export async function montar(pasta, faixas) {
  const arq = path.join(pasta, 'dump.sqlite3'), d = new DatabaseSync(arq)
  d.exec(`CREATE TABLE tracks (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, name_lower TEXT, artist_name TEXT, artist_name_lower TEXT, album_name TEXT, album_name_lower TEXT, duration FLOAT, last_lyrics_id INTEGER, created_at DATETIME, updated_at DATETIME);
    CREATE INDEX i1 ON tracks (name_lower);
    CREATE TABLE lyrics (id INTEGER PRIMARY KEY AUTOINCREMENT, plain_lyrics TEXT, synced_lyrics TEXT, track_id INTEGER, has_plain_lyrics BOOLEAN, has_synced_lyrics BOOLEAN, instrumental BOOLEAN, source TEXT, created_at DATETIME, updated_at DATETIME)`)
  const t = d.prepare('INSERT INTO tracks (name, name_lower, artist_name, album_name, duration, last_lyrics_id) VALUES (?, ?, ?, ?, ?, ?)'), l = d.prepare('INSERT INTO lyrics (plain_lyrics, synced_lyrics, track_id, instrumental) VALUES (?, ?, ?, ?)')
  let n = 0
  faixas.forEach((f, i) => { if (f.antiga) { l.run(f.antiga, null, i + 1, 0); n++ } l.run(f.plain ?? null, f.synced ?? null, i + 1, f.instrumental ? 1 : 0); n++; t.run(f.title, f.title.toLowerCase(), f.artist, f.album ?? 'Disco', f.duration, n) })
  d.close()
  const gz = zlib.gzipSync(fs.readFileSync(arq))
  const s = http.createServer((q, r) => { const m = /bytes=(\d+)-(\d+)/.exec(q.headers.range), a = +m[1], b = Math.min(+m[2], gz.length - 1); r.writeHead(206, { 'content-range': `bytes ${a}-${b}/${gz.length}` }); r.end(gz.subarray(a, b + 1)) })
  await new Promise(ok => s.listen(0, '127.0.0.1', ok))
  const node = (...a) => new Promise((ok, erro) => { const p = spawn(process.execPath, a, { stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; p.stdout.on('data', x => { o += x }); p.stderr.on('data', x => { o += x }); p.on('exit', c => c ? erro(new Error(o)) : ok(o)) })
  const dir = path.join(import.meta.dirname, '..', 'letras')
  await node(path.join(dir, 'baixar.mjs'), `http://127.0.0.1:${s.address().port}/x.gz`, path.join(pasta, 'dump'), '0'); s.close()
  const saida = path.join(pasta, 'letras'); fs.mkdirSync(saida)
  await node(path.join(dir, 'indexar.mjs'), path.join(pasta, 'dump'), saida, '2')
  return saida
}
