// Início: o que interessa para esta pessoa agora.
import { h, api, act, LEVEL, br, rehName, clock, today, INST, cap, ago, viewing, viewSwitch, empty, toast, reload } from './ui.js';
import { driveGate } from './drive.js';
import { newRehearsal } from './ensaios.js';
import { hasFor } from './repertorio.js';
import { rate, when } from './pastas.js';
import { GOING } from './shows.js';

export async function home(main, _, __, me) {
  const mine = me.band.instruments, view = viewing(mine);
  const [rehs, songs, notes, shows, vote] = await Promise.all([api('GET', '/rehearsals'), api('GET', '/songs'), api('GET', '/comments'), api('GET', '/setlists'), api('GET', '/ratings/pending')]);
  const forMe = (c) => !c.instrument || !view.length || view.includes(c.instrument) || c.to_me;
  const fresh = notes.list.filter((c) => c.id > notes.seen && !c.mine), pend = notes.list.filter((c) => !c.done && (!c.parent || (fresh.includes(c) && !c.mine)) && forMe(c)).sort((a, b) => fresh.includes(b) - fresh.includes(a)).slice(0, 12), elsewhere = fresh.filter((c) => !c.done && !forMe(c));
  const review = rehs.filter((r) => r.status === 'pronto' && r.total && r.done < r.total).slice(0, 3), working = rehs.filter((r) => ['fila', 'preparando'].includes(r.status));
  const learn = songs.filter((s) => s.status === 'aprendendo' || s.status === 'ensaiando').sort((a, b) => (a.status > b.status ? 1 : a.status < b.status ? -1 : a.title.localeCompare(b.title))).slice(0, 8);
  const next = shows.filter((s) => s.date && s.date >= today()).sort((a, b) => a.date.localeCompare(b.date))[0];
  const plan = next && next.songs ? (await api('GET', `/setlists/${next.id}`)).items.filter((i, n, a) => i.song_id && a.findIndex((x) => x.song_id === i.song_id) === n) : [], todo = plan.filter((i) => i.mine !== 2).map((i) => ({ ...songs.find((s) => s.id === i.song_id), forNext: true })).filter((s) => s.title);
  const study = [...todo, ...learn.filter((s) => s.mine !== 2 && !todo.some((t) => t.id === s.id))].slice(0, 10);
  main.append(h('div', { class: 'head' }, h('div', {}, h('h1', {}, `Oi, ${me.user.name.split(' ')[0]}`)), viewSwitch(mine, reload)), driveGate(me) || '');
  if (!mine.length) main.append(h('div', { class: 'notice spaced' }, 'Diga o que você toca para ver primeiro o que serve para você.', h('a', { class: 'btn sm', href: '#/banda' }, 'Escolher instrumento')));
  const newBox = h('div', {});
  const left = h('div', { class: 'stack wide' }, newBox), right = h('div', { class: 'stack wide' });
  main.append(h('div', { class: 'cols' }, left, right));

  const noteRow = (c) => h('li', {}, h('a', { class: `mat go${fresh.includes(c) ? ' fresh' : ''}`, href: c.seg_id ? `#/take/${c.seg_id}?t=${c.at}` : `#/ensaio/${c.rehearsal_id}/assistir?t=${c.at}` }, h('span', { class: 'stamp' }, clock(c.at - (c.seg_start || 0))), h('div', {}, h('p', { class: 'txt' }, c.text), h('p', { class: 'dim small' }, [c.to_me ? `${c.author} respondeu a você` : c.parent ? `${c.author} respondeu` : c.author, c.song || c.rehearsal, br(c.date), ago(c.created)].join(' · '))), c.instrument && h('span', { class: 'tag' }, INST[c.instrument])));
  if (working.length || review.length) left.append(h('section', {}, h('h2', {}, 'Ensaios para revisar'), h('ul', { class: 'list' }, [...working, ...review].map((r) => h('li', {}, h('a', { class: 'mat go', href: `#/ensaio/${r.id}` }, h('div', {}, h('b', {}, rehName(r)), r.title !== 'Ensaio' && h('p', { class: 'dim small' }, br(r.date))), h('span', { class: 'tag warn' }, r.status === 'pronto' ? `${r.total - r.done} para revisar` : 'Preparando')))))));
  if (vote.list.length) {
    const rows = h('ul', { class: 'list' }, vote.list.slice(0, 4).map((t) => h('li', { class: 'vote' }, h('a', { href: `#/take/${t.id}` }, t.thumb ? h('img', { class: 'mini169', src: `/api/segments/${t.id}/thumb?v=${t.version}`, alt: '', loading: 'lazy' }) : h('span', { class: 'mini169' }), h('span', {}, h('b', {}, t.song), h('span', { class: 'dim small num' }, when(t)))), rate(t, count)))), total = h('span', { class: 'dim small' });
    function count() { const n = vote.total - vote.list.filter((t) => t.mine).length; total.textContent = n ? ` ${n} ensaio${n > 1 ? 's' : ''} de música sem a sua nota` : ' Você já avaliou tudo.'; }
    count();
    left.append(h('section', {}, h('h2', {}, 'Dê a sua nota', total), rows));
  }
  left.append(h('section', {}, h('h2', {}, 'Observações em aberto', view.length > 0 && h('span', { class: 'dim small' }, ` para ${view.map((i) => INST[i].toLowerCase()).join(' e ')} e banda toda`)),
    pend.length ? h('ul', { class: 'list' }, pend.map(noteRow))
      : h('p', { class: 'dim' }, notes.list.length ? 'Tudo resolvido para você.' : 'Quando alguém comentar um momento de um vídeo, aparece aqui.'),
    elsewhere.length > 0 && h('details', { class: 'panel others' }, h('summary', {}, `${elsewhere.length} nova${elsewhere.length > 1 ? 's' : ''} para outros instrumentos`), h('ul', { class: 'list' }, elsewhere.map(noteRow)))));
  const last = rehs.find((r) => r.done);
  if (last) left.append(h('section', {}, h('h2', {}, 'Último ensaio'), h('a', { class: 'card', href: `#/ensaio/${last.id}` }, last.thumb_seg && h('img', { src: `/api/segments/${last.thumb_seg}/thumb?v=${last.thumb_v}`, alt: '' }), h('div', {}, h('b', {}, rehName(last)), last.title !== 'Ensaio' && h('p', { class: 'dim small' }, br(last.date)), h('div', { class: 'tapes' }, (last.songs || '').split('|').filter(Boolean).slice(0, 8).map((s) => h('span', { class: 'tape' }, s)))))));

  if (next) right.append(h('section', {}, h('h2', {}, next.kind === 'ensaio' ? 'Próximo ensaio' : 'Próximo show'), h('a', { class: 'card', href: `#/show/${next.id}` }, h('div', {}, h('b', {}, next.name), h('p', { class: 'dim small' }, [br(next.date), next.place, `${next.songs} música${next.songs === 1 ? '' : 's'}`].filter(Boolean).join(' · ')), h('p', { class: 'small' }, next.going ? `${GOING[next.going]}. ` : 'Diga se você vai. ', next.yes > 0 && `${next.yes} de ${next.members} confirmaram.`), plan.length > 0 && h('p', { class: 'small' }, todo.length ? `${todo.length === 1 ? 'Falta 1 música' : `Faltam ${todo.length} músicas`} para você.` : 'Você sabe tocar todas.')))));
  right.append(h('section', {}, h('h2', {}, 'Para estudar'), study.length ? h('ul', { class: 'list' }, study.map((s) => { const has = hasFor(s, view); return h('li', {}, h('a', { class: 'mat go', href: `#/musica/${s.id}` }, cover(s), h('div', {}, h('b', {}, s.title), h('p', { class: 'dim small' }, s.artist || 'Sem artista'), h('p', { class: 'small' }, has.length ? has.join(', ') : ['na fila', 'buscando', 'aprofundando'].includes(s.research) ? 'Procurando materiais…' : 'Sem material para você ainda')), h('span', { class: `tag ${s.forNext ? 'warn' : ''}` }, s.mine === null ? (s.forNext ? (next.kind === 'ensaio' ? 'No próximo ensaio' : 'No próximo show') : cap(s.status)) : LEVEL[s.mine]))); })) : h('p', { class: 'dim' }, songs.length ? 'Nada para estudar agora.' : 'As músicas entram sozinhas quando aparecem em um ensaio. Você também pode adicionar em Músicas.')),
    h('section', {}, h('h2', {}, 'Ferramentas'), h('a', { class: 'btn', href: '#/ferramentas' }, 'Afinador e metrônomo')));

  if (!rehs.length && me.band.drive.ready) left.prepend(empty('Comece por um ensaio', me.band.auto ? 'Coloque o vídeo na pasta da banda no Google Drive. O Band Manager encontra, ouve e separa as músicas sozinho; depois é só revisar e cortar.' : 'Escolha um vídeo da pasta da banda. O Band Manager acha as músicas, dá o nome e corta.', h('button', { class: 'primary', onclick: () => newRehearsal(me) }, 'Adicionar ensaio')));
  // Quem abriu o Início viu as novidades; o contador zera na próxima tela.
  if (fresh.length) api('PATCH', '/me/band', { seen: notes.list[0].id }).catch(() => {});
  let alive = true;
  if (me.band.drive.ready) api('GET', '/rehearsals/new').then((v) => { if (alive && v.length) newBox.replaceChildren(newVideos(v, me)); }).catch((e) => { if (alive) toast(e.message, true); });
  return () => { alive = false; };
}
/** Vídeos da pasta que ainda não entraram. Muitos de uma vez, quando entram sozinhos, viram uma linha só. */
export const newVideos = (v, me) => {
  const many = v.length > 2 && v.every((f) => f.alone), how = v[0].full ? 'O servidor está sem espaço. Eles entram assim que houver lugar.' : v.length === 1 ? 'Vai entrar sozinho daqui a pouco.' : 'Entram sozinhos, um de cada vez, do mais novo para o mais antigo.';
  const rows = h('ul', { class: 'list' }, v.slice(0, many ? 30 : 4).map((f) => h('li', { class: 'mat' }, h('div', {}, h('b', {}, f.name), h('p', { class: 'dim small num' }, [f.duration && clock(f.duration), br(f.created.slice(0, 10))].filter(Boolean).join(' · '))), h('button', { class: 'sm', onclick: act(async () => { const r = await api('POST', '/rehearsals/drive', { drive_id: f.id }); location.hash = `#/ensaio/${r.id}`; }) }, f.alone ? 'Adicionar já' : 'Adicionar'))));
  if (many) return h('details', { class: 'panel others' }, h('summary', {}, `${v.length} vídeos da pasta esperando a vez`), h('p', { class: 'dim small' }, how), rows);
  return h('section', { class: 'spaced' }, h('h2', {}, v.length === 1 ? 'Um vídeo novo na pasta da banda' : `${v.length} vídeos novos na pasta da banda`), v.some((f) => f.alone) && h('p', { class: 'dim small' }, how), rows);
};
export const cover = (s, big) => (s.cover ? h('img', { class: big ? 'cover big' : 'cover', src: `/api/songs/${s.id}/cover`, alt: '', loading: 'lazy' }) : h('span', { class: big ? 'cover big none' : 'cover none', 'aria-hidden': 'true' }, s.title[0].toUpperCase()));
