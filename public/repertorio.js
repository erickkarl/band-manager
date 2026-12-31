import { h, api, act, sendFile, values, field, input, select, toast, dialog, confirmBox, br, clock, cap, plain, ext, empty, reload, INST, KIND, LEVEL, instSelect, viewing, viewSwitch } from './ui.js';
import { driveGate } from './drive.js';
import { cover } from './inicio.js';
import { sheet } from './folha.js';
import { chart } from './cifra.js';

const STATUS = ['aprendendo', 'ensaiando', 'pronta', 'arquivada'], label = (s) => (s.endsWith('ndo') ? cap(s) : `${cap(s)}s`);
const BUSY = { 'na fila': 'Na fila para pesquisar.', buscando: 'Procurando a gravação original, a letra e os materiais…', aprofundando: 'Letra e dados já buscados. O pesquisador está escolhendo tablaturas, partituras e tutoriais de cada instrumento.' };
/** O que cada instrumento quer ver primeiro. */
const FOCUS = { voz: ['letra', 'tutorial', 'cifra', 'audio', 'partitura'], guitarra: ['tablatura', 'cifra', 'tutorial', 'partitura'], violao: ['cifra', 'tablatura', 'tutorial', 'partitura'], baixo: ['tablatura', 'tutorial', 'partitura', 'cifra'], bateria: ['partitura', 'tutorial', 'audio', 'tablatura'], percussao: ['partitura', 'tutorial', 'audio'], teclado: ['partitura', 'cifra', 'tutorial'], sopro: ['partitura', 'tutorial', 'cifra'] };
/** Quem costuma tocar lendo cifra vê a cifra antes da letra. */
export const PLAYS_CHORDS = ['guitarra', 'violao', 'baixo', 'teclado'];
const rank = (i) => (m) => { const n = (FOCUS[i] || Object.keys(KIND)).indexOf(m.kind); return n < 0 ? 9 : n; };
/** Resumo do que a música já tem para estes instrumentos, para as listas. */
export function hasFor(s, view) {
  const mats = (s.mats || '').split(',').filter(Boolean).map((x) => x.split(':')), out = new Set();
  if (s.has_lyrics && (!view.length || view.includes('voz'))) out.add('Letra');
  if (s.has_chords && (!view.length || view.some((v) => PLAYS_CHORDS.includes(v)))) out.add('Cifra');
  for (const [k, i] of mats) if (!view.length || view.includes(i) || (!i && view.some((v) => (FOCUS[v] || []).includes(k)))) out.add(KIND[k]);
  if ((s.guides || '').split(',').some((g) => g && (!view.length || view.includes(g)))) out.add('Guia');
  return [...out];
}

