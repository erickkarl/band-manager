// Vocabulário fixo do app: instrumentos, tipos de material, pastas e nomes de arquivo.
export const INSTRUMENTS = { voz: 'Voz', guitarra: 'Guitarra', violao: 'Violão', baixo: 'Baixo', bateria: 'Bateria', percussao: 'Percussão', teclado: 'Teclado', sopro: 'Sopro', outro: 'Outro' };
export const KINDS = { partitura: 'Partituras', tablatura: 'Tablaturas', cifra: 'Cifras e letras', letra: 'Cifras e letras', tutorial: 'Tutoriais', audio: 'Áudios', outro: 'Outros' };
export const FOLDERS = ['Vídeos', ...new Set(Object.values(KINDS))];
export const STATUS = ['aprendendo', 'ensaiando', 'pronta', 'arquivada'];

export const plain = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Chave para comparar títulos: sem acento, pontuação, "(ao vivo)" e afins. */
export const titleKey = (s) => plain(s).replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/ - .*(live|ao vivo|remaster|version|versao|remix).*$/, ' ').replace(/&/g, ' e ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ALIASES = [['violao', /viol[aã]o|acoustic|ukul/], ['guitarra', /guit/], ['baixo', /baix|bass/], ['bateria', /bater|drum/], ['percussao', /perc|cajon|pandeiro|conga/], ['teclado', /tecl|pian|key|synth|sanfona|acorde/], ['voz', /voz|voc|cant|back/], ['sopro', /sax|tromp|flaut|sopro|clarin|tromb/]];
/** Texto livre ("guitarra e voz") para a lista fixa ("voz,guitarra"). */
export function toInstruments(s) {
  const t = plain(Array.isArray(s) ? s.join(',') : s);
  if (!t.trim()) return '';
  const found = Object.keys(INSTRUMENTS).filter((k) => t.split(/[^a-z]+/).includes(k) || ALIASES.some(([n, re]) => n === k && re.test(t)));
  return (found.length ? found : ['outro']).join(',');
}
export const cleanName = (s) => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 120) || 'Sem nome';
export const brDate = (d) => d.split('-').reverse().join('/');
export const clock = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const CAMERA = /\b(vid|video|videos|mov|mvi|img|image|dsc[a-z]?|gx|gh|gopr|gp|pxl|dji|whatsapp|at|screen|recording|gravacao|gravando|rec|movie|inshot|trim|copy|of|copia|de|do|da|dia|mp4|hd|full|final)\b/g;
const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Dia da gravação, se fizer sentido: câmera sem relógio acertado diz 1904 ou 1970. */
export const localDay = (iso) => { const d = new Date(iso || NaN); return d.getFullYear() >= 2005 && d.getTime() <= Date.now() + 86400_000 ? day(d) : ''; };
/** Hora da gravação ("21h52") escrita pelo celular no nome do arquivo. É o que distingue vídeos do mesmo dia. */
export function fileHour(name) {
  const m = /(?<!\d)(20\d\d)([-_.]?)(\d\d)\2(\d\d)(?:[-_ T]| at )([01]\d|2[0-3])([-_.h]?)([0-5]\d)\6[0-5]\d(?=\D|\d{3}(?!\d)|$)/i.exec(String(name || ''));
  if (!m) return '';
  if (!/pxl_/i.test(name)) return `${m[5]}h${m[7]}`;
  const d = new Date(Date.UTC(+m[1], m[3] - 1, +m[4], +m[5], +m[7])); // o Pixel escreve a hora de Londres
  return `${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`;
}
/**
 * Data e título de um ensaio a partir do nome do arquivo ("ensaio 19-12.mp4", "VID_20261219_203011.mp4").
 * Sem data no nome, vale o dia em que o arquivo chegou ao Drive, e `sure` diz que é só um palpite.
 */
export function readFileName(name, created) {
  const at = Number.isNaN(Date.parse(created)) ? new Date() : new Date(created), base = String(name || '').replace(/\.\w{2,4}$/, ''), flat = plain(base).normalize('NFC');
  const limit = at.getTime() + 86400_000;
  const make = (y, m, d, oldest) => { const x = new Date(y, m - 1, d, 12); return x.getMonth() === m - 1 && x.getDate() === d && x.getTime() <= limit && x.getTime() >= oldest ? day(x) : ''; };
  const OLD = new Date(1990, 0, 1).getTime();
  /** Sem o ano: o mais recente que já passou, e só se faz pouco tempo ("take 1-2" não é 1º de fevereiro). */
  const near = (m, d) => { for (const y of [at.getFullYear(), at.getFullYear() - 1]) { const r = make(y, m, d, at.getTime() - 180 * 86400_000); if (r) return r; } return ''; };
  const rules = [
    [/\bpxl_(20\d\d)(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)\d*/g, (m) => localDay(new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6])))], // o Pixel escreve a hora de Londres
    [/(?<!\d)((?:19|20)\d\d)([-_. ]?)(\d\d)\2(\d\d)(?=\D|\d{6}(?!\d)|$)/g, (m) => make(+m[1], +m[3], +m[4], OLD)],
    [/(?<!\d)(\d{1,2})([-_. ])(\d{1,2})\2((?:20)?\d\d)(?!\d)/g, (m) => make(m[4].length === 2 ? 2000 + +m[4] : +m[4], +m[3], +m[1], OLD)],
    [/(?<!\d)(\d{1,2})(?:º|o)?[-_. ]*(?:de[-_. ]+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*(?:[-_. ]+(?:de[-_. ]+)?(20\d\d))?(?![\p{L}\d])/gu, (m) => { const mo = MONTHS.indexOf(m[2]) + 1; return m[3] ? make(+m[3], mo, +m[1], OLD) : near(mo, +m[1]); }],
    [/(?<![\d.])(\d{1,2})[-_.](\d{1,2})(?![\d])/g, (m) => near(+m[2], +m[1])],
  ];
  let date = '', rest = base;
  for (const [re, read] of rules) {
    for (const m of flat.matchAll(re)) if ((date = read(m))) { if (flat.length === base.length) rest = `${base.slice(0, m.index)} ${base.slice(m.index + m[0].length)}`; break; }
    if (date) break;
  }
  const said = plain(rest).replace(/[^\p{L}]+/gu, ' ').replace(CAMERA, ' ').replace(/\s+/g, '');
  const title = said.length < 3 ? 'Ensaio' : rest.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—.,()]+|[\s\-–—.,(]+$/g, '').replace(/\(\s*\)/g, '').trim();
  return { title: (title[0].toUpperCase() + title.slice(1)).slice(0, 120), date: date || day(at), sure: Boolean(date) };
}
const pad = (n) => String(n).padStart(2, '0');
export const localHour = (iso) => { if (!localDay(iso)) return ''; const d = new Date(iso); return `${pad(d.getHours())}h${pad(d.getMinutes())}`; };
/** Hora de um ensaio: a do nome do arquivo ou, sem ela, a que veio dentro do vídeo. */
export const hourOf = (r) => fileHour(r.original_name) || r.hour || '';
/** Ordem em que as coisas foram gravadas: dia, hora do arquivo e, na falta dela, ordem de chegada. */
export const byWhen = (a, b) => a.date.localeCompare(b.date) || (a.hour || '').localeCompare(b.hour || '') || (a.rehearsal_id || 0) - (b.rehearsal_id || 0) || (a.start || 0) - (b.start || 0);
/** Arquivos que o visualizador de tablatura abre tocando. */
export const PLAYS = /\.(gp|gp[345x]|gpx|musicxml|mxl|xml|capx?|alphatex)$/i;
