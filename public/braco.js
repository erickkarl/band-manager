// Instrumento ao vivo: mostra em desenho o que está soando (braço de cordas, teclado ou bateria).
// O desenho é montado uma vez. A cada nota só mudam classes e posições, então aguenta dezenas de trocas por segundo.
import { h } from './ui.js';

const SVG = 'http://www.w3.org/2000/svg';
function s(tag, props, ...filhos) { const e = document.createElementNS(SVG, tag); for (const k in props) e.setAttribute(k, props[k]); for (const f of filhos) if (f) e.append(f); return e; }
const escreve = (el, t) => { if (el.textContent !== t) el.textContent = t; };
const poe = (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); };

const CIFRA = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], NOMES = ['Dó', 'Dó#', 'Ré', 'Ré#', 'Mi', 'Fá', 'Fá#', 'Sol', 'Sol#', 'Lá', 'Lá#', 'Si'];
export const nomeNota = (midi, modo = 'cifra') => (Number.isFinite(midi) ? (modo === 'nome' ? NOMES : CIFRA)[((Math.round(midi) % 12) + 12) % 12] : '');
/** Primeira casa visível. Só anda quando a mão sai da parte à vista, para o braço não ficar pulando. */
export function janela(ini, visiveis, casas, proximas = [], total = 24) {
  const ultima = Math.max(1, total - visiveis + 1), fim = ini + visiveis - 1;
  const agora = casas.filter((c) => c > 0), depois = proximas.filter((c) => c > 0), cabe = (l) => l.every((c) => c >= ini && c <= fim);
  if (cabe(agora) && cabe(depois)) return ini;
  let todas = [...agora, ...depois];
  if (Math.max(...todas) - Math.min(...todas) >= visiveis) { if (!agora.length || cabe(agora)) return ini; todas = agora; }
  const a = Math.min(...todas), b = Math.max(...todas), novo = b <= visiveis ? 1 : Math.round((a + b - visiveis + 1) / 2); // perto da pestana, mostra a pestana
  return Math.max(1, Math.min(ultima, Math.min(a, novo)));
}

/** Notas de um tempo (Beat) do alphaTab, no formato que o desenho usa. O alphaTab conta as cordas da grave (1) para a aguda. */
export function notasDoTempo(beat) {
  const pauta = beat?.voice?.bar?.staff;
  if (!beat?.notes) return [];
  return beat.notes.map((n) => {
    if (n.isPercussion || pauta?.isPercussion) return { midi: n.getPercussionArticulation?.()?.outputMidiNumber ?? n.realValue };
    const midi = n.realValueWithoutHarmonic ?? n.realValue;
    if (!n.isStringed || !pauta?.tuning?.length) return { midi };
    return { corda: pauta.tuning.length - n.string + 1, casa: n.fret, midi, ...(n.leftHandFinger >= 0 && { dedo: n.leftHandFinger }), ...(n.isDead && { morta: true }) };
  });
}
/** Que desenho serve para uma pauta (Staff) do alphaTab. */
export const daPauta = (staff) => (staff.isPercussion ? { tipo: 'bateria', afinacao: [], capo: 0 } : staff.isStringed ? { tipo: 'cordas', afinacao: [...staff.tuning], capo: staff.capo || 0 } : { tipo: 'teclas', afinacao: [], capo: 0 });

/** Celular deitado: o desenho encolhe para sobrar folha. */
const telaBaixa = () => globalThis.innerHeight <= 500;
/** Acende de novo mesmo quando a nota se repete. */
const calmo = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const pulsa = (el) => { if (!calmo()) el.animate?.([{ opacity: 0.35 }, { opacity: 1 }], { duration: 130, easing: 'ease-out' }); };

