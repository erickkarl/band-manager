// Tablaturas do visualizador: criar a partir de texto, trocar por uma versão corrigida, sincronizar com o áudio e deixar recados em um compasso.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA, all, get, run, parse, abs, rel } from './db.js';
import { Fail, on, need, text, receiveFile } from './http.js';
import { row, ADMIN } from './acesso.js';
import { enqueue } from './jobs.js';
import { needDrive } from './ensaios.js';
import { AVG } from './notas.js';
import { INSTRUMENTS, PLAYS, hourOf } from './nomes.js';
import { texToGp } from './tablatura.js';

const ORIGIN = { texto: ['Colada pela banda', ''], base: ['Base gerada', 'Feita com os acordes, a estrutura e o BPM da música. Não é a tablatura da gravação.'], editor: ['Escrita no app', ''] };
const shelf = () => { const d = path.join(DATA, 'materiais'); fs.mkdirSync(d, { recursive: true }); return d; };
on('POST', '/api/songs/:id/tab', 'user', (ctx) => {
  const s = row(ctx, 'songs', ctx.p.id), { body } = ctx, from = ORIGIN[body.origin], tex = String(body.tex || '');
  needDrive(ctx.band);
  need(from, 'Origem inválida.');
  need(tex.trim() && tex.length < 1e6, 'A tablatura está vazia ou é grande demais.');
  need(!body.instrument || Object.hasOwn(INSTRUMENTS, body.instrument), 'Escolha o instrumento.');
  let gp; try { gp = texToGp(tex, { title: s.title, artist: s.artist, subtitle: from[0] }); } catch { throw new Fail(400, 'Não deu para entender esta tablatura.'); }
  need(gp, 'Não há nenhuma nota nesta tablatura.');
  const file = path.join(shelf(), `${crypto.randomUUID()}.gp`);
  fs.writeFileSync(file, gp);
  const id = Number(run("INSERT INTO materials (song_id, kind, title, instrument, file, mime, source, note) VALUES (?, 'tablatura', ?, ?, ?, 'application/octet-stream', ?, ?)", s.id, text(body.title, 160) || s.title, body.instrument || '', rel(file), from[0], text(body.note, 300) || from[1]).lastInsertRowid);
  enqueue('material', id); enqueue('textos', s.id, 5000);
  return { id };
});
/** Versão corrigida no editor. A anterior fica guardada ao lado, com o que se sabia dela (automática? conferida? sincronia), para desfazer. */
on('POST', '/api/materials/:id/file', 'user', async (ctx) => {
  const m = row(ctx, 'materials', ctx.p.id);
  need(m.file && PLAYS.test(m.file), 'Só dá para corrigir uma tablatura ou partitura aberta no app.');
  const dest = path.join(shelf(), `${crypto.randomUUID()}.gp`);
  await receiveFile(ctx.req, dest, 20e6);
  const now = get('SELECT * FROM materials WHERE id = ?', m.id);
  if (!now) { fs.rmSync(dest, { force: true }); throw new Fail(404, 'Material não encontrado.'); }
  const old = abs(now.file), back = `${dest}.anterior${path.extname(old)}`;
  for (const f of fs.readdirSync(path.dirname(old))) if (f.startsWith(`${path.basename(old)}.anterior`)) fs.rmSync(path.join(path.dirname(old), f), { force: true });
  if (fs.existsSync(old)) fs.renameSync(old, back);
  run('UPDATE materials SET file = ?, auto = CASE WHEN auto = 1 THEN 2 ELSE auto END, verified = 1, before = ? WHERE id = ?', rel(dest), JSON.stringify({ auto: now.auto, verified: now.verified, sync: now.sync, bars: Object.fromEntries(all('SELECT id, bar FROM bar_notes WHERE material_id = ?', m.id).map((n) => [n.id, n.bar])) }), m.id);
  enqueue('material', m.id); enqueue('textos', m.song_id, 5000);
  return { ok: true };
}, true);
const previous = (m) => { const d = path.dirname(abs(m.file)), n = fs.existsSync(d) && fs.readdirSync(d).find((f) => f.startsWith(`${path.basename(m.file)}.anterior`)); return n ? path.join(d, n) : null; };
on('POST', '/api/materials/:id/undo', 'user', (ctx) => {
  const m = row(ctx, 'materials', ctx.p.id), old = m.file && previous(m);
  need(old, 'Não há versão anterior guardada.', 409);
  const dest = path.join(shelf(), crypto.randomUUID() + path.extname(old));
  fs.renameSync(old, dest); fs.rmSync(abs(m.file), { force: true });
  const was = { ...m, ...parse(m.before, {}) };
  run("UPDATE materials SET file = ?, auto = ?, verified = ?, sync = ?, before = '' WHERE id = ?", rel(dest), was.auto, was.verified, was.sync, m.id);
  for (const [n, bar] of Object.entries(was.bars || {})) run('UPDATE bar_notes SET bar = ? WHERE id = ? AND material_id = ?', bar, Number(n), m.id);
  enqueue('material', m.id); enqueue('textos', m.song_id, 5000);
  return { ok: true };
});

