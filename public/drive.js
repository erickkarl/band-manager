// Navegar no Google Drive da banda: escolher um vídeo ou a pasta da banda.
import { h, api, act, clock, bytes, toast, dialog, confirmBox, field, input, values } from './ui.js';

/** `folders`: escolhe pasta. `root`: {id,name} de onde começa. `free`: pode sair da pasta da banda. */
export function driveBrowser({ folders, root, free }, onPick) {
  const start = root || { id: 'root', name: 'Meu Drive' };
  let trail = [start], turn = 0;
  const places = free ? [root, { id: 'root', name: 'Meu Drive' }, { id: 'shared', name: 'Compartilhados comigo' }, { id: 'drives', name: 'Drives compartilhados' }].filter(Boolean) : [];
  const crumbs = h('div', { class: 'row small' }), files = h('div', { class: 'files' }), spots = h('div', { class: 'tabs small' });
  const q = h('input', { type: 'search', placeholder: folders ? 'Buscar pasta pelo nome' : 'Buscar vídeo pelo nome', 'aria-label': 'Buscar no Drive', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); load(q.value.trim()); } } });
  const tellFolder = () => { const f = trail.at(-1); if (folders) onPick(['shared', 'drives'].includes(f.id) ? null : f); };
  async function load(search = '', page = '') {
    const mine = ++turn, here = trail.at(-1);
    if (!page) { onPick(null); if (!search) tellFolder(); files.replaceChildren(h('p', { class: 'pad' }, 'Abrindo…')); }
    spots.replaceChildren(...places.map((p) => h('button', { type: 'button', class: 'sm', 'aria-pressed': String(!search && trail[0].id === p.id), onclick: () => { q.value = ''; trail = [p]; load(); } }, p.name)));
    crumbs.replaceChildren(...(search ? [h('span', {}, `Busca: ${search}`), h('button', { type: 'button', class: 'sm', onclick: () => { q.value = ''; load(); } }, 'Voltar às pastas')]
      : trail.length > 1 || !places.length ? trail.flatMap((t, i) => [i > 0 && h('span', { class: 'dim' }, '/'), h('button', { type: 'button', class: 'sm quiet', disabled: i === trail.length - 1, onclick: () => { trail = trail.slice(0, i + 1); load(); } }, t.name)]).filter(Boolean) : []));
    try {
      const r = await api('GET', `/drive/list?${new URLSearchParams({ parent: here.id, q: search, page, videos: folders ? '0' : '1' })}`);
      if (mine !== turn) return;
      if (page) files.lastChild.remove(); else files.replaceChildren();
      files.append(...r.files.map((f) => h('button', { type: 'button', 'aria-pressed': 'false', onclick: (e) => {
        if (f.folder) { trail = [...(search ? [start] : trail), { id: f.id, name: f.name }]; q.value = ''; return load(); }
        files.querySelectorAll('[aria-pressed=true]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
        e.currentTarget.setAttribute('aria-pressed', 'true');
        onPick(f);
      } }, h('span', { class: 'nm' }, f.folder ? `${f.name} /` : f.name), h('span', { class: 'size dim small num' }, f.folder ? 'pasta' : [f.rehearsal && 'já adicionado', f.duration && clock(f.duration), bytes(f.size)].filter(Boolean).join(' · ')))));
      if (r.next) files.append(h('button', { type: 'button', onclick: () => load(search, r.next) }, 'Mostrar mais'));
      if (!files.children.length) files.append(h('p', { class: 'dim pad' }, folders ? 'Nenhuma pasta aqui dentro.' : 'Nenhum vídeo ou pasta aqui.'));
    } catch (e) { if (mine === turn) files.replaceChildren(h('p', { class: 'pad' }, e.message)); }
  }
  load();
  const el = h('div', { class: 'stack tight' }, places.length > 1 && spots, q, crumbs, files);
  el.enter = (f) => { trail = [...trail, f]; load(); };
  return el;
}

export function chooseFolder(done, now) {
  dialog('Pasta da banda no Google Drive', (close) => {
    let here = null;
    const where = h('b', {}), use = h('button', { class: 'primary', type: 'button' }, 'Usar esta pasta'), make = h('form', { class: 'row nowrap' }, input('name', { placeholder: 'Nome da pasta nova', required: true, 'aria-label': 'Nome da pasta nova' }), h('button', {}, 'Criar aqui'));
    const list = driveBrowser({ folders: true, free: true, root: now?.root ? { id: now.root, name: now.path.split(' / ').pop() } : null }, (f) => { here = f; where.textContent = f ? f.name : 'Abra uma pasta'; use.disabled = !f; make.hidden = !f; });
    make.addEventListener('submit', act(async (e) => { const f = await api('POST', '/drive/folder', { ...values(e.target), parent: here.id }); make.reset(); list.enter(f); toast('Pasta criada.'); }));
    use.addEventListener('click', act(async () => { if (here.id === 'root' && !(await confirmBox('Usar o Meu Drive inteiro?', 'As pastas “Músicas” e “Ensaios” seriam criadas soltas no Meu Drive, e toda a banda veria os vídeos de qualquer pasta. O melhor é criar uma pasta só da banda.', 'Usar mesmo assim', 'Escolher outra'))) return; const { path } = await api('POST', '/drive/root', { id: here.id }); close(); toast(`Pasta da banda: ${path}`); done(); }));
    return [h('p', { class: 'dim' }, 'O Band Manager cria duas pastas dentro da que você escolher: “Músicas” e “Ensaios”. O que já existe nela não é alterado.'), list, make, h('div', { class: 'row between' }, h('span', {}, 'Escolhida: ', where), use)];
  });
}
/** Aviso no lugar da ação enquanto a banda não tem um Drive pronto. */
export function driveGate(me) {
  if (me.band.drive.ready) return null;
  const admin = me.band.role === 'admin';
  return h('div', { class: 'gate' }, h('div', {}, h('h2', {}, me.band.drive.connected ? 'Falta escolher a pasta da banda' : 'Falta o Google Drive da banda'), h('p', {}, admin ? 'Os ensaios, os cortes e os materiais ficam no Drive da banda. Conecte uma vez para começar.' : 'Quem administra a banda precisa conectar o Google Drive para liberar os ensaios e as músicas.')), admin && h('a', { class: 'btn primary', href: '#/banda' }, me.band.drive.connected ? 'Escolher pasta' : 'Conectar o Drive'));
}
