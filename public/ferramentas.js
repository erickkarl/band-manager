// Afinador pelo microfone e metrônomo, para não precisar de outro aplicativo no ensaio.
import { h, act, busyKey } from './ui.js';
import { TUNINGS, name, toMidi, pitch } from './afinacao.js';

export async function tools(main) {
  let audio = null, stream = null, raf, alive = true, beat = 0, next = 0, timer = null, held = null, seen = 0;
  const sound = () => { audio ||= new AudioContext(); audio.resume?.(); return audio; };

  /* afinador */
  const note = h('b', { class: 'bignote' }, '–'), hint = h('p', { class: 'dim' }, 'Toque uma corda por vez, perto do microfone.'), needle = h('i', {}), gauge = h('div', { class: 'gauge', 'aria-hidden': 'true' }, needle);
  const kind = h('select', { 'aria-label': 'Afinação', onchange: () => { localStorage.setItem('bm-afinacao', kind.value); strings(); } }, Object.keys(TUNINGS).map((k) => h('option', { value: k, selected: k === localStorage.getItem('bm-afinacao') }, k)));
  const row = h('div', { class: 'row strings' }), strings = () => row.replaceChildren(...TUNINGS[kind.value].map((m) => h('button', { type: 'button', 'data-m': m, 'aria-label': `Ouvir ${name(m)}`, onclick: () => pluck(m) }, name(m))));
  const pluck = (m) => { const c = sound(), o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.type = 'triangle'; o.frequency.value = 440 * 2 ** ((m - 69) / 12); g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.001, t + 2.5); o.connect(g).connect(c.destination); o.start(t); o.stop(t + 2.6); };
  const listen = h('button', { type: 'button', class: 'primary', onclick: act(async () => {
    if (stream) return hush();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador só libera o microfone em endereço seguro (https).');
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); } catch { throw new Error('O microfone não foi liberado. Permita o uso dele nas configurações do navegador.'); }
    if (!alive) return hush();
    const c = sound(), an = c.createAnalyser(), buf = new Float32Array(4096); an.fftSize = 4096; c.createMediaStreamSource(stream).connect(an); listen.textContent = 'Parar de ouvir';
    let last = 0;
    const look = (t) => { if (!stream) return; raf = requestAnimationFrame(look); if (t - last < 70) return; last = t; an.getFloatTimeDomainData(buf); show(pitch(buf, c.sampleRate)); };
    raf = requestAnimationFrame(look);
  }) }, 'Ouvir pelo microfone');
  function show(hz) {
    if (!hz) { if (Date.now() - seen > 1500) { held = null; note.textContent = '–'; gauge.className = 'gauge'; } return; }
    seen = Date.now();
    const m = toMidi(hz); held = held === null || Math.abs(m - held) > 0.8 ? m : held * 0.7 + m * 0.3; // amortece o tremor, sem atrasar a troca de corda
    const near = TUNINGS[kind.value].reduce((a, b) => (Math.abs(b - held) < Math.abs(a - held) ? b : a)), to = Math.abs(near - held) < 2.5 ? near : Math.round(held), cents = Math.round((held - to) * 100), ok = Math.abs(cents) <= 4;
    note.textContent = name(to); gauge.className = `gauge on${ok ? ' ok' : ''}`; needle.style.left = `${50 + Math.max(-50, Math.min(50, cents / 2))}%`;
    hint.textContent = ok ? 'Afinada.' : cents < 0 ? `Está ${-cents} centésimos abaixo: aperte a corda.` : `Está ${cents} centésimos acima: solte a corda.`;
    for (const b of row.children) b.setAttribute('aria-pressed', String(Number(b.dataset.m) === to));
  }
  const hush = () => { cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); stream = null; listen.textContent = 'Ouvir pelo microfone'; gauge.className = 'gauge'; };

  /* metrônomo: agenda as batidas pelo relógio do áudio, que não atrasa */
  let bpm = Math.min(300, Math.max(30, Number(localStorage.getItem('bm-metronomo')) || 100)), taps = [];
  const big = h('b', { class: 'bignote num' }), bar = h('input', { type: 'range', min: 30, max: 300, 'aria-label': 'BPM', oninput: () => tempo(Number(bar.value)) }), per = h('select', { class: 'mini', 'aria-label': 'Batidas por compasso' }, [2, 3, 4, 5, 6, 7].map((n) => h('option', { value: n, selected: n === 4 }, `${n} tempos`))), sub = h('select', { class: 'mini', 'aria-label': 'Divisão' }, [[1, 'Só o tempo'], [2, 'Colcheias'], [3, 'Tercinas'], [4, 'Semicolcheias']].map(([v, t]) => h('option', { value: v }, t))), lamps = h('div', { class: 'lamps', 'aria-hidden': 'true' });
  const tempo = (n) => { bpm = Math.min(300, Math.max(30, Math.round(n))); big.textContent = bpm; bar.value = bpm; localStorage.setItem('bm-metronomo', bpm); };
  const step = (d) => h('button', { type: 'button', 'aria-label': `${d > 0 ? 'Mais' : 'Menos'} ${Math.abs(d)} BPM`, onclick: () => tempo(bpm + d) }, `${d > 0 ? '+' : '−'}${Math.abs(d)}`);
  const lamp = () => lamps.replaceChildren(...Array.from({ length: Number(per.value) }, () => h('i', {})));
  per.addEventListener('change', () => { beat = 0; lamp(); });
  let parts = 1; // a divisão nova entra na próxima batida inteira, sem tirar o tempo do lugar
  function click(t, n) {
    const c = audio, strong = n % (Number(per.value) * parts) === 0, whole = n % parts === 0, o = c.createOscillator(), g = c.createGain();
    o.frequency.value = strong ? 1600 : whole ? 1100 : 750; g.gain.setValueAtTime(whole ? 0.5 : 0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05); o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.06);
    if (whole) setTimeout(() => { if (timer) [...lamps.children].forEach((x, i) => x.classList.toggle('on', i === Math.floor(n / parts) % Number(per.value))); }, Math.max(0, (t - c.currentTime) * 1000));
  }
  const go = h('button', { type: 'button', class: 'primary', onclick: () => {
    if (timer) { clearInterval(timer); timer = null; go.textContent = 'Começar'; lamp(); return; }
    const c = sound(); beat = 0; parts = Number(sub.value); next = c.currentTime + 0.08; go.textContent = 'Parar';
    timer = setInterval(() => { if (next < c.currentTime - 0.5) next = c.currentTime + 0.05; while (next < c.currentTime + 0.35) { const now = Number(sub.value); if (now !== parts && beat % parts === 0) { beat = beat / parts * now; parts = now; } click(next, beat++); next += 60 / bpm / parts; } }, 60);
  } }, 'Começar');
  const tap = h('button', { type: 'button', onclick: () => { const t = performance.now(); if (t - (taps.at(-1) || 0) > 2000) taps = []; taps = [...taps, t].slice(-6); if (taps.length > 1) tempo(60_000 / ((taps.at(-1) - taps[0]) / (taps.length - 1))); } }, 'Bater o tempo');
  const keys = (e) => { if (busyKey(e)) return; if (e.key === ' ') go.click(); else if (e.key.toLowerCase() === 't') tap.click(); else if (e.key === 'ArrowUp') tempo(bpm + 1); else if (e.key === 'ArrowDown') tempo(bpm - 1); else return; e.preventDefault(); };
  document.addEventListener('keydown', keys);
  main.append(h('div', { class: 'head' }, h('h1', {}, 'Afinador e metrônomo')), h('div', { class: 'cols even' },
    h('section', { class: 'panel tool' }, h('div', { class: 'row between' }, h('h2', {}, 'Afinador'), kind), note, gauge, hint, row, h('p', { class: 'dim small' }, 'Toque no nome da corda para ouvir a nota certa. O som do microfone não é gravado nem enviado.'), listen),
    h('section', { class: 'panel tool' }, h('h2', {}, 'Metrônomo'), big, lamps, bar, h('div', { class: 'row' }, step(-5), step(-1), step(1), step(5), tap), h('div', { class: 'row' }, per, sub), go)));
  strings(); tempo(bpm); lamp();
  return () => { alive = false; hush(); clearInterval(timer); timer = null; document.removeEventListener('keydown', keys); audio?.close().catch(() => {}); };
}
