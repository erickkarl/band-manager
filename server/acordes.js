// O que o app ouve em um take da banda: acordes, batidas e andamento. Com isso a música ganha uma base que toca junto
// com o vídeo do ensaio, e uma cifra de rascunho quando ainda não tem nenhuma.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA, all, get, run, parse, abs, rel } from './db.js';
import { AVG } from './notas.js';
import { brDate } from './nomes.js';
import { mark } from './pesquisa.js';
import { texToGp } from './tablatura.js';
import { compassos, sequencia, cifraDoTake, andamento, mesmoPulso, limpar, perBar } from './compassos.js';
import { montarBase } from '../public/tab-base.js';

export const TAKE = 'Tirada do ensaio';
const MIN = 45, round = (n) => Math.round(n * 1000) / 1000; // segundos; menos que isso não é a música
const key = (id) => `take:${id}`, slow = (time) => (time === '6/8' ? 3 : 1); // em 6/8 o músico conta a semínima pontuada, não a colcheia
const pulse = (a) => { const t = andamento(a.beats), k = slow(a.time), by = (n) => n && Math.round(n / k * 10) / 10; return t && { bpm: by(t.bpm), start: by(t.start), end: by(t.end) }; };
/** Guarda com o tempo do ensaio, não do take: mudar o começo do corte não estraga nada. */
export function keep(seg, a) {
  const at = (t) => round(Number(t) + seg.start), ok = (l) => (Array.isArray(l) ? l : []).map(Number).filter(Number.isFinite).slice(0, 8000).map(at);
  const chords = (Array.isArray(a.chords) ? a.chords : []).slice(0, 4000).filter((c) => Number.isFinite(c?.start) && Number.isFinite(c?.end)).map((c) => ({ start: at(c.start), end: at(c.end), chord: String(c.chord || '').slice(0, 20) }));
  run('UPDATE segments SET analysis = ? WHERE id = ?', JSON.stringify({ from: seg.start, to: seg.end, bpm: a.bpm / slow(a.time) || null, key: a.key || '', time: a.time || '', sure: a.confidence || {}, beats: ok(a.beats), downbeats: ok(a.downbeats), chords }), seg.id);
}
const within = (a, s) => ({ ...a, beats: (a.beats || []).filter((t) => t >= s.start && t <= s.end), downbeats: (a.downbeats || []).filter((t) => t >= s.start && t <= s.end), chords: (a.chords || []).filter((c) => c.end > s.start && c.start < s.end) });
/** Dá para confiar o bastante para mostrar? */
const good = (a) => Boolean(a?.chords?.length) && (a.sure?.chords ?? 1) >= 0.5 && a.beats?.length >= 32;
const read = (s) => { const a = parse(s.analysis || 'null', null); return a && within(a, s); };

/** O que a tela do vídeo mostra. */
export function heard(s, song) {
  const a = read(s); if (!a) return null;
  const t = pulse(a), sure = good(a);
  return { bpm: (a.sure?.bpm ?? 1) >= 0.5 && t ? t : null, ref: t && song ? mesmoPulso(song.bpm, t.bpm) : null, key: sure && (a.sure?.key ?? 1) >= 0.5 ? a.key : '', chords: sure ? limpar(a.chords).map((c) => ({ start: c.start, chord: c.chord })) : [] };
}
/** O trecho passou a ter um pedaço que ninguém ouviu? */
export const outgrew = (s, start, end) => { const a = parse(s.analysis || 'null', null); return Boolean(a) && (start < (a.from ?? s.start) - 2 || end > (a.to ?? s.end) + 2); };
export const baseOf = (s) => (s.song_id && get("SELECT id FROM materials WHERE take_id = ? AND song_id = ? AND hidden = 0 AND file != '' ORDER BY id DESC", s.id, s.song_id)?.id) || null;
/** Alguém já pôs a mão nesta base: corrigiu, conferiu, acertou a sincronia ou deixou recado. Daí em diante ela é da banda. */
const touched = (m) => m.auto !== 1 || Boolean(m.by_hand) || Object.keys(parse(m.sync, {})).some((k) => k !== key(m.take_id)) || Boolean(get('SELECT 1 FROM bar_notes WHERE material_id = ?', m.id));
/** A base deste take é só do app, e está à vista: pode ser refeita sem perguntar. */
export const ours = (id) => { const m = get('SELECT m.* FROM materials m JOIN segments g ON g.id = m.take_id AND g.song_id = m.song_id WHERE m.take_id = ? AND m.hidden = 0 ORDER BY m.id DESC', id); return Boolean(m && !touched(m)); };

