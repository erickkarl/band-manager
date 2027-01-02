// A área "Tablatura" de cada instrumento na página da música: abrir a que a banda tem e, sem nenhuma, os jeitos de ter uma sem sair do app.
import { h, api, act, sendFile, field, input, select, dialog, toast, reload, ext, INST, instSelect } from './ui.js';

/** Arquivos que o app abre tocando, com cursor e faixas. */
export const PLAYS = /^(gp|gp[345x]|gpx|musicxml|mxl|xml|capx?|alphatex)$/;
export const isTab = (m) => Boolean(m.file && PLAYS.test(m.ext));
const DRAFT = 'Rascunho automático', BASE = 'Base gerada', HEARD_TAKE = 'Tirada do ensaio', open = (id) => { location.href = `/partitura.html?m=${id}`; };
const WRITTEN = ['guitarra', 'violao', 'baixo', 'bateria', 'outro', ''], HEARD = ['guitarra', 'violao', 'baixo', 'bateria', 'teclado', ''];
const SEARCH = { guitarra: 'guitar', violao: 'acoustic guitar', baixo: 'bass', bateria: 'drums', percussao: 'percussion', teclado: 'piano', voz: 'vocal', sopro: 'sax' };
const TOUCH = { minHeight: '40px' }, FOLD = { padding: '8px 0', margin: 0 }; // alvos que o dedo acerta
const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;

/** O que a pessoa precisa saber antes de confiar nela. */
export const about = (m) => [m.source === BASE ? 'Base gerada pelos acordes. Não é a tablatura da gravação.' : m.source === HEARD_TAKE ? (m.verified ? 'Acordes ouvidos no ensaio e conferidos pela banda, com uma base simples. Abre junto com o vídeo.' : 'O app ouviu os acordes no ensaio da banda e montou uma base simples, com um ritmo padrão. Abre junto com o vídeo. Algum acorde pode estar errado: falta conferir.') : m.source === DRAFT ? (m.verified ? 'Escrita pelo áudio e conferida pela banda.' : 'Rascunho que o app escreveu ouvindo a gravação. Falta conferir.') : m.source === 'Colada pela banda' ? 'Colada em texto pela banda. O ritmo é estimado.' : m.source === 'Google Drive da banda' ? 'Veio da pasta da banda no Google Drive.' : m.source === 'Escrita no app' ? 'Escrita no app pela banda.' : 'Arquivo enviado pela banda.', !m.instrument && (m.source === BASE ? 'Tem violão, guitarra, baixo, teclado e bateria.' : 'Serve para a banda toda: escolha a sua faixa ao abrir.'), ![BASE, 'Colada pela banda'].includes(m.source) && !(m.source === HEARD_TAKE && /^O app ouviu os acordes/.test(m.note)) && m.note].filter(Boolean).join(' ');
/** A da pessoa antes da geral; o que alguém fez antes do que o app gerou; a mais nova primeiro. */
const order = (i) => (a, b) => { const w = (m) => (m.instrument === i ? 0 : 1) + (m.source === BASE ? 4 : m.source === HEARD_TAKE && m.auto && !m.verified ? 3.5 : m.auto && !m.verified ? 2 : 0); return w(a) - w(b) || b.id - a.id; };

