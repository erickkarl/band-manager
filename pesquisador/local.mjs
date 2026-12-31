// Modelo de linguagem aberto rodando aqui mesmo, no processador. ESM, sem dependências.
// Liga o llama-server (llama.cpp) quando precisa, reaproveita e desliga depois de um tempo parado para devolver a memória.
import { spawn } from 'node:child_process';
import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const AQUI = import.meta.dirname;
const { arquivo: PESO } = JSON.parse(readFileSync(path.join(AQUI, 'modelo', 'peso.json'), 'utf8'));
const num = (nome, padrao) => { const n = Number(process.env[nome]); return n > 0 ? n : padrao; };
const binario = () => process.env.BM_LLAMA || path.join(AQUI, 'modelo', 'bin', 'llama-server');
const modelo = () => process.env.BM_MODELO || path.join(AQUI, 'modelo', 'pesos', PESO);
const cancelado = signal => (signal?.reason instanceof Error ? signal.reason : new DOMException('cancelado', 'AbortError'));

/** true se o programa e os pesos estão no lugar (não liga nada). */
export function disponivel() {
  try { accessSync(binario(), constants.X_OK); return statSync(binario()).isFile() && statSync(modelo()).size > 0; } catch { return false; }
}

let servidor = null;   // { p, base, chave, morto, erros }
let parado = null;     // relógio do descanso
let fila = Promise.resolve();

const portaLivre = () => new Promise((ok, erro) => {
  const s = net.createServer().once('error', erro);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});

// Os fios andam juntos: se outro trabalho ocupa um núcleo, todos esperam por ele. Medido com 4 núcleos: sozinho, 3 fios rendem mais que 4
// (24 e 21 tokens por segundo) e 2 dão 16; com a máquina disputada, 4 fios não terminaram uma resposta curta em 90 s e 2 levaram 15 s.
// Por isso, sem BM_LLAMA_FIOS, deixa um núcleo de folga e desconta os que parecem ocupados ao abrir, sem descer de 2.
const fios = () => { const n = Math.min(8, os.availableParallelism()); return num('BM_LLAMA_FIOS', Math.max(Math.min(2, n), n - Math.max(1, Math.round(os.loadavg()[0])))); };

async function ligar(signal) {
  if (servidor && !servidor.morto) return servidor;
  const porta = await portaLivre(), chave = randomBytes(24).toString('hex');
  const args = ['-m', modelo(), '--host', '127.0.0.1', '--port', String(porta), '-t', String(fios()), '-c', '6144', '-np', '1', '--poll', '0',
    '--no-ui', '--reasoning', 'off', '--cache-ram', '0', '-ctxcp', '4',   // o cache de conversas viria com até 8 GB; aqui só interessa o começo do pedido anterior
    ...(process.env.BM_LLAMA_ARGS?.split(' ').filter(Boolean) ?? [])];
  // Prioridade mínima desde o primeiro fio: mudar depois de aberto não alcança os fios já criados.
  const [cmd, a] = process.platform === 'linux' ? ['nice', ['-n', '19', binario(), ...args]] : [binario(), args];
  // A chave vai pelo ambiente, não na linha de comando; o resto do ambiente (tokens do serviço) não é da conta dele.
  const env = { LLAMA_API_KEY: chave };
  for (const k of ['PATH', 'HOME', 'TMPDIR', 'LANG', 'LD_LIBRARY_PATH', 'SystemRoot', 'TEMP']) if (process.env[k]) env[k] = process.env[k];
  const s = { base: `http://127.0.0.1:${porta}`, chave, morto: false, erros: '' };
  s.p = spawn(cmd, a, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, env });
  s.p.stderr.setEncoding('utf8').on('data', d => { s.erros = (s.erros + d).slice(-3000); });
  s.fim = new Promise(ok => { const f = () => { s.morto = true; if (servidor === s) servidor = null; ok(); }; s.p.once('error', e => { s.erros += e.message; f(); }).once('close', f); });
  s.p.unref(); s.p.stderr.unref?.();   // servidor parado não segura o processo do serviço aberto
  servidor = s;
  const ate = Date.now() + num('BM_LLAMA_ABRIR', 180_000);
  for (;;) {
    if (s.morto) throw new Error(`modelo local: o llama-server não abriu (${s.erros.trim().split('\n').slice(-3).join(' | ')})`);
    if (signal?.aborted) throw cancelado(signal);   // continua abrindo: o próximo pedido aproveita, ou o descanso desliga
    if (Date.now() > ate) { await desligar(s); throw new Error('modelo local: o llama-server demorou demais para abrir'); }
    if (await fetch(s.base + '/health', { signal: AbortSignal.timeout(2000) }).then(r => r.ok, () => false)) return s;
    await new Promise(r => setTimeout(r, 150));
  }
}

