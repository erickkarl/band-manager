// Ensaios por música: uma pasta para cada uma, com todas as gravações por data ou por nota, a nota de cada integrante e a comparação de dois takes.
import { h, api, act, toast, br, clock, empty, plain, busyKey } from './ui.js';
import { cover } from './inicio.js';

/** 7.5 vira "7,5"; 9 continua "9". */
export const grade = (n) => (n === null || n === undefined ? '' : String(Math.round(n * 10) / 10).replace('.', ','));
const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
export const when = (t) => [br(t.date), t.hour].filter(Boolean).join(', ') + (t.take > 1 ? `, take ${t.take}` : '');

/** Ordem de gravação: dia, hora e, na falta dela, ordem de chegada. */
export const byWhen = (a, b) => a.date.localeCompare(b.date) || (a.hour || '').localeCompare(b.hour || '') || (a.rehearsal_id || 0) - (b.rehearsal_id || 0) || (a.start || 0) - (b.start || 0);

/** De 1 a 10. Tocar na nota já dada tira. `done` recebe { avg, votes, mine, scores }. */
export function rate(t, done) {
  const box = h('div', { class: 'rate', role: 'group', 'aria-label': 'Sua nota, de 1 a 10' }, Array.from({ length: 10 }, (_, i) => h('button', { type: 'button', 'aria-label': `Nota ${i + 1}`, onclick: act(async () => {
    const r = await api('PUT', `/segments/${t.id}/rating`, { score: t.mine === i + 1 ? null : i + 1 });
    Object.assign(t, { avg: r.avg, votes: r.votes, mine: r.mine }); draw(); done?.(r);
  }) }, i + 1)));
  const draw = () => [...box.children].forEach((b, i) => { b.setAttribute('aria-pressed', String(t.mine === i + 1)); b.classList.toggle('in', Boolean(t.mine) && i + 1 < t.mine); });
  draw();
  return box;
}
export const score = (t, members) => h('div', { class: `avg${t.avg === null ? ' none' : ''}`, title: t.votes ? `Média de ${many(t.votes, 'nota', 'notas')}` : 'Ninguém deu nota ainda' }, h('b', {}, grade(t.avg) || '–'), h('span', {}, t.votes ? (members > 1 ? `${t.votes} de ${members}` : 'média') : 'sem nota'));
const pic = (t, alt = '') => h('span', { class: 'pic' }, t.thumb ? h('img', { src: `/api/segments/${t.id}/thumb?v=${t.version}`, alt, loading: 'lazy' }) : h('span', {}, clock(t.end - t.start)));

/* ---------- todas as pastas ---------- */
const ORDERS = { recente: ['Mais recentes', (a, b) => b.last.localeCompare(a.last) || a.title.localeCompare(b.title)], nome: ['Nome', (a, b) => a.title.localeCompare(b.title)], nota: ['Melhor nota', (a, b) => (b.avg ?? 0) - (a.avg ?? 0) || b.takes - a.takes], fraca: ['Pior nota', (a, b) => (a.avg ?? 11) - (b.avg ?? 11) || b.takes - a.takes], vezes: ['Mais gravadas', (a, b) => b.takes - a.takes || a.title.localeCompare(b.title)], falta: ['Falta a minha nota', (a, b) => b.unrated - a.unrated || b.last.localeCompare(a.last)] };
let find = '';
/** Devolve { el, update(dados) }: a tela de ensaios chama `update` quando chega algo novo. */
export function folders(data) {
  let order = localStorage.getItem('bm-pastas-ordem'); if (!ORDERS[order]) order = 'recente';
  const grid = h('div', {}), q = h('input', { type: 'search', value: find, placeholder: 'Buscar música', 'aria-label': 'Buscar nas pastas', oninput: () => { find = q.value; draw(); } });
  const sort = h('select', { 'aria-label': 'Ordem das pastas', onchange: () => { order = sort.value; localStorage.setItem('bm-pastas-ordem', order); draw(); } }, Object.entries(ORDERS).map(([k, [t]]) => h('option', { value: k, selected: k === order }, t)));
  const folder = (s) => { const [id, v] = (s.pic || '').split(':'); return h('li', {}, h('a', { class: 'folder', href: `#/ensaios/musica/${s.id}` },
    h('span', { class: 'tape' }, s.title), h('span', { class: 'pic' }, id ? h('img', { src: `/api/segments/${id}/thumb?v=${v}`, alt: '', loading: 'lazy' }) : s.cover ? h('img', { src: `/api/songs/${s.id}/cover`, alt: '', loading: 'lazy' }) : h('span', { 'aria-hidden': 'true' }, s.title[0].toUpperCase()), s.avg !== null && h('span', { class: 'note', title: 'Média da banda' }, grade(s.avg))),
    h('span', { class: 'about' }, h('span', {}, many(s.takes, 'gravação', 'gravações')), h('span', { class: 'dim num' }, br(s.last)), s.unrated > 0 && h('span', { class: 'tag' }, s.unrated === s.takes - s.copies ? 'Sem a sua nota' : `${s.unrated} sem a sua nota`)))); };
  function draw() {
    const show = data.songs.filter((s) => plain(`${s.title} ${s.artist}`).includes(plain(find))).sort(ORDERS[order][1]);
    grid.replaceChildren(show.length || (data.loose && !find) ? h('ul', { class: 'folders' }, show.map(folder), data.loose > 0 && !find && h('li', {}, h('a', { class: 'folder loose', href: '#/ensaios/musica/0' }, h('span', { class: 'tape' }, 'Falta dizer a música'), h('span', { class: 'pic' }, h('span', { 'aria-hidden': 'true' }, '?')), h('span', { class: 'about' }, h('span', {}, many(data.loose, 'gravação', 'gravações')))))) : empty('', 'Nenhuma pasta com esse nome.'));
  }
  draw();
  return { el: h('div', {}, h('div', { class: 'row spaced' }, h('div', { style: { width: 'min(320px, 100%)' } }, q), h('label', { class: 'viewas' }, h('span', {}, 'Ordem'), sort)), grid), update: (d) => { data = d; draw(); } };
}

