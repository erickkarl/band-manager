// decidir() sobre vários perfis e vários ajustes: node lote.mjs <perfis.jsonl> <saida.json> ['[{"nome":"x","opts":{...},"A":{...}}]']
import fs from 'node:fs'; import { decidir, AJUSTES } from '../cortes.js';
const [arq, saida, cfg] = process.argv.slice(2), L = fs.readFileSync(arq, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const r = {}; for (const c of cfg ? JSON.parse(cfg.startsWith('@') ? fs.readFileSync(cfg.slice(1)) : cfg) : [{ nome: 'padrão' }]) r[c.nome] = Object.fromEntries(L.map(l => [l.nome, decidir(l.perfil, c.opts, { ...AJUSTES, ...c.A })]));
fs.writeFileSync(saida, JSON.stringify(cfg ? r : r['padrão']));
