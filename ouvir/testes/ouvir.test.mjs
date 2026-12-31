// node --test testes/ouvir.test.mjs    (precisa do ambiente e dos modelos; use BM_FFMPEG e, se quiser, BM_ALPHATAB)
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ouvir from '../ouvir.js';

const pasta = mkdtempSync(path.join(tmpdir(), 'ouvir teste ção '));
test.after(() => rmSync(pasta, { recursive: true, force: true }));

// música sintetizada: 120 BPM, 4/4, Sol–Ré–Mi menor–Dó, baixo na fundamental em semínimas, bumbo e caixa
const SR = 44100, BPM = 120, COMPASSOS = 24;
const ACORDES = [[43, [55, 59, 62]], [38, [54, 57, 62]], [40, [55, 59, 64]], [36, [55, 60, 64]]];
function musica() {
  const p = 60 / BPM, n = Math.round(COMPASSOS * 4 * p * SR), x = new Float32Array(n), hz = m => 440 * 2 ** ((m - 69) / 12);
  const soma = (t0, d, f) => { const a = Math.round(t0 * SR); for (let i = 0; i < d * SR && a + i < n; i++) x[a + i] += f(i / SR); };
  let r = 1; const ruido = () => (r = (r * 48271) % 2147483647) / 1073741823.5 - 1;
  for (let b = 0; b < COMPASSOS * 4; b++) {
    const t0 = b * p, [bx, ac] = ACORDES[(b >> 2) % 4], w = 2 * Math.PI;
    soma(t0, p * .92, t => .22 * Math.min(1, t / .004) * Math.exp(-t * 2.5) * [1, 2, 3, 4, 5].reduce((s, k) => s + Math.sin(w * hz(bx) * k * t) / k, 0));
    for (const m of ac) soma(t0, p * .95, t => .05 * Math.min(1, t / .005) * Math.exp(-t * 4) * [1, 2, 3, 4].reduce((s, k) => s + Math.sin(w * hz(m) * k * t) / k, 0));
    if (b % 2 === 0) soma(t0, .18, t => .5 * Math.exp(-t * 22) * Math.sin(w * (50 * t + 4 * (1 - Math.exp(-t * 40)))));
    else soma(t0, .15, t => .22 * Math.exp(-t * 25) * ruido());
    for (const h of [0, .5]) soma(t0 + h * p, .04, t => .06 * Math.exp(-t * 90) * ruido());
  }
  return x;
}
function wav(nome, x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.max(-1, Math.min(1, v)) * 32767, 44 + i * 2));
  const f = path.join(pasta, nome); writeFileSync(f, b); return f;
}
const som = wav('música de teste.wav', musica());

test('disponível', () => assert.equal(ouvir.disponivel(), true));

test('pedidos errados são recusados antes de abrir o Python', async () => {
  await assert.rejects(ouvir.transcrever(som, [{ start: 5, end: 5 }]), /trecho inválido/);
  await assert.rejects(ouvir.transcrever(path.join(pasta, 'nada.mp4'), [{ start: 0, end: 5 }]), /não encontrado/);
  await assert.rejects(ouvir.analisar(som, { faixas: true }), /pasta de saída/);
  assert.deepEqual(await ouvir.transcrever(som, []), []);
});

test('arquivo que não é áudio dá erro em português', async () => {
  const f = path.join(pasta, 'texto.mp3'); writeFileSync(f, 'isto não é áudio');
  await assert.rejects(ouvir.analisar(f), e => /^ouvir: /.test(e.message) && !/Traceback/.test(e.message));
});

test('instrumental devolve texto vazio, sem frase inventada', async () => {
  const passos = [];
  const r = await ouvir.transcrever(som, [{ start: 0, end: 20 }, { start: 20, end: 45 }], { aoAndar: (t, f) => passos.push([t, f]) });
  assert.equal(r.length, 2);
  for (const t of r) { assert.equal(t.text, ''); assert.equal(t.vocal, false); assert.ok('language' in t && 'confidence' in t); }
  assert.deepEqual([r[0].start, r[1].end], [0, 45]);
  assert.ok(passos.length >= 2 && passos.at(-1)[1] === 1 && passos.every(([, f], i) => !i || f >= passos[i - 1][1]));
});

