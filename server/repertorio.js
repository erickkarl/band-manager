// Repertório: músicas, materiais, pesquisa automática e listas de show.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA, all, get, run, tx, patch, parse, abs, rel } from './db.js';
import { Fail, on, need, text, sendFile, receiveFile, MIME } from './http.js';
import { row } from './acesso.js';
import { driveOf, folderLink } from './drive.js';
import { enqueue, redescribe, queueResearch, jobErrors } from './jobs.js';
import { musica, canHear, canWrite, cancel, findSong, reset, fill, mark, draftChords, youtubeId } from './pesquisa.js';
import { needDrive } from './ensaios.js';
import { AVG } from './notas.js';
import { isSheet, toPro, toLyrics, guessKey } from '../public/cifra.js';
import { INSTRUMENTS, KINDS, STATUS, cleanName, titleKey } from './nomes.js';

const LIMITS = [['title', 120], ['artist', 120], ['key', 20], ['bpm', 10], ['time', 10], ['tuning', 60], ['album', 160], ['year', 4], ['lyrics', 20000], ['chords', 40000], ['notes', 4000]];
const RULES = {
  key: [/^[A-G][#b]?m?$/, 'Escreva o tom assim: Em, G ou F#m.'],
  time: [/^\d{1,2}\/(1|2|4|8|16)((, | e )\d{1,2}\/(1|2|4|8|16))*$/, 'Escreva o compasso assim: 4/4.'],
  year: [/^(19|20)\d\d$/, 'Escreva o ano com quatro números.'],
};
/** `old`: a música como está. O que a pesquisa achou e ninguém mexeu não é conferido de novo. */
const songData = (b, old = {}) => {
  const d = {};
  for (const [k, n] of LIMITS) if (b[k] !== undefined) d[k] = text(b[k], n);
  if (b.status !== undefined) { need(STATUS.includes(b.status), 'Situação inválida.'); d.status = b.status; }
  need(d.title !== '', 'Escreva o nome da música.');
  const changed = (k) => d[k] && d[k] !== old[k];
  if (changed('key')) d.key = d.key.replace(/\s+/g, '').replace(/^[a-g]/, (c) => c.toUpperCase()).replace('♯', '#').replace('♭', 'b');
  if (changed('bpm')) { d.bpm = d.bpm.replace(',', '.'); need(/^\d+(\.\d+)?$/.test(d.bpm) && d.bpm >= 30 && d.bpm <= 300, 'O BPM vai de 30 a 300.'); }
  for (const [k, [re, msg]] of Object.entries(RULES)) if (changed(k)) need(re.test(d[k]), msg);
  // Quem cola uma cifra no lugar da letra ganha as duas coisas, cada uma no seu formato.
  if (d.lyrics && isSheet(d.lyrics)) { d.chords ||= d.lyrics; d.lyrics = toLyrics(d.lyrics); }
  if (d.chords) d.chords = toPro(d.chords);
  return d;
};
const READY = `(SELECT level FROM ready y WHERE y.song_id = s.id AND y.user_id = ?) AS mine,
    (SELECT COUNT(*) FROM ready y JOIN members b ON b.user_id = y.user_id AND b.band_id = s.band_id WHERE y.song_id = s.id AND y.level = 2) AS ready`;
on('GET', '/api/songs', 'member', ({ band, user }) => all(`
  SELECT s.id, s.title, s.artist, s.key, s.bpm, s.duration, s.status, s.research, s.cover != '' AS cover, s.lyrics != '' AS has_lyrics, s.chords != '' AS has_chords, ${READY},
    (SELECT group_concat(DISTINCT kind || ':' || instrument) FROM materials m WHERE m.song_id = s.id AND m.hidden = 0) AS mats,
    (SELECT group_concat(json_extract(value, '$.instrument')) FROM json_each(s.guides)) AS guides,
    (SELECT COUNT(*) FROM segments g WHERE g.song_id = s.id) AS takes,
    (SELECT AVG(${AVG('g')}) FROM segments g WHERE g.song_id = s.id) AS avg,
    (SELECT MAX(r.date) FROM segments g JOIN rehearsals r ON r.id = g.rehearsal_id WHERE g.song_id = s.id) AS last
  FROM songs s WHERE s.band_id = ? ORDER BY s.title COLLATE NOCASE`, user.id, band.id));
on('GET', '/api/search', 'member', async ({ q }) => {
  const s = text(q.get('q'), 120);
  if (!musica || s.length < 2) return [];
  return (await musica.candidatas(s).catch(() => [])).slice(0, 8).map((x) => ({ title: text(x.title, 120), artist: text(x.artist, 120), album: text(x.album, 160), year: text(x.year, 4), duration: Number(x.duration) || 0 }));
});
/** Vários nomes de uma vez, como numa lista colada. As que já existem ficam como estão. */
on('POST', '/api/songs/bulk', 'member', ({ band, body }) => {
  needDrive(band);
  need(Array.isArray(body.items) && body.items.length > 0 && body.items.length <= 200, 'Cole de 1 a 200 músicas.');
  const list = body.items.map((x) => songData({ title: x?.title, artist: x?.artist, status: body.status })), added = [], had = [];
  need(list.every((d) => d.title), 'Uma das linhas está sem o nome da música.');
  for (const d of list) if (findSong(band.id, d.title, d.artist)) had.push(d.title); else added.push(addSong(band.id, d));
  return { added: added.length, had };
});
on('POST', '/api/songs', 'member', ({ band, body }) => {
  const d = songData(body);
  need(d.title, 'Escreva o nome da música.');
  needDrive(band);
  need(!findSong(band.id, d.title, d.artist), 'Esta música já está no repertório.', 409);
  return { id: addSong(band.id, d) };
});
function addSong(bandId, d) {
  const id = Number(run('INSERT INTO songs (band_id, title) VALUES (?, ?)', bandId, d.title).lastInsertRowid);
  patch('songs', id, d, Object.keys(d));
  if (d.chords && !d.key) fill(id, { key: guessKey(d.chords) });
  enqueue('textos', id);
  queueResearch(id);
  return id;
}
on('GET', '/api/songs/:id', 'user', (ctx) => {
  const s = row(ctx, 'songs', ctx.p.id), { auto, ...pub } = s;
  for (const k of ['structure', 'guides', 'doubts', 'sources']) pub[k] = parse(s[k], []);
  const written = parse(auto, {});
  return {
    ...pub, admin: ctx.member.role === 'admin', hears: canHear(), writes: canWrite(), links: parse(s.links, {}), lyrics_source: parse(s.lyrics_source || 'null', null), cover: Boolean(s.cover), chords_draft: Boolean(s.chords) && written.chords === mark(s.chords), chords_take: Boolean(s.chords && written.chords_take > 0) && written.chords === mark(s.chords), can_draft: !s.chords && Boolean(draftChords(s.id, { dry: true })),
    auto: Object.keys(written).filter((k) => !['lyrics', 'chords', 'chords_take'].includes(k) && String(written[k]) === String(s[k])), folder: folderLink(driveOf(s.band_id).item(`musica:${s.id}`)?.id),
    materials: all('SELECT * FROM materials WHERE song_id = ? AND hidden = 0 ORDER BY auto, id', s.id).map((m) => ({ id: m.id, kind: m.kind, title: m.title, instrument: m.instrument, url: m.url, source: m.source, note: m.note, auto: m.auto === 1, verified: Boolean(m.verified), youtube: youtubeId(m.url), file: Boolean(m.file), ext: path.extname(m.file).slice(1), mime: m.mime, analysis: parse(m.analysis || 'null', null), stems: Object.keys(parse(m.stems, {})),
      job: m.file ? get("SELECT type, status, step, progress, error FROM jobs WHERE type IN ('analisar', 'escrever', 'material') AND ref = ? ORDER BY type LIMIT 1", m.id) || null : null })),
    takes: all(`SELECT g.id, g.take, g.start, g.end, g.status, g.drive_link, g.clip != '' AS clip, (g.thumb != '' OR r.proxy || r.source != '') AS thumb, g.version, g.best, r.id AS rehearsal_id, r.date, r.title AS rehearsal, ${AVG('g')} AS avg,
      (SELECT COUNT(*) FROM comments c WHERE c.rehearsal_id = r.id AND c.at BETWEEN g.start AND g.end) AS comments FROM segments g JOIN rehearsals r ON r.id = g.rehearsal_id WHERE g.song_id = ? ORDER BY g.best DESC, r.date DESC, g.start`, s.id),
    sync_error: jobErrors('textos', s.id),
    ready: all('SELECT u.name, y.level, u.id = ? AS me FROM members b JOIN users u ON u.id = b.user_id LEFT JOIN ready y ON y.user_id = u.id AND y.song_id = ? WHERE b.band_id = ? ORDER BY me DESC, u.name COLLATE NOCASE', ctx.user.id, s.id, s.band_id).map((r) => ({ ...r, me: Boolean(r.me) })),
  };
});
on('PATCH', '/api/songs/:id', 'user', (ctx) => {
  const s = row(ctx, 'songs', ctx.p.id), d = songData(ctx.body, s);
  if (d.lyrics !== undefined && d.lyrics !== s.lyrics) Object.assign(d, { synced: '', lyrics_source: '' }); // os tempos eram da letra antiga
  if (d.chords && !s.lyrics && !d.lyrics) d.lyrics = toLyrics(d.chords);
  patch('songs', s.id, d, Object.keys(d));
  if (d.chords && !s.key && !d.key) fill(s.id, { key: guessKey(d.chords) });
  if (d.chords === '' && s.chords) patch('songs', s.id, { auto: JSON.stringify({ ...parse(s.auto, {}), chords: 'apagada' }) }, ['auto']); // apagou de propósito: não volta sozinha
  const other = (k) => d[k] !== undefined && titleKey(d[k]) !== titleKey(s[k]);
  if (other('title') || (other('artist') && s.artist)) { reset(s.id); queueResearch(s.id); } else if (other('artist')) queueResearch(s.id);
  if (['artist', 'key', 'bpm'].some((k) => d[k] !== undefined && d[k] !== s[k])) redescribe('song_id = ?', s.id);
  if (d.title !== undefined && d.title !== s.title) run("UPDATE segments SET status = 'alterado' WHERE song_id = ? AND title = '' AND status IN ('pronto', 'cortando')", s.id);
  enqueue('textos', s.id, 5000);
  return { ok: true };
});
on('POST', '/api/songs/:id/chords', 'user', (ctx) => {
  const s = row(ctx, 'songs', ctx.p.id);
  need(!s.chords, 'Esta música já tem cifra.', 409);
  need(draftChords(s.id, { force: true }), 'Para montar o rascunho é preciso ter a letra com tempos e a gravação original analisada.');
  enqueue('textos', s.id, 5000);
  return { ok: true };
});
on('POST', '/api/songs/:id/chords/ok', 'user', (ctx) => {
  const s = row(ctx, 'songs', ctx.p.id), { chords, ...auto } = parse(s.auto, {});
  run('UPDATE songs SET auto = ? WHERE id = ?', JSON.stringify(auto), s.id); // conferida: passa a ser da banda
  enqueue('textos', s.id, 5000);
  return { ok: true };
});
on('PATCH', '/api/songs/:id/ready', 'user', (ctx) => {
  const s = row(ctx, 'songs', ctx.p.id), n = ctx.body.level;
  if (n === null) { run('DELETE FROM ready WHERE song_id = ? AND user_id = ?', s.id, ctx.user.id); return { ok: true }; }
  need([0, 1, 2].includes(n), 'Escolha uma das opções.');
  run('INSERT INTO ready (song_id, user_id, level) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET level = excluded.level', s.id, ctx.user.id, n);
  return { ok: true };
});
on('DELETE', '/api/songs/:id', 'user', (ctx) => {
  const s = row(ctx, 'songs', ctx.p.id, true), mats = all("SELECT * FROM materials WHERE song_id = ? AND file != ''", s.id);
  need(!mats.some((m) => get("SELECT 1 FROM jobs WHERE status = 'rodando' AND type IN ('analisar', 'escrever', 'material') AND ref = ?", m.id)), 'Espere o processamento atual terminar.', 409);
  run("UPDATE segments SET title = ? WHERE song_id = ? AND title = ''", s.title, s.id); // os cortes continuam com nome
  cancel('pesquisar', s.id);
  run("DELETE FROM jobs WHERE type IN ('textos', 'pesquisar') AND ref = ? AND status != 'rodando'", s.id);
  run('DELETE FROM songs WHERE id = ?', s.id);
  driveOf(s.band_id).drop(['musica', 'ficha', 'letra', 'cifra', 'links'], s.id);
  mats.forEach(dropFiles);
  if (s.cover) fs.rmSync(abs(s.cover), { force: true });
  return { ok: true };
});
on('GET', '/api/songs/:id/cover', 'user', (ctx) => { const s = row(ctx, 'songs', ctx.p.id); need(s.cover, 'Sem capa.', 404); return sendFile(ctx.req, ctx.res, abs(s.cover)); });
on('POST', '/api/songs/:id/research', 'user', (ctx) => {
  const s = row(ctx, 'songs', ctx.p.id);
  need(!['na fila', 'buscando'].includes(s.research), 'A pesquisa desta música já está andando.', 409);
  queueResearch(s.id);
  return { ok: true };
});
on('POST', '/api/songs/research', 'member', ({ band }) => {
  const list = all("SELECT id FROM songs WHERE band_id = ? AND research IN ('', 'erro') AND status != 'arquivada'", band.id);
  for (const s of list) queueResearch(s.id);
  return { n: list.length };
});

/* ---------- materiais ---------- */
const kindOf = (v) => { need(Object.hasOwn(KINDS, v), 'Escolha o tipo.'); return v; };
const instOf = (v) => { need(!v || Object.hasOwn(INSTRUMENTS, v), 'Escolha o instrumento.'); return v || ''; };
function dropFiles(m) { if (m.file) { const d = path.dirname(abs(m.file)), n = path.basename(m.file); for (const f of fs.existsSync(d) ? fs.readdirSync(d) : []) if (f === n || f.startsWith(`${n}.anterior`)) fs.rmSync(path.join(d, f), { force: true }); fs.rmSync(path.join(path.dirname(abs(m.file)), `faixas-${m.id}`), { recursive: true, force: true }); } }
on('POST', '/api/songs/:id/links', 'user', (ctx) => {
  const s = row(ctx, 'songs', ctx.p.id), { body } = ctx;
  let u; try { u = new URL(text(body.url, 2000)); } catch { throw new Fail(400, 'Cole um link completo, começando com https://.'); }
  need(['http:', 'https:'].includes(u.protocol), 'Cole um link completo, começando com https://.');
  const host = u.hostname.replace(/^www\./, '');
  run('INSERT INTO materials (song_id, kind, title, instrument, url, source, note) VALUES (?, ?, ?, ?, ?, ?, ?)', s.id, kindOf(body.kind), text(body.title, 160) || host, instOf(body.instrument), u.href, host, text(body.note, 300));
  enqueue('textos', s.id, 5000);
  return { ok: true };
});
on('POST', '/api/songs/:id/files', 'user', async (ctx) => {
  const s = row(ctx, 'songs', ctx.p.id), q = Object.fromEntries(ctx.q);
  needDrive(ctx.band);
  kindOf(q.kind); instOf(q.instrument);
  const ext = path.extname(q.name || '').toLowerCase();
  need(/^\.[a-z0-9]{1,8}$/.test(ext), 'O arquivo precisa ter uma extensão, como .pdf ou .gp5.');
  const dir = path.join(DATA, 'materiais');
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, crypto.randomUUID() + ext);
  await receiveFile(ctx.req, dest, 500e6);
  const id = Number(run('INSERT INTO materials (song_id, kind, title, instrument, file, mime, note) VALUES (?, ?, ?, ?, ?, ?, ?)', s.id, q.kind, text(q.title, 160) || path.basename(q.name, path.extname(q.name)).slice(0, 120), q.instrument || '', rel(dest), (MIME[ext] || 'application/octet-stream').split(';')[0], text(q.note, 300)).lastInsertRowid);
  enqueue('material', id);
  enqueue('textos', s.id, 5000);
  if (q.kind === 'audio' && canHear() && /^audio\//.test(MIME[ext] || '')) enqueue('analisar', id);
  return { id };
}, true);
on('GET', '/api/materials/:id', 'user', (ctx) => { const m = row(ctx, 'materials', ctx.p.id); need(m.file, 'Este material é um link.', 404); return sendFile(ctx.req, ctx.res, abs(m.file), { name: cleanName(m.title) + path.extname(m.file) }); });
on('GET', '/api/materials/:id/stems/:name', 'user', (ctx) => { const f = parse(row(ctx, 'materials', ctx.p.id).stems, {})[ctx.p.name]; need(f, 'Faixa não encontrada.', 404); return sendFile(ctx.req, ctx.res, abs(f)); });
on('POST', '/api/materials/:id/analyze', 'user', (ctx) => {
  const m = row(ctx, 'materials', ctx.p.id);
  need(m.file && m.kind === 'audio', 'Só dá para analisar um arquivo de áudio.');
  need(canHear(), 'A análise de áudio não está instalada neste Band Manager.', 409);
  const again = ctx.body.write && m.stems !== '{}';
  need(!again || canWrite(), 'A escrita de tablaturas não está instalada neste Band Manager.', 409);
  enqueue(again ? 'escrever' : 'analisar', m.id);
  return { ok: true };
});
on('PATCH', '/api/materials/:id', 'user', (ctx) => {
  const m = row(ctx, 'materials', ctx.p.id), b = ctx.body, d = {};
  if (b.title !== undefined) { need(text(b.title), 'Escreva o nome.'); d.title = text(b.title, 160); }
  if (b.kind !== undefined) d.kind = kindOf(b.kind);
  if (b.instrument !== undefined) d.instrument = instOf(b.instrument);
  if (b.note !== undefined) d.note = text(b.note, 300);
  if (b.verified) d.verified = 1;
  if (m.auto && Object.keys(d).length) d.auto = 2; // alguém conferiu ou arrumou: a próxima pesquisa não mexe mais
  patch('materials', m.id, d, Object.keys(d));
  if (m.file && ((d.title ?? m.title) !== m.title || (d.kind ?? m.kind) !== m.kind)) enqueue('material', m.id);
  enqueue('textos', m.song_id, 5000);
  return { ok: true };
});
on('DELETE', '/api/materials/:id', 'user', (ctx) => {
  const m = row(ctx, 'materials', ctx.p.id);
  need(!get("SELECT 1 FROM jobs WHERE status = 'rodando' AND type IN ('analisar', 'escrever', 'material') AND ref = ?", m.id), 'Espere o processamento deste arquivo terminar.', 409);
  // O que a pesquisa achou só se esconde, para não voltar na próxima busca.
  if (m.auto) run('UPDATE materials SET hidden = 1 WHERE id = ?', m.id);
  else { run("DELETE FROM jobs WHERE type IN ('analisar', 'escrever', 'material') AND ref = ?", m.id); run('DELETE FROM materials WHERE id = ?', m.id); dropFiles(m); }
  enqueue('textos', m.song_id, 5000);
  return { ok: true };
});

/* ---------- listas de show ---------- */
on('GET', '/api/setlists', 'member', ({ band, user }) => all(`SELECT l.*, (SELECT COUNT(*) FROM setlist_items i JOIN ready y ON y.song_id = i.song_id AND y.user_id = ? AND y.level = 2 WHERE i.setlist_id = l.id) AS known, (SELECT COUNT(*) FROM setlist_items i WHERE i.setlist_id = l.id AND i.song_id IS NOT NULL) AS songs,
  (SELECT COALESCE(SUM(s.duration), 0) FROM setlist_items i JOIN songs s ON s.id = i.song_id WHERE i.setlist_id = l.id) AS duration,
  (SELECT answer FROM presence p WHERE p.setlist_id = l.id AND p.user_id = ?) AS going, (SELECT COUNT(*) FROM presence p JOIN members b ON b.user_id = p.user_id AND b.band_id = l.band_id WHERE p.setlist_id = l.id AND p.answer = 'vou') AS yes,
  (SELECT COUNT(*) FROM members b WHERE b.band_id = l.band_id) AS members FROM setlists l WHERE l.band_id = ? ORDER BY l.date = '', l.date DESC, l.id DESC`, user.id, user.id, band.id));
const listData = (b) => {
  const d = {};
  for (const [k, n] of [['name', 120], ['place', 120], ['notes', 2000]]) if (b[k] !== undefined) d[k] = text(b[k], n);
  need(d.name !== '', 'Dê um nome para a lista.');
  if (b.kind !== undefined) { need(['show', 'ensaio'].includes(b.kind), 'Escolha show ou ensaio.'); d.kind = b.kind; }
  if (b.date !== undefined) { need(b.date === '' || /^\d{4}-\d{2}-\d{2}$/.test(b.date), 'Data inválida.'); d.date = b.date; }
  return d;
};
on('POST', '/api/setlists', 'member', ({ band, body }) => {
  const d = listData(body);
  need(d.name, 'Dê um nome para a lista.');
  const id = Number(run('INSERT INTO setlists (band_id, name) VALUES (?, ?)', band.id, d.name).lastInsertRowid);
  patch('setlists', id, d, Object.keys(d));
  return { id };
});
on('GET', '/api/setlists/:id', 'user', (ctx) => {
  const l = row(ctx, 'setlists', ctx.p.id);
  return { ...l, items: all(`SELECT i.id, i.song_id, i.note, COALESCE(s.title, i.title) AS title, s.artist, s.key, s.bpm, s.tuning, s.duration, s.status, s.cover != '' AS cover, ${READY} FROM setlist_items i LEFT JOIN songs s ON s.id = i.song_id WHERE i.setlist_id = ? ORDER BY i.pos`, ctx.user.id, l.id), members: get('SELECT COUNT(*) AS n FROM members WHERE band_id = ?', l.band_id).n,
    presence: all("SELECT u.name, b.instruments, p.answer, COALESCE(p.note, '') AS note, u.id = ? AS me FROM members b JOIN users u ON u.id = b.user_id LEFT JOIN presence p ON p.user_id = u.id AND p.setlist_id = ? WHERE b.band_id = ? ORDER BY me DESC, u.name COLLATE NOCASE", ctx.user.id, l.id, l.band_id).map((p) => ({ ...p, me: Boolean(p.me) })) };
});
on('PUT', '/api/setlists/:id/presence', 'user', (ctx) => {
  const l = row(ctx, 'setlists', ctx.p.id), { answer } = ctx.body;
  if (answer === null) { run('DELETE FROM presence WHERE setlist_id = ? AND user_id = ?', l.id, ctx.user.id); return { ok: true }; }
  need(['vou', 'talvez', 'nao'].includes(answer), 'Escolha uma das opções.');
  run('INSERT INTO presence (setlist_id, user_id, answer, note) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET answer = excluded.answer, note = excluded.note', l.id, ctx.user.id, answer, text(ctx.body.note, 120));
  return { ok: true };
});
on('PATCH', '/api/setlists/:id', 'user', (ctx) => {
  const l = row(ctx, 'setlists', ctx.p.id), { body } = ctx, d = listData(body);
  if (body.items !== undefined) {
    need(Array.isArray(body.items) && body.items.length <= 200, 'Lista inválida.');
    const items = body.items.map((i) => {
      const song = i?.song_id ? get('SELECT id FROM songs WHERE id = ? AND band_id = ?', Number(i.song_id), l.band_id) : null;
      need(song || (!i?.song_id && text(i?.title)), 'Música não encontrada.', 404);
      return [song?.id ?? null, song ? '' : text(i.title, 120), text(i.note, 300)];
    });
    tx(() => {
      run('DELETE FROM setlist_items WHERE setlist_id = ?', l.id);
      items.forEach((i, n) => run('INSERT INTO setlist_items (setlist_id, song_id, title, note, pos) VALUES (?, ?, ?, ?, ?)', l.id, ...i, n));
    });
  }
  patch('setlists', l.id, d, Object.keys(d));
  return { ok: true };
});
on('DELETE', '/api/setlists/:id', 'user', (ctx) => { run('DELETE FROM setlists WHERE id = ?', row(ctx, 'setlists', ctx.p.id).id); return { ok: true }; });
