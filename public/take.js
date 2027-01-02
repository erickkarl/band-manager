// Assistir a um take ou ao ensaio inteiro, com observações presas ao momento do vídeo.
import { h, api, act, toast, busyKey, clock, br, rehName, ext, INST, instSelect, ago, viewing, confirmBox } from './ui.js';
import { ratings, grade, byWhen } from './pastas.js';

export async function take(main, id, query, me) {
  const s = await api('GET', `/segments/${id}`), song = s.song_id && `#/musica/${s.song_id}`;
  const link = (x, t) => (x ? h('a', { class: 'btn', href: `#/take/${x.id}`, title: x.title }, t) : h('span', { class: 'btn off', 'aria-hidden': 'true' }, t));
  main.append(h('div', { class: 'head' }, h('div', {}, h('p', { class: 'small' }, s.song_id && [h('a', { href: `#/ensaios/musica/${s.song_id}` }, 'Todos os ensaios desta música'), ' · '], h('a', { href: `#/ensaio/${s.rehearsal_id}` }, `${s.rehearsal}, ${br(s.date)}`)), h('h1', {}, s.name || 'Música sem nome'), h('p', { class: 'dim' }, [s.artist, `Take ${s.take}`, clock(s.end - s.start)].filter(Boolean).join(' · '))),
    link(s.prev, 'Anterior'), link(s.next, 'Próxima'), song && h('a', { class: 'btn', href: song }, 'Abrir a música')));
  if (!s.play) return void main.append(h('div', { class: 'empty' }, h('h2', {}, 'Este vídeo não está mais no Band Manager'), s.drive_link ? h('div', {}, ext(s.drive_link, 'Abrir no Drive', { class: 'btn' })) : h('p', {}, 'Abra o ensaio e baixe de novo do Drive.')));
  const w = await watcher({ rehearsal: s.rehearsal_id, play: s.play, start: Number(query.get('t')), admin: s.admin, me });
  const best = h('button', { type: 'button', class: 'sm', onclick: act(async () => { await api('POST', `/segments/${s.id}/best`, { best: !s.best }); s.best = !s.best; drawBest(); toast(s.best ? 'Este é o melhor take da banda.' : 'Marca retirada.'); }) });
  const drawBest = () => { best.textContent = s.best ? 'Melhor take da banda' : 'Marcar como melhor take'; best.setAttribute('aria-pressed', String(s.best)); };
  drawBest();
  // Com quem vale comparar: o marcado como melhor, o de maior média ou, se este já é o melhor, o mais recente.
  const top = s.takes.find((t) => t.best) || [...s.takes].sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0))[0], better = !s.best && top && (top.best || (top.avg ?? 0) > (s.avg ?? 0)), other = better ? top : [...s.takes].sort(byWhen).at(-1);
  w.chords(s.sound?.chords);
  const sound = howWePlayed(s, w);
  if (s.song_id) w.desk.after(ratings(s), sound.el);
  main.append(w.el, h('div', { class: 'row', style: { marginTop: '16px' } }, s.song_id && best, s.clip && h('a', { class: 'btn sm', href: `/api/segments/${s.id}/clip?baixar` }, 'Baixar o vídeo'), s.drive_link && ext(s.drive_link, 'Abrir no Drive', { class: 'btn sm' }),
    s.takes.length > 0 && h('span', { class: 'dim small' }, 'Outros takes:'), s.takes.slice(0, 8).map((t) => h('a', { class: 'btn', href: `#/take/${t.id}` }, `${br(t.date)}${t.take > 1 ? `, take ${t.take}` : ''}${t.avg !== null ? ` · ${grade(t.avg)}` : ''}${t.best ? ' (melhor)' : ''}`)), other && h('a', { class: 'btn sm', href: `#/comparar/${s.id}/${other.id}` }, better ? 'Comparar com o melhor' : 'Comparar com o mais recente')));
  return () => { sound.stop(); w.stop(); };
}
const bpmOf = (n) => String(Math.round(n));
/** O que o app ouviu neste take: andamento, tom e uma base para tocar junto com o vídeo. */
function howWePlayed(s, w) {
  const el = h('section', { class: 'panel sound' }); let timer, alive = true;
  const ask = act(async () => { const r = await api('POST', `/segments/${s.id}/chords`); if (r.base) { location.href = `/partitura.html?m=${r.base}&com=take:${s.id}`; return; } s.listening = true; draw(); });
  async function look() {
    try { const n = await api('GET', `/segments/${s.id}`); if (!alive) return; Object.assign(s, { sound: n.sound, base: n.base, listening: n.listening }); } catch { /* tenta de novo na próxima volta */ }
    if (!alive) return;
    if (!s.listening && !s.sound) toast('Não deu para ouvir os acordes deste ensaio.', true);
    w.chords(s.sound?.chords); draw();
  }
  function draw() {
    clearTimeout(timer); if (s.listening) timer = setTimeout(look, 4000);
    const t = s.sound?.bpm, has = s.sound?.chords.length, d = t && s.sound.ref ? Math.round((t.bpm / s.sound.ref - 1) * 100) : null, drift = t?.start && t.end ? Math.round((t.end / t.start - 1) * 100) : null;
    el.hidden = !s.sound && !s.listening && !s.hears;
    el.replaceChildren(h('h2', {}, 'Como tocamos'),
      t ? h('dl', { class: 'played' }, h('div', {}, h('dt', {}, 'Andamento'), h('dd', {}, h('b', { class: 'num' }, `${bpmOf(t.bpm)} BPM`), d !== null && h('span', { class: 'dim' }, Math.abs(d) < 2 ? 'igual ao da original' : `${Math.abs(d)}% mais ${d > 0 ? 'rápido' : 'devagar'} que a original (${bpmOf(s.sound.ref)})`))),
        drift !== null && h('div', {}, h('dt', {}, 'Do começo ao fim'), h('dd', {}, h('b', {}, Math.abs(drift) < 3 ? 'Firme' : drift > 0 ? 'Acelerou' : 'Caiu'), h('span', { class: 'dim num' }, `de ${bpmOf(t.start)} para ${bpmOf(t.end)} BPM`))),
        s.sound.key && h('div', {}, h('dt', {}, 'Tom'), h('dd', {}, h('b', {}, s.sound.key)))) : '',
      s.listening ? h('p', { class: 'dim', role: 'status' }, 'O app está ouvindo os acordes deste ensaio. Leva cerca de um minuto, mais o que houver na fila.')
        : s.base ? h('div', { class: 'row' }, h('a', { class: 'btn primary', href: `/partitura.html?m=${s.base}&com=take:${s.id}` }, 'Tocar junto, com a tablatura'))
          : s.sound ? (has ? h('div', { class: 'row' }, h('button', { type: 'button', onclick: ask }, 'Montar uma base para tocar junto')) : h('p', { class: 'dim' }, 'O som deste ensaio não deixou o app entender os acordes.'))
            : h('div', { class: 'row' }, h('button', { type: 'button', onclick: ask }, 'Ouvir os acordes e o andamento')),
      has ? h('p', { class: 'small dim' }, 'Acordes e andamento são ouvidos pelo app na gravação. Podem ter erros.') : '');
  }
  draw();
  return { el, stop: () => { alive = false; clearTimeout(timer); } };
}
export async function wholeRehearsal(main, id, query, me) {
  const r = await api('GET', `/rehearsals/${id}`);
  main.append(h('div', { class: 'head' }, h('div', {}, h('p', { class: 'small' }, h('a', { href: `#/ensaio/${id}` }, 'Voltar ao ensaio')), h('h1', {}, rehName(r)), h('p', { class: 'dim' }, [r.title !== 'Ensaio' && br(r.date), r.location, 'ensaio completo'].filter(Boolean).join(' · ')))));
  if (!r.playable) return void main.append(h('div', { class: 'empty' }, h('p', {}, 'O vídeo ainda não está pronto para assistir.')));
  const w = await watcher({ rehearsal: r.id, play: { url: `/api/rehearsals/${id}/video`, offset: 0, from: 0, to: r.duration }, start: Number(query.get('t')), admin: r.admin, me, whole: true });
  main.append(w.el);
  return w.stop;
}

