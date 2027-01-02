import { h, $, api, act, values, field, input, instChips, picked, band as current, toast, empty } from './ui.js';
import { home } from './inicio.js';
import { rehearsals, rehearsal } from './ensaios.js';
import { folder, compare } from './pastas.js';
import { take, wholeRehearsal } from './take.js';
import { songs, songPage } from './repertorio.js';
import { play } from './tocar.js';
import { shows, show, stage } from './shows.js';
import { bandPage, newBand } from './banda.js';
import { tools } from './ferramentas.js';

let cleanup = null, turn = 0;
const saved = () => Number(localStorage.getItem('bm-banda')) || 0;
export const openBand = (id) => { localStorage.setItem('bm-banda', id); current.id = id; };

const auth = (...kids) => { $('#app').replaceChildren(h('div', { class: 'auth' }, kids)); $('#app input')?.focus(); };
const account = (isNew) => [
  isNew && field('Seu nome', input('name', { required: true, autocomplete: 'name' })),
  field('Usuário', input('login', { required: true, autocomplete: 'username', autocapitalize: 'none', spellcheck: false }), isNew && 'Letras, números, ponto, hífen ou _.'),
  field('Senha', input('pass', { type: 'password', required: true, minLength: isNew ? 8 : 0, autocomplete: isNew ? 'new-password' : 'current-password' }), isNew && '8 caracteres ou mais.'),
  isNew && instChips(),
];
const enter = (url) => act(async (e) => {
  const r = await api('POST', url, { ...values(e.target), instruments: picked(e.target) });
  if (r.band) openBand(r.band);
  if (location.hash.startsWith('#/convite')) location.hash = '#/'; else await route();
});

const pages = [
  [/^\/$/, home, 'inicio'], [/^\/ensaios$/, rehearsals, 'ensaios'], [/^\/ensaios\/musica\/(\d+)$/, folder, 'ensaios'], [/^\/comparar\/(\d+\/\d+)$/, compare, 'ensaios'], [/^\/ensaio\/(\d+)$/, rehearsal, 'ensaios'], [/^\/ensaio\/(\d+)\/assistir$/, wholeRehearsal, 'ensaios'], [/^\/take\/(\d+)$/, take, 'ensaios'],
  [/^\/repertorio$/, songs, 'repertorio'], [/^\/musica\/(\d+)$/, songPage, 'repertorio'], [/^\/musica\/(\d+)\/tocar$/, play, 'repertorio', true],
  [/^\/shows$/, shows, 'shows'], [/^\/show\/(\d+)$/, show, 'shows'], [/^\/show\/(\d+)\/palco$/, stage, 'shows', true], [/^\/banda$/, bandPage, 'banda'], [/^\/ferramentas$/, tools, 'inicio'],
];

async function invited(token, me) {
  const i = await api('GET', `/invite/${token}`).catch((e) => ({ error: e.message })), url = `/invite/${token}`;
  if (i.error) return auth(h('form', {}, h('h1', {}, 'Link inválido'), h('p', {}, i.error), h('a', { href: '#/' }, 'Ir para o início')));
  if (i.reset) return auth(h('form', { onsubmit: enter(url) }, h('h1', {}, 'Senha nova'), h('p', { class: 'dim' }, `Para o usuário ${i.reset}.`), field('Senha nova', input('pass', { type: 'password', required: true, minLength: 8, autocomplete: 'new-password' }), '8 caracteres ou mais.'), h('button', { class: 'primary' }, 'Salvar e entrar')));
  if (i.member) { openBand(i.band_id); location.hash = '#/'; return; }
  if (me.user) return auth(h('form', { onsubmit: enter(url) }, h('h1', {}, `Entre em ${i.band}`), h('p', { class: 'dim' }, `Você entra com a sua conta, ${me.user.name}.`), instChips(), h('button', { class: 'primary' }, 'Entrar na banda')));
  let old = false;
  const draw = () => auth(h('form', { onsubmit: old ? act(async (e) => { await api('POST', '/login', values(e.target)); await route(); }) : enter(url) }, h('h1', {}, `Entre em ${i.band}`), account(!old), h('button', { class: 'primary' }, old ? 'Entrar' : 'Criar minha conta'), h('button', { type: 'button', class: 'quiet', onclick: () => { old = !old; draw(); } }, old ? 'Ainda não tenho conta' : 'Já tenho conta')));
  draw();
}

// Cada passo do histórico guarda a própria rolagem; atualizar a tela não pula para o topo.
history.scrollRestoration = 'manual';
const places = new Map();
let step = Date.now(), here = 0, settled = false, shown = '';
addEventListener('scroll', () => { if (settled) places.set(here, scrollY); }, { passive: true });
// Depois de um clique do mouse o foco não fica no botão, e o espaço volta a tocar o vídeo.
addEventListener('click', (e) => { const b = e.detail > 0 && e.target.closest?.('button, a, summary'); if (b && document.activeElement === b) b.blur(); });

