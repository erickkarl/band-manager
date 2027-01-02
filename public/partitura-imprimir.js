// Impressão da faixa aberta: a mesma música desenhada de novo, em preto no branco e na largura de uma folha A4.
import { h } from './ui.js';

export function imprimir(at, { score, faixas, titulo, linha, perfil, transpor }) {
  return new Promise((ok, no) => {
    document.getElementById('papel')?.remove();
    const folha = h('div', { class: 'papel-folha' }), papel = h('div', { id: 'papel' }, h('h1', {}, titulo), h('p', {}, linha), folha);
    document.body.append(papel);
    const api = new at.AlphaTabApi(folha, {
      core: { fontDirectory: '/alphatab/font/', useWorkers: false, enableLazyLoading: false },
      display: { scale: 0.8, stretchForce: 0.8, staveProfile: perfil, resources: { staffLineColor: '#777777', barSeparatorColor: '#333333', barNumberColor: '#333333' } },
      notation: { elements: { scoreTitle: false, scoreSubTitle: false, scoreArtist: false, scoreAlbum: false, scoreWords: false, scoreMusic: false, scoreWordsAndMusic: false, scoreCopyright: false }, transpositionPitches: transpor },
      player: { playerMode: at.PlayerMode.Disabled },
    });
    const limpar = () => { api.destroy(); papel.remove(); document.body.classList.remove('imprimindo'); };
    api.error.on((e) => { limpar(); no(e); });
    api.postRenderFinished.on(() => {
      // a letra musical precisa estar carregada, senão as notas saem como quadradinhos
      document.fonts.ready.then(() => {
        document.body.classList.add('imprimindo');
        addEventListener('afterprint', () => setTimeout(limpar, 300), { once: true });
        ok();
        setTimeout(() => print(), 60);
      });
    });
    api.renderScore(score, faixas);
  });
}
