// Partitura e tablatura que tocam: abre Guitar Pro e MusicXML com o alphaTab. Página própria porque o desenho cria estilos na hora.
import { h, api, band, clock, toast, INST, viewing, dialog } from './ui.js';

const at = window.alphaTab, page = document.getElementById('page'), id = Number(new URLSearchParams(location.search).get('m'));
const fail = (msg, back = '/') => page.replaceChildren(h('div', { class: 'playbar' }, h('a', { class: 'btn sm', href: back }, 'Voltar')), h('div', { class: 'empty', style: { margin: '24px' } }, h('h2', {}, 'Não foi possível abrir'), h('p', {}, msg)));

/* Qual faixa do arquivo é a do instrumento da pessoa: pelo nome e, sem nome claro, pelo timbre MIDI. */
const NAME = { voz: /\b(voz|voice|vocals?|vox|canto|lead vocal|sing)/i, baixo: /\b(baixo|bass|bajo)/i, bateria: /\b(bateria|drums?|drumkit|kit)\b/i, percussao: /percuss|conga|tambor/i, teclado: /tecla|piano|key|organ|órgão|synth/i, violao: /viol[aã]o|acoustic|ac\.? ?g|nylon|steel/i, guitarra: /guitar|gtr|lead|rhythm|solo|riff/i, sopro: /sax|trumpet|trompete|flute|flauta|trombone|clarin/i };
const PROGRAM = { teclado: [0, 23], violao: [24, 25], guitarra: [26, 31], baixo: [32, 39], voz: [52, 54], sopro: [56, 79] };
function instrumentOf(t) {
  if (t.isPercussion) return 'bateria';
  const named = ['voz', 'baixo', 'percussao', 'teclado', 'violao', 'sopro', 'guitarra'].find((k) => NAME[k].test(t.name));
  return named || Object.keys(PROGRAM).find((k) => t.playbackInfo.program >= PROGRAM[k][0] && t.playbackInfo.program <= PROGRAM[k][1]) || 'outro';
}

