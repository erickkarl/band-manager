// Descobrir que música foi tocada e montar a ficha dela.
// 1. Fontes abertas, na hora (musica.js). 2. O que pede julgamento vai para uma fila de arquivos que o
// Pesquisador (pasta pesquisador/) responde. A resposta é tratada como dado de fora: tudo é conferido aqui.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { DATA, all, get, run, patch, parse } from './db.js';
import { INSTRUMENTS, KINDS, titleKey, plain } from './nomes.js';
import { FFMPEG } from './media.js';
import { draftSheet, progression } from '../public/cifra.js';

const QUEUE = path.resolve(process.env.BM_QUEUE || path.join(DATA, 'fila'));
const dir = (n) => { const d = path.join(QUEUE, n); fs.mkdirSync(d, { recursive: true }); return d; };
export const load = async (env, file) => { const f = process.env[env] || path.join(import.meta.dirname, '..', file); return fs.existsSync(f) ? import(pathToFileURL(path.resolve(f)).href).catch((e) => { console.error(`[${file}]`, e.message); return null; }) : null; };
process.env.BM_FFMPEG ||= FFMPEG;
export const ouvir = await load('BM_OUVIR', 'ouvir/ouvir.js');
const mod = await load('BM_MUSICA', 'musica/musica.js');
export const musica = mod?.criar ? mod.criar() : null;
export const canWrite = () => Boolean(ouvir?.escrever && canHear());
export const canHear = () => Boolean(ouvir?.disponivel?.());

