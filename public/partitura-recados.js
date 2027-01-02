// Recados da banda presos a um compasso: a marca em cima da folha e a janela para ler, escrever e apagar.
import { h, api, act, ago, dialog, toast, confirmBox } from './ui.js';
import { porCompasso } from './partitura-contas.js';

/** `camada`: fica por cima da folha, no mesmo sistema de medidas dela. */
export function recados({ camada, material, lista, admin, nomeDo, irPara, mudou }) {
  let notas = lista, lugar = null;
  function desenhar(acharCompasso = lugar) {
    lugar = acharCompasso;
    if (!lugar) return;
    camada.replaceChildren(...[...porCompasso(notas)].flatMap(([bar, l]) => {
      const b = lugar(bar);
      const x = b && Math.max(0, Math.min(b.x, b.largura - 120));
      return b ? [h('button', { type: 'button', class: 'recado', title: l.map((n) => `${n.author}: ${n.text}`).join('\n'), 'aria-label': `${l.length > 1 ? `${l.length} recados` : 'Recado'} no compasso ${nomeDo(bar)}`, style: { left: `${x}px`, top: `${b.y}px`, maxWidth: `${Math.min(190, b.largura - x - 6)}px` }, onclick: (e) => { e.stopPropagation(); abrir(bar); } }, l.length > 1 ? String(l.length) : '', h('span', {}, l[0].text))] : [];
    }));
  }
  const buscar = async () => { notas = await api('GET', `/materials/${material}/notes`); desenhar(); mudou(notas.length); };
  function abrir(bar) {
    dialog(`Compasso ${nomeDo(bar)}`, () => {
      const ul = h('ul', { class: 'lista-recados' }), texto = h('textarea', { name: 'text', maxLength: 500, rows: 3, required: true, placeholder: 'Ex.: aqui a banda para e só a voz segue' });
      const pinta = () => { const l = notas.filter((n) => n.bar === bar); ul.hidden = !l.length; ul.replaceChildren(...l.map((n) => h('li', {}, h('p', { class: 'small dim' }, `${n.author}, ${ago(n.created)}`), h('p', { class: 'txt' }, n.text), (n.mine || admin) && h('button', { type: 'button', class: 'sm quiet', onclick: act(async () => { if (!n.mine && !await confirmBox('Apagar este recado?', `Foi escrito por ${n.author}.`, 'Apagar')) return; await api('DELETE', `/bar-notes/${n.id}`); await buscar(); pinta(); }) }, 'Apagar')))); };
      pinta();
      return [ul, h('form', { class: 'stack', onsubmit: act(async (e) => { const f = e.target; await api('POST', `/materials/${material}/notes`, { bar, text: texto.value }); f.reset(); await buscar(); pinta(); toast('Recado guardado. A banda toda vê.'); }) }, h('label', {}, 'Escrever para a banda', texto), h('div', { class: 'row' }, h('button', { class: 'primary' }, 'Guardar recado')))];
    });
  }
  /** Todos os recados, para achar sem rolar a folha. */
  function todos() {
    dialog('Recados desta tablatura', (fechar) => (notas.length ? h('ul', { class: 'lista-recados' }, [...porCompasso(notas)].map(([bar, l]) => h('li', {}, h('button', { type: 'button', class: 'sm', onclick: () => { fechar(); irPara(bar); } }, `Compasso ${nomeDo(bar)}`), l.map((n) => h('p', { class: 'txt' }, h('b', {}, `${n.author}: `), n.text))))) : h('p', { class: 'dim' }, 'Ninguém deixou recado ainda. Pare no compasso e toque em “Recado neste compasso”.')));
  }
  return { desenhar, abrir, todos, get total() { return notas.length; } };
}
