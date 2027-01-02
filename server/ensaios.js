// Ensaios, trechos (cada música tocada) e observações no vídeo.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA, all, get, run, tx, patch, parse, rehearsalDir, abs, rel } from './db.js';
import { Fail, on, need, text, sendFile, receiveFile } from './http.js';
import { row, ADMIN } from './acesso.js';
import { driveOf, folderLink } from './drive.js';
import { driveFile } from './bandas.js';
import { enqueue, suggest, envelopeFile, describe, redescribe, listen, queueResearch, baseFrom, takeLeft } from './jobs.js';
import * as acordes from './acordes.js';
import { cancel, canHear, findSong, nextTake } from './pesquisa.js';
import { VIDEO_EXT, makeStill } from './media.js';
import { release, OF_REHEARSAL } from './espaco.js';
import { addRehearsal, newVideos, goesAlone, isFull } from './vigia.js';
import { INSTRUMENTS, clock, cleanName, readFileName, hourOf, byWhen } from './nomes.js';
import { rehearsalKey, keepFolder } from './pastas.js';
import { AVG, scoresOf } from './notas.js';

const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
const exists = (f) => Boolean(f && fs.existsSync(abs(f)));
export const songOf = (id) => (id ? get('SELECT * FROM songs WHERE id = ?', id) : null);
export const needDrive = (band) => need(driveOf(band.id).ready, driveOf(band.id).connected ? 'Falta escolher a pasta da banda no Google Drive, na tela Banda.' : 'Falta conectar o Google Drive da banda, na tela Banda.', 409);

on('GET', '/api/rehearsals', 'member', ({ band }) => all(`
  SELECT r.id, r.title, r.date, r.original_name, r.hour, r.location, r.duration, r.status, r.error, COUNT(s.id) AS total, COALESCE(SUM(s.status = 'pronto'), 0) AS done,
    COALESCE(SUM(r.status = 'pronto' AND s.status IN ('sugerido', 'editado', 'alterado', 'erro') AND (s.title != '' OR s.song_id IS NOT NULL)), 0) AS waiting,
    (SELECT id FROM segments x WHERE x.rehearsal_id = r.id AND (x.thumb != '' OR r.proxy || r.source != '') ORDER BY x.thumb = '', x.start LIMIT 1) AS thumb_seg,
    (SELECT version FROM segments x WHERE x.rehearsal_id = r.id AND (x.thumb != '' OR r.proxy || r.source != '') ORDER BY x.thumb = '', x.start LIMIT 1) AS thumb_v,
    (SELECT COUNT(*) FROM comments c WHERE c.rehearsal_id = r.id) AS comments,
    (SELECT group_concat(name, '|') FROM (SELECT DISTINCT COALESCE(NULLIF(x.title, ''), g.title) AS name FROM segments x LEFT JOIN songs g ON g.id = x.song_id WHERE x.rehearsal_id = r.id AND (x.title != '' OR x.song_id IS NOT NULL) ORDER BY x.start)) AS songs
  FROM rehearsals r LEFT JOIN segments s ON s.rehearsal_id = r.id WHERE r.band_id = ? GROUP BY r.id ORDER BY r.date DESC, r.id DESC`, band.id)
  .map(({ original_name, hour, ...r }) => ({ ...r, hour: hourOf({ original_name, hour }) }))
  .sort((a, b) => (a.date === b.date ? b.hour.localeCompare(a.hour) : 0)));

