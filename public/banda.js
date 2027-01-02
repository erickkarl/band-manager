import { h, api, act, values, field, input, select, toast, confirmBox, dialog, reload, INST, instChips, picked, ext, br, localDay, bytes } from './ui.js';
import { chooseFolder } from './drive.js';
import { openBand } from './app.js';

const copyBox = (path, note, me, url = (me.url || location.origin) + path) => h('div', { class: 'stack tight' }, h('div', { class: 'row nowrap' }, h('input', { value: url, readOnly: true, 'aria-label': 'Link', onclick: (e) => e.target.select() }), h('button', { type: 'button', onclick: act(async () => { await navigator.clipboard.writeText(url); toast('Link copiado.'); }) }, 'Copiar'), navigator.share && matchMedia('(hover: none)').matches && h('button', { type: 'button', onclick: () => navigator.share({ url }).catch(() => {}) }, 'Enviar')), h('p', { class: 'small dim' }, note, /^https?:\/\/(localhost|127\.)/.test(url) && ' Este endereço só abre neste computador. Para usar de outros aparelhos, o Band Manager precisa de um endereço na internet.'));
export const newBand = () => dialog('Nova banda', (close) => h('form', { class: 'stack', onsubmit: act(async (e) => { const r = await api('POST', '/bands', { ...values(e.target), instruments: picked(e.target) }); openBand(r.id); close(); if (location.hash === '#/banda') reload(); else location.hash = '#/banda'; }) }, h('p', { class: 'dim' }, 'Cada banda tem as próprias pessoas, músicas, ensaios e pasta no Drive.'), field('Nome da banda', input('name', { required: true })), instChips(), h('div', {}, h('button', { class: 'primary' }, 'Criar banda'))));

