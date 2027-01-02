// Fila de trabalho. Duas pistas: vídeo e áudio pesados, um por vez, e internet (Drive e pesquisa), que não
// espera um corte longo terminar. Sobrevive a reinício do servidor.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { all, get, run, rehearsalDir, abs, rel } from './db.js';
import * as media from './media.js';
import { driveOf } from './drive.js';
import { songFolder, rehearsalFolder, keepFolder, fullName, syncSong } from './pastas.js';
import * as pesquisa from './pesquisa.js';
import { toGp } from './tablatura.js';
import { fits } from './espaco.js';
import * as acordes from './acordes.js';
import { KINDS, INSTRUMENTS, brDate, clock, cleanName, localDay, localHour, readFileName } from './nomes.js';

const DRAFT = 'Rascunho automático';

const LANES = { video: ['preparar', 'cortar'], escuta: ['escutar', 'analisar', 'escrever', 'acordes'], rede: ['original', 'material', 'descrever', 'textos', 'pesquisar'] };
let open = false;
/** Retoma o que estava no meio quando o servidor fechou. */
export function resume() {
  run("UPDATE jobs SET status = 'fila', progress = 0 WHERE status = 'rodando'");
  open = true;
  work();
}

/** `wait` em ms junta várias mudanças seguidas em um trabalho só. */
export function enqueue(type, ref, wait = 0) {
  if (get("SELECT id FROM jobs WHERE type = ? AND ref = ? AND status = 'fila'", type, ref)) return;
  run("DELETE FROM jobs WHERE type = ? AND ref = ? AND status = 'erro'", type, ref);
  run('INSERT INTO jobs (type, ref, after) VALUES (?, ?, ?)', type, ref, wait ? Date.now() + wait : 0);
  setTimeout(work, wait && wait + 50); // o relógio pode disparar um instante antes da hora marcada
}
const busy = {};
export function work() { if (open) for (const lane of Object.keys(LANES)) go(lane).catch((e) => console.error('[fila]', e)); }
async function go(lane) {
  if (busy[lane]) return;
  busy[lane] = true;
  try {
    let job;
    while ((job = get(`SELECT * FROM jobs WHERE status = 'fila' AND after <= ? AND type IN (${LANES[lane].map((t) => `'${t}'`).join()}) ORDER BY id LIMIT 1`, Date.now()))) {
      run("UPDATE jobs SET status = 'rodando' WHERE id = ?", job.id);
      let last = 0;
      const step = (name) => { last = 0; run('UPDATE jobs SET step = ?, progress = 0 WHERE id = ?', name, job.id); };
      const progress = (p) => { if (Date.now() - last > 400) { last = Date.now(); run('UPDATE jobs SET progress = ? WHERE id = ?', p, job.id); } };
      try {
        await handlers[job.type](job.ref, step, progress);
        run("DELETE FROM jobs WHERE id = ? OR (type = ? AND ref = ? AND status = 'erro')", job.id, job.type, job.ref);
      } catch (e) {
        // O arquivo mudou no meio do envio e já há outro pedido igual esperando: ele resolve, este não é defeito.
        if (get("SELECT 1 FROM jobs WHERE type = ? AND ref = ? AND status = 'fila'", job.type, job.ref)) { run('DELETE FROM jobs WHERE id = ?', job.id); continue; }
        console.error(`[${job.type} ${job.ref}]`, e.message);
        if (e.offline && ['preparar', 'escutar', 'cortar', 'acordes'].includes(job.type)) { // sem internet não é defeito do vídeo: tenta de novo mais tarde
          run("UPDATE jobs SET status = 'fila', step = 'Sem conexão com o Drive. Tenta de novo em alguns minutos', progress = 0, after = ? WHERE id = ?", Date.now() + 5 * 60_000, job.id);
          if (job.type === 'preparar') run("UPDATE rehearsals SET status = 'fila' WHERE id = ?", job.ref);
          if (job.type === 'cortar') run("UPDATE segments SET status = 'na fila' WHERE id = ? AND status = 'cortando'", job.ref);
          continue;
        }
        run("UPDATE jobs SET status = 'erro', error = ? WHERE id = ?", e.message, job.id);
        if (job.type === 'acordes') hearFailed(job.ref);
        const table = { preparar: 'rehearsals', cortar: 'segments' }[job.type];
        if (table) run(`UPDATE ${table} SET status = 'erro', error = ? WHERE id = ?`, e.message, job.ref);
        if (job.type === 'pesquisar') run("UPDATE songs SET research = 'erro', research_error = ? WHERE id = ? AND research = 'buscando'", e.message, job.ref);
      }
    }
  } finally { busy[lane] = false; }
}
/** Rede de segurança: nada fica esquecido na fila porque um aviso se perdeu. */
setInterval(work, 15_000).unref();
/** Falhas de internet se resolvem sozinhas: tenta de novo de tempos em tempos. */
setInterval(() => { run("UPDATE jobs SET status = 'fila', error = '' WHERE status = 'erro' AND type IN ('original', 'material', 'descrever', 'textos')"); work(); }, 10 * 60_000).unref();
setInterval(() => open && pesquisa.readAnswers((type, ref) => {
  if (type === 'pesquisar') enqueue('textos', ref);
  for (const id of pesquisa.newSongs.splice(0)) queueResearch(id);
}).catch((e) => console.error('[respostas]', e)), Number(process.env.BM_POLL || 5000)).unref();

