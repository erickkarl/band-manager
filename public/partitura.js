// Partitura e tablatura que tocam: abre Guitar Pro e MusicXML com o alphaTab. Página própria porque o desenho cria estilos na hora.
// As contas ficam em partitura-contas.js; a gravação, a sincronia, os recados, o instrumento e a impressão, cada um no seu arquivo.
import { h, api, act, band, br, clock, toast, INST, viewing, dialog, confirmBox, busyKey } from './ui.js';
import { instrumentoDa, minhasFaixas, ordemTocada, posicao, partes, passagem, treino, limite, tons, arrumar, paraAlphaTab, nomeAfinacao } from './partitura-contas.js';
import { icone } from './partitura-icones.js';
import { abrirMidia, janelinha } from './partitura-midia.js';
import { sincronizar } from './partitura-sincronia.js';
import { recados } from './partitura-recados.js';
import { aoVivo } from './partitura-aovivo.js';
import { imprimir } from './partitura-imprimir.js';

const at = window.alphaTab, page = document.getElementById('page'), id = Number(new URLSearchParams(location.search).get('m'));
const falha = (msg, back = '/', ...mais) => page.replaceChildren(h('div', { class: 'tb-topo' }, h('a', { class: 'btn sm', href: back }, 'Voltar')), h('div', { class: 'empty tb-falha' }, h('h2', {}, 'Não foi possível abrir'), h('p', {}, msg), mais));
const ler = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
const TOQUE = matchMedia('(hover: none)').matches, LARGO = matchMedia('(min-width: 900px)');
const CORES = {
  clara: { mainGlyphColor: '#111618', secondaryGlyphColor: '#11161873', staffLineColor: '#8b969a', barSeparatorColor: '#56646a', barNumberColor: '#0f6b57', scoreInfoColor: '#111618', tabUnplayableFretColor: '#c80000' },
  escura: { mainGlyphColor: '#eef3f4', secondaryGlyphColor: '#eef3f480', staffLineColor: '#56646a', barSeparatorColor: '#8b9aa0', barNumberColor: '#f4c534', scoreInfoColor: '#eef3f4', tabUnplayableFretColor: '#ff9d8f' },
};
const SEM_TITULO = Object.fromEntries(['scoreTitle', 'scoreSubTitle', 'scoreArtist', 'scoreAlbum', 'scoreWords', 'scoreMusic', 'scoreWordsAndMusic', 'scoreCopyright'].map((k) => [k, false])); // o nome da música já está no topo da tela

