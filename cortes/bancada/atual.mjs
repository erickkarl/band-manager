// Método atual do app (só volume), rodado sem alterar nada: node atual.mjs <media.js> <saida.json> <arquivos...>
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const [mjs, saida, ...arqs] = process.argv.slice(2); const m = await import(pathToFileURL(path.resolve(mjs)).href); const r = {};
const fila = [...arqs]; await Promise.all(Array.from({ length: 2 }, async () => { for (let a; (a = fila.pop());) { const j = JSON.parse(fs.readFileSync(a.replace(/\.m4a$/, '.json'))); r[path.basename(a, '.m4a')] = m.detectSongs(await m.readEnvelope(a, j.dur)); } }));
fs.writeFileSync(saida, JSON.stringify(r));
