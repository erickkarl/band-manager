// Editor de tablaturas: o alphaTab desenha, o cursor fica por cima e as mudanças passam pela Obra (editor-modelo.js).
import { h, api, band, toast, INST, dialog, confirmBox, sendFile, act, busyKey, field, input, select, values } from './ui.js';
import { Obra, NOVOS, PECAS, DURACOES, nomeNota, emTempos } from './editor-modelo.js';

const at = window.alphaTab, page = document.getElementById('page'), q = new URLSearchParams(location.search), mat = Number(q.get('m')) || 0, musica = Number(q.get('s')) || 0;
const inst = Object.hasOwn(NOVOS, q.get('i')) ? q.get('i') : 'guitarra', chave = mat ? `bm-editor-m${mat}` : `bm-editor-s${musica}-${inst}`;
const fail = (msg, back = '/') => page.replaceChildren(h('div', { class: 'playbar' }, h('a', { class: 'btn sm', href: back }, 'Voltar')), h('div', { class: 'empty', style: { margin: '24px' } }, h('h2', {}, 'Não foi possível abrir'), h('p', {}, msg)));
const guardado = (k, padrao) => localStorage.getItem(`bm-editor-${k}`) ?? padrao, guardar = (k, v) => localStorage.setItem(`bm-editor-${k}`, v);

const icone = (d, espelho) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); if (espelho) s.style.transform = 'scaleX(-1)'; p.setAttribute('d', d); s.append(p); return s; };
const SETA = 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', LADO = 'M15 5 8 12l7 7', CIMA = 'M5 15l7-7 7 7', BAIXO = 'M5 9l7 7 7-7';
const GLIFO = { 1: '\uE1D2', 2: '\uE1D3', 4: '\uE1D5', 8: '\uE1D7', 16: '\uE1D9', 32: '\uE1DB' };
/** Números do teclado na bateria. */
const TECLA_PECA = { 1: 36, 2: 38, 3: 42, 4: 46, 5: 48, 6: 47, 7: 43, 8: 51, 9: 49, 0: 37 };
const LETRA = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const tempoDe = (q) => { const i = Math.floor(q + 1e-6), f = q - i; return f < 0.01 ? `${i}` : Math.abs(f - 0.5) < 0.01 ? `${i} e meio` : `${i} + ${emTempos(f).replace(' de tempo', '')}`; };
const fracao = { 1: '1', 2: '1/2', 4: '1/4', 8: '1/8', 16: '1/16', 32: '1/32' };

/* ---------- rascunho guardado neste aparelho ---------- */
const soma = (b) => { let x = 7; for (const v of b) x = (x * 31 + v) | 0; return x; };
const b64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const de64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const lerRascunho = () => { try { return JSON.parse(localStorage.getItem(chave) || 'null'); } catch { return null; } };