on('GET', '/api/rehearsals/new', 'member', async ({ band, q }) => (await newVideos(band.id, q.has('agora'))).map((f) => ({ ...driveFile(f, band.id), alone: goesAlone(f, band), full: isFull(band.id) })));
/** Quem adiciona só escolhe o vídeo: data e nome vêm do arquivo, a menos que tenham sido ditos. */
function about(b, name, created) {
  if (b.date) need(isDate(b.date), 'Data inválida.');
  const f = readFileName(name, created);
  return [{ title: text(b.title) || f.title, date: b.date || f.date, location: b.location }, b.date || f.sure ? 0 : 3];
}
on('POST', '/api/rehearsals/drive', 'member', async ({ band, member, body }) => {
  needDrive(band);
  need(/^[\w-]{1,120}$/.test(body.drive_id || ''), 'Escolha um vídeo.');
  const d = driveOf(band.id);
  need(member.role === 'admin' || (await d.within(body.drive_id)), 'Escolha um vídeo que esteja na pasta da banda.', 403);
  const f = await d.info(body.drive_id);
  need(f.mimeType?.startsWith('video/'), 'Escolha um arquivo de vídeo.');
  const old = get('SELECT id FROM rehearsals WHERE band_id = ? AND drive_id = ?', band.id, f.id);
  need(!old, 'Este vídeo já foi adicionado.', 409);
  const [info, auto] = about(body, f.name, f.createdTime), id = addRehearsal(band, info, { drive_id: f.id, original_name: f.name, auto });
  enqueue('preparar', id);
  return { id };
});
on('POST', '/api/rehearsals/upload', 'member', async ({ req, q, band }) => {
  needDrive(band);
  const s = Object.fromEntries(q), ext = path.extname(s.name || '').toLowerCase();
  need(VIDEO_EXT.includes(ext), 'Envie um arquivo de vídeo.');
  const when = Number(s.modified), [info, auto] = about(s, s.name, when > 0 && when < 8e15 ? new Date(when).toISOString() : '');
  const tmp = path.join(DATA, `envio-${crypto.randomUUID()}${ext}`);
  await receiveFile(req, tmp, 60e9);
  const id = addRehearsal(band, info, { original_name: s.name, auto }), dest = path.join(rehearsalDir(id), 'original' + ext);
  fs.renameSync(tmp, dest);
  run('UPDATE rehearsals SET source = ? WHERE id = ?', rel(dest), id);
  enqueue('preparar', id);
  enqueue('original', id);
  return { id };
}, true);

