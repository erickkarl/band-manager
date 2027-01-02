// Base tocável feita com o que a banda já sabe da música: acordes de cada parte, BPM e compasso. Funções puras.
// Não é a tablatura da gravação: o ritmo é um padrão simples e a duração dos acordes é estimada, e os avisos dizem isso.
import { parseSheet, isChord, pitch, transpose, flats, tuned, frets, guessKey } from './cifra.js';

/** O que dá para pedir de cada instrumento. O primeiro é o padrão. */
export const ESTILOS = {
  guitarra: [['power', 'Power chords'], ['batida', 'Batida'], ['parados', 'Acordes parados'], ['dedilhado', 'Dedilhado']],
  violao: [['batida', 'Batida'], ['dedilhado', 'Dedilhado'], ['parados', 'Acordes parados'], ['power', 'Power chords']],
  baixo: [['colcheias', 'Tônica em colcheias'], ['tonica', 'Tônica parada'], ['quinta', 'Tônica e quinta']],
  teclado: [['parados', 'Acordes parados'], ['ritmo', 'Acordes no tempo']],
  bateria: [['rock', 'Rock'], ['lenta', 'Lenta'], ['dance', 'Dançante']],
  banda: [['rock', 'Rock'], ['pop', 'Pop'], ['lenta', 'Lenta']],
};
const BANDA = { rock: { guitarra: 'power', violao: 'batida', baixo: 'colcheias', teclado: 'parados', bateria: 'rock' }, pop: { violao: 'batida', guitarra: 'parados', baixo: 'quinta', teclado: 'ritmo', bateria: 'dance' }, lenta: { violao: 'dedilhado', guitarra: 'parados', baixo: 'tonica', teclado: 'parados', bateria: 'lenta' } };
const FAIXA = { guitarra: ['Guitarra', 27], violao: ['Violão', 25], baixo: ['Baixo', 33], teclado: ['Teclado', 0], bateria: ['Bateria', 'percussion'] };
const MAX = 400, mod = (n) => ((n % 12) + 12) % 12;