let find = ''; // a busca continua lá quando a pessoa volta da música
export async function songs(main, _, __, me) {
  const mine = me.band.instruments, view = viewing(mine), ready = me.band.drive.ready;
  let all = await api('GET', '/songs'), status = localStorage.getItem('bm-situacao') || '', timer, alive = true;
  const list = h('div', {}), q = h('input', { type: 'search', value: find, placeholder: 'Buscar música ou artista', 'aria-label': 'Buscar nas músicas', oninput: () => { find = q.value; draw(); } }), tabs = h('div', { class: 'tabs small' }), more = h('div', { class: 'row' });
  function draw() {
    const live = all.filter((s) => s.status !== 'arquivada'), of = (st) => (st ? all.filter((s) => s.status === st) : live);
    if (status && !of(status).length) status = '';
    tabs.replaceChildren(...[['', 'Todas'], ...STATUS.map((s) => [s, label(s)])].filter(([s]) => !s || of(s).length).map(([s, t]) => h('button', { class: 'sm', 'aria-pressed': String(s === status), onclick: () => { status = s; localStorage.setItem('bm-situacao', s); draw(); } }, `${t} (${of(s).length})`)));
    const show = of(status).filter((s) => plain(`${s.title} ${s.artist}`).includes(plain(q.value)));
    list.replaceChildren(show.length ? h('ul', { class: 'list' }, show.map((s) => { const has = hasFor(s, view); return h('li', {}, h('a', { class: 'song', href: `#/musica/${s.id}` }, cover(s),
      h('div', { style: { minWidth: 0 } }, h('b', {}, s.title), h('span', { class: 'dim small' }, s.artist || 'Sem artista')), h('span', { class: 'num' }, [s.key, s.bpm && `${s.bpm} BPM`].filter(Boolean).join(' · ')),
      h('span', { class: 'small dim' }, BUSY[s.research] ? 'Pesquisando…' : has.join(', ') || 'Sem material'), h('span', {}, h('span', { class: `tag ${s.status === 'pronta' ? 'ok' : s.status === 'aprendendo' ? 'warn' : ''}` }, cap(s.status))), h('span', { class: 'small dim num' }, s.mine === 2 ? 'Você sabe' : s.takes ? `${s.takes} take${s.takes > 1 ? 's' : ''}` : 'Sem vídeo'))); }))
      : all.length ? empty('', status ? `Nenhuma música com esse nome em “${label(status)}”.` : 'Nenhuma música com esse nome.', status && h('button', { onclick: () => { status = ''; localStorage.setItem('bm-situacao', ''); draw(); } }, 'Buscar em todas')) : empty('Nenhuma música ainda', 'As músicas entram sozinhas quando aparecem em um ensaio. Se preferir, adicione agora: o app busca letra, tablaturas, partituras e tutoriais da gravação original.', ready && h('button', { class: 'primary', onclick: () => addSong() }, 'Adicionar música')));
    const missing = all.filter((s) => s.status !== 'arquivada' && ['', 'erro'].includes(s.research)).length;
    more.replaceChildren(...(missing ? [h('button', { class: 'sm', onclick: act(async () => { const r = await api('POST', '/songs/research'); toast(`${r.n} música${r.n > 1 ? 's' : ''} na fila de pesquisa.`); await refresh(); }) }, `Pesquisar ${missing} música${missing > 1 ? 's' : ''} sem ficha`)] : []));
    clearTimeout(timer);
    if (alive && all.some((s) => BUSY[s.research])) timer = setTimeout(() => refresh().catch(() => {}), 8000);
  }
  async function refresh() { all = await api('GET', '/songs'); if (alive) draw(); }
  main.append(h('div', { class: 'head' }, h('h1', {}, 'Músicas'), viewSwitch(mine, reload), ready && h('button', { class: 'primary', onclick: () => addSong() }, 'Adicionar música')), driveGate(me) || '', all.length ? h('div', { class: 'row spaced' }, h('div', { style: { width: 'min(320px, 100%)' } }, q), tabs, more) : '', list);
  draw();
  return () => { alive = false; clearTimeout(timer); };
}

/** Escolher na busca evita versão errada: o artista já vem certo. */
function addSong() {
  find = '';
  dialog('Adicionar música', (close) => {
    let timer, turn = 0, many = false;
    const found = h('div', { class: 'files', hidden: true }), title = input('title', { required: true, autocomplete: 'off', placeholder: 'Nome da música ou do artista' }), artist = input('artist', { autocomplete: 'off', placeholder: 'Quem gravou a original' });
    title.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => {
      const mine = ++turn, q = title.value.trim();
      if (q.length < 3) { found.hidden = true; return; }
      const list = await api('GET', `/search?q=${encodeURIComponent(q)}`).catch(() => []);
      if (mine !== turn) return;
      found.hidden = !list.length;
      found.replaceChildren(...list.map((x) => h('button', { type: 'button', onclick: () => { turn++; title.value = x.title; artist.value = x.artist; found.hidden = true; } }, h('span', { class: 'nm' }, h('b', {}, x.title), ` ${x.artist}`), h('span', { class: 'size dim small num' }, [x.album, x.year, x.duration && clock(x.duration)].filter(Boolean).join(' · ')))));
    }, 350); });
    const one = () => h('form', { class: 'stack', onsubmit: act(async (e) => { const r = await api('POST', '/songs', values(e.target)); close(); location.hash = `#/musica/${r.id}`; }) }, field('Música', title), found, field('Artista original', artist), field('Situação', select('status', STATUS, 'aprendendo')), h('p', { class: 'dim small' }, 'O resto (letra, tom, BPM, tablaturas, partituras e tutoriais) o Band Manager procura sozinho.'), h('div', {}, h('button', { class: 'primary' }, 'Adicionar música')));
    /* uma por linha; o traço separa música e artista */
    let swap = false;
    const area = h('textarea', { required: true, placeholder: 'Tempo Perdido - Legião Urbana\nAnna Júlia - Los Hermanos', style: { minHeight: '30vh' }, 'aria-label': 'Lista de músicas', oninput: () => preview() }), seen = h('p', { class: 'small dim' });
    const parsed = () => area.value.split('\n').map((l) => l.trim().replace(/^(\d+\s*[.)-]|[-*•])\s*/, '')).filter(Boolean).map((l) => { const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(l) || /^(.+?)\t+(.+)$/.exec(l); return m ? (swap ? { title: m[2], artist: m[1] } : { title: m[1], artist: m[2] }) : { title: l, artist: '' }; });
    const preview = () => { const p = parsed(); seen.textContent = p.length ? `${p.length} música${p.length > 1 ? 's' : ''}. A primeira: “${p[0].title}”${p[0].artist ? `, de ${p[0].artist}` : ', sem artista'}.` : ''; };
    const several = () => h('form', { class: 'stack', onsubmit: act(async (e) => { const r = await api('POST', '/songs/bulk', { items: parsed(), status: e.target.status.value }); close(); toast([`${r.added} música${r.added === 1 ? '' : 's'} adicionada${r.added === 1 ? '' : 's'}.`, r.had.length && `${r.had.length} já ${r.had.length === 1 ? 'estava' : 'estavam'} no repertório.`].filter(Boolean).join(' ')); if (location.hash === '#/repertorio') reload(); else location.hash = '#/repertorio'; }) },
      field('Uma música por linha', area, 'Com o artista a versão original é achada com mais certeza.'), field('Ordem em cada linha', h('select', { onchange: (e) => { swap = e.target.value === '1'; preview(); } }, h('option', { value: '0' }, 'Música - Artista'), h('option', { value: '1' }, 'Artista - Música'))), seen, field('Situação', select('status', STATUS, 'aprendendo')), h('div', {}, h('button', { class: 'primary' }, 'Adicionar todas')));
    const box = h('div', {}), tabs = h('div', { class: 'tabs' }), draw = () => { tabs.replaceChildren(...[[false, 'Uma música'], [true, 'Várias de uma vez']].map(([v, t]) => h('button', { type: 'button', class: 'sm', 'aria-pressed': String(v === many), onclick: () => { many = v; draw(); } }, t))); box.replaceChildren(many ? several() : one()); };
    draw();
    return [tabs, box];
  });
}

