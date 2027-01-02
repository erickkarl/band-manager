// Notas de 1 a 10 que cada integrante dá para uma gravação, e as pastas de ensaios por música.
import { all, get, run } from './db.js';
import { on, need } from './http.js';
import { row } from './acesso.js';
import { hourOf, byWhen, PLAYS } from './nomes.js';

/** Média de um trecho. Só contam as notas de quem ainda está na banda. */
export const AVG = (x) => `(SELECT AVG(t.score) FROM ratings t JOIN rehearsals rr ON rr.id = ${x}.rehearsal_id JOIN members mm ON mm.user_id = t.user_id AND mm.band_id = rr.band_id WHERE t.segment_id = ${x}.id)`;
/** A nota de cada integrante, com quem ainda não deu. */
export function scoresOf(segment, band, user) {
  const scores = all('SELECT u.name, t.score, u.id = ? AS me FROM members b JOIN users u ON u.id = b.user_id LEFT JOIN ratings t ON t.user_id = u.id AND t.segment_id = ? WHERE b.band_id = ? ORDER BY me DESC, u.name COLLATE NOCASE', user, segment, band).map((s) => ({ ...s, me: Boolean(s.me) })), given = scores.filter((s) => s.score);
  return { scores, votes: given.length, avg: given.length ? given.reduce((a, s) => a + s.score, 0) / given.length : null, mine: scores.find((s) => s.me)?.score ?? null };
}
on('PUT', '/api/segments/:id/rating', 'user', (ctx) => {
  const s = row(ctx, 'segments', ctx.p.id), { score } = ctx.body;
  if (score === null) run('DELETE FROM ratings WHERE segment_id = ? AND user_id = ?', s.id, ctx.user.id);
  else {
    need(Number.isInteger(score) && score >= 1 && score <= 10, 'A nota vai de 1 a 10.');
    run("INSERT INTO ratings (segment_id, user_id, score) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET score = excluded.score, updated = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')", s.id, ctx.user.id, score);
  }
  return scoresOf(s.id, ctx.band.id, ctx.user.id);
});

const once = (r) => `(SELECT COUNT(*) FROM segments o WHERE o.rehearsal_id = ${r}.id AND o.song_id = g.song_id) = 1`;
/** O mesmo vídeo guardado duas vezes, inteiro e recortado: mesmo nome, dia e música. Quem conta é o mais comprido. */
const COPY = `EXISTS (SELECT 1 FROM segments c JOIN rehearsals q ON q.id = c.rehearsal_id WHERE c.song_id = g.song_id AND q.id != r.id AND q.band_id = r.band_id AND q.date = r.date AND r.original_name != '' AND q.original_name = r.original_name COLLATE NOCASE
  AND (c.end - c.start > g.end - g.start OR (c.end - c.start = g.end - g.start AND c.id < g.id)) AND ${once('q')} AND ${once('r')})`;
const take = (user) => `g.id, g.take, g.start, g.end, g.status, g.best, g.version, g.title, g.notes, g.clip != '' AS clip, ROUND(json_extract(NULLIF(g.analysis, ''), '$.bpm')) AS bpm, ${COPY} AS copy, (g.thumb != '' OR r.proxy || r.source != '') AS thumb, r.id AS rehearsal_id, r.date, r.title AS rehearsal, r.location, r.original_name, r.hour, ${AVG('g')} AS avg,
  (SELECT COUNT(*) FROM ratings t JOIN members b ON b.user_id = t.user_id AND b.band_id = r.band_id WHERE t.segment_id = g.id) AS votes, (SELECT score FROM ratings t WHERE t.segment_id = g.id AND t.user_id = ${Number(user)}) AS mine,
  (SELECT COUNT(*) FROM comments c WHERE c.rehearsal_id = r.id AND c.parent IS NULL AND c.at BETWEEN g.start AND g.end) AS comments`;
const shape = ({ original_name, hour, ...t }) => ({ ...t, hour: hourOf({ original_name, hour }), clip: Boolean(t.clip), thumb: Boolean(t.thumb), best: Boolean(t.best), copy: Boolean(t.copy) });
/** Uma pasta por música que já apareceu em algum ensaio. */
on('GET', '/api/folders', 'member', ({ band, user }) => ({
  songs: all(`SELECT s.id, s.title, s.artist, s.status, s.cover != '' AS cover, COUNT(g.id) AS takes, MAX(r.date) AS last, MIN(r.date) AS first, MAX(g.best) AS best,
      AVG(${AVG('g')}) AS avg, MAX(${AVG('g')}) AS top, SUM(${COPY}) AS copies, SUM(NOT ${COPY} AND NOT EXISTS (SELECT 1 FROM ratings t WHERE t.segment_id = g.id AND t.user_id = ?)) AS unrated,
      (SELECT x.id || ':' || x.version FROM segments x JOIN rehearsals q ON q.id = x.rehearsal_id WHERE x.song_id = s.id AND (x.thumb != '' OR q.proxy || q.source != '') ORDER BY x.thumb = '', x.best DESC, q.date DESC, x.start LIMIT 1) AS pic
    FROM songs s JOIN segments g ON g.song_id = s.id JOIN rehearsals r ON r.id = g.rehearsal_id WHERE s.band_id = ? GROUP BY s.id ORDER BY last DESC, s.title COLLATE NOCASE`, user.id, band.id).map((s) => ({ ...s, cover: Boolean(s.cover), best: Boolean(s.best) })),
  loose: get('SELECT COUNT(*) AS n FROM segments g JOIN rehearsals r ON r.id = g.rehearsal_id WHERE r.band_id = ? AND g.song_id IS NULL', band.id).n,
}));
on('GET', '/api/folders/loose', 'member', ({ band, user }) => ({ takes: all(`SELECT ${take(user.id)} FROM segments g JOIN rehearsals r ON r.id = g.rehearsal_id WHERE r.band_id = ? AND g.song_id IS NULL ORDER BY r.date DESC, g.start LIMIT 500`, band.id).map(shape).sort((a, b) => byWhen(b, a)) }));
on('GET', '/api/folders/:id', 'user', (ctx) => {
  const s = row(ctx, 'songs', ctx.p.id);
  return {
    id: s.id, title: s.title, artist: s.artist, status: s.status, cover: Boolean(s.cover), members: get('SELECT COUNT(*) AS n FROM members WHERE band_id = ?', s.band_id).n,
    tab: all("SELECT id, file FROM materials WHERE song_id = ? AND hidden = 0 AND file != '' ORDER BY auto, id", s.id).find((m) => PLAYS.test(m.file))?.id || null,
    takes: all(`SELECT ${take(ctx.user.id)} FROM segments g JOIN rehearsals r ON r.id = g.rehearsal_id WHERE g.song_id = ?`, s.id).map(shape).sort((a, b) => byWhen(b, a)),
  };
});
/** Gravações com nome que esta pessoa ainda não avaliou, das mais novas para as mais antigas. */
on('GET', '/api/ratings/pending', 'member', ({ band, user }) => {
  const list = all(`SELECT ${take(user.id)}, s.title AS song, s.id AS song_id FROM segments g JOIN rehearsals r ON r.id = g.rehearsal_id JOIN songs s ON s.id = g.song_id
    WHERE r.band_id = ? AND NOT ${COPY} AND NOT EXISTS (SELECT 1 FROM ratings t WHERE t.segment_id = g.id AND t.user_id = ?) ORDER BY r.date DESC LIMIT 400`, band.id, user.id).map(shape).sort((a, b) => byWhen(b, a));
  return { total: list.length, list: list.slice(0, 6) };
});