async function start() {
  const info = await api('GET', `/materials/${id}/info`), back = `/#/musica/${info.song.id}`;
  band.id = info.band;
  document.title = `${info.song.title}, ${info.title} | Band Manager`;
  const r = await fetch(`/api/materials/${id}`, { cache: 'no-cache' });
  if (!r.ok) return falha('O arquivo não está mais no Band Manager.', back);
  const data = new Uint8Array(await r.arrayBuffer());

  /* ---------- o que fica guardado neste aparelho ---------- */
  const key = `bm-partitura-${id}`, saved = ler(key), keep = (o) => { Object.assign(saved, o); localStorage.setItem(key, JSON.stringify(saved)); };
  const gosto = { zoom: Number(localStorage.getItem('bm-partitura-zoom')) || (Math.min(innerWidth, innerHeight) < 500 ? 0.8 : 1), fita: false, escura: false, aovivo: false, lateral: innerWidth > 1180, pedal: 'tocar', ...ler('bm-partitura') }, gostar = (o) => { Object.assign(gosto, o); localStorage.setItem('bm-partitura', JSON.stringify(gosto)); };
  const meus = viewing(info.mine), jeito = { 0: 'duas', 2: 'partitura', 3: 'tab' }[saved.how] || saved.how || (Math.min(innerWidth, innerHeight) < 500 ? 'tab' : 'duas');

  const S = { score: null, tipos: [], minhas: [], vistas: [0], como: jeito, pronto: false, tocando: false, tick: 0, fim: 1, tempo: 0, dura: 0, bpm: 0, i: 0, ordem: [], inicios: [], partes: [], trecho: null, repetir: false, metro: false, conta: false, vel: 100, tom: 0, tomModo: 'casas', treino: null, fonte: null, midia: null, junto: false, volMidia: 1, mudasMidia: new Set(), sinc: null };
  const mix = new Map(), vivos = [], pintar = () => vivos.forEach((f) => f());
  const nomeFaixa = (t) => t.name || INST[S.tipos[t.index]], nomeBar = (bar) => S.score.masterBars[bar].barNumberText || String(bar + 1), principal = () => S.score.tracks[S.vistas[0]];

  /* ---------- botões ---------- */
  /** `texto` e `icone` podem ser funções; `liga` diz se está ligado. */
  function fer({ ico, texto, dica, tecla, liga, fn, classe = '', some }) {
    const rot = h('span', {}), b = h('button', { type: 'button', class: `fer ${classe}`, title: [dica, !TOQUE && tecla && `(${tecla})`].filter(Boolean).join(' '), 'aria-label': texto ? undefined : dica, onclick: (e) => fn(e, b) });
    let era = null;
    const f = () => { const i = typeof ico === 'function' ? ico() : ico, t = typeof texto === 'function' ? texto() : texto || ''; if (i !== era) { era = i; b.replaceChildren(...[i && icone(i), rot].filter(Boolean)); } if (rot.textContent !== t) rot.textContent = t; rot.hidden = !t; if (liga) b.setAttribute('aria-pressed', String(Boolean(liga()))); if (some) b.hidden = some(); };
    vivos.push(f); f();
    return b;
  }

  /* ---------- a folha ---------- */
  const sheet = h('div', { class: 'sheet' }), camada = h('div', { class: 'camada' }), folha = h('div', { class: 'folha' }, sheet, camada), wait = h('p', { class: 'wait dim', role: 'status' }, 'Abrindo a tablatura…'), scroll = h('div', { class: 'sheets', tabIndex: 0, 'aria-label': 'Folha da música' }, folha, wait), meio = h('div', { class: 'tb-meio' });
  const vivo = aoVivo();

  /* ---------- tocar ---------- */
  const tocando = () => tab.playerState === 1;
  let contagem = null, som = null;
  /** Com a gravação, o alphaTab pula a contagem: os cliques saem daqui. */
  function contar() {
    som ||= new AudioContext(); som.resume();
    const mb = S.score.masterBars[S.ordem[S.i].bar], n = mb.timeSignatureNumerator, passo = 60 / (S.bpm || 120) * 4 / mb.timeSignatureDenominator, t0 = som.currentTime + 0.1;
    for (let i = 0; i < n; i++) { const o = som.createOscillator(), g = som.createGain(); o.frequency.value = i ? 1000 : 1500; g.gain.setValueAtTime(0.4, t0 + i * passo); g.gain.exponentialRampToValueAtTime(0.001, t0 + i * passo + 0.05); o.connect(g).connect(som.destination); o.start(t0 + i * passo); o.stop(t0 + i * passo + 0.06); }
    contagem = setTimeout(() => { contagem = null; tab.play(); pintar(); }, (n * passo + 0.1) * 1000);
  }
  function tocar() {
    if (!S.pronto) return;
    if (contagem) { clearTimeout(contagem); contagem = null; som.close(); som = null; } else if (tocando()) tab.pause();
    else {
      if (S.trecho && (S.tick < S.trecho.a - 5 || S.tick >= S.trecho.b - 5)) tab.tickPosition = S.trecho.a;
      if (S.midia && S.conta) contar(); else tab.play();
    }
    pintar();
  }
  const noInicio = () => irTick(S.trecho ? S.trecho.a : 0);
  /** Vai para um ponto. Fora do trecho marcado, o trecho sai. */
  function irTick(t) {
    if (S.trecho && (t < S.trecho.a || t >= S.trecho.b)) tirarTrecho();
    S.tick = t; tab.tickPosition = t;
    if (!tocando()) { mostrarAgora(); rolar(); }
    agendar();
  }
  /** Parado, traz o ponto atual para a vista. Tocando, o alphaTab já acompanha. */
  function rolar() { const x = desenhado && !tocando() && tab.tickCache?.findBeat(new Set(S.vistas), S.tick); if (x) tab.scrollToBeat(x.beat); }
  const irCompasso = (i) => irTick(S.inicios[limite(i, 0, S.inicios.length - 1)]);
  const vizinho = (d) => irCompasso(d < 0 && S.tick - S.inicios[S.i] > 480 && tocando() ? S.i : S.i + d);

  /* ---------- trecho e repetição ---------- */
  function trecho(de, ate) {
    if (ate < de) [de, ate] = [ate, de];
    const a = S.inicios[de], b = S.inicios[ate + 1] ?? S.fim;
    tab.playbackRange = { startTick: a, endTick: b };
    if (S.tick < a || S.tick >= b) { S.tick = a; tab.tickPosition = a; }
    if (!S.repetir) repetir(true);
  }
  function tirarTrecho() { if (!S.trecho) return; tab.playbackRange = null; S.trecho = null; pararTreino(); pintar(); agendar(); }
  function repetir(v = !S.repetir) {
    S.repetir = v; tab.isLooping = v; if (!v) pararTreino();
    if (v && !S.trecho) toast(`Repetindo a música toda. Para repetir só um pedaço, ${TOQUE ? 'segure e arraste' : 'arraste'} por cima dos compassos ou dê dois toques em uma parte.`);
    pintar();
  }
  const marcar = (lado) => { const t = S.trecho; if (lado < 0) trecho(S.i, t && t.ate >= S.i ? t.ate : S.i); else trecho(t && t.de <= S.i ? t.de : S.i, S.i); };
  const parteDe = (i) => S.partes.findIndex((p) => S.ordem[i] && S.ordem[i].bar >= p.de && S.ordem[i].bar <= p.ate);
  function repetirParte(p = S.partes[parteDe(S.i)]) {
    const l = p && passagem(S.ordem, p, S.i);
    if (!l) return repetir();
    if (S.repetir && S.trecho?.de === l.de && S.trecho.ate === l.ate) { tirarTrecho(); repetir(false); } else trecho(l.de, l.ate);
  }

  /* ---------- velocidade e treino ---------- */
  function velocidade(v, doTreino) { S.vel = limite(Math.round(v), 25, 150); tab.playbackSpeed = S.vel / 100; if (!doTreino) pararTreino(); pintar(); }
  function pararTreino() { if (S.treino) { S.treino = null; pintar(); } }
  function volta() {
    if (!S.treino) return;
    const antes = S.treino.vel;
    if (S.treino.volta()) { velocidade(S.treino.vel, true); toast(S.treino.vel >= S.treino.ate ? `Chegou a ${S.treino.vel}%.` : `Subiu de ${antes}% para ${S.treino.vel}%.`); }
    pintar();
  }

  /* ---------- faixas e som ---------- */
  /** Com a gravação tocando, a tablatura só soa se a pessoa pedir; o metrônomo continua podendo. */
  function aplicarMix() {
    for (const [t, s] of mix) { tab.changeTrackVolume([t], S.midia && !S.junto ? 0 : s.volume); tab.changeTrackMute([t], s.mute); tab.changeTrackSolo([t], s.solo); }
    if (S.midia) { tab.isSynthesizerEnabled = S.junto || S.metro; S.midia.faixas.forEach((x) => { x.el.muted = S.mudasMidia.has(x.nome); }); tab.mediaVolume = S.volMidia; }
  }
  const mexer = (t, o) => { Object.assign(mix.get(t), o); aplicarMix(); pintar(); };
  const minhas = () => (S.minhas.length ? S.minhas.map((i) => S.score.tracks[i]) : [principal()]);
  const minhasNaMidia = () => (S.midia?.faixas || []).filter((x) => minhas().some((t) => S.tipos[t.index] === x.nome));
  const semMim = () => (minhasNaMidia().length ? minhasNaMidia().every((x) => S.mudasMidia.has(x.nome)) : Boolean(S.score) && minhas().every((t) => mix.get(t).mute));
  function tirarMinha() {
    const v = !semMim(), m = minhasNaMidia();
    if (S.midia && !m.length && !S.junto) return toast('Esta gravação não tem a sua parte separada. Use o sintetizador, ou um áudio com as faixas separadas.', true);
    if (m.length) m.forEach((x) => (v ? S.mudasMidia.add(x.nome) : S.mudasMidia.delete(x.nome)));
    minhas().forEach((t) => { mix.get(t).mute = v; });
    aplicarMix(); pintar();
  }
  const metronomo = () => { S.metro = !S.metro; tab.metronomeVolume = S.metro ? 0.8 : 0; aplicarMix(); pintar(); };
  const contagemLiga = () => { S.conta = !S.conta; tab.countInVolume = S.conta ? 0.8 : 0; pintar(); };

  /* ---------- desenho ---------- */
  const transpor = () => S.score.tracks.map((t) => (S.tom && S.tomModo === 'casas' && !t.isPercussion ? S.tom : 0));
  /** Muitos arquivos guardam teclado, voz e sopro em cordas de guitarra: para eles vale a partitura, não a tablatura. */
  const emCordas = (s) => s.isStringed && !s.isPercussion && !['teclado', 'voz', 'sopro'].includes(S.tipos[s.track.index]);
  function prepararPautas(como = S.como) {
    for (const t of S.score.tracks) for (const s of t.staves) { const corda = emCordas(s); s.showTablature = corda && como !== 'partitura'; s.showStandardNotation = !corda || como !== 'tab'; }
  }
  const temCordas = () => S.vistas.some((i) => S.score.tracks[i].staves.some(emCordas));
  let desenhado = false;
  /** Uma pancada de mudanças vira um desenho só. */
  let marcado = false;
  function desenhar() { if (marcado) return; marcado = true; queueMicrotask(() => { marcado = false; folha.classList.toggle('fita', gosto.fita); scroll.classList.toggle('escura', gosto.escura); scroll.classList.toggle('em-fita', gosto.fita); prepararPautas(); tab.updateSettings((s) => { ajustes(s); }); tab.renderTracks(S.vistas.map((i) => S.score.tracks[i])); }); }
  function ajustes(s) {
    s.display.scale = gosto.zoom; s.display.stretchForce = innerWidth < 640 ? 0.75 : 1; s.display.layoutMode = gosto.fita ? at.LayoutMode.Horizontal : at.LayoutMode.Page;
    s.player.scrollMode = gosto.fita ? at.ScrollMode.Smooth : at.ScrollMode.Continuous; s.player.scrollOffsetX = gosto.fita ? -Math.round(scroll.clientWidth * 0.3) : 0; s.player.scrollOffsetY = -30;
    for (const [k, v] of Object.entries(CORES[gosto.escura ? 'escura' : 'clara'])) s.display.resources[k] = at.model.Color.fromJson(v);
    s.notation.transpositionPitches = transpor();
  }
  function ver(lista) { S.vistas = lista; keep({ track: lista[0], mais: lista.slice(1) }); painelVivo(); desenhar(); pintar(); }
  const zoom = (d) => { gostar({ zoom: limite(Math.round((gosto.zoom + d * 0.1) * 10) / 10, 0.5, 2) }); localStorage.setItem('bm-partitura-zoom', gosto.zoom); desenhar(); pintar(); };
  function painelVivo() { const t = principal(); vivo.faixa(t, { nome: nomeFaixa(t), cordas: t.staves.some(emCordas), casas: S.tomModo === 'casas' ? S.tom : 0, afina: S.tomModo === 'afina' ? S.tom : 0 }); S.batida = undefined; mostrarAgora(); }
  function mostrarAgora() {
    if (!vivo.aberto || !tab.tickCache) return;
    const so = new Set([S.vistas[0]]), x = tab.tickCache.findBeat(so, S.tick);
    if (x?.beatLookup === S.batida) return;
    S.batida = x?.beatLookup;
    // todas as vozes e pautas da faixa; o que começou agora vem antes do que ainda está soando
    const soando = (y, novas) => (y ? y.beatLookup.highlightedBeats.filter((b) => so.has(b.beat.voice.bar.staff.track.index) && (!novas || b.playbackStart === y.beatLookup.start)).sort((a, b) => b.playbackStart - a.playbackStart).map((b) => b.beat) : []);
    let p = x?.nextBeat; for (let n = 0; p && !soando(p, true).some((b) => b.notes.length) && n < 8; n++) p = tab.tickCache.findBeat(so, p.start)?.nextBeat; // pula as pausas
    vivo.mostrar(soando(x), soando(p, true), soando(x, true));
  }
  const instrumento = () => { gostar({ aovivo: !gosto.aovivo }); vivo.ligar(gosto.aovivo); S.batida = undefined; mostrarAgora(); pintar(); if (S.tick) requestAnimationFrame(rolar); };

  function transporTom(n, modo = S.tomModo) {
    n = limite(n, -12, 12);
    const tick = S.tick, tocava = tocando(), antes = transpor().join();
    S.tom = n; S.tomModo = modo;
    // mantendo as casas, só o som muda: é como afinar mais baixo ou pôr o capotraste
    for (const t of S.score.tracks) if (!t.isPercussion) tab.changeTrackTranspositionPitch([t], modo === 'afina' ? n : 0);
    if (transpor().join() !== antes) { desenhar(); queueMicrotask(() => recarregarSom(tick, tocava)); }
    painelVivo(); pintar();
  }
  function recarregarSom(tick, tocava) {
    let sair = null; const faixa = S.trecho && { startTick: S.trecho.a, endTick: S.trecho.b };
    sair = tab.midiLoaded.on(() => { if (!sair) return; sair(); sair = null; if (faixa) tab.playbackRange = faixa; tab.tickPosition = tick; });
    tab.loadMidiForScore();
    if (tocava) tab.play();
  }

  /* ---------- de onde vem o som ---------- */
  const diaDo = (t) => [br(t.date), t.hour].filter(Boolean).join(' ');
  const fontes = [...info.audios.map((a) => ({ ...a, tipo: 'audio', chave: `audio:${a.id}`, nome: a.title || 'Gravação original' })), ...info.takes.map((t) => ({ ...t, tipo: 'take', stems: [], chave: `take:${t.id}`, nome: `Take ${t.take || ''}`.trim(), linha: [diaDo(t), t.avg && `nota ${t.avg.toFixed(1).replace('.', ',')}`, t.best && 'o melhor'].filter(Boolean).join(' · ') }))];
  let janela = null;
  function modo(m) { S.pronto = false; tab.updateSettings((s) => { s.player.playerMode = m; }); }
  function soltarMidia() { if (tocando()) tab.pause(); S.midia?.fechar(); janela?.remove(); janela = null; S.midia = null; S.fonte = null; S.mudasMidia.clear(); }
  async function usar(f, pontos, aberta) {
    const tick = S.tick;
    soltarMidia();
    if (!f) { S.score.applyFlatSyncPoints([]); modo(at.PlayerMode.EnabledSynthesizer); recarregarSom(tick); aplicarMix(); pintar(); return; }
    const m = aberta || await abrirMidia(f);
    S.midia = m; S.fonte = f;
    S.score.applyFlatSyncPoints(paraAlphaTab(pontos));
    modo(at.PlayerMode.EnabledExternalMediaWithSynthesizer);
    const saida = tab.player.output;
    saida.handler = { get backingTrackDuration() { return m.dur; }, get playbackRate() { return m.velocidade; }, set playbackRate(v) { m.velocidade = v; }, get masterVolume() { return m.volume; }, set masterVolume(v) { m.volume = v; }, seekTo: (ms) => m.ir(ms), play: () => { m.tocar(); }, pause: () => m.parar() };
    m.aoMudar = (ms) => saida.updatePosition(ms);
    m.aoFalhar = () => { tab.pause(); toast('O navegador não deixou tocar esta gravação. Toque em play de novo.', true); };
    m.aoAcabar = () => { if (S.sinc || !tocando()) return tab.pause(); if (S.repetir) { tab.tickPosition = S.trecho?.a || 0; volta(); m.tocar(); } else { tab.pause(); noInicio(); } };
    if (m.video) { janela = janelinha(m.video, { icone, aoFechar: () => { toast('Vídeo escondido. Para ver de novo, abra “Som”.'); pintar(); } }); meio.append(janela); }
    recarregarSom(tick); aplicarMix(); tab.playbackSpeed = S.vel / 100; pintar();
  }
  const ocupado = (v) => { page.classList.toggle('abrindo', v); page.setAttribute('aria-busy', String(v)); };
  let escolhas = 0;
  async function escolher(f, ajustarDeNovo) {
    escolhas++;
    fecharGaveta();
    ocupado(true);
    try {
      if (!f) return await usar(null);
      const pontos = arrumar(info.sync[f.chave] || [], S.ordem);
      await usar(f, pontos);
      if (!pontos.length || ajustarDeNovo) await abrirSinc(f, pontos);
    } catch (e) { toast(e.message, true); await usar(null); } finally { ocupado(false); }
  }
  async function abrirSinc(f, pontos) {
    tirarTrecho(); if (S.repetir) repetir(false); if (S.vel !== 100) velocidade(100);
    const b = f.tipo === 'audio' && f.beats ? await api('GET', `/materials/${f.id}/beats`) : { bpm: f.bpm || 0, beats: [] };
    const metro = S.metro;
    const aplicar = (p) => { S.score.applyFlatSyncPoints(paraAlphaTab(p)); tab.updateSyncPoints(); };
    S.sinc = sincronizar({ titulo: [f.nome, f.linha].filter(Boolean).join(', '), midia: S.midia, ordem: S.ordem, batidas: b.beats, bpm: b.bpm || f.bpm || 0, pontos, mesa: {
      irPara: irCompasso, compasso: () => S.i, nome: (i) => `${nomeBar(S.ordem[i].bar)}${S.ordem[i].occ ? ` (${S.ordem[i].occ + 1}ª vez)` : ''}`, parar: () => { if (tocando()) tab.pause(); }, tocando, tocar: (i) => { irCompasso(i); tab.play(); },
      soltar: () => { tab.isMediaEnabled = false; }, mudar: aplicar,
      ouvir: async (p) => { aplicar(p); tab.isMediaEnabled = true; if (!S.metro) metronomo(); },
      salvar: async (p) => { await api('PUT', `/materials/${id}/sync`, { key: f.chave, points: p }); if (p.length) info.sync[f.chave] = p; else delete info.sync[f.chave]; },
      sair: (p) => { S.sinc = null; page.classList.remove('sincronizando'); if (S.metro !== metro) metronomo(); tab.isMediaEnabled = true; if (tocando()) tab.pause(); if (p.length) { aplicar(p); irCompasso(0); } else { toast('Sem os compassos marcados, a tablatura toca com o sintetizador.'); usar(null); } pintar(); },
    } });
    page.classList.add('sincronizando');
    tocador.before(S.sinc.el); S.sinc.abrir();
  }

  /* ---------- gavetas ---------- */
  let gaveta = null;
  function fecharGaveta() { if (!gaveta) return; const g = gaveta; gaveta = null; g.el.remove(); g.ancora?.setAttribute('aria-expanded', 'false'); if (g.teclado) g.ancora.focus(); } // quem abriu pelo teclado volta para o botão
  function abrirGaveta(nome, titulo, montar, ancora) {
    const mesma = gaveta?.nome === nome; fecharGaveta(); if (mesma) return;
    const n = vivos.length, teclado = ancora?.matches(':focus-visible'), el = h('section', { class: 'gaveta', role: 'dialog', 'aria-label': titulo }, h('div', { class: 'gaveta-topo' }, h('h2', {}, titulo), h('button', { type: 'button', class: 'sm quiet', 'aria-label': 'Fechar', onclick: fecharGaveta }, icone('fechar'))), montar());
    const meusVivos = vivos.splice(n); vivos.push(() => { if (gaveta?.el === el) meusVivos.forEach((f) => f()); });
    page.append(el); ancora?.setAttribute('aria-expanded', 'true');
    gaveta = { nome, el, ancora, teclado }; meusVivos.forEach((f) => f());
    const pr = page.getBoundingClientRect(), ar = ancora?.getBoundingClientRect();
    el.style.setProperty('--x', `${ar ? limite(ar.left + ar.width / 2 - el.offsetWidth / 2, 8, pr.width - el.offsetWidth - 8) : 8}px`);
    el.style.setProperty('--y', `${ar && ar.top < pr.height / 2 ? pr.height - ar.bottom - el.offsetHeight - 8 : pr.bottom - tocador.getBoundingClientRect().top + 8}px`);
    if (!TOQUE) el.querySelector('input, select, .gaveta-corpo button')?.focus({ preventScroll: true });
  }
  const corpo = (...k) => h('div', { class: 'gaveta-corpo' }, ...k);
  addEventListener('pointerdown', (e) => {
    if (gaveta && !gaveta.el.contains(e.target) && !gaveta.ancora?.contains(e.target) && !e.target.closest('dialog, #toast')) fecharGaveta();
    if (!LARGO.matches && !lateral.hidden && !lateral.contains(e.target) && !e.target.closest('.abre-faixas, dialog, #toast')) faixas(false);
  });

  const gVel = () => {
    const faixa = h('input', { type: 'range', min: 25, max: 150, step: 1, 'aria-label': 'Velocidade em porcentagem', oninput: () => velocidade(Number(faixa.value)) }), grande = h('b', { class: 'num grandao' }), n = (v, min, max, rot) => h('input', { type: 'number', value: v, min, max, inputMode: 'numeric', 'aria-label': rot });
    const de = n(saved.treino?.de ?? 60, 25, 150, 'Começa em'), sobe = n(saved.treino?.sobe ?? 5, 1, 50, 'Sobe quanto'), cada = n(saved.treino?.cada ?? 2, 1, 50, 'A cada quantas repetições'), ate = n(saved.treino?.ate ?? 100, 25, 150, 'Até');
    const diz = h('p', { class: 'small', role: 'status' });
    vivos.push(() => { faixa.value = S.vel; grande.textContent = `${S.vel}%`; diz.hidden = !S.treino; if (S.treino) diz.textContent = S.treino.vel >= S.treino.ate ? `No alvo: ${S.treino.vel}%. Continua repetindo.` : `${S.treino.vel}%, repetição ${S.treino.vez} de ${S.treino.cada}.`; });
    const corpoVel = corpo(h('div', { class: 'row nowrap' }, h('button', { type: 'button', 'aria-label': '1% mais devagar', onclick: () => velocidade(S.vel - 1) }, '−1'), h('div', { class: 'grow centro' }, grande, fer({ texto: () => `${S.bpm || ''} BPM`, dica: 'Andamento na velocidade escolhida', classe: 'so-texto', fn: () => {} })), h('button', { type: 'button', 'aria-label': '1% mais rápido', onclick: () => velocidade(S.vel + 1) }, '+1')), faixa,
      h('div', { class: 'row tight' }, [50, 70, 80, 90, 100].map((v) => fer({ texto: `${v}%`, dica: `Tocar a ${v}%`, liga: () => S.vel === v, fn: () => velocidade(v) }))),
      h('h3', {}, 'Treino que acelera'), h('div', { class: 'treino' }, h('label', {}, 'Começa %', de), h('label', {}, 'Sobe %', sobe), h('label', {}, 'A cada (vezes)', cada), h('label', {}, 'Até %', ate)), diz,
      h('div', { class: 'row tight' }, fer({ texto: () => (S.treino ? 'Parar o treino' : 'Começar o treino'), dica: 'Repete o trecho marcado, cada vez mais rápido', classe: 'primary', fn: () => {
        if (S.treino) return pararTreino();
        const v = (x, a, b, d) => limite(Number(x.value) || d, a, b), c = { de: v(de, 25, 150, 60), sobe: v(sobe, 1, 50, 5), cada: v(cada, 1, 50, 2), ate: v(ate, 25, 150, 100) };
        keep({ treino: c });
        if (!S.trecho && S.partes.length) { const l = passagem(S.ordem, S.partes[Math.max(0, parteDe(S.i))], S.i); trecho(l.de, l.ate); } else if (!S.repetir) repetir(true);
        S.treino = treino(c); velocidade(S.treino.vel, true); noInicio(); if (!tocando()) tocar();
      } })), h('p', { class: 'small dim' }, 'Vale para o trecho marcado ou, sem trecho, para a parte em que você está.'));
    return corpoVel;
  };
  const gTom = () => {
    const diz = h('p', { class: 'small dim' }), n = h('b', { class: 'num grandao' }), capo = principal().staves[0].capo;
    vivos.push(() => { n.textContent = S.tom > 0 ? `+${S.tom}` : String(S.tom); diz.textContent = !S.tom ? 'No tom do arquivo.' : !temCordas() ? `${tons(S.tom)}. ${S.tomModo === 'casas' ? 'As notas mudam no desenho e no som.' : 'O desenho fica igual; muda só o som.'}` : S.tomModo === 'casas' ? `${tons(S.tom)}. As casas mudam no desenho e no som.` : S.tom < 0 ? `${tons(S.tom)}. As casas ficam iguais: afine o instrumento ${tons(S.tom)}.` : `${tons(S.tom)}. As casas ficam iguais: ponha o capotraste na ${S.tom + (capo || 0)}ª casa.`; });
    return corpo(h('div', { class: 'row nowrap' }, h('button', { type: 'button', 'aria-label': 'Meio tom abaixo', onclick: () => transporTom(S.tom - 1) }, '−'), h('div', { class: 'grow centro' }, n, h('span', { class: 'small dim' }, 'semitons')), h('button', { type: 'button', 'aria-label': 'Meio tom acima', onclick: () => transporTom(S.tom + 1) }, '+')),
      h('div', { class: 'row tight' }, fer({ texto: () => (temCordas() ? 'Mudar as casas' : 'Mudar o desenho'), dica: 'Muda as notas no desenho e no som, com a mesma afinação', liga: () => S.tomModo === 'casas', fn: () => transporTom(S.tom, 'casas') }), fer({ texto: () => (temCordas() ? 'Mesmas casas' : 'Só o som'), dica: 'Mantém o desenho: muda a afinação ou usa capotraste', liga: () => S.tomModo === 'afina', fn: () => transporTom(S.tom, 'afina') })), diz,
      capo ? h('p', { class: 'small' }, `O arquivo pede capotraste na ${capo}ª casa.`) : '', S.midia ? h('p', { class: 'small dim' }, 'A gravação continua no tom dela.') : '', h('div', {}, fer({ texto: 'Voltar ao tom do arquivo', dica: '', some: () => !S.tom, fn: () => transporTom(0) })));
  };
  const gVer = () => corpo(
    h('div', { class: 'row tight' }, [['tab', 'Tablatura'], ['partitura', 'Partitura'], ['duas', 'As duas']].map(([k, t]) => fer({ texto: t, dica: '', liga: () => S.como === k, some: () => !temCordas(), fn: () => { S.como = k; keep({ how: k }); desenhar(); pintar(); } }))),
    h('div', { class: 'row tight' }, fer({ texto: 'Em página', dica: 'Linhas uma embaixo da outra', liga: () => !gosto.fita, fn: () => { gostar({ fita: false }); desenhar(); pintar(); } }), fer({ texto: 'Em fita', dica: 'Uma linha só, que corre sozinha', liga: () => gosto.fita, fn: () => { gostar({ fita: true }); desenhar(); pintar(); } })),
    h('div', { class: 'row tight' }, fer({ texto: 'Folha clara', dica: '', liga: () => !gosto.escura, fn: () => { gostar({ escura: false }); desenhar(); pintar(); } }), fer({ texto: 'Folha escura', dica: '', liga: () => gosto.escura, fn: () => { gostar({ escura: true }); desenhar(); pintar(); } })),
    h('div', { class: 'row tight' }, h('button', { type: 'button', 'aria-label': 'Diminuir', onclick: () => zoom(-1) }, 'A−'), fer({ texto: () => `${Math.round(gosto.zoom * 100)}%`, dica: 'Tamanho normal', fn: () => { gostar({ zoom: 1.1 }); zoom(-1); } }), h('button', { type: 'button', 'aria-label': 'Aumentar', onclick: () => zoom(1) }, 'A+')));
  const gSom = () => {
    const linha = (f) => { const ok = !f || Boolean(info.sync[f.chave]?.length), usa = S.fonte === f; return h('li', {}, h('button', { type: 'button', class: 'fonte', 'aria-pressed': String(usa), onclick: () => (S.fonte === f ? fecharGaveta() : escolher(f)) }, h('span', { class: 'grow' }, h('b', {}, f ? f.nome : 'Sintetizador'), h('span', { class: 'small dim' }, f ? [f.linha, f.stems.length > 1 && 'faixas separadas'].filter(Boolean).join(' · ') : 'o som do próprio arquivo, com todas as faixas')), !ok && h('span', { class: 'falta' }, 'falta sincronizar'))); };
    const a = fontes.filter((f) => f.tipo === 'audio'), t = fontes.filter((f) => f.tipo === 'take'), m = S.midia, vol = (rot, v, fn) => h('label', { class: 'volume' }, rot, h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: v, oninput: (e) => fn(Number(e.target.value)) }));
    return corpo(
      m ? h('div', { class: 'agora' }, vol('Gravação', S.volMidia, (v) => { S.volMidia = v; aplicarMix(); }),
        m.faixas.length ? h('div', { class: 'row tight' }, m.faixas.map((x) => fer({ texto: INST[x.nome] || x.nome[0].toUpperCase() + x.nome.slice(1), dica: 'Ouvir ou calar esta faixa da gravação', liga: () => !S.mudasMidia.has(x.nome), fn: () => { if (!S.mudasMidia.delete(x.nome)) S.mudasMidia.add(x.nome); aplicarMix(); pintar(); } }))) : '',
        h('div', { class: 'row tight' }, fer({ texto: 'Tocar a tablatura junto', dica: 'Mistura o sintetizador com a gravação', liga: () => S.junto, fn: () => { S.junto = !S.junto; aplicarMix(); pintar(); } }), fer({ texto: 'Ajustar a sincronia', dica: '', fn: () => escolher(S.fonte, true) }), janela?.hidden ? fer({ texto: 'Mostrar o vídeo', dica: '', fn: () => { janela.hidden = false; fecharGaveta(); } }) : '')) : '',
      h('ul', { class: 'fontes' }, linha(null)), a.length ? [h('h3', {}, 'Gravação original'), h('ul', { class: 'fontes' }, a.map(linha))] : '', t.length ? [h('h3', {}, 'Takes da banda'), h('ul', { class: 'fontes' }, t.map(linha))] : '',
      !fontes.length && h('p', { class: 'small dim' }, 'Envie a gravação original na página da música, ou dê nome a um take do ensaio, para tocar junto com a banda de verdade.'));
  };
  const item = (ico, texto, fn, props) => h('button', { type: 'button', class: 'item', onclick: () => { fecharGaveta(); fn(); }, ...props }, icone(ico), texto);
  function baixarGp() {
    const nome = `${info.song.title}.gp`.replace(/[\\/:*?"<>|]/g, '');
    if (/^(gp|gp[345x]|gpx)$/i.test(info.ext)) return Object.assign(h('a', { href: `/api/materials/${id}`, download: '' }), {}).click();
    const u = URL.createObjectURL(new Blob([new at.exporter.Gp7Exporter().export(S.score, tab.settings)])); h('a', { href: u, download: nome }).click(); setTimeout(() => URL.revokeObjectURL(u), 10000);
  }
  const papel = () => { toast('Preparando a folha…'); return imprimir(at, { score: S.score, faixas: S.vistas, titulo: info.song.title, linha: [info.song.artist, S.vistas.map((i) => nomeFaixa(S.score.tracks[i])).join(' e '), S.tom && tons(S.tom), info.source === 'Tirada do ensaio' ? 'acordes ouvidos no ensaio' : info.auto && 'rascunho automático', info.source === 'Base gerada' && 'base gerada'].filter(Boolean).join(' · '), perfil: at.StaveProfile.Default, transpor: transpor() }); };
  const desfazer = act(async () => { if (!await confirmBox('Voltar à versão anterior?', 'A versão de agora será trocada pela que existia antes da última correção.', 'Voltar à anterior')) return; await api('POST', `/materials/${id}/undo`); location.reload(); });
  const noEditor = () => `/editor.html?m=${id}${S.i ? `&c=${S.ordem[S.i].bar}` : ''}`; // abre no compasso em que se está
  const gMais = () => corpo(
    h('div', { class: 'so-celular' }, h('div', { class: 'grade' }, [...ferramentas(), TELA_CHEIA].map((f) => fer(f)))),
    h('div', { class: 'itens' },
      item('recado', 'Recado neste compasso', () => avisos.abrir(S.ordem[S.i].bar)), avisos.total ? item('recado', `Ver todos os recados (${avisos.total})`, () => avisos.todos()) : '',
      h('a', { class: 'item', href: noEditor() }, icone('corrigir'), 'Corrigir a tablatura'), info.undo ? item('voltar', 'Desfazer a última correção', desfazer) : '',
      item('baixar', 'Baixar Guitar Pro', baixarGp), item('baixar', 'Baixar MIDI', () => tab.downloadMidi()), item('imprimir', 'Imprimir esta faixa', () => papel().catch(() => toast('Não deu para preparar a folha.', true))), item('teclado_', 'Atalhos do teclado', ajuda, { class: 'item wideonly' })),
    h('label', { class: 'pedal' }, 'Pedal Bluetooth', h('select', { class: 'mini', onchange: (e) => gostar({ pedal: e.target.value }) }, [['tocar', 'toca e volta ao início'], ['compasso', 'anda um compasso'], ['parte', 'anda uma parte'], ['folha', 'vira a folha']].map(([v, t]) => h('option', { value: v, selected: v === gosto.pedal }, t)))));
  function ajuda() {
    dialog('Atalhos do teclado', () => h('dl', { class: 'atalhos' }, [['Espaço', 'tocar e pausar'], ['← →', 'compasso anterior e próximo'], ['Home', 'voltar ao início'], ['[ ]', 'começo e fim do trecho'], ['L', 'repetir'], ['P', 'repetir a parte'], ['− =', 'mais devagar, mais rápido'], ['M', 'metrônomo'], ['C', 'contagem'], ['S', 'sem a minha parte'], ['I', 'instrumento ao vivo'], ['V', 'página ou fita'], ['N', 'recado neste compasso'], ['F', 'tela cheia'], ['?', 'esta ajuda']].flatMap(([k, t]) => [h('dt', {}, k), h('dd', {}, t)])));
  }
  const cheia = () => { const on = document.fullscreenElement || page.classList.contains('cheia'); if (on) { document.exitFullscreen?.().catch(() => {}); page.classList.remove('cheia'); } else { page.classList.add('cheia'); document.documentElement.requestFullscreen?.().catch(() => {}); } pintar(); };
  document.addEventListener('fullscreenchange', () => { page.classList.toggle('cheia', Boolean(document.fullscreenElement)); pintar(); });

  /* ---------- painel de faixas ---------- */
  const lateral = h('aside', { class: 'lateral', 'aria-label': 'Faixas', hidden: true }), lista = h('ul', { class: 'trilhas' });
  function faixas(v = lateral.hidden) { lateral.hidden = !v; if (LARGO.matches) gostar({ lateral: v }); pintar(); if (gosto.fita && desenhado) desenhar(); }
  function montarFaixas() {
    lateral.replaceChildren(h('div', { class: 'gaveta-topo' }, h('h2', {}, 'Faixas'), h('button', { type: 'button', class: 'sm quiet', 'aria-label': 'Fechar as faixas', onclick: () => faixas(false) }, icone('fechar'))), lista);
    const avisoMidia = h('p', { class: 'small dim' }, 'O som vem da gravação. Para ouvir estas faixas, abra “Som” e ligue “Tocar a tablatura junto”.'); vivos.push(() => { avisoMidia.hidden = !S.midia || S.junto; }); lateral.append(avisoMidia);
    lista.replaceChildren(...S.score.tracks.map((t, i) => {
      const s = mix.get(t), vol = h('input', { type: 'range', min: 0, max: 1.5, step: 0.05, value: s.volume, 'aria-label': `Volume de ${nomeFaixa(t)}`, oninput: () => mexer(t, { volume: Number(vol.value) }) });
      const li = h('li', {}, h('button', { type: 'button', class: 'trilha', onclick: () => { ver([i]); if (!LARGO.matches) faixas(false); } }, icone(S.tipos[i]), h('span', { class: 'grow' }, h('b', {}, nomeFaixa(t)), S.minhas.includes(i) && h('span', { class: 'minha' }, 'minha parte'))),
        fer({ ico: 'junto', dica: 'Ver junto com a faixa aberta', classe: 'mini-b', liga: () => S.vistas.includes(i), some: () => S.score.tracks.length < 2 || (S.vistas.length === 1 && S.vistas[0] === i), fn: () => { const l = S.vistas.includes(i) ? S.vistas.filter((x) => x !== i) : [...S.vistas, i]; if (l.length) ver(l); } }),
        h('div', { class: 'trilha-som' }, vol, fer({ texto: 'Mudo', dica: `Calar ${nomeFaixa(t)}`, classe: 'mini-b', liga: () => s.mute, fn: () => mexer(t, { mute: !s.mute }) }), fer({ texto: 'Só esta', dica: `Ouvir só ${nomeFaixa(t)}`, classe: 'mini-b', liga: () => s.solo, fn: () => mexer(t, { solo: !s.solo }) })));
      vivos.push(() => { li.className = `${S.vistas[0] === i ? 'vendo' : ''}${s.mute ? ' calada' : ''}`; li.firstChild.setAttribute('aria-pressed', String(S.vistas[0] === i)); });
      return li;
    }));
  }

  /* ---------- barra de baixo ---------- */
  const ferramentas = () => [
    { ico: 'semmim', texto: 'Sem mim', dica: 'Cala a sua parte para você tocar no lugar dela', tecla: 'S', liga: semMim, fn: tirarMinha },
    { ico: 'metronomo', texto: 'Metrônomo', dica: 'Liga e desliga o metrônomo', tecla: 'M', liga: () => S.metro, fn: metronomo },
    { ico: 'contagem', texto: 'Contagem', dica: 'Conta um compasso antes de começar', tecla: 'C', liga: () => S.conta, fn: contagemLiga },
    { ico: 'tom', texto: () => (S.tom ? `Tom ${S.tom > 0 ? '+' : ''}${S.tom}` : 'Tom'), dica: 'Transpor em semitons', liga: () => S.tom !== 0, fn: (e, b) => abrirGaveta('tom', 'Tom', gTom, b.closest('.gaveta') ? ancoraMais : b) },
    { ico: 'som', texto: () => (S.fonte ? (S.fonte.tipo === 'take' ? 'Take' : 'Original') : 'Som'), dica: 'De onde vem o som: sintetizador, gravação original ou take da banda', liga: () => Boolean(S.fonte), fn: (e, b) => abrirGaveta('som', 'De onde vem o som', gSom, b.closest('.gaveta') ? ancoraMais : b) },
    { ico: 'ver', texto: 'Ver', dica: 'Tablatura, partitura, página, fita, tamanho e cor da folha', fn: (e, b) => abrirGaveta('ver', 'Forma de ver', gVer, b.closest('.gaveta') ? ancoraMais : b) },
  ];
  const TELA_CHEIA = { ico: 'cheia', texto: 'Tela cheia', dica: 'Só a folha e os controles', tecla: 'F', liga: () => page.classList.contains('cheia'), fn: () => { fecharGaveta(); cheia(); } };
  const go = fer({ ico: () => (contagem || S.tocando ? 'pausar' : 'tocar'), dica: 'Tocar e pausar', tecla: 'espaço', classe: 'tocar-b', fn: tocar }), compasso = h('span', { class: 'num' }), tempo = h('span', { class: 'num dim' }, 'Carregando os sons…');
  const barra = h('input', { type: 'range', min: 0, max: 1, value: 0, 'aria-label': 'Posição na música', oninput: () => irTick(Number(barra.value)), onkeydown: (e) => { const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -4, PageUp: 4 }[e.key], i = e.key === 'Home' ? 0 : e.key === 'End' ? Infinity : d && S.i + d; if (i === undefined || !S.ordem.length) return; e.preventDefault(); irCompasso(i); barra.value = S.tick; } }), marcos = h('div', { class: 'marcos', 'aria-hidden': 'true' }), faixaTrecho = h('i', { class: 'trecho', hidden: true });
  const ancoraMais = fer({ ico: 'mais', texto: 'Mais', dica: 'Recados, corrigir, baixar, imprimir', fn: (e, b) => abrirGaveta('mais', 'Mais', gMais, b) });
  const tocador = h('div', { class: 'tocador' },
    h('div', { class: 'tocador-linha' }, fer({ ico: 'inicio', dica: 'Voltar ao início (ou ao começo do trecho)', tecla: 'Home', classe: 'redondo', fn: () => noInicio() }), go,
      h('div', { class: 'tocador-pos' }, h('div', { class: 'linha' }, marcos, barra), h('div', { class: 'row nowrap between' }, compasso, tempo))),
    h('div', { class: 'ferramentas', role: 'toolbar', 'aria-label': 'Ferramentas' },
      fer({ ico: () => (S.score ? S.tipos[S.vistas[0]] : 'faixas'), texto: () => (S.score ? (S.vistas.length > 1 ? `${S.vistas.length} faixas` : nomeFaixa(principal())) : 'Faixas'), dica: 'Faixas do arquivo: ver, volume, mudo', classe: 'abre-faixas', liga: () => !lateral.hidden, fn: () => { fecharGaveta(); faixas(); } }),
      fer({ ico: 'velocidade', texto: () => `${S.vel}%`, dica: 'Velocidade e treino que acelera', tecla: '− =', liga: () => S.vel !== 100, fn: (e, b) => abrirGaveta('vel', 'Velocidade', gVel, b) }), h('span', { class: 'bpm num dim' }),
      h('div', { class: 'grupo' }, fer({ ico: 'a', dica: 'Começo do trecho neste compasso', tecla: '[', classe: 'so-largo', liga: () => Boolean(S.trecho), fn: () => marcar(-1) }), fer({ ico: 'repetir', texto: () => (S.trecho ? (S.trecho.de === S.trecho.ate ? `C. ${nomeBar(S.ordem[S.trecho.de].bar)}` : `C. ${nomeBar(S.ordem[S.trecho.de].bar)}–${nomeBar(S.ordem[S.trecho.ate].bar)}`) : 'Repetir'), dica: 'Repetir o trecho ou a música', tecla: 'L', liga: () => S.repetir, fn: (e, b) => (LARGO.matches ? repetir() : abrirGaveta('rep', 'Repetir', gRep, b)) }), fer({ ico: 'b', dica: 'Fim do trecho neste compasso', tecla: ']', classe: 'so-largo', liga: () => Boolean(S.trecho), fn: () => marcar(1) }), fer({ ico: 'fechar', dica: 'Tirar o trecho marcado', classe: 'so-largo', some: () => !S.trecho, fn: () => { tirarTrecho(); repetir(false); } })),
      ferramentas().map((f) => fer({ ...f, classe: 'so-largo' })),
      fer({ ico: 'braco', texto: () => (S.score ? { bateria: 'Tambores', teclas: 'Teclas', cordas: 'Braço' }[vivo.tipo] || 'Braço' : 'Braço'), dica: 'Mostra no instrumento o que se toca agora', tecla: 'I', liga: () => gosto.aovivo, fn: instrumento }), fer({ ...TELA_CHEIA, texto: '', classe: 'so-largo' }), ancoraMais));
  const gRep = () => corpo(h('div', { class: 'grade dupla' },
    fer({ ico: 'repetir', texto: () => (S.repetir ? 'Repetindo' : 'Repetir'), dica: 'Liga e desliga a repetição', liga: () => S.repetir, fn: () => repetir() }), fer({ ico: 'repetir', texto: 'Esta parte', dica: 'Repete a parte em que você está', some: () => !S.partes.length, fn: () => repetirParte() }),
    fer({ ico: 'a', texto: 'Começa aqui', dica: 'Começo do trecho neste compasso', fn: () => marcar(-1) }), fer({ ico: 'b', texto: 'Acaba aqui', dica: 'Fim do trecho neste compasso', fn: () => marcar(1) }), fer({ ico: 'fechar', texto: 'Tirar o trecho', dica: '', some: () => !S.trecho, fn: () => { tirarTrecho(); repetir(false); } })),
    h('p', { class: 'small dim' }, 'Também dá para segurar o dedo na folha e arrastar por cima dos compassos.'));

  /* ---------- topo ---------- */
  const selo = info.source === 'Tirada do ensaio' ? ['Tirada do ensaio', info.note] : info.auto ? ['Rascunho automático', info.note || 'Escrito pelo app ouvindo a gravação. Confira antes de confiar.'] : info.source === 'Base gerada' ? ['Base gerada', info.note || 'Feita com os acordes, a estrutura e o BPM da música. Não é a tablatura da gravação.'] : null;
  const troca = info.tabs.length > 1 ? h('select', { class: 'troca', 'aria-label': 'Trocar de tablatura', onchange: () => { location.href = `/partitura.html?m=${troca.value}`; } }, info.tabs.map((t) => h('option', { value: t.id, selected: t.id === id }, [t.title, INST[t.instrument] && !t.title.toLowerCase().includes(INST[t.instrument].toLowerCase()) && INST[t.instrument]].filter(Boolean).join(', ')))) : h('span', { class: 'small dim corta' }, info.title);
  const topo = h('header', { class: 'tb-topo' }, h('a', { class: 'btn sm', href: back, 'aria-label': 'Voltar para a música' }, icone('voltar')), h('div', { class: 'grow' }, h('h1', {}, info.song.title), h('div', { class: 'sub' }, info.song.artist && h('span', { class: 'small dim corta artista' }, info.song.artist), troca)),
    selo && h('button', { type: 'button', class: 'selo', title: selo[1], onclick: () => dialog(selo[0], () => h('div', { class: 'stack' }, h('p', {}, selo[1]), h('div', { class: 'row' }, h('a', { class: 'btn primary', href: noEditor() }, 'Corrigir a tablatura')))) }, selo[0]), h('a', { class: 'btn sm wideonly', href: `/editor.html?m=${id}`, onclick: (e) => { e.currentTarget.href = noEditor(); } }, 'Corrigir'));
  const secoes = h('div', { class: 'partes', role: 'navigation', 'aria-label': 'Partes da música', hidden: true });
  function montarPartes() {
    const bl = S.partes.some((p) => p.bloco);
    secoes.replaceChildren(fer({ ico: 'repetir', texto: bl ? 'Repetir estes' : 'Repetir a parte', dica: 'Repete a parte em que você está', tecla: 'P', classe: 'rep-parte', liga: () => { const l = S.repetir && S.trecho && passagem(S.ordem, S.partes[parteDe(S.i)] || S.partes[0], S.i); return l && l.de === S.trecho.de && l.ate === S.trecho.ate; }, fn: () => repetirParte() }),
      h('div', { class: 'partes-lista' }, S.partes.map((p) => h('button', { type: 'button', class: 'parte', title: 'Um toque vai para a parte; dois toques repetem', onclick: () => { const l = passagem(S.ordem, p, S.i); if (l) { escolhida = true; irCompasso(l.de); } }, ondblclick: () => { const l = passagem(S.ordem, p, S.i); if (l) trecho(l.de, l.ate); } }, p.nome))));
    secoes.hidden = S.partes.length < 2;
    marcos.replaceChildren(faixaTrecho, ...S.partes.slice(1).map((p) => { const l = passagem(S.ordem, p); return l ? h('b', { style: { left: `${S.inicios[l.de] / S.fim * 100}%` } }) : ''; }).filter(Boolean));
  }
  const avisos = recados({ camada, material: id, lista: info.notes, admin: info.admin, nomeDo: nomeBar, irPara: (bar) => irCompasso(S.ordem.findIndex((o) => o.bar === bar)), mudou: pintar });
  meio.append(lateral, scroll);
  page.replaceChildren(topo, secoes, meio, vivo.el, tocador);
  const bpm = tocador.querySelector('.bpm');

  /* ---------- o que muda a cada instante: um desenho por quadro ---------- */
  let quadro = 0, parteAgora = -1, iAntes = -1, escolhida = false; // escolhida: a pessoa tocou na parte; mexer na lista faria o segundo toque cair em outra
  function agendar() { quadro ||= requestAnimationFrame(tela); }
  function tela() {
    quadro = 0;
    if (!S.ordem.length) return;
    S.i = posicao(S.inicios, S.tick + 1);
    if (document.activeElement !== barra || S.tocando) barra.value = S.tick;
    if (S.i !== iAntes) {
      iAntes = S.i; const o = S.ordem[S.i];
      compasso.replaceChildren(h('span', { class: 'so-largo-t' }, 'Compasso '), h('b', {}, nomeBar(o.bar)), ` de ${S.score.masterBars.length}`, o.occ ? h('span', { class: 'dim' }, ` (${o.occ + 1}ª vez)`) : ''); barra.setAttribute('aria-valuetext', compasso.textContent);
      const p = parteDe(S.i);
      if (p !== parteAgora) { parteAgora = p; [...secoes.querySelectorAll('.parte')].forEach((b, k) => { b.classList.toggle('aqui', k === p); if (k === p) { b.setAttribute('aria-current', 'true'); const l = b.parentElement; if (!escolhida) l.scrollTo({ left: b.offsetLeft - l.clientWidth / 2 + b.offsetWidth / 2, behavior: 'smooth' }); } else b.removeAttribute('aria-current'); }); escolhida = false; }
      if (secoes.firstChild) pintar();
    }
    if (S.pronto || S.dura) tempo.textContent = `${clock(S.tempo / 1000)} / ${clock(S.dura / 1000)}`;
    const t = S.trecho; faixaTrecho.hidden = !t; if (t) { faixaTrecho.style.left = `${t.a / S.fim * 100}%`; faixaTrecho.style.width = `${(t.b - t.a) / S.fim * 100}%`; }
  }
  vivos.push(() => { bpm.textContent = S.bpm ? `${S.bpm} BPM` : ''; });

  /* ---------- tela acesa e teclas de mídia ---------- */
  let trava = null;
  async function acesa() { if (S.tocando && document.visibilityState === 'visible') trava ||= await navigator.wakeLock?.request('screen').catch(() => null); else if (!S.tocando) { trava?.release(); trava = null; } }
  document.addEventListener('visibilitychange', () => { trava = null; acesa(); });
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: info.song.title, artist: info.song.artist || info.title });
    for (const [k, f] of [['play', tocar], ['pause', tocar], ['previoustrack', () => vizinho(-1)], ['nexttrack', () => vizinho(1)]]) try { navigator.mediaSession.setActionHandler(k, f); } catch { /* este navegador não tem a tecla */ }
  }

  /* ---------- alphaTab ---------- */
  const tab = new at.AlphaTabApi(sheet, {
    core: { fontDirectory: '/alphatab/font/', scriptFile: `${location.origin}/alphatab/alphaTab.min.js`, includeNoteBounds: false },
    display: { scale: gosto.zoom, resources: CORES[gosto.escura ? 'escura' : 'clara'] },
    notation: { elements: SEM_TITULO },
    player: { playerMode: at.PlayerMode.EnabledSynthesizer, soundFont: '/alphatab/soundfont/default.sf3', scrollElement: scroll, scrollOffsetY: -30, scrollMode: at.ScrollMode.Continuous, resetPlaybackRangeOnClick: false, touchHoldTimeInMilliseconds: 350 },
  });
  /** A ordem tocada depende das repetições do arquivo; só se sabe com o som montado. */
  function mapear() {
    const c = tab.tickCache; if (!c || !c.masterBars.length) return;
    const o = ordemTocada(c.masterBars.map((m) => m.masterBar.index));
    S.inicios = c.masterBars.map((m) => m.start); S.fim = c.masterBars.at(-1).end;
    S.ordem = o.map((x, i) => ({ ...x, seminimas: (c.masterBars[i].end - c.masterBars[i].start) / 960, bpm: c.masterBars[i].tempo }));
    barra.max = S.fim; if (!S.bpm) S.bpm = Math.round(S.ordem[0].bpm * S.vel / 100);
    S.partes = partes(S.score.masterBars.map((m) => m.section?.text || m.section?.marker || ''), S.score.masterBars.length);
    montarPartes(); iAntes = parteAgora = -1; agendar(); pintar();
  }
  tab.scoreLoaded.on((s) => {
    if (S.score) return; // trocar de faixa avisa de novo
    S.score = s;
    if (!s.tracks.some((t) => t.staves.some((x) => x.bars.some((b) => b.voices.some((v) => v.beats.some((y) => y.notes.length)))))) { queueMicrotask(() => { tab.destroy(); falha('O arquivo abriu, mas não tem nenhuma nota escrita.', back, h('a', { class: 'btn', href: `/editor.html?m=${id}` }, 'Escrever no editor')); }); return; }
    for (const t of s.tracks) mix.set(t, { mute: false, solo: false, volume: 1 });
    for (const t of s.tracks) for (const x of t.staves) if (x.stringTuning?.name) x.stringTuning.name = nomeAfinacao(x.stringTuning.name);
    S.tipos = s.tracks.map(instrumentoDa); S.minhas = minhasFaixas(S.tipos, meus);
    const ok = (i) => Number.isInteger(i) && i >= 0 && i < s.tracks.length, quer = S.minhas[0] ?? minhasFaixas(S.tipos, [info.instrument])[0] ?? 0;
    S.vistas = ok(saved.track) ? [saved.track, ...(saved.mais || []).filter((i) => ok(i) && i !== saved.track)] : [quer];
    montarFaixas(); lateral.hidden = !(LARGO.matches && gosto.lateral && s.tracks.length > 1);
    if (gosto.aovivo) vivo.ligar(true);
    desenhar(); painelVivo(); pintar();
  });
  tab.soundFontLoad.on((e) => { if (!S.pronto && e.total) tempo.textContent = `Carregando os sons… ${Math.round(e.loaded / e.total * 100)}%`; });
  tab.postRenderFinished.on(() => { desenhado = true; sessionStorage.removeItem('bm-de-novo'); wait.remove(); if (S.tick) requestAnimationFrame(rolar); /* o desenho mudou de tamanho: volta ao compasso em que se estava */ avisos.desenhar((bar) => { const b = tab.boundsLookup?.findMasterBarByIndex(bar); return b && { x: b.realBounds.x, y: b.realBounds.y, largura: folha.scrollWidth }; }); });
  /** Quem vem do vídeo de um ensaio, ou abre a base tirada de um, já começa com ele tocando junto. */
  let comecou = false;
  function comecar() {
    if (comecou || !S.pronto || !S.ordem.length) return;
    comecou = true;
    const quer = new URLSearchParams(location.search).get('com') || (info.take && `take:${info.take}`), f = quer && fontes.find((x) => x.chave === quer);
    if (f && info.sync[f.chave]?.length) acompanhar(f);
  }
  /** Sem ninguém ter pedido: a folha continua livre enquanto o vídeo abre, e quem começou a tocar antes dele segue como está. */
  async function acompanhar(f) {
    const vez = escolhas, tick = S.tick; let tarde = false; page.classList.add('chegando');
    const abre = abrirMidia(f).then((m) => { if (tarde) m.fechar(); return m; });
    try {
      const m = await Promise.race([abre, new Promise((_, no) => { setTimeout(() => no(new Error('O vídeo do ensaio está demorando para abrir. Para tentar de novo, toque em “Som”.')), 10_000); })]);
      if (escolhas !== vez || tocando() || S.tick !== tick || S.sinc) { m.fechar(); if (escolhas === vez) toast('O vídeo do ensaio abriu. Para tocar com ele, escolha em “Som”.'); return; }
      if (gaveta?.nome === 'som') fecharGaveta(); // mostrava a fonte de antes
      await usar(f, arrumar(info.sync[f.chave], S.ordem), m);
    } catch (e) { tarde = true; if (escolhas === vez) toast(e.message, true); } finally { page.classList.remove('chegando'); }
  }
  tab.midiLoaded.on((e) => { S.dura = e.endTime; mapear(); comecar(); });
  tab.playerReady.on(() => { S.pronto = true; page.classList.add('pronta'); aplicarMix(); pintar(); agendar(); comecar(); });
  tab.playerStateChanged.on((e) => { S.tocando = e.state === 1; page.classList.toggle('tocando', S.tocando); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = S.tocando ? 'playing' : 'paused'; acesa(); pintar(); });
  tab.playerPositionChanged.on((e) => {
    S.tick = e.currentTick; S.tempo = e.currentTime; S.dura = e.endTime || S.dura;
    const bpmAgora = Math.round(S.tocando && e.modifiedTempo ? e.modifiedTempo : (e.originalTempo || S.ordem[S.i]?.bpm || 0) * S.vel / 100);
    if (bpmAgora && bpmAgora !== S.bpm) { S.bpm = bpmAgora; pintar(); }
    if (!S.tocando) { S.batida = undefined; mostrarAgora(); }
    agendar();
  });
  tab.playerFinished.on(() => { if (S.repetir) volta(); }); // avisa a cada volta do trecho
  tab.activeBeatsChanged.on(() => { if (S.tocando) mostrarAgora(); });
  tab.playbackRangeChanged.on((e) => {
    const x = e.playbackRange;
    if (!x) { S.trecho = null; } else { S.trecho = { a: x.startTick, b: x.endTick, de: posicao(S.inicios, x.startTick + 1), ate: posicao(S.inicios, x.endTick - 1) }; if (!S.repetir) { S.repetir = true; tab.isLooping = true; } }
    pintar(); agendar();
  });
  // Um toque fora do trecho tira o trecho e vai para a nota; dentro, só vai para a nota.
  let apertada = null;
  tab.beatMouseDown.on((b) => { apertada = b; });
  tab.beatMouseUp.on((b) => {
    const igual = b && b === apertada; apertada = null;
    if (!igual || !tab.tickCache) return;
    const t = tab.tickCache.getBeatStart(b);
    if (S.trecho && (t < S.trecho.a || t >= S.trecho.b)) irTick(t); else { S.tick = t; S.batida = undefined; mostrarAgora(); agendar(); }
  });
  tab.error.on((e) => { console.error(e);
    // O desenhista não carregou (rede piscou, app acabou de atualizar): uma nova tentativa quase sempre resolve.
    if (!desenhado && /did not start/.test(e.message || '') && !sessionStorage.getItem('bm-de-novo')) { sessionStorage.setItem('bm-de-novo', '1'); location.reload(); return; }
    if (!S.score) falha('O arquivo parece estar danificado ou em um formato que este visualizador não lê. Exporte de novo como Guitar Pro (.gp) ou MusicXML.', back); else if (!desenhado) falha('O desenho desta tablatura falhou. Tente abrir de novo; se continuar, exporte o arquivo outra vez.', back); });
  tab.soundFontLoadFailed.on(() => { tempo.textContent = 'Sem som: os timbres não carregaram'; toast('Os sons não carregaram. Confira a conexão e abra de novo; a folha continua funcionando.', true); });

  /* ---------- teclado e pedal ---------- */
  const TECLAS = { ' ': tocar, ArrowLeft: () => vizinho(-1), ArrowRight: () => vizinho(1), Home: noInicio, '[': () => marcar(-1), ']': () => marcar(1), '-': () => velocidade(S.vel - 5), '=': () => velocidade(S.vel + 5), '+': () => velocidade(S.vel + 5), l: () => repetir(), p: () => repetirParte(), m: metronomo, c: contagemLiga, s: tirarMinha, i: instrumento, v: () => { gostar({ fita: !gosto.fita }); desenhar(); pintar(); }, n: () => avisos.abrir(S.ordem[S.i].bar), f: cheia, '?': ajuda };
  const outraParte = (d) => { const p = S.partes[parteDe(S.i) + d], l = p && passagem(S.ordem, p); if (l) irCompasso(l.de); };
  const virar = (d) => scroll.scrollBy({ [gosto.fita ? 'left' : 'top']: d * (gosto.fita ? scroll.clientWidth : scroll.clientHeight) * 0.85, behavior: 'smooth' });
  const PEDAL = { tocar: (d) => (d > 0 ? tocar() : noInicio()), compasso: vizinho, parte: outraParte, folha: virar };
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (gaveta) fecharGaveta(); else if (!LARGO.matches && !lateral.hidden) faixas(false); else if (!document.fullscreenElement) page.classList.remove('cheia'); return; }
    if (busyKey(e) || !S.score || !S.ordem.length) return;
    if (S.sinc?.tecla(e)) return e.preventDefault();
    const f = /^Page(Up|Down)$/.test(e.key) ? () => PEDAL[gosto.pedal](e.key === 'PageDown' ? 1 : -1) : TECLAS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!f || (e.repeat && !/^Arrow|^[-=+]$/.test(e.key))) return;
    if (S.sinc && !/^Arrow/.test(e.key)) return;
    e.preventDefault(); f();
  });
  // Depois de um clique, o espaço volta a ser tocar e pausar, e não o último botão.
  page.addEventListener('click', (e) => { if (e.detail) document.activeElement?.closest('button, a')?.blur(); });
  page.addEventListener('change', (e) => { if (e.target.type === 'range') e.target.blur(); });
  addEventListener('beforeunload', (e) => { if (S.sinc) e.preventDefault(); });
  let larguraAntes = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== larguraAntes) { larguraAntes = innerWidth; fecharGaveta(); } });
  tab.load(data);
}
start().catch((e) => { console.error(e); falha(e.status === 401 ? 'Entre na sua conta e abra de novo pela página da música.' : e.message); });