/** Refaz a descrição dos cortes prontos. `where` diz quais. */
export const redescribe = (where, ref) => { for (const s of all(`SELECT id FROM segments WHERE ${where} AND status = 'pronto' AND drive_text_id != ''`, ref)) enqueue('descrever', s.id, 5000); };

export function queueResearch(id) {
  run("UPDATE songs SET research = 'na fila', research_error = '' WHERE id = ?", id);
  enqueue('pesquisar', id);
}

// Quem decide os cortes: o módulo que ouve música de verdade, se estiver instalado; senão, o volume.
const cortes = await pesquisa.load('BM_CORTES', 'cortes/cortes.js');
const profileFile = (id) => path.join(rehearsalDir(id), 'perfil.json');
function findSongs(id, band) {
  const opts = { sensitivity: band.sensitivity, minSong: band.min_song, maxGap: band.max_gap };
  if (cortes && fs.existsSync(profileFile(id))) {
    try {
      const { duration } = get('SELECT duration FROM rehearsals WHERE id = ?', id); let last = 0;
      return cortes.decidir(JSON.parse(fs.readFileSync(profileFile(id), 'utf8')), opts).map((s) => ({ start: Math.max(last, Number(s.start)), end: last = Math.min(duration || Infinity, Number(s.end)), check: String(s.check || '').slice(0, 200) })).filter((s) => s.end - s.start >= 1);
    } catch (e) { console.error('[cortes]', e.message); }
  }
  return media.detectSongs(JSON.parse(fs.readFileSync(envelopeFile(id), 'utf8')), opts);
}
const BATCH = Math.max(1, Number(process.env.BM_LOTE) || 4); // trechos por vez na escuta
/** Um trabalho de áudio que fica muito tempo sem avançar é encerrado e tentado mais uma vez, para não prender a fila. */
const STALL = Number(process.env.BM_PARADO || 15 * 60_000);
async function watched(run_, tell) {
  for (let left = 1; ; left--) {
    const stop = new AbortController(); let was = '', timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error('O reconhecimento parou de responder.')), STALL); };
    alive();
    try { return await run_({ signal: stop.signal, aoAndar: (t, f) => { const now = `${t}|${f}`; if (now !== was) { was = now; alive(); } tell(t, f || 0); } }); } catch (e) { if (!stop.signal.aborted || !left) throw e; console.error('[escuta] parou; tentando de novo'); } finally { clearTimeout(timer); }
  }
}
export const envelopeFile = (id) => path.join(rehearsalDir(id), 'volume.json');