async function start() {
  if (!mat && !musica) return fail('Abra o editor pela página de uma música.');
  let info = null, song, original = null;
  if (mat) {
    info = await api('GET', `/materials/${mat}/info`); song = info.song; band.id = info.band;
    const r = await fetch(`/api/materials/${mat}`, { cache: 'no-store' }); if (!r.ok) return fail('O arquivo não está mais no Band Manager.', `/#/musica/${song.id}`);
    original = new Uint8Array(await r.arrayBuffer());
  } else { song = await api('GET', `/songs/${musica}`); band.id = song.band_id; }
  const voltar = mat ? `/partitura.html?m=${mat}` : `/#/musica/${song.id}`, titulo = info?.title || `Nova tablatura de ${INST[inst].toLowerCase()}`, marca = original ? soma(original) : 0;
  document.title = `Editar ${song.title}, ${titulo} | Band Manager`;
  const doZero = () => { if (!original) return Obra.nova(at, { titulo: song.title, artista: song.artist, bpm: song.bpm, compasso: song.time, instrumento: inst }); return Obra.abrir(at, original); };
  let obra; try { obra = doZero(); } catch (e) { console.error(e); return fail('O arquivo parece estar danificado ou em um formato que o editor não lê.', voltar); }
  if (mat) { // abre na faixa que a pessoa estava vendo na partitura
    try { const t = JSON.parse(localStorage.getItem(`bm-partitura-${mat}`) || '{}').track; if (t < obra.score.tracks.length) obra.ir({ t }); } catch { /* sem preferência */ }
    obra.ir({ c: Number(q.get('c')) || 0 });
  }

  /* ---------- tela ---------- */
  const sheet = h('div', { class: 'sheet' }), camada = h('div', { class: 'ed-camada', 'aria-hidden': 'true' }), aviso = h('p', { class: 'wait dim' }, 'Abrindo a tablatura…');
  const folha = h('div', { class: 'sheets ed-folha', tabindex: 0, role: 'application', 'aria-label': 'Tablatura. As setas movem o cursor e os números escrevem a casa.', 'aria-describedby': 'ed-onde' }, sheet, aviso);
  const estado = h('p', { class: 'small dim' }), qualFaixa = h('select', { class: 'mini', 'aria-label': 'Faixa', onchange: () => { verFaixa(Number(qualFaixa.value)); qualFaixa.blur(); } });
  const bDesfaz = h('button', { type: 'button', class: 'sm ic', 'aria-label': 'Desfazer', title: 'Desfazer (Ctrl+Z)', onclick: () => fazer(obra.desfazer()) }, icone(SETA)), bRefaz = h('button', { type: 'button', class: 'sm ic', 'aria-label': 'Refazer', title: 'Refazer (Ctrl+Y)', onclick: () => fazer(obra.refazer()) }, icone(SETA, true));
  const bOuvir = h('button', { type: 'button', class: 'sm', disabled: true, title: 'Ouvir a partir do cursor (espaço)', onclick: () => ouvir() }, 'Ouvir'), bSalvar = h('button', { type: 'button', class: 'primary sm', title: 'Salvar (Ctrl+S)', onclick: act(() => salvar()) }, 'Salvar');
  const sair = h('a', { class: 'btn sm', href: voltar, onclick: async (e) => { if (!obra.sujo) return; e.preventDefault(); rascunhar(); if (await confirmBox('Sair sem salvar?', 'As mudanças ficam guardadas só neste aparelho, para você continuar depois.', 'Sair sem salvar', 'Continuar editando')) { saindo = true; location.href = voltar; } } }, 'Voltar');

  // Cada botão da mesa sabe se está ligado (`on`), se vale agora (`vale`) e, se preciso, o texto de agora (`txt`).
  const botoes = [];
  const B = (t, faz, { k, dica, on, vale, txt, cls } = {}) => {
    const rot = h('span', {}, t), b = h('button', { type: 'button', class: `sm ${cls || ''}`, title: dica ? `${dica}${k ? ` (${k})` : ''}` : undefined, 'aria-label': dica, 'aria-pressed': on ? 'false' : undefined, onclick: () => faz() }, rot, k && h('kbd', { 'aria-hidden': 'true' }, k));
    botoes.push({ b, rot, on, vale, txt }); return b;
  };
  const tipoE = (...x) => () => x.includes(obra.tipo());
  const S = (rotulo, k, opcoes, valor, faz, vale) => { const s = h('select', { class: 'mini', 'aria-label': rotulo, title: `${rotulo} (${k})`, onchange: () => { faz(s.value); s.blur(); mostrar(); } }, opcoes.map(([v, t]) => h('option', { value: v }, t))); botoes.push({ b: s, vale, valor }); return s; };

  const durBotoes = DURACOES.map(([d, n]) => B(h('i', { class: d === 1 ? 'nota meio' : 'nota' }, GLIFO[d]), () => fazer(obra.duracao({ duration: d })), { dica: `${n} (${fracao[d]})`, on: () => obra.ritmo.duration === d, cls: 'cel' }));
  const ritmo = h('div', { class: 'ed-g ritmo', 'data-aba': 'notas' }, h('h2', {}, 'Duração'), h('div', { class: 'ed-cels oito' }, durBotoes,
    B(h('i', { class: 'nota' }, '\uE1D5\u2009\uE1E7'), () => fazer(obra.duracao({ dots: obra.ritmo.dots ? 0 : 1 })), { dica: 'Ponto: metade a mais', k: '.', on: () => obra.ritmo.dots > 0, cls: 'cel' }),
    B(h('i', { class: 'nota meio tres' }, '\uE883'), () => fazer(obra.duracao({ tercina: !obra.ritmo.tercina })), { dica: 'Tercina: três no lugar de duas', k: 'T', on: () => obra.ritmo.tercina, cls: 'cel' })),
  h('div', { class: 'ed-cels soltas' },
    B('Pausa', () => fazer(obra.pausa()), { k: 'R', on: () => Boolean(obra.batida()?.isRest && !obra.vazio()) }), B('Ligar', () => fazer(obra.ligar()), { dica: 'Ligar à nota anterior, sem tocar de novo', k: 'L', on: () => Boolean(obra.nota()?.isTieDestination), vale: tipoE('cordas', 'altura') })));
  const avanca = () => guardado('avanca', '0') === '1';
  const mover = h('div', { class: 'ed-cels mover' },
    B(icone(LADO), () => andar(-1), { dica: 'Tempo anterior', cls: 'cel' }), B(icone(CIMA), () => subir(-1), { dica: 'Para cima', cls: 'cel', vale: tipoE('cordas', 'altura') }), B(icone(BAIXO), () => subir(1), { dica: 'Para baixo', cls: 'cel', vale: tipoE('cordas', 'altura') }), B(icone(LADO, true), () => andar(1), { dica: 'Próximo tempo', cls: 'cel' }),
    B('Pausa', () => fazer(obra.pausa()), { on: () => Boolean(obra.batida()?.isRest && !obra.vazio()) }), B('Ligar', () => fazer(obra.ligar()), { dica: 'Ligar à nota anterior, sem tocar de novo', on: () => Boolean(obra.nota()?.isTieDestination), vale: tipoE('cordas', 'altura') }));
  const casas = h('div', { class: 'ed-cels casas' }, Array.from({ length: 25 }, (_, n) => { const b = h('button', { type: 'button', class: 'sm cel num', 'aria-label': `Casa ${n}`, onclick: () => digitou(obra.por(n)) }, String(n)); botoes.push({ b, on: () => obra.nota()?.fret === n && !obra.nota().isDead }); return b; }), B('Apagar', () => apagar(), { dica: 'Apagar a nota do cursor', cls: 'apaga' }));
  const grade = h('div', { class: 'ed-cels pecas' }, PECAS.map(([id, n]) => { const k = Object.keys(TECLA_PECA).find((x) => TECLA_PECA[x] === id), b = h('button', { type: 'button', class: 'sm', onclick: () => digitou(obra.peca(id)) }, h('span', {}, n), k && h('kbd', { 'aria-hidden': 'true' }, k)); botoes.push({ b, on: () => Boolean(obra.batida()?.notes.some((x) => obra.pecaDe(x) === id)) }); return b; }),
    B(icone(LADO), () => andar(-1), { dica: 'Tempo anterior', cls: 'toque' }), B(icone(LADO, true), () => andar(1), { dica: 'Próximo tempo', cls: 'toque' }), B('Pausa', () => fazer(obra.pausa()), { cls: 'toque', on: () => Boolean(obra.batida()?.isRest && !obra.vazio()) }));
  let oitava = ['baixo', 'outro'].includes(inst) ? 4 : 5;
  const nomeOitava = h('b', {}), teclas = h('div', { class: 'ed-teclas' }, Array.from({ length: 12 }, (_, n) => { const preta = [1, 3, 6, 8, 10].includes(n), b = h('button', { type: 'button', class: preta ? 'preta' : 'branca', style: preta ? { left: `${[0, 0, 0, 1, 0, 0, 3, 0, 4, 0, 5][n] / 7 * 100}%` } : undefined, onclick: () => digitou(obra.altura(oitava * 12 + n)) }); botoes.push({ b, on: () => Boolean(obra.batida()?.notes.some((x) => x.realValue === oitava * 12 + n)), txt: () => { const t = nomeNota(oitava * 12 + n); b.setAttribute('aria-label', t); return preta ? '' : t; } }); return b; }));
  const mudaOitava = (d) => { oitava = Math.min(9, Math.max(1, oitava + d)); mostrar(); };
  const piano = h('div', { class: 'ed-piano' }, h('div', { class: 'row' }, h('button', { type: 'button', class: 'sm', onclick: () => mudaOitava(-1) }, 'Oitava −'), nomeOitava, h('button', { type: 'button', class: 'sm', onclick: () => mudaOitava(1) }, 'Oitava +')), teclas);
  const notas = h('div', { class: 'ed-g notas', 'data-aba': 'notas' }, h('h2', {}, 'Notas'), mover, casas, grade, piano);

  const efeitos = h('div', { class: 'ed-g efeitos', 'data-aba': 'efeitos' }, h('h2', {}, 'Nota'), h('div', { class: 'ed-cels' },
    B('Hammer / pull', () => fazer(obra.alternar('isHammerPullOrigin')), { k: 'H', dica: 'Hammer-on ou pull-off até a próxima nota', on: () => Boolean(obra.nota()?.isHammerPullOrigin), vale: tipoE('cordas') }),
    S('Slide', 'S', [['0', 'Sem slide'], ['1', 'Slide até a próxima'], ['2', 'Slide ligado'], ['3', 'Sai para cima'], ['4', 'Sai para baixo'], ['baixo', 'Entra por baixo'], ['cima', 'Entra por cima']], () => String(obra.slideDe(obra.nota())), (v) => fazer(obra.slide(/\d/.test(v) ? Number(v) : v)), tipoE('cordas')),
    S('Bend', 'B', [['0', 'Sem bend'], ['0.5', 'Bend ½ tom'], ['1', 'Bend 1 tom'], ['1.5', 'Bend 1 tom e ½'], ['2', 'Bend 2 tons'], ['0.5v', '½ tom e volta'], ['1v', '1 tom e volta'], ['2v', '2 tons e volta']], () => { const [t, v] = obra.bendDe(obra.nota()); return `${t}${v ? 'v' : ''}`; }, (v) => fazer(obra.bend(parseFloat(v), v.endsWith('v'))), tipoE('cordas')),
    B('Palm mute', () => fazer(obra.alternar('isPalmMute')), { k: 'P', on: () => Boolean(obra.nota()?.isPalmMute), vale: tipoE('cordas') }),
    B('Vibrato', () => fazer(obra.alternar('vibrato')), { k: 'V', on: () => Boolean(obra.nota()?.vibrato), vale: tipoE('cordas', 'altura') }),
    B('Nota morta', () => morta(), { k: 'X', on: () => Boolean(obra.nota()?.isDead), vale: tipoE('cordas') }),
    B('Acorde ou texto', () => dlgAcima(), { k: 'A', on: () => Boolean(obra.batida()?.text || obra.batida()?.chord), vale: undefined })));
  const tempos = h('div', { class: 'ed-g tempos', 'data-aba': 'efeitos' }, h('h2', {}, 'Tempo'), h('div', { class: 'ed-cels' }, B('Inserir antes', () => fazer(obra.inserirTempo()), { dica: 'Inserir um tempo antes do cursor', k: 'Ins' }), B('Inserir depois', () => fazer(obra.inserirTempo(true)), { dica: 'Inserir um tempo depois do cursor' }), B('Remover', () => fazer(obra.tirarTempo()), { dica: 'Remover o tempo do cursor', k: 'Ctrl+Del' })));

  let ponta = null, clip = null, marcando = false; // ponta: onde começou a marcação de vários compassos
  const trecho = () => (ponta === null ? [obra.pos.c, obra.pos.c] : [Math.min(ponta, obra.pos.c), Math.max(ponta, obra.pos.c)]), soltar = () => { ponta = null; marcando = false; };
  const copiar = () => { const [a, z] = trecho(); clip = obra.copiar(a, z); soltar(); toast(z > a ? `${z - a + 1} compassos copiados, só desta faixa.` : 'Compasso copiado, só desta faixa.'); mostrar(); };
  const colar = () => { const r = obra.colar(clip); soltar(); fazer(r); };
  const nos = (f) => () => { const [a, z] = trecho(), r = f(a, z); soltar(); fazer(r); };
  const compassos = h('div', { class: 'ed-g compassos', 'data-aba': 'compassos' }, h('h2', {}, 'Compasso'), h('div', { class: 'ed-cels' },
    B('Marcar vários', () => { marcando = !marcando; ponta = marcando ? obra.pos.c : null; mostrar(); if (marcando) toast('Toque em outro compasso para marcar até ele.'); }, { dica: 'Marcar vários compassos', k: 'Shift', on: () => ponta !== null }),
    B('Copiar', copiar, { k: 'Ctrl+C' }), B('Colar por cima', colar, { k: 'Ctrl+V', vale: () => Boolean(clip) || 'apagado' }), B('Duplicar', nos((a, z) => obra.duplicar(a, z)), { dica: 'Duplicar em todas as faixas', k: 'D' }),
    B('Novo antes', () => fazer(obra.inserir(false)), { dica: 'Novo compasso antes deste' }), B('Novo depois', () => fazer(obra.inserir()), { dica: 'Novo compasso depois deste', k: 'N' }),
    B('Esvaziar', nos((a, z) => obra.esvaziar(a, z)), { dica: 'Tirar as notas do compasso, só desta faixa' }), B('Remover', nos((a, z) => obra.remover(a, z)), { dica: 'Remover o compasso de todas as faixas' })));
  const musicaG = h('div', { class: 'ed-g musica', 'data-aba': 'compassos' }, h('h2', {}, 'A partir daqui'), h('div', { class: 'ed-cels' },
    B('Seção', () => dlgSecao(), { on: () => Boolean(obra.score.masterBars[obra.pos.c].section), txt: () => obra.score.masterBars[obra.pos.c].section?.text || 'Nome da seção' }), B('BPM', () => dlgBpm(), { txt: () => `${Math.round(obra.bpmEm())} BPM` }), B('4/4', () => dlgFormula(), { txt: () => { const m = obra.score.masterBars[obra.pos.c]; return `Compasso ${m.timeSignatureNumerator}/${m.timeSignatureDenominator}`; } }),
    B('Afinação', () => dlgAfinar(), { vale: tipoE('cordas'), txt: () => `${obra.pauta().tuning.map((x) => nomeNota(x).replace(/\d/, '')).reverse().join(' ')}${obra.pauta().capo ? `, capo ${obra.pauta().capo}` : ''}` }), B('Voz', () => { obra.ir({ v: (obra.pos.v + 1) % vozes(), b: 0 }); mostrar(true); }, { dica: 'Trocar a voz que está sendo escrita', vale: () => vozes() > 1, txt: () => `Voz ${obra.pos.v + 1} de ${vozes()}` })));
  const vozes = () => 1 + Math.max(0, ...obra.pauta().filledVoices);

  const onde = h('p', { id: 'ed-onde', role: 'status' }), alerta = h('div', { class: 'ed-alerta' });
  const abas = h('div', { class: 'ed-abas', role: 'group', 'aria-label': 'Ferramentas' }, [['notas', 'Notas'], ['efeitos', 'Efeitos'], ['compassos', 'Compassos']].map(([k, t]) => h('button', { type: 'button', class: 'sm', 'data-k': k, 'aria-pressed': String(k === 'notas'), onclick: () => aba(k) }, t)));
  const mesa = h('div', { class: 'ed-mesa', 'data-aba': 'notas', onmousedown: (e) => { if (e.target.closest('button')) e.preventDefault(); } }, h('div', { class: 'ed-linha' }, onde, alerta), abas, h('div', { class: 'ed-grupos' }, notas, ritmo, efeitos, tempos, compassos, musicaG));
  function aba(k) { mesa.dataset.aba = k; for (const b of abas.children) b.setAttribute('aria-pressed', String(b.dataset.k === k)); }
  const faixaRascunho = h('div', {});
  page.append(h('div', { class: 'playbar ed-topo' }, sair, h('div', { class: 'grow' }, h('h1', {}, song.title), estado), qualFaixa, h('button', { type: 'button', class: 'sm ed-largo', onclick: () => dlgFaixas() }, 'Faixas'), h('div', { class: 'row nowrap ed-hist' }, bDesfaz, bRefaz), bOuvir, h('button', { type: 'button', class: 'sm ed-opcoes', onclick: () => dlgOpcoes() }, 'Opções'), bSalvar), faixaRascunho, folha, mesa);

  /* ---------- desenho ---------- */
  const st = new at.Settings();
  Object.assign(st.core, { fontDirectory: '/alphatab/font/', scriptFile: `${location.origin}/alphatab/alphaTab.min.js`, useWorkers: false });
  let zoom = Number(guardado('zoom', innerWidth < 640 ? 0.85 : 1.1));
  const perfil = () => { const t = obra.tipo(); st.display.scale = zoom; st.display.staveProfile = t !== 'cordas' ? at.StaveProfile.Score : guardado('partitura', '0') === '1' ? at.StaveProfile.ScoreTab : at.StaveProfile.Tab; };
  st.display.padding = [16, 20]; st.notation.rhythmMode = at.TabRhythmMode.ShowWithBars;
  for (const k of ['ScoreTitle', 'ScoreSubTitle', 'ScoreArtist', 'ScoreAlbum', 'ScoreWords', 'ScoreMusic', 'ScoreWordsAndMusic', 'ScoreCopyright', 'GuitarTuning', 'TrackNames', 'EffectDynamics']) st.notation.elements.set(at.NotationElement[k], false);
  const cor = (x) => at.model.Color.fromJson(x); Object.assign(st.display.resources, { staffLineColor: cor('#8b969a'), barSeparatorColor: cor('#56646a'), barNumberColor: cor('#0f6b57') });
  Object.assign(st.player, { playerMode: at.PlayerMode.EnabledSynthesizer, soundFont: '/alphatab/soundfont/default.sf3', scrollElement: folha, scrollOffsetY: -20, enableUserInteraction: false });
  perfil();
  const tab = new at.AlphaTabApi(sheet, st); sheet.append(camada);
  let velho = true, tocando = false, pronto = false, pedido = null, saindo = false; // velho: o som ainda não conhece as últimas mudanças

  /** Redesenha a partir do compasso `de`. Várias mudanças seguidas viram um desenho só. */
  function desenhar(de = 0) {
    if (pedido) { pedido.de = Math.min(pedido.de, de); return; }
    pedido = { de };
    setTimeout(() => { const p = pedido; pedido = null; const f = obra.faixa(); if (tab.score !== obra.score) tab.renderScore(obra.score, [f.index]); else tab.renderTracks([f], p.de > 0 ? { reuseViewport: true, firstChangedMasterBar: p.de - 1 } : { reuseViewport: true }); });
  }
  /** Depois de mudar a obra: desenha, avisa o som, guarda o rascunho. */
  function fazer(r, som) {
    if (!r) return false;
    if (r.erro) { toast(r.erro); mostrar(); return false; }
    if (r.de !== Infinity) { velho = true; if (tocando) tab.pause(); desenhar(r.de); agendar(); }
    if (som && pronto && guardado('som', '1') === '1' && obra.batida()?.notes.length) try { tab.playBeat(obra.batida()); } catch { /* sem som, a nota já está escrita */ }
    mostrar(); return true;
  }
  const digitou = (r) => { if (fazer(r, true) && avanca()) andar(1); };
  function andar(d) { const r = obra.andar(d); if (r) fazer(r); else mostrar(); }
  function subir(d) { if (obra.tipo() === 'cordas') { obra.ir({ corda: obra.pos.corda + d }); mostrar(); } else if (obra.tipo() === 'altura') fazer(obra.transpor(-d), true); }
  function apagar() { if (ponta !== null) { nos((a, z) => obra.esvaziar(a, z))(); return; } fazer(obra.apagar()); }
  function morta() { if (obra.nota()) fazer(obra.alternar('isDead')); else if (obra.tipo() === 'cordas') { const k = `x${++serie}`; obra.por(0, k); fazer(obra.mudar(() => { obra.bar(obra.pauta(), obra.pos.c); obra.nota().isDead = true; }, k)); } }
  function verFaixa(t) { soltar(); obra.ir({ t, s: 0, v: 0, b: 0, corda: 1 }); trocouFaixa(); }
  function trocouFaixa() { if (tocando) tab.pause(); perfil(); tab.updateSettings(); desenhar(0); mostrar(); }

  /* ---------- cursor e avisos por cima do desenho ---------- */
  const col = h('div', { class: 'ed-col' }), cel = h('div', { class: 'ed-cel' }), marcas = h('div', {}); camada.append(col, cel, marcas);
  const caixas = (c) => (tab.boundsLookup?.findMasterBarByIndex(c)?.bars || []).filter((b) => b.bar.staff.index === obra.pos.s), pautaDe = (c) => { const l = caixas(c); return l.find((b) => b.staffId === 'tab') || l[0]; };
  const em = (el, x, y, w, a) => Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${a}px` });
  /** Posição do tempo `b` do compasso no desenho. Um tempo que ainda não existe fica logo depois do último. */
  function lugar(c, b) {
    const bb = pautaDe(c); if (!bb) return null;
    const r = bb.visualBounds, lista = bb.beats.filter((x) => x.beat.voice.index === obra.pos.v), a = lista.find((x) => x.beat.index === b), z = lista.at(-1);
    return { bb, r, x: a ? (obra.vazio(c) ? a.visualBounds.x + a.visualBounds.w / 2 : a.onNotesX) : z ? Math.min(z.onNotesX + 26 * zoom, r.x + r.w - 9 * zoom) : r.x + r.w / 2 };
  }
  function cursor(rolar) {
    const p = obra.pos, l = lugar(p.c, p.b); camada.hidden = !l; if (!l) return;
    const { bb, r, x } = l, passo = bb.lineSpacing || 10, w = 22 * zoom;
    em(col, x - w / 2, r.y - 4, w, r.h + 8);
    cel.hidden = obra.tipo() !== 'cordas'; if (!cel.hidden) em(cel, x - w / 2, (bb.staffId === 'tab' ? bb.getLineY(p.corda - 1) : r.y) - passo * 0.62, w, passo * 1.24);
    col.classList.toggle('so', cel.hidden);
    const [a, z] = trecho(), itens = [];
    for (let c = a; c <= z && ponta !== null; c++) { const k = pautaDe(c)?.visualBounds; if (k) { const el = h('div', { class: 'ed-marca' }); em(el, k.x, k.y - 6, k.w, k.h + 12); itens.push(el); } }
    for (const e of obra.errados()) { const k = pautaDe(e.c)?.visualBounds; if (k) { const el = h('div', { class: 'ed-erro' }, h('span', {}, e.falta > 0 ? 'falta' : 'sobra')); em(el, k.x, k.y, k.w, k.h); itens.push(el); } }
    marcas.replaceChildren(...itens);
    if (rolar && !tocando) { const topo = r.y < 120 ? 0 : r.y - 54, base = r.y + r.h + 46; if (topo < folha.scrollTop) folha.scrollTop = topo; else if (base > folha.scrollTop + folha.clientHeight) folha.scrollTop = Math.min(topo, base - folha.clientHeight); }
  }
  tab.postRenderFinished.on(() => { aviso.remove(); cursor(true); });

  sheet.addEventListener('click', (e) => {
    const look = tab.boundsLookup; if (!look) return;
    const o = camada.getBoundingClientRect(), x = e.clientX - o.left, y = e.clientY - o.top, dist = (v, a, n) => Math.max(a - v, v - a - n, 0); let melhor = null;
    for (const s of look.staffSystems) for (const mb of s.bars) for (const bb of mb.bars) { const r = bb.visualBounds, d = dist(y, r.y, r.h) * 3 + dist(x, r.x, r.w); if (!melhor || d < melhor.d) melhor = { d, bb, c: mb.index }; }
    if (!melhor) return;
    const { bb, c } = melhor, s = bb.bar.staff.index; if (e.shiftKey && ponta === null) ponta = obra.pos.c; else if (!e.shiftKey && !marcando) ponta = null;
    // o tempo mais perto; havendo empate, fica na voz em que a pessoa já está
    let t = null; for (const k of bb.beats) { const d = Math.abs(k.onNotesX - x) + (k.beat.voice.index === obra.pos.v ? 0 : 6) + (k.beat.isEmpty ? 40 : 0); if (!t || d < t.d) t = { d, b: k.beat, x: k.onNotesX }; }
    const corda = bb.staffId === 'tab' && bb.lineSpacing ? Math.round((y - bb.firstLineY) / bb.lineSpacing) + 1 : obra.pos.corda;
    obra.ir({ s, c, v: t?.b.voice.index || 0, b: t ? t.b.index : 0, corda });
    const novo = lugar(c, obra.batidas(c).length); if (t && novo && obra.falta(c) > 0 && x > (t.x + novo.x) / 2 && t.b.index === obra.batidas(c).length - 1) obra.ir({ b: t.b.index + 1 });
    folha.focus({ preventScroll: true }); mostrar(false);
  });

  /* ---------- tudo que depende do cursor ---------- */
  function mostrar(rolar = true) {
    const p = obra.pos, tipo = obra.tipo(), b = obra.batida(), total = obra.score.masterBars.length, n = obra.nota(), ruins = obra.errados(), aqui = ruins.find((x) => x.c === p.c);
    mesa.dataset.tipo = tipo;
    for (const { b: el, rot, on, vale, txt, valor } of botoes) {
      const v = vale ? vale() : true; el.hidden = v === false; el.disabled = v === 'apagado';
      if (on) el.setAttribute('aria-pressed', String(Boolean(on()))); if (txt) (rot || el).textContent = txt(); if (valor) el.value = valor();
      if (valor) el.classList.toggle('on', el.value !== '0');
    }
    nomeOitava.textContent = `Oitava ${oitava - 1}`;
    const oque = !b ? 'espaço livre' : obra.vazio() ? 'vazio' : b.isRest ? 'pausa' : tipo === 'cordas' ? (n ? (n.isDead ? 'nota morta' : `casa ${n.fret}`) : 'vazia') : tipo === 'altura' ? b.notes.map((x) => nomeNota(x.realValue)).join(' ') : b.notes.map((x) => PECAS.find(([id]) => id === obra.pecaDe(x))?.[1] || 'outra peça').join(', ');
    const [a, z] = trecho();
    onde.replaceChildren(h('b', {}, ponta !== null && z > a ? `Compassos ${a + 1} a ${z + 1} marcados` : `Compasso ${p.c + 1} de ${total}`), ` · tempo ${tempoDe(obra.quando())}${tipo === 'cordas' ? ` · corda ${p.corda} (${nomeNota(obra.pauta().tuning[p.corda - 1]).replace(/\d/, '')})` : ''} · ${oque}`);
    alerta.replaceChildren(...!ruins.length ? [] : aqui ? [h('span', {}, `${aqui.falta > 0 ? 'Falta' : 'Sobra'}${Math.abs(aqui.falta) >= 2 ? 'm' : ''} ${emTempos(Math.abs(aqui.falta))}`), ...aqui.falta > 0 ? [h('button', { type: 'button', class: 'sm', onclick: () => fazer(obra.completar()) }, 'Completar com pausas')] : []]
      : [h('button', { type: 'button', class: 'sm', onclick: () => { const x = ruins.find((k) => k.c > obra.pos.c) || ruins[0]; soltar(); obra.ir({ c: x.c, v: x.v, b: Infinity }); mostrar(); } }, `${ruins.length} ${ruins.length > 1 ? 'compassos' : 'compasso'} com duração errada`)]);
    const op = obra.score.tracks.map((t, i) => t.name || `Faixa ${i + 1}`);
    if (op.join('\n') !== [...qualFaixa.options].map((x) => x.text).join('\n')) qualFaixa.replaceChildren(...op.map((t, i) => h('option', { value: i }, t)));
    qualFaixa.value = String(p.t); bDesfaz.disabled = !obra.passado.length; bRefaz.disabled = !obra.futuro.length;
    estado.textContent = obra.sujo ? `Não salva · ${titulo}` : titulo;
    if (!pedido) cursor(rolar);
  }

  /* ---------- ouvir ---------- */
  tab.playerReady.on(() => { pronto = true; bOuvir.disabled = false; });
  tab.playerStateChanged.on((e) => { tocando = e.state === 1; bOuvir.textContent = tocando ? 'Parar' : 'Ouvir'; folha.classList.toggle('tocando', tocando); });
  function ouvir() {
    if (!pronto) return; if (tocando) { tab.pause(); return; }
    const ir = () => {
      const k = tab.tickCache, [a, z] = trecho(), mbs = obra.score.masterBars, b = obra.batida() || obra.batidas().at(-1), ini = ponta !== null || !b ? k.getMasterBarStart(mbs[a]) : k.getBeatStart(b);
      tab.playbackRange = ponta !== null ? { startTick: k.getMasterBarStart(mbs[a]), endTick: k.getMasterBarStart(mbs[z]) + mbs[z].calculateDuration() } : null; tab.isLooping = ponta !== null; // trecho marcado repete
      tab.tickPosition = Math.max(0, ini); tab.changeTrackSolo(obra.score.tracks, false); if (guardado('so', '0') === '1') tab.changeTrackSolo([obra.faixa()], true); tab.metronomeVolume = guardado('metro', '0') === '1' ? 0.8 : 0; tab.play();
    };
    if (!velho) { ir(); return; }
    let novo = false; // quem entra na lista recebe na hora o aviso do som antigo; só o próximo vale
    const fim = tab.midiLoaded.on(() => { if (!novo) return; novo = false; velho = false; setTimeout(() => { fim(); ir(); }); }); novo = true; tab.loadMidiForScore();
  }

  /* ---------- janelas ---------- */
  /** Ao fechar, o teclado volta para a tablatura. */
  const janela = (...x) => { const d = dialog(...x); d.addEventListener('close', () => { if (!document.querySelector('dialog[open]')) folha.focus({ preventScroll: true }); }); return d; };
  const forma = (fecha, faz, botao, ...campos) => h('form', { class: 'stack', onsubmit: act((e) => { const r = faz(values(e.target)); if (r?.erro) throw new Error(r.erro); fecha(); fazer(r); }) }, campos, h('div', { class: 'row' }, h('button', { class: 'primary' }, botao)));
  const dlgAcima = () => janela('Acorde ou texto', (fecha) => forma(fecha, (v) => obra.acima({ acorde: v.acorde.trim().slice(0, 20), texto: v.texto.trim().slice(0, 120) }), 'Escrever', field('Acorde', input('acorde', { value: obra.batida()?.chord?.name || '', placeholder: 'Em, F#m7, D/F#', autocomplete: 'off' })), field('Texto', input('texto', { value: obra.batida()?.text || '', placeholder: 'Deixar soar' }), 'Aparecem em cima do tempo do cursor. Deixe vazio para tirar.')));
  const dlgSecao = () => janela(`Seção no compasso ${obra.pos.c + 1}`, (fecha) => forma(fecha, (v) => obra.secao(v.nome.trim().slice(0, 60)), 'Salvar nome', field('Nome da seção que começa aqui', input('nome', { value: obra.score.masterBars[obra.pos.c].section?.text || '', list: 'ed-secoes', placeholder: 'Refrão' }), 'Deixe vazio para tirar.'), h('datalist', { id: 'ed-secoes' }, [...new Set([...(song.structure || []).map((x) => x.parte), 'Introdução', 'Verso', 'Pré-refrão', 'Refrão', 'Ponte', 'Solo', 'Final'])].map((x) => h('option', { value: x })))));
  const dlgBpm = () => janela(`BPM a partir do compasso ${obra.pos.c + 1}`, (fecha) => [forma(fecha, (v) => obra.bpm(Number(v.bpm.replace(',', '.'))), 'Mudar', field('Batidas por minuto', input('bpm', { value: String(Math.round(obra.bpmEm() * 100) / 100), inputmode: 'decimal', required: true }), obra.pos.c ? 'Vale deste compasso em diante, até a próxima mudança.' : 'Vale do começo até a próxima mudança.')),
    obra.pos.c > 0 && obra.score.masterBars[obra.pos.c].tempoAutomations.length > 0 && h('button', { type: 'button', onclick: () => { fecha(); fazer(obra.bpm(null)); } }, 'Tirar a mudança deste compasso')]);
  const dlgFormula = () => { const m = obra.score.masterBars[obra.pos.c]; return janela(`Compasso ${obra.pos.c + 1}: quantos tempos`, (fecha) => forma(fecha, (v) => obra.formula(Number(v.n), Number(v.d), v.ate), 'Mudar', h('div', { class: 'grid2' }, field('Tempos', input('n', { type: 'number', min: 1, max: 32, value: m.timeSignatureNumerator, required: true })), field('Figura do tempo', select('d', [2, 4, 8, 16].map((x) => [String(x), `1/${x}`]), String(m.timeSignatureDenominator)))), field('Onde vale', select('ate', [['trecho', 'Daqui até a próxima mudança'], ['um', 'Só neste compasso'], ['tudo', 'Na música toda']], 'trecho'), 'As notas não mudam. Compassos que ficarem com tempo faltando ou sobrando aparecem marcados.'))); };
  const dlgAfinar = () => janela('Afinação e capotraste', (fecha) => {
    const atual = obra.pauta().tuning, lista = h('div', { class: 'ed-cordas' }), qtd = select('qtd', [4, 5, 6, 7, 8].map((n) => [String(n), `${n} cordas`]), String(atual.length)), pronta = h('select', { 'aria-label': 'Afinação pronta' }), P = at.model.Tuning;
    const PT = [[/^Guitar Standard Tuning$|^Bass Standard Tuning$|^Guitar 7 strings$|^Bass 5 Strings Tuning$/, 'Padrão'], [/^(?:Guitar|Bass) Tune down ½ step$/, 'Meio tom abaixo'], [/^(?:Guitar|Bass) Tune down 1 step$/, 'Um tom abaixo'], [/^(?:Guitar|Bass) Tune down 2 step$/, 'Dois tons abaixo'], [/^(?:Guitar|Bass) Dropped D Tuning$/, 'Drop D'], [/^Guitar Dropped C Tuning$/, 'Drop C'], [/^Guitar Double Dropped D Tuning$/, 'Double drop D'], [/^Guitar Open (\S+) Tuning$/, 'Aberta em $1'], [/^Ukulele C Tuning$/, 'Ukulele'], [/^Mandolin Standard Tuning$/, 'Bandolim']];
    const nome = (x) => { const r = PT.find(([re]) => re.test(x)); return r ? x.replace(r[0], r[1]) : null; };
    const ver = (v) => { lista.replaceChildren(...v.map((x, i) => field(`Corda ${i + 1}`, select(`c${i}`, Array.from({ length: 73 }, (_, k) => [String(k + 16), nomeNota(k + 16)]), String(x))))); const s = P.getPresetsFor(v.length).filter((p) => nome(p.name)); pronta.replaceChildren(h('option', { value: '' }, 'Escolher corda por corda'), ...s.map((p) => h('option', { value: p.tunings.join(','), selected: p.tunings.join() === v.join() }, `${nome(p.name)}: ${[...p.tunings].reverse().map((y) => nomeNota(y).replace(/\d/, '')).join(' ')}`))); };
    const ler = (v, n) => Array.from({ length: n }, (_, i) => Number(v[`c${i}`]));
    qtd.onchange = () => { const n = Number(qtd.value), v = ler(values(qtd.form), lista.children.length); while (v.length < n) v.push(Math.max(16, v.at(-1) - 5)); ver(v.slice(0, n)); }; pronta.onchange = () => { if (pronta.value) ver(pronta.value.split(',').map(Number)); }; if (![4, 5, 6, 7, 8].includes(atual.length)) qtd.prepend(h('option', { value: String(atual.length), selected: true }, `${atual.length} cordas`)); ver(atual);
    return forma(fecha, (v) => obra.afinar(ler(v, Number(v.qtd)), Number(v.capo), Boolean(v.som)), 'Aplicar', h('div', { class: 'grid2' }, field('Cordas', qtd), field('Afinação', pronta)), lista, field('Capotraste', select('capo', Array.from({ length: 13 }, (_, i) => [String(i), i ? `Casa ${i}` : 'Sem capotraste']), String(obra.pauta().capo))), h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'som', value: '1' }), 'Trocar as casas para continuar soando igual'));
  });
  const dlgFaixas = () => janela('Faixas', (fecha) => {
    const lista = h('ul', { class: 'mats ed-faixas' }), depois = (r) => { if (r.erro) { toast(r.erro); return; } velho = true; agendar(); trocouFaixa(); ver(); };
    const ver = () => lista.replaceChildren(...obra.score.tracks.map((t, i) => h('li', {}, h('input', { value: t.name, maxlength: 60, 'aria-label': `Nome da faixa ${i + 1}`, onchange: (e) => depois(obra.renomear(i, e.target.value.trim() || `Faixa ${i + 1}`)) }), h('button', { type: 'button', class: 'sm', 'aria-pressed': String(i === obra.pos.t), onclick: () => { verFaixa(i); fecha(); } }, i === obra.pos.t ? 'Aberta' : 'Abrir'),
      h('button', { type: 'button', class: 'sm danger', disabled: obra.score.tracks.length < 2, 'aria-label': `Remover ${t.name}`, onclick: () => { depois(obra.tirarFaixa(i)); toast(`${t.name} removida.`, false, () => { fazer(obra.desfazer()); trocouFaixa(); ver(); }); } }, 'Remover'))));
    ver();
    return h('div', { class: 'stack' }, lista, h('form', { class: 'row', onsubmit: act((e) => { const i = values(e.target).inst; const n = obra.score.tracks.filter((t) => t.name.startsWith(NOVOS[i][0])).length; depois(obra.novaFaixa(i, `${NOVOS[i][0]}${n ? ` ${n + 1}` : ''}`)); fecha(); }) }, h('div', { class: 'grow' }, select('inst', Object.entries(INST), inst)), h('button', { class: 'primary' }, 'Adicionar faixa')));
  });
  const ATALHOS = [['Setas', 'mover o cursor'], ['0 a 24', 'casa na corda do cursor'], ['Ctrl + setas', 'compasso anterior ou próximo'], ['Shift + setas', 'marcar vários compassos'], ['+ e −', 'nota mais curta ou mais longa'], ['. e T', 'ponto e tercina'], ['R e L', 'pausa e ligadura'], ['H, S, B', 'hammer ou pull, slide, bend'], ['P, V, X', 'palm mute, vibrato, nota morta'], ['A', 'acorde ou texto'], ['Delete', 'apagar a nota'], ['Insert', 'inserir um tempo'], ['N e D', 'novo compasso e duplicar'], ['Espaço', 'ouvir a partir do cursor'], ['Ctrl + Z, Y, C, V, S', 'desfazer, refazer, copiar, colar, salvar']];
  const dlgOpcoes = () => janela('Opções', (fecha) => {
    const liga = (t, k, padrao, depois) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: guardado(k, padrao) === '1', onchange: (e) => { guardar(k, e.target.checked ? '1' : '0'); depois?.(); } }), t);
    const tam = (d) => h('button', { type: 'button', class: 'sm', 'aria-label': d > 0 ? 'Aumentar' : 'Diminuir', onclick: () => { zoom = Math.min(2, Math.max(0.6, Math.round((zoom + d) * 100) / 100)); guardar('zoom', zoom); trocouFaixa(); } }, d > 0 ? 'A+' : 'A−');
    return h('div', { class: 'stack' }, h('div', { class: 'row' }, mat > 0 && h('button', { type: 'button', onclick: () => { fecha(); salvarNova(); } }, 'Salvar como nova'), obra.sujo && h('button', { type: 'button', class: 'danger', onclick: async () => { if (await confirmBox('Descartar as mudanças?', mat ? 'A tablatura volta a ser como está salva.' : 'Tudo o que você escreveu aqui será apagado.', 'Descartar')) { fecha(); abrirObra(doZero()); localStorage.removeItem(chave); } } }, 'Descartar mudanças')),
      h('button', { type: 'button', class: 'ed-estreito', onclick: () => { fecha(); dlgFaixas(); } }, 'Adicionar ou renomear faixas'), liga('Ir para o próximo tempo depois de cada nota', 'avanca', '0'), liga('Tocar cada nota ao escrever', 'som', '1'), liga('Ouvir só a faixa aberta', 'so', '0'), liga('Metrônomo ao ouvir', 'metro', '0'), liga('Mostrar a partitura junto com a tablatura', 'partitura', '0', trocouFaixa), h('div', { class: 'row' }, h('span', {}, 'Tamanho do desenho'), tam(-0.1), tam(0.1)),
      h('details', { class: 'keys' }, h('summary', {}, 'Atalhos do teclado'), h('dl', { class: 'ed-atalhos' }, ATALHOS.map(([k, t]) => [h('dt', {}, k), h('dd', {}, t)]))));
  });

  /* ---------- salvar ---------- */
  let relogio = 0, espera = 1200; // arquivo grande demora a ser montado: espera uma pausa maior
  const agendar = () => { clearTimeout(relogio); relogio = setTimeout(rascunhar, espera); };
  function rascunhar() {
    clearTimeout(relogio); if (saindo) return;
    if (!obra.sujo) { localStorage.removeItem(chave); return; }
    const t = performance.now();
    try { localStorage.setItem(chave, JSON.stringify({ quando: Date.now(), marca, origem: obra.score.masterBars.map((mb) => obra.origem.get(mb) ?? null), gp: b64(obra.bytes()) })); } catch (e) { console.warn('rascunho não guardado', e); }
    espera = Math.min(8000, Math.max(1200, (performance.now() - t) * 15));
  }
  const abrir = (id) => { saindo = true; clearTimeout(relogio); localStorage.removeItem(chave); location.href = `/partitura.html?m=${id}`; };
  async function salvar() {
    if (!mat) { salvarNova(); return; }
    if (!obra.sujo) { toast('Não há mudanças para salvar.'); return; }
    if (!obra.temNotas()) throw new Error('A tablatura está sem nenhuma nota.');
    estado.textContent = 'Salvando…';
    try { await sendFile(`/materials/${mat}/file`, new Blob([obra.bytes()])); } catch (e) { mostrar(); throw e; }
    // compassos inseridos ou removidos: os pontos do áudio acompanham
    for (const [key, pontos] of Object.entries(info.sync || {})) { const novos = obra.sincronia(pontos); if (JSON.stringify(novos) !== JSON.stringify(pontos)) await api('PUT', `/materials/${mat}/sync`, { key, points: novos }).catch((e) => console.warn(e)); }
    if (info.notes?.length) { const para = obra.mudancas(Math.max(...info.notes.map((n) => n.bar)) + 1); if (para.some((b, i) => b !== i)) await api('PUT', `/materials/${mat}/notes`, { bars: para }).catch((e) => console.warn(e)); } // e os recados também
    await fetch(`/api/materials/${mat}`, { cache: 'reload' }).then((x) => x.arrayBuffer()).catch(() => {}); // senão a partitura abriria a cópia antiga do navegador
    abrir(mat);
  }
  const salvarNova = () => janela(mat ? 'Salvar como nova' : 'Salvar tablatura', () => h('form', { class: 'stack', onsubmit: act(async (e) => {
    const v = values(e.target); if (!obra.temNotas()) throw new Error('Escreva pelo menos uma nota antes de salvar.');
    abrir((await api('POST', `/songs/${song.id}/tab`, { tex: obra.tex(), title: v.title.trim(), instrument: v.instrument, origin: 'editor' })).id);
  }) }, mat && h('p', { class: 'dim' }, 'A tablatura original continua como está.'), field('Nome', input('title', { value: mat ? `${titulo} (nova versão)` : `Tablatura de ${INST[inst].toLowerCase()}`, required: true, maxlength: 160 })), field('Instrumento', select('instrument', [['', 'Toda a banda'], ...Object.entries(INST)], mat ? info.instrument : inst)), h('div', { class: 'row' }, h('button', { class: 'primary' }, 'Salvar'))));
  addEventListener('beforeunload', (e) => { if (obra.sujo && !saindo) { rascunhar(); e.preventDefault(); } });
  addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); }); // voltar do navegador devolve a tela velha, de antes de salvar ou sair
  document.addEventListener('visibilitychange', () => { if (document.hidden && obra.sujo) rascunhar(); });

  function abrirObra(nova) { const { t, c } = obra.pos; obra = nova; soltar(); if (t < obra.score.tracks.length) obra.ir({ t }); obra.ir({ c }); velho = true; trocouFaixa(); }
  const r = lerRascunho();
  if (r?.gp) {
    const quando = new Date(r.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), some = () => faixaRascunho.replaceChildren();
    faixaRascunho.append(h('div', { class: 'draft row' }, h('span', { class: 'grow' }, `Você tem mudanças que não foram salvas, de ${quando}.${r.marca !== marca ? ' A tablatura foi alterada depois disso.' : ''}`),
      h('button', { type: 'button', class: 'sm', onclick: act(() => { const o = Obra.abrir(at, de64(r.gp)); o.origem = new WeakMap(); o.score.masterBars.forEach((mb, i) => { if (Number.isInteger(r.origem?.[i])) o.origem.set(mb, r.origem[i]); }); o.salvo = -1; some(); abrirObra(o); toast('Mudanças recuperadas. Salve quando terminar.'); }) }, 'Continuar de onde parei'), h('button', { type: 'button', class: 'sm', onclick: () => { localStorage.removeItem(chave); some(); } }, 'Descartar')));
  }

  /* ---------- teclado ---------- */
  let digito = null, serie = 0;
  function numero(d) {
    if (obra.tipo() === 'bateria') { digitou(obra.peca(TECLA_PECA[d])); return; }
    if (obra.tipo() !== 'cordas') { toast('Nesta faixa, use as teclas C, D, E, F, G, A e B ou o teclado da tela.'); return; }
    const p = JSON.stringify(obra.pos), agora = Date.now(), junto = digito && digito.p === p && agora - digito.t < 900 && digito.v > 0 && digito.v * 10 + d <= 24, v = junto ? digito.v * 10 + d : d, k = junto ? digito.k : `c${++serie}`;
    fazer(obra.por(v, k), true); digito = junto ? null : { p: JSON.stringify(obra.pos), t: agora, v, k };
  }
  const duracaoVizinha = (d) => { const l = DURACOES.map(([x]) => x), i = Math.min(l.length - 1, Math.max(0, l.indexOf(obra.ritmo.duration) + d)); fazer(obra.duracao({ duration: l[i] })); };
  const marcarAte = (c) => { if (ponta === null) ponta = obra.pos.c; obra.ir({ c, b: 0 }); mostrar(); };
  addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, campo = /INPUT|SELECT|TEXTAREA/.test(e.target.tagName), { c } = obra.pos; let f = null;
    if (e.ctrlKey || e.metaKey) {
      if (campo && k !== 's') return;
      f = { z: () => fazer(e.shiftKey ? obra.refazer() : obra.desfazer()), y: () => fazer(obra.refazer()), c: copiar, v: colar, s: () => act(() => salvar())(), ArrowLeft: () => { soltar(); obra.ir({ c: c - 1, b: 0 }); mostrar(); }, ArrowRight: () => { soltar(); obra.ir({ c: c + 1, b: 0 }); mostrar(); }, Delete: () => fazer(obra.tirarTempo()), Home: () => { obra.ir({ c: 0, b: 0 }); mostrar(); }, End: () => { obra.ir({ c: Infinity, b: 0 }); mostrar(); } }[k];
    } else if (busyKey(e)) return;
    else if (/^\d$/.test(k)) f = () => numero(Number(k));
    else if (e.shiftKey && /^Arrow(Left|Right)$/.test(k)) f = () => marcarAte(c + (k === 'ArrowRight' ? 1 : -1));
    else if (obra.tipo() === 'altura' && e.shiftKey && /^Arrow(Up|Down)$/.test(k)) f = () => fazer(obra.transpor(k === 'ArrowUp' ? 12 : -12), true);
    else if (obra.tipo() === 'altura' && k in LETRA) f = () => digitou(obra.altura(oitava * 12 + LETRA[k]));
    else {
      const cordas = obra.tipo() === 'cordas';
      f = { ArrowLeft: () => { soltar(); andar(-1); }, ArrowRight: () => { soltar(); andar(1); }, ArrowUp: () => subir(-1), ArrowDown: () => subir(1), Home: () => { obra.ir({ b: 0 }); mostrar(); }, End: () => { obra.ir({ b: Infinity }); mostrar(); }, Delete: apagar, Backspace: apagar, Insert: () => fazer(obra.inserirTempo()), ' ': ouvir, '+': () => duracaoVizinha(1), '=': () => duracaoVizinha(1), '-': () => duracaoVizinha(-1), '.': () => fazer(obra.duracao({ dots: obra.ritmo.dots ? 0 : 1 })), t: () => fazer(obra.duracao({ tercina: !obra.ritmo.tercina })), r: () => fazer(obra.pausa()), l: () => fazer(obra.ligar()), n: () => fazer(obra.inserir()), d: nos((a, z) => obra.duplicar(a, z)), a: dlgAcima, v: () => fazer(obra.alternar('vibrato')), Escape: () => { soltar(); mostrar(); },
        ...cordas && { h: () => fazer(obra.alternar('isHammerPullOrigin')), s: () => fazer(obra.slide(obra.slideDe(obra.nota()) ? 0 : 1)), b: () => fazer(obra.bend(obra.bendDe(obra.nota())[0] ? 0 : 1)), p: () => fazer(obra.alternar('isPalmMute')), x: morta } }[k];
    }
    if (f) { e.preventDefault(); f(); }
  });
  tab.error.on((e) => console.error(e));
  // o dedo do cursor nunca some atrás da mesa quando a tela muda de tamanho
  new ResizeObserver(() => cursor(true)).observe(folha);
  mostrar(); desenhar(0); folha.focus({ preventScroll: true });
}
start().catch((e) => { console.error(e); fail(e.status === 401 ? 'Entre na sua conta e abra de novo pela página da música.' : e.message); });