/* ---------- uma pasta ---------- */
/** Como a média da banda andou, do primeiro ensaio ao último. Uma série só; os mesmos números estão na lista. */
function evolution(takes) {
  const pts = takes.filter((t) => t.avg !== null).sort(byWhen);
  if (pts.length < 2) return '';
  const W = innerWidth < 700 ? 330 : innerWidth < 1100 ? 760 : 1120, H = 150, L = 26, R = 14, T = 14, B = 24, x = (i) => L + i / (pts.length - 1) * (W - L - R), y = (v) => T + (10 - v) / 9 * (H - T - B), ns = 'http://www.w3.org/2000/svg';
  const s = (n, a, ...kids) => { const e = document.createElementNS(ns, n); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); e.append(...kids); return e; };
  const tip = h('div', { class: 'tip', hidden: true }), svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Média da banda de ${br(pts[0].date)} a ${br(pts.at(-1).date)}: de ${grade(pts[0].avg)} para ${grade(pts.at(-1).avg)}` });
  for (const v of [1, 5, 10]) svg.append(s('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), s('text', { x: L - 8, y: y(v) + 4, class: 'end' }, String(v)));
  svg.append(s('text', { x: L, y: H - 4 }, br(pts[0].date)), s('text', { x: W - R, y: H - 4, class: 'end' }, br(pts.at(-1).date)), s('polyline', { class: 'line', points: pts.map((t, i) => `${x(i)},${y(t.avg)}`).join(' ') }));
  pts.forEach((t, i) => {
    const show = () => { tip.hidden = false; tip.textContent = `${when(t)}: ${grade(t.avg)} (${many(t.votes, 'nota', 'notas')})`; tip.style.left = `${Math.min(78, Math.max(22, x(i) / W * 100))}%`; tip.style.top = `${y(t.avg) / H * 100}%`; };
    const a = s('a', { href: `#/take/${t.id}`, 'aria-label': `${when(t)}, média ${grade(t.avg)}` }, s('circle', { class: 'hit', cx: x(i), cy: y(t.avg), r: Math.min(18, Math.max(8, (W - L - R) / pts.length / 2)) }), s('circle', { class: 'dotn', cx: x(i), cy: y(t.avg), r: pts.length > 40 ? 3 : 5 }));
    for (const e of ['pointerenter', 'focus']) a.addEventListener(e, show); for (const e of ['pointerleave', 'blur']) a.addEventListener(e, () => { tip.hidden = true; });
    svg.append(a);
  });
  return h('section', { class: 'panel evo' }, h('h2', {}, 'Como estamos evoluindo'), h('div', { class: 'plot' }, svg, tip));
}