const segOut = ({ analysis, ...s }, r) => ({ ...s, clip: Boolean(s.clip), thumb: Boolean(s.thumb), best: Boolean(s.best), guess: parse(s.guess || 'null', null), description: describe(s, r, songOf(s.song_id)) });
on('GET', '/api/rehearsals/:id', 'user', (ctx) => {
  const r = row(ctx, 'rehearsals', ctx.p.id), { source, proxy, ...pub } = r;
  const jobs = all(`SELECT j.type, j.ref, j.status, j.step, j.progress FROM jobs j WHERE j.status != 'erro' AND (${OF_REHEARSAL}) ORDER BY j.status = 'rodando' DESC, j.id`, r.id);
  return {
    ...pub, hour: hourOf(r), admin: ctx.member.role === 'admin', playable: exists(proxy) || exists(source), local: exists(source), jobs, hears: canHear(),
    asking: Boolean(get("SELECT 1 FROM requests WHERE type = 'identificar' AND ref = ?", r.id)),
    failed: all(`SELECT j.type, j.error FROM jobs j WHERE j.status = 'erro' AND j.type IN ('escutar', 'original') AND j.ref = ?`, r.id),
    folder: folderLink(driveOf(r.band_id).item(rehearsalKey(r))?.id),
    segments: all('SELECT s.*, (SELECT COUNT(*) FROM comments c WHERE c.rehearsal_id = s.rehearsal_id AND c.at BETWEEN s.start AND s.end) AS comments FROM segments s WHERE s.rehearsal_id = ? ORDER BY s.start', r.id).map((s) => segOut(s, r)),
  };
});
on('PATCH', '/api/rehearsals/:id', 'user', (ctx) => {
  const { body } = ctx, r = row(ctx, 'rehearsals', ctx.p.id), d = {};
  for (const [k, n] of [['title', 120], ['location', 120], ['lineup', 400], ['notes', 4000]]) if (body[k] !== undefined) d[k] = text(body[k], n);
  if (d.title === '') d.title = 'Ensaio';
  if (body.date !== undefined) { need(isDate(body.date), 'Data inválida.'); d.date = body.date; if (r.auto > 1) d.auto = r.auto === 2 ? 1 : 0; }
  if ((d.title ?? r.title) !== r.title || (d.date ?? r.date) !== r.date) keepFolder(r);
  patch('rehearsals', r.id, d, ['title', 'location', 'lineup', 'notes', 'date', 'auto']);
  if (['location', 'lineup'].some((k) => d[k] !== undefined && d[k] !== r[k])) redescribe('rehearsal_id = ?', r.id);
  if (d.date !== undefined && d.date !== r.date) run("UPDATE segments SET status = 'alterado' WHERE rehearsal_id = ? AND status IN ('pronto', 'cortando')", r.id);
  return { ok: true };
});
on('DELETE', '/api/rehearsals/:id', 'user', (ctx) => {
  const r = row(ctx, 'rehearsals', ctx.p.id, true);
  need(!get(`SELECT 1 FROM jobs j WHERE j.status = 'rodando' AND (${OF_REHEARSAL})`, r.id), 'Espere o processamento atual terminar.', 409);
  need(r.drive_id || !exists(r.source) || !get("SELECT 1 FROM jobs WHERE type = 'original' AND ref = ?", r.id) || ctx.q.has('mesmo'), 'O vídeo ainda não foi para o Drive.', 409);
  run(`DELETE FROM jobs WHERE id IN (SELECT j.id FROM jobs j WHERE ${OF_REHEARSAL})`, r.id);
  cancel('identificar', r.id);
  const takes = all('SELECT id FROM segments WHERE rehearsal_id = ?', r.id);
  run('DELETE FROM rehearsals WHERE id = ?', r.id);
  for (const t of takes) takeLeft(t.id, { gone: true });
  driveOf(r.band_id).drop(['ensaio'], r.id);
  fs.rmSync(rehearsalDir(r.id), { recursive: true, force: true });
  return { ok: true };
});
on('POST', '/api/rehearsals/:id/retry', 'user', (ctx) => { const r = row(ctx, 'rehearsals', ctx.p.id); run("UPDATE rehearsals SET status = 'fila', error = '' WHERE id = ?", r.id); enqueue('preparar', r.id); return { ok: true }; });
on('POST', '/api/rehearsals/:id/suggest', 'user', (ctx) => {
  const r = row(ctx, 'rehearsals', ctx.p.id);
  need(fs.existsSync(envelopeFile(r.id)), 'O áudio deste ensaio ainda não foi analisado.');
  suggest(r.id);
  if (ctx.band.auto_id) listen(r.id);
  return { ok: true };
});
on('POST', '/api/rehearsals/:id/listen', 'user', (ctx) => {
  const r = row(ctx, 'rehearsals', ctx.p.id);
  need(listen(r.id), 'O reconhecimento de músicas não está instalado neste Band Manager.', 409);
  run("UPDATE segments SET check_note = '', guess = '' WHERE rehearsal_id = ? AND song_id IS NULL AND title = ''", r.id);
  return { ok: true };
});
on('POST', '/api/rehearsals/:id/free', 'user', async (ctx) => {
  const r = row(ctx, 'rehearsals', ctx.p.id, true);
  await release(r);
  return { ok: true };
});
on('GET', '/api/rehearsals/:id/levels', 'user', (ctx) => sendFile(ctx.req, ctx.res, envelopeFile(row(ctx, 'rehearsals', ctx.p.id).id), { cache: 'no-cache' }));
on('GET', '/api/rehearsals/:id/video', 'user', (ctx) => { const r = row(ctx, 'rehearsals', ctx.p.id); need(r.proxy || r.source, 'Vídeo ainda não disponível.', 404); return sendFile(ctx.req, ctx.res, abs(exists(r.proxy) ? r.proxy : r.source)); });