/* ---------- dados de fora ---------- */
const str = (v, max = 300) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max) : '');
const num = (v, lo, hi) => (Number.isFinite(Number(v)) && v !== null && v !== '' && Number(v) >= lo && Number(v) <= hi ? Number(v) : null);
const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
export function webUrl(v) {
  let u; try { u = new URL(str(v, 2000)); } catch { return ''; }
  return u.protocol === 'https:' && !u.username && u.hostname.includes('.') && !/^[\d.]+$|\.local$|^\[/.test(u.hostname) ? u.href : '';
}
const inst = (v) => (typeof v === 'string' && Object.hasOwn(INSTRUMENTS, v) ? v : '');
const kind = (v) => { const k = plain(str(v, 20)); return Object.hasOwn(KINDS, k) ? k : 'outro'; };
export const youtubeId = (url) => { try { const u = new URL(url), h = u.hostname.replace(/^www\.|^m\.|^music\./, ''); const id = h === 'youtu.be' ? u.pathname.slice(1) : h === 'youtube.com' ? u.searchParams.get('v') || /^\/(?:shorts|embed|live)\/([\w-]+)/.exec(u.pathname)?.[1] : ''; return /^[\w-]{11}$/.test(id || '') ? id : ''; } catch { return ''; } };
/** O YouTube confirma que o vídeo existe. Se ele não responder, o link fica marcado como não conferido. */
async function videoExists(url) {
  try {
    const r = await fetch(`${process.env.BM_OEMBED || 'https://www.youtube.com/oembed'}?format=json&url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(10_000) });
    return r.ok ? true : [400, 404].includes(r.status) ? false : null;
  } catch { return null; }
}

/* ---------- fila de pedidos ---------- */
function ask(type, ref, body) {
  for (const old of all('SELECT id FROM requests WHERE type = ? AND ref = ?', type, ref)) forget(old.id);
  const id = `${type}-${ref}-${crypto.randomBytes(6).toString('hex')}`, f = path.join(dir('pedidos'), `${id}.json`);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify({ id, tipo: type, ...body }, null, 2));
  run('INSERT INTO requests (id, type, ref, created) VALUES (?, ?, ?, ?)', id, type, ref, Date.now());
  fs.renameSync(`${f}.tmp`, f);
}
function forget(id) {
  for (const n of ['pedidos', 'respostas']) fs.rmSync(path.join(QUEUE, n, `${id}.json`), { force: true });
  run('DELETE FROM requests WHERE id = ?', id);
}
export const cancel = (type, ref) => { for (const r of all('SELECT id FROM requests WHERE type = ? AND ref = ?', type, ref)) forget(r.id); };
const DAY = 86400_000;
const POLL = Number(process.env.BM_POLL || 5000);
let reading = false;
/** Lê as respostas que chegaram. `done(type, ref)` avisa o app. */
export async function readAnswers(done) {
  if (reading) return;
  reading = true;
  try {
    for (const r of all('SELECT * FROM requests ORDER BY created')) {
      const f = path.join(QUEUE, 'respostas', `${r.id}.json`);
      if (!fs.existsSync(f)) {
        if (Date.now() - r.created > DAY) { forget(r.id); await give(r, null, done); }
        continue;
      }
      let a = null;
      try {
        const { size, mtimeMs } = fs.statSync(f);
        try { if (size < 2e6) a = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch (e) {
          if (Date.now() - mtimeMs < 3 * POLL) continue; // pode estar sendo escrita agora
          console.error('[resposta]', r.id, e.message);
        }
      } catch { continue; }
      await give(r, a && a.id === r.id && typeof a === 'object' ? a : null, done);
      forget(r.id); // só depois de usada: se o app cair no meio, ela é lida de novo
    }
  } finally { reading = false; }
}
async function give(r, a, done) {
  try {
    if (r.type === 'identificar') applyNames(r.ref, a);
    else await applySheet(r.ref, a);
    done(r.type, r.ref);
  } catch (e) {
    console.error('[resposta]', r.id, e);
    if (r.type === 'pesquisar') run("UPDATE songs SET research = 'erro', research_error = 'Não consegui usar a resposta da pesquisa. Tente de novo.' WHERE id = ?", r.ref);
  }
}

/* ---------- que música é esta? ---------- */
const words = (s) => plain(s).replace(/\[[\d:.]+\]/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const grams = (s) => { const w = words(s), g = new Set(); for (let i = 0; i + 2 < w.length; i++) g.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`); return g; };
/** Compara o que foi cantado com as letras do repertório. Só responde quando a diferença é clara. */
export function matchLyrics(text, songs) {
  const heard = grams(text);
  if (heard.size < 6) return null;
  const score = songs.map((s) => { const l = grams(s.lyrics); let n = 0; for (const g of heard) if (l.has(g)) n++; return { s, n, share: n / heard.size }; }).sort((a, b) => b.n - a.n);
  const [a, b] = score;
  if (!a || a.n < 5 || a.share < 0.15 || (b && b.n * 2 > a.n)) return null;
  return { song: a.s, confidence: Math.min(0.99, 0.7 + a.share * 0.4) };
}
export const findSong = (bandId, title, artist) => {
  const t = titleKey(title), a = titleKey(artist), same = all('SELECT * FROM songs WHERE band_id = ?', bandId).filter((s) => titleKey(s.title) === t);
  return same.find((s) => titleKey(s.artist) === a) || same.find((s) => !s.artist || !a) || null;
};
const free = "song_id IS NULL AND title = '' AND status IN ('sugerido', 'editado')";

/** Próximo take da música no dia, mesmo que cada gravação seja um arquivo. */
export const nextTake = (seg, songId) => 1 + get(`SELECT COALESCE(MAX(s.take), 0) AS n FROM segments s JOIN rehearsals r ON r.id = s.rehearsal_id JOIN rehearsals me ON me.id = ?
  WHERE s.song_id = ? AND s.id != ? AND r.band_id = me.band_id AND r.date = me.date`, seg.rehearsal_id, songId, seg.id).n;
export function assign(seg, song, guess) {
  const take = nextTake(seg, song.id);
  const r = run(`UPDATE segments SET song_id = ?, take = ?, guess = ?, check_note = '' WHERE id = ? AND ${free}`, song.id, take, JSON.stringify({ ...guess, sure: true }), seg.id);
  return r.changes > 0;
}

/** Depois da transcrição: dá nome ao que bate com o repertório e devolve o que sobrou. */
export function recognize(rehearsalId, heard) {
  const reh = get('SELECT * FROM rehearsals WHERE id = ?', rehearsalId);
  if (!reh) return [];
  const songs = all("SELECT id, title, artist, lyrics FROM songs WHERE band_id = ?", reh.band_id), rest = [];
  for (const h of heard) {
    const seg = get(`SELECT * FROM segments WHERE id = ? AND ${free}`, h.id);
    if (!seg) continue;
    const text = str(h.text, 6000);
    run('UPDATE segments SET heard = ? WHERE id = ?', text, seg.id);
    const m = matchLyrics(text, songs.filter((s) => s.lyrics));
    if (m) assign(seg, m.song, { title: m.song.title, artist: m.song.artist, confidence: m.confidence, why: 'A letra cantada bate com a do repertório.' });
    else if (h.vocal === false || words(text).length < 6) run("UPDATE segments SET check_note = 'Sem voz clara para reconhecer. Diga que música é.' WHERE id = ?", seg.id);
    else rest.push({ trecho: seg.id, start: seg.start, end: seg.end, texto: text, idioma: str(h.language, 10) });
  }
  return rest;
}
/** Pergunta ao Pesquisador que músicas são as que não estão no repertório. */
export function askNames(rehearsalId, rest) {
  if (!rest.length) return;
  const reh = get('SELECT band_id FROM rehearsals WHERE id = ?', rehearsalId);
  if (reh) ask('identificar', rehearsalId, { trechos: rest, repertorio: all('SELECT id, title, artist FROM songs WHERE band_id = ?', reh.band_id) });
}
/** O Pesquisador deixa na fila um recado de como está. Sem recado recente, ele está parado. */
export function researcher() {
  let s = null; try { s = JSON.parse(fs.readFileSync(path.join(QUEUE, 'estado.json'), 'utf8')); } catch { /* nunca rodou */ }
  const { n, oldest } = get('SELECT COUNT(*) AS n, MIN(created) AS oldest FROM requests');
  return { alive: Boolean(s && Date.now() - num(s.em, 0, 1e14) < 5 * 60_000), engine: str(s?.motor, 20), lyrics: s?.letras === true, note: str(s?.aviso, 300), waiting: n, since: oldest || null };
}
export const newSongs = []; // músicas criadas pela identificação, para o app pesquisar em seguida
function applyNames(rehearsalId, a) {
  const reh = get('SELECT * FROM rehearsals WHERE id = ?', rehearsalId);
  if (!reh) return;
  for (const x of arr(a?.resultados, 60)) {
    const seg = get(`SELECT * FROM segments WHERE id = ? AND rehearsal_id = ? AND ${free}`, num(x?.trecho, 1, 1e12) ?? 0, rehearsalId);
    if (!seg) continue;
    const guess = { title: str(x.title, 120), artist: str(x.artist, 120), confidence: num(x.confianca, 0, 1) ?? 0, why: str(x.prova, 300), url: webUrl(x.fonte) };
    let song = x.song_id ? get('SELECT * FROM songs WHERE id = ? AND band_id = ?', Number(x.song_id) || 0, reh.band_id) : null;
    song ||= guess.title && findSong(reh.band_id, guess.title, guess.artist);
    if (!song && !guess.title) { run("UPDATE segments SET check_note = 'Não consegui reconhecer. Diga que música é.' WHERE id = ?", seg.id); continue; }
    if (guess.confidence < 0.6) { if (guess.confidence >= 0.25) run('UPDATE segments SET guess = ? WHERE id = ?', JSON.stringify({ ...guess, song_id: song?.id || null }), seg.id); continue; }
    if (!song) {
      const id = Number(run("INSERT INTO songs (band_id, title, artist, status) VALUES (?, ?, ?, 'ensaiando')", reh.band_id, guess.title, guess.artist).lastInsertRowid);
      song = get('SELECT * FROM songs WHERE id = ?', id);
      newSongs.push(id);
    }
    assign(seg, song, guess);
  }
  if (!a) run(`UPDATE segments SET check_note = 'O reconhecimento não respondeu. Diga que música é.' WHERE rehearsal_id = ? AND ${free} AND guess = ''`, rehearsalId);
}

/* ---------- ficha da música ---------- */
/** Preenche campos vazios ou que o próprio app tinha preenchido. O que uma pessoa escreveu fica. */
export function fill(id, values) {
  const s = get('SELECT * FROM songs WHERE id = ?', id), auto = parse(s.auto, {}), out = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === null || v === undefined || v === '' || v === 0) continue;
    if (s[k] && s[k] !== 0 && String(s[k]) !== String(auto[k])) continue;
    out[k] = v; auto[k] = v;
  }
  patch('songs', id, { ...out, auto: JSON.stringify(auto) }, [...Object.keys(out), 'auto']);
}
/** A música mudou de identidade: apaga o que o app tinha preenchido e mantém o que a banda escreveu. */
export function reset(id) {
  const s = get('SELECT * FROM songs WHERE id = ?', id), auto = parse(s.auto, {}), out = { structure: '[]', guides: '[]', doubts: '[]', sources: '[]', links: '{}', cover: '', auto: '{}', researched: '' };
  for (const k of ['album', 'year', 'duration', 'bpm', 'key', 'time', 'tuning']) if (auto[k] !== undefined && String(auto[k]) === String(s[k])) out[k] = k === 'duration' ? 0 : '';
  if (s.lyrics && auto.lyrics === mark(s.lyrics)) Object.assign(out, { lyrics: '', synced: '', lyrics_source: '' });
  if (s.chords && auto.chords === mark(s.chords)) {
    if (auto.chords_take > 0) out.auto = JSON.stringify({ chords: auto.chords, chords_take: auto.chords_take }); // veio do ensaio da banda, não da música pesquisada
    else out.chords = '';
  }
  if (auto.chords === 'apagada' || auto.chords_take === 'apagada') out.auto = JSON.stringify({ chords_take: 'apagada' }); // a do ensaio a banda não quis; a da música nova ainda pode vir
  patch('songs', id, out, Object.keys(out));
  run("DELETE FROM materials WHERE song_id = ? AND auto = 1 AND hidden = 0 AND file = ''", id);
  cancel('pesquisar', id); // o pedido era sobre a música antiga
}
/** A pesquisa em andamento ainda vale? Trocar o nome da música no meio abre outra. */
const still = (id, research) => get('SELECT research FROM songs WHERE id = ?', id)?.research === research;
export const mark = (text) => crypto.createHash('sha1').update(text).digest('hex');

