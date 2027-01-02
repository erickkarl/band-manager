// Motor de vídeo: leitura, detecção de músicas pelo áudio, corte e thumbnail.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
export const FFMPEG = process.env.FFMPEG_PATH || require('ffmpeg-static');
export const FFPROBE = process.env.FFPROBE_PATH || require('ffprobe-static').path;

export const HOP = 0.25; // segundos por amostra do envelope
const RATE = 8000;
export const VIDEO_EXT = ['.mp4', '.mov', '.mkv', '.avi', '.mts', '.m2ts', '.m4v', '.webm', '.3gp', '.wmv'];

// Só formatos que carregam o próprio conteúdo. Uma lista de reprodução com nome de vídeo faria o ffmpeg abrir
// outros arquivos deste computador, inclusive os de outra banda.
const SAFE = ['-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,matroska,avi,mpegts,mpeg,asf,flv,ogg,wav,mp3,flac,aac'];
const PICTURE = ['-protocol_whitelist', 'file,pipe', '-format_whitelist', 'image2,jpeg_pipe'];
const STALL = 10 * 60_000; // sem nenhum sinal por esse tempo, desiste

function run(bin, args, { onStdout, onProgress, duration } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    let err = '';
    const watch = setTimeout(() => { err += '\nparou de responder'; p.kill(); }, STALL);
    p.stdout.on('data', (d) => {
      watch.refresh();
      if (onStdout) onStdout(d);
      else if (onProgress) {
        const m = [...d.toString().matchAll(/out_time_us=(\d+)/g)].pop();
        if (m && duration) onProgress(Math.min(1, Number(m[1]) / 1e6 / duration));
      } else out.push(d);
    });
    p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    p.on('error', (e) => { clearTimeout(watch); reject(e); });
    p.on('close', (code) => {
      clearTimeout(watch);
      if (code === 0) return resolve(Buffer.concat(out).toString('utf8'));
      console.error('[ffmpeg]', err.trim()); // o texto cru mostra caminhos deste computador: fica só aqui
      reject(new Error(/No space left/i.test(err) ? 'Acabou o espaço livre no Band Manager.' : 'Não consegui ler este arquivo. Ele pode estar incompleto ou em um formato que o Band Manager não abre.'));
    });
  });
}

const describeFile = async (file) => JSON.parse(await run(FFPROBE, ['-v', 'error', ...SAFE, '-print_format', 'json', '-show_format', '-show_streams', file]));
/** O arquivo é mesmo um áudio? Confere antes de entregar a outros programas. */
export async function probeAudio(file) {
  const j = await describeFile(file);
  if (!j.streams.some((s) => s.codec_type === 'audio')) throw new Error('O arquivo não tem áudio.');
  return { duration: Number(j.format.duration) };
}
/** Lugar escrito por extenso no arquivo. Só coordenadas não servem de nome e podem ser o endereço de alguém: ficam de fora. */
const placeIn = (tags) => Object.entries(tags).filter(([k, v]) => /location/i.test(k) && !/accuracy|iso6709|date/i.test(k) && /\p{L}{3}/u.test(v)).map(([, v]) => String(v).trim())[0] || '';
export async function probe(file) {
  const j = await describeFile(file);
  const v = j.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const a = j.streams.find((s) => s.codec_type === 'audio');
  if (!v) throw new Error('O arquivo não tem imagem. Envie um vídeo.');
  if (!a) throw new Error('O vídeo não tem áudio, e a detecção das músicas depende dele.');
  return {
    duration: Number(j.format.duration),
    width: v.width, height: v.height,
    vcodec: v.codec_name, acodec: a.codec_name, pixFmt: v.pix_fmt,
    container: j.format.format_name,
    // O iPhone guarda à parte o momento da gravação: o outro campo muda quando o vídeo é aparado ou exportado.
    recordedAt: String(j.format.tags?.['com.apple.quicktime.creationdate'] || '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2') || j.format.tags?.creation_time || null,
    title: String(j.format.tags?.title || ''), place: placeIn(j.format.tags || {}),
  };
}

