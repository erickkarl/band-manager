// As contas do visualizador de tablaturas, sem tela: faixa de cada um, partes, ordem tocada, treino e sincronia com o áudio.

/* ---------- que faixa é de quem ---------- */
const NAME = { voz: /\b(voz|voice|vocals?|vox|canto|lead vocal|sing)/i, baixo: /\b(baixo|bass|bajo)/i, bateria: /\b(bateria|drums?|drumkit|kit)\b/i, percussao: /percuss|conga|tambor/i, teclado: /tecla|piano|key|organ|órgão|synth/i, violao: /viol[aã]o|acoustic|ac\.? ?g|nylon|steel/i, guitarra: /guitar|gtr|lead|rhythm|solo|riff/i, sopro: /sax|trumpet|trompete|flute|flauta|trombone|clarin/i };
const PROGRAM = { teclado: [0, 23], violao: [24, 25], guitarra: [26, 31], baixo: [32, 39], voz: [52, 54], sopro: [56, 79] };
/** Instrumento de uma faixa do arquivo: pelo nome e, sem nome claro, pelo timbre MIDI. */
export function instrumentoDa(t) {
  if (t.isPercussion) return 'bateria';
  return ['voz', 'baixo', 'percussao', 'teclado', 'violao', 'sopro', 'guitarra'].find((k) => NAME[k].test(t.name)) || Object.keys(PROGRAM).find((k) => t.playbackInfo.program >= PROGRAM[k][0] && t.playbackInfo.program <= PROGRAM[k][1]) || 'outro';
}
/** As faixas da pessoa: as do primeiro instrumento dela que aparece no arquivo. */
export function minhasFaixas(tipos, meus) {
  for (const i of meus) { const l = tipos.flatMap((k, n) => (k === i ? [n] : [])); if (l.length) return l; }
  return [];
}

/* ---------- compassos ---------- */
/** Repetições abertas: em que compasso do papel cada compasso tocado cai, e se é a 1ª, 2ª... vez dele. */
export function ordemTocada(indices) {
  const n = new Map();
  return indices.map((bar) => { const occ = n.get(bar) || 0; n.set(bar, occ + 1); return { bar, occ }; });
}
/** Último item que começa em `v` ou antes. */
export function posicao(inicios, v) {
  let a = 0, b = inicios.length - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (inicios[m] <= v) a = m; else b = m - 1; }
  return a;
}
/** Partes da música pelos marcadores do arquivo. Sem marcador, blocos de 8 compassos para ter onde clicar. */
export function partes(marcas, total) {
  const l = marcas.map((nome, i) => ({ nome, de: i })).filter((x) => x.nome);
  if (!l.length) return total <= 8 ? [] : Array.from({ length: Math.ceil(total / 8) }, (_, i) => ({ nome: `${i * 8 + 1} a ${Math.min(total, i * 8 + 8)}`, de: i * 8, ate: Math.min(total, i * 8 + 8) - 1, bloco: true }));
  if (l[0].de > 0) l.unshift({ nome: 'Início', de: 0 });
  return l.map((x, i) => ({ ...x, ate: (l[i + 1]?.de ?? total) - 1 }));
}
/** Onde uma parte soa na ordem tocada: a passagem em que se está ou, fora dela, a primeira. */
export function passagem(ordem, parte, agora = -1) {
  const dentro = (i) => ordem[i] && ordem[i].bar >= parte.de && ordem[i].bar <= parte.ate;
  let de = dentro(agora) ? agora : ordem.findIndex((_, i) => dentro(i));
  if (de < 0) return null;
  while (dentro(de - 1)) de--;
  let ate = de;
  while (dentro(ate + 1)) ate++;
  return { de, ate };
}