async function route() {
  const mine = ++turn, keep = scrollY, same = location.hash === shown;
  settled = false;
  if (history.state?.n) here = history.state.n; else { here = ++step; history.replaceState({ n: here }, ''); }
  const back = same ? keep : places.get(here) || 0;
  shown = location.hash;
  cleanup?.(); cleanup = null;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  const [path, query] = (location.hash.slice(1) || '/').split('?'), params = new URLSearchParams(query);
  try {
    const me = await api('GET', '/me');
    if (mine !== turn) return;
    document.body.classList.remove('dark');
    if (params.get('banda')) openBand(Number(params.get('banda')));
    me.band = me.bands.find((b) => b.id === saved()) || me.bands[0];
    current.id = me.band?.id || 0;
    document.title = me.band?.name || 'Band Manager';
    if (me.setup === 'remoto') return auth(h('form', {}, h('h1', {}, 'Band Manager'), h('p', {}, 'Falta criar a primeira conta. Abra o Band Manager no computador onde ele está instalado.')));
    if (me.setup) return auth(h('form', { onsubmit: enter('/setup') }, h('h1', {}, 'Comece pela sua banda'), h('p', { class: 'dim' }, 'Esta primeira conta administra a banda e convida os outros integrantes.'), field('Nome da banda', input('band', { required: true })), account(true), h('button', { class: 'primary' }, 'Criar banda')));
    const inv = /^\/convite\/([\w-]+)$/.exec(path);
    if (inv) return await invited(inv[1], me);
    if (!me.user) return auth(h('form', { onsubmit: enter('/login') }, h('h1', {}, 'Band Manager'), account(false), h('button', { class: 'primary' }, 'Entrar'), h('p', { class: 'dim small' }, 'Esqueceu a senha? Peça um link novo a quem instalou o Band Manager.'), h('p', { class: 'small' }, h('a', { href: '/privacidade.html' }, 'Privacidade'))));
    if (!me.band) return auth(h('form', { onsubmit: (e) => e.preventDefault() }, h('h1', {}, `Oi, ${me.user.name}`), h('p', {}, me.user.owner ? 'Você ainda não tem nenhuma banda.' : 'Você não está em nenhuma banda. Abra o link de convite que receber.'), me.user.owner && h('button', { type: 'button', class: 'primary', onclick: () => newBand() }, 'Criar banda'), h('button', { type: 'button', onclick: act(async () => { await api('POST', '/logout'); await route(); }) }, 'Sair')));
    const found = pages.map(([re, ...x]) => [re.exec(path), ...x]).find(([m]) => m);
    if (!found) { location.hash = '#/'; return; }
    const [match, fn, tab, bare] = found, main = h('main', { class: bare ? 'bare' : '' });
    const link = (href, label, t) => h('a', { href, 'aria-current': t === tab ? 'page' : null }, label, t === 'inicio' && me.band.unread > 0 && h('b', { class: 'badge', 'aria-label': `${me.band.unread} observações novas` }, me.band.unread > 99 ? '99+' : me.band.unread));
    const name = me.bands.length > 1 ? h('select', { class: 'bands', 'aria-label': 'Banda', onchange: (e) => { openBand(Number(e.target.value)); if (location.hash === '#/') route(); else location.hash = '#/'; } }, me.bands.map((b) => h('option', { value: b.id, selected: b.id === me.band.id }, b.name))) : h('span', {}, me.band.name);
    const parts = [main];
    if (!bare) parts.unshift(h('header', { class: 'top' }, h('div', { class: 'brand' }, h('a', { href: '#/', 'aria-label': 'Início' }, h('img', { src: '/icon.svg', alt: '' })), name),
      h('nav', { 'aria-label': 'Principal' }, link('#/', 'Início', 'inicio'), link('#/ensaios', 'Ensaios', 'ensaios'), link('#/repertorio', 'Músicas', 'repertorio'), link('#/shows', 'Agenda', 'shows'), link('#/banda', 'Banda', 'banda'))));
    $('#app').replaceChildren(...parts);
    if (same) main.style.minHeight = `${keep + innerHeight}px`; else scrollTo(0, 0);
    const done = await fn(main, match[1], params, me);
    if (mine !== turn) return void done?.();
    cleanup = done;
    main.style.minHeight = '';
    if (back) scrollTo(0, back);
    settled = true;
  } catch (e) {
    if (mine !== turn) return;
    if (e.status === 401) { toast('Entre de novo para continuar.', true); return e.retried ? null : setTimeout(route, 400); }
    ($('main') || $('#app')).replaceChildren(empty('Não deu para abrir esta tela', e.message, h('div', { class: 'row' }, h('button', { onclick: route }, 'Tentar de novo'), h('a', { class: 'btn', href: '#/' }, 'Início'))));
  }
}
navigator.serviceWorker?.register('/sw.js').catch(() => {}); // só existe em endereço seguro (https ou este computador)
addEventListener('hashchange', route);
addEventListener('bm-reload', route);
route();
