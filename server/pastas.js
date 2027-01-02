// Como o conteúdo da banda fica organizado no Google Drive:
//   Músicas/<Música>/{Vídeos, Partituras, Tablaturas, Cifras e letras, Tutoriais, Áudios, Outros} + Ficha
//   Ensaios/<data - nome>/ com o vídeo completo e atalhos para os cortes
import { all, get, run, parse } from './db.js';
import { driveOf } from './drive.js';
import { mark } from './pesquisa.js';
import { toText, hasWords } from '../public/cifra.js';
import { INSTRUMENTS, KINDS, FOLDERS, cleanName, titleKey, hourOf, brDate, clock } from './nomes.js';

export async function songFolder(song, sub) {
  const d = driveOf(song.band_id);
  const top = await d.folder('musicas', 'Músicas', await d.root());
  // Duas músicas com o mesmo nome: a pasta leva também o artista.
  const twin = all('SELECT id, title FROM songs WHERE band_id = ? AND id != ?', song.band_id, song.id || 0).some((x) => cleanName(x.title).toLowerCase() === cleanName(song.title).toLowerCase());
  const own = await d.folder(song.id ? `musica:${song.id}` : `titulo:${titleKey(song.title)}`, cleanName(twin && song.artist ? `${song.title} - ${song.artist}` : song.title), top);
  return sub ? d.folder(`${song.id ? `musica:${song.id}` : `titulo:${titleKey(song.title)}`}:${sub}`, sub, own) : own;
}
const sameDay = (reh) => all("SELECT id FROM rehearsals WHERE band_id = ? AND date = ? AND title = 'Ensaio' AND id != ?", reh.band_id, reh.date, reh.id).length > 0;
/** Vários vídeos do mesmo dia, sem nome próprio, são um ensaio só: dividem a pasta do dia. */
export const rehearsalKey = (reh) => (reh.title === 'Ensaio' && !driveOf(reh.band_id).item(`ensaio:${reh.id}`) ? `dia:${reh.date}` : `ensaio:${reh.id}`);
/** Antes de mudar o nome ou a data: quem usava sozinho a pasta do dia continua com ela, e ela só muda de nome. */
export function keepFolder(reh) {
  const key = rehearsalKey(reh);
  if (key.startsWith('dia:') && !sameDay(reh)) run('UPDATE drive_items SET key = ? WHERE band_id = ? AND key = ?', `ensaio:${reh.id}`, reh.band_id, key);
}
export const fullName = (reh) => {
  const hour = hourOf(reh);
  return cleanName(`Ensaio completo - ${reh.date}${hour ? ` ${hour}` : sameDay(reh) ? ` (${reh.original_name.replace(/\.\w{2,4}$/, '')})` : ''}`);
};
export async function rehearsalFolder(reh) {
  const d = driveOf(reh.band_id);
  const top = await d.folder('ensaios', 'Ensaios', await d.root());
  return d.folder(rehearsalKey(reh), cleanName(`${reh.date} - ${reh.title}`), top);
}