on('GET', '/api/materials/:id/info', 'user', (ctx) => {
  const m = row(ctx, 'materials', ctx.p.id), s = get('SELECT id, title, artist, bpm, key, time, tuning, duration, structure, chords FROM songs WHERE id = ?', m.song_id);
  return {
    id: m.id, title: m.title, kind: m.kind, instrument: m.instrument, note: m.note, source: m.source, auto: m.auto === 1, verified: Boolean(m.verified), ext: path.extname(m.file).slice(1), undo: Boolean(m.file && previous(m)),
    song: { ...s, structure: parse(s.structure, []) }, band: ctx.member.band_id, user: ctx.user.name, admin: ctx.member.role === 'admin', mine: ctx.member.instruments.split(',').filter(Boolean), sync: parse(m.sync, {}), take: m.take_id,
    tabs: all("SELECT id, title, instrument, source, file FROM materials WHERE song_id = ? AND hidden = 0 AND file != '' ORDER BY auto, id", s.id).filter((x) => PLAYS.test(x.file)).map(({ file, ...x }) => x),
    audios: all("SELECT id, title, analysis, stems FROM materials WHERE song_id = ? AND hidden = 0 AND file != '' AND kind = 'audio' ORDER BY id", s.id).map((x) => { const a = parse(x.analysis || 'null', null); return { id: x.id, title: x.title, bpm: a?.bpm || null, beats: a?.beats?.length || 0, stems: Object.keys(parse(x.stems, {})) }; }),
    takes: all(`SELECT g.id, g.take, g.best, g.start, g.end, r.date, r.original_name, r.hour, ${AVG('g')} AS avg FROM segments g JOIN rehearsals r ON r.id = g.rehearsal_id WHERE g.song_id = ? ORDER BY instr(?, '"take:' || g.id || '"') > 0 DESC, g.best DESC, avg DESC NULLS LAST, r.date DESC LIMIT 20`, s.id, m.sync).map(({ original_name, hour, ...t }) => ({ ...t, best: Boolean(t.best), hour: hourOf({ original_name, hour }) })),
    notes: notesOf(m.id, ctx.user),
  };
});
/** Os tempos (em segundos) que a análise achou no áudio. */
on('GET', '/api/materials/:id/beats', 'user', (ctx) => { const a = parse(row(ctx, 'materials', ctx.p.id).analysis || 'null', null); return { bpm: a?.bpm || null, beats: a?.beats || [] }; });
/** Pontos que ligam um compasso da tablatura a um instante de um áudio ("audio:12") ou de um take ("take:34"). Lista vazia apaga. */
on('PUT', '/api/materials/:id/sync', 'user', (ctx) => {
  const m = row(ctx, 'materials', ctx.p.id), { key, points } = ctx.body, [, kind, id] = /^(audio|take):(\d+)$/.exec(key || '') || [];
  need(kind && Array.isArray(points) && points.length <= 2000, 'Sincronia inválida.');
  need(kind === 'audio' ? get("SELECT 1 FROM materials WHERE id = ? AND song_id = ? AND kind = 'audio'", Number(id), m.song_id) : get('SELECT 1 FROM segments WHERE id = ? AND song_id = ?', Number(id), m.song_id), 'Este áudio não é desta música.', 404);
  const clean = points.map((p) => ({ bar: p?.bar, occ: p?.occ || 0, pos: p?.pos || 0, ms: p?.ms }));
  need(clean.every((p) => Number.isInteger(p.bar) && p.bar >= 0 && p.bar < 5000 && Number.isInteger(p.occ) && p.occ >= 0 && p.occ < 100 && Number.isFinite(p.pos) && p.pos >= 0 && p.pos <= 1 && Number.isFinite(p.ms) && Math.abs(p.ms) < 36e5), 'Sincronia inválida.');
  const all_ = parse(m.sync, {});
  if (clean.length) all_[key] = clean.map((p) => ({ ...p, ms: Math.round(p.ms) })); else delete all_[key];
  run('UPDATE materials SET sync = ?, by_hand = 1 WHERE id = ?', JSON.stringify(all_), m.id);
  return { ok: true };
});

/* ---------- recados presos a um compasso ---------- */
const notesOf = (id, user) => all('SELECT id, user_id, author, bar, text, created FROM bar_notes WHERE material_id = ? ORDER BY bar, id', id).map(({ user_id, ...n }) => ({ ...n, mine: user_id === user.id }));
on('GET', '/api/materials/:id/notes', 'user', (ctx) => notesOf(row(ctx, 'materials', ctx.p.id).id, ctx.user));
on('POST', '/api/materials/:id/notes', 'user', (ctx) => {
  const m = row(ctx, 'materials', ctx.p.id), t = text(ctx.body.text, 500), { bar } = ctx.body;
  need(t, 'Escreva o recado.');
  need(Number.isInteger(bar) && bar >= 0 && bar < 5000, 'Compasso inválido.');
  return { id: Number(run('INSERT INTO bar_notes (material_id, user_id, author, bar, text) VALUES (?, ?, ?, ?, ?)', m.id, ctx.user.id, ctx.user.name, bar, t).lastInsertRowid) };
});
/** O editor inseriu ou removeu compassos: `bars[antigo] = novo`, e cada recado acompanha o compasso dele. */
on('PUT', '/api/materials/:id/notes', 'user', (ctx) => {
  const m = row(ctx, 'materials', ctx.p.id), { bars } = ctx.body;
  need(Array.isArray(bars) && bars.length <= 5000 && bars.every((b) => Number.isInteger(b) && b >= 0 && b < 5000), 'Compasso inválido.');
  for (const n of all('SELECT id, bar FROM bar_notes WHERE material_id = ?', m.id)) if (bars[n.bar] !== undefined && bars[n.bar] !== n.bar) run('UPDATE bar_notes SET bar = ? WHERE id = ?', bars[n.bar], n.id);
  return { ok: true };
});
on('DELETE', '/api/bar-notes/:id', 'user', (ctx) => {
  const n = row(ctx, 'bar_notes', ctx.p.id);
  need(n.user_id === ctx.user.id || ctx.member.role === 'admin', ADMIN, 403);
  run('DELETE FROM bar_notes WHERE id = ?', n.id);
  return { ok: true };
});
