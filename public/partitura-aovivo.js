// Painel do instrumento: o que se toca agora e a próxima nota no braço, no teclado ou na bateria.
// O desenho vem de braco.js; se ele não abrir, a tablatura continua funcionando sem o painel.
import { h } from './ui.js';
import { casasNaFolha } from './partitura-contas.js';

export function aoVivo() {
  const caixa = h('div', { class: 'aovivo-in' }, h('p', { class: 'dim small' }, 'Preparando o instrumento…')), el = h('section', { class: 'aovivo', hidden: true, 'aria-label': 'Instrumento ao vivo' }, caixa);
  let mod = null, pedido = null, tela = null, conf = null, ultimo = [[], [], []];
  const nome = h('b', {}), dica = h('span', { class: 'dim small' }), topo = h('div', { class: 'aovivo-topo' }, nome, dica);
  const canhoto = h('button', { type: 'button', class: 'sm', 'aria-pressed': String(localStorage.getItem('bm-canhoto') === '1'), onclick: () => { const v = canhoto.getAttribute('aria-pressed') !== 'true'; canhoto.setAttribute('aria-pressed', String(v)); localStorage.setItem('bm-canhoto', v ? '1' : ''); tela?.espelhar(v); } }, 'Canhoto');
  topo.append(canhoto);
  async function abrir() {
    try { pedido ||= import('./braco.js'); mod = await pedido; montar(); } catch (e) { console.warn('Painel do instrumento indisponível', e); pedido = null; caixa.replaceChildren(h('p', { class: 'dim small' }, 'O desenho do instrumento não abriu. A tablatura funciona normalmente sem ele.')); }
  }
  function montar() {
    if (!mod || !conf) return;
    const c = { tipo: conf.tipo, afinacao: conf.afinacao, capo: conf.capo, ...(conf.extensao && { faixa: conf.extensao }) };
    if (tela) tela.mudar(c); else { tela = mod.instrumento(c); caixa.replaceChildren(topo, tela.el); if (canhoto.getAttribute('aria-pressed') === 'true') tela.espelhar(true); }
    nome.textContent = conf.nome; dica.textContent = conf.dica; canhoto.hidden = conf.tipo !== 'cordas';
    mostrar(...ultimo);
  }
  const ler = (beats, novos) => beats.flatMap((beat) => {
    if (conf.tipo === 'cordas' && beat.voice.bar.staff !== conf.pauta) return []; // outra pauta pode ter outra afinação
    const l = mod.notasDoTempo(beat).map((x, i) => ({ ...x, segue: !novos.includes(beat) || beat.notes[i].isTieDestination })); // já soava: fica aceso, sem piscar de novo
    if (conf.tipo === 'bateria') return l;
    if (conf.tipo === 'teclas') return conf.afina ? l.map((x) => ({ ...x, midi: x.midi + conf.afina })) : l; // as casas transpostas já vêm na altura da nota
    // a altura sai da casa e da corda, para não contar a transposição duas vezes
    const casas = conf.casas ? conf.mapa ||= casasNaFolha(conf.pauta, conf.casas) : null;
    return l.flatMap((x, i) => { const o = casas ? casas.get(beat.notes[i].id) : x; return o ? [{ ...x, corda: o.corda, casa: o.casa, dedo: o.corda === x.corda ? x.dedo : undefined, midi: conf.original[o.corda - 1] + conf.capo + o.casa + conf.afina }] : []; });
  });
  /** Tempos que soam agora, os próximos e quais dos de agora começaram agora. São vários quando a faixa tem duas pautas (piano) ou duas vozes. */
  function mostrar(beats, proximos, novos) { ultimo = [beats, proximos, novos]; if (!tela || el.hidden) return; try { tela.mostrar(ler(beats, novos), ler(proximos, proximos)); } catch (e) { console.warn('Painel do instrumento', e); } }
  return {
    el, mostrar,
    get tipo() { return conf?.tipo; },
    get aberto() { return !el.hidden; },
    ligar(v) { el.hidden = !v; if (v) { if (mod) montar(); else abrir(); } },
    /** `casas`: semitons que mudam as casas; `afina`: semitons que mudam a afinação e mantêm as casas. */
    faixa(t, { nome: n, cordas, casas, afina }) {
      const s = t.staves.find((x) => x.isStringed) || t.staves[0], tipo = t.isPercussion || s.isPercussion ? 'bateria' : cordas ? 'cordas' : 'teclas', original = [...(s.tuning || [])];
      const alturas = tipo === 'teclas' ? t.staves.flatMap((p) => p.bars).flatMap((b) => b.voices.flatMap((v) => v.beats.flatMap((y) => y.notes.map((k) => k.realValue)))) : [];
      conf = { tipo, pauta: s, original, afina, extensao: alturas.length ? [alturas.reduce((a, b) => Math.min(a, b)), alturas.reduce((a, b) => Math.max(a, b))] : null, afinacao: original.map((x) => x + afina), capo: s.capo || 0, casas, nome: n, dica: cordas && s.capo ? `Capotraste na ${s.capo}ª casa` : '' };
      ultimo = [[], [], []]; montar();
    },
  };
}