async function desligar(s) {
  if (!s || s.morto) return;
  if (servidor === s) servidor = null;
  s.p.kill();
  const t = setTimeout(() => s.p.kill('SIGKILL'), 4000);
  await s.fim; clearTimeout(t);
}

/** Desliga o modelo e devolve a memória. Pode chamar a qualquer hora; o próximo pedido liga de novo. */
export function encerrar() { clearTimeout(parado); return desligar(servidor); }
process.once('exit', () => servidor?.p.kill('SIGKILL'));

// Trava entre processos (BM_TRAVA = arquivo): a mesma ideia do vez.py. O `flock` segura enquanto a entrada do filho estiver aberta.
function travar(signal) {
  const arq = process.env.BM_TRAVA;
  if (!arq || process.platform !== 'linux') return Promise.resolve(() => {});
  return new Promise((ok, erro) => {
    const p = spawn('flock', [arq, 'sh', '-c', 'echo ok; cat >/dev/null'], { stdio: ['pipe', 'pipe', 'ignore'] });
    const sair = () => { p.kill(); erro(cancelado(signal)); };
    signal?.addEventListener('abort', sair, { once: true });
    const solta = () => signal?.removeEventListener('abort', sair);
    p.stdin.on('error', () => {});
    p.stdout.once('data', () => { solta(); ok(() => p.stdin.end()); });
    p.once('error', e => { solta(); erro(e); }).once('close', c => { solta(); erro(new Error(`modelo local: a trava não abriu (código ${c})`)); });
  });
}

/** Confere o que a gramática promete: tipos, campos obrigatórios, listas fechadas e tamanhos. Devolve '' ou o erro. */
export function foraDoEsquema(v, e, onde = 'resposta') {
  if (e.enum && !e.enum.includes(v)) return `${onde}: valor fora da lista`;
  const tipo = v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v;
  if (e.type && ![e.type].flat().some(t => t === tipo || (t === 'number' && tipo === 'integer'))) return `${onde}: esperava ${e.type}, veio ${tipo}`;
  if (tipo === 'object') {
    for (const k of e.required ?? []) if (!(k in v)) return `${onde}: falta ${k}`;
    for (const [k, x] of Object.entries(v)) {
      if (e.properties?.[k]) { const r = foraDoEsquema(x, e.properties[k], `${onde}.${k}`); if (r) return r; } else if (e.additionalProperties === false) return `${onde}: sobra ${k}`;
    }
  }
  if (tipo === 'array') {
    if (v.length < (e.minItems ?? 0) || v.length > (e.maxItems ?? Infinity)) return `${onde}: ${v.length} itens`;
    for (const [i, x] of v.entries()) { const r = e.items ? foraDoEsquema(x, e.items, `${onde}[${i}]`) : ''; if (r) return r; }
  }
  return '';
}