export async function bandPage(main, _, query, me) {
  const admin = me.band.role === 'admin', [b, keys] = await Promise.all([api('GET', '/band'), me.user.owner ? api('GET', '/google') : null]);
  const back = query.get('drive');
  if (back) {
    history.replaceState(history.state, '', '#/banda');
    toast(back === 'ok' ? 'Google Drive conectado.' : back, back !== 'ok');
    if (back === 'ok' && !b.drive.ready) setTimeout(() => chooseFolder(reload), 300);
  }
  // Salvar um quadro não apaga o que a pessoa já escreveu em outro.
  const saved = (e) => { toast('Salvo.'); delete e.target.dataset.open; if (!main.querySelector('form[data-open]')) reload(); };
  main.addEventListener('input', (e) => { if (e.target.form) e.target.form.dataset.open = '1'; });
  const inviteBox = h('div', {}), openInvites = h('div', {});
  const drawInvites = async () => {
    const l = await api('GET', '/invites');
    openInvites.replaceChildren(l.length ? h('details', {}, h('summary', {}, `${l.length} convite${l.length > 1 ? 's' : ''} ainda sem resposta`), h('ul', { class: 'list' }, l.map((i) => h('li', { class: 'mat' }, h('span', { class: 'small num' }, `Vale até ${br(localDay(i.expires))}`), h('button', { class: 'sm quiet danger', onclick: act(async () => { await api('DELETE', `/invites/${i.id}`); inviteBox.replaceChildren(); toast('Convite cancelado. O link não funciona mais.'); await drawInvites(); }) }, 'Cancelar convite'))))) : '');
  };
  if (admin) drawInvites().catch(() => {});
  const invite = act(async () => { const { path } = await api('POST', '/invites'); inviteBox.replaceChildren(copyBox(path, 'Vale por 7 dias e para uma pessoa.', me)); await drawInvites(); });
  const editMember = (m) => dialog(m.name, (close) => {
    const link = h('div', {});
    return [h('form', { class: 'stack', onsubmit: act(async (e) => { await api('PATCH', `/members/${m.id}`, { ...values(e.target), instruments: picked(e.target) }); close(); reload(); }) }, instChips(m.instruments), field('Papel', select('role', [['membro', 'Integrante'], ['admin', 'Administra a banda']], m.role), 'Quem administra convida pessoas, escolhe a pasta do Drive e pode remover ensaios e músicas.'),
      h('div', { class: 'row' }, h('button', { class: 'primary' }, 'Salvar'), m.id !== me.user.id && me.user.owner && h('button', { type: 'button', onclick: act(async () => { const { path } = await api('POST', `/members/${m.id}/reset`); link.replaceChildren(copyBox(path, 'Vale por 1 dia. A pessoa cria uma senha nova.', me)); }) }, 'Link para trocar senha'),
        m.id !== me.user.id && h('button', { type: 'button', class: 'quiet danger', onclick: act(async () => { if (await confirmBox('Remover da banda', `${m.name} perde o acesso a esta banda agora. As observações dessa pessoa continuam.`, 'Remover')) { await api('DELETE', `/members/${m.id}`); close(); reload(); } }) }, 'Remover da banda'))), link];
  });
  main.append(h('div', { class: 'head' }, h('h1', {}, b.name), me.user.owner && h('button', { onclick: newBand }, 'Nova banda'), h('button', { onclick: act(async () => { await api('POST', '/logout'); location.hash = '#/'; reload(); }) }, 'Sair')),
    h('div', { class: 'cols' },
      h('div', { class: 'stack' },
        driveBox(b, keys, admin),
        h('section', { class: 'stack tight' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Integrantes'), admin && h('button', { class: 'sm', onclick: invite }, 'Convidar')), inviteBox, openInvites,
          h('ul', { class: 'list' }, b.members.map((m) => h('li', { class: 'mat' }, h('div', {}, h('b', {}, m.name), h('p', { class: 'dim small' }, [m.instruments.map((i) => INST[i]).join(', ') || 'Sem instrumento', m.role === 'admin' && 'administra a banda'].filter(Boolean).join(' · '))), admin && h('button', { class: 'sm quiet', 'aria-label': `Editar ${m.name}`, onclick: () => editMember(m) }, 'Editar')))))),
      h('div', { class: 'stack' },
        h('form', { class: 'panel stack', onsubmit: act(async (e) => { await api('PATCH', '/me', values(e.target)); await api('PATCH', '/me/band', { instruments: picked(e.target) }); saved(e); }) }, h('h2', {}, 'Você nesta banda'), field('Nome', input('name', { value: me.user.name, required: true })), instChips(me.band.instruments), h('p', { class: 'dim small' }, 'As telas mostram primeiro o que serve para o seu instrumento.'), h('div', {}, h('button', {}, 'Salvar'))),
        admin && h('form', { class: 'panel stack', onsubmit: act(async (e) => { await api('PATCH', '/band', { ...values(e.target), auto_id: e.target.auto_id.checked, auto_add: e.target.auto_add.checked }); saved(e); }) }, h('h2', {}, 'Banda e detecção'), field('Nome da banda', input('name', { value: b.name, required: true })),
          h('label', { class: 'check' }, input('auto_add', { type: 'checkbox', checked: b.settings.auto_add }), h('span', {}, 'Adicionar sozinho os vídeos novos da pasta da banda')),
          h('label', { class: 'check' }, input('auto_id', { type: 'checkbox', checked: b.settings.auto_id }), h('span', {}, 'Reconhecer sozinho o nome das músicas')), !me.hears && h('p', { class: 'dim small' }, 'O reconhecimento não está instalado neste Band Manager.'),
          field('Sensibilidade', h('input', { name: 'sensitivity', type: 'range', min: 0, max: 1, step: 0.05, value: b.settings.sensitivity }), 'Aumente se faltarem músicas calmas. Diminua se conversas virarem música.'),
          h('div', { class: 'grid2' }, field('Duração mínima (s)', input('min_song', { type: 'number', min: 10, max: 600, value: b.settings.min_song })), field('Pausa dentro da música (s)', input('max_gap', { type: 'number', min: 1, max: 60, value: b.settings.max_gap }))), h('div', {}, h('button', {}, 'Salvar'))),
        h('details', { class: 'panel' }, h('summary', {}, 'Trocar minha senha'), h('form', { class: 'stack', onsubmit: act(async (e) => { await api('PATCH', '/me', values(e.target)); toast('Senha trocada. Entre de novo.'); reload(); }) }, h('input', { type: 'text', autocomplete: 'username', value: me.user.login, hidden: true, readOnly: true }), field('Senha atual', input('pass', { type: 'password', required: true, autocomplete: 'current-password' })), field('Senha nova', input('newPass', { type: 'password', required: true, minLength: 8, autocomplete: 'new-password' }), '8 caracteres ou mais.'), h('div', {}, h('button', {}, 'Trocar senha')))), me.user.owner && serverBox())));
}

/** Só para quem instalou: o que está ligado, o que está rodando e quanto cabe. Carrega quando a pessoa abre. */
function serverBox() {
  const body = h('div', { class: 'stack tight' }, h('p', { class: 'dim' }, 'Carregando…'));
  const line = (name, ok, yes, no) => h('li', { class: 'mat' }, h('div', {}, h('b', {}, name), h('p', { class: 'dim small' }, ok ? yes : no)), h('span', { class: `tag ${ok ? 'ok' : 'warn'}` }, ok ? 'Ligado' : 'Desligado'));
  const draw = async () => {
    const s = await api('GET', '/status'), r = s.researcher, engine = { claude: 'Usa o Claude nas dúvidas.', local: 'Usa o modelo que roda no próprio servidor.' }[r.engine] || 'Trabalha só com fontes abertas, sem IA.';
    body.replaceChildren(
      h('p', {}, `${bytes(s.disk.free)} livres de ${bytes(s.disk.total)}.`, s.disk.keep > 0 && ` Abaixo de ${bytes(s.disk.keep)}, saem as cópias de vídeo que já estão inteiras no Drive.`),
      h('ul', { class: 'list' },
        line('Cortes pelo som', s.cuts, 'Separa música de conversa e afinação.', 'Os cortes são sugeridos só pelo volume.'),
        line('Escuta', s.hears, s.writes ? 'Reconhece as músicas, separa instrumentos e rascunha tablaturas.' : 'Reconhece as músicas e separa instrumentos.', 'As músicas precisam ser nomeadas à mão.'),
        line('Pesquisador', r.alive, [engine, r.lyrics ? 'Base de letras pronta.' : 'Sem a base de letras.', r.waiting > 0 && `${r.waiting} pedido${r.waiting > 1 ? 's' : ''} na fila.`, r.note].filter(Boolean).join(' '), r.waiting ? `Parado, com ${r.waiting} pedido${r.waiting > 1 ? 's' : ''} esperando.` : 'Não está rodando.')),
      h('p', {}, s.running.length ? `Agora: ${s.running.map((j) => `${j.step || 'começando'} (${Math.round(j.progress * 100)}%)`).join(' · ')}.` : 'Nada rodando agora.', s.queued > 0 && ` Na fila: ${s.queued}.`),
      s.errors.length ? h('div', { class: 'notice bad' }, h('div', {}, h('b', {}, 'Falhas recentes. '), s.errors.map((e) => `${e.error}${e.n > 1 ? ` (${e.n} vezes)` : ''}`).join(' '))) : '',
      h('div', {}, h('button', { type: 'button', class: 'sm', onclick: act(draw) }, 'Atualizar')));
  };
  return h('details', { class: 'panel', ontoggle: (e) => { if (e.target.open) draw().catch((x) => body.replaceChildren(h('p', {}, x.message))); } }, h('summary', {}, 'Servidor'), body);
}

function driveBox(b, k, admin) {
  const d = b.drive, connect = act(async () => { location.href = (await api('POST', '/drive/connect')).url; });
  const form = k && h('form', { class: 'stack', onsubmit: act(async (e) => { await api('PATCH', '/google', values(e.target)); toast('Chaves salvas.'); reload(); }) },
    h('ol', { class: 'steps' }, h('li', {}, 'No ', ext('https://console.cloud.google.com/projectcreate', 'Google Cloud'), ', crie um projeto e ative a ', ext('https://console.cloud.google.com/apis/library/drive.googleapis.com', 'API do Google Drive'), '.'), h('li', {}, 'Configure a tela de consentimento como “Externo”. Em Branding, use ', h('code', {}, new URL(k.redirect).origin), ' como página inicial e ', h('code', {}, `${new URL(k.redirect).origin}/privacidade.html`), ' como política de privacidade. Depois, em Público-alvo, publique o app: no modo de teste, o Google derruba a conexão a cada 7 dias.'), h('li', {}, 'Em Credenciais, crie um ID do cliente OAuth do tipo “Aplicativo da Web” com este URI de redirecionamento: ', h('code', {}, k.redirect)), h('li', {}, 'Cole aqui o ID e a chave secreta. Vale para todas as bandas.')),
    field('ID do cliente', input('google_id', { value: k.client, required: true, autocomplete: 'off' })), field('Chave secreta', input('google_secret', { type: 'password', required: true, autocomplete: 'off' })), h('div', {}, h('button', { class: k.configured ? '' : 'primary' }, 'Salvar chaves')));
  const now = !d.configured ? 0 : !d.connected ? 1 : !d.ready ? 2 : 3;
  const steps = h('ol', { class: 'wizard' }, ['Chave do Google', 'Conectar a conta', 'Escolher a pasta'].map((t, i) => h('li', { class: i < now ? 'did' : i === now ? 'now' : '', 'aria-current': i === now ? 'step' : null }, t)));
  const perm = h('p', { class: 'dim small' }, 'O Google vai pedir acesso ao Drive inteiro, porque só assim o app abre vídeos que você já tem. O Band Manager só altera arquivos que ele mesmo criou e nunca apaga nada do Drive.');
  const body = now === 3 ? [
    h('div', { class: 'where' }, h('span', { class: 'small dim' }, 'Tudo desta banda fica em'), h('b', {}, d.path), ext(d.link, 'Abrir no Drive', { class: 'btn sm' })),
    h('pre', { class: 'tree' }, `Músicas / <nome da música> /\n   Vídeos · Partituras · Tablaturas · Cifras e letras\n   Tutoriais · Áudios · Ficha da música\nEnsaios / <data do ensaio> /\n   vídeo completo e atalhos para os cortes`),
    b.failed.length > 0 && h('div', { class: 'notice bad' }, h('div', {}, h('b', {}, 'Alguns envios falharam. '), b.failed[0]), admin && h('button', { class: 'sm', onclick: act(async () => { const r = await api('POST', '/drive/check'); toast(`Pasta encontrada: ${r.path}. Os envios vão tentar de novo.`); reload(); }) }, 'Conferir e tentar de novo')),
    admin && h('p', { class: 'dim small' }, `Conta conectada: ${d.account}.`),
    admin && h('div', { class: 'row' }, h('button', { class: 'sm', onclick: () => chooseFolder(reload, d) }, 'Trocar a pasta'), h('button', { class: 'sm quiet', onclick: act(async () => { if (await confirmBox('Desconectar o Drive', 'Os arquivos continuam no Drive. Até conectar de novo, a banda não consegue adicionar ensaios nem músicas.', 'Desconectar')) { await api('POST', '/drive/disconnect'); reload(); } }) }, 'Desconectar')),
  ] : !admin ? h('p', {}, 'Quem administra a banda ainda precisa conectar o Google Drive.') : [steps,
    now === 0 && (form || h('p', {}, 'Quem instalou o Band Manager precisa salvar primeiro a chave do Google.')),
    now === 1 && [h('p', {}, 'Entre com a conta Google onde a banda guarda os vídeos.'), perm, h('div', {}, h('button', { class: 'primary', onclick: connect }, 'Conectar Google Drive'))],
    now === 2 && [h('p', {}, `Conta conectada: ${d.account}. Agora diga onde ficam os vídeos da banda.`), h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => chooseFolder(reload) }, 'Escolher a pasta'), h('button', { class: 'quiet', onclick: connect }, 'Usar outra conta'))]];
  return h('section', { class: 'panel stack' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Google Drive da banda'), h('span', { class: `tag ${now === 3 ? 'ok' : 'warn'}` }, now === 3 ? 'Pronto' : 'Obrigatório')), body, form && now > 0 && h('details', {}, h('summary', {}, 'Chave do Google'), form));
}