/* ---------- trechos ---------- */
function segmentData(b, r) {
  const d = {};
  for (const k of ['start', 'end', 'thumb_at']) if (b[k] !== undefined) {
    if (k === 'thumb_at' && b[k] === null) { d[k] = null; continue; }
    need(Number.isFinite(b[k]), 'Tempo inválido.');
    d[k] = Math.round(Math.min(r.duration, Math.max(0, b[k])) * 1000) / 1000;
  }
  if (b.title !== undefined) d.title = text(b.title, 120);
  if (b.instruments !== undefined) d.instruments = text(b.instruments, 400);
  if (b.notes !== undefined) d.notes = text(b.notes, 2000);
  if (b.take !== undefined) { need(Number.isInteger(b.take) && b.take > 0 && b.take < 100, 'Take inválido.'); d.take = b.take; }
  if (b.song_id !== undefined) { need(b.song_id === null || get('SELECT 1 FROM songs WHERE id = ? AND band_id = ?', Number(b.song_id), r.band_id), 'Música não encontrada.', 404); d.song_id = b.song_id; }
  return d;
}
const SEG = ['start', 'end', 'thumb_at', 'title', 'instruments', 'notes', 'take', 'song_id'];
on('POST', '/api/rehearsals/:id/segments', 'user', (ctx) => {
  const r = row(ctx, 'rehearsals', ctx.p.id), d = segmentData(ctx.body, r);
  need(d.end - d.start >= 1, 'O fim precisa vir depois do início.');
  free(r.id, d.start, d.end);
  const id = Number(run("INSERT INTO segments (rehearsal_id, start, end, status) VALUES (?, ?, ?, 'editado')", r.id, d.start, d.end).lastInsertRowid);
  patch('segments', id, d, SEG);
  return { id };
});
/** Dois trechos não podem cobrir o mesmo pedaço do ensaio. */
function free(reh, start, end, id = 0) {
  const x = get(`SELECT x.start, x.end, COALESCE(NULLIF(x.title, ''), g.title, 'sem nome') AS name FROM segments x LEFT JOIN songs g ON g.id = x.song_id WHERE x.rehearsal_id = ? AND x.id != ? AND x.start < ? AND x.end > ? ORDER BY x.start LIMIT 1`, reh, id, end - 0.05, start + 0.05);
  if (x) throw new Fail(409, `Este pedaço já é de outra música (${x.name}, ${clock(x.start)} a ${clock(x.end)}).`);
}
function editSegment(s, r, body) {
  const d = segmentData(body, r);
  need((d.end ?? s.end) - (d.start ?? s.start) >= 1, 'O fim precisa vir depois do início.');
  if ((d.start ?? s.start) !== s.start || (d.end ?? s.end) !== s.end) free(r.id, d.start ?? s.start, d.end ?? s.end, s.id);
  if (d.song_id && d.song_id !== s.song_id && body.take === undefined) d.take = nextTake(s, d.song_id);
  const changed = SEG.filter((k) => d[k] !== undefined && d[k] !== s[k]);
  if (!changed.length) return;
  patch('segments', s.id, d, SEG);
  if (d.start !== undefined && d.start !== s.start) moveSync(s, s.start - d.start);
  if (d.song_id !== undefined || d.title) run("UPDATE segments SET guess = '' WHERE id = ?", s.id);
  if (d.song_id !== undefined && d.song_id !== s.song_id) { run('UPDATE segments SET best = 0 WHERE id = ?', s.id); takeLeft(s.id, { to: d.song_id }); }
  const start = d.start ?? s.start, end = d.end ?? s.end, based = acordes.baseOf({ id: s.id, song_id: d.song_id === undefined ? s.song_id : d.song_id });
  if (acordes.outgrew(s, start, end)) { run("UPDATE segments SET analysis = '' WHERE id = ?", s.id); if (based && canHear()) enqueue('acordes', s.id); } // entrou um pedaço que ninguém ouviu
  else if (based && s.analysis && Math.max(Math.abs(start - s.start), Math.abs(end - s.end)) > 1) baseFrom(s.id, true); // a base acompanha o trecho novo
  // Anotação e quem tocou só mudam a descrição: o vídeo já cortado continua valendo.
  if (s.status === 'pronto' && changed.every((k) => ['instruments', 'notes'].includes(k))) return redescribe('id = ?', s.id);
  run("UPDATE segments SET check_note = '', status = CASE WHEN status IN ('pronto', 'cortando', 'alterado') THEN 'alterado' WHEN status = 'na fila' THEN status ELSE 'editado' END WHERE id = ?", s.id);
}
/** A tablatura ligada a um take conta o tempo a partir do início dele: se o início muda, os pontos andam junto. */
function moveSync(s, by) {
  for (const m of all('SELECT id, sync FROM materials WHERE (song_id = ? OR take_id = ?) AND sync LIKE ?', s.song_id, s.id, `%"take:${s.id}"%`)) {
    const sync = parse(m.sync, {}), key = `take:${s.id}`;
    if (sync[key]) { sync[key] = sync[key].map((p) => ({ ...p, ms: Math.round(p.ms + by * 1000) })); run('UPDATE materials SET sync = ? WHERE id = ?', JSON.stringify(sync), m.id); }
  }
}
/** Duas músicas emendadas que ficaram em um trecho só. A segunda parte fica sem nome. */
on('POST', '/api/segments/:id/split', 'user', (ctx) => {
  const s = row(ctx, 'segments', ctx.p.id), at = Math.round(Number(ctx.body.at) * 1000) / 1000;
  need(at >= s.start + 1 && at <= s.end - 1, 'Escolha um ponto no meio da música.');
  return tx(() => {
    editSegment(s, get('SELECT * FROM rehearsals WHERE id = ?', s.rehearsal_id), { end: at });
    return { id: Number(run("INSERT INTO segments (rehearsal_id, start, end, status, instruments, analysis) VALUES (?, ?, ?, 'editado', ?, ?)", s.rehearsal_id, at, s.end, s.instruments, s.analysis).lastInsertRowid) };
  });
});
/** Uma música que parou no meio e virou dois trechos. Fica o primeiro, até o fim do segundo. */
on('POST', '/api/segments/:id/join', 'user', (ctx) => {
  const s = row(ctx, 'segments', ctx.p.id), n = get('SELECT * FROM segments WHERE rehearsal_id = ? AND start > ? ORDER BY start LIMIT 1', s.rehearsal_id, s.start);
  need(n, 'Não há outra música depois desta.');
  need(![s, n].some((x) => ['na fila', 'cortando'].includes(x.status)), 'Espere o corte destas músicas terminar.', 409);
  const song = !s.song_id && !s.title ? { song_id: n.song_id, title: n.title } : {}, same = !s.song_id || !n.song_id || n.song_id === s.song_id; // a nota é da música: não passa para outra
  tx(() => {
    if (same) run('INSERT OR IGNORE INTO ratings SELECT ?, user_id, score, updated FROM ratings WHERE segment_id = ?', s.id, n.id);
    if (same) acordes.join(s, n);
    run('DELETE FROM segments WHERE id = ?', n.id); takeLeft(n.id, { gone: true });
    editSegment(s, get('SELECT * FROM rehearsals WHERE id = ?', s.rehearsal_id), { ...song, end: n.end, notes: [s.notes, n.notes].filter(Boolean).join('\n') });
    if (n.best && (song.song_id || n.song_id === s.song_id)) run('UPDATE segments SET best = 1 WHERE id = ?', s.id);
  });
  for (const f of [n.clip, n.thumb]) if (f) fs.rmSync(abs(f), { force: true });
  return { ok: true };
});
on('PATCH', '/api/segments/:id', 'user', (ctx) => {
  const s = row(ctx, 'segments', ctx.p.id);
  editSegment(s, get('SELECT * FROM rehearsals WHERE id = ?', s.rehearsal_id), ctx.body);
  return { ok: true };
});
/** Uma base com os acordes deste take. Se ele ainda não foi ouvido, entra na fila. */
on('POST', '/api/segments/:id/chords', 'user', (ctx) => {
  const s = row(ctx, 'segments', ctx.p.id);
  need(s.song_id, 'Diga primeiro que música é esta.');
  needDrive(ctx.band);
  if (s.analysis) { const m = baseFrom(s.id); need(m, 'Não deu para entender os acordes deste ensaio. Tente com outro.', 409); return { base: m }; }
  need(canHear(), 'O reconhecimento de áudio não está instalado neste Band Manager.', 409);
  enqueue('acordes', s.id);
  return { listening: true };
});
/** Melhor take da música: marcar um desmarca o anterior. */
on('POST', '/api/segments/:id/best', 'user', (ctx) => {
  const s = row(ctx, 'segments', ctx.p.id);
  need(s.song_id, 'Diga primeiro que música é esta.');
  tx(() => {
    run('UPDATE segments SET best = 0 WHERE song_id = ?', s.song_id);
    if (ctx.body.best) run('UPDATE segments SET best = 1 WHERE id = ?', s.id);
  });
  enqueue('textos', s.song_id, 30_000);
  return { ok: true };
});
/** "É essa mesmo": confirma o palpite do reconhecimento. */
on('POST', '/api/segments/:id/accept', 'user', (ctx) => {
  const s = row(ctx, 'segments', ctx.p.id), g = parse(s.guess || 'null', null);
  need(g?.title, 'Não há palpite para confirmar.');
  let song = s.song_id ? songOf(s.song_id) : get('SELECT * FROM songs WHERE id = ? AND band_id = ?', g.song_id || 0, ctx.band.id) || findSong(ctx.band.id, g.title, g.artist);
  if (!song) {
    song = songOf(Number(run("INSERT INTO songs (band_id, title, artist, status) VALUES (?, ?, ?, 'ensaiando')", ctx.band.id, g.title, g.artist).lastInsertRowid));
    queueResearch(song.id); enqueue('textos', song.id);
  }
  if (!s.song_id) editSegment(s, get('SELECT * FROM rehearsals WHERE id = ?', s.rehearsal_id), { song_id: song.id });
  run("UPDATE segments SET guess = '' WHERE id = ?", s.id);
  return { id: song.id };
});
on('DELETE', '/api/segments/:id', 'user', (ctx) => {
  const s = row(ctx, 'segments', ctx.p.id);
  run("DELETE FROM jobs WHERE type IN ('cortar', 'acordes') AND ref = ? AND status != 'rodando'", s.id);
  run('DELETE FROM segments WHERE id = ?', s.id); takeLeft(s.id, { gone: true });
  for (const f of [s.clip, s.thumb]) if (f) fs.rmSync(abs(f), { force: true });
  return { ok: true };
});
on('POST', '/api/rehearsals/:id/cut', 'user', (ctx) => {
  const r = row(ctx, 'rehearsals', ctx.p.id), { ids } = ctx.body;
  needDrive(ctx.band);
  need(Array.isArray(ids) && ids.length && ids.length < 500, 'Escolha ao menos um trecho.');
  const segs = ids.map((i) => get('SELECT * FROM segments WHERE id = ? AND rehearsal_id = ?', Number(i), r.id));
  need(segs.every(Boolean), 'Trecho não encontrado.', 404);
  need(segs.every((s) => s.song_id || s.title), 'Dê nome a todas as músicas antes de cortar.');
  cut(segs);
  return { ok: true };
});
function cut(segs) {
  for (const s of segs) {
    run("UPDATE segments SET status = 'na fila', error = '', check_note = '' WHERE id = ?", s.id);
    enqueue('cortar', s.id);
  }
}
/** Um arquivo por música: corta de uma vez tudo o que já tem nome nos vídeos do dia. */
on('POST', '/api/rehearsals/cut', 'member', ({ band, body }) => {
  needDrive(band);
  need(isDate(body.date || ''), 'Data inválida.');
  const segs = all(`SELECT s.id FROM segments s JOIN rehearsals r ON r.id = s.rehearsal_id WHERE r.band_id = ? AND r.date = ? AND r.status = 'pronto'
    AND s.status IN ('sugerido', 'editado', 'alterado', 'erro') AND (s.title != '' OR s.song_id IS NOT NULL) ORDER BY r.id, s.start`, band.id, body.date);
  need(segs.length, 'Nenhuma música com nome esperando corte neste dia.', 409);
  cut(segs);
  return { count: segs.length };
});
const clipName = (s, ext) => cleanName(`${s.title || songOf(s.song_id)?.title || 'Corte'} - ${get('SELECT date FROM rehearsals WHERE id = ?', s.rehearsal_id).date}${s.take > 1 ? ` (take ${s.take})` : ''}`) + ext;
on('GET', '/api/segments/:id/clip', 'user', (ctx) => { const s = row(ctx, 'segments', ctx.p.id); need(s.clip, 'Este corte ainda não foi feito.', 404); return sendFile(ctx.req, ctx.res, abs(s.clip), { name: clipName(s, '.mp4'), forceDownload: ctx.q.has('baixar') }); });
on('GET', '/api/segments/:id/thumb', 'user', async (ctx) => { const s = row(ctx, 'segments', ctx.p.id); return sendFile(ctx.req, ctx.res, s.thumb ? abs(s.thumb) : await still(s), { name: clipName(s, '.jpg') }); });
/** Antes do corte ainda não há thumbnail: serve um quadro do vídeo, feito na primeira vez que alguém olha, um por vez. */
let drawing = Promise.resolve();
async function still(s) {
  const r = get('SELECT * FROM rehearsals WHERE id = ?', s.rehearsal_id), at = Math.round((s.start + Math.min(20, (s.end - s.start) / 3)) * 10) / 10, dir = rehearsalDir(r.id), file = path.join(dir, `quadro-${s.id}-${at}.jpg`);
  const src = [r.proxy, r.source].find(exists);
  need(src, 'Sem thumbnail.', 404);
  const make = async () => {
    if (fs.existsSync(file)) return;
    for (const f of fs.readdirSync(dir)) if (f.startsWith(`quadro-${s.id}-`)) fs.rmSync(path.join(dir, f), { force: true });
    await makeStill(abs(src), at, `${file}.part.jpg`); fs.renameSync(`${file}.part.jpg`, file);
  };
  await (drawing = drawing.catch(() => {}).then(make));
  return file;
}