async function watcher({ rehearsal, play, start, admin, me, whole }) {
  const { from, to, offset } = play, len = to - from, mineInst = me.band.instruments;
  let list = [], replying = null, filter = 'todas', frozen = null, loop = null, timer, raf, alive = true, editing = null, failed = 0;
  const at = () => Math.min(to, Math.max(from, video.currentTime + offset)), seek = (t) => { video.currentTime = Math.max(0, Math.min(to, Math.max(from, t)) - offset); };
  const show = (t) => clock(t - from);
  const video = h('video', { src: play.url, controls: true, preload: 'metadata', playsInline: true });
  video.setAttribute('controlslist', 'nofullscreen'); // a tela cheia é a nossa, para as observações irem junto
  /* observações por cima da imagem, no momento delas */
  let over = localStorage.getItem('bm-sobre-video') !== '0', shownNow = '', quickAt = null;
  const bubbles = h('div', { class: 'bubbles', 'aria-live': 'off' }), quickIn = h('input', { maxLength: 2000, placeholder: 'O que aconteceu aqui?', 'aria-label': 'Observação neste momento' });
  const quick = h('form', { class: 'quick', hidden: true, onsubmit: act(async () => { const text = quickIn.value.trim(); if (text) await note(text, quickAt ?? at(), ''); leaveQuick(); }) }, quickIn, h('button', { class: 'sm primary' }, 'Registrar'), h('button', { class: 'sm', type: 'button', onclick: () => leaveQuick() }, 'Cancelar'));
  const leaveQuick = () => { quick.hidden = true; quickIn.value = ''; quickAt = null; quickIn.blur(); };
  quickIn.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); leaveQuick(); } });
  const screen = h('div', { class: 'screen' }, video, bubbles, quick), isFull = () => document.fullscreenElement === screen;
  const fullBtn = h('button', { class: 'sm', type: 'button', onclick: () => { if (isFull()) document.exitFullscreen(); else if (screen.requestFullscreen) screen.requestFullscreen().catch(() => video.webkitEnterFullscreen?.()); else video.webkitEnterFullscreen?.(); } }, 'Tela cheia');
  const exitBtn = h('button', { class: 'sm leave', type: 'button', onclick: () => document.exitFullscreen() }, 'Sair da tela cheia'), noteBtn = h('button', { class: 'sm note-here', type: 'button', onclick: () => writeHere() }, 'Comentar aqui');
  screen.append(h('div', { class: 'fullbar' }, noteBtn, exitBtn));
  /** Em tela cheia escreve ali mesmo; fora dela, no campo ao lado. */
  const writeHere = () => { if (!isFull()) return textIn.focus(); quickAt = at(); quick.hidden = false; quickIn.focus(); };
  const overBtn = h('button', { class: 'sm', type: 'button', onclick: () => { over = !over; localStorage.setItem('bm-sobre-video', over ? '1' : '0'); drawOver(); light(); } }), drawOver = () => { overBtn.textContent = 'Observações no vídeo'; overBtn.setAttribute('aria-pressed', String(over)); shownNow = ''; cues(); };
  /* o acorde do momento e o próximo, no canto da imagem */
  let chords = [], chordsOn = localStorage.getItem('bm-acordes-video') !== '0', chordKey = '';
  const chordEl = h('div', { class: 'chord-now', hidden: true, 'aria-hidden': 'true' }), chordBtn = h('button', { class: 'sm', type: 'button', hidden: true, onclick: () => { chordsOn = !chordsOn; localStorage.setItem('bm-acordes-video', chordsOn ? '1' : '0'); drawChord(); } }, 'Acordes no vídeo');
  screen.append(chordEl);
  function drawChord() { chordBtn.hidden = !chords.length; chordBtn.setAttribute('aria-pressed', String(chordsOn)); chordKey = null; chordNow(); }
  function chordNow() {
    const i = chordsOn ? chords.findLastIndex((c) => c.start <= at() + 0.05) : -1, now = chords[i]?.chord || '', next = chordsOn ? chords.slice(i + 1).find((c) => c.chord && c.chord !== now) : null, key = `${now}|${next?.chord}`;
    if (key === chordKey) return;
    chordKey = key; chordEl.hidden = !now && !next;
    chordEl.replaceChildren(h('b', {}, now || '–'), next ? h('span', {}, next.chord) : '');
  }
  const stay = (c) => Math.min(12, 5 + c.text.length / 18); // texto longo fica mais tempo
  function bubble() {
    const t = at(), now = over ? roots().filter((c) => want(c) && t >= c.at - 0.15 && t < c.at + stay(c)).slice(-3) : [], key = now.map((c) => `${c.id}${c.done}${c.text}`).join('|');
    if (key === shownNow) return;
    shownNow = key;
    bubbles.replaceChildren(...now.map((c) => h('button', { type: 'button', class: `bubble${c.done ? ' done' : ''}${focus.includes(c.instrument) ? ' me' : ''}`, onclick: () => { video.pause(); if (isFull()) document.exitFullscreen(); go(c); } }, h('span', {}, h('b', {}, c.author), c.instrument && ` para ${INST[c.instrument].toLowerCase()}`, answers(c).length > 0 && `, ${answers(c).length} resposta${answers(c).length > 1 ? 's' : ''}`), h('span', { class: 'txt' }, c.text))));
  }
  /* O iPhone só tem a tela cheia do próprio vídeo: ali as observações viram legenda. */
  const track = video.addTextTrack?.('captions', 'Observações', 'pt-BR'); if (track) track.mode = 'hidden';
  function cues() {
    if (!track || !window.VTTCue) return;
    for (const c of [...(track.cues || [])]) track.removeCue(c);
    if (over) for (const c of roots().filter(want)) track.addCue(new VTTCue(Math.max(0, c.at - offset), c.at - offset + stay(c), `${c.author}: ${c.text}`.replace(/[<&]/g, ' ')));
  }
  const native = (on) => { if (track) track.mode = on ? 'showing' : 'hidden'; };
  video.addEventListener('webkitbeginfullscreen', () => native(true)); video.addEventListener('webkitendfullscreen', () => native(false));
  const full = () => { native(document.fullscreenElement === video); fullBtn.hidden = isFull(); screen.classList.toggle('full', isFull()); if (!isFull()) leaveQuick(); };
  document.addEventListener('fullscreenchange', full);
  const head = h('i', { class: 'now' }), loopEl = h('i', { class: 'loop', hidden: true }), marks = h('div', { class: 'marks' }), rail = h('div', { class: 'rail', title: 'Clique para ir até este ponto' }, loopEl, marks, head);
  const clockEl = h('span', { class: 'clock' });
  rail.addEventListener('click', (e) => { if (e.target.closest('button')) return; const b = rail.getBoundingClientRect(); seek(from + (e.clientX - b.left) / b.width * len); });

  const speed = h('select', { class: 'mini', 'aria-label': 'Velocidade', onchange: () => { video.playbackRate = Number(speed.value); } }, [0.5, 0.65, 0.75, 0.85, 1, 1.25, 1.5].map((v) => h('option', { value: v, selected: v === 1 }, `${String(v).replace('.', ',')}x`)));
  const loopBtn = h('button', { class: 'sm', type: 'button', onclick: () => {
    if (!loop) { loop = { a: at(), b: null }; toast('Início da repetição marcado. Toque de novo no fim do trecho.'); } else if (loop.b === null) { const t = at(); if (t - loop.a < 0.5) loop = { a: Math.max(from, t - 0.5), b: loop.a }; else loop.b = t; seek(loop.a); video.play().catch(() => {}); } else loop = null;
    drawLoop();
  } });
  function drawLoop() {
    loopBtn.textContent = !loop ? 'Repetir trecho' : loop.b === null ? `De ${show(loop.a)} até aqui` : `Repetindo ${show(loop.a)} a ${show(loop.b)} (parar)`;
    loopBtn.setAttribute('aria-pressed', String(Boolean(loop)));
    loopEl.hidden = !loop;
    if (loop) { loopEl.style.left = `${(loop.a - from) / len * 100}%`; loopEl.style.width = `${Math.max(0.4, ((loop.b ?? loop.a) - loop.a) / len * 100)}%`; }
  }
  const step = (d) => h('button', { class: 'sm', type: 'button', 'aria-label': `${d > 0 ? 'Avançar' : 'Voltar'} ${Math.abs(d)} segundos`, onclick: () => seek(at() + d) }, `${d > 0 ? '+' : '−'}${Math.abs(d)} s`);

  /* escrever */
  const stamp = h('button', { type: 'button', class: 'stamp', title: 'Usar o momento atual', onclick: () => { frozen = at(); drawStamp(); } });
  const drawStamp = () => { stamp.textContent = show(frozen ?? at()); };
  const textIn = h('textarea', { placeholder: 'Escreva o que você viu ou ouviu neste momento', 'aria-label': 'Observação', rows: 2, maxLength: 2000, onfocus: () => { if (frozen === null) { frozen = at(); video.pause(); drawStamp(); } }, onblur: () => { if (!textIn.value.trim()) { frozen = null; drawStamp(); } }, onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); } } });
  const target = instSelect('instrument', '', 'Para a banda toda');
  /* o que ainda não foi registrado fica guardado se a pessoa trocar de tela */
  const DRAFT = `bm-rascunho-${rehearsal}`;
  const keepDraft = () => { if (textIn.value.trim()) sessionStorage.setItem(DRAFT, JSON.stringify({ at: frozen ?? at(), text: textIn.value, instrument: target.value })); else sessionStorage.removeItem(DRAFT); };
  textIn.addEventListener('input', keepDraft); target.addEventListener('change', keepDraft);
  try { const d = JSON.parse(sessionStorage.getItem(DRAFT)); if (d && d.at >= from - 0.01 && d.at <= to + 0.01) { textIn.value = d.text; target.value = d.instrument; frozen = d.at; } } catch { /* rascunho estragado */ }
  const form = h('form', { class: 'write', onsubmit: act(async () => {
    const text = textIn.value.trim();
    if (!text) throw new Error('Escreva a observação.');
    const when = frozen ?? at(), who = target.value;
    await note(text, when, who);
    textIn.value = ''; target.value = ''; frozen = null; keepDraft(); textIn.blur(); drawStamp();
  }) }, h('div', { class: 'row nowrap' }, stamp, target), textIn, h('button', { class: 'primary' }, 'Registrar observação'),
    h('div', { class: 'chipsrow', role: 'group', 'aria-label': 'Observações rápidas' }, h('span', { class: 'dim small' }, 'Num toque, sem parar o vídeo:'), ['Ficou ótimo', 'Desafinou', 'Errou a entrada', 'Atrasou', 'Acelerou', 'Muito alto', 'Muito baixo'].map((t) => h('button', { type: 'button', class: 'sm', onclick: act(() => note(t, Math.max(from, at() - (video.paused ? 0 : 1)), target.value)) }, t))));
  async function note(text, when, who) {
    const { id } = await api('POST', `/rehearsals/${rehearsal}/comments`, { at: when, text, instrument: who });
    toast(`Observação registrada em ${show(when)}.`, false, act(async () => { await api('DELETE', `/comments/${id}`); await load(true); }));
    await load();
  }

  /* ler */
  const items = h('ol', { class: 'notes' }), filters = h('div', { class: 'tabs small' });
  const focus = viewing(mineInst);
  const roots = () => list.filter((c) => !c.parent), answers = (c) => list.filter((x) => x.parent === c.id);
  const want = (c) => filter === 'todas' || (filter === 'abertas' ? !c.done : !c.instrument || focus.includes(c.instrument));
  function draw() {
    const top = roots(), open = top.filter((c) => !c.done).length;
    filters.replaceChildren(...[['todas', `Todas (${top.length})`], ['abertas', `Em aberto (${open})`], focus.length && ['minhas', 'Para mim']].filter(Boolean).map(([k, t]) => h('button', { type: 'button', class: 'sm', 'aria-pressed': String(filter === k), onclick: () => { filter = k; draw(); } }, t)));
    const shown = top.filter(want);
    marks.replaceChildren(...shown.map((c) => h('button', { type: 'button', class: `mark${c.done ? ' done' : ''}${focus.includes(c.instrument) ? ' me' : ''}`, style: { left: `${(c.at - from) / len * 100}%` }, title: `${show(c.at)} ${c.author}: ${c.text.slice(0, 120)}`, 'aria-label': `Observação em ${show(c.at)}`, onclick: () => go(c) })));
    items.replaceChildren(...(shown.length ? shown.map(item) : [h('li', { class: 'dim pad' }, top.length ? 'Nenhuma observação neste filtro.' : 'Nenhuma observação ainda. Em qualquer momento do vídeo, escreva aqui ou use os botões rápidos.')]));
    shownNow = ''; cues(); light();
  }
  const go = (c) => { seek(c.at); items.querySelector(`[data-id="${c.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  const editBtn = (c) => h('button', { type: 'button', class: 'sm quiet', onclick: () => { editing = c.id; draw(); } }, 'Editar');
  const dropBtn = (c, title) => h('button', { type: 'button', class: 'sm quiet danger', onclick: act(async () => { if (await confirmBox(title, answers(c).length ? 'Ela e as respostas somem para a banda toda.' : 'Ela some para a banda toda.', 'Apagar')) { await api('DELETE', `/comments/${c.id}`); await load(true); } }) }, 'Apagar');
  const answerForm = (c) => { const t = h('textarea', { rows: 2, maxLength: 2000, placeholder: `Responder a ${c.author}`, 'aria-label': 'Resposta' }); return h('form', { class: 'stack tight answer', onsubmit: act(async () => { if (!t.value.trim()) throw new Error('Escreva a resposta.'); await api('POST', `/rehearsals/${rehearsal}/comments`, { parent: c.id, text: t.value }); replying = null; await load(true); }) }, t, h('div', { class: 'row' }, h('button', { class: 'sm primary' }, 'Responder'), h('button', { class: 'sm', type: 'button', onclick: () => { replying = null; draw(); } }, 'Cancelar'))); };
  function item(c) {
    if (editing === c.id) {
      const t = h('textarea', { value: c.text, rows: 3, 'aria-label': 'Observação' }), i = instSelect('instrument', c.instrument, 'Para a banda toda'); let moved = c.at;
      const spot = h('button', { type: 'button', class: 'sm', onclick: () => { moved = at(); drawSpot(); } }), drawSpot = () => { spot.textContent = moved === c.at ? `Em ${show(c.at)}. Mudar para onde o vídeo está` : `Vai para ${show(moved)}`; }; drawSpot();
      return h('li', { 'data-id': c.id }, h('form', { class: 'stack tight', onsubmit: act(async () => { await api('PATCH', `/comments/${c.id}`, { text: t.value, instrument: i.value, ...(moved !== c.at && { at: moved }) }); editing = null; await load(true); }) }, t, !c.parent && [i, spot], h('div', { class: 'row' }, h('button', { class: 'sm primary' }, 'Salvar'), h('button', { class: 'sm', type: 'button', onclick: () => { editing = null; draw(); } }, 'Cancelar'))));
    }
    if (c.parent) return h('li', { class: 'reply' }, h('p', { class: 'small' }, h('b', {}, c.author), h('span', { class: 'dim' }, ago(c.created) + (c.edited ? ', editada' : ''))), h('p', { class: 'txt' }, c.text), (c.mine || admin) && h('div', { class: 'row acts' }, c.mine && editBtn(c), dropBtn(c, 'Apagar resposta')));
    return h('li', { 'data-id': c.id, 'data-at': c.at, class: c.done ? 'done' : '' }, h('button', { type: 'button', class: 'stamp', onclick: () => { go(c); video.play().catch(() => {}); } }, show(c.at)),
      h('div', {}, h('p', { class: 'small' }, h('b', {}, c.author), c.instrument && h('span', { class: 'tag' }, INST[c.instrument]), whole && c.song && h('span', { class: 'dim' }, c.song), h('span', { class: 'dim' }, ago(c.created) + (c.edited ? ', editada' : ''))), h('p', { class: 'txt' }, c.text),
        h('div', { class: 'row acts' }, h('button', { type: 'button', class: 'sm quiet', onclick: act(async () => { await api('PATCH', `/comments/${c.id}`, { done: !c.done }); await load(true); }) }, c.done ? 'Reabrir' : 'Marcar como resolvida'), h('button', { type: 'button', class: 'sm quiet', onclick: () => { replying = c.id; draw(); items.querySelector('.answer textarea')?.focus(); } }, 'Responder'), c.mine && editBtn(c), (c.mine || admin) && dropBtn(c, 'Apagar observação')),
        (answers(c).length > 0 || replying === c.id) && h('ul', { class: 'replies' }, answers(c).map(item), replying === c.id && h('li', {}, answerForm(c)))));
  }
  async function load(force) {
    clearTimeout(timer);
    try {
      const next = (await api('GET', `/rehearsals/${rehearsal}/comments`)).filter((c) => c.at >= from - 0.01 && c.at <= to + 0.01);
      failed = 0;
      if (alive && (force || (editing === null && replying === null && JSON.stringify(next) !== JSON.stringify(list)))) { list = next; draw(); }
    } catch (e) { if (force || !failed++) toast(e.message, true); }
    if (alive) timer = setTimeout(load, document.hidden ? 60_000 : 8000);
  }
  let lit = null;
  function light() {
    const t = at(); let hit = null;
    for (const c of list) if (!c.parent && want(c) && c.at <= t + 0.2 && t - c.at < 6) hit = c.id;
    if (hit !== lit || hit) { items.querySelector('.on')?.classList.remove('on'); items.querySelector(`[data-id="${hit}"]`)?.classList.add('on'); }
    lit = hit; bubble(); chordNow();
  }
  function tick() {
    const t = at();
    head.style.left = `${(t - from) / len * 100}%`;
    clockEl.replaceChildren(show(t), h('small', {}, ` / ${clock(len)}`));
    if (frozen === null) drawStamp();
    if (loop?.b && (t >= loop.b || t < loop.a - 1)) seek(loop.a);
    else if (t >= to - 0.05 && !video.paused && offset + (video.duration || 0) > to + 1) video.pause();
    light();
  }
  const run = () => { tick(); if (!video.paused) raf = requestAnimationFrame(run); };
  for (const [n, f] of [['play', run], ['seeked', tick], ['timeupdate', tick], ['loadedmetadata', () => { seek(start > 0 ? start : from); tick(); }], ['error', () => toast('O vídeo não abriu. Recarregue a página.', true)]]) video.addEventListener(n, f);
  const keys = (e) => {
    if (busyKey(e)) return;
    const k = e.key.toLowerCase();
    if (k === ' ') video.paused ? video.play() : video.pause(); else if (k === 'arrowleft' || k === 'arrowright') seek(at() + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 10 : 3)); else if (k === 'c') writeHere(); else if (k === 'r') loopBtn.click(); else if (k === 'f') fullBtn.click(); else if (k === 'o') overBtn.click(); else if (k === 'a' && !chordBtn.hidden) chordBtn.click(); else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', keys);
  drawLoop(); drawStamp(); drawOver();
  await load(true); tick();
  const desk = h('div', { class: 'desk' }, screen, h('div', { class: 'railbox' }, rail), h('div', { class: 'tl-bar' }, clockEl, step(-5), step(5), speed, loopBtn, overBtn, chordBtn, fullBtn, h('span', { class: 'keys' }, 'Espaço toca, C comenta, R repete, O mostra as observações, A os acordes, F tela cheia.')));
  const el = h('div', { class: 'watch' }, h('div', { class: 'left' }, desk), h('section', { class: 'panel side', 'aria-label': 'Observações' }, h('h2', {}, 'Observações'), form, filters, items));
  return { el, desk, chords: (l) => { chords = l || []; drawChord(); }, stop: () => { alive = false; document.removeEventListener('fullscreenchange', full); if (isFull()) document.exitFullscreen(); clearTimeout(timer); cancelAnimationFrame(raf); video.pause(); video.removeAttribute('src'); document.removeEventListener('keydown', keys); } };
}