export function suggest(id) {
  const band = get('SELECT b.* FROM bands b JOIN rehearsals r ON r.band_id = b.id WHERE r.id = ?', id);
  const found = findSongs(id, band);
  // Mantém o que alguém já editou, cortou ou deu nota; só troca as sugestões intocadas que mudaram de lugar.
  for (const s of all("SELECT * FROM segments s WHERE rehearsal_id = ? AND status = 'sugerido' AND NOT EXISTS (SELECT 1 FROM ratings t WHERE t.segment_id = s.id)", id)) {
    if (!found.some((f) => Math.abs(f.start - s.start) < 0.5 && Math.abs(f.end - s.end) < 0.5)) { run('DELETE FROM segments WHERE id = ?', s.id); takeLeft(s.id, { gone: true }); }
  }
  const kept = all('SELECT start, end FROM segments WHERE rehearsal_id = ?', id);
  for (const s of found) {
    if (kept.some((k) => k.start < s.end && k.end > s.start)) continue;
    run('INSERT INTO segments (rehearsal_id, start, end, check_note) VALUES (?, ?, ?, ?)', id, s.start, s.end, s.check);
  }
}
export function listen(id) {
  if (!pesquisa.canHear()) return false;
  enqueue('escutar', id);
  return true;
}

/** Monta a base com o que já se ouviu do take. `first`: só se a música ainda não tem uma (nem apagou a que tinha). */
export function baseFrom(id, first) {
  const s = get('SELECT song_id FROM segments WHERE id = ?', id);
  const own = s?.song_id && acordes.ours(id);
  if (!s?.song_id || (first && !own && get('SELECT 1 FROM materials WHERE song_id = ? AND source = ?', s.song_id, acordes.TAKE))) return null;
  const m = acordes.makeBase(id);
  if (!m) { acordes.useless(id); if (own) takeLeft(id); return null; } // a que havia já não corresponde ao take
  enqueue('material', m); enqueue('textos', s.song_id, 5000);
  return m;
}
/** O take saiu da música (ou do app): leva junto o que foi tirado dele e atualiza as pastas do Drive. */
export function takeLeft(id, o = {}) {
  const { songs, moved } = acordes.leave(id, o);
  if (o.to && get("SELECT 1 FROM segments WHERE id = ? AND analysis != ''", id)) baseFrom(id, true); // com o nome da música certa
  for (const s of o.to ? [...songs, o.to] : songs) if (acordes.redraft(s)) songs.push(s);
  for (const m of moved) enqueue('material', m);
  for (const s of songs) enqueue('textos', s, 5000);
}
const HEAR = Number(process.env.BM_ACORDES ?? 20_000); // 0 desliga
/** Uma falha não condena o take, e várias seguidas são problema do servidor: espera cada vez mais antes de tentar outro. */
const fails = new Map(); let streak = 0, rest = 0, heardAt = 0;
function hearFailed(id) {
  const n = (fails.get(id)?.n || 0) + 1;
  fails.set(id, { n, after: n < 3 ? Date.now() + HEAR * 90 * n : Infinity }); rest = Date.now() + Math.min(3_600_000, HEAR * 3 * 2 ** streak++);
}
/** O app vai tirando os acordes sozinho, um take de cada vez; com vídeos na fila, só as músicas sem base, e espaçadas. */
function hearNext() {
  for (const t of acordes.named()) takeLeft(t.id, { to: t.song_id });
  const active = (types) => Boolean(get(`SELECT 1 FROM jobs WHERE type IN (${types.map((t) => `'${t}'`).join()}) AND (status = 'rodando' OR (status = 'fila' AND after <= ?))`, Date.now())); // quem espera o Drive voltar não segura os outros
  if (!open || Date.now() < rest || !pesquisa.canHear() || active(['acordes'])) return;
  const crowded = active(['escutar', 'analisar', 'escrever']); if (crowded && Date.now() - heardAt < HEAR * 15) return; // com vídeos na fila, uma música sem base de vez em quando
  const skip = [...fails].filter(([, f]) => f.after > Date.now()).map(([id]) => id);
  for (let n = 0; n < 50; n++) {
    const t = acordes.nextToHear(!crowded && !active(['preparar', 'cortar']), skip);
    if (!t) return;
    if (!t.known) return enqueue('acordes', t.id);
    try { baseFrom(t.id, true); } catch (e) { console.error('[acordes]', t.id, e.message); acordes.useless(t.id); }
  }
}
if (HEAR > 0) setInterval(hearNext, HEAR).unref();

