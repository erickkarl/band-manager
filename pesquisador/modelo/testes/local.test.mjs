import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const so = { skip: process.platform !== 'linux' && 'o servidor falso é um script de shell: roda no Linux' };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-modelo-')), bin = path.join(dir, 'llama-server'), peso = path.join(dir, 'peso.gguf'), diario = path.join(dir, 'diario');
fs.writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'llama-falso.mjs')}" "$@"\n`, { mode: 0o755 });
const montar = (c = {}) => { fs.writeFileSync(diario, ''); fs.writeFileSync(peso, JSON.stringify({ diario, ...c })); };
const linhas = () => fs.readFileSync(diario, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)), abriu = () => linhas().filter(l => l.abriu).length;
const vivo = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const espera = async (f, ms = 8000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('tempo esgotado'); await new Promise(r => setTimeout(r, 20)); } };
montar();
Object.assign(process.env, { BM_LLAMA: bin, BM_MODELO: peso, SEGREDO_DO_SERVICO: 'xyz' });
const { perguntar, encerrar, disponivel, foraDoEsquema } = await import('../../local.mjs');
const esquema = { type: 'object', required: ['nota'], additionalProperties: false, properties: { nota: { type: 'integer' } } };
const p = texto => ({ sistema: 's', texto, esquema, max: 50 });
test.afterEach(() => encerrar());
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('disponivel exige programa e pesos', so, async () => {
  assert.equal(disponivel(), true);
  process.env.BM_MODELO = path.join(dir, 'nada'); assert.equal(disponivel(), false);
  await assert.rejects(perguntar(p('oi')), /falta/);
  process.env.BM_MODELO = peso;
});
test('liga sozinho, reaproveita, um pedido por vez, prioridade baixa e sem segredos', so, async () => {
  montar();
  assert.deepEqual(await Promise.all(['a', 'b', 'c'].map(t => perguntar(p(t)))), [{ nota: 7 }, { nota: 7 }, { nota: 7 }]);
  const l = linhas(), a = l[0];
  assert.equal(abriu(), 1); assert.equal(a.nice, 19); assert.equal(a.token, null);
  assert.equal(a.args[a.args.indexOf('--host') + 1], '127.0.0.1');
  assert.deepEqual(l.slice(1).map(x => [x.pedido, x.juntos]), [['a', 1], ['b', 1], ['c', 1]]);
  assert.deepEqual(l[1].esquema, esquema); assert.equal(l[1].pensar, false);
});
test('núcleos: BM_LLAMA_FIOS manda; sem ela, entre 2 e os que existem', so, async () => {
  const fios = () => Number(linhas()[0].args[linhas()[0].args.indexOf('-t') + 1]);
  montar(); process.env.BM_LLAMA_FIOS = '7'; try { await perguntar(p('oi')); } finally { delete process.env.BM_LLAMA_FIOS; } assert.equal(fios(), 7);
  await encerrar(); montar(); await perguntar(p('oi')); assert.ok(fios() >= Math.min(2, os.availableParallelism()) && fios() <= os.availableParallelism(), String(fios()));
});
test('caiu no meio: abre outro e tenta de novo, uma vez só', so, async () => {
  montar();
  assert.deepEqual(await perguntar(p('morra')), { nota: 7 }); assert.equal(abriu(), 2);
  await encerrar(); montar({ mortes: 99 });
  await assert.rejects(perguntar(p('morra'))); assert.equal(abriu(), 2);
  assert.deepEqual(await perguntar(p('oi')), { nota: 7 });
});
test('não abre: erro com o motivo', so, async () => { montar({ naoAbre: true }); await assert.rejects(perguntar(p('oi')), /não abriu.*estragado/); });
test('resposta ruim vira erro, sem repetir', so, async () => {
  montar();
  await assert.rejects(perguntar(p('torto')), /não é JSON/); await assert.rejects(perguntar(p('fora')), /esperava integer/); await assert.rejects(perguntar(p('longo')), /tokens/);
  assert.equal(abriu(), 1);
});
test('cancelar: na fila sai na hora, no meio interrompe o modelo; o seguinte funciona', so, async () => {
  montar();
  const a = new AbortController(), b = new AbortController();
  const x = perguntar(p('demore'), { signal: a.signal }), y = perguntar(p('nunca'), { signal: b.signal }), z = perguntar(p('oi'));
  b.abort(); await assert.rejects(y, { name: 'AbortError' });
  await espera(() => linhas().some(l => l.pedido === 'demore')); a.abort(); await assert.rejects(x, { name: 'AbortError' });
  assert.deepEqual(await z, { nota: 7 });
  assert.ok(linhas().some(l => l.cancelado === 'demore')); assert.ok(!linhas().some(l => l.pedido === 'nunca'));
});
test('prazo estourado desliga o modelo', so, async () => {
  montar(); process.env.BM_LLAMA_PRAZO = '1500';
  try { await assert.rejects(perguntar(p('demore')), /prazo/); } finally { delete process.env.BM_LLAMA_PRAZO; }
  await espera(() => !vivo(linhas()[0].pid));
});
test('parado, desliga sozinho e liga de novo', so, async () => {
  montar(); process.env.BM_LLAMA_PARADO = '200';
  try { await perguntar(p('oi')); const { pid } = linhas()[0]; assert.ok(vivo(pid)); await espera(() => !vivo(pid)); await perguntar(p('oi')); } finally { delete process.env.BM_LLAMA_PARADO; }
  assert.equal(abriu(), 2);
});
test('BM_TRAVA espera a vez de outro processo', so, async () => {
  montar(); const trava = process.env.BM_TRAVA = path.join(dir, 'trava');
  const { spawn } = await import('node:child_process'), dono = spawn('flock', [trava, 'sh', '-c', 'echo ok; cat'], { stdio: ['pipe', 'pipe', 'inherit'] });
  await new Promise(r => dono.stdout.once('data', r));
  try { const x = perguntar(p('oi')); await new Promise(r => setTimeout(r, 400)); assert.equal(abriu(), 0); dono.stdin.end(); assert.deepEqual(await x, { nota: 7 }); assert.deepEqual(await perguntar(p('oi')), { nota: 7 }); } finally { delete process.env.BM_TRAVA; }
});
test('foraDoEsquema', () => {
  const e = { type: 'object', required: ['l'], additionalProperties: false, properties: { l: { type: 'array', minItems: 1, items: { enum: ['a', 'b'] } } } };
  assert.equal(foraDoEsquema({ l: ['a'] }, e), '');
  for (const v of [{}, { l: [] }, { l: ['c'] }, { l: ['a'], x: 1 }, null, { l: 'a' }]) assert.notEqual(foraDoEsquema(v, e), '');
});
