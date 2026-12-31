// Invólucro Node do módulo Python "ouvir". ESM, sem dependências. Contrato: ../CONTRATO.md, seção 1.
import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
// Com placa de vídeo os modelos são outros. Mesma regra de ouvir/modelos.py: Windows usa a placa, o resto o processador, e BM_APARELHO manda.
const APARELHO = process.env.BM_APARELHO || (process.platform === 'win32' ? 'cuda' : 'cpu');
const QWEN = ['qwen/processor_config.json', 'qwen/model.safetensors'];
const PESOS = { // arquivos que precisam existir em modelos/ (lista completa: ouvir/modelos.py)
  ...(APARELHO === 'cuda' ? {
    transcrever: ['voz/MelBandRoformer.ckpt', ...QWEN, 'whisper/preprocessor_config.json', 'whisper/model.safetensors'],
    analisar: ['batidas/final0.ckpt', 'faixas/deformer_m.pt'],
  } : {
    transcrever: ['detector/config.json', 'detector/model.safetensors', 'voz/MelBandRoformer.ckpt', ...QWEN, 'whisper-int8/vocabulary.json', 'whisper-int8/model.bin'],
    analisar: ['batidas/final0.ckpt', 'demucs-ft/f7e0c4bc.safetensors', 'demucs-ft/d12395a8.safetensors', 'demucs-ft/04573f0d.safetensors', 'demucs-6/5c90dfd2.safetensors'],
  }),
  escrever: ['baixo/filobass_20000_iterations.pth', 'canto/segmenter.onnx', 'bateria/adtof_frame_rnn_pytorch_weights.pth'],
};

const ESCREVE = ['baixo', 'voz', 'bateria']; // instrumentos que passaram na medição