/* ---------- braço de cordas ---------- */
function bracoDeCordas(largura, { afinacao, capo, espelho, modo, baixa }) {
  const af = afinacao?.length ? afinacao : [64, 59, 55, 50, 45, 40], n = af.length, zona = 46, TOTAL = 24, topo = baixa ? 11 : 15, vao = baixa ? 17 : n > 6 ? 21 : 24, gordo = baixa ? 16.5 : 21;
  const visiveis = Math.max(5, Math.min(17, Math.floor((largura - zona) / (modo === 'nome' ? 46 : 43)))), casaW = (largura - zona) / visiveis, campo = visiveis * casaW, baixo = topo + (n - 1) * vao, alto = baixo + (baixa ? 9 : 14), altura = alto + (baixa ? 22 : 26), comprido = TOTAL * casaW;
  const x = (c) => (espelho ? comprido - (c - 0.5) * casaW : (c - 0.5) * casaW), traste = (c) => (espelho ? comprido - c * casaW : c * casaW), y = (corda) => topo + (corda - 1) * vao;
  const marca = (tipo) => { const t = s('text', { y: 1 }), d = s('text', { class: 'dedo', x: 15, y: -7 }), caixa = s('rect', { x: -18, y: -gordo / 2, width: 36, height: gordo, rx: gordo / 2 }), dentro = s('g', {}, caixa, t, d), g = s('g', { class: `marca ${tipo}` }, dentro); return { g, t, d, dentro, tipo, chave: '' }; };
  const anda = s('g', { class: 'anda' }), zonaX = espelho ? campo + zona / 2 : zona / 2, fundo = s('g', {}), solta = s('g', { transform: `translate(${zonaX} 0)` });
  for (const c of [3, 5, 7, 9, 15, 17, 19, 21]) anda.append(s('circle', { class: 'ponto', cx: x(c), cy: (topo + baixo) / 2, r: 5 }));
  for (const c of [12, 24]) for (const d of [-1, 1]) anda.append(s('circle', { class: 'ponto', cx: x(c), cy: (topo + baixo) / 2 + d * vao * 1.5, r: 5 }));
  for (let c = 0; c <= TOTAL; c++) anda.append(s('line', { class: c ? 'traste' : 'pestana', x1: traste(c), x2: traste(c), y1: topo - 7, y2: baixo + 7 }));
  for (let c = 1; c <= TOTAL; c++) if (c > capo) { const t = s('text', { class: [3, 5, 7, 9, 12, 15, 17, 19, 21, 24].includes(c) ? 'casa forte' : 'casa', x: x(c), y: alto + 13 }); t.textContent = String(c - capo); anda.append(t); } // com capotraste, a contagem é a da tablatura
  if (capo) anda.append(s('rect', { class: 'capo', x: x(capo) - 5, y: topo - 10, width: 10, height: baixo - topo + 20, rx: 4 }));
  const cordas = af.map((m, i) => { const l = s('line', { class: 'corda', x1: 0, x2: largura, y1: y(i + 1), y2: y(i + 1), 'stroke-width': (1 + i * (2.2 / Math.max(5, n - 1))).toFixed(2) }), t = s('text', { class: 'solta', y: y(i + 1) + 1 }); t.textContent = nomeNota(m + capo, modo); fundo.append(l); solta.append(t); return { l, acesa: false }; });
  const pares = af.map((_, i) => { const p = {}; for (const tipo of ['proxima', 'agora']) { p[tipo] = { presa: marca(tipo), aberta: marca(tipo) }; } for (const tipo of ['proxima', 'agora']) { anda.append(p[tipo].presa.g); p[tipo].aberta.g.setAttribute('transform', `translate(0 ${y(i + 1)})`); solta.append(p[tipo].aberta.g); } return p; });
  const campoSvg = s('svg', { x: espelho ? 0 : zona, y: 0, width: campo, height: altura, class: 'campo' }, anda);
  const svg = s('svg', { viewBox: `0 0 ${largura} ${altura}`, width: largura, height: altura, role: 'img', 'aria-label': `Braço com ${n} cordas${capo ? `, capotraste na casa ${capo}` : ''}` }, s('rect', { class: 'madeira', x: espelho ? -8 : zona, y: topo - 9, width: campo + 8, height: baixo - topo + 18 }), fundo, campoSvg, solta);
  let ini = 0;
  const vai = (c) => { if (c === ini) return; const primeira = !ini; ini = c; const tx = espelho ? campo - comprido + (c - 1) * casaW : -(c - 1) * casaW; if (primeira) anda.style.transition = 'none'; anda.style.transform = `translateX(${tx.toFixed(2)}px)`; if (primeira) requestAnimationFrame?.(() => { anda.style.transition = ''; }); svg.dataset.casa = c; };
  vai(1);
  const acende = (m, nota, corda) => {
    const chave = nota ? `${nota.casa}|${nota.midi}|${nota.dedo ?? ''}|${nota.morta ? 1 : 0}` : '';
    if (m.chave === chave) return;
    m.chave = chave;
    m.g.classList.toggle('on', Boolean(nota));
    if (!nota) return;
    const t = nota.morta ? '×' : nomeNota(nota.midi ?? af[corda - 1] + capo + nota.casa, modo);
    escreve(m.t, t); escreve(m.d, nota.dedo === undefined || nota.casa === 0 ? '' : nota.dedo === 0 ? 'P' : String(nota.dedo));
  };
  return {
    svg,
    mostra(notas, proximas, toca) {
      const por = (l) => { const r = []; for (const x_ of l) if (x_.corda >= 1 && x_.corda <= n && !r[x_.corda]) r[x_.corda] = x_; return r; }, a = por(notas), b = por(proximas), fisica = (x_) => (x_.casa > 0 ? x_.casa + capo : 0);
      vai(janela(ini, visiveis, a.filter(Boolean).map(fisica), b.filter(Boolean).map(fisica), TOTAL));
      for (let c = 1; c <= n; c++) {
        const agora = a[c], prox = b[c] && !(agora && agora.casa === b[c].casa) ? b[c] : null, p = pares[c - 1];
        for (const [tipo, nota] of [['agora', agora], ['proxima', prox]]) {
          const presa = nota?.casa > 0 ? nota : null, m = p[tipo];
          if (presa) poe(m.presa.g, 'transform', `translate(${x(Math.min(TOTAL, presa.casa + capo)).toFixed(1)} ${y(c)})`);
          acende(m.presa, presa, c); acende(m.aberta, nota && !presa ? nota : null, c);
          if (toca && nota && !nota.segue && tipo === 'agora') pulsa((presa ? m.presa : m.aberta).dentro);
        }
        if (cordas[c - 1].acesa !== Boolean(agora)) { cordas[c - 1].acesa = Boolean(agora); cordas[c - 1].l.classList.toggle('on', Boolean(agora)); }
      }
    },
  };
}