/* ---------- acorde: quais notas ele tem ---------- */
const PIECE = /maj|min|dim|aug|sus[24]?|add|ø|[°º]|7M|M7|7\+(?!\d)|[#b+-](?:13|11|[24569])|(?:13|11|5)[+-](?!\d)|13|11|69|6\/9|[245679]|m|M|[+-]|[(),/\s]/gy;
/** -> { nome, tonica, baixo, notas: [0-11], precisa: [0-11], quinta, certo } ou null quando não é acorde. Números sem a palavra seguem o uso brasileiro: D9 tem a nona e não a sétima. */
export function acorde(nome) {
  nome = String(nome).trim(); if (/^\([^()]*\)$/.test(nome)) nome = nome.slice(1, -1);
  const m = /^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/.exec(nome);
  if (!m || !isChord(nome)) return null;
  let terca = 4, quinta = 7, setima = null, certo = true, add = false, dim = false, end = 0;
  const mais = new Set();
  PIECE.lastIndex = 0;
  for (let p; (p = PIECE.exec(m[2])); end = PIECE.lastIndex) {
    const t = p[0];
    if (/^[(),/\s]$|^M$/.test(t)) continue;
    if (t === 'm' || t === 'min' || t === '-') terca = 3;
    else if (t === 'dim' || /^[°º]$/.test(t)) { terca = 3; quinta = 6; dim = true; }
    else if (t === 'ø') { terca = 3; quinta = 6; setima = 10; }
    else if (t === 'aug' || t === '+') quinta = 8;
    else if (t === 'sus' || t === 'sus4') terca = 5;
    else if (t === 'sus2') terca = 2;
    else if (t === 'add') add = true;
    else if (['maj', '7M', 'M7', '7+'].includes(t)) setima = 11;
    else if (t === '7') setima ??= dim ? 9 : 10;
    else if (t === '6') mais.add(9);
    else if (t === '69' || t === '6/9') { mais.add(9); mais.add(2); }
    else if (t === '5') { if (m[2] === '5') terca = null; }
    else if (t === '4') { if (terca === 4 && !add) terca = 5; else mais.add(5); }
    else if (t === '11') mais.add(5);
    else if (t === '2' || t === '9') mais.add(2);
    else if (t === '13') mais.add(9);
    else { // alterada: b5, #5, 5-, b9, #9, #11, b13
      const up = /[#+]/.test(t), n = t.replace(/\D/g, '');
      if (n === '5') quinta = up ? 8 : 6; else if (n === '9' || n === '2') mais.add(up ? 3 : 1); else if (n === '11' || n === '4') mais.add(up ? 6 : 4); else if (n === '13' || n === '6') mais.add(up ? 10 : 8); else certo = false;
    }
  }
  if (end !== m[2].length) certo = false;
  const r = pitch(m[1]), baixo = m[3] ? pitch(m[3]) : r, uniq = (l) => [...new Set(l.filter((x) => x !== null).map((x) => mod(r + x)))];
  // A quinta justa é a única nota que se pode deixar de fora sem mudar o acorde.
  const notas = uniq([0, terca, quinta, setima, ...mais]), precisa = uniq([0, terca, quinta === 7 && terca !== null ? null : quinta, setima, ...mais]);
  return { nome, tonica: r, baixo, notas, precisa, quinta, certo, nona: /^9$/.test(m[2]) && !m[3] };
}

/* ---------- afinação ---------- */
const PADRAO = [40, 45, 50, 55, 59, 64]; // da corda grave para a aguda
/** "E A D G B E" ou "Drop D" -> alturas da grave para a aguda; null quando não dá para entender. */
function cordas(texto) {
  const t = String(texto || '').trim();
  if (!t) return PADRAO;
  if (/^drop\s*d$/i.test(t)) return [38, ...PADRAO.slice(1)];
  if (/^(padr[aã]o|standard)\b/i.test(t)) return PADRAO;
  const n = (t.match(/[A-G][#b]?/gi) || []).map((x) => pitch(x[0].toUpperCase() + x.slice(1)));
  if (n.length !== 6 || t.replace(/[A-G][#b]?/gi, '').replace(/[\s,-]/g, '')) return null;
  return n.map((p, i) => PADRAO[i] + mod(p - PADRAO[i] + 6) - 6);
}
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const nota = (midi, bemol) => (bemol ? FLAT : SHARP)[mod(midi)] + (Math.floor(midi / 12) - 1);

/* ---------- desenho no braço: lista da corda grave para a aguda, null = não toca ---------- */
function cabe(f, tun, ac) {
  const used = f.filter((x) => x > 0), low = Math.min(...used), sound = f.map((x, i) => (x === null ? null : tun[i] + x)).filter((x) => x !== null);
  if (sound.length < 2 || used.some((x) => x > 15) || (used.length && Math.max(...used) - low > 3)) return false;
  const first = f.findIndex((x) => x === low), barre = used.filter((x) => x === low).length > 1 && !f.slice(first).includes(0);
  if (used.filter((x) => x > low).length + (barre ? 1 : used.filter((x) => x === low).length) > 4) return false;
  const pcs = new Set(sound.map(mod)), third = mod(ac.tonica + 4);
  return mod(Math.min(...sound)) === ac.baixo && [...pcs].every((p) => p === ac.baixo || ac.notas.includes(p)) && ac.precisa.every((p) => pcs.has(p) || (ac.nona && p === third));
}
/** Primeiro a posição conhecida pelo app, a mesma desenhada na cifra; sem ela, procura uma que caiba na mão e tenha as notas certas. */
export function desenho(ac, tun = PADRAO) {
  const off = tuned(tun.map((x) => SHARP[mod(x)]).join(' ')), known = tun.length === 6 && tun.slice(1).every((x, i) => x - PADRAO[i + 1] === off) && frets(transpose(ac.nome, -off));
  if (known) {
    const f = known.map((x, i) => (x === null || i ? x : x + off - (tun[0] - PADRAO[0])));
    if (f.every((x) => x === null || x >= 0) && cabe(f, tun, ac)) return f;
  }
  const ok = new Set([...ac.notas, ac.baixo]); let best = null, top = Infinity;
  for (let p = 1; p <= 11; p++) {
    const opts = tun.map((t) => { const l = [null]; if (ok.has(mod(t))) l.push(0); for (let x = p; x < p + 4; x++) if (ok.has(mod(t + x))) l.push(x); return l; }), f = [];
    const walk = (i) => {
      if (i < tun.length) { for (const x of opts[i]) { f[i] = x; walk(i + 1); } return; }
      const a = f.findIndex((x) => x !== null), b = f.findLastIndex((x) => x !== null), n = f.filter((x) => x !== null).length, hole = b - a + 1 - n;
      if (n < Math.min(4, Math.max(3, ac.precisa.length)) || hole > 1 || a > 3) return;
      const used = f.filter((x) => x > 0), s = (used.length ? Math.min(...used) : 0) * 0.9 + hole * 2.5 + (6 - n) * 1.1 + used.length * 0.35 + (used.length > 1 ? Math.max(...used) - Math.min(...used) : 0) * 0.5 + (p > 4 && f.includes(0) ? 3 : 0) + (ac.notas.some((x) => !f.some((y, j) => y !== null && mod(tun[j] + y) === x)) ? 0.8 : 0);
      if (s < top && cabe(f, tun, ac)) { top = s; best = [...f]; }
    };
    if (p * 0.9 > top) break;
    walk(0);
  }
  return best;
}
/** Tônica, quinta e oitava nas cordas graves. */
function power(ac, tun) {
  let best = null;
  for (const s of [0, 1]) {
    const r = mod(ac.tonica - tun[s]), at = (i, n) => tun[s] + r + n - tun[i], q = at(s + 1, ac.quinta), o = at(s + 2, 12);
    if (q < 0 || Math.abs(q - r) > 4) continue;
    const f = tun.map(() => null); f[s] = r; f[s + 1] = q; if (o >= 0 && Math.max(r, q, o) - Math.min(...[r, q, o].filter(Boolean), 99) <= 3) f[s + 2] = o;
    if (!best || r < best.r) best = { r, f };
  }
  return best?.f ?? null;
}

/* ---------- ordem dos acordes ---------- */
const NADA = /^N\.?C\.?$/i;
/** "G D | Em C 2x" -> compassos. Sem barras, um acorde por compasso (`livre`). */
function ler(texto, estranhos) {
  const words = String(texto || '').replace(/[–—]/g, '-').replace(/\s-+\s|-(?=[A-G])/g, ' ').replace(/\|/g, ' | ').trim().split(/\s+/).filter(Boolean), livre = !words.includes('|'), out = [];
  let cur = [], mark = 0, since = 0;
  const push = () => { if (cur.length) out.push(cur); cur = []; };
  for (let w of words) {
    w = w.replace(/^[,;]+|[,;]+$/g, '');
    const n = /^\(?(?:x(\d{1,2})|(\d{1,2})x)\)?$/i.exec(w);
    if (w === '|' || !w) { push(); continue; }
    if (w === '¦') { push(); mark = out.length; continue; } // linha nova da cifra: o "2x" do fim repete só ela; sozinho na linha, tudo desde a repetição anterior
    if (n) { push(); const block = out.slice(mark < out.length ? mark : since), k = Math.min(16, Number(n[1] || n[2])); for (let i = 1; i < k; i++) out.push(...block); mark = since = out.length; continue; }
    if (w === '%') { if (cur.length) cur.push(cur.at(-1)); else if (out.length) out.push(out.at(-1)); continue; }
    if (w.split('(').length > w.split(')').length) w = w.replace('(', ''); else if (w.split(')').length > w.split('(').length) w = w.replace(/\)$/, '');
    if (NADA.test(w)) cur.push(null); else if (isChord(w)) cur.push(w); else { if (/[\p{L}\d]/u.test(w)) estranhos.add(w); continue; }
    if (livre) push();
  }
  push();
  return { compassos: out, livre };
}
const chave = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\([^)]*\)|\bx?\d+x?\b/g, ' ').replace(/[^a-z]+/g, ' ').trim();
/** Partes da cifra, na ordem em que aparecem. */
function partesDaCifra(cifra) {
  const out = []; let now = null;
  for (const l of parseSheet(cifra || '')) {
    if (l.kind === 'section') out.push((now = { parte: l.text, acordes: '' }));
    else if (l.kind === 'line') { if (!now) out.push((now = { parte: '', acordes: '' })); now.acordes += ` ¦ ${l.parts.map((p) => `${p.chord} ${/[\p{L}]/u.test(p.text.replace(/\b\d*x\d*\b|N\.?C\.?/gi, '')) ? '' : p.text}`).join(' ')}`; }
  }
  return out.map((p) => ({ ...p, acordes: p.acordes.trim() }));
}

/* ---------- duração em semicolcheias ---------- */
const VALOR = [[16, '1'], [12, '2', 1], [8, '2'], [6, '4', 1], [4, '4'], [3, '8', 1], [2, '8'], [1, '16']];
/** Eventos [{ ini, dur, notas: [texto], liga: [texto], props }] de um compasso em alphaTex; os vazios viram pausa. */
function escrever(eventos, tam) {
  const out = []; let pos = 0;
  const put = (dur, notas, liga, props = '') => { let first = true; while (dur > 0) { const [v, t, dot] = VALOR.find(([x]) => x <= dur), p = [dot && 'd', first && props].filter(Boolean).join(' '), n = first ? notas : liga; out.push(`${!n ? 'r' : n.length > 1 ? `(${n.join(' ')})` : n[0]}.${t}${p ? `{${p}}` : ''}`); dur -= v; first = false; } };
  for (const e of eventos) { if (e.ini > pos) put(e.ini - pos); put(e.dur, e.notas, e.liga, e.props); pos = e.ini + e.dur; }
  if (pos < tam) put(tam - pos);
  return out.join(' ');
}
const texto = (s) => String(s ?? '').replace(/[\\"\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

export function montarBase({ titulo = '', bpm, tom = '', compasso = '', estrutura = [], cifra = '', afinacao = '', duracao = 0 } = {}, { instrumento = 'banda', estilo = '' } = {}) {
  const avisos = ['Base gerada com os acordes da música. Não é a tablatura da gravação: o ritmo é um padrão simples.'], estranhos = new Set();
  const inst = ESTILOS[instrumento] ? instrumento : 'banda', jeito = ESTILOS[inst].some(([k]) => k === estilo) ? estilo : ESTILOS[inst][0][0];

  /* partes: a estrutura manda; o que ela não diz vem da cifra ou de outra parte com o mesmo nome */
  const vazio = { compassos: [], livre: true }, tem = (l) => l.compassos.some((b) => b.some(Boolean));
  const daCifra = partesDaCifra(cifra).map((p) => ({ parte: p.parte, inicio: null, lida: p.acordes ? ler(p.acordes, estranhos) : vazio }));
  const daEstrutura = (Array.isArray(estrutura) ? estrutura : []).filter((x) => x && (x.parte || x.acordes)).map((x) => ({ parte: String(x.parte || ''), inicio: x.inicio === null || x.inicio === undefined || x.inicio === '' || !Number.isFinite(Number(x.inicio)) ? null : Number(x.inicio), lida: ler(x.acordes, estranhos) }));
  const completar = (lista, fontes) => lista.map((p) => { if (tem(p.lida) || !chave(p.parte)) return p; const o = fontes.find((x) => tem(x.lida) && chave(x.parte) === chave(p.parte)); return o ? { ...p, lida: o.lida, de: o.parte } : p; });
  let partes = completar(daEstrutura, [...daEstrutura, ...daCifra]);
  if (!partes.some((p) => tem(p.lida))) partes = completar(daCifra, daCifra).filter((p) => p.lida.compassos.length || p.parte);
  if (!partes.some((p) => tem(p.lida))) return null;
  const copias = partes.filter((p) => p.de && p.de !== p.parte).map((p) => `“${p.parte}”`);
  if (copias.length) avisos.push(`Sem acordes próprios, ${copias.join(', ')} ${copias.length > 1 ? 'usam' : 'usa'} os de uma parte com o mesmo nome.`);
  const mudas = partes.filter((p) => !p.lida.compassos.length);
  if (mudas.length) avisos.push(`Sem acordes conhecidos, ${mudas.map((p) => `“${p.parte}”`).join(', ')} ${mudas.length > 1 ? 'ficaram' : 'ficou'} em silêncio.`);

  /* andamento e compasso */
  const sig = /(\d{1,2})\s*\/\s*(1|2|4|8|16)\b/.exec(compasso || ''), num = sig && Number(sig[1]) > 0 ? Number(sig[1]) : 4, den = sig && Number(sig[1]) > 0 ? Number(sig[2]) : 4;
  const tam = num * 16 / den, tercos = den === 8 && num % 3 === 0 && num > 3, batida = tercos ? 6 : 16 / den; // em semicolcheias
  if (!sig) avisos.push('Compasso não informado: usei 4/4.'); else if (/\d+\/\d+.*\d+\/\d+/.test(compasso)) avisos.push(`A música muda de compasso; a base fica toda em ${num}/${den}.`);
  const dado = Number(String(bpm ?? '').replace(',', '.')), temBpm = dado >= 20 && dado <= 400, pulso = temBpm ? dado : 90, tempo = Math.round(tercos ? pulso * 1.5 : pulso), seg = tam / 4 * 60 / (tercos ? pulso * 1.5 : pulso);
  if (!temBpm) avisos.push('BPM não informado: usei 90.'); else if (tercos) avisos.push(`Em ${num}/${den}, o BPM foi lido como o da semínima pontuada.`);

  /* compassos de cada parte: pelo horário, quando a pesquisa diz onde cada uma começa */
  const bars = []; let porHora = false, apertou = 0, soltos = false, cortou = false, zero = null, base = 0;
  partes.forEach((p, i) => {
    let ciclo = p.lida.compassos.length ? p.lida.compassos : [[null]], n = ciclo.length;
    const next = partes[i + 1] ? partes[i + 1].inicio : duracao > 0 ? duracao : null, dur = temBpm && p.inicio !== null && next !== null && next > p.inicio ? next - p.inicio : 0;
    if (dur) {
      porHora = true;
      if (zero === null) { zero = p.inicio; base = bars.length; }
      n = Math.max(1, Math.round((next - zero) / seg) + base - bars.length); // o arredondamento de uma parte não empurra as seguintes
      if (p.lida.livre && ciclo.length > n + 1) { const k = ciclo.length > n * 2 + 1 ? 4 : 2, junto = []; for (let j = 0; j < ciclo.length; j += k) junto.push(ciclo.slice(j, j + k).flat()); ciclo = junto; apertou = Math.max(apertou, k); } else if (p.lida.livre && p.lida.compassos.length) soltos = true;
      const voltas = Math.max(1, Math.round(n / ciclo.length));
      if (Math.abs(n - voltas * ciclo.length) <= 1) n = voltas * ciclo.length;
    } else { zero = null; if (p.lida.livre && p.lida.compassos.length) soltos = true; }
    for (let j = 0; j < n; j++) { if (bars.length >= MAX) { cortou = true; break; } bars.push({ secao: j ? '' : texto(p.parte), inicio: !j, acordes: ciclo[j % ciclo.length] }); }
  });
  if (soltos) avisos.push('Sem barras de compasso na cifra, cada acorde dura um compasso.');
  if (apertou) avisos.push(`Em alguma parte os acordes não caberiam um por compasso: ficaram ${apertou} em cada um, por estimativa.`);
  if (porHora) avisos.push('A quantidade de compassos foi calculada pelo horário de cada parte e pelo BPM.');
  if (cortou) avisos.push(`A base parou em ${MAX} compassos.`);

  /* cada acorde com começo e duração dentro do compasso */
  const lidos = new Map(), ac = (nome) => { if (!lidos.has(nome)) lidos.set(nome, nome && acorde(nome)); return lidos.get(nome); };
  for (const b of bars) {
    const u = b.acordes.length <= tam / batida && tam % batida === 0 ? batida : b.acordes.length <= tam / 2 ? 2 : 1, total = Math.floor(tam / u), list = b.acordes.slice(0, total), each = Math.floor(total / list.length), sobra = total - each * list.length;
    let ini = 0;
    b.partes = list.map((nome, j) => { const dur = j === list.length - 1 ? tam - ini : (each + (j < sobra ? 1 : 0)) * u, x = { ac: ac(nome), ini, dur }; ini += dur; return x; });
  }
  const meio = [...lidos.values()].filter((a) => a && !a.certo).map((a) => a.nome);
  if (meio.length) avisos.push(`Entendi só uma parte de ${meio.join(', ')}: confira ${meio.length > 1 ? 'esses acordes' : 'esse acorde'}.`);
  if (estranhos.size) avisos.push(`Não reconheci como acorde: ${[...estranhos].slice(0, 6).join(', ')}.`);

  const tun = cordas(afinacao) || PADRAO, grave = tun.slice(0, 4).map((x) => x - 12), chaveTom = /^[A-G][#b]?m?(?![a-z])/.exec(tom || '')?.[0] || guessKey(partes.map((p) => p.lida.compassos.flat().filter(Boolean).join(' ')).join('\n')), bemol = flats(chaveTom);
  if (!cordas(afinacao)) avisos.push('Não entendi a afinação da música: usei a comum (E A D G B E).');
  const armadura = (() => { const m = /^([A-G][#b]?)(m)?$/.exec(chaveTom || ''), nomes = { maior: ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], menor: ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'] }; return m ? `\\ks ${nomes[m[2] ? 'menor' : 'maior'][pitch(m[1])]}${m[2] ? 'minor' : 'major'}` : ''; })();

  /* ---------- faixas ---------- */
  /** Toca o padrão por cima dos acordes do compasso: quem troca no meio de um toque ganha um toque novo. */
  const sobre = (b, toques, fazer) => toques.flatMap(([ini, dur, x]) => b.partes.filter((p) => p.ac && p.ini < ini + dur && p.ini + p.dur > ini).map((p) => { const a = Math.max(ini, p.ini); return fazer(p.ac, { ini: a, dur: Math.min(ini + dur, p.ini + p.dur) - a }, a === p.ini && a !== ini ? 'd' : x, a === p.ini); }).filter(Boolean));
  const cada = (passo, x) => Array.from({ length: Math.ceil(tam / passo) }, (_, i) => [i * passo, Math.min(passo, tam - i * passo), x]);
  const nomeia = () => { let said; return (a, novo) => { const r = novo && a.nome !== said ? `ch "${texto(a.nome)}"` : ''; if (novo) said = a.nome; return r; }; };
  const perdidos = new Set();
  function trastes(tipo, estiloDela) {
    const memo = new Map(), forma = (a) => { if (!memo.has(a.nome)) { memo.set(a.nome, estiloDela === 'power' ? power(a, tun) : desenho(a, tun)); if (!memo.get(a.nome)) perdidos.add(a.nome); } return memo.get(a.nome); };
    const nome = nomeia(), N = tun.length, tocar = (f, only) => f.map((x, i) => (x === null || (only && !only.includes(i)) ? null : [x, N - i])).filter(Boolean).reverse(), ev = (e, l, props, fx = '') => ({ ...e, notas: l.map(([x, c]) => `${x}.${c}${fx}`), liga: l.map(([, c]) => `-.${c}`), props: props.filter(Boolean).join(' ') });
    const linhas = bars.map((b) => {
      if (estiloDela === 'dedilhado') return b.partes.flatMap((p) => {
        const f = p.ac && forma(p.ac); if (!f) return [];
        const on = f.flatMap((x, i) => (x === null ? [] : [i])), up = on.slice(1).slice(-3), seq = [on[0], ...[0, 1, 2, 1, 0, 1, 0].map((i) => up[Math.min(i, up.length - 1)])];
        return Array.from({ length: Math.ceil(p.dur / 2) }, (_, i) => ev({ ini: p.ini + i * 2, dur: Math.min(2, p.dur - i * 2) }, tocar(f, [seq[i % 8]]), [!i && nome(p.ac, true)], '{lr}'));
      });
      const toques = estiloDela === 'parados' ? [[0, tam, '']] : estiloDela === 'power' ? cada(2, '') : tercos ? cada(2, '').map(([i, d]) => [i, d, i % 6 === 4 ? 'u' : 'd'])
        : den === 4 && num === 4 ? [[0, 4, 'd'], [4, 2, 'd'], [6, 4, 'u'], [10, 2, 'u'], [12, 2, 'd'], [14, 2, 'u']] : den === 4 ? cada(4, '').flatMap(([i], k) => (k ? [[i, 2, 'd'], [i + 2, 2, 'u']] : [[i, 4, 'd']])) : cada(Math.max(1, 16 / den), 'd');
      return sobre(b, toques, (a, e, x, novo) => { const f = forma(a); if (!f) return null; const l = tocar(f); return ev(e, x === 'u' ? l.slice(0, 4) : l, [x === 'd' ? 'bd' : x === 'u' ? 'bu' : '', nome(a, novo)]); });
    });
    const formas = [...memo].filter(([, f]) => f && estiloDela !== 'power').map(([n, f]) => { const used = f.filter((x) => x > 0), fr = Math.max(...used, 0) > 4 ? Math.min(...used) : 1; return `\\chord {firstfret ${fr}} ("${texto(n)}" ${[...f].reverse().map((x) => x ?? 'x').join(' ')})`; });
    return { cab: ['\\staff {tabs score}', `\\tuning (${[...tun].reverse().map((x) => nota(x, bemol)).join(' ')})`, ...formas], linhas };
  }
  function graves(estiloDela) {
    const nome = nomeia();
    /** Posição mais perto da pestana; `perto` = a nota anterior, para a mão não passear. */
    const casa = (pc, perto) => { let best; grave.forEach((t, i) => { for (let f = mod(pc - t); f < 13; f += 12) { const c = perto ? Math.abs(t + f - grave[perto.i] - perto.f) + Math.abs(f - perto.f) * 1.5 * (f ? 1 : 0.3) : f + i * 2.2; if (!best || c < best.c) best = { i, f, c }; } }); return best; };
    const ev = (e, p, props = '') => ({ ...e, notas: [`${p.f}.${4 - p.i}`], liga: [`-.${4 - p.i}`], props });
    return { cab: ['\\staff {tabs score}', `\\tuning (${[...grave].reverse().map((x) => nota(x, bemol)).join(' ')})`, '\\clef F4'], linhas: bars.map((b) => (estiloDela === 'colcheias' ? sobre(b, cada(2, ''), (a, e, x, novo) => ev(e, casa(a.baixo), nome(a, novo))) : b.partes.filter((p) => p.ac).flatMap((p) => {
      const r = casa(p.ac.baixo), n = nome(p.ac, true);
      if (estiloDela !== 'quinta' || p.dur < 8) return [ev(p, r, n)];
      const q = casa(p.ac.baixo !== p.ac.tonica ? p.ac.tonica : mod(p.ac.tonica + p.ac.quinta), r), d = tercos ? Math.ceil(p.dur / 12) * 6 : Math.ceil(p.dur / 8) * 4;
      return [ev({ ini: p.ini, dur: d }, r, n), ev({ ini: p.ini + d, dur: p.dur - d }, q)];
    }))) };
  }
  function teclas(estiloDela) {
    const nome = nomeia(); let centro = 64;
    /** A inversão mais perto da anterior: a mão quase não sai do lugar. */
    const mao = (a) => { const pcs = [...a.notas].sort((x, y) => x - y); let best, d = Infinity; pcs.forEach((_, i) => { for (const o of [48, 60]) { const l = pcs.map((__, j) => pcs[(i + j) % pcs.length] + o + (i + j >= pcs.length ? 12 : 0)), c = l.reduce((x, y) => x + y) / l.length, e = Math.abs(c - centro) + Math.abs(c - 64) * 0.4 + (l[0] < 53 ? 20 : 0); if (e < d) { d = e; best = l; } } }); centro = best.reduce((x, y) => x + y) / best.length; return best; };
    const ev = (e, l, props = '') => ({ ...e, notas: l.map((x) => nota(x, bemol)), liga: l.map((x) => `${nota(x, bemol)}{t}`), props });
    let last; const cima = bars.map((b) => sobre(b, estiloDela === 'ritmo' ? cada(batida < 4 ? 4 : batida, '') : [[0, tam, '']], (a, e, x, novo) => { if (novo) last = mao(a); return ev(e, last, nome(a, novo)); }));
    return { cab: ['\\staff {score}', '\\clef G2'], linhas: cima, outra: { cab: ['\\staff {score}', '\\clef F4'], linhas: bars.map((b) => b.partes.filter((p) => p.ac).map((p) => ev(p, [36 + mod(p.ac.baixo)]))) } };
  }
  function pecas(estiloDela) {
    const em = new Map(), put = (t, x) => { if (t < tam) em.set(t, [...(em.get(t) || []), x]); }, tempos = cada(tercos ? 6 : 4, '').map(([i]) => i), quatro = num === 4 && den === 4;
    for (let t = 0; t < tam; t += 2) put(t, estiloDela === 'dance' && !tercos && t % 4 === 2 ? 'HiHatOpen' : 'HiHatClosed');
    if (estiloDela === 'lenta') { put(0, 'KickHit'); put(quatro ? 8 : tempos.length > 1 ? tempos.at(-1) : tam, 'SnareHit'); }
    else tempos.forEach((t, i) => { const caixa = tempos.length === 3 ? i > 0 : i % 2 === 1; if (!caixa || estiloDela === 'dance') put(t, 'KickHit'); if (caixa) put(t, 'SnareHit'); });
    if (estiloDela === 'rock' && quatro) put(10, 'KickHit');
    return { cab: ['\\staff {score}', '\\articulation defaults', '\\clef neutral'], linhas: bars.map((b) => [...em].sort(([x], [y]) => x - y).map(([t, l]) => ({ ini: t, dur: Math.min(2, tam - t), notas: !t && b.inicio ? l.map((x) => (/^HiHat/.test(x) ? 'CrashHighHit' : x)) : l }))) };
  }
  const faixas = Object.entries(inst === 'banda' ? BANDA[jeito] : { [inst]: jeito }).map(([k, e]) => [k, k === 'baixo' ? graves(e) : k === 'teclado' ? teclas(e) : k === 'bateria' ? pecas(e) : trastes(k, e)]);
  if (perdidos.size) avisos.push(`Não achei uma posição que caiba na mão para ${[...perdidos].join(', ')}: ${perdidos.size > 1 ? 'esses acordes ficaram' : 'esse acorde ficou'} em silêncio no braço.`);

  let primeira = true;
  const pauta = (f, drums) => { const first = primeira; primeira = false; return [...f.cab, ...(drums || !armadura ? [] : [armadura]), f.linhas.map((l, i) => [first && !i && `\\ts (${num} ${den})`, first && bars[i].secao && `\\section "${bars[i].secao}"`, escrever(l, tam)].filter(Boolean).join(' ')).join(' |\n')].join('\n'); };
  const tex = [`\\title "${texto(titulo) || 'Base'}"`, '\\subtitle "Base gerada pelos acordes"', `\\tempo ${tempo}`, ...faixas.map(([k, f]) => [`\\track "${FAIXA[k][0]}" { instrument ${FAIXA[k][1]} }`, pauta(f, k === 'bateria'), f.outra && pauta(f.outra)].filter(Boolean).join('\n'))].join('\n');
  return { tex, avisos, compassos: bars.length };
}
