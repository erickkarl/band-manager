// Tela de tocar: letra grande que anda sozinha, metrônomo e, se houver, a gravação com faixas separadas.
import { h, api, clock, toast, plain, busyKey, INST, viewing } from './ui.js';
import { PLAYS_CHORDS } from './repertorio.js';
import { sheetRows, tone } from './folha.js';
import { isChord, chart, hasWords } from './cifra.js';

const LRC = /^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/;
export async function play(main, id, query, me) {
  document.body.classList.add('dark');
  const [s, show] = await Promise.all([api('GET', `/songs/${id}`), query.get('show') ? api('GET', `/setlists/${Number(query.get('show'))}`) : null]);
  const view = viewing(me.band.instruments), audio = s.materials.filter((m) => m.file && m.kind === 'audio'), sound = audio.find((m) => m.stems.length) || audio.find((m) => m.analysis) || audio[0];
  const synced = s.synced.split('\n').map((l) => LRC.exec(l.trim())).filter(Boolean).map((m) => ({ t: m[1] * 60 + Number(m[2]), text: m[3] }));
  const total = s.duration || sound?.analysis?.duration || (synced.at(-1)?.t || 0) + 15 || 240, chords = sound?.analysis?.chords || [];
  let size = Number(localStorage.getItem('bm-letra')) || 1.5, lit = null, raf, lock, alive = true, manual = 0;

  /* relógio: a gravação manda quando existe; sem ela, um cronômetro com a duração da original */
  const players = {};
  const solo = sound && h('audio', { preload: 'metadata' });
  let master = null, base = 0, since = 0, running = false, rate = 1;
  if (sound) { if (sound.stems.length) for (const n of sound.stems) players[n] = h('audio', { preload: 'auto', src: `/api/materials/${sound.id}/stems/${encodeURIComponent(n)}` }); else { solo.src = `/api/materials/${sound.id}`; players.tudo = solo; } master = Object.values(players)[0]; }
  const end = () => master?.duration || total, now = () => (master ? master.currentTime : Math.min(total, base + (running ? (performance.now() - since) / 1000 * rate : 0)));
  const each = (f) => Object.values(players).forEach(f);
  function seek(t) { t = Math.min(end(), Math.max(0, t)); if (master) each((p) => { p.currentTime = t; }); else { base = t; since = performance.now(); } manual = 0; tick(); }
  async function toggle(on = !running) {
    if (on && now() >= end() - 0.3) seek(0);
    if (!on) base = now();
    running = on; since = performance.now(); manual = 0;
    if (master) { if (on) await Promise.all(Object.values(players).map((p) => p.play())).catch(() => { running = false; toast('O áudio não abriu.', true); }); else each((p) => p.pause()); }
    go.textContent = running ? 'Pausar' : 'Iniciar';
    if (running) { loop(); lock = await navigator.wakeLock?.request('screen').catch(() => null); } else lock?.release?.();
  }
  const loop = () => { tick(); if (running && alive) raf = requestAnimationFrame(loop); };
  let checked = 0;
  function tick() {
    const t = now();
    time.textContent = `${clock(t)} / ${clock(end())}`; bar.value = t / end() * 1000;
    if (running && again?.to && t >= Math.min(again.to - 0.03, end() - 0.12)) return seek(again.from);
    if (running && t >= end() - 0.05) return void toggle(false);
    // Várias faixas em elementos separados escorregam; acerta quem passar de 70 ms.
    if (master && running && performance.now() - checked > 1000) { checked = performance.now(); each((p) => { if (p !== master && Math.abs(p.currentTime - t) > 0.07) p.currentTime = t; }); }
    if (timed.length > (mapped ? 0 : 3)) { const l = timed.findLast((x) => x.t <= t + 0.15) || null; if (l !== lit) { lit?.el.classList.remove('on'); l?.el.classList.add('on'); lit = l; if (l && Date.now() > manual) l.el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }
    else if (running && Date.now() > manual) { const room = text.scrollHeight - text.clientHeight; if (room > 0) text.scrollTop = room * Math.max(0, Math.min(1, (t - 8) / Math.max(20, end() - 20))); }
    if (chords.length) { const i = chords.findLastIndex((c) => c.start <= t); chordNow.textContent = say(chords[i]); chordNext.textContent = chords.slice(i + 1, i + 5).map(say).join('   '); }
    const here = parts.findLastIndex((p) => p.inicio <= t + 0.1);
    if (here !== at0) { tabs[at0]?.removeAttribute('aria-current'); tabs[here]?.setAttribute('aria-current', 'true'); if (at0 !== undefined) tabs[here]?.parentNode.scrollTo({ left: tabs[here].offsetLeft - 60, behavior: 'smooth' }); at0 = here; }
    if (!chords.length && prog.length) { const x = parts[here], y = parts[parts.indexOf(x) + 1]; chordNow.textContent = sayAll(x) || '–'; chordNext.textContent = y?.acordes ? `${y.parte}: ${sayAll(y)}` : ''; }
  }

  /* repetir uma parte: a que está tocando, ou um trecho marcado à mão quando a música não tem partes com tempo */
  const parts = s.structure.filter((x) => x.inicio !== null).sort((a, b) => a.inicio - b.inicio);
  let again = null, at0; const tabs = {};
  const repeat = h('button', { type: 'button', class: 'sm', 'aria-pressed': 'false', onclick: () => {
    if (again?.to) again = null;
    else if (again) { if (now() - again.from < 1) return toast('Deixe tocar até o fim do trecho e toque de novo em Marcar fim.', true); again.to = now(); seek(again.from); }
    else if (parts.length) { const i = Math.max(0, parts.findLastIndex((x) => x.inicio <= now() + 0.1)); again = { from: parts[i].inicio, to: parts[i + 1]?.inicio ?? end(), name: parts[i].parte }; }
    else again = { from: now() };
    drawRepeat();
  } });
  const drawRepeat = () => {
    repeat.textContent = again?.to ? `Repetindo ${again.name || `${clock(again.from)} a ${clock(again.to)}`}` : again ? 'Marcar fim' : 'Repetir';
    repeat.setAttribute('aria-pressed', String(Boolean(again?.to)));
  };
  drawRepeat();

  /* metrônomo com o relógio do áudio, para não atrasar */
  const beats = Number(/^(\d+)/.exec(s.time)?.[1]) || 4;
  let ctx, clicking = null, nextAt = 0, n = 0, counting = 0;
  const wake = () => { ctx ||= new AudioContext(); ctx.resume(); };
  const beep = (at, strong) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = strong ? 1500 : 900; g.gain.setValueAtTime(0.5, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.05); o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + 0.06); };
  const tempo = () => Math.min(300, Math.max(30, Number(bpm.value) || started)), gap = () => 60 / tempo();
  /* contagem: um compasso antes de começar, na velocidade escolhida */
  let countIn = localStorage.getItem('bm-contagem') === '1';
  const count = h('button', { type: 'button', class: 'sm', 'aria-pressed': String(countIn), title: 'Conta um compasso antes de começar', onclick: () => { countIn = !countIn; localStorage.setItem('bm-contagem', countIn ? '1' : '0'); count.setAttribute('aria-pressed', String(countIn)); } }, 'Contagem');
  function begin() {
    if (counting) { clearInterval(counting); counting = 0; go.textContent = 'Iniciar'; return; }
    if (running || !countIn) return toggle();
    wake(); const step = gap() / rate, from = ctx.currentTime + 0.1; let left = beats;
    for (let i = 0; i < beats; i++) beep(from + i * step, !i);
    go.textContent = String(left);
    counting = setInterval(() => { left = beats - Math.floor((ctx.currentTime - from) / step); if (left > 0) { go.textContent = String(left); return; } clearInterval(counting); counting = 0; if (alive) toggle(true); }, 20);
  }
  const started = Math.round(Number(s.bpm) || Number(sound?.analysis?.bpm) || 100), bpm = h('input', { type: 'number', min: 30, max: 300, value: started, onchange: () => { bpm.value = tempo(); }, 'aria-label': 'Batidas por minuto' });
  const click = h('button', { type: 'button', class: 'sm', 'aria-pressed': 'false', onclick: () => {
    if (clicking) { clearInterval(clicking); clicking = null; } else {
      wake(); nextAt = ctx.currentTime + 0.08; n = 0;
      clicking = setInterval(() => { while (nextAt < ctx.currentTime + 0.12) { beep(nextAt, n % beats === 0); nextAt += gap() / rate; n++; } }, 25);
    }
    click.setAttribute('aria-pressed', String(Boolean(clicking)));
  } }, 'Metrônomo');

  const go = h('button', { type: 'button', class: 'primary', onclick: () => begin() }, 'Iniciar'), time = h('span', { class: 'num' });
  const bar = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Posição', oninput: () => seek(bar.value / 1000 * end()) });
  const speed = h('select', { class: 'mini', 'aria-label': 'Velocidade', onchange: () => { base = now(); since = performance.now(); rate = Number(speed.value); each((p) => { p.playbackRate = rate; }); } }, [0.5, 0.65, 0.75, 0.85, 1, 1.1].map((v) => h('option', { value: v, selected: v === 1 }, `${String(v).replace('.', ',')}x`)));
  /* letra ou cifra; na cifra, cada linha cantada herda o tempo da mesma linha na letra */
  const prog = chords.length || (view.length && !view.some((v) => PLAYS_CHORDS.includes(v))) ? [] : parts.filter((x) => x.acordes);
  const mapped = !s.lyrics && prog.length > 0 && (!s.chords || (s.chords_take && !query.has('cifra'))); // sem letra e sem cifra escrita: o mapa de acordes, que anda com a música, ocupa a tela
  const worded = s.chords && (hasWords(s.chords) || !s.lyrics); // cifra sem letra não esconde a letra de quem toca
  let timed = [], sheet = Boolean(s.chords) && !mapped && (query.has('cifra') || !s.lyrics || (!query.has('letra') && worded && (localStorage.getItem('bm-aba-letra') || (view.some((v) => PLAYS_CHORDS.includes(v)) && !view.includes('voz') ? 'cifra' : 'letra')) === 'cifra'));
  const key = tone(s), text = h('div', { class: 'prompter', tabIndex: 0, style: { fontSize: `${size}rem` }, onwheel: hold, ontouchmove: hold });
  const same = (v) => plain(v).replace(/[^\p{L}\p{N}]+/gu, '');
  function fillText() {
    let rows;
    if (sheet) {
      rows = sheetRows(s.chords, key.chord);
      let n = 0; const sung = synced.filter((l) => same(l.text));
      for (const r of rows) { const w = r.kind === 'line' && same(r.words); if (!w) continue; const i = sung.findIndex((l, k) => k >= n && k < n + 6 && same(l.text) === w); if (i >= 0) { r.t = sung[i].t; n = i + 1; } }
      if (rows.filter((r) => r.t !== undefined).length < sung.length * 0.6) rows.forEach((r) => { delete r.t; });
    } else if (mapped) {
      const at = prog.map((x) => x.inicio); let n = -1;
      rows = sheetRows(chart(prog), key.chord); for (const r of rows) if (r.kind === 'section') r.t = at[++n];
    } else rows = (synced.length > 3 ? synced : s.lyrics.split('\n').map((t) => ({ text: t }))).map((l) => ({ t: l.t, el: h('p', {}, l.text || '\u00a0') }));
    timed = rows.filter((r) => r.t !== undefined).sort((a, b) => a.t - b.t);
    for (const r of timed) { r.el.classList.add('go'); r.el.addEventListener('click', () => seek(r.t)); }
    lit = null;
    text.className = `prompter${sheet || mapped ? ' cifra' : ''}${timed.length > (mapped ? 0 : 3) ? '' : ' free'}`;
    text.replaceChildren(...(sheet || mapped || s.lyrics ? rows.map((r) => r.el) : [h('p', { class: 'dim' }, 'Esta música ainda não tem letra.')]));
    keybar.hidden = !sheet && (chords.length || !prog.length); lane.hidden = sheet || mapped || !(chords.length || prog.length); // na cifra os acordes já estão na letra
  }
  const which = s.chords && s.lyrics && h('div', { class: 'tabs' }, [[false, 'Letra'], [true, 'Cifra']].map(([v, t]) => h('button', { type: 'button', class: 'sm', 'aria-pressed': String(v === sheet), onclick: (e) => { sheet = v; [...e.currentTarget.parentNode.children].forEach((b, i) => b.setAttribute('aria-pressed', String(Boolean(i) === v))); fillText(); tick(); } }, t)));
  const keybar = h('div', { class: 'keybar' }, key.bar, s.chords_draft && !mapped && h('span', { class: 'small dim' }, 'rascunho pelo áudio, falta conferir'));
  key.change(() => { fillText(); tick(); });
  function hold() { manual = Date.now() + 4000; } // a pessoa rolou: espera um pouco antes de voltar a andar
  const font = (d) => h('button', { type: 'button', class: 'sm', 'aria-label': d > 0 ? 'Letra maior' : 'Letra menor', onclick: () => { size = Math.min(4, Math.max(0.9, size * (d > 0 ? 1.15 : 1 / 1.15))); localStorage.setItem('bm-letra', size); text.style.fontSize = `${size}rem`; } }, d > 0 ? 'A+' : 'A−');
  const stems = Object.keys(players).length > 1 && h('div', { class: 'row' }, h('span', { class: 'small dim' }, 'Ouvir:'), Object.entries(players).map(([k, p]) => h('button', { type: 'button', class: 'sm', 'aria-pressed': 'true', onclick: (e) => { p.muted = !p.muted; e.currentTarget.setAttribute('aria-pressed', String(!p.muted)); } }, INST[k] || k[0].toUpperCase() + k.slice(1))));
  const sayAll = (x) => (x ? x.acordes.split(' ').map((w) => (isChord(w) ? key.chord(w) : w)).join('  ') : '');
  const say = (c) => (c ? (sheet ? key.chord(c.chord) : c.chord) : '–');
  const chordNow = h('b', {}), chordNext = h('span', {});
  const lane = h('div', { class: `chordlane${chords.length ? '' : ' by'}` }, chordNow, chordNext, h('span', { class: 'small dim' }, chords.length ? 'acordes estimados pelo áudio' : 'acordes desta parte'));
  const at = Number(query.get('n')) || 0, list = show?.items || [], mine = list[at]?.song_id === s.id ? list[at] : null, after = mine && list[at + 1] && !list[at + 1].song_id ? list[at + 1] : null, jump = (d) => { for (let i = at + d; i >= 0 && i < list.length; i += d) if (list[i].song_id) return h('a', { class: 'btn sm', href: `#/musica/${list[i].song_id}/tocar?show=${show.id}&n=${i}` }, d > 0 ? `Próxima: ${list[i].title}` : 'Anterior'); return null; };
  const guide = s.guides.filter((g) => view.includes(g.instrument) && g.dicas.length);
  main.append(
    h('div', { class: 'playbar' }, h('a', { class: 'btn sm', href: show ? `#/show/${show.id}/palco` : `#/musica/${id}` }, 'Voltar'), h('div', { class: 'grow' }, h('h1', {}, s.title), h('p', { class: 'small dim' }, [s.artist, s.key && `Tom original ${s.key}`, s.time, s.tuning && `Afinação ${s.tuning}`].filter(Boolean).join(' · ')), mine?.note && h('p', { class: 'cue' }, mine.note), after && h('p', { class: 'cue' }, `Depois desta: ${[after.title, after.note].filter(Boolean).join(', ')}`)), which, show && jump(-1), show && jump(1)),
    keybar,
    lane,
    s.structure.length ? h('div', { class: 'sections' }, s.structure.map((x) => tabs[x.inicio === null ? -1 : parts.indexOf(x)] = h('button', { type: 'button', class: 'sm', disabled: x.inicio === null, onclick: () => { if (again?.to) { const i = parts.indexOf(x); again = { from: x.inicio, to: parts[i + 1]?.inicio ?? end(), name: x.parte }; drawRepeat(); } seek(x.inicio); } }, x.parte))) : '',
    text, guide.length ? h('details', { class: 'tips' }, h('summary', {}, 'Dicas para a sua parte'), h('ul', {}, guide.flatMap((g) => g.dicas).map((d) => h('li', {}, d)))) : '',
    h('div', { class: 'playctl' }, stems, h('div', { class: 'row' }, go, time, h('div', { class: 'grow' }, bar), repeat, speed, font(-1), font(1)), h('div', { class: 'row' }, click, h('div', { style: { width: '84px' } }, bpm), count)));
  const keys = (e) => { if (busyKey(e)) return; if (e.key === ' ' || e.key === 'PageDown') begin(); else if (e.key === 'ArrowLeft') seek(now() - 5); else if (e.key === 'ArrowRight') seek(now() + 5); else return; e.preventDefault(); };
  document.addEventListener('keydown', keys);
  fillText(); tick();
  return () => { alive = false; running = false; cancelAnimationFrame(raf); clearInterval(clicking); clearInterval(counting); ctx?.close(); lock?.release?.(); each((p) => { p.pause(); p.removeAttribute('src'); }); document.removeEventListener('keydown', keys); document.body.classList.remove('dark'); };
}
