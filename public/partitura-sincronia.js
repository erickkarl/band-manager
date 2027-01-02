// Ligar a tablatura a uma gravação: bater junto no 1º tempo de cada compasso, ou marcar só o primeiro e deixar o app calcular o resto.
import { h, act, clock, confirmBox, toast } from './ui.js';
import { arrumar, ajustar, completar, preencher, tempoDo } from './partitura-contas.js';
import { icone } from './partitura-icones.js';

/**
 * `ordem`: compassos na ordem tocada. `mesa`: o que a tela principal empresta:
 * { irPara(i), compasso(), nome(i), soltar(), ouvir(pontos), mudar(pontos), tocar(i), parar(), tocando(), salvar(pontos), sair() }.
 */
export function sincronizar({ titulo, midia, ordem, batidas, bpm, pontos, mesa }) {
  let pts = arrumar(pontos, ordem), salvos = JSON.stringify(pts), modo = pts.length ? 'conferir' : 'marcar', alvo = 0, desfaz = [], alcance = 'frente', relogio = null, vivo = true;
  const corpo = h('div', { class: 'sincro-in' }), el = h('section', { class: 'sincro', 'aria-label': 'Sincronizar com a gravação' }, h('div', { class: 'sincro-topo' }, h('h2', {}, 'Ligar à gravação'), h('span', { class: 'dim small' }, titulo), h('button', { type: 'button', class: 'sm quiet', onclick: act(() => sair()) }, 'Fechar')), corpo);
  const nome = (i) => mesa.nome(i), b = (texto, fn, props) => h('button', { type: 'button', onclick: fn, ...props }, texto);
  async function sair() {
    if (JSON.stringify(pts) !== salvos && !await confirmBox('Sair sem guardar?', 'Os compassos marcados agora serão perdidos.', 'Sair sem guardar', 'Continuar')) return;
    fechar();
  }
  function fechar() { vivo = false; clearInterval(relogio); midia.parar(); el.remove(); mesa.sair(JSON.parse(salvos)); }

  /* ---------- marcar ---------- */
  let telaMarcar = null;
  function marcar() {
    modo = 'marcar'; mesa.parar(); mesa.soltar(); if (!pts.length && !desfaz.length) midia.ir(0);
    const tempo = h('span', { class: 'num' }), barra = h('input', { type: 'range', min: 0, max: Math.round(midia.dur), step: 50, 'aria-label': 'Posição na gravação', oninput: () => midia.ir(Number(barra.value)) });
    const go = b('', () => (midia.tocando ? midia.parar() : midia.tocar()), { class: 'primary' }), bater = b('', () => toque(), { class: 'bater' }), conta = h('p', { class: 'small dim', role: 'status' });
    const volta = b('Desfazer a última', () => { const u = desfaz.pop(); if (!u) return; pts = u.pts; alvo = u.alvo; pinta(); mesa.irPara(Math.max(0, alvo - 1)); }), zera = b('Começar de novo', () => { desfaz.push({ pts, alvo }); pts = []; alvo = 0; midia.ir(0); mesa.irPara(0); pinta(); });
    const pronto = b('Conferir', () => { pts = completar(pts, ordem, batidas); conferir(); }, { class: 'primary' });
    const tique = () => { go.replaceChildren(icone(midia.tocando ? 'pausar' : 'tocar'), midia.tocando ? 'Pausar' : 'Tocar'); tempo.textContent = `${clock(midia.ms / 1000, 1)} / ${clock(midia.dur / 1000)}`; if (document.activeElement !== barra) barra.value = midia.ms; };
    const pinta = () => {
      const fim = alvo >= ordem.length;
      bater.disabled = fim; bater.replaceChildren(h('b', {}, fim ? 'Todos os compassos marcados' : `Bater: compasso ${nome(alvo)}`), h('span', {}, fim ? 'Agora confira' : `no 1º tempo, com a gravação tocando${matchMedia('(hover: none)').matches ? '' : ' (espaço ou Enter)'}`));
      conta.textContent = pts.length ? `${pts.length} de ${ordem.length} marcados. O que faltar segue no mesmo andamento.` : `Falta marcar os ${ordem.length} compassos, ou só o começo.`;
      volta.disabled = !desfaz.length; zera.disabled = !pts.length; pronto.disabled = !pts.length;
    };
    function toque() {
      if (alvo >= ordem.length) return;
      if (!midia.tocando) { midia.tocar(); return; }
      const o = ordem[alvo], ms = Math.round(midia.ms), antes = pts.filter((p) => p.ms < ms && ordem.findIndex((x) => x.bar === p.bar && x.occ === p.occ) < alvo);
      desfaz.push({ pts, alvo });
      pts = [...antes, { bar: o.bar, occ: o.occ, pos: 0, ms }];
      mesa.irPara(alvo); alvo++;
      bater.classList.remove('pulso'); void bater.offsetWidth; bater.classList.add('pulso');
      pinta();
    }
    telaMarcar = { toque };
    corpo.replaceChildren(
      h('div', { class: 'row nowrap' }, go, tempo, h('div', { class: 'grow' }, barra)),
      h('div', { class: 'sincro-modos' },
        h('div', {}, h('h3', {}, 'Bater junto'), bater, h('div', { class: 'row tight' }, volta, zera)),
        h('div', {}, h('h3', {}, 'Ou só marcar o começo'), h('p', { class: 'small dim' }, `Pare onde soa o 1º tempo do compasso ${nome(0)} e toque no botão. ${batidas.length > 8 ? 'O resto segue as batidas que o app já achou neste áudio.' : `O resto segue o andamento${bpm ? ` do áudio (${Math.round(bpm)} BPM)` : ' da tablatura'}.`}`),
          b(`O compasso ${nome(0)} começa aqui`, () => { desfaz.push({ pts, alvo }); pts = arrumar(preencher(ordem, { inicio: midia.ms, batidas, bpm }), ordem); conferir(); }))),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, conta), pronto));
    clearInterval(relogio); relogio = setInterval(tique, 100); tique(); pinta(); mesa.irPara(Math.max(0, alvo - 1));
  }

  /* ---------- conferir e ajustar ---------- */
  let telaConferir = null;
  async function conferir() {
    modo = 'conferir'; clearInterval(relogio); midia.parar();
    const qual = h('b', { class: 'num' }), quando = h('span', { class: 'num dim' }), ouvir = b('', () => (mesa.tocando() ? mesa.parar() : mesa.tocar(Math.max(0, mesa.compasso() - 1))), { class: 'primary' });
    const mexer = (ms) => { const n = ajustar(pts, ordem, mesa.compasso(), ms, alcance); if (!n) return toast('Não dá para ir mais: encostou no compasso vizinho.', true); pts = n; mesa.mudar(pts); pinta(); };
    const passo = (ms) => b(`${ms > 0 ? '+' : '−'}${Math.abs(ms)}`, () => mexer(ms), { class: 'sm num', 'aria-label': `${Math.abs(ms)} milésimos ${ms > 0 ? 'mais tarde' : 'mais cedo'}` });
    const onde = h('select', { class: 'mini', 'aria-label': 'O que mexer', onchange: () => { alcance = onde.value; } }, [['so', 'só este compasso'], ['frente', 'deste em diante'], ['tudo', 'a música toda']].map(([v, t]) => h('option', { value: v, selected: v === alcance }, t)));
    const pinta = () => { const i = mesa.compasso(), t = tempoDo(pts, ordem, i); qual.textContent = `Compasso ${nome(i)}`; quando.textContent = t === null ? '' : clock(t / 1000, 2).replace('.', ','); const toca = mesa.tocando(); if (ouvir.dataset.toca !== String(toca)) { ouvir.dataset.toca = String(toca); ouvir.replaceChildren(icone(toca ? 'pausar' : 'tocar'), toca ? 'Pausar' : 'Ouvir daqui'); } };
    telaConferir = { ouvir };
    corpo.replaceChildren(
      h('p', { class: 'small dim' }, `${pts.length} compassos marcados. Ouça com o metrônomo: o clique tem de cair junto com a banda. Se adiantar ou atrasar, mexa no compasso.`),
      h('div', { class: 'sincro-ajuste' }, ouvir, h('div', { class: 'row tight nowrap' }, b(icone('voltar'), () => { mesa.irPara(Math.max(0, mesa.compasso() - 1)); pinta(); }, { class: 'sm', 'aria-label': 'Compasso anterior' }), h('div', { class: 'sincro-qual' }, qual, quando), b(h('span', { class: 'vira' }, icone('voltar')), () => { mesa.irPara(Math.min(ordem.length - 1, mesa.compasso() + 1)); pinta(); }, { class: 'sm', 'aria-label': 'Próximo compasso' })),
        h('div', { class: 'row tight nowrap passos' }, h('span', { class: 'small dim' }, 'mais cedo'), passo(-50), passo(-10), passo(10), passo(50), h('span', { class: 'small dim' }, 'mais tarde')), onde),
      h('div', { class: 'row' }, b('Marcar de novo', () => { desfaz.push({ pts, alvo }); alvo = 0; marcar(); }), h('div', { class: 'grow' }), JSON.parse(salvos).length ? b('Apagar a sincronia', act(async () => { if (!await confirmBox('Apagar a sincronia?', 'A tablatura deixa de acompanhar esta gravação até alguém marcar de novo.', 'Apagar')) return; await mesa.salvar([]); pts = []; salvos = '[]'; fechar(); }), { class: 'quiet' }) : '', b('Guardar', act(async () => { await mesa.salvar(pts); salvos = JSON.stringify(pts); toast('Pronto: a tablatura acompanha esta gravação.'); fechar(); }), { class: 'primary' })));
    await mesa.ouvir(pts);
    if (!vivo) return;
    relogio = setInterval(pinta, 120); pinta();
  }
  return {
    el, abrir() { if (modo === 'marcar') marcar(); else conferir(); },
    /** Teclas enquanto a ferramenta está aberta. Devolve true se usou. */
    tecla(e) {
      if (![' ', 'Enter'].includes(e.key)) return false;
      if (modo === 'marcar') telaMarcar.toque(); else telaConferir.ouvir.click();
      return true;
    },
    sair,
  };
}