// Navegadores tocam H.264 + AAC em MP4/MOV. O resto precisa de uma cópia leve, e o 4K também: é pesado demais
// para assistir no celular, e com a cópia leve o original pode sair daqui quando faltar espaço.
export function needsProxy(p) {
  return Math.min(p.width, p.height) > 1080 || !(p.vcodec === 'h264' && p.acodec === 'aac' && /mp4|mov/.test(p.container) && p.pixFmt === 'yuv420p');
}

export function makeProxy(src, dest, duration, onProgress) {
  // Vídeo de celular em 4K a 60 quadros: a cópia leve não precisa do filtro de bordas nem de mais de 30 quadros, e fica pronta bem antes.
  return run(FFMPEG, ['-y', '-v', 'error', ...SAFE, '-skip_loop_filter', 'all', '-i', src, '-map', '0:v:0', '-map', '0:a:0',
    '-vf', 'fps=min(30\\,source_fps),scale=-2:min(480\\,ih):flags=fast_bilinear', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '27', '-g', '60', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-ac', '2', '-b:a', '128k', '-movflags', '+faststart', '-progress', 'pipe:1', dest], { onProgress, duration });
}

/** Volume do áudio em dB a cada HOP segundos. */
export async function readEnvelope(file, duration, onProgress) {
  const size = RATE * HOP;
  const levels = [];
  let sum = 0, n = 0, odd = null;
  await run(FFMPEG, ['-v', 'error', ...SAFE, '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'], {
    onStdout(chunk) {
      let b = odd ? Buffer.concat([odd, chunk]) : chunk;
      odd = b.length % 2 ? b.subarray(b.length - 1) : null;
      const end = b.length - (b.length % 2);
      for (let i = 0; i < end; i += 2) {
        const s = b.readInt16LE(i) / 32768;
        sum += s * s;
        if (++n === size) {
          levels.push(toDb(sum / n));
          sum = 0; n = 0;
        }
      }
      if (onProgress && duration) onProgress(Math.min(1, (levels.length * HOP) / duration));
    },
  });
  if (n > size / 4) levels.push(toDb(sum / n));
  return levels;
}
const toDb = (power) => Math.round(Math.max(-90, 10 * Math.log10(power + 1e-12)) * 10) / 10;

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];

/** Limite que melhor separa os dois grupos (quieto/conversa x música). Método de Otsu. */
function otsu(values, lo, hi) {
  const bins = 64, hist = new Array(bins).fill(0);
  for (const v of values) hist[Math.min(bins - 1, Math.max(0, Math.floor(((v - lo) / (hi - lo)) * bins)))]++;
  const total = values.length;
  let sumAll = 0;
  hist.forEach((c, i) => { sumAll += i * c; });
  let wB = 0, sumB = 0, best = -1, first = 0, last = 0;
  for (let i = 0; i < bins; i++) {
    wB += hist[i];
    if (!wB || wB === total) continue;
    sumB += i * hist[i];
    const d = sumB / wB - (sumAll - sumB) / (total - wB);
    const between = wB * (total - wB) * d * d;
    if (between > best * (1 + 1e-9)) { best = between; first = last = i; }
    else if (between >= best * (1 - 1e-9)) last = i;
  }
  return lo + (((first + last) / 2 + 1) / bins) * (hi - lo);
}

/**
 * Sugere onde cada música começa e termina.
 * Música mantém o volume; conversa e afinação têm pausas curtas o tempo todo. Por isso o
 * critério é o volume *sustentado* (percentil 20 numa janela de 5 s), e não o volume de pico.
 */
export function detectSongs(levels, { sensitivity = 0.5, minSong = 60, maxGap = 8 } = {}) {
  const N = levels.length;
  if (N < 8) return [];
  const half = 10;
  const sustained = new Array(N);
  for (let i = 0; i < N; i++) {
    const w = levels.slice(Math.max(0, i - half), Math.min(N, i + half + 1)).sort((a, b) => a - b);
    sustained[i] = quantile(w, 0.2);
  }
  const sorted = [...sustained].sort((a, b) => a - b);
  const noise = quantile(sorted, 0.03), loud = quantile(sorted, 0.95);
  const range = loud - noise;
  let spans;
  let thr;
  if (range < 6) {
    if (loud < -50) return [];
    thr = noise - 3;
    spans = [[0, N]]; // som contínuo do início ao fim: uma música só
  } else {
    thr = otsu(sustained, noise, loud);
    thr = Math.min(loud - range * 0.15, Math.max(noise + range * 0.25, thr)) + (0.5 - sensitivity) * Math.min(20, range * 0.6);
    const low = thr - 3;
    spans = [];
    let start = -1;
    for (let i = 0; i <= N; i++) {
      const v = i < N ? sustained[i] : -Infinity;
      if (start < 0 && v > thr) start = i;
      else if (start >= 0 && v < low) { spans.push([start, i]); start = -1; }
    }
    const merged = [];
    for (const s of spans) {
      if ((s[1] - s[0]) * HOP < 4) continue; // um estalo isolado não pode unir duas músicas
      const prev = merged.at(-1);
      if (prev && (s[0] - prev[1]) * HOP < maxGap) prev[1] = s[1];
      else merged.push([...s]);
    }
    spans = merged.filter(([a, b]) => (b - a) * HOP >= minSong);
    // A janela de 5 s atrasa as bordas; volta ao volume bruto para achar o ponto exato.
    const decay = Math.max(noise + 4, thr - 14);
    for (const s of spans) {
      const intro = quantile(levels.slice(s[0], s[0] + 40).sort((a, b) => a - b), 0.5);
      s[0] = walk(levels, s[0], -1, Math.max(noise + 5, intro - 10), 3 / HOP, 1);
      s[1] = walk(levels, s[1] - 1, 1, decay, 8 / HOP, 2) + 1;
    }
  }
  const total = N * HOP;
  const out = spans.map(([a, b]) => ({ start: a * HOP - 0.5, end: b * HOP + 1 }));
  return out.map((s, i) => {
    const prevEnd = i ? out[i - 1].end : 0;
    if (i && s.start < prevEnd) s.start = out[i - 1].end = (s.start + prevEnd) / 2;
    const start = Math.max(0, s.start), end = Math.min(total, s.end);
    const body = sustained.slice(Math.floor(start / HOP), Math.floor(end / HOP));
    const mean = body.reduce((x, y) => x + y, 0) / Math.max(1, body.length);
    let check = '';
    if (end - start > 600) check = 'Trecho longo: pode ter mais de uma música.';
    else if (range >= 6 && mean - thr < 3) check = 'Volume baixo: confira se é mesmo uma música.';
    return { start: r2(start), end: r2(end), check };
  });
}
/** Anda a partir de i enquanto o som continua; tolera `slack` amostras de falha. */
function walk(levels, i, dir, min, maxSteps, slack) {
  let good = i, miss = 0;
  for (let k = 1; k <= maxSteps; k++) {
    const j = i + dir * k;
    if (j < 0 || j >= levels.length) break;
    if (levels[j] > min) { good = j; miss = 0; } else if (++miss > slack) break;
  }
  return good;
}
const r2 = (x) => Math.round(x * 100) / 100;

const FONTS = [
  process.env.BM_FONT, path.join(import.meta.dirname, 'fontes', 'BarlowCondensed-Bold.ttf'), 'C:/Windows/Fonts/bahnschrift.ttf', 'C:/Windows/Fonts/arialbd.ttf',
  '/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
].filter(Boolean);
const esc = (p) => `'${p.replaceAll('\\', '/').replaceAll(':', '\\:').replaceAll("'", "'\\\\\\''")}'`;

export function wrapTitle(text, max = 20) {
  const lines = [''];
  for (const w of text.trim().split(/\s+/)) {
    const cur = lines.at(-1);
    if (cur && (cur + ' ' + w).length > max) lines.push(w);
    else lines[lines.length - 1] = cur ? `${cur} ${w}` : w;
  }
  if (lines.length > 2) { lines.length = 2; lines[1] = lines[1].slice(0, max - 1) + '…'; }
  return lines.map((l) => (l.length > max + 6 ? l.slice(0, max + 5) + '…' : l));
}

/** Quadro do vídeo com o nome da música numa etiqueta, como fita na mesa de som. */
export async function makeThumb({ src, at, title, subtitle, dest }) {
  const font = FONTS.find((f) => fs.existsSync(f));
  const lines = wrapTitle(title);
  const tmp = [];
  const text = (name, value) => {
    const f = `${dest}.${name}.txt`;
    fs.writeFileSync(f, value, 'utf8');
    tmp.push(f);
    return esc(path.resolve(f));
  };
  const f = ['scale=1280:720:force_original_aspect_ratio=increase', 'crop=1280:720', 'setsar=1'];
  if (font) {
    const fs1 = Math.min(96, Math.floor(1050 / (Math.max(...lines.map((l) => l.length)) * 0.56)));
    const step = Math.round(fs1 * 1.41);
    lines.forEach((l, i) => {
      const y = 720 - 130 - step * (lines.length - i);
      f.push(`drawtext=fontfile=${esc(font)}:textfile=${text('t' + i, l)}:expansion=none:fontsize=${fs1}:fontcolor=0x15181A:box=1:boxcolor=0xF4C534:boxborderw=${[0.2, 0.24, 0.02, 0.24].map((k) => Math.round(fs1 * k)).join('|')}:x=64:y=${y}:y_align=font`);
    });
    if (subtitle) f.push(`drawtext=fontfile=${esc(font)}:textfile=${text('s', subtitle)}:expansion=none:fontsize=34:fontcolor=white:box=1:boxcolor=0x15181A@0.85:boxborderw=10|14|2|14:x=60:y=720-88:y_align=font`);
  }
  try {
    await run(FFMPEG, ['-y', '-v', 'error', '-ss', String(at), ...SAFE, '-i', src, '-map', '0:v:0', '-frames:v', '1', '-vf', f.join(','), '-q:v', '3', '-update', '1', dest]);
  } finally {
    for (const t of tmp) fs.rmSync(t, { force: true });
  }
  if (!fs.existsSync(dest)) throw new Error('Não consegui tirar a thumbnail neste ponto do vídeo.');
}

/** O som de um trecho em um arquivo à parte, para analisar. */
export const cutAudio = (src, start, end, dest) => run(FFMPEG, ['-y', '-v', 'error', '-ss', String(start), ...SAFE, '-i', src, '-map', '0:a:0', '-t', String(end - start), '-ac', '2', '-ar', '44100', '-f', 'wav', dest]);

/** Um quadro simples, para as listas enquanto o corte (e a thumbnail dele) não existe. */
export const makeStill = (src, at, dest) => run(FFMPEG, ['-y', '-v', 'error', '-ss', String(at), ...SAFE, '-i', src, '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=480:270:force_original_aspect_ratio=increase,crop=480:270,setsar=1', '-q:v', '5', '-update', '1', dest]);

/** Corte exato (recodifica, em vez de pular para o quadro-chave mais próximo). */
export async function cutClip({ src, start, end, dest, thumb, meta = {} }, onProgress) {
  const duration = end - start;
  const args = ['-y', '-v', 'error', '-ss', String(start), ...SAFE, '-i', src];
  if (thumb) args.push(...PICTURE, '-i', thumb);
  args.push('-map', '0:v:0', '-map', '0:a:0');
  if (thumb) args.push('-map', '1:v:0', '-c:v:1', 'mjpeg', '-disposition:v:1', 'attached_pic');
  args.push('-t', String(duration), '-c:v:0', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt:v:0', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-map_metadata', '-1');
  for (const [k, v] of Object.entries(meta)) if (v) args.push('-metadata', `${k}=${v}`);
  args.push('-movflags', '+faststart', '-progress', 'pipe:1', '-f', 'mp4', dest);
  await run(FFMPEG, args, { onProgress, duration });
}
