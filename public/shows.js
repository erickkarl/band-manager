// Agenda: a lista de músicas de cada show ou próximo ensaio, com tempo total, quem já sabe e modo palco.
import { h, api, act, values, field, input, select, LEVEL, dialog, confirmBox, toast, br, clock, today, empty, reload } from './ui.js';

const form = (l, save) => (close) => h('form', { class: 'stack', onsubmit: act(async (e) => { await save(values(e.target)); close(); }) }, field('Tipo', select('kind', [['show', 'Show'], ['ensaio', 'Ensaio']], l.kind || 'show')), field('Nome', input('name', { value: l.name || '', required: true, placeholder: 'Show no bar, ensaio de quinta…' })), h('div', { class: 'grid2' }, field('Data', input('date', { type: 'date', value: l.date || '' })), field('Local', input('place', { value: l.place || '' }))), field('Anotações', h('textarea', { name: 'notes', value: l.notes || '', placeholder: 'Horário da passagem de som, contato, equipamento' })), h('div', {}, h('button', { class: 'primary' }, 'Salvar')));
export async function shows(main) {
  const list = await api('GET', '/setlists'), add = () => dialog('Novo show ou ensaio', form({}, async (v) => { const r = await api('POST', '/setlists', v); location.hash = `#/show/${r.id}`; }));
  main.append(h('div', { class: 'head' }, h('h1', {}, 'Agenda'), h('button', { class: 'primary', onclick: add }, 'Novo show ou ensaio')),
    list.length ? h('ul', { class: 'list' }, list.map((l) => h('li', {}, h('a', { class: 'mat go', href: `#/show/${l.id}` }, h('div', {}, h('b', {}, l.name), h('p', { class: 'dim small num' }, [l.kind === 'ensaio' ? 'Ensaio' : 'Show', l.date && br(l.date), l.place, `${l.songs} música${l.songs === 1 ? '' : 's'}`, l.songs > 0 && `você sabe ${l.known}`, l.duration > 0 && `${clock(l.duration)} de música`, l.yes > 0 && `${l.yes} de ${l.members} vão`].filter(Boolean).join(' · '))), l.date && l.date >= today() && h('span', { class: `tag ${l.going ? 'ok' : 'warn'}` }, l.going ? GOING[l.going] : 'Você vai?')))))
      : empty('Nada marcado ainda', 'Marque o próximo ensaio ou show e escolha as músicas. Cada pessoa vê o que precisa estudar, e no dia o modo palco mostra a ordem.', h('button', { class: 'primary', onclick: add }, 'Novo show ou ensaio')));
}
/** Deixa as letras e cifras da lista guardadas no aparelho, para o palco sem internet. */
async function keep(items) { if (navigator.serviceWorker?.controller) for (const id of new Set(items.map((i) => i.song_id).filter(Boolean))) if (document.body.classList.contains('offline') || !await api('GET', `/songs/${id}`).then(() => 1, () => 0)) return; }
export const GOING = { vou: 'Você vai', talvez: 'Talvez você vá', nao: 'Você não vai' };
/** Quem vai. Cada pessoa responde só por si. */
function presence(l) {
  const box = h('section', { class: 'panel going spaced noprint' }), me = l.presence.find((p) => p.me), note = h('input', { value: me?.note || '', maxLength: 120, placeholder: 'Recado: chego às 20h, levo o cabo…', 'aria-label': 'Recado sobre a sua presença', onchange: () => send(me.answer) });
  const send = act(async (a) => { if (!a) return; await api('PUT', `/setlists/${l.id}/presence`, { answer: a, note: note.value }); Object.assign(me, { answer: a, note: note.value }); draw(); });
  const of = (a) => l.presence.filter((p) => p.answer === a), who = (t, list) => list.length > 0 && h('p', {}, h('b', {}, `${t}: `), list.map((p) => `${p.name}${p.note ? ` (${p.note})` : ''}`).join(', '));
  // Botões e recado são feitos uma vez só: salvar o recado ao sair do campo não pode engolir o toque em outra resposta.
  const picks = [['vou', 'Vou'], ['talvez', 'Talvez'], ['nao', 'Não vou']].map(([k, t]) => h('button', { type: 'button', value: k, onclick: () => send(k) }, t)), names = h('div', {});
  box.append(h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Você vai?'), h('div', { class: 'tabs' }, picks)), note, names);
  const draw = () => { picks.forEach((b) => b.setAttribute('aria-pressed', String(me.answer === b.value))); note.hidden = !me.answer; names.replaceChildren(...[who('Vão', of('vou')), who('Talvez', of('talvez')), who('Não vão', of('nao')), who('Ainda não responderam', l.presence.filter((p) => !p.answer && !p.me))].filter(Boolean)); };
  draw();
  return box;
}
/** O que mais vale ensaiar: o que está mal avaliado, o que pouca gente sabe e o que não aparece há tempo. */
function worth(songs, used) {
  const old = (s) => (s.last ? Math.min(1, (Date.now() - Date.parse(s.last)) / (90 * 864e5)) : 0.6);
  const why = (s) => [s.avg !== null && s.avg < 7 && `média ${String(Math.round(s.avg * 10) / 10).replace('.', ',')}`, s.mine !== null && s.mine < 2 && 'você ainda está estudando', s.last && old(s) === 1 && 'faz mais de 3 meses', !s.takes && 'nunca ensaiada aqui'].filter(Boolean).join(', ');
  return songs.filter((s) => !used.has(s.id) && ['aprendendo', 'ensaiando'].includes(s.status)).map((s) => ({ ...s, why: why(s), points: (s.avg === null ? 4 : 10 - s.avg) + old(s) * 3 + (s.mine === 2 ? 0 : 1.5) })).sort((a, b) => b.points - a.points).slice(0, 8);
}
const tune = (i) => (i.tuning || '').replace(/\s+/g, ' ').trim().toLowerCase();

export async function show(main, id) {
  const [l, songs] = await Promise.all([api('GET', `/setlists/${id}`), api('GET', '/songs')]);
  let items = l.items;
  const body = h('div', {}), sum = h('p', { class: 'dim num' });
  let last = Promise.resolve();
  /** Um salvamento por vez, na ordem: o último que a pessoa fez é o que fica. */
  const save = act(() => { const now = items.map(({ song_id, title, note }) => ({ song_id, title, note })); last = last.catch(() => {}).then(() => api('PATCH', `/setlists/${id}`, { items: now })); return last; });
  const change = (f) => { f(); draw(); return save(); };
  const move = (i, d) => h('button', { class: 'sm quiet', 'aria-label': d < 0 ? 'Subir' : 'Descer', disabled: i + d < 0 || i + d >= items.length, onclick: () => { change(() => { const [x] = items.splice(i, 1); items.splice(i + d, 0, x); }); const li = body.querySelectorAll('.setlist > li')[i + d], b = li.querySelector(`[data-d="${d}"]`); (b.disabled ? li.querySelector('[data-d]:not(:disabled)') : b)?.focus(); }, 'data-d': d }, d < 0 ? '↑' : '↓');
  const pick = h('select', { 'aria-label': 'Música', onchange: () => { const s = songs.find((x) => x.id === Number(pick.value)); if (s) add(s); } });
  const advice = h('div', { class: 'noprint after' }), put = (s) => api('GET', `/songs/${s.id}`).then((full) => change(() => items.push({ song_id: s.id, title: s.title, artist: s.artist, key: s.key, bpm: s.bpm, duration: s.duration, tuning: full.tuning, status: s.status, ready: s.ready, mine: s.mine, note: '' }))), add = (s) => act(() => put(s))();
  function draw() {
    const real = items.filter((i) => i.song_id), secs = real.reduce((a, i) => a + (i.duration || 0), 0), unknown = real.filter((i) => !i.duration).length;
    sum.textContent = [l.date && br(l.date), l.place, `${real.length} música${real.length === 1 ? '' : 's'}`, secs && `${clock(secs)} de música`, unknown && `${unknown} sem duração`].filter(Boolean).join(' · ');
    let last = null, num = 0;
    body.replaceChildren(items.length ? h('ol', { class: 'list setlist' }, items.map((it, i) => {
      const swap = it.song_id && last !== null && tune(it) && last && tune(it) !== last; if (it.song_id && tune(it)) last = tune(it);
      return h('li', { class: it.song_id ? '' : 'gap' }, h('span', { class: 'n num' }, it.song_id ? ++num : ''), h('div', {}, it.song_id ? h('a', { href: `#/musica/${it.song_id}` }, it.title) : h('b', {}, it.title), h('p', { class: 'dim small num' }, [it.artist, it.key, it.bpm && `${it.bpm} BPM`, it.duration > 0 && clock(it.duration), it.song_id && `${it.ready || 0} de ${l.members} sabe${l.members === 1 ? '' : 'm'} tocar`, it.song_id && it.mine !== 2 && `você: ${it.mine === null || it.mine === undefined ? 'ainda não disse' : LEVEL[it.mine].toLowerCase()}`].filter(Boolean).join(' · ')), swap && h('p', { class: 'small warnline' }, `Troca de afinação: ${it.tuning}`)),
        h('input', { value: it.note, placeholder: 'Nota', 'aria-label': `Nota de ${it.title}`, maxLength: 300, onchange: (e) => { it.note = e.target.value; save(); } }), h('div', { class: 'row nowrap' }, move(i, -1), move(i, 1), h('button', { class: 'sm quiet danger', 'aria-label': `Tirar ${it.title}`, onclick: () => { change(() => items.splice(i, 1)); toast(`${it.title} saiu da lista.`, false, () => change(() => items.splice(Math.min(i, items.length), 0, it))); } }, 'Tirar')));
    })) : empty('', 'Escolha abaixo a primeira música.'));
    const used = new Set(items.map((i) => i.song_id)), wasOpen = advice.querySelector('details')?.open, tips = l.kind === 'ensaio' ? worth(songs, used) : [];
    advice.replaceChildren(...(tips.length ? [h('details', { class: 'panel', open: wasOpen ?? !items.length }, h('summary', {}, 'O que vale a pena ensaiar'), h('ul', { class: 'mats' }, tips.map((s) => h('li', { class: 'mat' }, h('div', {}, h('b', {}, s.title), h('p', { class: 'dim small' }, s.why || s.artist)), h('button', { type: 'button', class: 'sm', 'aria-label': `Colocar ${s.title} na lista`, onclick: act(() => put(s)) }, 'Colocar')))))] : []));
    pick.replaceChildren(h('option', { value: '' }, 'Adicionar música…'), ...songs.filter((s) => s.status !== 'arquivada').map((s) => h('option', { value: s.id }, `${s.title}${s.artist ? `, ${s.artist}` : ''}${used.has(s.id) ? ' (já está)' : ''}`)));
  }
  main.append(h('div', { class: 'head' }, h('div', {}, h('p', { class: 'small' }, h('a', { href: '#/shows' }, 'Agenda')), h('h1', {}, l.name), sum), h('button', { onclick: () => dialog('Editar lista', form(l, async (v) => { await api('PATCH', `/setlists/${id}`, v); reload(); })) }, 'Editar'), h('button', { onclick: () => print() }, 'Imprimir'), h('a', { class: 'btn primary', href: `#/show/${id}/palco` }, 'Modo palco')), l.notes && h('p', { class: 'txt spaced' }, l.notes), presence(l), body,
    h('div', { class: 'row noprint', style: { marginTop: '14px' } }, h('div', { style: { width: 'min(360px, 100%)' } }, pick), h('button', { onclick: () => dialog('Pausa ou aviso', (close) => h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); const t = e.target.t.value.trim(); if (t) { close(); change(() => items.push({ song_id: null, title: t, note: '' })); } } }, field('Texto', input('t', { required: true, placeholder: 'Intervalo, bis, falar com o público' })), h('div', {}, h('button', { class: 'primary' }, 'Adicionar')))) }, 'Adicionar pausa'), h('span', { class: 'grow' }), h('button', { class: 'quiet danger', onclick: act(async () => { if (await confirmBox('Apagar lista', 'A lista some para a banda toda. As músicas continuam.', 'Apagar')) { await api('DELETE', `/setlists/${id}`); location.hash = '#/shows'; } }) }, 'Apagar lista')));
  main.append(advice);
  draw(); keep(items);
}
export async function stage(main, id) {
  document.body.classList.add('dark');
  const l = await api('GET', `/setlists/${id}`);
  let n = 0;
  main.append(h('div', { class: 'playbar' }, h('a', { class: 'btn sm', href: `#/show/${id}` }, 'Voltar'), h('h1', { class: 'grow' }, l.name)), h('ol', { class: 'stage' }, l.items.map((it, i) => h('li', {}, it.song_id ? h('a', { href: `#/musica/${it.song_id}/tocar?show=${id}&n=${i}` }, h('span', { class: 'n' }, ++n), h('b', {}, it.title), h('span', { class: 'num' }, [it.key, it.bpm, tune(it) !== 'e a d g b e' && it.tuning].filter(Boolean).join(' · ')), it.note && h('em', {}, it.note)) : h('p', {}, it.title, it.note && `: ${it.note}`)))));
  keep(l.items);
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  return () => { lock?.release?.(); document.body.classList.remove('dark'); };
}
