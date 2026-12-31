// Onde cada música começa e termina no ensaio. ESM, sem dependências. Contrato: ../docs/CONTRATO.md, seção 4.
// perfil() chama o Python uma vez por ensaio; decidir() é conta leve e roda de novo a cada mudança de ajuste.
import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url)), WIN = process.platform === 'win32';
const temArquivo = p => { try { return statSync(p).isFile(); } catch { return false; } };
const noPath = nome => (process.env.PATH || '').split(path.delimiter).some(d => d && existsSync(path.join(d, WIN ? nome + '.exe' : nome)));
const python = () => process.env.BM_CORTES_PYTHON || path.join(AQUI, '.venv', WIN ? 'Scripts/python.exe' : 'bin/python');
const modelos = () => process.env.BM_CORTES_MODELOS || path.join(AQUI, 'pesos');

function faltando() {
  if (!temArquivo(python())) return 'o ambiente Python (informe BM_CORTES_PYTHON ou rode "uv sync --no-dev" na pasta cortes)';
  if (process.env.BM_FFMPEG ? !temArquivo(process.env.BM_FFMPEG) : !noPath('ffmpeg')) return 'o ffmpeg (informe BM_FFMPEG ou coloque no PATH)';
  const f = ['ouvido.onnx', 'cabeca.onnx'].find(a => !temArquivo(path.join(modelos(), a)));
  return f ? `o modelo ${f}` : '';
}
/** true se Python, ffmpeg e modelos estão no lugar. */
export function disponivel() { return !faltando(); }

const cancelado = signal => (signal?.reason instanceof Error ? signal.reason : new DOMException('cancelado', 'AbortError'));

/**
 * Ouve o ensaio inteiro (vídeo ou áudio) e devolve o perfil que decidir() usa. Menos de um minuto por hora de ensaio em 4 núcleos.
 * @returns {Promise<{versao:number,hop:number,duration:number,musica:number[],inicio:number[],fim:number[],volume:number[]}>} curvas em 0..100 e dB
 */
