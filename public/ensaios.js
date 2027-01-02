import { h, api, act, sendFile, values, field, input, toast, dialog, confirmBox, busyKey, br, rehName, clock, parseClock, ext, empty, plain, shareText, INST } from './ui.js';
import { driveBrowser, driveGate } from './drive.js';
import { newVideos } from './inicio.js';
import { folders } from './pastas.js';

const STATE = { fila: 'Na fila', preparando: 'Preparando', erro: 'Erro' };
const SEG = { sugerido: ['Sugerido', ''], editado: ['Revisado', ''], alterado: ['Mudou: corte de novo', 'warn'], 'na fila': ['Na fila', ''], cortando: ['Cortando', ''], pronto: ['Pronto', 'ok'], erro: ['Erro', 'bad'] };

export async function rehearsals(main, _, __, me) {
  let timer, alive = true, was = '', shelf = null, by = localStorage.getItem('bm-ensaios-ver');
  const body = h('div', {}), fresh = h('div', { class: 'spaced' }), tabs = h('div', { class: 'tabs spaced' });
  main.append(h('div', { class: 'head' }, h('h1', {}, 'Ensaios'), me.band.drive.ready && h('button', { class: 'primary', onclick: () => newRehearsal(me) }, 'Adicionar ensaio')), driveGate(me) || '', fresh, tabs, body);
  const look = () => me.band.drive.ready && api('GET', '/rehearsals/new').then((v) => { if (!alive) return; const was = fresh.querySelector('details')?.open, box = v.length ? newVideos(v, me) : ''; if (was && box) box.open = true; fresh.replaceChildren(box); }).catch(() => {});
  const line = (r, inDay) => h('li', {}, h('a', { class: 'reh', href: `#/ensaio/${r.id}` },
    h('div', { class: 'pic' }, r.thumb_seg ? h('img', { src: `/api/segments/${r.thumb_seg}/thumb?v=${r.thumb_v}`, alt: '', loading: 'lazy' }) : inDay && r.hour ? r.hour : br(r.date).slice(0, 5)),
    h('div', { style: { minWidth: 0 } }, h('h2', {}, inDay && r.title === 'Ensaio' ? (r.hour ? `Vídeo das ${r.hour}` : 'Vídeo') : rehName(r)), h('p', { class: 'dim num' }, [!inDay && r.title !== 'Ensaio' && br(r.date), r.location, r.duration && clock(r.duration), r.comments && `${r.comments} observaç${r.comments > 1 ? 'ões' : 'ão'}`].filter(Boolean).join(' · ')),
      r.songs && h('div', { class: 'tapes' }, r.songs.split('|').map((s) => h('span', { class: 'tape' }, s)))),
    STATE[r.status] ? h('span', { class: `tag ${r.status === 'erro' ? 'bad' : 'warn'}` }, STATE[r.status]) : h('span', { class: `tag ${r.total && r.done === r.total ? 'ok' : ''}` }, r.total ? `${r.done} de ${r.total} cortadas` : 'Nenhuma música')));
  const day = (g) => {
    const n = g.reduce((t, r) => t + r.waiting, 0), left = g.reduce((t, r) => t + r.total - r.done, 0) - n;
    return h('section', { class: 'spaced' }, h('div', { class: 'head day' }, h('div', {}, h('h2', {}, `Ensaio de ${br(g[0].date)}`), h('p', { class: 'dim num' }, `${g.length} vídeos · ${clock(g.reduce((t, r) => t + r.duration, 0))}`)),
      n > 0 && me.band.drive.ready && h('button', { onclick: act(async () => { const { count } = await api('POST', '/rehearsals/cut', { date: g[0].date }); toast(`${count} na fila.${left > 0 ? ` ${left} sem nome ou já na fila ficaram de fora.` : ''}`); await draw(); }) }, n === 1 ? 'Cortar 1 música' : `Cortar as ${n} músicas do dia`)), h('ul', { class: 'list' }, g.map((r) => line(r, true))));
  };
  const draw = async () => {
    const [list, dirs] = await Promise.all([api('GET', '/rehearsals'), api('GET', '/folders')]), now = JSON.stringify([list, dirs, by]);
    if (!alive) return;
    const bySong = dirs.songs.length > 0 && by !== 'dia', busy = list.filter((r) => STATE[r.status] && r.status !== 'erro').length, view = (k) => { by = k; localStorage.setItem('bm-ensaios-ver', k); shelf = null; draw().catch((e) => toast(e.message, true)); };
    if (now !== was) tabs.replaceChildren(...(dirs.songs.length ? [h('button', { type: 'button', 'aria-pressed': String(bySong), onclick: () => view('musica') }, 'Por música'), h('button', { type: 'button', 'aria-pressed': String(!bySong), onclick: () => view('dia') }, 'Por dia'), busy > 0 && h('span', { class: 'dim small' }, `${busy} vídeo${busy > 1 ? 's' : ''} sendo preparado${busy > 1 ? 's' : ''}`)].filter(Boolean) : []));
    // Vários vídeos do mesmo dia (um arquivo por música) ficam juntos, com um corte só para todos.
    const days = []; for (const r of list) { if (days.at(-1)?.[0].date === r.date) days.at(-1).push(r); else days.push([r]); }
    const rows = days.reduce((l, d) => { if (d.length > 1) l.push(d); else if (l.at(-1)?.loose) l.at(-1).push(d[0]); else l.push(Object.assign([...d], { loose: true })); return l; }, []);
    if (bySong) { if (!shelf) { shelf = folders(dirs); body.replaceChildren(shelf.el); } else if (now !== was) shelf.update(dirs); }
    else if (now !== was) body.replaceChildren(...(list.length ? rows.map((g) => (g.loose ? h('ul', { class: 'list spaced' }, g.map((r) => line(r))) : day(g)))
      : [empty('Nenhum ensaio ainda', `${me.band.auto ? 'Coloque o vídeo de um ensaio na pasta da banda no Google Drive. Ele entra aqui sozinho.' : 'Adicione o vídeo de um ensaio.'} O Band Manager ouve o áudio, sugere onde cada música começa e termina e reconhece o nome dela.`, me.band.drive.ready && h('button', { class: 'primary', onclick: () => newRehearsal(me) }, 'Adicionar ensaio'))]));
    was = now;
    clearTimeout(timer);
    look();
    // Com o vigia ligado, um ensaio pode aparecer a qualquer momento: a tela aberta acompanha.
    const every = list.some((r) => r.status === 'fila' || r.status === 'preparando') ? 3000 : me.band.auto && me.band.drive.ready ? 15_000 : 0;
    if (every) timer = setTimeout(function again() { draw().catch(() => { if (alive) timer = setTimeout(again, 15_000); }); }, every);
  };
  await draw();
  return () => { alive = false; clearTimeout(timer); };
}

