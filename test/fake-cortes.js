// Módulo de cortes de mentira: guarda o volume e decide com ele.
import { readEnvelope, detectSongs } from '../server/media.js';
export const disponivel = () => true;
export const perfil = async (file) => ({ levels: await readEnvelope(file, 0) });
export const decidir = (p, opts) => detectSongs(p.levels, opts).map((s) => ({ ...s, check: s.check || 'visto pelo módulo' }));