const shelf = () => { const d = path.join(DATA, 'materiais'); fs.mkdirSync(d, { recursive: true }); return d; };
/** Os compassos ouvidos no take, sem o silêncio das pontas. `null` quando não dá para confiar. */
function barsOf(s, song) {
  const a = read(s); if (!good(a)) return null;
  const time = a.time || (/\/\s*4\s*$/.test(song.time) ? song.time : ''), mute = (b) => b.chords.every((c) => !c), bars = compassos({ ...a, time });
  while (bars.length && mute(bars[0])) bars.shift(); while (bars.length && mute(bars.at(-1))) bars.pop();
  return bars.length < 8 ? null : { a, bars, n: perBar(time) };
}
const dateOf = (s) => brDate(get('SELECT date FROM rehearsals WHERE id = ?', s.rehearsal_id).date);
/** A cifra só entra onde não há nenhuma. A da gravação original, com a letra, toma o lugar dela se vier depois; a que a banda apagou não volta. */
function draft(s, song, bars) {
  const auto = parse(song.auto, {}), mine = song.chords && auto.chords === mark(song.chords) && auto.chords_take;
  if ((song.chords && !mine) || auto.chords === 'apagada' || auto.chords_take === 'apagada') return false;
  const text = cifraDoTake(bars, `Como a banda tocou em ${dateOf(s)}`); if (!text || text === song.chords) return false;
  run('UPDATE songs SET chords = ?, auto = ? WHERE id = ?', text, JSON.stringify({ ...auto, chords: mark(text), chords_take: s.id }), song.id);
  return true;
}
/** A música ficou sem cifra porque um take saiu dela, mas ainda tem a base de outro: a cifra passa a ser a dele. */
export function redraft(songId) {
  const song = get("SELECT * FROM songs WHERE id = ? AND chords = ''", songId); if (!song) return false;
  return all("SELECT g.* FROM materials m JOIN segments g ON g.id = m.take_id AND g.song_id = m.song_id WHERE m.song_id = ? AND m.hidden = 0 AND g.analysis != '' ORDER BY m.id DESC", songId).some((s) => { const x = barsOf(s, song); return x && draft(s, song, x.bars); });
}
/** Cria (ou refaz) a base da música com os acordes deste take, já sincronizada com o vídeo. Devolve o id do material, ou null. */
export function makeBase(id) {
  const s = get('SELECT * FROM segments WHERE id = ?', id), song = s?.song_id && get('SELECT * FROM songs WHERE id = ?', s.song_id);
  if (!song) return null;
  const was = get('SELECT * FROM materials WHERE take_id = ? AND song_id = ? ORDER BY hidden, id DESC', s.id, song.id), kept = was && touched(was), stay = () => { if (!kept) return null; run('UPDATE materials SET hidden = 0 WHERE id = ?', was.id); return was.id; };
  const x = barsOf(s, song); if (!x) return stay();
  const { a, bars, n } = x, date = dateOf(s);
  if (kept) { draft(s, song, bars); return stay(); }
  const made = montarBase({ titulo: song.title, bpm: pulse(a)?.bpm || a.bpm, tom: a.key || song.key, compasso: n === 6 ? '6/8' : `${n}/4`, estrutura: [{ parte: '', acordes: `${sequencia(bars)} |` }], afinacao: song.tuning }, { instrumento: 'banda', estilo: 'rock' });
  const gp = made && made.compassos === Math.min(400, bars.length) && texToGp(made.tex, { title: song.title, artist: song.artist, subtitle: `Acordes ouvidos no ensaio de ${date}` });
  if (!gp) return null;
  const file = path.join(shelf(), `${crypto.randomUUID()}.gp`), sync = JSON.stringify({ [key(s.id)]: bars.slice(0, 400).map((b, bar) => ({ bar, occ: 0, pos: 0, ms: Math.round((b.at - s.start) * 1000) })) });
  const note = `O app ouviu os acordes no ensaio de ${date} e montou uma base simples. Não é a tablatura de cada instrumento: o ritmo é um padrão e algum acorde pode estar errado.`;
  fs.writeFileSync(file, gp); let mat = was?.id;
  if (was) { run('UPDATE materials SET file = ?, sync = ?, note = ?, hidden = 0 WHERE id = ?', rel(file), sync, note, was.id); if (was.file) fs.rmSync(abs(was.file), { force: true }); }
  else mat = Number(run("INSERT INTO materials (song_id, kind, title, instrument, file, mime, source, note, auto, verified, sync, take_id) VALUES (?, 'tablatura', ?, '', ?, 'application/octet-stream', ?, ?, 1, 0, ?, ?)", song.id, `Acordes do ensaio de ${date}`, rel(file), TAKE, note, sync, s.id).lastInsertRowid);
  draft(s, song, bars);
  return mat;
}
/**
 * O take saiu da música: foi para outra (`to`), ficou sem nome ou foi apagado (`gone`). O que o app tirou dele sai junto; a base em que alguém
 * mexeu nunca se perde: vai com o take para a música nova e, enquanto ele não tem nome (ou se foi apagado), fica onde está.
 * -> { songs: as músicas que mudaram, moved: as bases que trocaram de música }
 */