const TAB = 'bm-aba-letra';
const SEARCH = { guitarra: 'guitar', violao: 'acoustic guitar', baixo: 'bass', bateria: 'drums', percussao: 'percussion', teclado: 'piano', voz: 'vocal', sopro: 'sax' };

export async function songPage(main, id, _, me) {
  let s = await api('GET', `/songs/${id}`), notes = await api('GET', `/songs/${id}/comments`), timer, alive = true;
  const mine = me.band.instruments, view = viewing(mine), team = [...new Set([...mine, ...(view.length ? view : []), ...s.materials.map((m) => m.instrument), ...s.guides.map((g) => g.instrument)])].filter(Boolean);
  const first = view.length ? view : team, others = view.length ? team.filter((i) => !view.includes(i)) : [];
  const edit = () => dialog('Editar música', (close) => h('form', { class: 'stack', onsubmit: act(async (e) => {
    const v = values(e.target), changed = plain(v.title) !== plain(s.title) || (s.artist && plain(v.artist) !== plain(s.artist));
    await api('PATCH', `/songs/${id}`, v); close(); if (changed) toast('Música trocada. Vou refazer a pesquisa.'); reload();
  }) }, h('div', { class: 'grid2' }, field('Música', input('title', { value: s.title, required: true })), field('Artista original', input('artist', { value: s.artist }))),
    h('div', { class: 'grid2' }, field('Tom', input('key', { value: s.key, placeholder: 'Em' })), field('BPM', input('bpm', { value: s.bpm, inputMode: 'numeric' })), field('Compasso', input('time', { value: s.time, placeholder: '4/4' })), field('Afinação', input('tuning', { value: s.tuning, placeholder: 'E A D G B E' })), field('Álbum', input('album', { value: s.album })), field('Ano', input('year', { value: s.year, inputMode: 'numeric' }))),
    field('Situação', select('status', STATUS, s.status)), field('Anotações da banda', h('textarea', { name: 'notes', value: s.notes, placeholder: 'Arranjo, entradas, quem faz o quê' })), s.auto.length > 0 && h('p', { class: 'dim small' }, 'O que você corrigir aqui não é trocado pela pesquisa automática.'),
    h('div', { class: 'row' }, h('button', { class: 'primary' }, 'Salvar'), s.admin && h('button', { type: 'button', class: 'quiet danger', onclick: act(async () => { if (await confirmBox('Remover música', 'A letra e os materiais saem do Band Manager. Os vídeos continuam nos ensaios e nada é apagado do Drive.', 'Remover')) { await api('DELETE', `/songs/${id}`); close(); location.hash = '#/repertorio'; } }) }, 'Remover música'))));
  const lyricsBox = () => dialog('Letra', (close) => h('form', { class: 'stack', onsubmit: act(async (e) => { await api('PATCH', `/songs/${id}`, values(e.target)); close(); reload(); }) }, h('textarea', { name: 'lyrics', value: s.lyrics, style: { minHeight: '46vh' }, 'aria-label': 'Letra' }), s.synced && h('p', { class: 'dim small' }, 'Se você mudar a letra, ela deixa de acompanhar a música linha por linha.'), h('div', {}, h('button', { class: 'primary' }, 'Salvar'))));
  const chordsBox = () => dialog('Cifra', (close) => h('form', { class: 'stack', onsubmit: act(async (e) => { await api('PATCH', `/songs/${id}`, values(e.target)); localStorage.setItem(TAB, 'cifra'); close(); reload(); }) },
    h('p', { class: 'dim small' }, 'Cole a cifra do jeito que ela vier, com os acordes na linha de cima ou entre colchetes. O app deixa tudo no mesmo formato e acerta o tom para cada pessoa.'),
    h('textarea', { name: 'chords', class: 'mono', value: s.chords, spellcheck: false, placeholder: '[Refrão]\nEm           G\nLiga a luz da sala\n\nou\n\n[Em]Liga a luz da [G]sala', style: { minHeight: '46vh' }, 'aria-label': 'Cifra' }),
    h('div', { class: 'row' }, h('button', { class: 'primary' }, 'Salvar'), s.can_draft && h('button', { type: 'button', onclick: act(async () => { await api('POST', `/songs/${id}/chords`); localStorage.setItem(TAB, 'cifra'); close(); reload(); }) }, 'Montar rascunho pelo áudio'))));

  const facts = [['Tom', s.key, 'key'], ['BPM', s.bpm, 'bpm'], ['Compasso', s.time, 'time'], ['Afinação', s.tuning, 'tuning'], ['Duração', s.duration && clock(s.duration)], ['Gravação', [s.album, s.year].filter(Boolean).join(', ')]].filter(([, v]) => v);
  const redo = act(async () => { await api('POST', `/songs/${id}/research`); reload(); });
  const state = BUSY[s.research] ? h('div', { class: 'notice calm spaced' }, BUSY[s.research]) : s.research === 'erro' ? h('div', { class: 'notice bad spaced' }, s.research_error || 'A pesquisa falhou.', h('button', { class: 'sm', onclick: redo }, 'Tentar de novo')) : !s.research ? h('div', { class: 'notice spaced' }, 'Esta música ainda não foi pesquisada.', h('button', { class: 'sm', onclick: redo }, 'Pesquisar agora')) : '';

  const q = `${s.title} ${s.artist}`.trim(), enc = encodeURIComponent;
  const hunt = (i) => h('p', { class: 'row small' }, h('span', { class: 'dim' }, 'Procurar você mesmo:'), i !== 'voz' && ext(`https://www.songsterr.com/?pattern=${enc(q)}`, 'Songsterr'), i !== 'bateria' && ext(`https://www.cifraclub.com.br/?q=${enc(q)}`, 'Cifra Club'), ext(`https://musescore.com/sheetmusic?text=${enc(`${q} ${SEARCH[i] || ''}`.trim())}`, 'MuseScore'), ext(`https://www.youtube.com/results?search_query=${enc(`${q} ${INST[i] ? `aula ${INST[i].toLowerCase()}` : 'tutorial'}`)}`, 'YouTube'));
  const matList = (ms) => (ms.length ? h('ul', { class: 'mats' }, ms.map((m) => material(m, s, me))) : null);
  const part = (i) => {
    const g = s.guides.find((x) => x.instrument === i), ms = s.materials.filter((m) => m.instrument === i).sort((a, b) => rank(i)(a) - rank(i)(b));
    return [g && h('div', { class: 'guide' }, (g.tuning || g.difficulty) && h('p', { class: 'small dim' }, [g.tuning && `Afinação ${g.tuning}`, g.difficulty && `Dificuldade ${g.difficulty} de 5`].filter(Boolean).join(' · ')), g.resumo && h('p', {}, g.resumo), g.dicas.length > 0 && h('ul', {}, g.dicas.map((d) => h('li', {}, d))), g.fontes.length > 0 && h('p', { class: 'small dim' }, 'Fontes: ', g.fontes.map((u, n) => [n > 0 && ', ', ext(u, new URL(u).hostname.replace(/^www\./, ''))]))),
      matList(ms), !g && !ms.length && h('p', { class: 'dim' }, BUSY[s.research] ? 'A pesquisa ainda está andando.' : i === 'voz' && s.lyrics ? 'Nenhum guia ou tutorial de voz ainda.' : 'Nada específico para este instrumento ainda.'), (!ms.length || !g) && !BUSY[s.research] && hunt(i)];
  };
  const addFor = (i) => h('button', { class: 'sm', 'aria-label': `Adicionar material de ${INST[i].toLowerCase()}`, onclick: () => addMaterial(s, i) }, 'Adicionar material');
  const words = () => [s.lyrics ? h('pre', { class: 'lyrics' }, s.lyrics) : h('p', { class: 'dim' }, BUSY[s.research] ? 'Procurando a letra…' : 'Nenhuma letra encontrada. Você pode escrever ou colar a que a banda usa.'), s.lyrics_source?.url && h('p', { class: 'small dim' }, 'Fonte: ', ext(s.lyrics_source.url, s.lyrics_source.name || 'página da letra'))];
  const map = chart(s.structure), shapes = view.some((v) => ['guitarra', 'violao'].includes(v)) || !view.length;
  const chords = () => (s.chords ? [s.chords_draft && h('div', { class: 'notice' }, h('span', {}, 'Rascunho feito pelo áudio: os acordes e o lugar deles são estimados.'), h('button', { class: 'sm', onclick: act(async () => { await api('POST', `/songs/${id}/chords/ok`); reload(); }) }, 'Conferi, está certo')), sheet(s, { shapes })]
    : [map && h('p', { class: 'small dim' }, 'Acordes de cada parte, achados na pesquisa.'), map && sheet({ ...s, chords: map }, { shapes }), h('p', { class: 'dim' }, s.can_draft ? 'Ainda não há cifra com a letra. O app pode montar um rascunho com a gravação enviada, ou você cola a que a banda usa.' : 'Ainda não há cifra com a letra. Cole a que a banda usa ou envie a gravação original em “Adicionar material”: o app monta um rascunho com os acordes do áudio.')]);
  let tab = localStorage.getItem(TAB) || ((s.chords || map) && view.some((v) => PLAYS_CHORDS.includes(v)) && !view.includes('voz') ? 'cifra' : 'letra');
  const lyrics = h('section', { class: 'panel stack' }), drawText = () => lyrics.replaceChildren(h('div', { class: 'row' }, h('div', { class: 'tabs grow' }, [['letra', 'Letra'], ['cifra', 'Cifra']].map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === tab), onclick: () => { tab = k; localStorage.setItem(TAB, k); drawText(); } }, t))),
    s[tab === 'cifra' ? 'chords' : 'lyrics'] && h('a', { class: 'btn sm', href: `#/musica/${id}/tocar?${tab}` }, `Tocar com a ${tab}`), s[tab === 'cifra' ? 'chords' : 'lyrics'] && h('button', { class: 'sm quiet wideonly', onclick: print }, 'Imprimir'), h('button', { class: 'sm', onclick: tab === 'cifra' ? chordsBox : lyricsBox }, s[tab === 'cifra' ? 'chords' : 'lyrics'] ? 'Editar' : 'Escrever')), ...(tab === 'cifra' ? chords() : words()).filter(Boolean));
  drawText();
  /** Imprime só a letra ou a cifra que está na tela, no tom de quem está vendo. */
  function print() {
    const paper = h('div', { id: 'paper' }, h('h1', {}, s.title), h('p', {}, [s.artist, s.time, s.bpm && `${s.bpm} BPM`, s.tuning && `Afinação ${s.tuning}`].filter(Boolean).join(' · ')), tab === 'cifra' && h('p', {}, lyrics.querySelector('.tone b')?.textContent && `Tom ${lyrics.querySelector('.tone b').textContent}`, (([n, x]) => (n > 0 ? `, capotraste na ${n}ª casa` : n < 0 ? `. ${x}` : ''))([Number(lyrics.querySelector('.tone select')?.value), lyrics.querySelector('.tone select')?.selectedOptions[0].text])), (tab === 'cifra' ? lyrics.querySelector('.cifra') : lyrics.querySelector('.lyrics')).cloneNode(true));
    document.body.append(paper); document.body.classList.add('paper');
    addEventListener('afterprint', () => { paper.remove(); document.body.classList.remove('paper'); }, { once: true });
    window.print();
  }
  const all = s.materials.filter((m) => !m.instrument), orderAll = all.sort((a, b) => (view[0] ? rank(view[0])(a) - rank(view[0])(b) : 0));
  const voice = view.includes('voz');

  const me1 = s.ready.find((r) => r.me) || { level: null }, rest = s.ready.filter((r) => !r.me && r.level !== null);
  const know = h('div', { class: 'know' }, h('span', {}, 'Sua parte'), h('div', { class: 'tabs' }, LEVEL.map((t, n) => h('button', { type: 'button', class: 'sm', 'aria-pressed': String(me1.level === n), onclick: act(async (e) => { const all = e.currentTarget.parentNode.children, to = me1.level === n ? null : n; await api('PATCH', `/songs/${id}/ready`, { level: to }); me1.level = to; [...all].forEach((b, i) => b.setAttribute('aria-pressed', String(i === to))); }) }, t))), rest.length > 0 && h('p', { class: 'small dim' }, rest.map((r) => `${r.name}: ${LEVEL[r.level].toLowerCase()}`).join(' · ')));
  main.append(
    h('div', { class: 'head songhead' }, cover(s, true), h('div', { class: 'grow' }, h('p', { class: 'small' }, h('a', { href: '#/repertorio' }, 'Músicas')), h('h1', {}, s.title), h('p', { class: 'dim' }, [s.artist, cap(s.status)].filter(Boolean).join(' · '))), viewSwitch(mine, reload), h('button', { onclick: edit }, 'Editar'), h('a', { class: 'btn primary', href: `#/musica/${id}/tocar` }, 'Tocar')),
    facts.length ? h('dl', { class: 'facts' }, facts.map(([k, v, a]) => h('div', { title: s.auto.includes(a) ? 'Preenchido pela pesquisa' : null }, h('dt', {}, k), h('dd', {}, v)))) : '', know, state,
    h('div', { class: 'cols' },
      h('div', { class: 'stack' }, voice && lyrics,
        first.map((i) => h('section', { class: 'panel stack' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, h('span', { class: 'tape' }, INST[i])), addFor(i)), part(i))),
        !first.length && !all.length && !BUSY[s.research] && h('section', { class: 'panel stack' }, h('h2', {}, 'Materiais'), h('p', { class: 'dim' }, 'Nenhum material ainda.'), hunt('')),
        h('section', { class: 'panel stack' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Para a banda toda'), h('button', { class: 'sm', onclick: () => addMaterial(s, '') }, 'Adicionar material')), matList(orderAll) || h('p', { class: 'dim' }, 'Partituras completas, áudios e links que servem para todos ficam aqui.')),
        !voice && lyrics,
        others.length > 0 && h('section', { class: 'stack tight' }, h('h2', {}, 'Outros instrumentos'), others.map((i) => h('details', { class: 'panel' }, h('summary', {}, INST[i]), h('div', { class: 'stack' }, part(i), h('div', {}, addFor(i))))))),
      h('div', { class: 'stack' },
        s.notes && h('section', { class: 'panel stack tight' }, h('h2', {}, 'Anotações da banda'), h('p', { class: 'txt' }, s.notes)),
        h('section', { class: 'stack tight' }, h('h2', {}, 'Nos ensaios'), s.takes.length ? h('ul', { class: 'list' }, s.takes.map((t) => h('li', {}, h('a', { class: 'mat go', href: `#/take/${t.id}` }, t.thumb ? h('img', { class: 'mini169', src: `/api/segments/${t.id}/thumb?v=${t.version}`, alt: '', loading: 'lazy' }) : h('span', { class: 'mini169' }), h('div', {}, h('b', {}, `${br(t.date)}${t.take > 1 ? `, take ${t.take}` : ''}`), !!t.best && h('span', { class: 'tag ok' }, 'Melhor take'), h('p', { class: 'dim small num' }, [clock(t.end - t.start), t.comments && `${t.comments} observaç${t.comments > 1 ? 'ões' : 'ão'}`, !t.clip && 'ainda sem corte'].filter(Boolean).join(' · '))))))) : h('p', { class: 'dim' }, 'Quando esta música aparecer em um ensaio, os vídeos ficam aqui.')),
        notes.some((c) => !c.done && !c.parent) && h('section', { class: 'stack tight' }, h('h2', {}, 'Observações em aberto'), h('ul', { class: 'list' }, notes.filter((c) => !c.done && !c.parent).slice(0, 8).map((c) => h('li', {}, h('a', { class: 'mat go', href: `#/take/${c.seg_id}?t=${c.at}` }, h('span', { class: 'stamp' }, clock(c.at - c.seg_start)), h('div', {}, h('p', { class: 'txt' }, c.text), h('p', { class: 'dim small' }, [c.author, br(c.date), c.instrument && INST[c.instrument]].filter(Boolean).join(' · ')))))))),
        s.structure.length > 0 && h('section', { class: 'panel stack tight' }, h('h2', {}, 'Estrutura'), h('ol', { class: 'parts' }, s.structure.map((x) => h('li', {}, h('span', { class: 'num' }, x.inicio === null ? '' : clock(x.inicio)), h('div', {}, h('b', {}, x.parte), x.acordes && h('p', { class: 'prog' }, x.acordes), x.nota && h('p', { class: 'small dim' }, x.nota)))))),
        Object.keys(s.links).length > 0 && h('p', { class: 'row small' }, h('span', { class: 'dim' }, 'Ouvir a original:'), Object.entries(s.links).map(([k, u]) => ext(u, k === 'apple' ? 'Apple Music' : cap(k)))),
        s.folder && h('div', {}, ext(s.folder, 'Abrir a pasta no Drive', { class: 'btn sm' })), s.sync_error && h('div', { class: 'notice bad' }, `A pasta no Drive não foi atualizada: ${s.sync_error}`),
        (s.doubts.length > 0 || s.sources.length > 0) && h('details', { class: 'panel' }, h('summary', {}, 'Sobre a pesquisa'), h('div', { class: 'stack tight small' }, s.doubts.length > 0 && [h('b', {}, 'O que ficou em dúvida'), h('ul', {}, s.doubts.map((d) => h('li', {}, d)))], s.sources.length > 0 && [h('b', {}, 'Fontes'), h('ul', {}, s.sources.map((x) => h('li', {}, ext(x.url, x.name || x.url))))], !BUSY[s.research] && h('div', {}, h('button', { class: 'sm', onclick: redo }, 'Pesquisar de novo')))))));
  // Enquanto a pesquisa anda, atualiza quando algo novo chega (sem atrapalhar quem está digitando ou vendo vídeo).
  const watchIt = () => { timer = setTimeout(async () => { try { const n = await api('GET', `/songs/${id}`); if (alive && (n.research !== s.research || n.materials.length !== s.materials.length || JSON.stringify(n.materials.map((m) => m.job?.status)) !== JSON.stringify(s.materials.map((m) => m.job?.status))) && !document.querySelector('dialog[open], iframe') && ![...document.querySelectorAll('audio')].some((a) => !a.paused)) return reload(); } catch { /* tenta de novo */ } if (alive) watchIt(); }, 6000); };
  if (BUSY[s.research] || s.materials.some((m) => m.job && m.job.status !== 'erro')) watchIt();
  return () => { alive = false; clearTimeout(timer); };
}