export function describe(seg, reh, song) {
  return [
    [seg.title || song?.title, song?.artist].filter(Boolean).join(' — '),
    [`Ensaio de ${brDate(reh.date)}`, reh.location].filter(Boolean).join(' · '),
    `Take ${seg.take} · Duração ${clock(seg.end - seg.start)}`,
    [song?.key && `Tom: ${song.key}`, song?.bpm && `${song.bpm} BPM`].filter(Boolean).join(' · '),
    (seg.instruments || reh.lineup) && `Instrumentos: ${seg.instruments || reh.lineup}`,
    seg.notes,
  ].filter(Boolean).join('\n');
}

/** Duas pistas podem querer o mesmo original ao mesmo tempo: a segunda espera o download da primeira. */
const fetching = new Map();
function ensureSource({ id }, step, progress) {
  if (fetching.has(id)) step('Baixando do Drive'); else fetching.set(id, fetchSource(get('SELECT * FROM rehearsals WHERE id = ?', id), step, progress).finally(() => fetching.delete(id)));
  return fetching.get(id);
}
async function fetchSource(reh, step, progress) {
  if (reh.source && fs.existsSync(abs(reh.source))) return abs(reh.source);
  if (!reh.drive_id) throw new Error('O vídeo original não está mais no Band Manager.');
  const ext = path.extname(reh.original_name).toLowerCase(), dest = path.join(rehearsalDir(reh.id), 'original' + (media.VIDEO_EXT.includes(ext) ? ext : '.mp4'));
  const have = fs.existsSync(`${dest}.part`) ? fs.statSync(`${dest}.part`).size : 0;
  if (!await fits(Math.max(0, Number((await driveOf(reh.band_id).info(reh.drive_id)).size || 0) - have))) throw new Error('Não há espaço livre suficiente no Band Manager para baixar este vídeo.');
  step('Baixando do Drive');
  await driveOf(reh.band_id).download(reh.drive_id, dest, progress);
  run('UPDATE rehearsals SET source = ? WHERE id = ?', rel(dest), reh.id);
  return dest;
}