/* ---------- treino ---------- */
/** Começa devagar e sobe a cada tantas repetições. Valores em porcentagem. */
export function treino({ de, sobe, cada, ate }) {
  const t = { vel: Math.min(de, ate), vez: 1, cada, ate, volta() {
    if (t.vez < cada || t.vel >= ate) { t.vez++; return false; }
    t.vel = Math.min(ate, t.vel + sobe); t.vez = 1;
    return true;
  } };
  return t;
}
export const limite = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------- transpor ---------- */
/** "1 tom e meio acima", para pôr na tela. */
export function tons(n) {
  const s = Math.abs(n), w = Math.floor(s / 2);
  if (!n) return 'tom do arquivo';
  return `${w ? `${w} ${w > 1 ? 'tons' : 'tom'}${s % 2 ? ' e meio' : ''}` : 'meio tom'} ${n < 0 ? 'abaixo' : 'acima'}`;
}
/** O alphaTab escreve o nome da afinação em inglês. O que não for conhecido fica como está. */
export const nomeAfinacao = (n) => String(n).replace(/^(?:Guitar|Bass) Standard Tuning$/, 'Afinação padrão').replace(/^(?:Guitar|Bass) Tune down (½|1|2) step$/, (_, q) => `Afinação ${q === '½' ? 'meio tom' : q === '1' ? '1 tom' : '2 tons'} abaixo`).replace(/^(?:Guitar|Bass) (Double )?Dropped ([A-G][#b]?) Tuning$/, (_, d, c) => `Afinação Drop ${c}${d ? ' duplo' : ''}`);
const NOS = { 12: [12], 19: [7, 19], 24: [5, 24], 28: [4, 9, 16], 31: [3.2], 34: [2.7, 5.8, 9.6, 14.7], 36: [2.4, 8.2, 17, 21.7] }; // harmônicos naturais: a casa de cada altura
/**
 * Corda e casa de cada nota de uma pauta do alphaTab depois de transpor `n` semitons: Map(nota.id -> { corda (1 = aguda), casa } ou null quando não cabe).
 * Segue a mesma escolha que o alphaTab faz ao desenhar a folha (TabFingering, 1.10), para o braço não apontar outra corda.
 */
export function casasNaFolha(pauta, n) {
  const af = pauta.tuning, total = af.length, capo = pauta.capo || 0, onde = new Map(), solta = (s) => af[total - s]; // aqui as cordas contam da grave, como no alphaTab
  const natural = (k) => k.harmonicType === 1 && k.harmonicValue > 0, teto = (k) => Math.max(24 - capo, k.fret), crua = (k, s) => k.fret + solta(k.string) + n - solta(s);
  const presa = (k) => k.hasBend || k.isContinuedBend || k.vibrato || k.isLeftHandTapped || k.slideInType || [1, 2, 3, 4].includes(k.slideOutType) || k.slideOrigin || (k.hammerPullOrigin && k.hammerPullOrigin.realValue < k.realValue);
  function casaEm(k, s) {
    if (s < 1 || s > total) return NaN;
    if (natural(k)) return [...(NOS[Math.round(k.harmonicPitch + solta(k.string) + n - solta(s))] || [])].sort((a, b) => Math.abs(a - k.harmonicValue) - Math.abs(b - k.harmonicValue))[0] ?? NaN;
    const c = crua(k, s), t = k.isTrill ? k.trillValue + n - capo - solta(s) : 0;
    return k.isDead || (c >= 0 && c <= teto(k) && !(c === 0 && presa(k)) && t >= 0 && t <= teto(k)) ? c : NaN;
  }
  const continua = (k, d) => [k.tieDestination, [1, 2].includes(k.slideOutType) && k.slideTarget, k.isHammerPullOrigin && k.hammerPullDestination].every((x) => !x || (!Number.isNaN(casaEm(x, x.string + d)) && continua(x, d)));
  const media = (l) => { const c = l.map((k) => [k, onde.get(k.id)]).filter(([k, o]) => o && !k.isDead && o.casa > 0); return c.length ? c.reduce((t, [, o]) => t + o.casa, 0) / c.length : 0; };
  for (let v = 0; v < (pauta.bars[0]?.voices.length || 0); v++) for (const b of pauta.bars) for (const beat of b.voices[v]?.beats || []) {
    const usadas = new Set(), falta = new Set(beat.notes), por = (k, s) => { const c = casaEm(k, s), fora = Number.isNaN(c); onde.set(k.id, { s, casa: fora ? crua(k, s) : c, fora }); usadas.add(s); falta.delete(k); };
    for (const k of beat.notes) { const o = (k.isTieDestination && k.tieOrigin) || k.slideOrigin || k.hammerPullOrigin; if (o) { const s = (onde.get(o.id)?.s ?? o.string) + k.string - o.string; por(k, s < 1 || s > total ? k.string : s); } }
    for (const k of beat.notes) if (falta.has(k) && !usadas.has(k.string) && !Number.isNaN(casaEm(k, k.string)) && continua(k, 0)) por(k, k.string);
    while (falta.size) { // da mais aguda para a mais grave, na corda livre mais perto da mão
      const k = [...falta].reduce((a, x) => (x.realValue > a.realValue ? x : a)), mao = media(beat.notes) || (beat.previousBeat ? media(beat.previousBeat.notes) : 0);
      let corda = 0, custo = Infinity;
      for (let s = 1; s <= total; s++) { const c = casaEm(k, s), d = mao > 0 ? Math.abs(c - mao) : c; if (!usadas.has(s) && d < custo && continua(k, s - k.string)) { custo = d; corda = s; } }
      if (!corda) { // não cabe em nenhuma: ocupa a própria corda ou a livre em que a casa passa menos do braço
        const passa = (s) => { const c = crua(k, s); return c < 0 ? -c : Math.max(0, c - teto(k)); }, livres = af.map((_, i) => i + 1).filter((s) => !usadas.has(s));
        corda = livres.includes(k.string) || !livres.length ? k.string : livres.reduce((a, s) => (passa(s) < passa(a) ? s : a));
      }
      por(k, corda);
    }
  }
  return new Map([...onde].map(([id, o]) => [id, o.fora ? null : { corda: total - o.s + 1, casa: o.casa }]));
}

/* ---------- sincronia com um áudio ----------
   `ordem`: compassos na ordem tocada, [{ bar, occ, seminimas, bpm }]. `pontos`: [{ bar, occ, pos, ms }]. */
const chave = (p) => `${p.bar}:${p.occ || 0}`;
/** Em ordem, só com compassos que existem e com o tempo sempre andando para a frente. */
export function arrumar(pontos, ordem) {
  const onde = new Map(ordem.map((o, i) => [chave(o), i])), r = [];
  for (const p of pontos.filter((x) => onde.has(chave(x))).map((x) => ({ bar: x.bar, occ: x.occ || 0, pos: x.pos || 0, ms: Math.round(x.ms), i: onde.get(chave(x)) })).sort((a, b) => a.i + a.pos - b.i - b.pos)) if (!r.length || (p.ms > r.at(-1).ms && p.i + p.pos > r.at(-1).i + r.at(-1).pos)) r.push(p);
  return r.map(({ i, ...p }) => p);
}
/** O áudio pode ter sido medido no dobro ou na metade do andamento do arquivo. */
function andamento(bpm, arquivo) {
  if (!(bpm > 0)) return arquivo || 120;
  if (!(arquivo > 0)) return bpm;
  return [0.5, 1, 2].map((f) => bpm * f).sort((a, b) => Math.abs(Math.log(a / arquivo)) - Math.abs(Math.log(b / arquivo)))[0];
}
/**
 * Sabendo onde começa um compasso, marca os outros: anda pelo andamento e, quando há uma batida medida por perto, encosta nela.
 * `inicio` em ms; `batidas` em segundos.
 */
export function preencher(ordem, { inicio, batidas = [], bpm = 0, desde = 0 }) {
  const real = andamento(bpm, ordem[desde]?.bpm), vao = 60000 / (bpm > 0 ? bpm : real), bat = batidas.map((b) => b * 1000).sort((a, b) => a - b);
  const perto = (t, folga) => { if (!bat.length) return null; const i = posicao(bat, t), m = [bat[i], bat[i + 1]].filter((x) => x !== undefined).sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0]; return Math.abs(m - t) <= folga ? m : null; };
  let t = perto(inicio, vao * 0.35) ?? inicio, ritmo = 1;
  return ordem.slice(desde).map((o, i, l) => {
    const p = { bar: o.bar, occ: o.occ, pos: 0, ms: Math.round(t) };
    const dura = o.seminimas * 60000 / (real * ((o.bpm || l[0].bpm || 1) / (l[0].bpm || o.bpm || 1))), alvo = t + dura * ritmo, b = perto(alvo, vao * 0.3), fim = b ?? alvo;
    if (b !== null) ritmo = limite(ritmo * 0.7 + 0.3 * (fim - t) / dura, 0.85, 1.15);
    t = fim;
    return p;
  });
}
/** Depois da última batida marcada à mão, segue no andamento que a pessoa vinha batendo. */
export function completar(pontos, ordem, batidas = []) {
  const l = arrumar(pontos, ordem);
  if (!l.length) return l;
  const i = ordem.findIndex((o) => chave(o) === chave(l.at(-1)));
  if (i >= ordem.length - 1) return l;
  const a = l.at(-5) || l[0], j = ordem.findIndex((o) => chave(o) === chave(a)), batido = ordem.slice(j, i).reduce((s, o) => s + o.seminimas, 0);
  const bpm = batido ? batido * 60000 / (l.at(-1).ms - a.ms) : ordem[i].bpm;
  return [...l, ...preencher(ordem.map((o) => ({ ...o, bpm: o.bpm || bpm })), { inicio: l.at(-1).ms, bpm, desde: i, batidas: [] }).slice(1)];
}
/** Instante (ms) em que um compasso tocado começa, mesmo sem ponto próprio. */
export function tempoDo(pontos, ordem, i) {
  const acum = [0]; for (const o of ordem) acum.push(acum.at(-1) + o.seminimas);
  const l = arrumar(pontos, ordem).map((p) => { const k = ordem.findIndex((o) => chave(o) === chave(p)); return { q: acum[k] + p.pos * ordem[k].seminimas, ms: p.ms }; });
  if (!l.length) return null;
  const q = acum[i];
  if (l.length === 1) return l[0].ms + (q - l[0].q) * 60000 / (ordem[i].bpm || 120);
  const k = limite(l.findIndex((p) => p.q > q) < 0 ? l.length - 1 : l.findIndex((p) => p.q > q), 1, l.length - 1), [a, b] = [l[k - 1], l[k]];
  return a.ms + (q - a.q) * (b.ms - a.ms) / (b.q - a.q);
}
/** Ajuste fino. `alcance`: 'so' (este compasso), 'frente' (deste em diante) ou 'tudo'. Devolve null se um compasso passaria por cima do outro. */
export function ajustar(pontos, ordem, i, ms, alcance = 'so') {
  const l = arrumar(pontos, ordem), onde = (p) => ordem.findIndex((o) => chave(o) === chave(p));
  if (alcance !== 'tudo' && !l.some((p) => onde(p) === i && !p.pos)) l.push({ bar: ordem[i].bar, occ: ordem[i].occ, pos: 0, ms: Math.round(tempoDo(l, ordem, i)) });
  const novo = l.map((p) => { const k = onde(p); return alcance === 'tudo' || (alcance === 'so' ? k === i && !p.pos : k >= i) ? { ...p, ms: p.ms + ms } : p; }), ok = arrumar(novo, ordem);
  return ok.length === novo.length ? ok : null;
}
export const paraAlphaTab = (pontos) => pontos.map((p) => ({ barIndex: p.bar, barOccurence: p.occ || 0, barPosition: p.pos || 0, millisecondOffset: p.ms }));

/** Recados juntos por compasso. */
export function porCompasso(recados) {
  const m = new Map();
  for (const r of recados) m.set(r.bar, [...(m.get(r.bar) || []), r]);
  return m;
}