// http puro em vez de fetch: o fetch do Node desiste sozinho depois de 5 min sem resposta, e aqui quem manda é o prazo.
const enviar = (s, caminho, corpo, signal) => new Promise((ok, erro) => {
  const q = http.request(s.base + caminho, { method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${s.chave}` } }, async r => {
    try {
      let t = ''; r.setEncoding('utf8'); for await (const d of r) t += d;
      if (r.statusCode !== 200) throw ruim(`erro ${r.statusCode} (${t.slice(0, 300)})`);
      ok(JSON.parse(t));
    } catch (e) { erro(e); }
  });
  q.on('error', erro).end(JSON.stringify(corpo));
});
const ruim = m => Object.assign(new Error('modelo local: ' + m), { resposta: true });   // o servidor respondeu: repetir daria no mesmo

// Monta a conversa e completa em dois passos, em vez de /v1/chat/completions: ali a gramática só vale depois do "pensamento",
// e o Gemma pensa mesmo com ele desligado (gastava os tokens todos, em inglês). Assim ela vale desde o primeiro token.
async function pedir(s, { sistema, texto, esquema, max }, signal) {
  const { prompt } = await enviar(s, '/apply-template', { messages: [{ role: 'system', content: sistema }, { role: 'user', content: texto }], chat_template_kwargs: { enable_thinking: false } }, signal);
  const d = await enviar(s, '/completion', { prompt, n_predict: max, temperature: 0, seed: 1, cache_prompt: true, json_schema: esquema }, signal);
  if (d.stop_type === 'limit' || d.truncated) throw ruim(`a resposta passou de ${max} tokens`);
  let v; try { v = JSON.parse(d.content); } catch { throw ruim('a resposta não é JSON'); }
  const erro = foraDoEsquema(v, esquema);
  if (erro) throw ruim(erro);
  aoMedir?.({ entrada: d.tokens_evaluated, saida: d.tokens_predicted, tempos: d.timings, pid: s.p.pid });
  return v;
}
let aoMedir = null;
/** Para a bancada: recebe os tempos de cada resposta. */
export function medir(f) { aoMedir = f; }

let solta = 0; // quando a trava foi solta pela última vez
const descansar = () => { clearTimeout(parado); parado = setTimeout(() => desligar(servidor), num('BM_LLAMA_PARADO', 300_000)); parado.unref(); };

/**
 * Faz um pedido ao modelo e devolve o JSON já conferido contra o esquema. Um de cada vez; os outros esperam na fila.
 * Prazo de BM_LLAMA_PRAZO ms (4 min) por pedido, contado depois da fila e da trava.
 */
export function perguntar({ sistema, texto, esquema, max = 500 }, { signal } = {}) {
  if (!disponivel()) return Promise.reject(new Error('modelo local: falta o llama-server (BM_LLAMA) ou o modelo (BM_MODELO)'));
  const vez = fila.then(async () => {
    if (signal?.aborted) throw cancelado(signal);
    clearTimeout(parado);
    // um respiro entre pedidos: a escuta tenta a trava a cada 0,5 s e precisa de uma brecha
    if (process.env.BM_TRAVA) await new Promise(r => setTimeout(r, Math.max(0, solta + 700 - Date.now())));
    const soltar = await travar(signal).catch(e => { descansar(); throw e; }), prazo = AbortSignal.timeout(num('BM_LLAMA_PRAZO', 240_000));
    const fim = signal ? AbortSignal.any([signal, prazo]) : prazo;
    try {
      for (let tentativa = 1; ; tentativa++) {
        const s = await ligar(fim);
        try { return await pedir(s, { sistema, texto, esquema, max }, fim); } catch (e) {
          if (fim.aborted) throw cancelado(fim);
          if (e.resposta || tentativa > 1) throw e;
          await desligar(s);   // caiu ou travou no meio: abre outro e tenta mais uma vez
        }
      }
    } catch (e) {
      if (prazo.aborted && !signal?.aborted) { await desligar(servidor); throw new Error('modelo local: passou do prazo', { cause: e }); }
      throw e;
    } finally {
      soltar(); solta = Date.now();
      descansar();
    }
  });
  fila = vez.catch(() => {});
  if (!signal) return vez;
  return new Promise((ok, erro) => {   // quem cancela na fila não espera o trabalho da frente
    const sair = () => erro(cancelado(signal));
    if (signal.aborted) return sair();
    signal.addEventListener('abort', sair, { once: true });
    vez.then(ok, erro).finally(() => signal.removeEventListener('abort', sair));
  });
}