export async function folder(main, id) {
  const loose = id === '0', f = loose ? { title: 'Falta dizer a música', takes: (await api('GET', '/folders/loose')).takes, members: 0 } : await api('GET', `/folders/${id}`);
  let by = loose ? 'data' : localStorage.getItem('bm-takes-ordem') || 'data', up = localStorage.getItem('bm-takes-sentido') === '1', only = false, pair = null;
  const list = h('div', {}), bar = h('div', { class: 'row between spaced' }), sum = h('p', { class: 'dim num' }), evo = h('div', {});
  const sorted = () => f.takes.filter((t) => !only || (!t.mine && !t.copy)).sort((a, b) => {
    if (by === 'data') return up ? byWhen(a, b) : byWhen(b, a);
    if (a.avg === null || b.avg === null) return (a.avg === null) - (b.avg === null) || byWhen(b, a); // sem nota fica sempre no fim
    return (up ? a.avg - b.avg : b.avg - a.avg) || byWhen(b, a);
  });
  const order = (k, t, hint) => h('button', { type: 'button', class: 'sm', 'aria-pressed': String(by === k), 'aria-label': by === k ? `${t}, ${hint[up ? 1 : 0]}. Tocar inverte.` : `Ordenar por ${t.toLowerCase()}`, onclick: () => { if (by === k) up = !up; else { by = k; up = false; } localStorage.setItem('bm-takes-ordem', by); localStorage.setItem('bm-takes-sentido', up ? '1' : '0'); draw(); } }, by === k ? `${t} ${up ? '↑' : '↓'}` : t);
  const toCompare = (t) => h('button', { type: 'button', class: 'sm', 'aria-pressed': String(pair.includes(t.id)), onclick: () => { pair = pair.includes(t.id) ? pair.filter((x) => x !== t.id) : [...pair, t.id]; if (pair.length === 2) location.hash = `#/comparar/${pair[0]}/${pair[1]}`; else draw(); } }, pair.includes(t.id) ? 'Escolhido' : 'Comparar este');
  const line = (t) => {
    const mean = h('div', {}), redraw = () => mean.replaceChildren(score(t, f.members));
    redraw();
    return h('li', { class: 'take' }, h('a', { class: 'open', href: `#/take/${t.id}` }, pic(t), h('span', { class: 'what' }, h('b', {}, loose && t.title ? t.title : when(t)), h('span', { class: 'dim small num' }, [loose && t.title && when(t), t.rehearsal !== 'Ensaio' && t.rehearsal, clock(t.end - t.start), t.bpm && `${t.bpm} BPM`, t.comments > 0 && many(t.comments, 'observação', 'observações'), t.location].filter(Boolean).join(' · ')), t.best && h('span', { class: 'tag ok' }, 'Melhor take'), t.copy && h('span', { class: 'tag', title: 'O mesmo vídeo está na pasta em uma versão mais comprida. Não precisa de nota.' }, 'Repetida: mesmo vídeo, mais curto'))),
      loose ? h('a', { class: 'btn sm', href: `#/ensaio/${t.rehearsal_id}` }, 'Dizer a música') : [mean, pair ? toCompare(t) : h('div', { class: 'mine' }, h('span', { class: 'small dim' }, 'Sua nota'), rate(t, () => { redraw(); head(); tools(); }))]);
  };
  function head() {
    const copies = f.takes.filter((t) => t.copy).length, given = f.takes.filter((t) => t.avg !== null), mean = given.length ? given.reduce((a, t) => a + t.avg, 0) / given.length : null;
    sum.textContent = [f.artist, many(f.takes.length, 'gravação', 'gravações') + (copies ? ` (${many(copies, 'repetida', 'repetidas')})` : ''), mean !== null && `média ${grade(mean)}`, given.length > 1 && `melhor ${grade(Math.max(...given.map((t) => t.avg)))}`].filter(Boolean).join(' · ');
    evo.replaceChildren(loose ? '' : evolution(f.takes));
  }
  function tools() {
    const left = f.takes.filter((t) => !t.mine && !t.copy).length;
    bar.replaceChildren(h('div', { class: 'row' }, h('span', { class: 'dim' }, 'Ordenar por'), h('div', { class: 'tabs' }, order('data', 'Data', ['mais novo primeiro', 'mais antigo primeiro']), !loose && order('nota', 'Nota', ['maior primeiro', 'menor primeiro']))),
      loose ? '' : h('div', { class: 'row' }, (only || (left > 0 && left < f.takes.length)) && h('button', { type: 'button', class: 'sm', 'aria-pressed': String(only), onclick: () => { only = !only; draw(); } }, `Sem a minha nota (${left})`), f.takes.length > 1 && h('button', { type: 'button', class: 'sm', 'aria-pressed': String(Boolean(pair)), onclick: () => { pair = pair ? null : []; draw(); } }, pair ? 'Cancelar comparação' : 'Comparar dois')));
  }
  function draw() {
    if (f.takes.every((t) => t.mine || t.copy)) only = false;
    const show = sorted();
    tools();
    list.replaceChildren(pair ? h('p', { class: 'notice calm spaced' }, pair.length ? 'Agora escolha o segundo.' : 'Escolha dois ensaios para ver lado a lado.') : '', show.length ? h('ul', { class: 'list' }, show.map(line)) : empty('', loose ? 'Todas as gravações já têm música.' : 'Esta música ainda não apareceu em nenhum ensaio.'));
  }
  main.append(h('div', { class: 'head songhead' }, !loose && cover(f, true), h('div', { class: 'grow' }, h('p', { class: 'small' }, h('a', { href: '#/ensaios' }, 'Ensaios')), h('h1', {}, f.title), sum), !loose && [f.tab && h('a', { class: 'btn', href: `/partitura.html?m=${f.tab}` }, 'Tablatura'), h('a', { class: 'btn', href: `#/musica/${id}` }, 'Página da música'), h('a', { class: 'btn primary', href: `#/musica/${id}/tocar` }, 'Tocar')]), evo, bar, list);
  head(); draw();
}

