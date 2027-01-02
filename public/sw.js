// Sem internet no palco: as telas, as músicas e as tablaturas já abertas neste aparelho continuam abrindo.
// Sempre tenta a rede primeiro. Vídeos, áudios e capas não são guardados.
const TELAS = 'bm-telas', DADOS = 'bm-dados', ESPERA = 3000;
const BASE = ['/', '/app.css', '/icon.svg', '/icon-180.png', '/app.webmanifest', ...['app', 'ui', 'inicio', 'ensaios', 'pastas', 'ferramentas', 'afinacao', 'tabs-da-musica', 'tab-texto', 'tab-base', 'drive', 'take', 'repertorio', 'cifra', 'folha', 'tocar', 'shows', 'banda'].map((n) => `/${n}.js`),
  ...['condensed-latin-600', 'condensed-latin-700', 'latin-400', 'latin-500', 'latin-600'].map((n) => `/fonts/barlow-${n}-normal.woff2`)];
const GUARDA = /^\/api\/(me|rehearsals|comments|ratings\/pending|folders(\/\w+)?|songs(\/\d+(\/comments)?)?|setlists(\/\d+)?)$/;
// O visualizador é grande: só fica guardado no aparelho de quem já o abriu. Das tablaturas, o arquivo e a ficha; áudio e PDF não.
const USO = /^\/(alphatab\/.+|(partitura|braco)[\w-]*\.(html|js|css))$/, FICHA = /^\/api\/materials\/\d+(\/info)?$/;
const leve = (r) => !/^(audio|video|image)\/|pdf/.test(r.headers.get('content-type') || '') && Number(r.headers.get('content-length') || 0) < 3e6;

addEventListener('install', (e) => e.waitUntil(caches.open(TELAS).then((c) => c.addAll(BASE.map((u) => new Request(u, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', (e) => e.waitUntil(clients.claim()));

/** Rede com prazo; se ela falhar ou demorar, vale a cópia. Uma recusa do servidor não é falta de rede. */
async function fresh(e, name, key, keep = () => true) {
  const store = await caches.open(name);
  let saved = null;
  const net = fetch(e.request).then(async (r) => {
    if (r.status === 401) await caches.delete(DADOS); else if (r.ok && r.status === 200 && keep(r)) saved = store.put(key, r.clone()).catch(() => {}); // guardar é por fora: sem espaço, a tela abre do mesmo jeito
    return r;
  });
  e.waitUntil(net.then(() => saved, () => {}));
  const slow = new Promise((ok) => { setTimeout(ok, ESPERA); }), old = async () => {
    const r = await store.match(key);
    if (!r) return null;
    const headers = new Headers(r.headers); headers.set('x-guardado', '1');
    return new Response(r.body, { status: 200, headers });
  };
  try { return await Promise.race([net, slow.then(old).then((r) => r || net)]); } catch (err) { const r = await old(); if (r) return r; throw err; }
}
addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  if (e.request.method !== 'GET') { if (u.pathname === '/api/logout') e.waitUntil(caches.delete(DADOS)); return; }
  if (u.pathname.startsWith('/api/')) { if (GUARDA.test(u.pathname)) e.respondWith(fresh(e, DADOS, `${u.pathname}?b=${e.request.headers.get('x-band') || 0}`)); else if (FICHA.test(u.pathname) && !e.request.destination && !e.request.headers.has('range')) e.respondWith(fresh(e, DADOS, u.pathname, leve)); return; }
  if (BASE.includes(u.pathname) || USO.test(u.pathname)) e.respondWith(fresh(e, TELAS, u.pathname));
});