test('fila, cancelamento na fila e cancelamento no meio', async () => {
  const a = new AbortController(), b = new AbortController(), ditos = [];
  const um = ouvir.analisar(som, { signal: a.signal, aoAndar: t => { if (/batidas/.test(t)) a.abort(); } });
  const dois = ouvir.analisar(som, { signal: b.signal });
  const tres = ouvir.analisar(som, { aoAndar: t => ditos.push(t) });
  b.abort();
  await assert.rejects(dois, { name: 'AbortError' });
  await assert.rejects(um, { name: 'AbortError' });
  const r = await tres;
  assert.match(ditos[0], /na fila/);
  assert.ok(Math.abs(r.bpm - BPM) < 2, `bpm ${r.bpm}`);
});

// processos "python -m ouvir" vivos (só Linux)
const vivos = () => readdirSync('/proc').filter(p => /^\d+$/.test(p)).filter(p => {
  try { return readFileSync(`/proc/${p}/cmdline`, 'utf8').includes('\0-m\0ouvir\0') && !/\nState:\s+Z/.test(readFileSync(`/proc/${p}/status`, 'utf8')); } catch { return false; }
}).map(Number);
const espera = ms => new Promise(ok => setTimeout(ok, ms));
const temProc = { skip: !existsSync('/proc/self/cmdline') };

test('cancelar no meio da separação mata o Python de verdade', temProc, async () => {
  const antes = new Set(vivos()), a = new AbortController(); let pid;
  const um = ouvir.analisar(som, { saida: path.join(pasta, 'cancelada'), faixas: true, signal: a.signal, aoAndar: (t, f) => { if (/separando/.test(t) && f > .27 && !pid) { pid = vivos().find(p => !antes.has(p)); a.abort(); } } });
  await assert.rejects(um, { name: 'AbortError' });
  assert.ok(pid); assert.ok(!vivos().includes(pid));
});

test('se o app morre, o Python morre junto', temProc, async () => {
  const antes = new Set(vivos());
  const app = spawn(process.execPath, ['--input-type=module', '-e', `import * as o from ${JSON.stringify(new URL('../ouvir.js', import.meta.url).href)}; o.analisar(${JSON.stringify(som)}, { aoAndar: t => console.log(t) });`], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(ok => app.stdout.on('data', d => /batidas/.test(d) && ok()));
  const pid = vivos().find(p => !antes.has(p)); assert.ok(pid);
  app.kill('SIGKILL');
  for (let i = 0; i < 40 && vivos().includes(pid); i++) await espera(250);
  assert.ok(!vivos().includes(pid));
});

test('analisar com faixas e escrever', async () => {
  const saida = path.join(pasta, 'saída');
  const r = await ouvir.analisar(som, { saida, faixas: true });
  assert.ok(Math.abs(r.duration - COMPASSOS * 2) < .1);
  assert.ok(Math.abs(r.bpm - BPM) < 2, `bpm ${r.bpm}`);
  assert.ok(['G', 'Em'].includes(r.key), r.key);
  const certo = ['G', 'D', 'Em', 'C']; let bons = 0;
  for (let k = 0; k < COMPASSOS; k++) if (r.chords.find(c => c.start <= k * 2 + 1 && c.end > k * 2 + 1)?.chord.startsWith(certo[k % 4])) bons++;
  assert.ok(bons >= COMPASSOS * .8, `acordes certos: ${bons}/${COMPASSOS}`);
  assert.ok(r.stems.baixo && r.stems.bateria && r.stems.outros);
  for (const f of Object.values(r.stems)) assert.ok(statSync(f).size > 1000 && f.endsWith('.m4a'));
  for (const k of ['bpm', 'key', 'chords']) assert.ok(r.confidence[k] >= 0 && r.confidence[k] <= 1);

  const e = await ouvir.escrever({ faixas: r.stems, analise: r, title: 'Música "de" teste', artist: 'Ninguém' }, { saida });
  const bx = e.find(i => i.instrumento === 'baixo');
  assert.ok(Math.abs(bx.notas - COMPASSOS * 4) <= 6, `notas do baixo: ${bx.notas}`);
  if (process.env.BM_ALPHATAB) {
    const aqui = path.dirname(fileURLToPath(import.meta.url));
    const j = JSON.parse(execFileSync(process.execPath, [path.join(aqui, 'abre_tex.mjs'), bx.arquivo, process.env.BM_ALPHATAB], { encoding: 'utf8' }).trim().split('\n').at(-1));
    assert.deepEqual(j.avisos, []);
    for (const f of [...j.original, ...j.gp]) assert.equal(f.compassosErrados, 0);
    assert.ok(j.gp.some(f => f.nome === 'Baixo'));
  } else assert.match(readFileSync(bx.arquivo, 'utf8'), /\\track \("Baixo"/);
});