/** Tela de assistir: o take, a música e os vizinhos. */
on('GET', '/api/segments/:id', 'user', (ctx) => {
  const s = row(ctx, 'segments', ctx.p.id), r = get('SELECT * FROM rehearsals WHERE id = ?', s.rehearsal_id), song = songOf(s.song_id);
  const near = (op, dir) => get(`SELECT x.id, COALESCE(NULLIF(x.title, ''), g.title, 'Sem nome') AS title FROM segments x LEFT JOIN songs g ON g.id = x.song_id WHERE x.rehearsal_id = ? AND x.start ${op} ? ORDER BY x.start ${dir} LIMIT 1`, r.id, s.start) || null;
  // O corte pronto tem os tempos de quando foi feito; sem ele, toca direto do ensaio.
  const clip = exists(s.clip) && s.cut_start !== null;
  return {
    ...segOut(s, r), band_id: r.band_id, admin: ctx.member.role === 'admin', name: s.title || song?.title || '', artist: song?.artist || '', date: r.date, rehearsal: r.title, location: r.location,
    play: clip ? { url: `/api/segments/${s.id}/clip?v=${s.version}`, offset: s.cut_start, from: s.cut_start, to: s.cut_end } : exists(r.proxy) || exists(r.source) ? { url: `/api/rehearsals/${r.id}/video`, offset: 0, from: s.start, to: s.end } : null,
    sound: acordes.heard(s, song), base: acordes.baseOf(s), hears: canHear(), listening: Boolean(get("SELECT 1 FROM jobs WHERE type = 'acordes' AND ref = ? AND status IN ('fila', 'rodando')", s.id)),
    prev: near('<', 'DESC'), next: near('>', 'ASC'), ...scoresOf(s.id, r.band_id, ctx.user.id), hour: hourOf(r),
    takes: song ? all(`SELECT x.id, x.take, x.best, q.date, q.original_name, q.hour, ${AVG('x')} AS avg FROM segments x JOIN rehearsals q ON q.id = x.rehearsal_id WHERE x.song_id = ? AND x.id != ? ORDER BY x.best DESC, q.date DESC, x.start LIMIT 60`, song.id, s.id).map(({ original_name, hour, ...t }) => ({ ...t, hour: hourOf({ original_name, hour }) })).sort((a, b) => b.best - a.best || byWhen(b, a)) : [],
  };
});

