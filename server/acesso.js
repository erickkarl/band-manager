// Quem pode ver o quê. Tudo pertence a uma banda; quem não é da banda recebe "não encontrado".
import { get } from './db.js';
import { need } from './http.js';

const MSG = { rehearsals: 'Ensaio não encontrado.', segments: 'Trecho não encontrado.', songs: 'Música não encontrada.', materials: 'Material não encontrado.', comments: 'Observação não encontrada.', setlists: 'Esta lista não existe mais.', bar_notes: 'Este recado foi apagado.' };
const BAND = {
  segments: 'SELECT r.band_id FROM segments x JOIN rehearsals r ON r.id = x.rehearsal_id WHERE x.id = ?',
  comments: 'SELECT r.band_id FROM comments x JOIN rehearsals r ON r.id = x.rehearsal_id WHERE x.id = ?',
  materials: 'SELECT s.band_id FROM materials x JOIN songs s ON s.id = x.song_id WHERE x.id = ?',
  bar_notes: 'SELECT s.band_id FROM bar_notes x JOIN materials m ON m.id = x.material_id JOIN songs s ON s.id = m.song_id WHERE x.id = ?',
};
export const ADMIN = 'Só quem administra a banda pode fazer isso.';

/** Carrega uma linha e confere se a pessoa é da banda dela. Preenche ctx.band e ctx.member. */
export function row(ctx, table, id, admin) {
  const r = get(`SELECT * FROM ${table} WHERE id = ?`, Number(id));
  const band = r && (BAND[table] ? get(BAND[table], r.id)?.band_id : r.band_id);
  const m = band && get('SELECT * FROM members WHERE band_id = ? AND user_id = ?', band, ctx.user.id);
  need(m, MSG[table], 404);
  need(!admin || m.role === 'admin', ADMIN, 403);
  ctx.member = m;
  ctx.band = get('SELECT * FROM bands WHERE id = ?', band);
  return r;
}
export function bandCtx(ctx, id, admin) {
  ctx.member = get('SELECT * FROM members WHERE band_id = ? AND user_id = ?', id || 0, ctx.user.id);
  need(ctx.member, 'Você não faz parte desta banda.', 403);
  need(!admin || ctx.member.role === 'admin', ADMIN, 403);
  ctx.band = get('SELECT * FROM bands WHERE id = ?', id);
}
