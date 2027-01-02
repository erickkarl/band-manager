// Tablatura em texto (e|--0--2--|), do jeito que as pessoas copiam e colam, vira alphaTex, o texto que o alphaTab abre.
// Puro, sem tela: roda no navegador e no Node. O texto não diz quanto dura cada nota: o ritmo é estimado pela distância entre elas.
import { isChord } from './cifra.js';

/* ---------- notas e afinações ---------- */
const NOTA = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, BEMOL = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const classe = (n) => (NOTA[n[0].toUpperCase()] + (n[1] === '#' ? 1 : n[1] === 'b' ? -1 : 0) + 12) % 12;
const arruma = (n) => n[0].toUpperCase() + (n[1] || '');
const GUITARRA = [64, 59, 55, 50, 45, 40, 35, 30];
/** Afinações conhecidas por número de cordas, da aguda para a grave. A primeira é a suposta quando o texto não diz nada. */
const BASES = {
  4: [[43, 38, 33, 28], [64, 59, 55, 50], [69, 64, 60, 67], [74, 71, 67, 62]], // baixo, guitarra sem as graves, ukulele, cavaquinho
  5: [[43, 38, 33, 28, 23], [48, 43, 38, 33, 28], [64, 59, 56, 52, 47], [62, 59, 55, 50, 67]], // baixo, baixo com dó agudo, viola caipira, banjo
  6: [GUITARRA.slice(0, 6)], 7: [GUITARRA.slice(0, 7)], 8: [GUITARRA],
};
const BAIXO = { 4: [BASES[4][0]], 5: BASES[5].slice(0, 2), 6: [[48, 43, 38, 33, 28, 23], GUITARRA.slice(0, 6).map((x) => x - 12)], 7: [GUITARRA.slice(0, 7).map((x) => x - 12)], 8: [GUITARRA.map((x) => x - 12)] };
const passo = (nome, midi) => ((classe(nome) - (midi % 12) + 18) % 12) - 6;
/** Nomes viram alturas: cada corda fica na oitava mais próxima da afinação conhecida que combina melhor. */
function alturas(nomes, bases = BASES[nomes.length]) {
  let melhor = { soma: Infinity, midi: [] };
  for (const b of bases) { const d = nomes.map((n, i) => passo(n, b[i])), soma = d.reduce((a, x) => a + Math.abs(x), 0); if (soma < melhor.soma) melhor = { soma, midi: b.map((m, i) => m + d[i]) }; }
  return melhor;
}
const padrao = (n) => BASES[n][0].map((m) => BEMOL[m % 12]);
const nomeMidi = (m) => BEMOL[m % 12] + (Math.floor(m / 12) - 1);
/** "EADGBE", "E A D G B e", "Drop D", "meio tom abaixo" -> nomes da aguda para a grave, ou uma mudança a aplicar depois. */
function afinacaoEscrita(t) {
  const soltas = t.match(/(?<![A-Za-z#])[A-Ga-g][#b]?\d?(?:\s*[\s,\-/|>]\s*[A-Ga-g][#b]?\d?){3,7}(?![A-Za-z#])/), juntas = t.match(/(?<![A-Za-z])(?:[A-G][#b]?){3,7}(?:[A-G][#b]?|e)(?![A-Za-z])/);
  const achadas = (soltas || juntas)?.[0].match(/[A-Ga-g][#b]?/g);
  if (achadas) return { nomes: achadas.map(arruma).reverse() };
  const drop = /\bdrop\s*-?\s*([A-G](?:#|b)?)(?![a-z])/i.exec(t);
  if (drop) return { drop: arruma(drop[1]) };
  const abaixo = /(\d\s*(?:e\s*meio|1\/2)|1\/2|½|meio|um|half|whole|full|\d)\s*-?\s*(?:tom|tons|step|passo)s?/i.exec(t);
  if (abaixo) { const q = abaixo[1].toLowerCase(), n = /^(?:1\/2|½|meio|half)$/.test(q) ? 1 : /^(?:um|whole|full)$/.test(q) ? 2 : parseInt(q, 10) * 2 + (/meio|1\/2/.test(q.slice(1)) ? 1 : 0); return { tons: /acima|\bup\b/i.test(t) ? n : -n }; }
  return /padr[ãa]o|standard|normal/i.test(t) ? { tons: 0 } : null;
}
function aplicaAfinacao(a, n) {
  if (a.nomes) return a.nomes.length === n ? a.nomes : null;
  const base = BASES[n][0], desce = a.drop ? ((classe(a.drop) - 2 + 12) % 12 || 12) - 12 : a.tons, nomes = base.map((m) => BEMOL[(m + desce + 24) % 12]);
  if (a.drop) nomes[n - 1] = a.drop;
  return nomes;
}

/* ---------- bateria ---------- */
const PECA = {};
for (const [midi, nomes] of Object.entries({
  42: 'HH H HC CHH CH CHIMBAL CHIMBAU HIHAT HI-HAT', 46: 'OH HO OHH', 44: 'HF FH HP PH PHH', 38: 'SD S SN SNR SNARE CX CA CAIXA', 37: 'SS RS', 36: 'BD B K KD KICK BASS BB BU BUMBO', 49: 'CC C CR C1 CY CC1 CRASH PR PRATO AT ATAQUE', 57: 'C2 CC2 CR2', 51: 'RD R RC RI RIDE CD CONDUCAO CONDUÇÃO', 53: 'RB',
  48: 'T T1 HT TT TOM TOM1 TH', 47: 'T2 MT TM TOM2', 45: 'T3 LT TOM3', 43: 'FT F T4 F1 FT1 SU SURDO', 41: 'F2 FT2', 55: 'SP SPL SPLASH', 52: 'CN CHINA', 56: 'CB COWBELL', 54: 'TB TAMB',
})) for (const n of nomes.split(' ')) PECA[n] = Number(midi);

/* ---------- ler as linhas ---------- */
const limpa = (t) => String(t ?? '').replace(/\r\n?/g, '\n').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/[\u00a0\u2002-\u200a]/g, ' ').replace(/\t/g, '    ').replace(/[‐‑‒–—−─━]/g, '-').replace(/[│┃¦ǀ]/g, '|').replace(/♯/g, '#').replace(/♭/g, 'b').replace(/×/g, 'x');
const conta = (s, r) => (s.match(r) || []).length;
const firme = (corpo) => { const t = conta(corpo, /\S/g); return t ? conta(corpo, /[-\d|xXoO~]/g) / t : 0; };
/** Separa o que vem depois da última barra ("x4", "(2x)", "deixar soar"). */
function corta(corpo) {
  const fim = corpo.lastIndexOf('|'), resto = corpo.slice(fim + 1);
  if (fim >= 0 && !resto.includes('-') && !/^[xXoO]{3,}\s*$/.test(resto)) return [corpo.slice(0, fim + 1), resto.trim()];
  const i = resto.search(/\s[^-|]*$/);
  return i < 0 ? [corpo, ''] : [corpo.slice(0, fim + 1 + i), resto.slice(i).trim()];
}
/** Uma linha de corda ou de peça da bateria. Devolve nada se for letra, acorde ou recado. */
function lerLinha(l) {
  if (l.length > 2000) return null;
  const monta = (antes, nome, corpo, mais) => { const [c, sobra] = corta(corpo); return { nome, corpo: c, ini: antes, sobra, ...mais }; };
  let m = /^\s*([A-Ga-g][#b]?)(?:[1-5](?=\s*[|:]))?\s*(?:[:)\]]?\s*\|+|:\s*(?=[-\d])|(?=-))(.*)$/.exec(l);
  if (m) {
    const r = monta(l.length - m[2].length, m[1], m[2], { peca: PECA[m[1].toUpperCase()] }), barra = l.slice(0, r.ini).includes('|');
    if (firme(r.corpo) >= 0.5 && (r.corpo.includes('--') || (barra && /[-\d]/.test(r.corpo) && r.corpo.trim().length > 2) || /^[-xXoO|]{4,}$/.test(r.corpo))) return r;
    if (/^ {4,}[ |]*\|$/.test(r.corpo)) return { ...r, corpo: r.corpo.replace(/ /g, '-') }; // corda vazia escrita com espaços
  }
  m = /^(\s*\p{L}[\p{L}\d .ºª]{1,24}:?\s+)([A-G][#b]?|e)\s*\|+(.*)$/u.exec(l); // "Intro: e|---0---|"
  if (m) { const r = monta(l.length - m[3].length, m[2], m[3], { antes: m[1].trim().replace(/:$/, '') }); if (firme(r.corpo) >= 0.6 && r.corpo.includes('--')) return r; }
  m = /^\s*(\p{L}[\p{L}\d-]{0,8}?(?: ?\d)?)\s*(?:[:)]?\s*\|+|:\s*(?=-)|(?=--))(.*)$/u.exec(l);
  if (m) {
    const nome = m[1].trim(), peca = PECA[nome.toUpperCase().replace(' ', '')], r = monta(l.length - m[2].length, nome, m[2], { peca, batida: true }), c = r.corpo.replace(/[\s|]/g, '');
    if (c.length > 3 && /^[-xXoO@#fdgbBrRsScCkw*+.=:&~>^(){}\d%vtTlL]+$/.test(c) && conta(c, /[-xXoO]/g) / c.length >= 0.7 && (peca || l.includes('|'))) return r;
  }
  m = /^\s*\|*/.exec(l);
  const r = monta(m[0].length, '', l.slice(m[0].length)), moldura = m[0].includes('|') && r.corpo.endsWith('|');
  return r.corpo.trim().length >= (moldura ? 4 : 8) && r.corpo.includes(moldura ? '-' : '--') && firme(r.corpo) >= 0.7 && /^[-\d(xX~/\\<[{*:]/.test(r.corpo) ? r : null;
}
const REPETE = /(?:^|[^\p{L}\d])(?:x\s*(\d{1,2})|(\d{1,2})\s*x|(\d{1,2})\s*(?:vezes|times))(?![\p{L}\d])/iu;
function vezesDe(t) { const m = REPETE.exec(t || ''), n = m ? Number(m[1] || m[2] || m[3]) : /\b(?:repete|repetir|repeat|bis)\b/i.test(t || '') ? 2 : 0; return n > 1 ? Math.min(n, 50) : 0; }
const PARTE = /^(?:intro|introdu|verso|estrofe|pr[ée][- ]|refr|chorus|verse|bridge|ponte|solo|final|outro|coda|parte|interl[úu]dio|instrumental|passagem|riff|base)[^|]{0,40}$/i;
function parteDe(l) {
  const t = l.trim(), m = /^\{\s*\w+\s*:\s*([^}]{1,60})\}$/.exec(t) || /^\[([^\]]{1,60})\](.*)$/.exec(t);
  const cru = m && !isChord(m[1].trim()) ? m[1] : !m && PARTE.test(t) && t.split(/\s+/).length <= 5 ? t : '';
  const nome = cru.replace(/[(\s]+(?:x\s*\d{1,2}|\d{1,2}\s*(?:x|vezes|times))(?![\p{L}\d])\s*\)?/iu, ' ').replace(/[:\s]+$/, '').trim();
  return nome ? { nome, vezes: vezesDe(t) } : null;
}

/* ---------- blocos de cordas ---------- */
const mesmos = (g, p) => g.length > p && g.length % p === 0 && g.every((l, i) => l.nome && l.nome === g[i % p].nome);
/** Linhas seguidas podem ser mais de um bloco colado no outro. */
function divide(g, n) {
  if (g.some((l) => l.nome)) g = g.filter((l) => l.nome || /\d/.test(l.corpo)); // riscos de enfeite no meio das cordas
  const fatia = (p) => Array.from({ length: g.length / p }, (_, i) => g.slice(i * p, i * p + p));
  for (let p = 4; p <= 8; p++) if (mesmos(g, p)) return fatia(p);
  if (g.length <= 8) return [g];
  if (!g.some((l) => l.nome)) { const p = [n, 6, 4, 7, 5, 8].find((x) => x && g.length % x === 0); return p ? fatia(p) : [g]; }
  const out = [[]];
  g.forEach((l, i) => { if (out.at(-1).length >= 4 && l.nome === g[0].nome && g[i + 1]?.nome === g[1].nome) out.push([]); out.at(-1).push(l); });
  return out;
}
const naoEnfeite = (c) => c.replace(/[|\s]/g, '').length > 0;
/** Corta uma linha nas barras de compasso. Sinais de repetição (|: :| |* *| e, com `bolinha`, |o o|) viram marca, não nota. */
function segmentos(corpo, bolinha) {
  const out = []; let de = 0;
  const poe = (ate) => {
    let t = corpo.slice(de, ate);
    if (naoEnfeite(t)) { const abre = /^\s*[:*•]/.test(t) || (bolinha && /^o-/.test(t)), fecha = /(?:^|[-\s:])[:*•]\s*$|\d:\s*$/.test(t) || (bolinha && /-o$/.test(t)); if (abre) t = t.replace(/[:*•o]/, '-'); if (fecha) t = t.replace(/[:*•o](\s*)$/, '-$1'); out.push({ ini: de, t, abre, fecha }); }
  };
  for (const m of corpo.matchAll(/\|(?:\s*\|)*/g)) { poe(m.index); de = m.index + m[0].length; }
  poe(corpo.length);
  return out;
}
const moda = (xs) => { const c = new Map(); for (const x of xs) c.set(x, (c.get(x) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0]; }, mdc = (a, b) => (b ? mdc(b, a % b) : a);

/** Notas de uma corda, compasso por compasso. A ligação (5h7, 5/7) atravessa a barra. */
function lerCorda(segs, corda, estranho) {
  const notas = segs.map(() => []);
  let ant = null, fim = -99, liga = -99, desliza = null, marca = {}, fantasma = false;
  const nova = (i, s, n, tam) => {
    const em = s.ini + i, nota = { corda, col: i, ...n, ...(tam > 1 && { dois: true }), ...(fantasma && { fantasma: true }), ...marca };
    marca = {};
    if (desliza && em - desliza.em <= 3) { if (desliza.de) desliza.de.liga = 's'; else nota.entra = desliza.sobe ? 'baixo' : 'cima'; } else if (desliza?.de) desliza.de.sai = desliza.sobe ? 'cima' : 'baixo';
    if (ant && em - liga <= 4) ant.liga = 'h';
    desliza = null; liga = -99; ant = nota; fim = em + tam;
    return nota;
  };
  segs.forEach((s, k) => {
    for (let i = 0; i < s.t.length; i++) {
      const c = s.t[i], resto = s.t.slice(i), em = s.ini + i, perto = ant && em - fim <= 1;
      if (/\d/.test(c)) {
        const dois = c !== '0' && /\d/.test(s.t[i + 1] || '') && Number(c + s.t[i + 1]) <= 24;
        notas[k].push(nova(i, s, { casa: Number(dois ? c + s.t[i + 1] : c) }, dois ? 2 : 1));
        if (dois) i++;
      } else if (/[xX]/.test(c)) notas[k].push(nova(i, s, { casa: 0, morta: true }, 1));
      else if (/[oO]/.test(c)) { notas[k].push(nova(i, s, { casa: 0 }, 1)); estranho(c, 'li como casa 0 a letra'); }
      else if (/[hHpP]/.test(c)) { if (ant) liga = em; } else if (/[/\\sS]/.test(c)) desliza = { em, sobe: c !== '\\', de: perto ? ant : null };
      else if (/[bB^]/.test(c)) {
        const m = /^[bB^]\(?(1\/2|½|full|\d{1,2})?\)?(-{0,2}[rR]\(?(\d{1,2})?\)?)?/.exec(resto);
        if (!perto) continue;
        const a = m[1], t = Number(a);
        ant.bend = { valor: a === '1/2' || a === '½' ? 2 : t > ant.casa ? Math.min((t - ant.casa) * 2, 12) : 4, solta: Boolean(m[2]) };
        i += m[0].length - 1; fim = em + m[0].length;
      } else if (/[rR]/.test(c)) {
        const m = /^[rR]\(?(\d{1,2})\)?/.exec(resto);
        if (perto && m && Number(m[1]) < ant.casa) { ant.bend = { valor: Math.min((ant.casa - Number(m[1])) * 2, 12), pre: true }; ant.casa = Number(m[1]); i += m[0].length - 1; fim = em + m[0].length; }
      } else if (c === '~' || /[vV]/.test(c)) { if (ant && em - fim <= (c === '~' ? 6 : 1)) { ant.vibrato = true; fim = em + 1; } } else if (c === '(') fantasma = true; else if (c === ')') fantasma = false;
      else if (/[<[{]/.test(c)) { if (/^.\d{1,2}[>\]}]/.test(resto)) marca.harmonico = true; } else if (c === '*') { if (perto) ant.harmonico = true; } else if (/[tT]/.test(c)) { if (/^.\d/.test(resto)) marca.toque = true; else if (perto) ant.toque = true; } else if (c === '%') s.igual = true;
      else if (!/[-=.\s_:>\]}+'"`´,•]/.test(c)) estranho(c, 'não entendi e pulei');
    }
    fantasma = false;
  });
  if (desliza?.de) desliza.de.sai = desliza.sobe ? 'cima' : 'baixo';
  return notas;
}
/** Batidas de uma peça da bateria. No chimbal, "o" é aberto. */
const lerPeca = (segs, peca) => segs.map((s) => [...s.t].flatMap((c, col) => (!/[xXoO@#fdgbBrRsS*]/.test(c) ? [] : [{ col, corda: peca, midi: peca === 42 && /[oO]/.test(c) ? 46 : peca === 51 && /[bB]/.test(c) ? 53 : peca === 38 && c === '@' ? 91 : peca, ...(c === 'g' && { fantasma: true }), ...(/[XO]/.test(c) && { acento: true }) }])));

const lista = (ns) => `${ns.length > 1 ? 'Linhas' : 'Linha'} ${ns.slice(0, 8).join(', ')}${ns.length > 8 ? ' e outras' : ''}`;
/** Um bloco (todas as cordas, no mesmo trecho) vira uma lista de compassos. */
function lerBloco(linhas, bateria, diz) {
  const bolinha = !bateria && linhas.filter((l) => l && /(?:^|\|)o-|-o(?:\||$)/.test(l.corpo)).length > 1, segs = linhas.map((l) => l && segmentos(l.corpo, bolinha)), com = segs.filter(Boolean), q = moda(com.map((s) => s.length));
  const ref = com.find((s) => s.length === q);
  if (!q) return [];
  linhas.forEach((l, i) => { // barras que não batem: corta nas mesmas colunas das outras cordas
    if (!l || segs[i].length === q) return;
    diz('barras', l.num);
    const t = l.corpo.replace(/\|/g, '-');
    segs[i] = ref.map((r, k) => ({ ini: r.ini, t: t.slice(r.ini, k + 1 < q ? ref[k + 1].ini - 1 : undefined), abre: false, fecha: false }));
  });
  const lidas = linhas.map((l, i) => (l ? (bateria ? lerPeca(segs[i], l.peca) : lerCorda(segs[i], i + 1, (c, fez) => diz('estranho', l.num, c, fez))) : null));
  return ref.map((r, k) => {
    const vao = segs.some((s) => s && /\S/.test(s[k].t) && !s[k].t.includes('-')), larg = segs.map((s) => (vao ? s?.[k].t : s?.[k].t.trimEnd())?.length), cheias = larg.filter((x) => x !== undefined), certa = moda(cheias);
    let largura = Math.max(...cheias), torta = cheias.some((x) => x !== certa), notas = lidas.flatMap((x) => x?.[k] || []);
    if (torta) { // casa de dois dígitos sem acertar as outras cordas: cada uma conta como uma coluna
      const extra = lidas.map((x) => (x ? x[k].filter((n) => n.dois).length : 0)), justa = larg.map((x, i) => x - extra[i]).filter((x) => !Number.isNaN(x));
      if (justa.every((x) => x === justa[0])) { largura = justa[0]; torta = false; lidas.forEach((x) => { let d = 0; for (const n of x?.[k] || []) { n.col -= d; if (n.dois) { d++; delete n.dois; } } }); }
      else linhas.forEach((l, i) => { if (l && larg[i] !== certa && segmentos(l.corpo, bolinha).length === q) diz('torta', l.num); });
    }
    const m = { linha: linhas.find(Boolean).num, largura, notas: notas.sort((a, b) => a.col - b.col || a.corda - b.corda), em: linhas.find(Boolean).ini + r.ini };
    if (torta) m.torta = true;
    if (linhas.some((l) => l?.corpo.endsWith('|'))) m.fechada = true;
    if (segs.some((s) => s?.[k].abre)) m.abre = true;
    if (segs.some((s) => s?.[k].fecha)) m.fecha = 2;
    if (!notas.length && segs.some((s) => s?.[k].igual)) m.igual = true;
    return m;
  });
}
/** Trecho sem nenhuma barra: divide pelo espaço mais comum entre as notas, contado como colcheia. */
function semBarras(m) {
  const cols = [...new Set(m.notas.map((n) => n.col))], saltos = cols.slice(1).map((c, i) => c - cols[i]), k = Math.max(1, moda(saltos) || 4), passoBarra = k === 1 ? 16 : 8 * k, ini = Math.min(cols[0] ?? 0, 2), n = Math.round((m.largura - ini) / passoBarra);
  if (n < 2 || cols.length < 9 || (m.fechada && m.largura < 48)) return [m];
  const w = (m.largura - ini) / n;
  return Array.from({ length: n }, (_, i) => {
    const de = Math.round(ini + i * w), ate = i === n - 1 ? m.largura : Math.round(ini + (i + 1) * w);
    return { ...m, largura: ate - de + 1, em: m.em + de - 1, notas: m.notas.filter((x) => (i === 0 || x.col >= de) && (x.col < ate || i === n - 1)).map((x) => ({ ...x, col: x.col - de + 1 })), acordes: m.acordes?.filter((a) => a.col >= de && a.col < ate).map((a) => ({ ...a, col: a.col - de + 1 })), abre: m.abre && i === 0, fecha: i === n - 1 ? m.fecha : 0 };
  });
}
/** Acordes escritos logo acima do bloco caem na nota mais próxima. */
function acordes(linha, compassos) {
  const todas = compassos.flatMap((m) => m.notas.map((n) => ({ m, col: n.col })));
  if (!todas.length) return;
  for (const w of linha.matchAll(/\S+/g)) {
    const nome = w[0].replace(/^\(|\)$/g, '');
    if (!isChord(nome)) continue;
    const perto = todas.reduce((a, n) => (Math.abs(n.m.em + n.col - w.index) <= Math.abs(a.m.em + a.col - w.index) ? n : a));
    (perto.m.acordes ||= []).push({ nome, col: perto.col });
  }
}
const linhaDeAcordes = (l) => { const w = (l || '').trim().split(/\s+/).filter(Boolean); return w.length > 0 && w.some(isChord) && w.every((x) => isChord(x) || /^(?:\||%|-|x\d+|\d+x|\(.*\))$/i.test(x)); };

const NADA = 'Não achei nenhuma linha de tablatura. Cada corda precisa da própria linha, como e|--0--2--|.';
/**
 * Lê uma tablatura colada. Não desenha nem decide o ritmo: isso é do paraTex.
 * -> { ok, erro, avisos, tipo: 'cordas'|'bateria', afinacao: nomes da aguda para a grave, capo, bpm, compasso, linhas, compassos, notas, partes: [{ nome, compasso, linha }], medidas }
 */
export function lerTab(texto) {
  const saida = { ok: false, erro: '', avisos: [], tipo: 'cordas', afinacao: [], capo: 0, bpm: 0, compasso: '', linhas: 0, compassos: 0, notas: 0, partes: [], medidas: [] };
  const falha = (erro) => ({ ...saida, erro });
  const cru = limpa(texto);
  if (!cru.trim()) return falha('Cole a tablatura primeiro.');
  if (cru.length > 400000) return falha('Este texto é grande demais para uma tablatura. Cole uma música por vez.');
  const linhas = cru.split('\n'), lidas = linhas.map((l, i) => { const r = lerLinha(l); return r && { ...r, num: i + 1 }; });

  // cabeçalho: afinação, capotraste, BPM e fórmula de compasso
  let escrita = null;
  linhas.forEach((l, i) => {
    if (lidas[i] || l.length > 300) return;
    const a = /^\W*(?:guitar\s+|standard\s+)?(?:tuning|tuned|afina[çc][ãa]o|afinad[oa])\b\s*[:=-]*\s*(.*)$/i.exec(l);
    if (a) escrita ||= afinacaoEscrita(a[1]) || (/standard tuning/i.test(l) ? { tons: 0 } : null); else if (/\bdrop\s*-?\s*[A-G](?:#|b)?(?![a-z])/i.test(l)) escrita ||= afinacaoEscrita(l);
    if (/(?:^|[|\s[])1(?:\.|ª|º)[^|\d]*(?:\||2(?:\.|ª|º))/.test(l) && /\b2(?:\.|ª|º)/.test(l) && /[|[]/.test(l) && [1, 2, 3].some((k) => lidas[i + k])) saida.avisos.push(`Linha ${i + 1}: parece ter 1ª e 2ª vez. O app não lê isso: os dois finais tocam um depois do outro.`);
    const c = /\bcapo(?:traste)?\b\D{0,20}?(\d{1,2})/i.exec(l); if (c && Number(c[1]) <= 12) saida.capo ||= Number(c[1]);
    const b = /\b(?:bpm|tempo|andamento)\b\W{0,4}(\d{2,3})(?![\d/])/i.exec(l) || /\b(\d{2,3})\s*bpm\b/i.exec(l); if (b && Number(b[1]) >= 30 && Number(b[1]) <= 300) saida.bpm ||= Number(b[1]);
    const f = /\b(?:compasso|time|signature|tempo|f[óo]rmula)\b\D{0,16}(\d{1,2})\s*\/\s*(\d{1,2})\b/i.exec(l); if (f && formula(`${f[1]}/${f[2]}`)) saida.compasso ||= `${f[1]}/${f[2]}`;
  });

  // blocos: linhas de corda seguidas. Se o texto veio com uma linha em branco entre cada corda, junta.
  const agrupa = (pula) => { const gs = []; let g = null, vazias = 0; lidas.forEach((l, i) => { if (l) { if (!g || vazias > pula) gs.push(g = []); g.push(l); vazias = 0; } else if (linhas[i].trim()) g = null; else vazias++; }); return gs; };
  const batida = (g) => g.every((l) => l.nome && (l.peca || l.batida)) && g.some((l) => l.peca) && (g.some((l) => l.batida) || (!g.some((l) => /\d/.test(l.corpo)) && g.some((l) => /[oO]/.test(l.corpo))));
  const nEscrito = escrita?.nomes?.length;
  const prepara = (gs) => gs.flatMap((g) => (batida(g) ? [g] : divide(g.filter((l) => !l.batida), nEscrito))).filter((g) => g.length);
  let blocos = prepara(agrupa(0));
  if (!blocos.some((g) => g.length >= 4 || batida(g))) { const juntos = prepara(agrupa(1)); if (juntos.some((g) => g.length >= 4)) blocos = juntos; }
  const tambores = blocos.filter(batida), cordas = blocos.filter((g) => !batida(g));
  if (!blocos.length) return falha(NADA);
  const compassosDe = (g) => segmentos(g[0].corpo).length, soma = (gs) => gs.reduce((a, g) => a + compassosDe(g), 0);
  const certos = cordas.filter((g) => g.length >= 4 && g.length <= 8);
  const bateria = soma(tambores) > soma(certos);
  saida.tipo = bateria ? 'bateria' : 'cordas';
  const fora = (g, motivo) => { if (g.some((l) => /[\dxXoO]/.test(l.corpo))) saida.avisos.push(`Linha ${g[0].num}: ${motivo} Ficou de fora.`); };

  let n = 0, nomes = [], escolhidos, virada = false;
  if (bateria) { escolhidos = tambores.map((g) => ({ g, linhas: g })); cordas.forEach((g) => fora(g, 'este trecho é de instrumento de corda e o resto é de bateria.')); }
  else {
    tambores.forEach((g) => fora(g, 'este trecho é de bateria e o resto é de instrumento de corda.'));
    const peso = new Map(); for (const g of certos) peso.set(g.length, (peso.get(g.length) || 0) + compassosDe(g));
    n = [...peso].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] || 0;
    const sobe = (g) => g.map((l) => arruma(l.nome));
    const comNome = certos.find((g) => g.length === n && g.every((l) => l.nome));
    if (!n) { // só trechos com poucas cordas: aceita se os nomes disserem quais são
      const grande = cordas.find((g) => g.length > 8), curto = cordas.find((g) => g.length < 4);
      if (!cordas.some((g) => g.some((l) => /[\dxX]/.test(l.corpo)))) return falha(NADA);
      if (!cordas.some((g) => encaixa(g, padrao(6)))) return falha(grande ? `Linha ${grande[0].num}: há ${grande.length} linhas de corda seguidas. Separe cada trecho com uma linha em branco.` : `Linha ${curto[0].num}: este trecho tem ${curto.length === 1 ? 'só 1 linha de corda' : `só ${curto.length} linhas de corda`}. Cole todas as cordas ou escreva o nome de cada uma no começo da linha.`);
      n = 6;
    }
    let guitarra = null; // "B G D A E": guitarra sem uma das cordas de fora, e não um baixo afinado de outro jeito
    if (comNome && n < 6 && alturas(sobe(comNome)).soma && alturas(sobe(comNome).reverse()).soma) {
      guitarra = encaixa(comNome, padrao(6)) ? (g) => encaixa(g, padrao(6)) : encaixa([...comNome].reverse(), padrao(6)) ? (g) => encaixa([...g].reverse(), padrao(6)) : null;
      if (guitarra) { saida.avisos.push(`Linha ${comNome[0].num}: só há ${n} cordas (${sobe(comNome).join(' ')}). Entendi como guitarra ou violão de 6, com as outras vazias.`); n = 6; }
    }
    nomes = comNome && !guitarra ? sobe(comNome) : null;
    const doCabecalho = escrita && aplicaAfinacao(escrita, n);
    if (escrita && !doCabecalho) saida.avisos.push(`A afinação escrita tem ${escrita.nomes.length} cordas e a tablatura tem ${n}. Usei ${nomes ? 'os nomes das linhas' : 'a afinação comum'}.`);
    if (nomes) { // cordas escritas da grave para a aguda
      const ao = [...nomes].reverse();
      if (alturas(ao).soma + 4 < alturas(nomes).soma) { virada = true; nomes = ao; saida.avisos.push('As cordas estavam escritas da grave para a aguda. Virei para a ordem normal.'); }
    }
    const nominais = nomes && alturas(nomes).soma === 0; // e|B|G|D|A|E costuma ser só costume: o cabeçalho manda
    if (doCabecalho && (!nomes || nominais)) { const ao = [...doCabecalho].reverse(); nomes = alturas(ao).soma + 4 < alturas(doCabecalho).soma ? ao : doCabecalho; }
    if (!nomes) { nomes = padrao(n); if (certos.length && !guitarra) saida.avisos.push(`As cordas estão sem nome. Usei a afinação comum: ${[...nomes].reverse().join(' ')}.`); }
    const ref = comNome && !guitarra ? sobe(comNome) : padrao(n); if (virada) ref.reverse();
    escolhidos = [];
    for (const g of cordas) {
      if (g.length === n) { escolhidos.push({ g, linhas: virada ? [...g].reverse() : g }); continue; }
      const cheia = g.length < n && (guitarra?.(g) || encaixa(g, ref));
      if (cheia) escolhidos.push({ g, linhas: cheia }); else fora(g, g.length > 8 ? `há ${g.length} linhas de corda seguidas. Separe cada trecho com uma linha em branco.` : `este trecho tem ${g.length} linha${g.length > 1 ? 's' : ''} de corda e o resto da tablatura tem ${n}.`);
    }
  }

  const erros = { barras: new Set(), torta: new Set(), estranho: new Map() };
  const diz = (tipo, num, c, fez) => { if (tipo === 'estranho') { const k = `${fez} “${c}”`; erros.estranho.set(k, (erros.estranho.get(k) || new Set()).add(num)); } else erros[tipo].add(num); };
  let parte = null, lido = 0, espera = 0, anterior = null;
  const medidas = saida.medidas;
  for (const b of escolhidos) {
    const de = Math.min(...b.g.map((l) => l.num)) - 1, ate = Math.max(...b.g.map((l) => l.num));
    for (let i = lido; i < de; i++) { // textos entre os blocos
      if (!linhas[i].trim() || lidas[i]) continue;
      const p = parteDe(linhas[i]), so = !p && /^\W*(?:x\s*\d+|\d+\s*x|\d+\s*vezes|(?:repete|repetir|repeat|bis)\b.{0,16})\W*$/i.test(linhas[i]) && vezesDe(linhas[i]);
      if (p) parte = { ...p, linha: i + 1 }; else if (so) { if (anterior && i - anterior.ate <= 1) anterior.vezes ||= so; else espera = so; }
    }
    lido = ate;
    const antes = b.g[0].antes; if (antes) parte = { nome: antes, vezes: 0, linha: b.g[0].num };
    const ms = lerBloco(b.linhas.map((l) => (l && bateria && !l.peca ? null : l)), bateria, diz);
    if (bateria) for (const l of b.g) if (!l.peca) saida.avisos.push(`Linha ${l.num}: não conheço a peça “${l.nome}”. Ficou de fora.`);
    saida.linhas += b.g.length;
    if (!ms.length) continue;
    const cima = linhaDeAcordes(linhas[de - 1]) ? linhas[de - 1] : !linhas[de - 1]?.trim() && linhaDeAcordes(linhas[de - 2]) ? linhas[de - 2] : ''; if (cima) acordes(cima, ms);
    anterior = { ms, ate, vezes: vezesDe(b.g.map((l) => l.sobra).filter(Boolean).join(' ')) || espera }; espera = 0;
    if (parte) { ms[0].parte = parte.nome; ms[0].parteVezes = parte.vezes; ms[0].parteLinha = parte.linha; parte = null; }
    ms.bloco = anterior; b.ms = ms;
  }
  for (let i = lido; anterior && i < Math.min(linhas.length, lido + 2); i++) if (/^\W*(?:x\s*\d+|\d+\s*x|\d+\s*vezes|(?:repete|repetir|repeat|bis)\b.{0,16})\W*$/i.test(linhas[i])) anterior.vezes ||= vezesDe(linhas[i]);
  const feitos = escolhidos.filter((b) => b.ms);
  const corrido = feitos.length > 0 && feitos.every((b) => b.ms.length === 1) && feitos.some((b) => semBarras(b.ms[0]).length > 1);
  if (corrido) saida.avisos.push('O texto não tem barras de compasso. Os compassos foram estimados pelo espaço entre as notas.');
  for (const b of feitos) {
    const ms = corrido ? semBarras(b.ms[0]) : b.ms, { vezes } = b.ms.bloco;
    if (vezes) { const f = ms.findLast((m) => m.fecha); if (f) f.fecha = vezes; else { ms[0].abre = true; ms.at(-1).fecha = vezes; } }
    for (const m of ms) { m.comecaBloco = m === ms[0]; medidas.push(m); }
  }
  // "%" repete o compasso de antes
  medidas.forEach((m, i) => { if (m.igual && i) { const a = medidas[i - 1]; m.notas = a.notas.map((x) => ({ ...x })); m.largura = a.largura; } });
  // fim de repetição sem começo: vale desde o início do bloco
  for (let i = 0, aberto = -1, bloco = 0; i < medidas.length; i++) { const m = medidas[i]; if (m.comecaBloco) bloco = i; if (m.abre) aberto = i; if (m.fecha) { if (aberto < 0) medidas[bloco].abre = true; aberto = -1; bloco = i + 1; } delete m.comecaBloco; }
  const ini = medidas.map((m, i) => (m.parte ? i : -1)).filter((i) => i >= 0);
  ini.forEach((i, k) => { // "[Refrão] x2" repete a parte toda
    const m = medidas[i], fim = (ini[k + 1] ?? medidas.length) - 1, trecho = medidas.slice(i, fim + 1);
    if (m.parteVezes) { if (trecho.some((x) => x.abre || x.fecha)) saida.avisos.push(`Linha ${m.parteLinha}: “${m.parte}” se repete ${m.parteVezes} vezes, mas já há repetição dentro dela. Deixei só a de dentro.`); else { m.abre = true; medidas[fim].fecha = m.parteVezes; } }
    saida.partes.push({ nome: m.parte, compasso: i, linha: m.parteLinha }); delete m.parteVezes; delete m.parteLinha;
  });

  saida.compassos = medidas.length; saida.notas = medidas.reduce((a, m) => a + m.notas.length, 0); saida.afinacao = nomes;
  if (!saida.notas) return { ...saida, medidas: [], erro: `Linha ${escolhidos[0]?.g[0].num || blocos[0][0].num}: achei as cordas, mas nenhuma nota nelas.` };
  if (medidas.length > 2000) return { ...saida, medidas: [], erro: 'Esta tablatura tem compassos demais. Cole uma música por vez.' };
  if (erros.barras.size) saida.avisos.push(`${lista([...erros.barras])}: as barras de compasso não batem com as das outras cordas. Confira esse trecho.`);
  if (erros.torta.size) saida.avisos.push(`${lista([...erros.torta])}: comprimento diferente das outras cordas. As notas desse trecho podem ter saído do lugar.`);
  for (const [k, ns] of erros.estranho) saida.avisos.push(`${lista([...ns])}: ${k}.`);
  saida.avisos.push('O ritmo foi estimado pela distância entre as notas no texto. Confira ouvindo.');
  return { ...saida, ok: true };
}
/** Trecho só com algumas cordas: coloca cada uma no lugar pelo nome. "E" maiúsculo é a grave, "e" minúsculo a aguda. */
function encaixa(g, nomes) {
  if (!g.length || g.some((l) => !l.nome || l.batida)) return null;
  const lugar = nomes.map(() => null), ordem = g.at(-1).nome === 'E' || g[0].nome !== 'e' ? -1 : 1;
  let p = ordem < 0 ? nomes.length : -1;
  for (const l of ordem < 0 ? [...g].reverse() : g) { do p += ordem; while (p >= 0 && p < nomes.length && classe(nomes[p]) !== classe(l.nome)); if (p < 0 || p >= nomes.length) return null; lugar[p] = l; }
  return lugar;
}

/* ---------- ritmo ---------- */
// Uma semibreve = 192 partes: dá para contar semifusas (3) e tercinas (16) sem fração.
const INTEIRA = 192, FIGURAS = [[192, 1, 0], [144, 2, 1], [96, 2, 0], [72, 4, 1], [48, 4, 0], [36, 8, 1], [24, 8, 0], [18, 16, 1], [12, 16, 0], [9, 32, 1], [6, 32, 0], [3, 64, 0]];
const TERCINAS = { 64: 0.8, 32: 0.4, 16: 0.15, 8: 0.45 };
function formula(t) { const m = /^\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*$/.exec(t || ''); return m && Number(m[1]) >= 1 && Number(m[1]) <= 16 && [2, 4, 8, 16].includes(Number(m[2])) ? [Number(m[1]), Number(m[2])] : null; }
/** Distâncias iguais no texto deveriam virar tempos iguais. Devolve a parte que não virou. */
function desigual(cs, pos) { const v = new Map(); let fora = 0; for (let i = 1; i < cs.length; i++) { const d = cs[i] - cs[i - 1], p = pos[i] - pos[i - 1]; if (!v.has(d)) v.set(d, p); else if (v.get(d) !== p) fora++; } return fora / cs.length; }
/** Onde cada coluna com nota cai no compasso. Testa grades e folgas e fica com a mais simples que explica as distâncias. */
function encaixaRitmo(m, barra, folga, ritmo, composto) {
  let cols = [...new Set(m.notas.map((n) => n.col))].sort((a, b) => a - b);
  const troca = new Map(cols.map((c) => [c, c]));
  if (m.torta) for (let i = 1; i < cols.length; i++) { // bloco torto: colunas vizinhas em cordas diferentes são o mesmo ataque
    const a = new Set(m.notas.filter((n) => troca.get(n.col) === cols[i - 1]).map((n) => n.corda));
    if (cols[i] - cols[i - 1] === 1 && m.notas.every((n) => n.col !== cols[i] || !a.has(n.corda))) { troca.set(cols[i], cols[i - 1]); cols.splice(i--, 1); }
  }
  const n = cols.length, unidades = [...new Set([barra, ...(composto ? [72] : []), 96, 48, 24, 12, 6, 3])].filter((u) => barra % u === 0), ter = [64, 32, 16, 8].filter((u) => barra % (3 * u) === 0 && !composto);
  const dar = (pos, u, tercina) => ({ em: new Map([...troca].map(([c, d]) => [c, pos[cols.indexOf(d)] * u])), u: tercina ? u : 0 });
  if (ritmo === 'igual') { const u = [...unidades.map((x) => [x, false]), ...ter.map((x) => [x, true])].filter(([x]) => barra / x >= n).sort((a, b) => b[0] - a[0] || a[1] - b[1]), exata = u.find(([x]) => barra / x === n) || u.find(([, t]) => !t); return dar(cols.map((_, i) => i), ...exata); }
  const miuda = Number(ritmo) > 0 ? INTEIRA / Number(ritmo) : 0;
  const duplas = new Set(m.notas.filter((x) => x.dois).map((x) => troca.get(x.col))), estreita = (c) => c - cols.filter((d) => d < c && duplas.has(d) && !cols.includes(d + 1)).length;
  const jeitos = [[cols, m.largura]]; if (duplas.size) jeitos.push([cols.map(estreita), estreita(m.largura)]);
  let melhor = null;
  for (const [cs, larg] of jeitos) for (const ini of new Set([Math.min(folga, cs[0]), cs[0] <= 3 ? cs[0] : 0, 0, Math.min(1, cs[0]), Math.min(2, cs[0])])) for (const e of [0, -1, 1, 2]) for (const [u, t] of [...unidades.map((x) => [x, 0]), ...(n >= 3 ? ter.map((x) => [x, TERCINAS[x]]) : [])]) {
    const q = barra / u, k = (larg - ini + e) / q;
    if (k <= 0) continue;
    const pos = cs.map((c) => Math.round((c - ini) / k));
    if (pos.at(-1) >= q || pos.some((p, i) => i && p <= pos[i - 1]) || (t && pos.every((p) => p % 2 === 0))) continue;
    const erro = cs.reduce((a, c, i) => a + Math.abs((c - ini) / k - pos[i]) * k, 0) / n;
    const custo = erro * 1.2 + 0.12 * Math.log2(q) + (u < 12 && !t ? 0.25 : 0) + t + Math.abs(e) * 0.08 + (ini === Math.min(folga, cs[0]) ? 0 : 0.1) + desigual(cs, pos) * 0.8 + (t && erro > 0.25 ? 0.3 : 0) + (!t && !composto && n > 2 && pos[1] - pos[0] === 3 && pos.every((p, i) => p === pos[0] + 3 * i) ? 0.2 : 0) + (miuda && (u < miuda || t) ? 10 : 0);
    if (!melhor || custo < melhor.custo - 1e-9) melhor = { custo, pos, u, t };
  }
  // distâncias exatas que só não enchem o compasso ("-0-0-3-3-2-" em 4/4): mantém as distâncias e a última nota soa até o fim
  const k = cols.slice(1).reduce((a, c, i) => mdc(a, c - cols[i]), 0);
  if (n >= 3 && k) { const ini = cols[0] <= folga ? cols[0] : cols[0] % k || k, pos = cols.map((c) => Math.ceil((c - ini) / k)), u = unidades.find((x) => pos.at(-1) < barra / x), q = barra / u, custo = 0.12 * Math.log2(q) + 0.15 + (u < 12 ? 0.25 : 0) + (1 - (pos.at(-1) + 1) / q) * 0.4 + (miuda && u < miuda ? 10 : 0); if (u && (!melhor || custo < melhor.custo - 1e-9)) melhor = { custo, pos, u, t: 0 }; }
  if (melhor) return dar(melhor.pos, melhor.u, melhor.t > 0);
  const u = unidades.find((x) => barra / x >= n); // notas apertadas demais para o espaço: em ordem, uma atrás da outra
  return dar(cols.map((_, i) => i), u, false);
}
/** Duração em figuras: [[partes, figura, pontos, tercina]], somando exatamente o pedido. */
function figuras(de, ate, u, quebradas) {
  const out = [], g = 3 * u;
  const simples = (t) => { while (t > 0) { const f = FIGURAS.find(([x]) => x <= t); out.push([f[1], f[2], false]); t -= f[0]; } };
  while (de < ate) {
    const i = g ? Math.floor(de / g) : 0;
    if (g && quebradas.has(i)) {
      const fim = Math.min(ate, (i + 1) * g), t = fim - de;
      if (t === g) simples(t); else { const f = FIGURAS.find(([x]) => x === t * 1.5); out.push([f[1], 0, true]); }
      de = fim;
    } else { let fim = ate; if (g) for (const q of quebradas) if (q * g > de) fim = Math.min(fim, q * g); simples(fim - de); de = fim; }
  }
  return out;
}

/* ---------- escrever o alphaTex ---------- */
const TIMBRE = { guitarra: [27, 'Guitarra'], violao: [25, 'Violão'], baixo: [33, 'Baixo'], voz: [27, 'Voz'], teclado: [27, 'Teclado'], sopro: [27, 'Sopro'], outro: [27, 'Cordas'] };
const aspas = (t) => `"${String(t || '').replace(/["\\]/g, "'").replace(/\s+/g, ' ').trim().slice(0, 200)}"`;
const chaves = (l) => (l.length ? `{${l.join(' ')}}` : '');
function efeitos(n, primeira, ultima) {
  const e = [];
  if (primeira) {
    if (n.fantasma) e.push('g'); if (n.acento) e.push('ac'); if (n.harmonico) e.push('nh'); if (n.vibrato) e.push('v'); if (n.entra) e.push(n.entra === 'baixo' ? 'sib' : 'sia');
    if (n.bend) { const v = n.bend.valor; e.push(n.bend.pre ? `be (prebendrelease 0 ${v} 60 0)` : n.bend.solta ? `be (bendrelease 0 0 30 ${v} 60 0)` : `be (bend 0 0 60 ${v})`); }
  }
  if (ultima) { if (n.liga) e.push(n.liga === 'h' ? 'h' : 'sl'); else if (n.sai) e.push(n.sai === 'cima' ? 'sou' : 'sod'); }
  return chaves(e);
}
function compassoTex(m, barra, folga, ritmo, composto, bateria) {
  const { em, u } = encaixaRitmo(m, barra, folga, ritmo, composto), ataques = new Map();
  for (const n of m.notas) { const t = em.get(n.col), a = ataques.get(t) || ataques.set(t, []).get(t), i = a.findIndex((x) => (bateria ? x.midi === n.midi : x.corda === n.corda)); if (i < 0) a.push(n); }
  const tempos = [...ataques.keys()].sort((a, b) => a - b), quebradas = new Set(u ? tempos.filter((t) => t % (3 * u)).map((t) => Math.floor(t / (3 * u))) : []), cifras = new Map();
  for (const c of m.acordes || []) { const perto = m.notas.reduce((a, n) => (Math.abs(n.col - c.col) < Math.abs(a.col - c.col) ? n : a)); const t = em.get(perto.col); if (!cifras.has(t)) cifras.set(t, c.nome); }
  const out = [], sufixo = ([f, p, t], mais = []) => `.${f}${chaves([...(p ? ['d'] : []), ...(t ? ['tu 3'] : []), ...mais])}`, pausa = (de, ate) => { for (const f of figuras(de, ate, u, quebradas)) out.push(`r${sufixo(f)}`); };
  if (tempos[0] !== 0) pausa(0, tempos[0] ?? barra);
  tempos.forEach((t, i) => {
    const notas = ataques.get(t), fs = figuras(t, tempos[i + 1] ?? barra, u, quebradas), presas = bateria ? [] : notas.filter((n) => !n.morta);
    fs.forEach((f, k) => {
      const mais = k ? [] : [...(notas.some((n) => n.toque) ? ['tt'] : []), ...(cifras.has(t) ? [`ch ${aspas(cifras.get(t))}`] : [])], ultima = k === fs.length - 1;
      if (k && !presas.length) out.push(`r${sufixo(f)}`);
      else out.push(`(${(k ? presas : notas).map((n) => (bateria ? `${n.midi}` : `${k ? '-' : n.morta ? 'x' : n.casa}.${n.corda}`) + efeitos(n, k === 0, ultima || (n.morta && k === 0))).join(' ')})${sufixo(f, mais)}`);
    });
  });
  return out.join(' ');
}
/**
 * Escreve o alphaTex de uma tablatura lida.
 * ritmo: 'auto' (pela distância), 'igual' (notas do mesmo tamanho dentro do compasso) ou 8 / 16 (nada mais rápido que colcheia / semicolcheia, se couber).
 */
export function paraTex(lida, { titulo = '', bpm = 0, compasso = '', instrumento = '', ritmo = 'auto' } = {}) {
  if (!lida?.ok) throw new Error(lida?.erro || 'Não há tablatura para converter.');
  const bateria = lida.tipo === 'bateria', [num, den] = formula(compasso) || formula(lida.compasso) || [4, 4], barra = num * INTEIRA / den, composto = den === 8 && num % 3 === 0;
  const velocidade = [bpm, lida.bpm].map(Number).find((x) => x >= 20 && x <= 400) || 120;
  let corta_ = 0, cabeca;
  if (bateria) cabeca = `\\track "Bateria"\n\\instrument percussion\n\\clef neutral`;
  else {
    const n = lida.afinacao.length, grave = instrumento === 'baixo' || (!TIMBRE[instrumento] && (n === 4 || n === 5) && alturas(lida.afinacao).midi[0] < 50);
    let midi = alturas(lida.afinacao, grave ? BAIXO[n] : undefined).midi;
    if (n === 4 && /^(?:guitarra|violao)$/.test(instrumento) && midi[0] < 50) midi = midi.map((x) => x + 12); // G D A E de guitarra são as quatro graves dela, não um baixo
    if (grave && n === 6 && lida.afinacao.join() === padrao(6).join() && lida.medidas.every((m) => m.notas.every((x) => x.corda > 2))) { corta_ = 2; midi = midi.slice(2); } // baixo escrito só com parte das cordas
    const [programa, nome] = TIMBRE[instrumento] || TIMBRE[grave ? 'baixo' : 'guitarra'];
    cabeca = `\\track ${aspas(nome)}\n\\instrument ${programa}\n\\tuning (${midi.map(nomeMidi).join(' ')})${lida.capo ? `\n\\capo ${lida.capo}` : ''}`;
  }
  // mais notas do que um compasso aguenta: divide em dois
  const medidas = lida.medidas.flatMap(function parte(m) {
    const cols = [...new Set(m.notas.map((n) => n.col))].sort((a, b) => a - b);
    if (cols.length <= Math.max(4, barra / 6)) return [m];
    const c = cols[Math.ceil(cols.length / 2)];
    return [...parte({ ...m, largura: c, notas: m.notas.filter((n) => n.col < c), acordes: m.acordes?.filter((a) => a.col < c), fecha: 0 }), ...parte({ ...m, largura: m.largura - c, em: m.em + c, notas: m.notas.filter((n) => n.col >= c).map((n) => ({ ...n, col: n.col - c })), acordes: m.acordes?.filter((a) => a.col >= c).map((a) => ({ ...a, col: a.col - c })), abre: false, parte: '' })];
  });
  const folga = moda(medidas.filter((m) => m.notas.length && m.notas[0].col <= 3).map((m) => m.notas[0].col)) ?? 0, r = ritmo === 'igual' ? 'igual' : Number(ritmo) || 'auto';
  const corpo = medidas.map((m, i) => {
    const x = corta_ ? { ...m, notas: m.notas.map((n) => ({ ...n, corda: n.corda - corta_ })) } : m;
    return [i === 0 && `\\ts (${num} ${den})`, m.parte && `\\section ${aspas(m.parte)}`, m.abre && '\\ro', m.fecha && `\\rc ${m.fecha}`, compassoTex(x, barra, folga, r, composto, bateria)].filter(Boolean).join(' ');
  });
  return `\\title ${aspas(titulo)}\n\\tempo ${velocidade}\n.\n${cabeca}\n${corpo.join(' |\n')}\n`;
}