/* ---------- observações ---------- */
const COMMENT = `SELECT c.*, s.id AS seg_id, s.start AS seg_start, s.take, COALESCE(NULLIF(s.title, ''), g.title, '') AS song, r.date, r.title AS rehearsal, r.band_id, p.user_id AS to_user
  FROM comments c LEFT JOIN comments p ON p.id = c.parent JOIN rehearsals r ON r.id = c.rehearsal_id LEFT JOIN segments s ON s.id = (SELECT x.id FROM segments x WHERE x.rehearsal_id = c.rehearsal_id AND c.at BETWEEN x.start AND x.end ORDER BY x.start DESC LIMIT 1) LEFT JOIN songs g ON g.id = s.song_id`;
const out = (list, user) => list.map(({ user_id, to_user, edited, done, band_id, ...c }) => ({ ...c, mine: user_id === user.id, to_me: to_user === user.id, edited: Boolean(edited), done: Boolean(done) }));
const refreshSong = (c) => { for (const s of all('SELECT DISTINCT song_id FROM segments WHERE rehearsal_id = ? AND song_id IS NOT NULL AND ? BETWEEN start AND end', c.rehearsal_id, c.at)) enqueue('textos', s.song_id, 60_000); };
const instrument = (v) => { need(!v || Object.hasOwn(INSTRUMENTS, v), 'Instrumento inválido.'); return v || ''; };

