// Utilidades de tela. Texto sempre entra como texto, nunca como HTML.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k in el && !['list', 'form', 'type'].includes(k) && !k.startsWith('aria')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false && x !== ''));
  return el;
}
export const $ = (s, root = document) => root.querySelector(s);

let toastTimer, toastBox;
/** `undo`: função que desfaz o que acabou de acontecer; aparece como botão. */
export function toast(msg, bad, undo) {
  const t = (toastBox ||= $('#toast')), wide = document.fullscreenElement;
  ([...document.querySelectorAll('dialog[open]')].at(-1) || (wide && wide.tagName !== 'VIDEO' && wide) || document.body).append(t); // uma janela aberta ou a tela cheia cobrem o resto da página
  t.replaceChildren(msg, ...(undo ? [h('button', { type: 'button', class: 'sm', onclick: (e) => { e.stopPropagation(); t.className = ''; undo(); } }, 'Desfazer')] : []));
  t.onclick = () => { t.className = ''; };
  t.className = bad ? 'on bad' : 'on';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, undo ? 9000 : bad ? 7000 : 3000);
}

/** Banda aberta agora. Vai em todo pedido. */
export const band = { id: 0 };
const head = (json) => ({ ...(json && { 'content-type': 'application/json' }), ...(band.id && { 'x-band': String(band.id) }) });
export async function api(method, url, body) {
  let r;
  try { r = await fetch('/api' + url, { method, headers: head(method !== 'GET'), body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); } catch { throw new Error('Sem conexão com o Band Manager.'); }
  if (method === 'GET') document.body.classList.toggle('offline', r.headers.get('x-guardado') === '1');
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Algo deu errado.'), { status: r.status });
  return j;
}
export function sendFile(url, file, onProgress) {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api' + url);
    x.setRequestHeader('content-type', 'application/octet-stream');
    if (band.id) x.setRequestHeader('x-band', String(band.id));
    x.upload.onprogress = (e) => onProgress?.(e.loaded / e.total);
    onProgress?.cancel?.(() => x.abort());
    x.onabort = () => no(new Error('Envio cancelado.'));
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch { /* sem corpo */ } x.status < 300 ? ok(j) : no(new Error(j.error || 'O envio falhou.')); };
    x.onerror = () => no(new Error('A conexão caiu durante o envio.'));
    x.send(file);
  });
}
/** Executa uma ação de botão/formulário: trava enquanto roda e mostra o erro. */
export const act = (fn) => async (e) => {
  e?.preventDefault?.();
  const b = e?.submitter || (e?.currentTarget?.tagName === 'BUTTON' ? e.currentTarget : null), had = b && document.activeElement === b;
  if (b) b.disabled = true;
  $('#toast.bad')?.classList.remove('on'); // o erro anterior já não vale
  try { await fn(e); } catch (err) { toast(err.message, true); } finally { if (b) b.disabled = false; if (had && b.isConnected && (document.activeElement || document.body) === document.body) b.focus({ preventScroll: true }); } // quem usa o teclado continua onde estava
};
/** Um texto pronto para mandar ao grupo da banda. */
export const shareText = (title, text, note) => dialog(title, () => {
  const box = h('textarea', { value: text, rows: 14, 'aria-label': 'Texto' });
  return h('div', { class: 'stack' }, note && h('p', { class: 'dim small' }, note), box, h('div', { class: 'row' },
    h('button', { class: 'primary', type: 'button', onclick: act(async () => { await navigator.clipboard.writeText(box.value); toast('Texto copiado.'); }) }, 'Copiar'),
    navigator.share && matchMedia('(hover: none)').matches && h('button', { type: 'button', onclick: () => navigator.share({ text: box.value }).catch(() => {}) }, 'Enviar')));
});
export const values = (form) => Object.fromEntries([...new FormData(form)].filter(([, v]) => typeof v === 'string'));

/** `ask`: pergunta curta, que já tem o próprio botão de voltar. */
export function dialog(title, build, ask) {
  let touched = false; // escreveu algo e ainda não salvou
  const d = h('dialog', { oninput: (e) => { if (e.target.form && e.target.type !== 'search') touched = true; }, onreset: () => { touched = false; }, 'aria-label': title, onclose: () => { d.querySelectorAll('video,audio').forEach((v) => v.pause()); if (d.contains($('#toast'))) document.body.append($('#toast')); d.remove(); } });
  // d.guard: pergunta antes de fechar, quando há algo no meio
  let asking = false;
  const leave = async () => { if (asking) return; asking = true; try { if (d.guard && !await d.guard()) return; if (touched && !(await confirmBox('Sair sem salvar?', 'O que você escreveu aqui será perdido.', 'Sair sem salvar', 'Continuar escrevendo'))) return; d.close(); } finally { asking = false; } };
  d.addEventListener('cancel', (e) => { if (e.target === d) { e.preventDefault(); leave(); } });
  // O Chrome fecha à força no segundo Esc; nesse caso a tecla nem chega ao navegador.
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (touched || d.guard)) { e.preventDefault(); leave(); } });
  d.append(h('div', { class: 'in' }, h('div', { class: 'row' }, h('h2', { style: { marginRight: 'auto' } }, title), !ask && h('button', { class: 'quiet sm', type: 'button', onclick: leave }, 'Fechar')), build(() => d.close())));
  document.body.append(d);
  d.showModal();
  // Com teclado de verdade, já começa no primeiro campo; no celular isso abriria o teclado por cima.
  if (ask) d.querySelector('.in button:last-child')?.focus(); else if (matchMedia('(hover: hover)').matches) d.querySelector('form :is(input:not([type=file], [type=radio], [type=checkbox], [type=range]), textarea)')?.focus();
  return d;
}
export function confirmBox(title, text, yes, no = 'Cancelar') {
  return new Promise((ok) => {
    let answer = false;
    const d = dialog(title, (close) => [h('p', {}, text), h('div', { class: 'row' }, h('button', { class: 'danger', onclick: () => { answer = true; close(); } }, yes), h('button', { onclick: close }, no))], true);
    d.addEventListener('close', () => ok(answer));
  });
}
export const field = (label, input, hint) => h('label', {}, label, input, hint && h('span', { class: 'dim small' }, hint));
export const input = (name, props) => h('input', { name, ...props });
export const select = (name, options, value) => h('select', { name }, options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o[0].toUpperCase() + o.slice(1)]; return h('option', { value: v, selected: v === value }, t); }));