export function newRehearsal(me) {
  let stop = null, sending = () => false;
  const d0 = dialog('Adicionar ensaio', (close) => {
    stop = () => abort?.();
    sending = () => Boolean(abort);
    let mode = 'drive', picked = null, file = null, abort = null;
    const d = me.band.drive, root = { id: '', name: d.path.split(' / ').pop() || 'Pasta da banda' };
    const pick = h('div', { class: 'stack' }), bar = h('i', {}), prog = h('div', { class: 'bar', hidden: true }, bar);
    const tabs = h('div', { class: 'tabs' });
    const draw = () => {
      tabs.replaceChildren(...[['drive', 'Google Drive'], ['arquivo', 'Arquivo deste aparelho']].map(([m, t]) => h('button', { type: 'button', class: 'sm', 'aria-pressed': String(m === mode), onclick: () => { mode = m; draw(); } }, t)));
      if (mode === 'arquivo') pick.replaceChildren(h('input', { type: 'file', accept: 'video/*,.mkv,.mts,.m2ts,.avi', 'aria-label': 'Arquivo de vídeo', onchange: (e) => { file = e.target.files[0]; } }));
      else pick.replaceChildren(driveBrowser({ root, free: me.band.role === 'admin' }, (f) => { picked = f; }));
    };
    draw();
    return h('form', { class: 'stack', onsubmit: act(async () => {
      let r;
      if (mode === 'drive') {
        if (!picked) throw new Error('Escolha um vídeo do Drive.');
        r = await api('POST', '/rehearsals/drive', { drive_id: picked.id });
      } else {
        if (!file) throw new Error('Escolha um arquivo de vídeo.');
        prog.hidden = false;
        try { r = await sendFile(`/rehearsals/upload?${new URLSearchParams({ name: file.name, modified: file.lastModified || '' })}`, file, Object.assign((p) => { bar.style.width = `${p * 100}%`; }, { cancel: (f) => { abort = f; } })); } finally { prog.hidden = true; abort = null; }
      }
      close();
      location.hash = `#/ensaio/${r.id}`;
    }) }, tabs, pick, h('p', { class: 'dim small' }, 'A data e o nome vêm do próprio vídeo. Dá para corrigir depois, no ensaio.'), prog, h('div', {}, h('button', { class: 'primary' }, 'Adicionar e procurar músicas')));
  });
  const warn = (e) => { if (sending()) e.preventDefault(); };
  addEventListener('beforeunload', warn);
  d0.guard = () => !sending() || confirmBox('Cancelar o envio?', 'O vídeo ainda está sendo enviado. Se fechar agora, vai precisar começar de novo.', 'Cancelar o envio');
  d0.addEventListener('close', (e) => { if (e.target === d0) { removeEventListener('beforeunload', warn); stop(); } });
}