/* ---------- teclado ---------- */
const PRETA = [1, 3, 6, 8, 10], ehPreta = (m) => PRETA.includes(m % 12);
/** Oitavas inteiras que cobrem as notas. Cresce para encher a tela e nunca fica com menos de duas. */
export function extensao(menor, maior, largura) {
  let a = Math.max(24, Math.floor(menor / 12) * 12), b = Math.min(108, Math.floor(maior / 12) * 12 + 12); // de dó a dó, sem contar o último
  const brancas = () => (b - a) / 12 * 7;
  for (let sobe = true; (b - a < 24 || largura / brancas() > 46) && (a > 24 || b < 108); sobe = !sobe) { if (sobe && b < 108) b += 12; else if (a > 24) a -= 12; else b += 12; }
  return { de: a, ate: b, tecla: Math.max(21, largura / brancas()) };
}
function teclado(largura, { faixa, modo, baixa }) {
  const { de, ate, tecla } = extensao(faixa[0], faixa[1], largura), alto = baixa ? 84 : largura < 600 ? 92 : 116, altura = alto + 26, teclas = new Map(), anda = s('g', { class: 'anda' }), brancas = s('g', {}), pretas = s('g', {});
  let i = 0;
  for (let m = de; m < ate; m++) {
    const preta = ehPreta(m), w = preta ? tecla * 0.62 : tecla, x = preta ? i * tecla - w / 2 : i * tecla, r = s('rect', { x: x + (preta ? 0 : 0.5), y: 0, width: preta ? w : w - 1, height: preta ? alto * 0.62 : alto, rx: 3 }), t = s('text', { x: x + w / 2, y: preta ? alto * 0.5 : alto - 12 }), g = s('g', { class: `tecla ${preta ? 'preta' : 'branca'}` }, r, t);
    t.textContent = nomeNota(m, modo);
    (preta ? pretas : brancas).append(g); teclas.set(m, { g, meio: x + w / 2 });
    if (m % 12 === 0) { const o = s('text', { class: 'casa forte', x: x + w / 2, y: alto + 15 }); o.textContent = `${nomeNota(m, modo)}${m / 12 - 1}`; anda.append(o); }
    if (!preta) i++;
  }
  anda.append(brancas, pretas);
  const total = i * tecla, svg = s('svg', { viewBox: `0 0 ${largura} ${altura}`, width: largura, height: altura, role: 'img', 'aria-label': `Teclado de ${nomeNota(de, 'nome')} a ${nomeNota(ate - 1, 'nome')}, ${(ate - de) / 12} oitavas` }, anda);
  let acesas = new Set(), apagadas = new Set(), tx = NaN;
  const vai = (v) => { v = Math.max(largura - total, Math.min(0, v)); if (v !== tx) { tx = v; anda.style.transform = `translateX(${v.toFixed(1)}px)`; } };
  vai((largura - total) / 2);
  return {
    svg, de, ate,
    mostra(notas, proximas, toca) {
      const a = new Set(notas.map((x) => x.midi)), b = new Set(proximas.map((x) => x.midi).filter((m) => !a.has(m))), novas = new Set(notas.filter((x) => !x.segue).map((x) => x.midi));
      for (const m of acesas) if (!a.has(m)) teclas.get(m)?.g.classList.remove('on');
      for (const m of apagadas) if (!b.has(m)) teclas.get(m)?.g.classList.remove('proxima');
      for (const m of a) { const t = teclas.get(m); if (!t) continue; if (!acesas.has(m)) t.g.classList.add('on'); if (toca && novas.has(m)) pulsa(t.g); }
      for (const m of b) if (!apagadas.has(m)) teclas.get(m)?.g.classList.add('proxima');
      acesas = a; apagadas = b;
      const xs = [...a].map((m) => teclas.get(m)?.meio).filter((x) => x !== undefined); // só desliza quando a nota sai da tela
      if (total > largura + 1 && xs.length) { const e = Math.min(...xs) + tx, d = Math.max(...xs) + tx; if (e < tecla || d > largura - tecla) vai(largura / 2 - (Math.min(...xs) + Math.max(...xs)) / 2); }
    },
  };
}

