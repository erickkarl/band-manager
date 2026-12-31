// Demonstração com dados e Google de mentira: node test/demo.js  ->  http://localhost:4388 (ana / senha-demo)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { makeWav, makeVideo } from './fixture.js';
import { fakeGoogle } from './fake-google.js';
import { makeGp } from './exemplo.js';

// `--real` usa a pesquisa e a escuta de verdade, com Google de mentira: porta 4390, banco à parte.
const REAL = process.argv.includes('--real'), PORT = Number(process.env.DEMO_PORT) || (REAL ? 4390 : 4388), O = `http://localhost:${PORT}`, here = import.meta.dirname, dir = path.join(os.tmpdir(), process.env.DEMO_PORT ? `bm-${PORT}` : REAL ? 'bm-real' : 'bm-demo'), queue = path.join(dir, 'fila');
fs.rmSync(path.join(dir, 'data'), { recursive: true, force: true }); fs.rmSync(queue, { recursive: true, force: true }); fs.mkdirSync(path.join(queue, 'pedidos'), { recursive: true }); fs.mkdirSync(path.join(queue, 'respostas'), { recursive: true });
const video = path.join(dir, 'ensaio.mp4'), wav = path.join(dir, 'a.wav');
if (!fs.existsSync(video)) { makeWav(wav); makeVideo(wav, video); }
const google = await fakeGoogle(video, process.env.DEMO_PORT ? PORT + 10 : REAL ? 4389 : 4387);
const env = { ...process.env, PORT, BM_DATA: path.join(dir, 'data'), BM_GOOGLE_API: google.base, BM_GOOGLE_TOKEN: google.base + '/token', BM_GOOGLE_AUTH: google.base + '/auth', BM_OUVIR: path.join(here, 'fake-ouvir.js'), BM_MUSICA: path.join(here, 'fake-musica.js'), BM_QUEUE: queue, BM_POLL: '500', BM_OEMBED: google.base + '/token' };
if (REAL) for (const k of ['BM_OUVIR', 'BM_MUSICA', 'BM_QUEUE', 'BM_OEMBED', 'BM_POLL']) if (process.env[k]) env[k] = process.env[k]; else delete env[k];
const proc = spawn(process.execPath, ['server/index.js'], { cwd: path.join(here, '..'), env, stdio: 'inherit' });
process.on('exit', () => proc.kill());
const guide = (instrument, tuning, difficulty, resumo, ...dicas) => ({ instrument, tuning, difficulty, resumo, dicas, fontes: ['https://example.com/aula'] });
setInterval(() => { for (const f of fs.readdirSync(path.join(queue, 'pedidos')).filter((x) => x.endsWith('.json'))) {
  const a = JSON.parse(fs.readFileSync(path.join(queue, 'pedidos', f), 'utf8'));
  if (fs.existsSync(path.join(queue, 'respostas', f)) || Date.now() - fs.statSync(path.join(queue, 'pedidos', f)).mtimeMs < 4000) continue;
  fs.writeFileSync(path.join(queue, 'respostas', f), JSON.stringify({ id: a.id, tipo: a.tipo, ...(a.tipo === 'identificar'
    ? { resultados: a.trechos.map((t) => ({ trecho: t.trecho, title: 'Farol', artist: 'Os Exemplos', song_id: null, confianca: 0.9, prova: 'O refrão bate com a letra publicada.', fonte: 'https://example.com/farol' })) }
    : { referencia: { key: 'Em', time: '4/4', tuning: 'E A D G B E' }, estrutura: [['Introdução', 0, 'Só guitarra, 4 compassos', 'Em C G D'], ['Verso 1', 10, '', 'Em C G D/F#'], ['Refrão', 26, 'Entra a segunda voz', 'C D G Em'], ['Solo', 90, 'Mesma harmonia do verso', 'Em C G D/F#']].map(([parte, inicio, nota, acordes]) => ({ parte, inicio, nota, acordes })),
      guias: [guide('guitarra', 'E A D G B E', 2, 'Arpejo em Em, C, G e D no verso, com palhetada alternada. No refrão a guitarra abre em acordes cheios.', 'Deixe as cordas soltas soarem no arpejo.', 'No refrão, troque para o captador da ponte.'), guide('voz', '', 3, 'O verso fica na região grave; o refrão sobe uma oitava.', 'Respire antes de "Liga a luz".'), guide('baixo', 'E A D G', 1, 'Tônica em colcheias junto com o bumbo.', 'Segure a nota no fim do refrão.'), guide('bateria', '', 2, 'Levada reta de 4/4, chimbal fechado no verso e aberto no refrão.', 'A virada de caixa marca a entrada do solo.')],
      materiais: [['tutorial', 'guitarra', 'Como tocar o arpejo'], ['tutorial', 'baixo', 'Aula de baixo'], ['tutorial', 'bateria', 'A levada passo a passo'], ['tutorial', 'voz', 'Técnica do refrão']].map(([kind, instrument, title]) => ({ kind, instrument, title, url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ&i=' + instrument })).concat([{ kind: 'partitura', instrument: 'bateria', title: 'Partitura de bateria', url: 'https://example.com/bateria' }, { kind: 'cifra', instrument: '', title: 'Cifra completa', url: 'https://example.com/cifra', verificado: false }, { kind: 'audio', instrument: '', title: 'Gravação oficial', url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' }]),
      fontes: [{ name: 'Example', url: 'https://example.com' }], duvidas: ['Há duas transcrições do solo com notas diferentes no compasso 3.'] }) }));
} }, 700);
let cookie = '', band = '1';
const api = async (method, url, body) => { const r = await fetch(`${O}/api${url}`, { method, redirect: 'manual', headers: { origin: O, cookie, 'x-band': band, ...(method === 'GET' ? {} : { 'content-type': body instanceof Buffer ? 'application/octet-stream' : 'application/json' }) }, body: method === 'GET' ? undefined : body instanceof Buffer ? body : JSON.stringify(body || {}) }); const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0]; const t = await r.text(); if (r.status >= 400) throw new Error(`${method} ${url} ${t}`); return /json/.test(r.headers.get('content-type')) ? JSON.parse(t) : r; };
const until = async (f) => { for (let i = 0; i < 400; i++) { const v = await f().catch(() => null); if (v) return v; await new Promise((r) => setTimeout(r, 300)); } throw new Error('tempo'); };
await until(() => fetch(O));
await api('POST', '/setup', { band: 'Banda de Exemplo', name: 'Ana', login: 'ana', pass: 'senha-demo', instruments: ['voz', 'guitarra'] });
if (REAL) {
  await api('PATCH', '/google', { google_id: 'abc.apps.googleusercontent.com', google_secret: 'segredo' });
  const s = new URL((await api('POST', '/drive/connect')).url).searchParams.get('state'); await api('GET', `/drive/callback?code=x&state=${s}`);
  await api('POST', '/drive/root', { id: 'banda1' });
} else if (!process.argv.includes('--vazio')) {
  const inv = async (name, login, inst) => { const { path: p } = await api('POST', '/invites'); const mine = cookie; cookie = ''; await api('POST', `/invite/${p.split('/').pop()}`, { name, login, pass: 'senha-demo', instruments: inst }); const c = cookie; cookie = mine; return c; };
  const beto = await inv('Beto', 'beto', ['baixo']); await inv('Caio', 'caio', ['bateria']);
  await api('PATCH', '/google', { google_id: 'abc.apps.googleusercontent.com', google_secret: 'segredo' });
  const s = new URL((await api('POST', '/drive/connect')).url).searchParams.get('state'); await api('GET', `/drive/callback?code=x&state=${s}`);
  await api('POST', '/drive/root', { id: 'banda1' });
  const song = (await api('POST', '/songs', { title: 'Rua Molhada', artist: 'Os Exemplos', status: 'ensaiando' })).id;
  for (const [title, status] of [['Céu de Domingo', 'pronta'], ['Uma Música com um Nome Realmente Muito Comprido Para Testar a Tela', 'aprendendo'], ['Falha na Busca', 'aprendendo']]) await api('POST', '/songs', { title, artist: 'Os Exemplos', status });
  const rid = (await api('POST', '/rehearsals/drive', { drive_id: 'video1', date: '2026-12-12', title: 'Ensaio geral', location: 'Garagem' })).id;
  await until(async () => (await api('GET', `/songs/${song}`)).research === 'pronta');
  await api('POST', `/songs/${song}/files?kind=audio&name=original.wav&title=${encodeURIComponent('Gravação original')}`, fs.readFileSync(wav));
  await api('POST', `/songs/${song}/files?kind=tablatura&name=rua.gp&title=${encodeURIComponent('Tablatura completa')}`, makeGp());
  const r = await until(async () => { const x = await api('GET', `/rehearsals/${rid}`); return x.status === 'pronto' && x.segments.filter((g) => g.song_id).length === 2 && x; });
  await api('POST', `/rehearsals/${rid}/cut`, { ids: [r.segments[0].id] });
  const me = cookie; cookie = beto;
  for (const [at, text, instrument] of [[34, 'Entrei atrasado aqui, preciso ouvir o bumbo.', 'baixo'], [52, 'Essa passagem ficou muito boa, manter assim no show.', ''], [180, 'Voz mais alta no retorno.', 'voz']]) await api('POST', `/rehearsals/${rid}/comments`, { at, text, instrument });
  cookie = me;
  await api('POST', `/rehearsals/${rid}/comments`, { at: 78, text: 'Guitarra desafinou no fim do refrão.', instrument: 'guitarra' });
  await api('PATCH', `/songs/${song}/ready`, { level: 2 });
  const l = (await api('POST', '/setlists', { name: 'Festa de janeiro', date: '2027-01-16', place: 'Bar do Centro' })).id, all = await api('GET', '/songs');
  await api('PATCH', `/setlists/${l}`, { items: [...all.slice(0, 2).map((x) => ({ song_id: x.id, note: '' })), { title: 'Intervalo de 15 minutos' }, ...all.slice(2).map((x) => ({ song_id: x.id, note: 'Começa a guitarra' }))] });
}
console.log('demonstração pronta');
