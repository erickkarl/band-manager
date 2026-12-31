// Cópia do banco uma vez por dia (contas, músicas, observações, agenda). Guarda as sete últimas neste computador.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, db } from './db.js';

const dir = path.join(DATA, 'copias'), KEEP = 7;
export function backup() {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `band-${new Date().toISOString().slice(0, 10)}.db`);
    if (!fs.existsSync(file)) db.prepare('VACUUM INTO ?').run(file);
    for (const old of fs.readdirSync(dir).filter((f) => /^band-\d{4}-\d\d-\d\d\.db$/.test(f)).sort().slice(0, -KEEP)) fs.rmSync(path.join(dir, old));
  } catch (e) { console.error('A cópia diária dos dados falhou.', e); }
}