const python = () => process.env.BM_PYTHON
  || path.join(AQUI, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const modelos = () => process.env.BM_MODELOS || path.join(AQUI, 'modelos');
const temArquivo = p => { try { return statSync(p).isFile(); } catch { return false; } };

function faltando(comando) {
  if (!temArquivo(python())) return 'o ambiente Python (rode "uv sync" na pasta ouvir)';
  if (process.env.BM_FFMPEG ? !temArquivo(process.env.BM_FFMPEG) : !noPath('ffmpeg')) return 'o ffmpeg (informe BM_FFMPEG ou coloque no PATH)';
  const f = (comando ? PESOS[comando] : Object.values(PESOS).flat()).find(a => !temArquivo(path.join(modelos(), a)));
  return f ? `o modelo ${f} (rode "python -m ouvir baixar")` : '';
}
const noPath = nome => (process.env.PATH || '').split(path.delimiter)
  .some(d => d && existsSync(path.join(d, process.platform === 'win32' ? nome + '.exe' : nome)));

/** true se Python, ffmpeg e modelos estão no lugar. */
export function disponivel() { return !faltando(); }

// Um processo por vez: os pedidos seguintes esperam aqui. Entre processos Node diferentes, quem segura é a trava do Python.
let fila = Promise.resolve();
function naFila(tarefa, aoAndar, signal) {
  let comecou = false;
  const anterior = fila;
  const vez = anterior.then(() => { comecou = true; if (signal?.aborted) throw abortado(signal); return tarefa(); });
  fila = vez.catch(() => {});
  const desde = Date.now(), dizer = () => { // o texto muda a cada minuto: quem vigia o trabalho vê que ele só está esperando
    if (comecou || signal?.aborted) return clearInterval(relogio);
    const min = Math.floor((Date.now() - desde) / 60_000);
    avisar(aoAndar, `na fila: outra escuta em andamento${min ? ` (há ${min} min)` : ''}`, 0);
  };
  const relogio = setInterval(dizer, 60_000); relogio.unref();
  vez.finally(() => clearInterval(relogio)).catch(() => {});
  setImmediate(dizer);
  if (!signal) return vez;
  return new Promise((ok, erro) => { // quem cancela na fila não espera o trabalho da frente
    const sair = () => { if (!comecou) erro(abortado(signal)); };
    if (signal.aborted) return sair();
    signal.addEventListener('abort', sair, { once: true });
    vez.then(ok, erro).finally(() => signal.removeEventListener('abort', sair));
  });
}
const abortado = signal => (signal?.reason instanceof Error ? signal.reason : new DOMException('cancelado', 'AbortError'));
const avisar = (f, texto, fracao) => { try { f?.(texto, fracao); } catch { /* erro de quem escuta não derruba o trabalho */ } };

function rodar(comando, pedido, { aoAndar, signal } = {}) {
  const falta = faltando(comando);
  if (falta) return Promise.reject(new Error(`ouvir: falta ${falta}`));
  if (signal?.aborted) return Promise.reject(abortado(signal));
  return naFila(() => new Promise((ok, erro) => {
    const p = spawn(python(), ['-X', 'utf8', '-m', 'ouvir', comando], {
      cwd: AQUI, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', HF_HUB_OFFLINE: '1' },
    });
    let resto = '', erros = '', resultado, falha, acabou = false;
    const fim = (f, v) => { if (acabou) return; acabou = true; signal?.removeEventListener('abort', parar); f(v); };
    // O Python também sai sozinho quando a entrada fecha. Se nada disso bastar em 5 s, morre à força.
    const parar = () => { p.stdin.destroy(); p.kill(); setTimeout(() => { if (!acabou) p.kill('SIGKILL'); }, 5000).unref(); };
    signal?.addEventListener('abort', parar, { once: true });
    p.stdin.on('error', () => {});
    p.stdin.write(JSON.stringify({ ...pedido, vigiar: true }) + '\n');
    p.stdout.setEncoding('utf8').on('data', d => {
      const linhas = (resto + d).split('\n'); resto = linhas.pop();
      for (const l of linhas) {
        let m; try { m = JSON.parse(l); } catch { continue; }
        if (m.andar !== undefined) avisar(aoAndar, m.andar, m.fracao);
        else if ('resultado' in m) resultado = m.resultado;
        else if (m.erro) falha = m.erro;
      }
    });
    p.stderr.setEncoding('utf8').on('data', d => { erros = (erros + d).slice(-4000); });
    p.on('error', e => fim(erro, new Error(`ouvir: o Python não abriu (${e.message})`)));
    p.on('close', (codigo, sinal) => {
      if (signal?.aborted) return fim(erro, abortado(signal));
      if (resultado !== undefined) return fim(ok, resultado);
      const e = new Error(`ouvir: ${falha || (sinal === 'SIGKILL' ? 'o sistema encerrou o processo, provavelmente por falta de memória' : `o processo parou (${sinal || `código ${codigo}`})`)}`); e.detalhe = erros.trim();
      fim(erro, e);
    });
  }), aoAndar, signal);
}

/**
 * Transcreve só os trechos pedidos de um vídeo ou áudio de ensaio.
 * @returns {Promise<{start:number,end:number,text:string,language:string,confidence:number,vocal:boolean}[]>} na ordem pedida
 */
export async function transcrever(arquivo, trechos, { idioma, aoAndar, signal } = {}) {
  if (!Array.isArray(trechos)) throw new TypeError('ouvir: trechos precisa ser uma lista de {start, end}');
  const lista = trechos.map(({ start, end }) => {
    if (!(Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start)) throw new TypeError(`ouvir: trecho inválido (${start} a ${end})`);
    return { start, end };
  });
  if (!temArquivo(arquivo)) throw new Error(`ouvir: arquivo não encontrado: ${arquivo}`);
  if (!lista.length) return [];
  return rodar('transcrever', { arquivo: path.resolve(arquivo), trechos: lista, idioma: idioma || null }, { aoAndar, signal });
}

/**
 * Analisa a gravação original enviada pela banda: BPM, tom, acordes, batidas e, com faixas: true, os instrumentos separados em .m4a.
 */
export async function analisar(arquivo, { saida, faixas = false, aoAndar, signal } = {}) {
  if (!temArquivo(arquivo)) throw new Error(`ouvir: arquivo não encontrado: ${arquivo}`);
  if (faixas && !saida) throw new TypeError('ouvir: informe a pasta de saída para separar as faixas');
  return rodar('analisar', { arquivo: path.resolve(arquivo), saida: saida ? path.resolve(saida) : null, faixas: !!faixas }, { aoAndar, signal });
}

/**
 * Escreve um RASCUNHO de tablatura e partitura (alphaTex) a partir das faixas separadas por analisar().
 * Todas as faixas vão num arquivo só. analise: o que analisar() devolveu (usa beats, downbeats, time, bpm, key, chords).
 * @returns {Promise<{instrumento:string,arquivo:string|null,confianca:number,notas:number,aviso:string}[]>}
 */
export async function escrever({ faixas = {}, analise, title = '', artist = '', afinacao } = {}, { saida, aoAndar, signal } = {}) {
  if (!saida) throw new TypeError('ouvir: informe a pasta de saída');
  if (!Array.isArray(analise?.beats) || analise.beats.length < 8) throw new TypeError('ouvir: a análise precisa trazer as batidas (beats)');
  const usar = Object.fromEntries(Object.entries(faixas).filter(([k, v]) => ESCREVE.includes(k) && v).map(([k, v]) => [k, path.resolve(v)]));
  for (const f of Object.values(usar)) if (!temArquivo(f)) throw new Error(`ouvir: arquivo não encontrado: ${f}`);
  if (!Object.keys(usar).length) return [];
  const { beats, downbeats, time, bpm, key, chords } = analise;
  return rodar('escrever', {
    faixas: usar, analise: { beats, downbeats, time, bpm, key, chords }, title: String(title ?? ''), artist: String(artist ?? ''),
    afinacao: afinacao || null, saida: path.resolve(saida),
  }, { aoAndar, signal });
}