export const br = (d) => d.split('-').reverse().join('/');
/** AAAA-MM-DD no fuso de quem está usando. */
export const localDay = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
/** Nome do ensaio na tela. Sem nome próprio, a data é o que o distingue. */
export const rehName = (r) => (r.title === 'Ensaio' ? `Ensaio de ${br(r.date)}${r.hour ? `, ${r.hour}` : ''}` : r.title);
export const today = () => localDay(Date.now());
export function clock(s, dec = 0) {
  const f = 10 ** dec; s = Math.round(Math.max(0, s) * f) / f;
  const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = (s % 60).toFixed(dec).padStart(dec ? 3 + dec : 2, '0');
  return hh ? `${hh}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
export function parseClock(t) {
  const p = t.trim().replace(',', '.').split(':').map(Number);
  return !t.trim() || p.length > 3 || p.some((n, i) => !Number.isFinite(n) || n < 0 || (i && n >= 60)) ? NaN : p.reduce((a, n) => a * 60 + n, 0);
}
export const bytes = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(1).replace('.', ',')} GB` : `${Math.round(n / 1e6)} MB`);

export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
export const plain = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
/** Atalho de teclado que não deve valer agora: janela aberta, campo de texto, ou tecla que o próprio controle usa. */
export function busyKey(e) {
  const t = e.target, own = [' ', 'Enter'].includes(e.key), arrow = /^(Arrow|Page|Home|End)/.test(e.key);
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || t.isContentEditable) return true;
  if (t.tagName === 'INPUT') return !['range', 'checkbox', 'radio'].includes(t.type) || arrow || own;
  return ['TEXTAREA', 'SELECT'].includes(t.tagName) || (t.tagName === 'VIDEO' && (own || arrow)) || (['BUTTON', 'A', 'SUMMARY'].includes(t.tagName) && own);
}
export const reload = () => dispatchEvent(new Event('bm-reload'));
export const ext = (href, text, props) => h('a', { href, target: '_blank', rel: 'noopener', ...props }, text);
export const INST = { voz: 'Voz', guitarra: 'Guitarra', violao: 'Violão', baixo: 'Baixo', bateria: 'Bateria', percussao: 'Percussão', teclado: 'Teclado', sopro: 'Sopro', outro: 'Outro' };
export const KIND = { partitura: 'Partitura', tablatura: 'Tablatura', cifra: 'Cifra', letra: 'Letra', tutorial: 'Vídeo tutorial', audio: 'Áudio', outro: 'Outro' };
/** O quanto a pessoa já sabe a própria parte. */
export const LEVEL = ['Preciso estudar', 'Quase lá', 'Sei tocar'];
export const instSelect = (name, value, all = 'Toda a banda') => select(name, [['', all], ...Object.entries(INST)], value || '');
/** Vários instrumentos como botões de marcar. `picked(form)` devolve a lista. */
export const instChips = (value = []) => h('fieldset', { class: 'chips' }, h('legend', {}, 'O que você toca'), Object.entries(INST).map(([k, t]) => h('label', { class: 'chip' }, h('input', { type: 'checkbox', name: 'inst', value: k, checked: value.includes(k) }), h('span', {}, t))));
export const picked = (form) => new FormData(form).getAll('inst');

/* O que cada pessoa vê: os próprios instrumentos, outro instrumento ou tudo. */
const viewKey = () => `bm-ver-${band.id}`;
export function viewing(mine) { const v = localStorage.getItem(viewKey()); return v === 'tudo' ? [] : INST[v] ? [v] : mine; }
export function viewSwitch(mine, onchange) {
  const now = localStorage.getItem(viewKey()) || 'meu', label = mine.length ? `Minha parte (${mine.map((i) => INST[i].toLowerCase()).join(' e ')})` : 'Tudo';
  const s = h('select', { 'aria-label': 'Vendo como', class: 'mini', onchange: () => { localStorage.setItem(viewKey(), s.value); onchange(); } },
    h('option', { value: 'meu' }, label), mine.length > 0 && h('option', { value: 'tudo', selected: now === 'tudo' }, 'Tudo'), Object.entries(INST).filter(([k]) => k !== 'outro' && !(mine.length === 1 && mine[0] === k)).map(([k, t]) => h('option', { value: k, selected: now === k }, `Como ${t.toLowerCase()}`)));
  return h('label', { class: 'viewas' }, h('span', {}, 'Vendo'), s);
}
export const empty = (title, text, ...more) => h('div', { class: 'empty' }, title && h('h2', {}, title), text && h('p', {}, text), more);
/** Há quanto tempo, a partir de uma data UTC do banco. */
export function ago(utc) {
  const m = Math.round((Date.now() - Date.parse(`${utc.replace(' ', 'T').replace('Z', '')}Z`)) / 60000);
  return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : m < 43200 ? `há ${Math.round(m / 1440)} d` : br(utc.slice(0, 10));
}