/** Arquivos que o app abre tocando, com cursor e faixas. */
const PLAYS = /^(gp|gp[345x]|gpx|musicxml|mxl|xml|capx?|alphatex)$/;
function material(m, s, me) {
  const box = h('div', {}), meta = [KIND[m.kind], m.source, m.note].filter(Boolean).join(' · ');
  const edit = () => dialog('Material', (close) => h('form', { class: 'stack', onsubmit: act(async (e) => { await api('PATCH', `/materials/${m.id}`, values(e.target)); close(); reload(); }) }, field('Nome', input('title', { value: m.title, required: true })), h('div', { class: 'grid2' }, field('Tipo', select('kind', Object.entries(KIND), m.kind)), field('Instrumento', instSelect('instrument', m.instrument))), field('Observação', input('note', { value: m.note })),
    h('div', { class: 'row' }, h('button', { class: 'primary' }, 'Salvar'), !m.verified && h('button', { type: 'button', onclick: act(async () => { await api('PATCH', `/materials/${m.id}`, { verified: true }); close(); reload(); }) }, 'Conferi, está certo'), h('button', { type: 'button', class: 'quiet danger', onclick: act(async () => { if (await confirmBox('Remover material', `“${m.title}” sai da música para a banda toda.${m.file ? ' Se já foi para o Drive, a cópia de lá continua.' : ''}`, 'Remover')) { await api('DELETE', `/materials/${m.id}`); close(); reload(); } }) }, 'Remover'))));
  const see = m.youtube && h('button', { class: 'sm', type: 'button', onclick: (e) => { const on = box.firstChild; e.currentTarget.textContent = on ? 'Ver aqui' : 'Fechar vídeo'; box.replaceChildren(...(on ? [] : [h('iframe', { src: `https://www.youtube-nocookie.com/embed/${m.youtube}?autoplay=1&rel=0`, title: m.title, allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowfullscreen: true })])); } }, 'Ver aqui');
  const a = m.analysis, job = m.job, score = m.file && PLAYS.test(m.ext), open = score ? `/partitura.html?m=${m.id}` : m.file ? `/api/materials/${m.id}` : m.url;
  return h('li', {}, h('div', { class: 'mat' }, h('div', {}, m.file && m.kind === 'audio' ? h('b', {}, m.title) : score ? h('a', { href: open }, m.title) : ext(open, m.title), h('p', { class: 'dim small' }, meta, m.auto && !m.verified && ' · não conferido')), see, score && h('a', { class: 'btn sm', href: open }, 'Ver e tocar'), m.file && ext(`/api/materials/${m.id}`, score ? 'Baixar' : 'Abrir', { class: `btn sm${score ? ' quiet' : ''}` }), h('button', { class: 'sm quiet', type: 'button', 'aria-label': `Editar ${m.title}`, onclick: edit }, 'Editar')),
    m.file && m.kind === 'audio' && h('audio', { src: `/api/materials/${m.id}`, controls: true, preload: 'none' }),
    a && h('p', { class: 'small dim' }, [a.bpm && `${Math.round(a.bpm)} BPM`, a.key && `tom ${a.key}`, a.chords?.length && 'acordes detectados', m.stems.length && `faixas separadas: ${m.stems.join(', ')}`].filter(Boolean).join(' · '), ' (estimado pelo áudio)'),
    !job && s.writes && m.stems.some((x) => x !== 'voz') && !s.materials.some((x) => x.source === 'Rascunho automático') && h('p', {}, h('button', { class: 'sm', type: 'button', onclick: act(async () => { await api('POST', `/materials/${m.id}/analyze`, { write: true }); reload(); }) }, 'Escrever tablaturas pelo áudio')),
    job && (job.status === 'erro' ? h('p', { class: 'small bad' }, job.type === 'analisar' ? `A análise falhou: ${job.error} ` : job.type === 'escrever' ? `As tablaturas não foram escritas: ${job.error} ` : `Não foi para o Drive: ${job.error} `, job.type !== 'material' && h('button', { class: 'sm', onclick: act(async () => { await api('POST', `/materials/${m.id}/analyze`, { write: job.type === 'escrever' }); reload(); }) }, 'Tentar de novo')) : h('p', { class: 'small dim' }, job.step || (job.type === 'analisar' ? 'Na fila para analisar o áudio' : job.type === 'escrever' ? 'Na fila para escrever as tablaturas' : 'Na fila para o Drive'), '…')), box);
}