/** `row(m)` desenha a linha comum de material, `edit(m)` abre a janela de editar; `add(kind)` abre "Adicionar material"; `folded`: muitos instrumentos na tela. */
export function tabArea(s, i, { row, edit, add, folded }) {
  const mine = s.materials.filter((m) => isTab(m) && (m.instrument === i || !m.instrument)).sort(order(i)), main = mine[0], rest = mine.slice(1).filter((m) => m.instrument === i), wide = mine.slice(1).filter((m) => m.instrument !== i);
  const parts = s.structure.filter((x) => x.acordes).length, chords = parts || s.chords;
  const facts = [s.bpm && `${s.bpm} BPM`, s.key && `tom ${s.key}`, s.time, parts ? `acordes de ${many(parts, 'parte', 'partes')}` : s.chords && 'cifra'].filter(Boolean), lacks = [!s.bpm && 'o BPM', !chords && 'os acordes'].filter(Boolean);
  const list = h('div', { class: 'stack tight' }, h('ul', { class: 'mats' }, ways(s, i, { add, chords })), search(s, i));
  return h('div', { class: 'stack tight' }, h('h3', {}, 'Tablatura'),
    main && h('div', { class: 'gate', style: { margin: 0, padding: '18px 20px', gap: '14px 20px' } }, h('div', { style: { flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' } }, h('h3', {}, main.title), h('p', { class: 'small', style: { color: 'var(--desk-dim)', marginTop: '4px' } }, about(main))), h('a', { class: 'btn primary', href: `/partitura.html?m=${main.id}`, style: { minHeight: '50px', fontSize: '1.1rem' }, 'aria-label': `Abrir e tocar ${main.title}` }, 'Abrir e tocar')),
    main && h('div', { class: 'row', style: { gap: '4px' } }, h('a', { class: 'btn sm quiet', style: TOUCH, href: `/editor.html?m=${main.id}` }, 'Corrigir as notas'), ext(`/api/materials/${main.id}`, 'Baixar', { class: 'btn sm quiet', style: TOUCH }), h('button', { class: 'sm quiet', type: 'button', style: TOUCH, 'aria-label': `Editar ${main.title}`, onclick: () => edit(main) }, 'Editar')),
    main?.job?.status === 'erro' && h('p', { class: 'small bad' }, `Não foi para o Drive: ${main.job.error}`),
    rest.length > 0 && h('ul', { class: 'mats' }, rest.map(row)),
    wide.length > 0 && h('p', { class: 'small' }, h('span', { class: 'dim' }, 'Da banda toda: '), wide.map((m, n) => [n > 0 && ', ', h('a', { href: `/partitura.html?m=${m.id}` }, m.title)])),
    !main && h('p', {}, `Ainda não há tablatura ${INST[i] ? `de ${INST[i].toLowerCase()}` : ''} nesta música. Escolha um caminho:`),
    (facts.length > 0 || lacks.length > 0) && h('p', { class: 'small dim' }, [facts.length && `O app já sabe: ${facts.join(', ')}.`, lacks.length && `${chords ? 'Falta' : 'Faltam'} ${lacks.join(' e ')}.`].filter(Boolean).join(' ')),
    main || folded ? h('details', {}, h('summary', { style: FOLD }, main ? 'Ter outra tablatura' : 'Ver os caminhos'), list) : list);
}

function ways(s, i, { add, chords }) {
  const way = (name, text, act) => h('li', {}, h('div', { class: 'mat' }, h('div', {}, h('b', {}, name), h('p', { class: 'small dim' }, text)), act)), go = (text, onclick, label) => h('button', { type: 'button', class: 'sm', style: TOUCH, 'aria-label': label, onclick }, text);
  const audio = s.materials.filter((m) => m.file && m.kind === 'audio'), heard = audio.find((m) => m.stems.some((x) => x !== 'voz')), working = audio.find((m) => m.job && m.job.status !== 'erro' && ['analisar', 'escrever'].includes(m.job.type)), drafted = s.materials.some((m) => m.source === DRAFT);
  const analyze = (m, text) => h('button', { type: 'button', class: 'sm', style: TOUCH, onclick: act(async () => { await api('POST', `/materials/${m.id}/analyze`, { write: true }); reload(); }) }, text);
  return [
    way('Enviar um arquivo', ['Guitar Pro ou MusicXML: abre tocando, com todas as faixas.', s.folder && [' Também entra sozinho se você puser na pasta “Tablaturas” da música, no ', ext(s.folder, 'Google Drive'), '.']], go('Enviar', () => upload(s, i), 'Enviar um arquivo de tablatura')),
    WRITTEN.includes(i) && way('Colar tablatura em texto', 'Aquela com uma linha para cada corda ou peça da bateria. O app lê e deixa tocando; o ritmo é estimado.', go('Colar', () => paste(s, i), 'Colar tablatura em texto')),
    way('Montar uma base pelos acordes', chords ? 'O app gera uma base simples, no BPM da música, para tocar junto. Não é a tablatura da gravação.' : 'Precisa dos acordes. Escreva a cifra nesta página ou deixe a pesquisa achar.', chords && go('Montar', () => base(s, i), 'Montar uma base pelos acordes')),
    HEARD.includes(i) && !drafted && way('Escrever pelo áudio', working ? `${working.job.step || (working.job.type === 'escrever' ? 'Na fila para escrever as tablaturas' : 'Na fila para analisar o áudio')}…` : !s.writes ? 'O app ouve a gravação e escreve um rascunho. Essa parte não está instalada neste Band Manager.' : heard ? 'O app ouve a gravação enviada e escreve um rascunho, que alguém precisa conferir.' : audio.length ? 'Primeiro o app analisa a gravação enviada e separa os instrumentos. Depois escreve um rascunho.' : 'Envie a gravação original (mp3, m4a, wav ou flac). O app separa os instrumentos e depois escreve um rascunho.',
      !working && s.writes && (heard ? analyze(heard, 'Escrever') : audio.length ? analyze(audio[0], 'Analisar') : go('Enviar áudio', () => add('audio')))),
    way('Escrever do zero', 'No editor do app, nota por nota, ouvindo na hora.', h('a', { class: 'btn sm', style: TOUCH, href: `/editor.html?s=${s.id}${i ? `&i=${i}` : ''}`, 'aria-label': 'Escrever do zero no editor' }, 'Abrir')),
  ].filter(Boolean);
}
/** Pesquisa fora do app, recolhida: aqui dentro é onde a música é tocada. */
function search(s, i) {
  const q = `${s.title} ${s.artist}`.trim(), enc = encodeURIComponent;
  return h('details', { class: 'small' }, h('summary', { style: FOLD }, 'Procurar na internet'), h('div', { class: 'stack tight' }, h('p', { class: 'dim' }, 'O app não copia tablaturas de outros sites. O arquivo que você baixar de um deles pode ser enviado aqui, em “Enviar um arquivo”.'),
    h('p', { class: 'row', style: { gap: '18px', minHeight: '40px' } }, i !== 'voz' && ext(`https://www.songsterr.com/?pattern=${enc(q)}`, 'Songsterr'), i !== 'bateria' && ext(`https://www.cifraclub.com.br/?q=${enc(q)}`, 'Cifra Club'), ext(`https://musescore.com/sheetmusic?text=${enc(`${q} ${SEARCH[i] || ''}`.trim())}`, 'MuseScore'), ext(`https://www.youtube.com/results?search_query=${enc(`${q} ${INST[i] ? `aula ${INST[i].toLowerCase()}` : 'tutorial'}`)}`, 'YouTube'))));
}

/* ---------- enviar arquivo ---------- */
function upload(s, i) {
  dialog('Enviar tablatura', (close) => {
    const file = h('input', { type: 'file', required: true }), bar = h('i', {}), prog = h('div', { class: 'bar', hidden: true }, bar), who = instSelect('instrument', i);
    return h('form', { class: 'stack', onsubmit: act(async () => {
      const f = file.files[0], e = (f.name.split('.').pop() || '').toLowerCase();
      if (/^(mscz|mscx)$/.test(e)) throw new Error('O MuseScore guarda em um formato só dele. Lá, use Arquivo, Exportar, MusicXML e envie o arquivo exportado.');
      if (!PLAYS.test(e)) throw new Error('Este arquivo não abre tocando. Envie Guitar Pro ou MusicXML; para PDF ou imagem, use “Adicionar material”.');
      prog.hidden = false;
      try { const r = await sendFile(`/songs/${s.id}/files?${new URLSearchParams({ kind: /^(gp|capx?|alphatex)/.test(e) ? 'tablatura' : 'partitura', instrument: who.value, name: f.name })}`, f, (p) => { bar.style.width = `${p * 100}%`; }); close(); open(r.id); } finally { prog.hidden = true; }
    }) }, field('Arquivo', file, 'Guitar Pro (.gp, .gp3, .gp4, .gp5, .gpx) ou MusicXML (.musicxml, .mxl, .xml).'), field('Para quem é', who, 'Se o arquivo tem todos os instrumentos, escolha “Toda a banda”.'), prog, h('div', {}, h('button', { class: 'primary' }, 'Enviar e abrir')));
  });
}

/* ---------- colar texto ---------- */
const EXAMPLE = 'e|-----------------|\nB|-----------------|\nG|-----------------|\nD|-----2---2-------|\nA|---2---2---2-----|\nE|-0-----------0---|';
function paste(s, i) {
  let read = null, lib = null, timer;
  const load = import('./tab-texto.js').then((m) => { lib = m; look(); }, () => { said.replaceChildren(h('p', { class: 'bad' }, 'Não consegui carregar o leitor de tablatura. Confira a conexão e abra esta janela de novo.')); });
  const said = h('div', { class: 'stack tight', role: 'status', 'aria-live': 'polite' }), save = h('button', { class: 'primary', disabled: true }, 'Salvar e abrir');
  const area = h('textarea', { class: 'mono', spellcheck: false, autocapitalize: 'none', placeholder: EXAMPLE, style: { minHeight: '34vh' }, 'aria-label': 'Tablatura em texto', oninput: () => { clearTimeout(timer); timer = setTimeout(look, 250); } });
  const bpm = input('bpm', { value: s.bpm, inputMode: 'decimal', placeholder: '120' }), time = input('time', { value: (s.time || '').split(/,| e /)[0], placeholder: '4/4' }), rhythm = select('rhythm', [['auto', 'Pela distância entre as notas'], ['igual', 'Todas do mesmo tamanho'], ['8', 'No máximo colcheias'], ['16', 'No máximo semicolcheias']], 'auto'), who = instSelect('instrument', i);
  function look() {
    if (!lib) return;
    read = area.value.trim() ? lib.lerTab(area.value) : null;
    save.disabled = !read?.ok;
    if (!read) return said.replaceChildren(h('p', { class: 'dim small' }, 'Cole a tablatura para ver o que o app entendeu.'));
    if (!read.ok) return said.replaceChildren(h('p', { class: 'bad' }, read.erro || 'Não entendi esta tablatura.'));
    const drums = ['bateria', 'percussao'].includes(who.value), few = read.afinacao?.length, four = few === 4 && read.afinacao.join('') === 'GDAE';
    if ((read.tipo === 'bateria') !== drums) who.value = read.tipo === 'bateria' ? 'bateria' : few < 6 ? 'baixo' : 'guitarra'; // bateria colada na página da guitarra
    const names = read.partes.map((p) => p.nome || p).filter((x) => typeof x === 'string' && x);
    said.replaceChildren(h('p', {}, h('b', {}, `Entendi ${many(read.compassos, 'compasso', 'compassos')}`), read.afinacao?.length ? `, ${read.afinacao.length} cordas (${[...read.afinacao].reverse().join(' ')}, da grave para a aguda).` : '.', names.length > 0 && ` Partes: ${names.slice(0, 12).join(', ')}.`), ...(read.avisos?.length ? [h('ul', { class: 'small', style: { margin: 0, paddingLeft: '20px' } }, [four && ['guitarra', 'violao'].includes(who.value) && 'São 4 cordas (E A D G). Se for de baixo, troque o instrumento abaixo: o som fica uma oitava mais grave.', ...read.avisos.slice(0, 12)].filter(Boolean).map((a) => h('li', {}, a)))] : []));
  }
  who.addEventListener('change', look);
  dialog('Colar tablatura em texto', (close) => h('form', { class: 'stack', onsubmit: act(async () => {
    await load; clearTimeout(timer); look(); // o que está na tela, não o de um instante atrás
    if (!read?.ok) throw new Error(read?.erro || 'Cole a tablatura primeiro.');
    const tex = lib.paraTex(read, { titulo: s.title, bpm: Number(String(bpm.value).replace(',', '.')) || read.bpm || 0, compasso: time.value.trim() || read.compasso || '', instrumento: who.value, ritmo: rhythm.value });
    const r = await api('POST', `/songs/${s.id}/tab`, { tex, origin: 'texto', instrument: who.value, title: `${s.title}${INST[who.value] ? ` (${INST[who.value].toLowerCase()})` : ''}`, note: 'O ritmo foi estimado pelo texto: confira ouvindo.' });
    close(); open(r.id);
  }) }, h('p', { class: 'dim small' }, 'Uma linha para cada corda, com os números das casas, ou para cada peça da bateria. Pode colar a página toda: o que não for tablatura fica de fora.'), area, said,
    h('div', { class: 'grid2' }, field('Instrumento', who), field('Ritmo', rhythm), field('BPM', bpm), field('Compasso', time)), h('div', {}, save)));
  look();
}

/* ---------- base pelos acordes ---------- */
async function base(s, i) {
  let lib; try { lib = await import('./tab-base.js'); } catch { return toast('Não consegui carregar. Confira a conexão e tente de novo.', true); }
  const { montarBase, ESTILOS } = lib, WHO = Object.keys(ESTILOS).map((k) => [k, k === 'banda' ? 'Banda toda' : INST[k]]);
  const who = select('who', WHO, ESTILOS[i] ? i : 'banda'), style = h('select', {}), bpm = input('bpm', { value: s.bpm, inputMode: 'decimal', placeholder: '90' }), time = input('time', { value: s.time, placeholder: '4/4' }), said = h('div', { class: 'stack tight', role: 'status', 'aria-live': 'polite' }), save = h('button', { class: 'primary' }, 'Montar e abrir');
  let made = null;
  const styles = () => style.replaceChildren(...ESTILOS[who.value].map(([k, t]) => h('option', { value: k }, t)));
  const draw = () => {
    made = montarBase({ titulo: s.title, bpm: bpm.value, tom: s.key, compasso: time.value, estrutura: s.structure, cifra: s.chords, afinacao: s.tuning, duracao: s.duration }, { instrumento: who.value, estilo: style.value });
    save.disabled = !made;
    said.replaceChildren(made ? h('p', {}, h('b', {}, `${many(made.compassos, 'compasso', 'compassos')}`), s.key && `, tom ${s.key}`, '.') : h('p', { class: 'bad' }, 'Não achei acordes que dê para usar nesta música. Confira a cifra.'), ...(made ? [h('ul', { class: 'small', style: { margin: 0, paddingLeft: '20px' } }, made.avisos.map((a) => h('li', {}, a)))] : []));
  };
  who.addEventListener('change', () => { styles(); draw(); }); for (const x of [style, bpm, time]) x.addEventListener('input', draw);
  styles(); draw();
  dialog('Montar uma base pelos acordes', (close) => h('form', { class: 'stack', onsubmit: act(async () => {
    draw(); if (!made) throw new Error('Não achei acordes que dê para usar nesta música.');
    const k = who.value, r = await api('POST', `/songs/${s.id}/tab`, { tex: made.tex, origin: 'base', instrument: k === 'banda' ? '' : k, title: `Base ${k === 'banda' ? 'da banda toda' : `de ${INST[k].toLowerCase()}`} (${style.selectedOptions[0].text.toLowerCase()})`, note: made.avisos.join(' ').slice(0, 300) });
    close(); open(r.id);
  }) }, h('div', { class: 'grid2' }, field('Para', who), field('Jeito de tocar', style), field('BPM', bpm), field('Compasso', time)), said, h('div', {}, save)));
}