on('GET', '/api/rehearsals/:id/comments', 'user', (ctx) => out(all(`${COMMENT} WHERE c.rehearsal_id = ? ORDER BY c.at, c.id`, row(ctx, 'rehearsals', ctx.p.id).id), ctx.user));
on('GET', '/api/songs/:id/comments', 'user', (ctx) => out(all(`${COMMENT} WHERE s.song_id = ? ORDER BY r.date DESC, c.at, c.id`, row(ctx, 'songs', ctx.p.id).id), ctx.user));
on('GET', '/api/comments', 'member', ({ band, user, member }) => ({ seen: member.seen, list: out(all(`${COMMENT} WHERE r.band_id = ? ORDER BY c.id DESC LIMIT 60`, band.id), user) }));
on('POST', '/api/rehearsals/:id/comments', 'user', (ctx) => {
  const r = row(ctx, 'rehearsals', ctx.p.id), t = text(ctx.body.text, 2000), up = ctx.body.parent ? get('SELECT * FROM comments WHERE id = ? AND rehearsal_id = ?', Number(ctx.body.parent), r.id) : null, at = up ? up.at : Number(ctx.body.at);
  need(!ctx.body.parent || up, 'A observação que você respondeu foi apagada.', 404);
  need(t, 'Escreva a observação.');
  need(Number.isFinite(at) && at >= 0 && at <= r.duration + 1, 'Tempo inválido.');
  const id = Number(run('INSERT INTO comments (rehearsal_id, user_id, author, at, instrument, text, parent) VALUES (?, ?, ?, ?, ?, ?, ?)', r.id, ctx.user.id, ctx.user.name, Math.round(at * 100) / 100, up ? up.instrument : instrument(ctx.body.instrument), t, up ? up.parent || up.id : null).lastInsertRowid);
  refreshSong({ rehearsal_id: r.id, at });
  return { id };
});
on('PATCH', '/api/comments/:id', 'user', (ctx) => {
  const c = row(ctx, 'comments', ctx.p.id), { body } = ctx;
  if (body.text !== undefined || body.instrument !== undefined || body.at !== undefined) {
    need(c.user_id === ctx.user.id, 'Só quem escreveu pode mudar a observação.', 403);
    const t = body.text === undefined ? c.text : text(body.text, 2000);
    need(t, 'Escreva a observação.');
    if (body.at !== undefined) {
      need(!c.parent && Number.isFinite(body.at) && body.at >= 0 && body.at <= get('SELECT duration FROM rehearsals WHERE id = ?', c.rehearsal_id).duration + 1, 'Tempo inválido.');
      refreshSong(c); // a música de onde ela saiu também muda
      run('UPDATE comments SET at = ? WHERE id = ? OR parent = ?', Math.round(body.at * 100) / 100, c.id, c.id);
      c.at = body.at;
    }
    run('UPDATE comments SET text = ?, instrument = ?, edited = 1 WHERE id = ?', t, body.instrument === undefined ? c.instrument : instrument(body.instrument), c.id);
  }
  if (body.done !== undefined) run('UPDATE comments SET done = ? WHERE id = ?', body.done ? 1 : 0, c.id);
  refreshSong(c);
  return { ok: true };
});
on('DELETE', '/api/comments/:id', 'user', (ctx) => {
  const c = row(ctx, 'comments', ctx.p.id);
  need(c.user_id === ctx.user.id || ctx.member.role === 'admin', ADMIN, 403);
  run('DELETE FROM comments WHERE id = ?', c.id);
  refreshSong(c);
  return { ok: true };
});