/* ---------- dois takes lado a lado ---------- */
export async function compare(main, ids) {
  const [a, b] = await Promise.all(ids.split('/').map((i) => api('GET', `/segments/${i}`))), sides = [a, b];
  main.append(h('div', { class: 'head' }, h('div', {}, h('p', { class: 'small' }, h('a', { href: a.song_id ? `#/ensaios/musica/${a.song_id}` : '#/ensaios' }, a.name || 'Ensaios')), h('h1', {}, 'Comparar ensaios'))));
  if (sides.some((s) => !s.play)) return void main.append(empty('Um dos vídeos não está mais aqui', 'Abra o ensaio dele e baixe de novo do Drive.'));
  let ear = 0, gap = 0, raf, alive = true;
  const vids = sides.map((s) => h('video', { src: s.play.url, preload: 'auto', playsInline: true, muted: true })), long = sides.map((s) => s.play.to - s.play.from), len = Math.max(...long), lead = long[1] > long[0] ? 1 : 0, rest = 1 - lead; // o mais comprido marca o tempo
  const at = () => vids[lead].currentTime + sides[lead].play.offset - sides[lead].play.from - (lead ? gap : 0), place = (i, t) => { const p = sides[i].play; vids[i].currentTime = Math.max(0, Math.min(p.to, p.from + t + (i ? gap : 0)) - p.offset); };
  const seek = (t) => { t = Math.max(0, Math.min(len, t)); place(0, t); place(1, t); };
  const play = h('button', { type: 'button', class: 'primary', onclick: () => (vids[lead].paused ? start() : stop()) }, 'Tocar os dois'), bar = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Posição', oninput: () => seek(bar.value / 1000 * len) }), now = h('span', { class: 'clock' }), shift = h('span', { class: 'num' });
  const start = async () => { if (left() < 0.05) seek(0); place(rest, at()); try { await vids[lead].play(); } catch { return toast('Toque de novo para começar.', true); } play.textContent = 'Pausar'; tick(); }, stop = () => { vids.forEach((v) => v.pause()); play.textContent = 'Tocar os dois'; };
  const hear = sides.map((s, i) => h('button', { type: 'button', class: 'sm', onclick: () => { ear = i; sound(); } })), sound = () => vids.forEach((v, i) => { v.muted = i !== ear; hear[i].textContent = i === ear ? 'Ouvindo este' : 'Ouvir este'; hear[i].setAttribute('aria-pressed', String(i === ear)); });
  const nudge = (d) => h('button', { type: 'button', class: 'sm', 'aria-label': `${d > 0 ? 'Adiantar' : 'Atrasar'} o segundo vídeo`, onclick: () => { const t = at(); gap = Math.round((gap + d) * 10) / 10; place(1, t); drawGap(); } }, `${d > 0 ? '+' : '−'}${String(Math.abs(d)).replace('.', ',')} s`), drawGap = () => { shift.textContent = `${gap > 0 ? '+' : ''}${String(gap).replace('.', ',')} s`; };
  const left = () => long[lead] - at() - (lead ? gap : 0);
  /** O outro vídeo segue o principal; fora do próprio trecho, espera parado. */
  function follow(t) {
    const v = vids[rest], p = sides[rest].play, want = t + (rest ? gap : 0);
    if (want < 0 || want >= long[rest] - 0.05) { if (!v.paused) v.pause(); return; }
    if (v.paused) { if (!v.seeking) { place(rest, t); v.play().catch(() => {}); } } else if (!v.seeking) {
      const off = v.currentTime + p.offset - p.from - want; // diferença pequena some acelerando ou segurando um pouco, sem salto
      if (Math.abs(off) > 0.3) place(rest, t); else v.playbackRate = Math.abs(off) < 0.02 ? 1 : 1 - Math.max(-0.08, Math.min(0.08, off));
    }
  }
  function tick() {
    cancelAnimationFrame(raf); if (!alive) return;
    const t = Math.max(0, at()); bar.value = t / len * 1000; now.replaceChildren(clock(t), h('small', {}, ` / ${clock(len)}`));
    if (!vids[lead].paused) { if (left() < 0.05) return stop(); follow(at()); raf = requestAnimationFrame(tick); }
  }
  vids[lead].addEventListener('seeked', tick); vids[lead].addEventListener('ended', stop);
  sides.forEach((s, i) => vids[i].addEventListener('loadedmetadata', () => { place(i, 0); tick(); }, { once: true }));
  const keys = (e) => { if (busyKey(e)) return; if (e.key === ' ') play.click(); else if (e.key === 'ArrowLeft') seek(at() - 5); else if (e.key === 'ArrowRight') seek(at() + 5); else if (e.key.toLowerCase() === 't') { ear = 1 - ear; sound(); } else return; e.preventDefault(); };
  document.addEventListener('keydown', keys);
  main.append(h('div', { class: 'duo' }, sides.map((s, i) => h('section', { class: 'desk' }, vids[i], h('div', { class: 'tl-bar' }, h('a', { href: `#/take/${s.id}` }, `${br(s.date)}${s.hour ? `, ${s.hour}` : ''}`), s.avg !== null && h('b', { class: 'num' }, `média ${grade(s.avg)}`), hear[i])))),
    h('div', { class: 'desk duoctl' }, h('div', { class: 'tl-bar' }, now, play, h('span', { class: 'keys' }, 'Espaço toca, T troca o som.')), h('div', { class: 'pad' }, bar), h('div', { class: 'tl-bar' }, h('span', {}, 'Acertar o segundo vídeo com o primeiro'), nudge(-0.5), nudge(-0.1), shift, nudge(0.1), nudge(0.5))));
  sound(); drawGap(); tick();
  return () => { alive = false; cancelAnimationFrame(raf); document.removeEventListener('keydown', keys); vids.forEach((v) => { v.pause(); v.removeAttribute('src'); }); };
}