/* ---------- revisão ---------- */
export async function rehearsal(main, id, _, me) {
  let r = await api('GET', `/rehearsals/${id}`), songs = await api('GET', '/songs'), levels = null;
  let sel = null, scale = 0, timer, raf, alive = true, stopAt = null, dirty = null;
  const ready = () => r.playable && r.status === 'pronto';
  const name = (s) => s.title || songs.find((x) => x.id === s.song_id)?.title || '';
  const cur = () => r.segments.find((s) => s.id === sel);

  const head = h('div', { class: 'head' }), status = h('div', {}), deskBox = h('div', {}), listBox = h('div', {}), side = h('div', { class: 'panel stack side-panel' });
  const work = h('div', { class: 'work' }, listBox, side), narrow = matchMedia('(max-width: 900px)');
  main.append(head, status, deskBox, work);
  let notes = [];
  api('GET', `/rehearsals/${id}/comments`).then((n) => { notes = n; if (alive) layout(); }).catch(() => {});

  const video = h('video', { controls: true, preload: 'metadata', playsInline: true });
  const time = h('span', {}), startIn = h('input', { 'aria-label': 'Início', inputMode: 'decimal' }), endIn = h('input', { 'aria-label': 'Fim', inputMode: 'decimal' });
  const canvas = h('canvas', {}), inner = h('div', { class: 'tl-in' }), scroll = h('div', { class: 'tl-scroll', tabIndex: 0, 'aria-label': 'Linha do tempo do ensaio' }, inner), playhead = h('div', { class: 'play' });
  const tl = h('div', { class: 'tl' }, scroll, canvas);

  const save = async (s, data) => {
    Object.assign(s, data);
    try { await api('PATCH', `/segments/${s.id}`, data); } finally { await refresh(); }
  };
  /** Até onde a música pode ir sem entrar na vizinha. */
  const room = (s) => { const o = r.segments.filter((x) => x.id !== s.id); return [Math.min(s.start, Math.max(0, ...o.filter((x) => x.start <= s.start).map((x) => x.end))), Math.max(s.end, Math.min(r.duration, ...o.filter((x) => x.start > s.start).map((x) => x.start)))]; };
  const setEdge = act2(async (k, v) => {
    const s = cur();
    if (!s || !Number.isFinite(v)) return drawEdges();
    const [lo, hi] = room(s), want = v;
    v = Math.min(hi, Math.max(lo, v));
    if (k === 'start' ? s.end - v < 1 : v - s.start < 1) { drawEdges(true); throw new Error('O fim precisa vir depois do início.'); }
    if (v !== want && want > 0 && want < r.duration) toast('Parei na borda da música vizinha.');
    await save(s, { [k]: v });
  });
  function act2(fn) { return (...a) => fn(...a).catch((e) => toast(e.message, true)); }

  const edge = (k, label, inp) => {
    inp.addEventListener('change', () => { const v = parseClock(inp.value); if (Number.isNaN(v)) { toast('Escreva o tempo assim: 12:34,5', true); drawEdges(true); } else setEdge(k, v); });
    const nudge = (d) => h('button', { class: 'sm', type: 'button', 'aria-label': `${label} ${d > 0 ? 'mais' : 'menos'} ${Math.abs(d)} segundo`, onclick: async () => { const s = cur(); await setEdge(k, s[k] + d); preview(k); } }, `${d > 0 ? '+' : '−'}${String(Math.abs(d)).replace('.', ',')}`);
    return h('div', { class: 'edge' }, h('span', { class: 'small' }, label), inp, h('div', { class: 'row' }, nudge(-1), nudge(-0.1), nudge(0.1), nudge(1)), h('button', { class: 'sm', type: 'button', onclick: () => setEdge(k, video.currentTime) }, k === 'start' ? 'Começa aqui' : 'Termina aqui'), h('button', { class: 'sm', type: 'button', onclick: () => preview(k) }, 'Ouvir'));
  };
  /** Toca só a borda, para conferir o ponto exato. */
  function preview(k) { const s = cur(); if (!s) return; video.currentTime = k === 'start' ? s.start : Math.max(s.start, s.end - 4); stopAt = k === 'start' ? Math.min(s.end, s.start + 4) : s.end; video.play().catch(() => {}); }

  const edges = h('div', { class: 'edges' }, edge('start', 'Início', startIn), edge('end', 'Fim', endIn));
  const deskTitle = h('div', {}), hereBtn = h('button', { class: 'sm', onclick: act(addHere) }, 'Marcar música aqui');
  const desk = h('div', { class: 'desk' },
    h('div', { class: 'desk-top' }, video, h('div', { class: 'ctl' }, h('div', { class: 'clock' }, time), deskTitle, edges)),
    tl,
    h('div', { class: 'tl-bar' }, h('span', {}, 'Arraste as bordas da fita. ', h('span', { class: 'keys' }, 'Espaço toca, I marca o início, O marca o fim.')),
      hereBtn, h('button', { class: 'sm', 'aria-label': 'Afastar', onclick: () => zoom(0.5) }, '−'), h('button', { class: 'sm', 'aria-label': 'Aproximar', onclick: () => zoom(2) }, '+'), h('button', { class: 'sm', onclick: () => { scale = 0; layout(); } }, 'Ver tudo')));

  /** A música debaixo do cursor, longe o bastante das bordas para poder dividir. */
  const under = (t) => r.segments.find((s) => t >= s.start + 1 && t <= s.end - 1);
  async function addHere() {
    const u = under(video.currentTime);
    if (u) { const n = await api('POST', `/segments/${u.id}/split`, { at: video.currentTime }); await refresh(); choose(n.id); return toast('Dividida em duas. Diga o nome da segunda parte.'); }
    const t = Math.min(video.currentTime, r.duration - 1), next = r.segments.find((s) => s.start > t);
    const end = Math.min(t + 180, next ? Math.max(t + 1, next.start) : r.duration);
    const n = await api('POST', `/rehearsals/${id}/segments`, { start: t, end });
    await refresh(); choose(n.id);
  }

  /* linha do tempo */
  const fit = () => scroll.clientWidth / r.duration;
  function zoom(f) {
    const mid = video.currentTime, x = mid * scale - scroll.scrollLeft, visible = x >= 0 && x <= scroll.clientWidth;
    const anchor = visible ? x : scroll.clientWidth / 2, t = visible ? mid : (scroll.scrollLeft + anchor) / scale;
    scale = Math.min(60, Math.max(fit(), scale * f)); layout(); scroll.scrollLeft = t * scale - anchor;
  }
  function layout() {
    if (!deskBox.firstChild || !r.duration) return;
    if (!scale || scale < fit()) scale = fit();
    inner.style.width = `${Math.floor(r.duration * scale)}px`;
    inner.replaceChildren(...[r.segments.map((s) => {
      const el = h('div', { class: `strip${s.id === sel ? ' sel' : ''}${s.status === 'pronto' ? ' done' : ''}`, 'data-id': s.id }, h('span', { class: 'tape' }, name(s) || 'Sem nome'), h('span', { class: 'grip a', 'data-k': 'start' }), h('span', { class: 'grip b', 'data-k': 'end' }));
      place(el, s); return el;
    }), notes.filter((c) => !c.parent).map((c) => h('span', { class: `dot${c.done ? ' done' : ''}`, style: { left: `${c.at * scale}px` }, title: `${clock(c.at)} ${c.author}: ${c.text.slice(0, 120)}` })), playhead].flat());
    drawWave(); tick();
  }
  const place = (el, s) => { el.style.left = `${s.start * scale}px`; el.style.width = `${(s.end - s.start) * scale}px`; };
  function drawWave() {
    const w = scroll.clientWidth, H = 148, dpr = devicePixelRatio || 1, c = canvas.getContext('2d');
    canvas.width = w * dpr; canvas.height = H * dpr; canvas.style.width = `${w}px`;
    c.scale(dpr, dpr);
    const from = scroll.scrollLeft / scale;
    if (levels) {
      c.fillStyle = '#7f9299';
      for (let x = 0; x < w; x += 2) {
        const a = Math.floor((from + x / scale) * 4), b = Math.max(a + 1, Math.floor((from + (x + 2) / scale) * 4));
        let m = -90; for (let i = a; i < b && i < levels.length; i++) if (levels[i] > m) m = levels[i];
        const y = Math.max(1, Math.min(1, Math.max(0, (m - floor) / (top - floor))) * 74);
        c.fillRect(x, 78 - y / 2, 1.4, y);
      }
    }
    c.fillStyle = '#9dacb2'; c.font = '12px Barlow, sans-serif';
    const stepT = [1, 2, 5, 10, 30, 60, 120, 300, 600, 1200, 3600].find((s) => s * scale > 70) || 3600;
    for (let t = Math.ceil(from / stepT) * stepT; t * scale - scroll.scrollLeft < w; t += stepT) { const x = t * scale - scroll.scrollLeft; c.fillRect(x, 0, 1, 7); c.fillText(clock(t), x + 4, 13); }
  }
  let floor = -60, top = -10;
  scroll.addEventListener('scroll', drawWave);
  // O canvas fica por baixo das fitas: elas são semitransparentes.
  tl.insertBefore(canvas, scroll);
  const at = (e) => Math.min(r.duration, Math.max(0, (e.clientX - inner.getBoundingClientRect().left) / scale));
  inner.addEventListener('pointerdown', (e) => {
    const k = e.target.dataset?.k, el = e.target.closest('.strip');
    if (!k) { if (el) choose(Number(el.dataset.id), false); video.currentTime = at(e); stopAt = null; return; }
    e.preventDefault();
    const s = cur(), before = { start: s.start, end: s.end }, [lo, hi] = room(s);
    dirty = s.id; video.pause(); inner.setPointerCapture(e.pointerId);
    const move = (ev) => { let v = at(ev); v = k === 'start' ? Math.max(lo, Math.min(v, s.end - 1)) : Math.min(hi, Math.max(v, s.start + 1)); s[k] = Math.round(v * 100) / 100; place(el, s); drawEdges(); video.currentTime = s[k]; };
    const up = (ev) => { inner.removeEventListener('pointermove', move); inner.removeEventListener('pointerup', up); inner.removeEventListener('pointercancel', up); dirty = null; const v = s[k]; if (ev.type === 'pointercancel') { Object.assign(s, before); layout(); } else if (v !== before[k]) setEdge(k, v); };
    inner.addEventListener('pointermove', move); inner.addEventListener('pointerup', up); inner.addEventListener('pointercancel', up);
  });
  function tick() {
    time.replaceChildren(clock(video.currentTime, 1).replace('.', ','), h('small', {}, ` / ${clock(r.duration)}`));
    playhead.style.left = `${video.currentTime * scale}px`;
    const t = under(video.currentTime) ? 'Dividir aqui' : 'Marcar música aqui'; if (hereBtn.textContent !== t) hereBtn.textContent = t;
    if (stopAt !== null && video.currentTime >= stopAt) { video.pause(); stopAt = null; }
  }
  const loop = () => { tick(); if (!video.paused) raf = requestAnimationFrame(loop); };
  video.addEventListener('play', loop); video.addEventListener('seeked', tick); video.addEventListener('timeupdate', tick);

  function drawEdges(force) {
    const s = cur();
    edges.hidden = !s;
    deskTitle.replaceChildren(s ? h('span', { class: 'tape' }, name(s) || 'Sem nome') : h('p', { class: 'small' }, r.segments.length ? 'Escolha uma música para ajustar o corte.' : 'Nenhuma música marcada.'));
    if (!s) return;
    if (document.activeElement !== startIn || dirty || force) startIn.value = clock(s.start, 2).replace('.', ',');
    if (document.activeElement !== endIn || dirty || force) endIn.value = clock(s.end, 2).replace('.', ',');
  }
  function choose(sid, seek = true) {
    sel = sid; const s = cur();
    if (s && seek) { video.currentTime = s.start; stopAt = null; const x = s.start * scale; if (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - 60) scroll.scrollLeft = x - 60; }
    layout(); drawEdges(); drawList(); drawSide();
  }

  /* cabeçalho, lista e ficha */
  function drawHead() {
    const wait = r.segments.filter((s) => ['sugerido', 'editado', 'alterado', 'erro'].includes(s.status)), named = wait.filter((s) => name(s));
    head.replaceChildren(...[h('div', {}, h('h1', {}, rehName(r)), h('p', { class: 'dim num' }, [r.title !== 'Ensaio' && br(r.date), r.auto > 1 && 'data do arquivo, confira', r.location, r.duration && clock(r.duration)].filter(Boolean).join(' · ')), (r.auto === 1 || r.auto === 2) && h('p', { class: 'dim small' }, `Entrou sozinho pelo Drive: ${r.original_name}`)),
      r.folder && ext(r.folder, 'Pasta no Drive', { class: 'btn' }), h('button', { onclick: editRehearsal }, 'Dados do ensaio'), ready() && h('a', { class: 'btn', href: `#/ensaio/${id}/assistir` }, 'Assistir e comentar'), r.segments.some(name) && h('button', { onclick: act(summary) }, 'Resumo'),
      ...(ready() && wait.length ? [h('button', { class: 'primary', onclick: act(async () => {
        if (!named.length) throw new Error('Dê nome às músicas antes de cortar.');
        await api('POST', `/rehearsals/${id}/cut`, { ids: named.map((s) => s.id) });
        toast(named.length < wait.length ? `${named.length} na fila. ${wait.length - named.length} sem nome ficaram de fora.` : 'Cortes na fila.');
        await refresh();
      }) }, named.length === 1 ? 'Cortar 1 música' : `Cortar ${named.length} músicas`)] : [])].filter(Boolean));
  }
  /** O ensaio em texto, para o grupo da banda. */
  async function summary() {
    notes = await api('GET', `/rehearsals/${id}/comments`);
    const open = notes.filter((c) => !c.done && !c.parent), named = r.segments.filter(name), plural = named.length > 1 ? 'músicas' : 'música';
    const line = (c, t0) => `   ${clock(c.at - t0)}${c.instrument ? ` [${INST[c.instrument]}]` : ''} ${c.text.replace(/\s+/g, ' ')} (${c.author})`;
    const out = [`*${rehName(r)}*`, [r.title !== 'Ensaio' && br(r.date), r.location, `${named.length} ${plural}`].filter(Boolean).join(' · ')];
    named.forEach((s, i) => {
      const link = me.url ? `${me.url}/#/take/${s.id}` : s.drive_link;
      out.push('', `${i + 1}. *${name(s)}*${s.take > 1 ? `, take ${s.take}` : ''} (${clock(s.end - s.start)})${s.best ? ', melhor take' : ''}`, ...(link ? [`   ${link}`] : []), ...open.filter((c) => c.seg_id === s.id).map((c) => line(c, s.start)));
    });
    const loose = open.filter((c) => !named.some((s) => s.id === c.seg_id));
    if (loose.length) out.push('', 'Fora das músicas', ...loose.map((c) => line(c, 0)));
    shareText('Resumo do ensaio', out.join('\n'), 'As observações em aberto entram junto. Você pode mudar o texto antes de mandar.');
  }
  const jobName = (j) => (['cortar', 'acordes'].includes(j.type) ? `${name(r.segments.find((s) => s.id === j.ref) || {}) || 'Música'}: ` : '') + (j.step || { preparar: 'Preparar o vídeo', escutar: 'Reconhecer as músicas', original: 'Guardar o ensaio no Drive', cortar: 'cortar', acordes: 'ouvir os acordes' }[j.type]);
  function drawStatus() {
    const run = r.jobs.filter((x) => x.status === 'rodando'), wait = r.jobs.length - run.length, retry = act(async () => { await api('POST', `/rehearsals/${id}/retry`); await refresh(); });
    const out = [];
    if (r.status === 'erro') out.push(h('div', { class: 'notice bad' }, r.error, h('button', { class: 'sm', onclick: retry }, 'Tentar de novo')));
    else if (r.status === 'pronto' && !r.playable && !run.length) out.push(h('div', { class: 'notice' }, 'O vídeo não está mais no Band Manager. Baixe do Drive para revisar de novo.', h('button', { class: 'sm', onclick: retry }, 'Baixar de novo')));
    if (r.jobs.length) out.push(h('div', { class: 'panel stack tight' }, (run.length ? run : r.jobs.slice(0, 1)).map((j) => h('div', { class: 'stack tight' }, h('div', { class: 'row num' }, h('b', { class: 'grow' }, jobName(j)), j.status !== 'rodando' ? 'Na fila' : j.progress ? `${Math.round(j.progress * 100)}%` : ''), h('div', { class: `bar${j.status === 'rodando' && !j.progress ? ' busy' : ''}` }, h('i', { style: { width: `${j.progress * 100}%` } })))), run.length > 0 && wait > 0 && h('p', { class: 'dim small' }, `Mais ${wait} na fila.`)));
    if (r.asking) out.push(h('div', { class: 'notice calm' }, 'O pesquisador está conferindo o nome das músicas pela letra cantada. Costuma levar alguns minutos.'));
    for (const f of r.failed) out.push(h('div', { class: 'notice bad' }, h('div', {}, h('b', {}, f.type === 'original' ? 'O ensaio completo não foi para o Drive. ' : 'O reconhecimento das músicas falhou. '), f.error), f.type === 'escutar' && h('button', { class: 'sm', onclick: act(async () => { await api('POST', `/rehearsals/${id}/listen`); await refresh(); }) }, 'Tentar de novo')));
    status.className = out.length ? 'stack tight spaced' : '';
    status.replaceChildren(...out);
  }
  /** O que o reconhecimento achou: confirmado sozinho ou só um palpite. */
  function guessLine(s) {
    const g = s.guess;
    if (!g) return null;
    const pct = `${Math.round(g.confidence * 100)}%`;
    if (g.sure) return h('p', { class: 'small guess', title: g.why }, `Identificada sozinha (${pct}).`, h('button', { class: 'sm', type: 'button', onclick: (e) => { e.stopPropagation(); accept(s); } }, 'Está certa'));
    return h('p', { class: 'small guess', title: g.why }, `Parece “${g.title}”${g.artist ? `, ${g.artist}` : ''} (${pct}).`, h('button', { class: 'sm', type: 'button', onclick: (e) => { e.stopPropagation(); accept(s); } }, 'É essa'));
  }
  const accept = (s) => act(async () => { await api('POST', `/segments/${s.id}/accept`); songs = await api('GET', '/songs'); await refresh(); })();
  function drawList() {
    const inside = side.contains(document.activeElement) ? document.activeElement : null;
    fillList();
    // No celular a ficha abre logo abaixo da música escolhida; na tela larga fica ao lado.
    const li = narrow.matches && listBox.querySelector('.seg.sel');
    if (li) li.after(h('li', { class: 'inline' }, side)); else if (side.parentNode !== work) work.append(side);
    inside?.focus({ preventScroll: true });
  }
  function fillList() {
    if (r.status !== 'pronto' && !r.segments.length) return listBox.replaceChildren();
    listBox.replaceChildren(r.segments.length ? h('ul', { class: 'list' }, r.segments.map((s) => {
      const [t, cls] = SEG[s.status];
      return h('li', { class: `seg${s.id === sel ? ' sel' : ''}`, onclick: (e) => { const y = e.currentTarget.getBoundingClientRect().top; choose(s.id); const now = listBox.querySelector('.seg.sel'); if (now) scrollBy(0, now.getBoundingClientRect().top - y); } }, h('div', { class: 'pic' }, s.thumb && h('img', { src: `/api/segments/${s.id}/thumb?v=${s.version}`, alt: '' })),
        h('div', { style: { minWidth: 0 } }, h('button', { class: 'name' }, name(s) ? h('span', { class: 'tape' }, name(s) + (s.take > 1 ? ` · take ${s.take}` : '')) : h('span', { class: 'none' }, 'Que música é esta?')), h('p', { class: 'dim small num' }, `${clock(s.start)} a ${clock(s.end)} · ${clock(s.end - s.start)}`), s.comments > 0 && h('p', { class: 'dim small' }, `${s.comments} observaç${s.comments > 1 ? 'ões' : 'ão'}`), guessLine(s), (s.error || s.check_note) && h('p', { class: 'small', style: { color: s.error ? 'var(--bad)' : '#6d5200' } }, s.error || s.check_note)),
        h('span', { class: `tag ${cls}` }, t));
    })) : h('div', { class: 'empty' }, h('h2', {}, 'Nenhuma música encontrada'), h('p', {}, 'Vá até o começo de uma música no vídeo e use “Marcar música aqui”. Você também pode mudar a sensibilidade na tela Banda e procurar de novo.')),
      h('div', { class: 'row', style: { marginTop: '12px' } }, h('button', { class: 'sm', onclick: act(async () => { await api('POST', `/rehearsals/${id}/suggest`); await refresh(); toast('Sugestões refeitas. O que você já editou foi mantido.'); }) }, 'Procurar músicas de novo'),
        r.hears && r.segments.some((s) => !name(s)) && h('button', { class: 'sm', onclick: act(async () => { await api('POST', `/rehearsals/${id}/listen`); await refresh(); }) }, 'Reconhecer os nomes de novo'),
        r.admin && r.drive_id && r.local && h('button', { class: 'sm', onclick: act(async () => { if (await confirmBox('Liberar espaço', 'Apaga só a cópia do vídeo no Band Manager. O original continua no seu Drive e pode ser baixado de novo.', 'Apagar cópia local')) { await api('POST', `/rehearsals/${id}/free`); await refresh(); } }) }, 'Liberar espaço')));
  }
  function drawSide() {
    const s = cur(), after = s && r.segments[r.segments.indexOf(s) + 1];
    side.hidden = !s;
    if (!s) return;
    const dl = h('datalist', { id: 'songs' }, songs.map((x) => h('option', { value: x.title }, x.artist)));
    const nameIn = h('input', { value: name(s), list: 'songs', placeholder: 'Nome da música', onchange: act(async () => {
      const t = nameIn.value.trim();
      if (!t) return save(s, { song_id: null, title: '' });
      let song = songs.find((x) => plain(x.title) === plain(t));
      if (!song) { const n = await api('POST', '/songs', { title: t }); songs = await api('GET', '/songs'); song = songs.find((x) => x.id === n.id); toast(`${t} entrou no repertório. Vou procurar letra, tablaturas e tutoriais.`); }
      await save(s, { song_id: song.id, title: '' });
    }) });
    const f = (k, label, el, conv = (x) => x) => { el.addEventListener('change', act(() => save(s, { [k]: conv(el.value) }))); return field(label, el); };
    side.replaceChildren(dl, field('Música', nameIn, 'Nomes novos entram no repertório.'),
      h('div', { class: 'grid2' }, f('take', 'Take', h('input', { type: 'number', min: 1, max: 99, value: s.take, 'data-take': '' }), Number), h('div', { class: 'field' }, h('span', {}, 'Thumbnail'), h('button', { type: 'button', disabled: !ready(), onclick: act(async () => { await save(s, { thumb_at: video.currentTime }); toast('Este quadro será a thumbnail.'); }) }, 'Usar este quadro'), h('span', { class: 'dim small' }, s.thumb_at === null ? 'Automática' : `Quadro em ${clock(s.thumb_at)}`))),
      s.heard && h('details', {}, h('summary', {}, 'O que foi ouvido'), h('p', { class: 'small dim' }, s.heard)),
      f('instruments', 'Instrumentos nesta música', h('input', { value: s.instruments, placeholder: r.lineup || 'Ana (voz), Beto (baixo)' })),
      f('notes', 'Anotações do corte (entram na descrição)', h('textarea', { value: s.notes, placeholder: 'O que ficou bom, o que ajustar' })),
      h('div', {}, h('p', { class: 'small', style: { fontWeight: 500, marginBottom: '5px' } }, 'Descrição que vai no vídeo'), h('pre', { class: 'desc' }, s.description)),
      h('div', { class: 'row' }, h('a', { class: 'btn sm', href: `#/take/${s.id}` }, 'Assistir e comentar'), !!s.song_id && h('a', { class: 'btn sm', href: `#/musica/${s.song_id}` }, 'Abrir a música'), s.clip && h('a', { class: 'btn sm', href: `/api/segments/${s.id}/clip?baixar` }, 'Baixar'), s.drive_link && ext(s.drive_link, 'Abrir no Drive', { class: 'btn sm' }),
        after && h('button', { class: 'sm', onclick: act(async () => { if (!(await confirmBox('Juntar com a próxima', `“${name(s) || 'Sem nome'}” passa a ir até o fim de “${name(after) || 'Sem nome'}”, e as duas viram um trecho só.`, 'Juntar'))) return; await api('POST', `/segments/${s.id}/join`); await refresh(); }) }, 'Juntar com a próxima'),
        h('button', { class: 'sm quiet danger', onclick: act(async () => { if (s.status !== 'sugerido' && !(await confirmBox('Remover trecho', 'O trecho e o corte saem do Band Manager. Um vídeo já enviado continua no Drive.', 'Remover'))) return; await api('DELETE', `/segments/${s.id}`); sel = null; await refresh(); }) }, 'Não é música')));
  }
  function editRehearsal() {
    dialog('Dados do ensaio', (close) => h('form', { class: 'stack', onsubmit: act(async (e) => { await api('PATCH', `/rehearsals/${id}`, values(e.target)); close(); await refresh(); }) }, field('Nome', input('title', { value: r.title === 'Ensaio' ? '' : r.title, placeholder: 'opcional' })), h('div', { class: 'grid2' }, field('Data', input('date', { type: 'date', value: r.date, required: true })), field('Local', input('location', { value: r.location, placeholder: 'opcional' }))), field('Quem tocou o quê', input('lineup', { value: r.lineup }), 'Vale para todas as músicas deste ensaio.'), field('Anotações do ensaio', h('textarea', { name: 'notes', value: r.notes })), h('div', { class: 'row' }, h('button', { class: 'primary' }, 'Salvar'),
      r.admin && h('button', { type: 'button', class: 'quiet danger', onclick: act(async () => { if (await confirmBox('Remover ensaio', r.drive_id ? 'Apaga o ensaio, os cortes e as observações do Band Manager. Nada é apagado do Google Drive.' : 'Este vídeo ainda não foi para o Drive. O original, os cortes e as observações serão apagados de vez.', 'Remover')) { await api('DELETE', `/rehearsals/${id}${r.drive_id ? '' : '?mesmo'}`); close(); location.hash = '#/ensaios'; } }) }, 'Remover ensaio'))));
  }

  async function refresh() {
    clearTimeout(timer);
    const next = await api('GET', `/rehearsals/${id}`);
    if (!alive) return;
    if (dirty) return later(1500); // no meio de um arraste: atualiza depois
    const typing = side.contains(document.activeElement) && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName);
    if (JSON.stringify(next.segments.map((x) => x.song_id)) !== JSON.stringify(r.segments.map((x) => x.song_id))) songs = await api('GET', '/songs');
    const changed = JSON.stringify(next.segments) !== JSON.stringify(r.segments) || next.status !== r.status || next.local !== r.local;
    r = next;
    drawHead(); drawStatus();
    if (ready() && !deskBox.firstChild) await openDesk();
    if (!ready()) deskBox.replaceChildren();
    if (changed || !listBox.firstChild) { drawList(); layout(); }
    if (!typing) drawSide(); else { const d = side.querySelector('.desc'); if (d && cur()) d.textContent = cur().description; const n = side.querySelector('[data-take]'); if (n && cur() && n !== document.activeElement) n.value = cur().take; }
    drawEdges();
    if (r.jobs.length || r.asking || ['fila', 'preparando'].includes(r.status)) later(r.jobs.length ? 1500 : 10_000);
  }
  function later(ms) { clearTimeout(timer); timer = setTimeout(() => refresh().catch(() => { if (alive) later(6000); }), ms); }
  async function openDesk() {
    levels = await api('GET', `/rehearsals/${id}/levels`);
    const s = [...levels].sort((a, b) => a - b); floor = s[Math.floor(s.length * 0.02)] - 3; top = s[Math.floor(s.length * 0.995)];
    video.src = `/api/rehearsals/${id}/video`;
    deskBox.replaceChildren(desk);
    if (!sel && r.segments.length) sel = r.segments[0].id;
    video.addEventListener('loadedmetadata', () => { const c = cur(); if (c) video.currentTime = c.start; }, { once: true });
  }
  const keys = (e) => {
    if (!deskBox.firstChild || busyKey(e)) return;
    const k = e.key.toLowerCase();
    if (k === ' ') { stopAt = null; video.paused ? video.play() : video.pause(); }
    else if (k === 'i') setEdge('start', video.currentTime); else if (k === 'o') setEdge('end', video.currentTime);
    else if (k === 'arrowleft' || k === 'arrowright') video.currentTime += (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 10 : 1);
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', keys); narrow.addEventListener('change', drawList);
  const ro = new ResizeObserver(() => layout()); ro.observe(tl);
  await refresh(); drawList(); layout(); drawSide(); drawEdges();
  return () => { alive = false; clearTimeout(timer); cancelAnimationFrame(raf); video.pause(); video.removeAttribute('src'); document.removeEventListener('keydown', keys); narrow.removeEventListener('change', drawList); ro.disconnect(); };
}