export async function perfil(arquivo, { aoAndar, signal } = {}) {
  const falta = faltando();
  if (falta) throw new Error(`cortes: falta ${falta}`);
  if (!temArquivo(arquivo)) throw new Error('cortes: arquivo não encontrado');
  if (signal?.aborted) throw cancelado(signal);
  return new Promise((ok, erro) => {
    const p = spawn(python(), ['-X', 'utf8', path.join(AQUI, 'perfil.py')], { cwd: AQUI, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    let resto = [], erros = '', resultado, falha, acabou = false;
    const fim = (f, v) => { if (acabou) return; acabou = true; signal?.removeEventListener('abort', parar); f(v); };
    const parar = () => { p.stdin.destroy(); p.kill(); }; // o Python também sai sozinho quando a entrada fecha
    const linha = l => {
      let m; try { m = JSON.parse(l); } catch { return; }
      if (m.andar !== undefined) { try { aoAndar?.(m.andar, m.fracao); } catch { /* erro de quem escuta não derruba o trabalho */ } } else if (m.resultado) resultado = m.resultado; else if (m.erro) falha = m.erro;
    };
    signal?.addEventListener('abort', parar, { once: true });
    p.stdin.on('error', () => {});
    p.stdin.write(JSON.stringify({ arquivo: path.resolve(arquivo), vigiar: true }) + '\n');
    p.stdout.setEncoding('utf8').on('data', d => { // a última linha tem mais de 1 MB: junta os pedaços só quando ela termina
      for (let i; (i = d.indexOf('\n')) >= 0; d = d.slice(i + 1)) { linha(resto.join('') + d.slice(0, i)); resto = []; }
      if (d) resto.push(d);
    });
    p.stderr.setEncoding('utf8').on('data', d => { erros = (erros + d).slice(-4000); });
    p.on('error', e => fim(erro, new Error(`cortes: o Python não abriu (${e.message})`)));
    p.on('close', codigo => {
      if (signal?.aborted) return fim(erro, cancelado(signal));
      if (resultado) return fim(ok, resultado);
      const e = new Error(`cortes: ${falha || `o processo parou (código ${codigo})`}`); e.detalhe = erros.trim(); fim(erro, e);
    });
  });
}

/* ---------- decisão ---------- */
const numero = (v, padrao, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : padrao);
const r2 = v => Math.round(v * 100) / 100;
/** Ajustes medidos em cortes/bancada (parte "escolha"). Em unidades de logit somado por instante. */
export const AJUSTES = { giro: 9, centro: 0, troca: 80, pico: .9, estalo: 5, antes: .05, depois: .1, alcance: 3, contagem: 3, cedo: .8, minimo: .12 };

/**
 * Perfil -> trechos em ordem, sem sobreposição. Pura e síncrona.
 * Um perfil que não é perfil lança TypeError (o app cai no método do volume); valores estranhos dentro dele são tolerados.
 */
export function decidir(perfil, { sensitivity = .5, minSong = 60, maxGap = 8 } = {}, A = AJUSTES) {
  if (![perfil?.musica, perfil?.inicio, perfil?.fim].every(Array.isArray)) throw new TypeError('cortes: perfil inválido');
  const hop = perfil.hop > 0 && perfil.hop < 10 ? perfil.hop : .16, n = Math.min(perfil.musica.length, perfil.inicio.length, perfil.fim.length);
  const total = numero(perfil.duration, n * hop, 0, n * hop + hop);
  sensitivity = numero(sensitivity, .5, 0, 1); minSong = numero(minSong, 60, 1, 1e5); maxGap = numero(maxGap, 8, 0, 1e5);
  if (!n) return [];
  const p = (v, i) => numero(v[i], 0, 0, 100) / 100, desvio = (sensitivity - .5) * A.giro + A.centro;

  // A sensibilidade só mexe onde o modelo está em dúvida: no máximo, 1 em 8 já conta como música; no mínimo, só 7 em 8. Silêncio certo continua silêncio.
  // Duas situações, tocando ou não, e o caminho mais provável entre elas (Viterbi). Trocar custa caro, menos onde o modelo viu um começo ou um fim:
  // é o que impede uma ponte quieta de partir a música e uma frase solta de virar música.
  const volta = new Uint8Array(n * 2), custo = v => A.troca * (1 - v * A.pico);
  let fora = 0, dentro = -A.troca / 2; // a gravação pode começar com a música andando
  for (let i = 0; i < n; i++) {
    const m = Math.min(.99, Math.max(.01, p(perfil.musica, i))), x = Math.log(m / (1 - m)) + desvio * 4 * m * (1 - m);
    const entra = fora - custo(p(perfil.inicio, i)), sai = dentro - custo(p(perfil.fim, i));
    if (entra > dentro) volta[2 * i + 1] = 1; if (sai > fora) volta[2 * i] = 1;
    [fora, dentro] = [Math.max(fora, sai), Math.max(dentro, entra) + x];
  }
  const brutos = [];
  for (let i = n - 1, s = dentro > fora ? 1 : 0, f = n; i >= 0; i--) {
    if (volta[2 * i + s]) { if (s) brutos.push([i, f]); else f = i; s = 1 - s; }
    if (!i && s) brutos.push([0, f]);
  }
  brutos.reverse();

  // Borda fina: o pico do modelo perto de onde o caminho trocou, com a média dos vizinhos para cair entre dois instantes.
  // No começo costuma haver dois, a contagem e a primeira nota: vale o mais cedo que seja quase tão forte.
  const borda = (v, i, lim0, lim1, antes, cedo) => {
    const de = Math.max(lim0, i - Math.round(antes / hop)), ate = Math.min(lim1, i + Math.round(A.alcance / hop) + 1); let b = -1, m = A.minimo;
    for (let j = de; j < ate; j++) { const q = p(v, j); if (q > m) { m = q; b = j; } }
    if (b < 0) return i * hop;
    if (cedo < 1) for (let j = de; j < b; j++) { const q = p(v, j); if (q >= m * cedo && q >= (j ? p(v, j - 1) : 0) && q >= p(v, j + 1)) { b = j; break; } }
    let s = 0, t = 0; for (let j = Math.max(0, b - 2); j <= Math.min(n - 1, b + 2); j++) { const q = p(v, j); s += q; t += q * (j + .5); }
    return t / s * hop;
  };
  let trechos = brutos.map(([a, b], i) => ({
    start: a ? borda(perfil.inicio, a, i ? brutos[i - 1][1] : 0, b, A.contagem, A.cedo) : 0, end: b < n ? borda(perfil.fim, b, a + 1, brutos[i + 1]?.[0] ?? n, A.alcance, 1) : total, pausa: 0,
  })).filter(t => t.end - t.start >= A.estalo); // uma frase solta não pode unir duas músicas

  // Parou e voltou em menos de maxGap: é a mesma música.
  trechos = trechos.reduce((l, t) => {
    const u = l.at(-1), g = u && t.start - u.end;
    if (u && g < maxGap) { u.pausa = Math.max(u.pausa, g); u.end = Math.max(u.end, t.end); } else l.push({ ...t });
    return l;
  }, []).filter(t => {
    // Um arquivo por música: a gravação pode começar atrasada ou parar antes do fim. Encostada na borda do vídeo, meia música já serve.
    const d = t.end - t.start; if (d >= minSong) return true;
    t.borda = t.start === 0 ? 'A gravação começou com a música andando.' : t.end === total ? 'A gravação parou antes do fim da música.' : '';
    return t.borda && d >= minSong / 2;
  });

  let ultimo = 0;
  return trechos.map((t, i) => {
    const a = Math.floor(t.start / hop), b = Math.min(n, Math.ceil(t.end / hop)); let s = 0, emenda = false;
    for (let j = a; j < b; j++) { s += p(perfil.musica, j); if (j * hop > t.start + 40 && j * hop < t.end - 40 && p(perfil.inicio, j) > .5) emenda = true; }
    const start = Math.max(ultimo, t.start - A.antes, 0), end = Math.min(total, t.end + A.depois, trechos[i + 1] ? (t.end + trechos[i + 1].start) / 2 : total); ultimo = end;
    const check = t.borda ? t.borda : s / Math.max(1, b - a) < .7 ? 'Confira se é mesmo uma música.' : emenda && t.pausa < 1 ? 'Parece recomeçar no meio: confira se é uma música só.' : t.pausa >= 1 ? 'A banda parou no meio e voltou: confira se é uma música só.'
      : end - start > 600 ? 'Trecho longo: pode ter mais de uma música.' : '';
    return { start: r2(start), end: r2(end), check };
  }).filter(t => t.end > t.start);
}