async function addMaterial(songId, m) {
  const url = webUrl(m?.url);
  if (!url || get('SELECT 1 FROM materials WHERE song_id = ? AND url = ?', songId, url)) return;
  const k = kind(m.kind), i = inst(m.instrument);
  if (get('SELECT COUNT(*) AS n FROM materials WHERE song_id = ? AND kind = ? AND instrument = ? AND auto = 1 AND hidden = 0', songId, k, i).n >= 2) return;
  let ok = m.verificado !== false;
  if (youtubeId(url)) { const e = await videoExists(url); if (e === false) return; if (e === null) ok = false; }
  run('INSERT INTO materials (song_id, kind, title, instrument, url, source, note, auto, verified) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)', songId, k, str(m.title, 160) || new URL(url).hostname, i, url, str(m.source, 60) || new URL(url).hostname.replace(/^www\./, ''),
    [str(m.nota, 200), str(m.tuning, 40) && `afinação ${str(m.tuning, 40)}`].filter(Boolean).join(', '), ok ? 1 : 0);
}
async function saveCover(id, url) {
  const u = webUrl(url);
  if (!u || !/\.(dzcdn\.net|mzstatic\.com)$/.test(new URL(u).hostname)) return;
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
    const b = Buffer.from(await r.arrayBuffer());
    if (!r.ok || b.length > 3e6 || b[0] !== 0xff || b[1] !== 0xd8) return; // só JPEG
    const f = `capas/${id}.jpg`;
    fs.mkdirSync(path.join(DATA, 'capas'), { recursive: true });
    fs.writeFileSync(path.join(DATA, f), b);
    run('UPDATE songs SET cover = ? WHERE id = ?', f, id);
  } catch { /* capa é enfeite */ }
}
const refValues = (r) => ({ album: str(r.album, 160), year: str(r.year, 4), duration: num(r.duration, 20, 3600), bpm: num(r.bpm, 30, 320) ? String(Math.round(r.bpm)) : '', key: str(r.key, 20), time: str(r.time, 10), tuning: str(r.tuning, 60) });
const srcList = (v) => arr(v, 30).map((x) => ({ name: str(x?.name, 80), url: webUrl(x?.url) })).filter((x) => x.url);
const merge = (a, b) => [...new Map([...a, ...b].map((x) => [x.url, x])).values()];

