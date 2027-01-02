// Espaço em disco. O vídeo original mora no Drive da banda; aqui fica só uma cópia de trabalho, que pode sair
// depois de conferida a do Drive.
import fs from 'node:fs';
import { DATA, all, get, run, abs } from './db.js';
import { need } from './http.js';
import { driveOf } from './drive.js';

/** Trabalhos de um ensaio (?1), para usar em consultas sobre `jobs j`. */
export const OF_REHEARSAL = "(j.type IN ('preparar', 'escutar', 'original') AND j.ref = ?1) OR (j.type IN ('cortar', 'acordes') AND j.ref IN (SELECT id FROM segments WHERE rehearsal_id = ?1))";
const working = (id) => get(`SELECT 1 FROM jobs j WHERE j.status != 'erro' AND (${OF_REHEARSAL})`, id);
const here = (r) => Boolean(r.source && fs.existsSync(abs(r.source)));

/** Apaga a cópia do vídeo original, só depois de ver a cópia inteira no Drive. */
export async function release(r) {
  need(r.drive_id, 'Este vídeo ainda só existe no Band Manager. Apagar a cópia perderia o original.');
  need(!working(r.id), 'Espere a fila deste ensaio terminar.', 409);
  if (here(r)) {
    const there = await driveOf(r.band_id).alive(r.drive_id);
    need(there && Number(there.size) === fs.statSync(abs(r.source)).size, 'Não encontrei a cópia completa deste vídeo no Google Drive. Para não perder o original, ele continua no Band Manager.', 409);
    need(!working(r.id), 'Espere a fila deste ensaio terminar.', 409);
    fs.rmSync(abs(r.source), { force: true });
  }
  run("UPDATE rehearsals SET source = '' WHERE id = ?", r.id);
}

const MIN = Number(process.env.BM_LIVRE_GB || 0) * 1e9; // 0: nunca apaga sozinho
const freeNow = () => { const d = fs.statfsSync(DATA); return d.bavail * d.bsize; };
export const disk = () => { const d = fs.statfsSync(DATA); return { free: d.bavail * d.bsize, total: d.blocks * d.bsize, keep: MIN }; };
/** Espaço que os vídeos que entram sozinhos não podem ocupar: fica para os cortes e para o que alguém adicionar. */
export const KEEP = Math.max(MIN, 2e9);
/** Cabe um vídeo deste tamanho? Libera cópias antigas se precisar e deixa uma reserva para os cortes e o banco. */
export async function fits(size, reserve = 2e9) {
  if (MIN) await makeRoom(MIN + size);
  return freeNow() - size > reserve;
}
let cleaning = false;
/**
 * Com pouco espaço, libera as cópias mais antigas até sobrar BM_LIVRE_GB. Primeiro os ensaios já cortados; depois os
 * que têm cópia leve, que continuam abrindo (o corte baixa o original de novo); os outros só 14 dias depois de baixados.
 */
export async function makeRoom(min = MIN, free = freeNow) {
  if (!min || cleaning || free() >= min) return 0;
  cleaning = true;
  let n = 0;
  try {
    const list = all(`SELECT r.*, NOT EXISTS (SELECT 1 FROM segments s WHERE s.rehearsal_id = r.id AND s.status != 'pronto') AND EXISTS (SELECT 1 FROM segments s WHERE s.rehearsal_id = r.id) AS finished
      FROM rehearsals r WHERE r.source != '' AND r.drive_id != '' AND r.status IN ('pronto', 'erro') ORDER BY finished DESC, r.proxy != '' DESC, r.created, r.id`);
    for (const r of list) {
      if (free() >= min) break;
      if (!here(r) || (!r.finished && !(r.proxy && fs.existsSync(abs(r.proxy))) && Date.now() - fs.statSync(abs(r.source)).mtimeMs < 14 * 86400_000)) continue;
      try { await release(r); n++; } catch (e) { console.error('[espaço]', r.id, e.message); }
    }
  } finally { cleaning = false; }
  return n;
}