/** Quem deu qual nota, na tela do vídeo. */
export function ratings(s) {
  const mean = h('div', {}), others = h('div', {}), next = h('p', { class: 'small' });
  // Quem está avaliando em sequência vai direto ao próximo.
  const onward = async () => { const p = await api('GET', '/ratings/pending').catch(() => null), t = p?.list.find((x) => x.id !== s.id); next.replaceChildren(!p ? '' : t ? h('a', { href: `#/take/${t.id}` }, `Próximo sem a sua nota: ${t.song}, ${when(t)}`) : 'Você já avaliou tudo.', p?.total > 1 ? h('span', { class: 'dim' }, ` (faltam ${p.total})`) : ''); };
  const draw = () => { mean.replaceChildren(score(s, s.scores.length)); others.replaceChildren(s.scores.length > 1 ? h('ul', { class: 'who' }, s.scores.filter((p) => !p.me).map((p) => h('li', {}, h('span', {}, p.name), h('b', { class: 'num' }, p.score ?? '–')))) : ''); };
  draw();
  return h('section', { class: 'panel verdict' }, h('div', { class: 'row between' }, h('h2', {}, 'Como foi este ensaio da música?'), mean), rate(s, (r) => { s.scores = r.scores; draw(); onward(); }), others, next);
}