async function start() {
  const m = await api('GET', `/materials/${id}/info`), back = `/#/musica/${m.song.id}`;
  band.id = m.band;
  document.title = `${m.song.title}, ${m.title} | Band Manager`;
  const r = await fetch(`/api/materials/${id}`);
  if (!r.ok) return fail('O arquivo não está mais no Band Manager.', back);
  const data = new Uint8Array(await r.arrayBuffer()), mine = viewing(m.mine), key = `bm-partitura-${id}`, saved = JSON.parse(localStorage.getItem(key) || '{}');
  const keep = (o) => { Object.assign(saved, o); localStorage.setItem(key, JSON.stringify(saved)); };

  const sheet = h('div', { class: 'sheet' }), scroll = h('div', { class: 'sheets' }, sheet), wait = h('p', { class: 'wait dim' }, 'Abrindo a partitura…'); scroll.append(wait);
  const go = h('button', { type: 'button', class: 'primary', disabled: true, onclick: () => tab.playPause() }, 'Tocar'), time = h('span', { class: 'num' }, '0:00'), bar = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Posição', oninput: () => { tab.timePosition = bar.value / 1000 * length; } });
  const which = h('select', { 'aria-label': 'Instrumento', class: 'mini', onchange: () => show(Number(which.value)) });
  const how = h('select', { 'aria-label': 'Forma de ver', class: 'mini', onchange: () => { keep({ how: how.value }); look(); } }, [['0', 'Tablatura e partitura'], ['3', 'Só tablatura'], ['2', 'Só partitura']].map(([v, t]) => h('option', { value: v, selected: v === saved.how }, t)));
  const speed = h('select', { class: 'mini', 'aria-label': 'Velocidade', onchange: () => { tab.playbackSpeed = Number(speed.value); } }, [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25].map((v) => h('option', { value: v, selected: v === 1 }, `${Math.round(v * 100)}%`)));
  const flip = (text, set, on = false) => { const b = h('button', { type: 'button', class: 'sm', 'aria-pressed': String(on), onclick: () => { on = !on; b.setAttribute('aria-pressed', String(on)); set(on); } }, text); return b; };
  const click = flip('Metrônomo', (on) => { tab.metronomeVolume = on ? 0.8 : 0; }), count = flip('Contagem', (on) => { tab.countInVolume = on ? 0.8 : 0; });
  const loop = flip('Repetir', (on) => { tab.isLooping = on; if (on && !tab.playbackRange) toast(`Repetindo a música toda. Para repetir só um trecho, ${matchMedia('(hover: none)').matches ? 'segure e arraste' : 'arraste'} por cima dos compassos.`); });
  const only = h('button', { type: 'button', class: 'sm', 'aria-pressed': 'false', onclick: () => { const t = score.tracks[now]; mix(t, { mute: !state.get(t).mute }); } }, 'Tocar sem a minha parte');
  let size = Number(localStorage.getItem('bm-partitura-zoom')) || (innerWidth < 640 ? 0.8 : 1), length = 1, score = null, now = 0;
  const zoom = (d) => h('button', { type: 'button', class: 'sm', 'aria-label': d > 0 ? 'Aumentar' : 'Diminuir', onclick: () => { size = Math.min(2, Math.max(0.5, Math.round((size + d * 0.1) * 10) / 10)); localStorage.setItem('bm-partitura-zoom', size); look(); } }, d > 0 ? 'A+' : 'A−');
  const state = new Map();
  function mix(t, change) {
    const s = Object.assign(state.get(t), change);
    if ('mute' in change) tab.changeTrackMute([t], s.mute);
    if ('solo' in change) tab.changeTrackSolo([t], s.solo);
    if ('volume' in change) tab.changeTrackVolume([t], s.volume);
    only.setAttribute('aria-pressed', String(state.get(score.tracks[now]).mute));
  }
  const mixer = h('button', { type: 'button', class: 'sm', onclick: () => dialog('Faixas', () => h('ul', { class: 'mats mixer' }, score.tracks.map((t) => {
    const s = state.get(t), b = (k, text) => h('button', { type: 'button', class: 'sm', 'aria-pressed': String(s[k]), onclick: (e) => { mix(t, { [k]: !s[k] }); e.currentTarget.setAttribute('aria-pressed', String(s[k])); } }, text);
    return h('li', {}, h('b', {}, t.name || INST[instrumentOf(t)]), h('input', { type: 'range', min: 0, max: 1.5, step: 0.05, value: s.volume, 'aria-label': `Volume de ${t.name}`, oninput: (e) => mix(t, { volume: Number(e.target.value) }) }), b('mute', 'Mudo'), b('solo', 'Só esta'));
  }))) }, 'Faixas');
  page.append(
    h('div', { class: 'playbar' }, h('a', { class: 'btn sm', href: back }, 'Voltar'), h('div', { class: 'grow' }, h('h1', {}, m.song.title), h('p', { class: 'small dim' }, [m.song.artist, m.title].filter(Boolean).join(' · '))), which, how, zoom(-1), zoom(1)),
    m.auto && m.note ? h('p', { class: 'draft' }, m.note) : '', scroll,
    h('div', { class: 'playctl' }, h('div', { class: 'row' }, go, time, h('div', { class: 'grow' }, bar), speed), h('div', { class: 'row' }, only, loop, click, count, mixer)));

  const tab = new at.AlphaTabApi(sheet, {
    core: { fontDirectory: '/alphatab/font/', scriptFile: `${location.origin}/alphatab/alphaTab.min.js` },
    display: { scale: size, staveProfile: Number(saved.how || 0), resources: { staffLineColor: '#8b969a', barSeparatorColor: '#56646a', barNumberColor: '#0f6b57' } },
    player: { playerMode: at.PlayerMode.EnabledSynthesizer, soundFont: '/alphatab/soundfont/default.sf3', scrollElement: scroll, scrollOffsetY: -20, scrollMode: at.ScrollMode.Continuous },
  });
  function look() { tab.settings.display.scale = size; tab.settings.display.staveProfile = Number(how.value); tab.updateSettings(); tab.render(); }
  function show(i) { now = i; keep({ track: i }); const t = score.tracks[i]; how.hidden = t.isPercussion || !t.staves.some((s) => s.showTablature || s.tuning?.length); only.setAttribute('aria-pressed', String(state.get(t).mute)); tab.renderTracks([t]); }
  tab.scoreLoaded.on((s) => {
    if (score) return; // renderTracks avisa de novo
    score = s;
    for (const t of s.tracks) state.set(t, { mute: false, solo: false, volume: 1 });
    const kinds = s.tracks.map(instrumentOf), want = [...mine, m.instrument].map((i) => kinds.indexOf(i)).find((i) => i >= 0);
    which.replaceChildren(...s.tracks.map((t, i) => h('option', { value: i }, t.name || INST[kinds[i]])));
    which.hidden = mixer.hidden = s.tracks.length < 2;
    const i = saved.track < s.tracks.length ? saved.track : want ?? 0;
    which.value = String(i);
    queueMicrotask(() => show(i));
  });
  tab.renderFinished.on(() => { wait.remove(); });
  tab.playerReady.on(() => { go.disabled = false; });
  tab.playerStateChanged.on((e) => { go.textContent = e.state === 1 ? 'Pausar' : 'Tocar'; });
  tab.playerPositionChanged.on((e) => { length = e.endTime || 1; time.textContent = `${clock(e.currentTime / 1000)} / ${clock(e.endTime / 1000)}`; bar.value = e.currentTime / length * 1000; });
  tab.playbackRangeChanged.on((e) => { if (e.playbackRange && loop.getAttribute('aria-pressed') === 'false') loop.click(); });
  tab.error.on((e) => { console.error(e); if (!score) fail('O arquivo parece estar danificado ou em um formato que este visualizador não lê. Exporte de novo como Guitar Pro (.gp) ou MusicXML.', back); });
  addEventListener('keydown', (e) => { if (e.key === ' ' && !/INPUT|SELECT|BUTTON|^A$/.test(e.target.tagName)) { e.preventDefault(); tab.playPause(); } });
  tab.load(data);
}
start().catch((e) => fail(e.status === 401 ? 'Entre na sua conta e abra de novo pela página da música.' : e.message));
