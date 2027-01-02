// Vigia da pasta da banda no Drive: todo vídeo novo entra sozinho como ensaio, um de cada vez, do mais novo
// para o mais antigo. Assim a fila fica curta e o que alguém adiciona à mão passa na frente.
import { all, get, run } from './db.js';
import { driveOf } from './drive.js';
import { text } from './http.js';
import { enqueue } from './jobs.js';
import { fits, KEEP } from './espaco.js';
import { INSTRUMENTS, readFileName } from './nomes.js';

const EVERY = Number(process.env.BM_VIGIA ?? 60_000); // 0 desliga
const FRESH = Math.min(5 * 60_000, EVERY * 5 || Infinity);
export const watching = (band) => EVERY > 0 && Boolean(band.auto_add);

const lineup = (band) => all("SELECT u.name, m.instruments FROM members m JOIN users u ON u.id = m.user_id WHERE m.band_id = ? AND m.instruments != '' ORDER BY u.id", band).map((u) => `${u.name} (${u.instruments.split(',').map((i) => INSTRUMENTS[i].toLowerCase()).join(' e ')})`).join(', ');
/** `auto`: 0, alguém adicionou; 1, entrou sozinho. 2 e 3 são o mesmo, na ordem inversa (2 sozinho, 3 alguém), com a data só do arquivo. */
export function addRehearsal(band, b, { drive_id = '', original_name = '', auto = 0 } = {}) {
  if (drive_id) run('INSERT OR IGNORE INTO seen_videos (band_id, drive_id) VALUES (?, ?)', band.id, drive_id);
  return Number(run('INSERT INTO rehearsals (band_id, title, date, location, lineup, drive_id, original_name, auto) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    band.id, text(b.title, 120) || 'Ensaio', b.date, text(b.location, 120), lineup(band.id), drive_id, text(original_name, 300), auto).lastInsertRowid);
}

const known = new Map(); // o que havia na pasta da banda há pouco
/** Vídeos da pasta que nunca viraram ensaio. O que a banda removeu do app não volta. */
export async function newVideos(id, now = false) {
  const d = driveOf(id);
  if (!d.ready) return [];
  const key = `${id}:${d.band.drive_root}`;
  let c = known.get(key);
  if (!c || c.until < Date.now() || now) {
    known.set(key, (c = { until: Date.now() + FRESH, files: d.bandVideos() }));
    c.files.catch(() => known.delete(key));
  }
  return (await c.files).filter((f) => !get('SELECT 1 FROM seen_videos WHERE band_id = ? AND drive_id = ?', id, f.id)).sort((a, b) => String(b.createdTime).localeCompare(String(a.createdTime)));
}
/** Entra sozinho? Um vídeo menor que a menor música da banda espera alguém decidir. */
export const goesAlone = (f, band) => { const s = Number(f.videoMediaMetadata?.durationMillis || 0) / 1000; return watching(band) && (!s || s >= band.min_song); };

/** Um vídeo é preparado enquanto o anterior é ouvido. */
const working = () => get("SELECT 1 FROM jobs WHERE type = 'preparar' AND status IN ('fila', 'rodando')") || get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'escutar' AND status IN ('fila', 'rodando')").n > 1;
const resting = new Map(); // banda com o Drive fora do ar: espera um pouco antes de insistir
const full = new Set(); // banda com vídeo esperando o disco ter espaço
export const isFull = (id) => full.has(id);
let looking = false;
export async function look() {
  if (looking || EVERY <= 0) return;
  looking = true;
  try {
    // A banda que está há mais tempo sem ganhar um ensaio vem primeiro.
    for (const { id } of all('SELECT id FROM bands b WHERE auto_add = 1 ORDER BY (SELECT MAX(id) FROM rehearsals r WHERE r.band_id = b.id AND r.auto IN (1, 2)) NULLS FIRST')) {
      if (working()) return;
      if (resting.get(id) > Date.now() || !driveOf(id).ready) continue;
      try {
        const found = await newVideos(id), band = get('SELECT * FROM bands WHERE id = ?', id), list = band ? found.filter((x) => goesAlone(x, band)) : [];
        let f; for (const x of list.slice(0, 5)) if (await fits(Number(x.size || 0), KEEP)) { f = x; break; } // sem espaço, o vídeo espera: não vira ensaio com erro
        if (list.length && !f) { if (!full.has(id)) console.error('[vigia]', id, 'sem espaço para os próximos vídeos'); full.add(id); } else full.delete(id);
        if (!f || working()) continue;
        const { title, date, sure } = readFileName(f.name, f.createdTime);
        enqueue('preparar', addRehearsal(band, { title, date }, { drive_id: f.id, original_name: f.name, auto: sure ? 1 : 2 }));
        return;
      } catch (e) { resting.set(id, Date.now() + FRESH); console.error('[vigia]', id, e.message); }
    }
  } finally { looking = false; }
}
/** Não espera a próxima ronda: a banda acabou de escolher a pasta ou de ligar o vigia. */
export const lookSoon = (id) => { resting.delete(id); setTimeout(look, 50); };
if (EVERY > 0) setInterval(look, EVERY).unref();