const handlers = {
  async preparar(id, step, progress) {
    const reh = get('SELECT * FROM rehearsals WHERE id = ?', id);
    if (!reh) return;
    run("UPDATE rehearsals SET status = 'preparando', error = '' WHERE id = ?", id);
    const src = await ensureSource(reh, step, progress);
    step('Lendo o vídeo');
    const p = await media.probe(src);
    run('UPDATE rehearsals SET duration = ? WHERE id = ?', p.duration, id);
    const shot = localDay(p.recordedAt); // o vídeo costuma saber o dia em que foi gravado
    if (shot && shot !== reh.date && reh.auto > 1) keepFolder(reh);
    if (shot) run('UPDATE rehearsals SET date = ?, auto = CASE auto WHEN 2 THEN 1 ELSE 0 END WHERE id = ? AND auto IN (2, 3)', shot, id);
    run('UPDATE rehearsals SET hour = ? WHERE id = ?', localHour(p.recordedAt), id);
    // Nome e lugar são opcionais: valem os do arquivo, se houver, e nunca por cima do que alguém escreveu.
    if (p.title && reh.title === 'Ensaio') keepFolder(get('SELECT * FROM rehearsals WHERE id = ?', id));
    if (p.title) run("UPDATE rehearsals SET title = ? WHERE id = ? AND title = 'Ensaio'", readFileName(p.title).title, id);
    if (p.place) run("UPDATE rehearsals SET location = ? WHERE id = ? AND location = ''", p.place.slice(0, 120), id);
    step('Procurando onde cada música começa e termina');
    fs.writeFileSync(envelopeFile(id), JSON.stringify(await media.readEnvelope(src, p.duration, progress)));
    fs.rmSync(profileFile(id), { force: true });
    if (cortes?.disponivel?.()) {
      step('Ouvindo onde tem música e onde tem conversa');
      try { fs.writeFileSync(profileFile(id), JSON.stringify(await cortes.perfil(src, { aoAndar: (t, f) => progress(f || 0) }))); } catch (e) { console.error('[cortes]', e.message); } // sem ele, o volume decide
    }
    if (media.needsProxy(p)) {
      step('Preparando para o navegador');
      const dest = path.join(rehearsalDir(id), 'leve.mp4');
      await media.makeProxy(src, dest, p.duration, progress);
      run('UPDATE rehearsals SET proxy = ? WHERE id = ?', rel(dest), id);
    }
    suggest(id);
    run("UPDATE rehearsals SET status = 'pronto' WHERE id = ?", id);
    if (get('SELECT auto_id FROM bands WHERE id = ?', reh.band_id).auto_id) listen(id);
  },

  /** Ouve cada trecho sem nome e descobre que música é. */
  async escutar(id, step, progress) {
    const reh = get('SELECT * FROM rehearsals WHERE id = ?', id);
    const segs = reh && all("SELECT * FROM segments WHERE rehearsal_id = ? AND song_id IS NULL AND title = '' AND status IN ('sugerido', 'editado')", id);
    if (!segs?.length) return;
    const src = await ensureSource(reh, step, progress);
    // Em lotes: quem está olhando vê os nomes aparecendo, e uma queda no meio não joga fora o que já foi ouvido.
    const rest = [];
    for (let i = 0; i < segs.length; i += BATCH) {
      const part = segs.slice(i, i + BATCH);
      step(segs.length > BATCH ? `Ouvindo para reconhecer as músicas (${i + 1} de ${segs.length})` : 'Ouvindo para reconhecer as músicas');
      const heard = await watched((o) => pesquisa.ouvir.transcrever(src, part.map(({ start, end }) => ({ start, end })), o), (t, f) => progress((i + f * part.length) / segs.length));
      rest.push(...pesquisa.recognize(id, heard.map((h, k) => ({ ...h, id: part[k].id }))));
    }
    pesquisa.askNames(id, rest);
  },

  /** Ouve os acordes, as batidas e o andamento de um take. */
  async acordes(id, step, progress) {
    const seg = get('SELECT * FROM segments WHERE id = ?', id);
    if (!seg) return;
    const reh = get('SELECT * FROM rehearsals WHERE id = ?', seg.rehearsal_id), light = reh.proxy && fs.existsSync(abs(reh.proxy));
    const src = light ? abs(reh.proxy) : await ensureSource(reh, step, progress), wav = path.join(rehearsalDir(reh.id), `acordes-${id}.wav`);
    step('Ouvindo os acordes do ensaio');
    try {
      await media.cutAudio(src, seg.start, seg.end, wav);
      const a = await watched((o) => pesquisa.ouvir.analisar(wav, { faixas: false, ...o }), (t, f) => progress(f));
      const now = get('SELECT * FROM segments WHERE id = ?', id);
      if (!now) return;
      fails.delete(id); streak = 0;
      if (now.start < seg.start - 2 || now.end > seg.end + 2) return void enqueue('acordes', id); // o trecho cresceu enquanto o app ouvia
      acordes.keep(seg, a); // os tempos são os de quando o som foi cortado
      if (now.song_id) baseFrom(id, true);
    } finally { heardAt = Date.now(); fs.rmSync(wav, { force: true }); }
  },

  async cortar(id, step, progress) {
    const seg = get('SELECT * FROM segments WHERE id = ?', id);
    if (!seg) return;
    const reh = get('SELECT * FROM rehearsals WHERE id = ?', seg.rehearsal_id), band = get('SELECT * FROM bands WHERE id = ?', reh.band_id), drive = driveOf(band.id);
    const song = seg.song_id ? get('SELECT * FROM songs WHERE id = ?', seg.song_id) : null;
    const title = seg.title || song?.title || 'Sem nome';
    run("UPDATE segments SET status = 'cortando', error = '' WHERE id = ?", id);
    const src = await ensureSource(reh, step, progress);
    const dir = rehearsalDir(reh.id), version = seg.version + 1;
    const thumb = path.join(dir, `corte-${id}-v${version}.jpg`), clip = path.join(dir, `corte-${id}-v${version}.mp4`);
    step('Criando a thumbnail');
    const at = seg.thumb_at ?? seg.start + Math.min(20, (seg.end - seg.start) / 3);
    await media.makeThumb({ src, at, title, subtitle: [band.name, brDate(reh.date), seg.take > 1 && `Take ${seg.take}`].filter(Boolean).join('  ·  '), dest: thumb });
    step('Cortando');
    const description = describe(seg, reh, song);
    await media.cutClip({ src, start: seg.start, end: seg.end, dest: clip, thumb, meta: { title, artist: band.name, date: reh.date, comment: description } }, progress);
    // Alguém pode ter mexido ou apagado o trecho durante o corte.
    if (!get('SELECT 1 FROM segments WHERE id = ?', id)) { fs.rmSync(clip, { force: true }); fs.rmSync(thumb, { force: true }); return; }
    run('UPDATE segments SET clip = ?, thumb = ?, version = ?, cut_start = ?, cut_end = ? WHERE id = ?', rel(clip), rel(thumb), version, seg.start, seg.end, id);
    for (const old of [seg.clip, seg.thumb]) if (old) fs.rmSync(abs(old), { force: true });

    step('Enviando para o Drive');
    const parent = await songFolder(song || { band_id: band.id, title }, 'Vídeos');
    const name = cleanName(`${title} - ${reh.date}${seg.take > 1 ? ` (take ${seg.take})` : ''}`);
    const up = await drive.upload({ file: clip, name: `${name}.mp4`, mime: 'video/mp4', parent, description, id: seg.drive_id, ref: `corte:${id}` }, progress);
    run('UPDATE segments SET drive_id = ?, drive_link = ? WHERE id = ?', up.id, up.webViewLink || '', id);
    const t = await drive.upload({ file: thumb, name: `${name}.jpg`, mime: 'image/jpeg', parent, description: `Thumbnail de ${title}`, id: seg.drive_thumb_id, ref: `thumb:${id}` });
    run('UPDATE segments SET drive_thumb_id = ? WHERE id = ?', t.id, id);
    const d = await drive.upload({ data: Buffer.from(`${description}\n`, 'utf8'), name: `${name}.txt`, mime: 'text/plain', parent, description: `Descrição de ${title}`, id: seg.drive_text_id, ref: `texto:${id}` });
    run('UPDATE segments SET drive_text_id = ? WHERE id = ?', d.id, id);
    // Na pasta do ensaio ficam atalhos: o vídeo completo continua onde a banda o guardou.
    try {
      const day = await rehearsalFolder(reh);
      if (reh.drive_id && !reh.own && !(await drive.alive(reh.shortcut_id))) run('UPDATE rehearsals SET shortcut_id = ? WHERE id = ?', await drive.shortcut(fullName(reh), reh.drive_id, day), reh.id);
      if (!(await drive.alive(seg.drive_shortcut_id))) run('UPDATE segments SET drive_shortcut_id = ? WHERE id = ?', await drive.shortcut(name, up.id, day), id);
    } catch (e) { console.error('[atalho]', e.message); }
    run("UPDATE segments SET status = CASE WHEN status = 'cortando' THEN 'pronto' ELSE status END WHERE id = ?", id);
    if (song) enqueue('textos', song.id, 5000);
    const now = get('SELECT * FROM segments WHERE id = ?', id); // mudou durante o corte?
    if (now?.status === 'pronto' && describe(now, get('SELECT * FROM rehearsals WHERE id = ?', reh.id), now.song_id ? get('SELECT * FROM songs WHERE id = ?', now.song_id) : null) !== description) enqueue('descrever', id);
  },

  /** Tom, BPM, quem tocou, anotações: muda só o texto que acompanha o corte, sem cortar de novo. */
  async descrever(id, step) {
    const seg = get("SELECT * FROM segments WHERE id = ? AND drive_text_id != ''", id);
    if (!seg) return;
    step('Atualizando a descrição do vídeo no Drive');
    const reh = get('SELECT * FROM rehearsals WHERE id = ?', seg.rehearsal_id), song = seg.song_id ? get('SELECT * FROM songs WHERE id = ?', seg.song_id) : null, drive = driveOf(reh.band_id), title = seg.title || song?.title || 'Sem nome';
    const description = describe(seg, reh, song), name = cleanName(`${title} - ${reh.date}${seg.take > 1 ? ` (take ${seg.take})` : ''}`);
    if (!await drive.redescribe(seg.drive_id, description)) return;
    const d = await drive.upload({ data: Buffer.from(`${description}\n`, 'utf8'), name: `${name}.txt`, mime: 'text/plain', parent: await songFolder(song || { band_id: reh.band_id, title }, 'Vídeos'), description: `Descrição de ${title}`, id: seg.drive_text_id, ref: `texto:${id}` });
    run('UPDATE segments SET drive_text_id = ? WHERE id = ?', d.id, id);
  },

  /** Vídeo enviado pelo aparelho de alguém: o original também vai para o Drive da banda. */
  async original(id, step, progress) {
    const reh = get('SELECT * FROM rehearsals WHERE id = ?', id);
    if (!reh?.source || reh.drive_id) return;
    step('Guardando o ensaio completo no Drive');
    const up = await driveOf(reh.band_id).upload({ file: abs(reh.source), name: fullName(reh) + path.extname(reh.source), mime: 'video/mp4', parent: await rehearsalFolder(reh), description: `${reh.title}, ${brDate(reh.date)}`, ref: `ensaio:${id}` }, progress);
    run('UPDATE rehearsals SET drive_id = ?, own = 1 WHERE id = ?', up.id, id);
  },

  async material(id, step, progress) {
    const m = get('SELECT * FROM materials WHERE id = ?', id);
    if (!m?.file) return;
    const song = get('SELECT * FROM songs WHERE id = ?', m.song_id);
    step('Enviando para o Drive');
    const up = await driveOf(song.band_id).upload({ file: abs(m.file), name: cleanName(m.title) + path.extname(m.file), mime: m.mime || 'application/octet-stream', parent: await songFolder(song, KINDS[m.kind]), description: [m.kind, m.instrument].filter(Boolean).join(' · '), id: m.drive_id, ref: `material:${id}` }, progress);
    run('UPDATE materials SET drive_id = ? WHERE id = ?', up.id, id);
  },
  async textos(id, step) { step('Atualizando a pasta da música no Drive'); await syncSong(id); },

  async pesquisar(id, step) {
    run("UPDATE songs SET research = 'buscando' WHERE id = ?", id);
    await pesquisa.research(id, step);
    enqueue('textos', id);
  },

  /** Gravação original que a banda enviou: BPM, tom, acordes e faixas separadas para estudar. */
  async analisar(id, step, progress) {
    const m = get('SELECT * FROM materials WHERE id = ?', id);
    if (!m?.file) return;
    step('Analisando a gravação');
    await media.probeAudio(abs(m.file));
    const out = path.join(path.dirname(abs(m.file)), `faixas-${id}`);
    fs.mkdirSync(out, { recursive: true });
    const a = await watched((o) => pesquisa.ouvir.analisar(abs(m.file), { saida: out, faixas: true, ...o }), (t, f) => { if (t) run('UPDATE jobs SET step = ? WHERE type = ? AND ref = ?', String(t).slice(0, 80), 'analisar', id); progress(f); });
    if (!get('SELECT 1 FROM materials WHERE id = ?', id)) return fs.rmSync(out, { recursive: true, force: true });
    const { stems = {}, beats, ...rest } = a;
    const ok = Object.fromEntries(Object.entries(stems).filter(([k, f]) => /^\w{1,20}$/.test(k) && path.resolve(f).startsWith(out + path.sep) && fs.existsSync(f)).map(([k, f]) => [k, rel(f)]));
    run('UPDATE materials SET analysis = ?, stems = ? WHERE id = ?', JSON.stringify({ ...rest, beats: (beats || []).slice(0, 5000) }), JSON.stringify(ok), id);
    const sure = (k) => (a.confidence?.[k] ?? 1) >= 0.5;
    pesquisa.fill(m.song_id, { bpm: a.bpm && sure('bpm') ? String(Math.round(a.bpm)) : '', key: sure('key') ? String(a.key || '') : '' });
    pesquisa.draftChords(m.song_id);
    enqueue('textos', m.song_id);
    if (pesquisa.canWrite() && Object.keys(ok).length) enqueue('escrever', id);
  },

  /** Rascunho de tablatura para cada instrumento da banda, a partir das faixas separadas. */
  async escrever(id, step, progress) {
    const m = get('SELECT * FROM materials WHERE id = ?', id), song = m && get('SELECT * FROM songs WHERE id = ?', m.song_id);
    if (!song) return;
    const plays = new Set(all('SELECT instruments FROM members WHERE band_id = ?', song.band_id).flatMap((x) => x.instruments.split(',')).filter(Boolean));
    const uses = (k) => !plays.size || plays.has(k) || (k === 'guitarra' && plays.has('violao'));
    const tracks = Object.fromEntries(Object.entries(JSON.parse(m.stems)).filter(([k, f]) => k !== 'voz' && uses(k) && fs.existsSync(abs(f))).map(([k, f]) => [k, abs(f)]));
    if (!Object.keys(tracks).length) return;
    step('Escrevendo as tablaturas');
    const out = path.join(path.dirname(abs(m.file)), `escrita-${id}`);
    fs.mkdirSync(out, { recursive: true });
    try {
      const { title, artist } = song; // a afinação da ficha é a da guitarra; o baixo se acha pelas notas
      const drafts = await watched((o) => pesquisa.ouvir.escrever({ faixas: tracks, analise: JSON.parse(m.analysis), title, artist }, { saida: out, ...o }), (t, f) => { if (t) run("UPDATE jobs SET step = ? WHERE type = 'escrever' AND ref = ?", String(t).slice(0, 80), id); progress(f); });
      for (const d of drafts) {
        if (!d.arquivo || !Object.hasOwn(tracks, d.instrumento) || !path.resolve(d.arquivo).startsWith(out + path.sep) || !get('SELECT 1 FROM materials WHERE id = ?', id)) continue;
        const instrument = d.instrumento === 'guitarra' && plays.size && !plays.has('guitarra') ? 'violao' : d.instrumento;
        // Um rascunho por instrumento. O que alguém corrigiu, conferiu ou removeu não volta nem muda.
        const was = get('SELECT * FROM materials WHERE song_id = ? AND source = ? AND instrument = ? ORDER BY id DESC', song.id, DRAFT, instrument);
        if (was && (was.auto !== 1 || was.hidden)) continue;
        const gp = toGp(d.arquivo, { title, artist });
        if (!gp) continue;
        const file = path.join(path.dirname(abs(m.file)), `${crypto.randomUUID()}.gp`), note = ['confira antes de ensaiar', String(d.aviso || '').slice(0, 200)].filter(Boolean).join('. ');
        fs.writeFileSync(file, gp);
        let to = was?.id;
        if (was) { run('UPDATE materials SET file = ?, note = ? WHERE id = ?', rel(file), note, was.id); if (was.file) fs.rmSync(abs(was.file), { force: true }); }
        else to = Number(run("INSERT INTO materials (song_id, kind, title, instrument, file, mime, source, note, auto, verified) VALUES (?, 'tablatura', ?, ?, ?, 'application/octet-stream', ?, ?, 1, 0)", song.id, `${title} (${INSTRUMENTS[instrument].toLowerCase()})`, instrument, rel(file), DRAFT, note).lastInsertRowid);
        enqueue('material', to);
      }
    } finally { fs.rmSync(out, { recursive: true, force: true }); }
    enqueue('textos', song.id);
  },
};
export const cutsWithAudio = () => Boolean(cortes?.disponivel?.());
export const jobErrors = (type, ref) => get("SELECT error FROM jobs WHERE type = ? AND ref = ? AND status = 'erro'", type, ref)?.error || '';