/* ---------- bateria ---------- */
// Vista de quem toca. [nome, x, y, rx, ry, prato?, some até ser usada?]
const KIT = {
  ataque: ['Ataque', 84, 28, 42, 15, 1], splash: ['Splash', 178, 18, 30, 11, 1, 1], conducao: ['Condução', 282, 30, 48, 16, 1], china: ['China', 334, 74, 25, 11, 1, 1], chimbal: ['Chimbal', 40, 84, 37, 15, 1], tom1: ['Tom 1', 144, 64, 29, 20], tom2: ['Tom 2', 212, 64, 29, 20],
  caixa: ['Caixa', 98, 126, 36, 24], bumbo: ['Bumbo', 180, 132, 36, 34], surdo: ['Surdo', 264, 122, 41, 28], sino: ['Cowbell', 334, 108, 25, 12, 0, 1], outra: ['Outra', 325, 150, 32, 15, 0, 1],
};
const BATE = {};
for (const [k, l] of Object.entries({ bumbo: [35, 36], caixa: [37, 38, 40, 91], chimbal: [42, 44, 46, 92], tom1: [48, 50], tom2: [45, 47], surdo: [41, 43], ataque: [49, 57, 97, 98], conducao: [29, 51, 53, 59, 93, 94, 126, 127], splash: [55, 95], china: [52, 96], sino: [56, 99, 100, 101, 102, 103] })) for (const m of l) BATE[m] = k;
const OUTRA = { 39: 'Palmas', 54: 'Meia-lua', 58: 'Vibraslap', 60: 'Bongô', 61: 'Bongô', 62: 'Conga', 63: 'Conga', 64: 'Conga', 65: 'Timbales', 66: 'Timbales', 67: 'Agogô', 68: 'Agogô', 69: 'Cabaça', 70: 'Maracas', 73: 'Reco-reco', 74: 'Reco-reco', 75: 'Claves', 76: 'Bloco', 77: 'Bloco', 78: 'Cuíca', 79: 'Cuíca', 80: 'Triângulo', 81: 'Triângulo', 82: 'Chocalho', 86: 'Surdo', 87: 'Surdo' };
const JEITO = { 46: 'aberto', 92: 'meio aberto', 44: 'pedal', 37: 'aro', 53: 'cúpula' };
export const pecaDe = (midi) => ({ peca: BATE[midi] || 'outra', nome: BATE[midi] ? KIT[BATE[midi]][0] : OUTRA[midi] || 'Outra', jeito: JEITO[midi] || '' });
function bateria(largura, { espelho }) {
  const w = Math.min(largura, 560, Math.max(300, (globalThis.innerHeight || 1000) * 0.6)), pecas = {}, svg = s('svg', { viewBox: '0 0 360 170', width: w, height: Math.round(w * 170 / 360), role: 'img', 'aria-label': 'Bateria vista por quem toca' });
  for (const [k, [nome, x, y, rx, ry, prato, some]] of Object.entries(KIT)) {
    const cx = espelho ? 360 - x : x, t = s('text', { x: cx, y }), j = s('text', { class: 'jeito', x: cx, y: y + 11 }), g = s('g', { class: `peca ${prato ? 'prato' : 'tambor'}` }, s('ellipse', { cx, cy: y, rx, ry }), !prato && k !== 'outra' && k !== 'sino' && s('ellipse', { class: 'aro', cx, cy: y, rx: rx - 4, ry: ry - 4 }), t, j);
    t.textContent = nome; if (some) g.setAttribute('visibility', 'hidden');
    svg.append(g); pecas[k] = { g, t, j, on: false, prox: false };
  }
  return {
    svg,
    mostra(notas, proximas, toca) {
      const a = new Map(notas.filter((x) => !x.segue).map((x) => { const p = pecaDe(x.midi); return [p.peca, p]; })), b = new Map(proximas.map((x) => { const p = pecaDe(x.midi); return [p.peca, p]; }));
      for (const k in pecas) {
        const p = pecas[k], on = a.has(k), prox = !on && b.has(k), info = a.get(k) || b.get(k);
        if (info) { if (KIT[k][6]) poe(p.g, 'visibility', 'visible'); if (k === 'outra') escreve(p.t, info.nome); escreve(p.j, info.jeito); poe(p.t, 'y', String(KIT[k][2] - (info.jeito ? 4 : 0))); poe(p.j, 'y', String(KIT[k][2] + 7)); } else if (p.j.textContent) { escreve(p.j, ''); poe(p.t, 'y', String(KIT[k][2])); }
        if (p.on !== on) { p.on = on; p.g.classList.toggle('on', on); }
        if (p.prox !== prox) { p.prox = prox; p.g.classList.toggle('proxima', prox); }
        if (on && toca) pulsa(p.g);
      }
    },
  };
}

