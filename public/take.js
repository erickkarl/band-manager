// Assistir a um take ou ao ensaio inteiro, com observações presas ao momento do vídeo.
import { h, api, act, toast, busyKey, clock, br, rehName, ext, INST, instSelect, ago, viewing, confirmBox } from './ui.js';

export async function take(main, id, query, me) {
  const s = await api('GET', `/segments/${id}`), song = s.song_id && `#/musica/${s.song_id}`;
  const link = (x, t) => (x ? h('a', { class: 'btn', href: `#/take/${x.id}`, title: x.title }, t) : h('span', { class: 'btn off', 'aria-hidden': 'true' }, t));
  main.append(h('div', { class: 'head' }, h('div', {}, h('p', { class: 'small' }, h('a', { href: `#/ensaio/${s.rehearsal_id}` }, `${s.rehearsal}, ${br(s.date)}`)), h('h1', {}, s.name || 'Música sem nome'), h('p', { class: 'dim' }, [s.artist, `Take ${s.take}`, clock(s.end - s.start)].filter(Boolean).join(' · '))),
    link(s.prev, 'Anterior'), link(s.next, 'Próxima'), song && h('a', { class: 'btn', href: song }, 'Abrir a música')));
  if (!s.play) return void main.append(h('div', { class: 'empty' }, h('h2', {}, 'Este vídeo não está mais no Band Manager'), s.drive_link ? h('div', {}, ext(s.drive_link, 'Abrir no Drive', { class: 'btn' })) : h('p', {}, 'Abra o ensaio e baixe de novo do Drive.')));
  const w = await watcher({ rehearsal: s.rehearsal_id, play: s.play, start: Number(query.get('t')), admin: s.admin, me });
  const best = h('button', { type: 'button', class: 'sm', onclick: act(async () => { await api('POST', `/segments/${s.id}/best`, { best: !s.best }); s.best = !s.best; drawBest(); toast(s.best ? 'Este é o melhor take da banda.' : 'Marca retirada.'); }) });
  const drawBest = () => { best.textContent = s.best ? 'Melhor take da banda' : 'Marcar como melhor take'; best.setAttribute('aria-pressed', String(s.best)); };
  drawBest();
  main.append(w.el, h('div', { class: 'row', style: { marginTop: '16px' } }, s.song_id && best, s.clip && h('a', { class: 'btn sm', href: `/api/segments/${s.id}/clip?baixar` }, 'Baixar o vídeo'), s.drive_link && ext(s.drive_link, 'Abrir no Drive', { class: 'btn sm' }),
    s.takes.length > 0 && h('span', { class: 'dim small' }, 'Outros takes:'), s.takes.slice(0, 8).map((t) => h('a', { class: 'btn', href: `#/take/${t.id}` }, `${br(t.date)}${t.take > 1 ? `, take ${t.take}` : ''}${t.best ? ' (melhor)' : ''}`))));
  return w.stop;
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
    const when = frozen ?? at();
    await api('POST', `/rehearsals/${rehearsal}/comments`, { at: when, text, instrument: target.value });
    textIn.value = ''; target.value = ''; frozen = null; keepDraft(); textIn.blur(); toast(`Observação registrada em ${show(when)}.`);
    await load(); drawStamp();
  }) }, h('div', { class: 'row nowrap' }, stamp, target), textIn, h('button', { class: 'primary' }, 'Registrar observação'));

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
    items.replaceChildren(...(shown.length ? shown.map(item) : [h('li', { class: 'dim pad' }, top.length ? 'Nenhuma observação neste filtro.' : 'Nenhuma observação ainda. Pause no momento certo e escreva a primeira.')]));
    light();
  }
  const go = (c) => { seek(c.at); items.querySelector(`[data-id="${c.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  const editBtn = (c) => h('button', { type: 'button', class: 'sm quiet', onclick: () => { editing = c.id; draw(); } }, 'Editar');
  const dropBtn = (c, title) => h('button', { type: 'button', class: 'sm quiet danger', onclick: act(async () => { if (await confirmBox(title, answers(c).length ? 'Ela e as respostas somem para a banda toda.' : 'Ela some para a banda toda.', 'Apagar')) { await api('DELETE', `/comments/${c.id}`); await load(true); } }) }, 'Apagar');
  const answerForm = (c) => { const t = h('textarea', { rows: 2, maxLength: 2000, placeholder: `Responder a ${c.author}`, 'aria-label': 'Resposta' }); return h('form', { class: 'stack tight answer', onsubmit: act(async () => { if (!t.value.trim()) throw new Error('Escreva a resposta.'); await api('POST', `/rehearsals/${rehearsal}/comments`, { parent: c.id, text: t.value }); replying = null; await load(true); }) }, t, h('div', { class: 'row' }, h('button', { class: 'sm primary' }, 'Responder'), h('button', { class: 'sm', type: 'button', onclick: () => { replying = null; draw(); } }, 'Cancelar'))); };
  function item(c) {
    if (editing === c.id) {
      const t = h('textarea', { value: c.text, rows: 3, 'aria-label': 'Observação' }), i = instSelect('instrument', c.instrument, 'Para a banda toda');
      return h('li', { 'data-id': c.id }, h('form', { class: 'stack tight', onsubmit: act(async () => { await api('PATCH', `/comments/${c.id}`, { text: t.value, instrument: i.value }); editing = null; await load(true); }) }, t, !c.parent && i, h('div', { class: 'row' }, h('button', { class: 'sm primary' }, 'Salvar'), h('button', { class: 'sm', type: 'button', onclick: () => { editing = null; draw(); } }, 'Cancelar'))));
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
    lit = hit;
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
    if (k === ' ') video.paused ? video.play() : video.pause(); else if (k === 'arrowleft' || k === 'arrowright') seek(at() + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 10 : 3)); else if (k === 'c') textIn.focus(); else if (k === 'r') loopBtn.click(); else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', keys);
  drawLoop(); drawStamp();
  await load(true); tick();
  const el = h('div', { class: 'watch' }, h('div', { class: 'desk' }, video, h('div', { class: 'railbox' }, rail), h('div', { class: 'tl-bar' }, clockEl, step(-5), step(5), speed, loopBtn, h('span', { class: 'keys' }, 'Espaço toca, C comenta, R repete.'))), h('section', { class: 'panel side', 'aria-label': 'Observações' }, h('h2', {}, 'Observações'), form, filters, items));
  return { el, stop: () => { alive = false; clearTimeout(timer); cancelAnimationFrame(raf); video.pause(); video.removeAttribute('src'); document.removeEventListener('keydown', keys); } };
}