function addMaterial(s, inst) {
  dialog('Adicionar material', (close) => {
    let link = false;
    const src = h('div', {}), tabs = h('div', { class: 'tabs' }), bar = h('i', {}), prog = h('div', { class: 'bar', hidden: true }, bar), kind = select('kind', Object.entries(KIND), 'partitura'), hint = h('p', { class: 'dim small', hidden: true }, 'Envie a gravação original (mp3, m4a, wav ou flac) que você tenha. O app detecta tom, BPM e acordes e separa os instrumentos para estudar.');
    const guess = (n) => { n = n.toLowerCase(); kind.value = /\.(mp3|m4a|wav|flac|ogg|aac)$/.test(n) ? 'audio' : /\.(gp|gp[3-7x]|gpx|tg|alphatex)$/.test(n) || /tab/.test(n) ? 'tablatura' : /\.(mscz|musicxml|xml|mxl|capx?|mid|midi)$/.test(n) ? 'partitura' : /youtu/.test(n) ? 'tutorial' : /cifra/.test(n) ? 'cifra' : /letra|lyrics/.test(n) ? 'letra' : kind.value; hint.hidden = kind.value !== 'audio' || link || !s.hears; };
    kind.addEventListener('change', () => { hint.hidden = kind.value !== 'audio' || link || !s.hears; });
    const draw = () => { tabs.replaceChildren(...[[false, 'Arquivo'], [true, 'Link']].map(([v, t]) => h('button', { type: 'button', class: 'sm', 'aria-pressed': String(v === link), onclick: () => { link = v; draw(); } }, t))); src.replaceChildren(link ? field('Link', input('url', { type: 'url', required: true, placeholder: 'https://', oninput: (e) => guess(e.target.value) })) : field('Arquivo', h('input', { type: 'file', required: true, onchange: (e) => guess(e.target.files[0]?.name || '') }), 'PDF, imagem, áudio, Guitar Pro ou MusicXML. Os dois últimos abrem tocando aqui no app; do MuseScore, exporte em MusicXML. Até 500 MB.')); };
    draw();
    return h('form', { class: 'stack', onsubmit: act(async (e) => {
      const v = values(e.target);
      if (link) await api('POST', `/songs/${s.id}/links`, v);
      else { const f = src.querySelector('input').files[0]; prog.hidden = false; try { await sendFile(`/songs/${s.id}/files?${new URLSearchParams({ ...v, name: f.name })}`, f, (p) => { bar.style.width = `${p * 100}%`; }); } finally { prog.hidden = true; } }
      close(); reload();
    }) }, tabs, src, h('div', { class: 'grid2' }, field('Tipo', kind), field('Instrumento', instSelect('instrument', inst))), hint, field('Nome', input('title', { placeholder: 'Usa o nome do arquivo ou do site' })), prog, h('div', {}, h('button', { class: 'primary' }, 'Adicionar')));
  });
}