export function leave(id, { to = null, gone = false } = {}) {
  const songs = new Set(), moved = [];
  for (const m of all('SELECT * FROM materials WHERE take_id = ?', id)) {
    if (m.song_id === to) continue;
    if (m.hidden === 1) { if (gone) run('UPDATE materials SET take_id = NULL WHERE id = ?', m.id); continue; } // a banda já tinha tirado esta
    const human = touched(m), sync = parse(m.sync, {}); if (human && !to && !gone) continue;
    songs.add(m.song_id);
    if (to && (human || !get('SELECT 1 FROM materials WHERE song_id = ? AND source = ?', to, TAKE))) {
      run('UPDATE materials SET song_id = ? WHERE id = ?', to, m.id); // a sincronia com outras gravações continua guardada: volta a valer se a base voltar
      songs.add(to); moved.push(m.id);
    } else if (human && gone) { delete sync[key(id)]; run('UPDATE materials SET take_id = NULL, sync = ? WHERE id = ?', JSON.stringify(sync), m.id); }
    else { run("DELETE FROM jobs WHERE type = 'material' AND ref = ? AND status != 'rodando'", m.id); run('DELETE FROM materials WHERE id = ?', m.id); if (m.file) fs.rmSync(abs(m.file), { force: true }); }
  }
  for (const s of all("SELECT id, chords, auto FROM songs WHERE json_extract(NULLIF(auto, ''), '$.chords_take') = ?", id)) {
    const { chords, chords_take, ...auto } = parse(s.auto, {});
    if (s.id !== to && s.chords && chords === mark(s.chords)) { run("UPDATE songs SET chords = '', auto = ? WHERE id = ?", JSON.stringify(auto), s.id); songs.add(s.id); }
  }
  return { songs: [...songs], moved };
}
/** Bases de um take que tinha ficado sem nome e agora é de outra música. */
export const named = () => all('SELECT DISTINCT g.id, g.song_id FROM materials m JOIN segments g ON g.id = m.take_id WHERE m.hidden = 0 AND m.song_id != g.song_id');
/** Dois trechos viraram um: o que alguém acertou com o segundo passa a valer para o primeiro, no tempo dele. */
export function join(s, n) {
  for (const m of all('SELECT * FROM materials WHERE sync LIKE ?', `%"${key(n.id)}"%`)) {
    const sync = parse(m.sync, {}), from = sync[key(n.id)];
    if (!from || (m.take_id === n.id && !touched(m))) continue;
    delete sync[key(n.id)]; sync[key(s.id)] ||= from.map((p) => ({ ...p, ms: Math.round(p.ms + (n.start - s.start) * 1000) }));
    run('UPDATE materials SET sync = ?, by_hand = 1, take_id = CASE WHEN take_id = ? THEN ? ELSE take_id END WHERE id = ?', JSON.stringify(sync), n.id, s.id, m.id);
  }
}

const LOCAL = "(r.proxy != '' OR r.source != '')";
/** O próximo take que vale ouvir. Primeiro as músicas sem base; `calm`, com a fila parada, também os outros, para saber o andamento de cada um. `skip`: os que falharam há pouco. */
export function nextToHear(calm, skip = []) {
  const TRIED = `g.id NOT IN (${skip.map(Number).join()}) AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.type = 'acordes' AND j.ref = g.id AND j.status != 'erro')`;
  const one = get(`SELECT g.id, g.analysis != '' AS known FROM segments g JOIN rehearsals r ON r.id = g.rehearsal_id JOIN songs s ON s.id = g.song_id
    WHERE g.end - g.start >= ${MIN} AND s.status != 'arquivada' AND ${LOCAL} AND ${TRIED} AND json_extract(NULLIF(g.analysis, ''), '$.useless') IS NOT (g.start || ' ' || g.end) AND NOT EXISTS (SELECT 1 FROM materials m WHERE m.song_id = s.id AND m.source = ?)
    ORDER BY g.best DESC, ${AVG('g')} DESC NULLS LAST, CASE WHEN s.duration > 0 THEN ABS(g.end - g.start - s.duration) ELSE 0 END, r.date DESC LIMIT 1`, TAKE);
  if (one || !calm) return one || null;
  return get(`SELECT g.id, 0 AS known FROM segments g JOIN rehearsals r ON r.id = g.rehearsal_id WHERE g.song_id IS NOT NULL AND g.analysis = '' AND g.end - g.start >= ${MIN} AND ${LOCAL} AND ${TRIED} ORDER BY r.date DESC, g.id DESC LIMIT 1`) || null;
}
/** Deste pedaço não saem acordes que prestem: da próxima vez, tenta outro take da música. Se o trecho mudar, vale olhar de novo. */
export const useless = (id) => run("UPDATE segments SET analysis = json_set(analysis, '$.useless', start || ' ' || end) WHERE id = ? AND analysis != ''", id);
