import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { toInstruments } from './nomes.js';

export const DATA = path.resolve(process.env.BM_DATA || path.join(import.meta.dirname, '..', 'data'));
fs.mkdirSync(DATA, { recursive: true });

export const db = new DatabaseSync(path.join(DATA, 'band.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

/* Cada item leva o banco de uma versão para a seguinte. Um banco novo passa por todos. */
const MIGRATIONS = [
  () => db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'membro', instrument TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS songs (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, artist TEXT NOT NULL DEFAULT '', key TEXT NOT NULL DEFAULT '',
  bpm TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'ensaiando', lyrics TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '', created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY, song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, title TEXT NOT NULL, instrument TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '',
  file TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL DEFAULT '', drive_id TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS rehearsals (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, date TEXT NOT NULL, location TEXT NOT NULL DEFAULT '',
  lineup TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', drive_id TEXT NOT NULL DEFAULT '', shortcut_id TEXT NOT NULL DEFAULT '',
  original_name TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', proxy TEXT NOT NULL DEFAULT '',
  duration REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'fila', error TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS segments (
  id INTEGER PRIMARY KEY, rehearsal_id INTEGER NOT NULL REFERENCES rehearsals(id) ON DELETE CASCADE,
  song_id INTEGER REFERENCES songs(id) ON DELETE SET NULL, title TEXT NOT NULL DEFAULT '',
  start REAL NOT NULL, end REAL NOT NULL, thumb_at REAL, take INTEGER NOT NULL DEFAULT 1,
  instruments TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', check_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'sugerido', error TEXT NOT NULL DEFAULT '', clip TEXT NOT NULL DEFAULT '',
  thumb TEXT NOT NULL DEFAULT '', drive_id TEXT NOT NULL DEFAULT '', drive_thumb_id TEXT NOT NULL DEFAULT '',
  drive_link TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, type TEXT NOT NULL, ref INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'fila',
  step TEXT NOT NULL DEFAULT '', progress REAL NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '');`),

  // 0.1 -> 0.2: várias bandas, cada uma com seu Drive; pesquisa automática; observações no vídeo.
  () => {
    db.exec(`
CREATE TABLE bands (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, google_refresh TEXT NOT NULL DEFAULT '', google_account TEXT NOT NULL DEFAULT '',
  drive_root TEXT NOT NULL DEFAULT '', drive_path TEXT NOT NULL DEFAULT '',
  sensitivity REAL NOT NULL DEFAULT 0.5, min_song REAL NOT NULL DEFAULT 60, max_gap REAL NOT NULL DEFAULT 8,
  auto_id INTEGER NOT NULL DEFAULT 1, created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE members (
  band_id INTEGER NOT NULL REFERENCES bands(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'membro', instruments TEXT NOT NULL DEFAULT '', seen INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (band_id, user_id));
CREATE INDEX members_user ON members(user_id);
DROP TABLE IF EXISTS invites;
CREATE TABLE invites (hash TEXT PRIMARY KEY, band_id INTEGER REFERENCES bands(id) ON DELETE CASCADE, role TEXT NOT NULL DEFAULT 'membro',
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
ALTER TABLE users ADD COLUMN owner INTEGER NOT NULL DEFAULT 0;
ALTER TABLE songs ADD COLUMN band_id INTEGER REFERENCES bands(id) ON DELETE CASCADE;
ALTER TABLE rehearsals ADD COLUMN band_id INTEGER REFERENCES bands(id) ON DELETE CASCADE;
ALTER TABLE rehearsals ADD COLUMN own INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rehearsals ADD COLUMN heard TEXT NOT NULL DEFAULT '';
CREATE INDEX songs_band ON songs(band_id);
CREATE INDEX rehearsals_band ON rehearsals(band_id);
CREATE INDEX segments_reh ON segments(rehearsal_id);
CREATE INDEX segments_song ON segments(song_id);
CREATE INDEX materials_song ON materials(song_id);
DROP TABLE IF EXISTS drive_folders;
CREATE TABLE drive_items (band_id INTEGER NOT NULL REFERENCES bands(id) ON DELETE CASCADE, key TEXT NOT NULL, id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '', hash TEXT NOT NULL DEFAULT '', PRIMARY KEY (band_id, key));
CREATE TABLE comments (
  id INTEGER PRIMARY KEY, rehearsal_id INTEGER NOT NULL REFERENCES rehearsals(id) ON DELETE CASCADE, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author TEXT NOT NULL, at REAL NOT NULL, instrument TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')), edited INTEGER NOT NULL DEFAULT 0);
CREATE INDEX comments_reh ON comments(rehearsal_id, at);
CREATE TABLE requests (id TEXT PRIMARY KEY, type TEXT NOT NULL, ref INTEGER NOT NULL, created INTEGER NOT NULL);
ALTER TABLE jobs ADD COLUMN after INTEGER NOT NULL DEFAULT 0;`);
    for (const c of ["album TEXT NOT NULL DEFAULT ''", "year TEXT NOT NULL DEFAULT ''", 'duration REAL NOT NULL DEFAULT 0', "cover TEXT NOT NULL DEFAULT ''",
      "tuning TEXT NOT NULL DEFAULT ''", "time TEXT NOT NULL DEFAULT ''", "synced TEXT NOT NULL DEFAULT ''", "lyrics_source TEXT NOT NULL DEFAULT ''",
      "structure TEXT NOT NULL DEFAULT '[]'", "guides TEXT NOT NULL DEFAULT '[]'", "doubts TEXT NOT NULL DEFAULT '[]'", "sources TEXT NOT NULL DEFAULT '[]'", "links TEXT NOT NULL DEFAULT '{}'",
      "auto TEXT NOT NULL DEFAULT '{}'", "research TEXT NOT NULL DEFAULT ''", "research_error TEXT NOT NULL DEFAULT ''", "researched TEXT NOT NULL DEFAULT ''"]) db.exec(`ALTER TABLE songs ADD COLUMN ${c}`);
    for (const c of ["source TEXT NOT NULL DEFAULT ''", "note TEXT NOT NULL DEFAULT ''", 'auto INTEGER NOT NULL DEFAULT 0', 'verified INTEGER NOT NULL DEFAULT 1', 'hidden INTEGER NOT NULL DEFAULT 0',
      "analysis TEXT NOT NULL DEFAULT ''", "stems TEXT NOT NULL DEFAULT '{}'"]) db.exec(`ALTER TABLE materials ADD COLUMN ${c}`);
    for (const c of ["heard TEXT NOT NULL DEFAULT ''", "guess TEXT NOT NULL DEFAULT ''", "drive_text_id TEXT NOT NULL DEFAULT ''", "drive_shortcut_id TEXT NOT NULL DEFAULT ''"]) db.exec(`ALTER TABLE segments ADD COLUMN ${c}`);

    const users = db.prepare('SELECT * FROM users ORDER BY id').all();
    if (users.length) {
      const old = Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((s) => [s.key, s.value]));
      const band = Number(db.prepare('INSERT INTO bands (name, sensitivity, min_song, max_gap) VALUES (?, ?, ?, ?)')
        .run(old.band_name || 'Minha banda', Number(old.sensitivity || 0.5), Number(old.min_song || 60), Number(old.max_gap || 8)).lastInsertRowid);
      for (const u of users) db.prepare('INSERT INTO members (band_id, user_id, role, instruments) VALUES (?, ?, ?, ?)').run(band, u.id, u.role === 'admin' ? 'admin' : 'membro', toInstruments(u.instrument));
      db.prepare("UPDATE users SET owner = 1 WHERE id = (SELECT id FROM users ORDER BY role = 'admin' DESC, id LIMIT 1)").run();
      db.prepare('UPDATE songs SET band_id = ?').run(band);
      db.prepare('UPDATE rehearsals SET band_id = ?').run(band);
      for (const m of db.prepare('SELECT id, kind, instrument FROM materials').all()) db.prepare('UPDATE materials SET kind = ?, instrument = ? WHERE id = ?').run(m.kind === 'áudio' ? 'audio' : m.kind, toInstruments(m.instrument).split(',')[0], m.id);
    }
    // A autorização antiga do Google tinha outra permissão: cada banda conecta a sua de novo.
    db.exec("DELETE FROM settings WHERE key NOT IN ('google_id', 'google_secret'); ALTER TABLE users DROP COLUMN role; ALTER TABLE users DROP COLUMN instrument;");
  },

  // Onde o corte pronto começa (as observações usam o tempo do ensaio) e repertórios de show.
  () => db.exec(`
ALTER TABLE segments ADD COLUMN cut_start REAL;
ALTER TABLE segments ADD COLUMN cut_end REAL;
UPDATE segments SET cut_start = start, cut_end = end WHERE clip != '';
CREATE TABLE setlists (id INTEGER PRIMARY KEY, band_id INTEGER NOT NULL REFERENCES bands(id) ON DELETE CASCADE, name TEXT NOT NULL,
  date TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE setlist_items (id INTEGER PRIMARY KEY, setlist_id INTEGER NOT NULL REFERENCES setlists(id) ON DELETE CASCADE,
  song_id INTEGER REFERENCES songs(id) ON DELETE CASCADE, title TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', pos INTEGER NOT NULL);
CREATE INDEX setlist_items_list ON setlist_items(setlist_id, pos);`),

  // Listas também para o próximo ensaio, e o quanto cada pessoa já sabe a própria parte.
  () => db.exec(`
ALTER TABLE setlists ADD COLUMN kind TEXT NOT NULL DEFAULT 'show';
CREATE TABLE ready (song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level INTEGER NOT NULL, PRIMARY KEY (song_id, user_id));`),

  // Cifra da banda, no formato ChordPro.
  () => db.exec("ALTER TABLE songs ADD COLUMN chords TEXT NOT NULL DEFAULT ''"),

  // O número de algo apagado nunca volta a ser usado: uma música nova herdaria a pasta da antiga no Drive.
  () => {
    for (const t of db.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'table' AND sql LIKE '%id INTEGER PRIMARY KEY%'").all()) {
      const more = db.prepare("SELECT sql FROM sqlite_schema WHERE type IN ('index', 'trigger') AND tbl_name = ? AND sql IS NOT NULL").all(t.name);
      db.exec(`${t.sql.replace(/^CREATE TABLE\s+\S+/, `CREATE TABLE novo_${t.name}`).replace(/\bid INTEGER PRIMARY KEY(?! AUTOINCREMENT)/, 'id INTEGER PRIMARY KEY AUTOINCREMENT')};
INSERT INTO novo_${t.name} SELECT * FROM ${t.name}; DROP TABLE ${t.name}; ALTER TABLE novo_${t.name} RENAME TO ${t.name};`);
      for (const m of more) db.exec(m.sql);
    }
    // Restos de músicas e ensaios que já não existem.
    for (const i of db.prepare('SELECT band_id, key FROM drive_items').all()) {
      const m = /^(musica|ficha|letra|cifra|links|ensaio):(\d+)(:|$)/.exec(i.key);
      if (m && !db.prepare(`SELECT 1 FROM ${m[1] === 'ensaio' ? 'rehearsals' : 'songs'} WHERE id = ? AND band_id = ?`).get(Number(m[2]), i.band_id)) db.prepare('DELETE FROM drive_items WHERE band_id = ? AND key = ?').run(i.band_id, i.key);
    }
  },

  // O take que a banda usa como referência: um por música.
  () => db.exec('ALTER TABLE segments ADD COLUMN best INTEGER NOT NULL DEFAULT 0'),
  // Resposta a uma observação.
  () => db.exec('ALTER TABLE comments ADD COLUMN parent INTEGER REFERENCES comments(id) ON DELETE CASCADE'),
  // Vídeos do Drive que já viraram ensaio, mesmo que o ensaio tenha sido removido depois: não entram sozinhos de novo.
  () => db.exec(`
CREATE TABLE seen_videos (band_id INTEGER NOT NULL REFERENCES bands(id) ON DELETE CASCADE, drive_id TEXT NOT NULL, PRIMARY KEY (band_id, drive_id)) WITHOUT ROWID;
INSERT OR IGNORE INTO seen_videos SELECT band_id, drive_id FROM rehearsals WHERE drive_id != '';
ALTER TABLE bands ADD COLUMN auto_add INTEGER NOT NULL DEFAULT 1;
ALTER TABLE rehearsals ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;`),
  // Hora da gravação que o próprio vídeo guarda, para quando o nome do arquivo não diz (IMG_0510.MOV).
  () => db.exec("ALTER TABLE rehearsals ADD COLUMN hour TEXT NOT NULL DEFAULT ''"),
  // Nota de cada integrante para cada gravação; ponto a ponto da tablatura com o áudio; recados presos ao compasso; quem vai.
  () => db.exec(`
CREATE TABLE ratings (segment_id INTEGER NOT NULL REFERENCES segments(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 10), updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')), PRIMARY KEY (segment_id, user_id)) WITHOUT ROWID;
ALTER TABLE materials ADD COLUMN sync TEXT NOT NULL DEFAULT '{}';
ALTER TABLE materials ADD COLUMN before TEXT NOT NULL DEFAULT '';
CREATE TABLE bar_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, material_id INTEGER NOT NULL REFERENCES materials(id) ON DELETE CASCADE, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author TEXT NOT NULL, bar INTEGER NOT NULL, text TEXT NOT NULL, created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')));
CREATE INDEX bar_notes_mat ON bar_notes(material_id, bar);
CREATE TABLE presence (setlist_id INTEGER NOT NULL REFERENCES setlists(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', PRIMARY KEY (setlist_id, user_id)) WITHOUT ROWID;`),
  // Acordes, batidas e andamento que o app ouviu em cada take.
  // `take_id`: de que take a tablatura foi tirada; `by_hand`: alguém acertou a sincronia dela.
  () => db.exec(`
ALTER TABLE segments ADD COLUMN analysis TEXT NOT NULL DEFAULT '';
ALTER TABLE materials ADD COLUMN take_id INTEGER;
ALTER TABLE materials ADD COLUMN by_hand INTEGER NOT NULL DEFAULT 0;
CREATE INDEX materials_take ON materials(take_id);`),
];
const { user_version: version } = db.prepare('PRAGMA user_version').get();
if (version > MIGRATIONS.length) throw new Error('Estes dados são de uma versão mais nova do Band Manager.');
if (version < MIGRATIONS.length) {
  db.exec('PRAGMA foreign_keys = OFF'); // refazer uma tabela não pode apagar o que aponta para ela
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      MIGRATIONS[v]();
      if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('A atualização dos dados encontrou ligações quebradas.');
      db.exec(`PRAGMA user_version = ${v + 1}; COMMIT`);
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  db.exec('PRAGMA foreign_keys = ON');
}

const cache = new Map();
const st = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, (s = db.prepare(sql))); return s; };
export const all = (sql, ...p) => st(sql).all(...p);
export const get = (sql, ...p) => st(sql).get(...p);
export const run = (sql, ...p) => st(sql).run(...p);
/** Tudo ou nada. `fn` não pode esperar por nada. */
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

/** UPDATE só com os campos permitidos que vieram em `data`. */
export function patch(table, id, data, allowed) {
  const keys = allowed.filter((k) => data[k] !== undefined);
  if (keys.length) run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => data[k]), id);
}
export const setting = (k) => get('SELECT value FROM settings WHERE key = ?', k)?.value ?? '';
export const setSetting = (k, v) => run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, String(v));
export const parse = (s, other) => { try { return JSON.parse(s) ?? other; } catch { return other; } };

export const rehearsalDir = (id) => {
  const d = path.join(DATA, 'ensaios', String(id));
  fs.mkdirSync(d, { recursive: true });
  return d;
};
export const abs = (rel) => path.join(DATA, rel);
export const rel = (p) => path.relative(DATA, p).replaceAll('\\', '/');