/** Busca nas fontes abertas e abre o pedido para o Pesquisador. */
export async function research(id, step) {
  let s = get('SELECT * FROM songs WHERE id = ?', id);
  if (!s) return;
  let ref = null, found = null, mats = [];
  if (musica) {
    step('Procurando a gravação original');
    ref = await musica.referencia({ title: s.title, artist: s.artist }).catch(() => null);
    if (!still(id, 'buscando')) return;
    // Sem artista informado, só aceita a referência quando ela é bem segura.
    if (ref && !s.artist && !(num(ref.confidence, 0, 1) >= 0.8)) ref = null;
    if (ref) {
      fill(id, { ...refValues(ref), artist: str(ref.artist, 120) });
      const links = Object.fromEntries(Object.entries(ref.links || {}).map(([k, v]) => [str(k, 20), webUrl(v)]).filter(([, v]) => v));
      run('UPDATE songs SET links = ?, sources = ? WHERE id = ?', JSON.stringify(links), JSON.stringify(merge(parse(s.sources, []), srcList(ref.sources))), id);
      const warn = arr(ref.avisos, 6).map((x) => str(x, 400)).filter(Boolean);
      if (warn.length) run('UPDATE songs SET doubts = ? WHERE id = ?', JSON.stringify(warn), id); // valem até o Pesquisador conferir
      if (!s.cover) await saveCover(id, ref.cover);
      step('Procurando a letra');
      found = await musica.letra(ref).catch(() => null);
      if (!still(id, 'buscando')) return;
      if (found) { saveLyrics(id, found); draftChords(id); }
      step('Procurando tablaturas e partituras');
      mats = await musica.materiais(ref).catch(() => []);
      for (const m of arr(mats, 20)) if (still(id, 'buscando')) await addMaterial(id, m);
    }
  }
  if (!still(id, 'buscando')) return;
  s = get('SELECT * FROM songs WHERE id = ?', id);
  const team = [...new Set(all('SELECT instruments FROM members WHERE band_id = ?', s.band_id).flatMap((m) => m.instruments.split(',')).filter(Boolean))];
  ask('pesquisar', id, {
    musica: { title: s.title, artist: s.artist, album: s.album, duration: s.duration || null },
    instrumentos: team.length ? team : ['voz', 'guitarra', 'baixo', 'bateria'],
    tem: { letra: Boolean(s.lyrics), materiais: all("SELECT url FROM materials WHERE song_id = ? AND url != '' AND auto != 0", id).map((m) => m.url) }, // os links da banda não saem daqui
  });
  run("UPDATE songs SET research = 'aprofundando', research_error = '' WHERE id = ?", id);
}
/** Guarda a letra achada, a não ser que alguém da banda já tenha escrito ou corrigido a dela. */
function saveLyrics(id, l) {
  const s = get('SELECT * FROM songs WHERE id = ?', id), auto = parse(s.auto, {}), text = str(l?.plain ?? l, 20000);
  if (!text || (s.lyrics && auto.lyrics !== mark(s.lyrics))) return;
  const src = { name: str(l?.source?.name, 80), url: webUrl(l?.source?.url) };
  run('UPDATE songs SET lyrics = ?, synced = ?, lyrics_source = ?, auto = ? WHERE id = ?', text, str(l?.synced, 40000), src.name || src.url ? JSON.stringify(src) : '', JSON.stringify({ ...auto, lyrics: mark(text) }), id);
}
/** Rascunho de cifra: a letra com tempos mais os acordes ouvidos na gravação original. Nunca troca o que alguém escreveu. */
export function draftChords(id, { dry = false, force = false } = {}) {
  const s = get('SELECT * FROM songs WHERE id = ?', id), auto = parse(s?.auto, {});
  if (!s?.synced || (s.chords && auto.chords !== mark(s.chords)) || (auto.chords === 'apagada' && !force && !dry)) return false;
  // A letra tem os tempos da original: uma gravação com outra duração colocaria os acordes no lugar errado.
  const heard = all("SELECT analysis FROM materials WHERE song_id = ? AND kind = 'audio' AND analysis != '' ORDER BY id DESC", id).map((m) => parse(m.analysis, {})).find((a) => a.chords?.length && s.duration && Math.abs(a.duration - s.duration) <= 4);
  if (!heard || dry) return Boolean(heard);
  const text = draftSheet({ synced: s.synced, chords: heard.chords, structure: parse(s.structure, []), duration: heard.duration });
  if (text) run('UPDATE songs SET chords = ?, auto = ? WHERE id = ?', text, JSON.stringify({ ...auto, chords: mark(text), chords_take: undefined }), id);
  return Boolean(text);
}
async function applySheet(id, a) {
  const s = get('SELECT * FROM songs WHERE id = ?', id);
  if (!s || !still(id, 'aprofundando')) return;
  if (!a) return void run("UPDATE songs SET research = 'erro', research_error = 'O pesquisador não respondeu. Tente de novo.' WHERE id = ?", id);
  const r = a.referencia && typeof a.referencia === 'object' ? a.referencia : {};
  fill(id, { ...refValues(r), artist: str(r.artist, 120) });
  const structure = arr(a.estrutura, 40).map((x) => ({ parte: str(x?.parte, 60), inicio: num(x?.inicio, 0, 3600), nota: str(x?.nota, 200), acordes: progression(str(x?.acordes, 200)) })).filter((x) => x.parte);
  const guides = arr(a.guias, 12).map((g) => ({ instrument: inst(g?.instrument), tuning: str(g?.tuning, 60), difficulty: num(g?.difficulty, 1, 5), resumo: str(g?.resumo, 900), dicas: arr(g?.dicas, 8).map((d) => str(d, 400)).filter(Boolean), fontes: arr(g?.fontes, 6).map(webUrl).filter(Boolean) })).filter((g) => g.instrument && (g.resumo || g.dicas.length));
  const keep = parse(s.guides, []).filter((g) => !guides.some((x) => x.instrument === g.instrument));
  if (a.letra && !get('SELECT lyrics FROM songs WHERE id = ?', id).lyrics) saveLyrics(id, a.letra);
  for (const m of arr(a.materiais, 40)) if (still(id, 'aprofundando')) await addMaterial(id, m);
  if (!still(id, 'aprofundando')) return;
  run("UPDATE songs SET structure = ?, guides = ?, doubts = ?, sources = ?, research = 'pronta', research_error = '', researched = datetime('now') WHERE id = ?",
    JSON.stringify(structure.length ? structure : parse(s.structure, [])), JSON.stringify([...keep, ...guides]), JSON.stringify(arr(a.duvidas, 20).map((d) => str(d, 400)).filter(Boolean)), JSON.stringify(merge(parse(s.sources, []), srcList(a.fontes))), id);
  draftChords(id);
}
