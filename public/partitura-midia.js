// A gravação que toca junto com a tablatura: um áudio original (inteiro ou em faixas separadas) ou o vídeo de um take da banda.
// Por fora o tempo é sempre em milissegundos a partir do começo do áudio ou do take.
import { h, api } from './ui.js';

const pronto = (el) => new Promise((ok, no) => { if (el.readyState >= 1) return ok(); el.addEventListener('loadedmetadata', ok, { once: true }); el.addEventListener('error', () => no(new Error('Não deu para abrir esta gravação. Ela pode ter sido apagada ou estar em um formato que o navegador não toca.')), { once: true }); });
/** `f`: { tipo: 'audio', id, stems } ou { tipo: 'take', id }. */
export async function abrirMidia(f) {
  let base = 0, fim = Infinity, video = null, faixas = [];
  if (f.tipo === 'take') {
    const s = await api('GET', `/segments/${f.id}`);
    if (!s.play) throw new Error('O vídeo deste take não está disponível agora.');
    // conta a partir do início do take no ensaio, para valer com e sem o corte pronto
    base = s.start - s.play.offset; fim = s.play.to - base;
    video = h('video', { src: s.play.url, preload: 'auto', playsInline: true, disablePictureInPicture: true });
    faixas = [{ nome: '', el: video }];
  } else faixas = f.stems.length ? f.stems.map((nome) => ({ nome, el: h('audio', { preload: 'auto', src: `/api/materials/${f.id}/stems/${encodeURIComponent(nome)}` }) })) : [{ nome: '', el: h('audio', { preload: 'auto', src: `/api/materials/${f.id}` }) }];
  const els = faixas.map((x) => x.el), chefe = els[0];
  try { await Promise.all(els.map(pronto)); } catch (e) { els.forEach((x) => x.removeAttribute('src')); throw e; }
  let conferido = 0;
  const m = {
    video, faixas: faixas.length > 1 ? faixas : [], aoMudar: () => {}, aoFalhar: () => {}, aoAcabar: () => {},
    get dur() { return Math.min(fim, chefe.duration - base) * 1000; },
    get tocando() { return !chefe.paused; },
    get ms() {
      const agora = performance.now();
      if (els.length > 1 && !chefe.paused && agora - conferido > 800) { conferido = agora; for (const e of els.slice(1)) if (Math.abs(e.currentTime - chefe.currentTime) > 0.05) e.currentTime = chefe.currentTime; }
      return (chefe.currentTime - base) * 1000;
    },
    ir(ms) { const t = Math.min(Math.max(0, ms / 1000 + base), Math.max(0, chefe.duration - 0.05)); els.forEach((e) => { e.currentTime = t; }); },
    tocar() { if (m.ms >= m.dur - 30) m.ir(0); return Promise.all(els.map((e) => e.play())).catch((e) => { if (e.name !== 'AbortError') { m.parar(); m.aoFalhar(e); } }); },
    parar() { els.forEach((e) => e.pause()); },
    get velocidade() { return chefe.playbackRate; }, set velocidade(v) { els.forEach((e) => { e.playbackRate = v; }); },
    get volume() { return chefe.volume; }, set volume(v) { els.forEach((e) => { e.volume = Math.min(1, v); }); },
    fechar() { clearInterval(relogio); m.parar(); els.forEach((e) => { e.removeAttribute('src'); e.load(); }); video?.remove(); },
  };
  // o "timeupdate" do navegador vem só 4 vezes por segundo; o cursor precisa de mais
  const relogio = setInterval(() => { if (chefe.paused) return; if (chefe.currentTime - base >= fim) { m.parar(); m.aoAcabar(); } else m.aoMudar(m.ms); }, 40);
  chefe.addEventListener('seeked', () => m.aoMudar(m.ms));
  chefe.addEventListener('ended', () => { m.parar(); m.aoAcabar(); });
  m.ir(0);
  return m;
}
/** Vídeo pequeno por cima da folha: arrasta pelo próprio vídeo, aumenta e fecha. */
export function janelinha(video, { icone, aoFechar }) {
  const b = (nome, texto, fn) => h('button', { type: 'button', 'aria-label': texto, title: texto, onclick: fn }, icone(nome));
  const el = h('div', { class: 'janelinha' }, video, h('div', { class: 'janelinha-b' }, b('cheia', 'Aumentar ou diminuir o vídeo', () => { el.classList.toggle('grande'); caber(); }), b('fechar', 'Esconder o vídeo', () => { el.hidden = true; aoFechar(); })));
  let de = null;
  const por = (x, y) => { const p = el.parentElement.getBoundingClientRect(); el.style.left = `${Math.min(Math.max(4, x), Math.max(4, p.width - el.offsetWidth - 4))}px`; el.style.top = `${Math.min(Math.max(4, y), Math.max(4, p.height - el.offsetHeight - 4))}px`; el.style.right = 'auto'; };
  const caber = () => requestAnimationFrame(() => { if (el.parentElement && el.style.left) por(el.offsetLeft, el.offsetTop); });
  video.addEventListener('pointerdown', (e) => { de = { x: e.clientX - el.offsetLeft, y: e.clientY - el.offsetTop }; video.setPointerCapture(e.pointerId); e.preventDefault(); });
  video.addEventListener('pointermove', (e) => { if (de) por(e.clientX - de.x, e.clientY - de.y); });
  for (const n of ['pointerup', 'pointercancel']) video.addEventListener(n, () => { de = null; });
  addEventListener('resize', caber);
  return el;
}