/**
 * Desenho do instrumento. tipo: 'cordas' | 'teclas' | 'bateria'; afinacao: notas MIDI da corda aguda para a grave.
 * mostrar(notas, proximas): chame quando o tempo muda. Nota com segue: true já soava, então fica acesa sem piscar. Com a mesma lista de antes não faz nada; uma lista nova acende de novo, mesmo com notas iguais.
 * Extras: nomes ('cifra' ou 'nome'; a escolha da pessoa fica guardada) e faixa ([menor, maior] MIDI da música, para o teclado já abrir no tamanho certo).
 */
export function instrumento({ tipo = 'cordas', afinacao = [], capo = 0, nomes, faixa } = {}) {
  const guarda = (v) => { try { if (v) localStorage.setItem('bm-nome-notas', v); return localStorage.getItem('bm-nome-notas'); } catch { return null; } };
  const estado = { tipo, afinacao, capo: capo || 0, espelho: false, modo: nomes || (guarda() === 'nome' ? 'nome' : 'cifra'), faixa: faixa || [48, 71], largura: 360, baixa: telaBaixa() };
  const palco = h('div', { class: 'braco-palco' });
  const troca = h('button', { type: 'button', class: 'braco-nomes', onclick: () => { estado.modo = estado.modo === 'nome' ? 'cifra' : 'nome'; guarda(estado.modo); desenha(); } });
  const el = h('div', { class: 'braco' }, palco, troca);
  let parte = null, agora = [], depois = [];
  function desenha() {
    parte = estado.tipo === 'teclas' ? teclado(estado.largura, estado) : estado.tipo === 'bateria' ? bateria(estado.largura, estado) : bracoDeCordas(estado.largura, estado);
    el.className = `braco ${estado.tipo}${estado.espelho ? ' canhoto' : ''}${estado.baixa ? ' baixa' : ''}`;
    troca.hidden = estado.tipo === 'bateria';
    troca.textContent = estado.modo === 'nome' ? 'Dó Ré Mi' : 'C D E';
    troca.setAttribute('aria-label', estado.modo === 'nome' ? 'Notas com nome. Trocar para letras (C, D, E)' : 'Notas com letras. Trocar para nomes (Dó, Ré, Mi)');
    palco.replaceChildren(parte.svg);
    parte.mostra(agora, depois, false);
  }
  const mede = () => { const w = Math.round(palco.clientWidth || 0); if (w > 0 && (Math.abs(w - estado.largura) > 1 || estado.baixa !== telaBaixa())) { estado.largura = Math.max(280, w); estado.baixa = telaBaixa(); desenha(); } };
  if (globalThis.ResizeObserver) new ResizeObserver(mede).observe(el);
  desenha();
  return {
    el,
    mostrar(notas, proximas = []) {
      if (notas === agora && proximas === depois) return;
      const toca = notas !== agora;
      agora = notas || []; depois = proximas || [];
      if (estado.tipo === 'teclas') { // nota fora do desenho: aumenta a extensão
        const ms = [...agora, ...depois].map((x) => x.midi).filter((m) => m >= 24 && m < 108), a = Math.min(...ms), b = Math.max(...ms);
        if (ms.length && (a < parte.de || b >= parte.ate)) { estado.faixa = [Math.min(a, estado.faixa[0]), Math.max(b, estado.faixa[1])]; desenha(); }
      }
      parte.mostra(agora, depois, toca);
    },
    mudar(o = {}) {
      for (const k of ['tipo', 'afinacao', 'capo', 'faixa']) if (o[k] !== undefined) estado[k] = o[k];
      if (o.nomes) estado.modo = o.nomes;
      estado.capo ||= 0; agora = []; depois = [];
      desenha();
    },
    espelhar(sim) { if (estado.espelho === Boolean(sim)) return; estado.espelho = Boolean(sim); desenha(); },
  };
}