const e = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const link = (url, text) => `<a href="${e(url)}">${e(text)}</a>`;
const page = (title, body) => `<html><head><meta charset="utf-8"><title>${e(title)}</title></head><body style="font-family:Arial">${body}</body></html>`;
const ul = (items) => (items.length ? `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : '');
const matLine = (m) => `${m.url ? link(m.url, m.title) : e(m.title)}${m.source ? ` (${e(m.source)})` : ''}${m.note ? `: ${e(m.note)}` : ''}`;

export const songComments = (songId) => all(`SELECT c.*, r.date, g.id AS seg, g.take, g.start FROM comments c JOIN segments g ON g.rehearsal_id = c.rehearsal_id AND c.at BETWEEN g.start AND g.end
  JOIN rehearsals r ON r.id = c.rehearsal_id WHERE g.song_id = ? ORDER BY r.date DESC, c.at`, songId);

const draft = (s) => parse(s.auto, {}).chords === mark(s.chords);
/** Ficha: mesmo formato para todas as músicas. */
export function ficha(s, materials, comments, best = null) {
  const guides = parse(s.guides, []), structure = parse(s.structure, []), doubts = parse(s.doubts, []), sources = parse(s.sources, []);
  const facts = [['Artista original', s.artist], ['Gravação de referência', [s.album, s.year && `(${s.year})`].filter(Boolean).join(' ')], ['Duração', s.duration && clock(s.duration)], ['Tom', s.key], ['BPM', s.bpm], ['Compasso', s.time], ['Afinação', s.tuning]].filter(([, v]) => v);
  const parts = Object.entries(INSTRUMENTS).map(([k, label]) => {
    const g = guides.find((x) => x.instrument === k), ms = materials.filter((m) => m.instrument === k);
    if (!g && !ms.length) return '';
    return `<h3>${label}</h3>${g ? `<p>${[g.tuning && `Afinação: ${e(g.tuning)}.`, e(g.resumo)].filter(Boolean).join(' ')}</p>${ul((g.dicas || []).map(e))}` : ''}${ul(ms.map((m) => `<b>${e(m.kind[0].toUpperCase() + m.kind.slice(1))}:</b> ${matLine(m)}`))}`;
  }).join('');
  const common = materials.filter((m) => !m.instrument);
  return page(s.title, `<h1>${e(s.title)}</h1><table border="1" cellpadding="6">${facts.map(([a, b]) => `<tr><td><b>${a}</b></td><td>${e(b)}</td></tr>`).join('')}</table>
${best ? `<p><b>Melhor take da banda:</b> ${best.drive_link ? link(best.drive_link, `${brDate(best.date)}, take ${best.take}`) : `${brDate(best.date)}, take ${best.take}`}</p>` : ''}
${s.notes ? `<h2>Anotações da banda</h2><p>${e(s.notes).replaceAll('\n', '<br>')}</p>` : ''}
${structure.length ? `<h2>Estrutura</h2>${ul(structure.map((x) => `${x.inicio === null || x.inicio === undefined ? '' : `<b>${clock(x.inicio)}</b> `}${e(x.parte)}${x.nota ? `: ${e(x.nota)}` : ''}${x.acordes ? `<br>${e(x.acordes)}` : ''}`))}` : ''}
${parts ? `<h2>Por instrumento</h2>${parts}` : ''}${common.length ? `<h2>Para todos</h2>${ul(common.map(matLine))}` : ''}
${comments.length ? `<h2>Observações dos ensaios</h2>${ul(comments.map((c) => `${brDate(c.date)}, take ${c.take}, ${clock(c.at - c.start)}${c.instrument ? ` [${INSTRUMENTS[c.instrument]}]` : ''}: ${e(c.text)} (${e(c.author)}${c.done ? ', resolvida' : ''})`))}` : ''}
${s.lyrics && s.chords && !hasWords(s.chords) ? `<h2>Letra</h2><p>${e(s.lyrics).replaceAll('\n', '<br>')}</p>` : ''}${s.chords ? `<h2>Cifra${draft(s) ? ' (rascunho automático, falta conferir)' : ''}</h2><pre style="font-family:'Courier New'">${e(toText(s.chords))}</pre>` : s.lyrics ? `<h2>Letra</h2><p>${e(s.lyrics).replaceAll('\n', '<br>')}</p>` : ''}
${doubts.length ? `<h2>A conferir</h2>${ul(doubts.map(e))}` : ''}${sources.length ? `<h2>Fontes</h2>${ul(sources.map((x) => link(x.url, x.name || x.url)))}` : ''}`);
}

/** Cria as pastas da música e mantém ficha, letra e links em dia. */
export async function syncSong(id) {
  const s = get('SELECT * FROM songs WHERE id = ?', id);
  if (!s || !driveOf(s.band_id).ready) return;
  const d = driveOf(s.band_id), own = await songFolder(s);
  for (const f of FOLDERS) await songFolder(s, f);
  const materials = all('SELECT * FROM materials WHERE song_id = ? AND hidden = 0 ORDER BY kind, title', id);
  await d.doc(`ficha:${id}`, { html: ficha(s, materials, songComments(id), get('SELECT g.take, g.drive_link, r.date FROM segments g JOIN rehearsals r ON r.id = g.rehearsal_id WHERE g.song_id = ? AND g.best = 1', id)), name: cleanName(`Ficha - ${s.title}`), parent: own });
  if (s.lyrics || d.item(`letra:${id}`)) await d.doc(`letra:${id}`, { text: `${s.title}\n${s.artist}\n\n${s.lyrics || '(sem letra)'}\n`, name: cleanName(`Letra - ${s.title}`) + '.txt', parent: await songFolder(s, KINDS.letra) });
  if (s.chords || d.item(`cifra:${id}`)) await d.doc(`cifra:${id}`, { text: `${s.title}\n${s.artist}\n${s.key ? `Tom: ${s.key}\n` : ''}${draft(s) ? 'Rascunho automático, falta conferir.\n' : ''}\n${s.chords ? toText(s.chords) : '(sem cifra)'}\n`, name: cleanName(`Cifra - ${s.title}`) + '.txt', parent: await songFolder(s, KINDS.cifra) });
  for (const folder of new Set(Object.values(KINDS))) {
    const links = materials.filter((m) => m.url && KINDS[m.kind] === folder), key = `links:${id}:${folder}`;
    if (!links.length && !d.item(key)) continue;
    const groups = ['', ...Object.keys(INSTRUMENTS)].map((k) => [k ? INSTRUMENTS[k] : 'Para todos', links.filter((m) => m.instrument === k)]).filter(([, l]) => l.length);
    await d.doc(key, { html: page('Links', `<h1>${e(folder)}: ${e(s.title)}</h1>${groups.map(([t, l]) => `<h2>${t}</h2>${ul(l.map(matLine))}`).join('') || '<p>Nenhum link no momento.</p>'}`), name: cleanName(`Links - ${s.title}`), parent: await songFolder(s, folder) });
  }
}
