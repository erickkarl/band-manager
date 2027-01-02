// Tablatura que alguém põe no Google Drive, na subpasta "Tablaturas" ou "Partituras" de uma música, entra sozinha como material dela.
// O que o próprio app enviou não conta, e o que a banda removeu do app não volta: cada arquivo só entra uma vez em cada música.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA, all, get, run, setting, setSetting, parse, rel } from './db.js';
import { driveOf } from './drive.js';
import { enqueue } from './jobs.js';
import { KINDS, plain, titleKey, toInstruments } from './nomes.js';

const EVERY = Number(process.env.BM_TABS ?? 5 * 60_000), LONGEST = 60 * 60_000; // 0 desliga
const MAX = 20e6, ROUND = 20; // por arquivo; por ronda e por banda
const TAB = /\.(gp|gp[345x]|gpx|musicxml|mxl|xml)$/i;
const FROM = { [KINDS.tablatura]: 'tablatura', [KINDS.partitura]: 'partitura' };

/** O instrumento escrito no nome do arquivo, fora o que é nome da música ou do artista ("Você" não é voz). */
export function instrumentOf(name, song) {
  const skip = new Set(`${titleKey(song.title)} ${titleKey(song.artist)}`.split(' '));
  const found = new Set(plain(name).split(/[^a-z]+/).filter((w) => w && !skip.has(w) && /^(viol(ao|oes)$|guit|gtr|baix|bass|bater|drum|perc|tecl|pian|keys?$|voz|vocal|sax|flaut|tromp|tromb|clarin)/.test(w)).map((w) => (w === 'gtr' ? 'guitarra' : toInstruments(w))));
  return found.size === 1 ? [...found][0] : '';
}
/** Um .xml pode ser qualquer coisa: só serve se for partitura. */
const isScore = (file, ext) => { if (!/^\.(xml|musicxml)$/.test(ext)) return true; const fd = fs.openSync(file, 'r'), b = Buffer.alloc(8192); try { const n = fs.readSync(fd, b); return /score-(partwise|timewise)/.test(b.subarray(0, n).toString('utf8').replaceAll('\0', '')); } finally { fs.closeSync(fd); } };

const memory = (band) => `tablaturas_vistas:${band}`; // { id no Drive: música }
const remember = (band, file, song) => setSetting(memory(band), JSON.stringify({ ...parse(setting(memory(band)), {}), [file]: song }));

async function bring(band, d, f, { song, kind }) {
  const ext = path.extname(f.name).toLowerCase(), dir = path.join(DATA, 'materiais'), dest = path.join(dir, crypto.randomUUID() + ext);
  fs.mkdirSync(dir, { recursive: true });
  try {
    await d.download(f.id, dest);
    const s = get('SELECT * FROM songs WHERE id = ?', song); // pode ter sido apagada enquanto o arquivo chegava
    if (!s) return fs.rmSync(dest, { force: true });
    remember(band, f.id, song);
    if (!isScore(dest, ext)) return fs.rmSync(dest, { force: true });
    const title = path.basename(f.name, path.extname(f.name)).slice(0, 120).trim() || s.title;
    run("INSERT INTO materials (song_id, kind, title, instrument, file, mime, drive_id, source) VALUES (?, ?, ?, ?, ?, 'application/octet-stream', ?, 'Google Drive da banda')", song, kind, title, instrumentOf(title, s), rel(dest), f.id);
    enqueue('textos', song, 5000);
  } catch (e) { for (const x of [dest, `${dest}.part`]) fs.rmSync(x, { force: true }); throw e; }
}
const broken = new Map(); // arquivo que não deu para baixar: tenta de novo mais tarde, sem segurar os outros
/** Uma passada pelas pastas das músicas desta banda. */
async function lookBand(band) {
  const d = driveOf(band), where = new Map();
  for (const i of all("SELECT key, id FROM drive_items WHERE band_id = ? AND key LIKE 'musica:%:%'", band)) {
    const [, song, sub] = i.key.split(':');
    if (FROM[sub] && get('SELECT 1 FROM songs WHERE id = ? AND band_id = ?', Number(song), band)) where.set(i.id, { song: Number(song), kind: FROM[sub] });
  }
  if (!where.size) return;
  let left = ROUND;
  for (const f of await d.filesIn([...where.keys()])) {
    const to = where.get(f.parents?.find((p) => where.has(p))), size = Number(f.size || 0);
    if (!to || !TAB.test(f.name) || !(size > 0 && size <= MAX) || broken.get(f.id) > Date.now() || get('SELECT 1 FROM materials WHERE drive_id = ?', f.id) || parse(setting(memory(band)), {})[f.id] === to.song) continue;
    if (!left--) break; // o resto fica para a próxima ronda
    try { await bring(band, d, f, to); } catch (e) { if (e.offline) throw e; broken.set(f.id, Date.now() + LONGEST); console.error('[tablaturas]', band, f.id, e.message); }
  }
}

const busy = new Set(), resting = new Map(); // banda com problema: espera cada vez mais antes de tentar de novo
/** As bandas andam separadas: uma lenta ou fora do ar não segura as outras. */
export const lookTabs = () => Promise.all(all("SELECT id FROM bands WHERE drive_root != ''").map(async ({ id }) => {
  if (busy.has(id) || resting.get(id)?.until > Date.now() || !driveOf(id).ready) return;
  busy.add(id);
  try { await lookBand(id); resting.delete(id); } catch (e) {
    const n = (resting.get(id)?.n || 0) + 1;
    resting.set(id, { n, until: Date.now() + Math.min(LONGEST, EVERY * 2 ** n) });
    console.error('[tablaturas]', id, e.message);
  } finally { busy.delete(id); }
}));
if (EVERY > 0) setInterval(lookTabs, EVERY).unref();
