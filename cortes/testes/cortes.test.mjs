// node --test cortes/testes/   A parte com áudio só roda com o ambiente pronto (BM_CORTES_PYTHON, BM_FFMPEG, pesos).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { decidir, disponivel, perfil } from '../cortes.js';

const HOP = .16;
/** Perfil inventado: músicas em [início, fim], com picos nas bordas, e o que mais for pedido. */
function fazer(dur, musicas, { nivel = 95, fundo = 3, extra = () => {} } = {}) {
  const n = Math.round(dur / HOP), p = { versao: 1, hop: HOP, duration: dur, musica: Array(n).fill(fundo), inicio: Array(n).fill(0), fim: Array(n).fill(0) };
  const pico = (v, s) => { for (let j = -3; j <= 3; j++) { const i = Math.floor(s / HOP) + j; if (i >= 0 && i < n) v[i] = Math.max(v[i], Math.round(90 * Math.exp(-j * j / 4))); } };
  for (const [a, b] of musicas) { p.musica.fill(nivel, Math.round(a / HOP), Math.round(b / HOP)); pico(p.inicio, a); pico(p.fim, b); }
  extra(p, (a, b, v) => p.musica.fill(v, Math.round(a / HOP), Math.round(b / HOP))); return p;
}
const perto = (r, esperado, folga = .6) => {
  assert.equal(r.length, esperado.length, JSON.stringify(r));
  r.forEach((t, i) => { assert.ok(Math.abs(t.start - esperado[i][0]) < folga && Math.abs(t.end - esperado[i][1]) < folga, JSON.stringify([t, esperado[i]])); });
};

test('acha as músicas, em ordem e com as bordas no lugar', () => {
  const m = [[30, 210], [260, 450], [500, 690]]; const r = decidir(fazer(720, m)); perto(r, m); assert.deepEqual(r.map(t => t.check), ['', '', '']);
});
test('conversa e silêncio não viram música', () => assert.deepEqual(decidir(fazer(900, [])), []));
test('ponte quieta não parte a música; frase solta no intervalo não vira música nem une duas', () => {
  const m = [[30, 210], [260, 450]]; perto(decidir(fazer(500, m, { extra: (p, poe) => { poe(100, 104, 15); poe(232, 235, 90); } })), m);
});
test('parada menor que maxGap é uma música só, com aviso; maior são duas, e a curta some', () => {
  const p = fazer(400, [[20, 50], [55, 230]]); const [u] = decidir(p); perto([u], [[20, 230]]); assert.match(u.check, /parou/);
  perto(decidir(p, { maxGap: 3 }), [[55, 230]]); perto(decidir(p, { maxGap: 3, minSong: 20 }), [[20, 50], [55, 230]]);
});
test('minSong e sensibilidade fazem diferença', () => {
  const p = fazer(400, [[20, 70], [120, 300]]); assert.equal(decidir(p).length, 1); assert.equal(decidir(p, { minSong: 30 }).length, 2);
  const f = fazer(300, [[60, 200]], { nivel: 42 }); assert.equal(decidir(f, { sensitivity: 0 }).length, 0); assert.equal(decidir(f, { sensitivity: 1 }).length, 1);
});
test('gravação que começa e termina no meio da música', () => perto(decidir(fazer(200, [[0, 200]])), [[0, 200]]));
test('música cortada pela borda do vídeo entra com aviso, mesmo curta; no meio da gravação, não', () => {
  const [f] = decidir(fazer(83, [[36, 83]])); perto([f], [[36, 83]]); assert.match(f.check, /parou antes/);
  const [c] = decidir(fazer(90, [[0, 40]])); perto([c], [[0, 40]]); assert.match(c.check, /música andando/);
  assert.deepEqual(decidir(fazer(120, [[30, 77]])), []); assert.deepEqual(decidir(fazer(90, [[70, 90]])), [], 'pedaço pequeno demais');
});
test('emendada e muito longa levam aviso', () => {
  assert.match(decidir(fazer(500, [[20, 220], [220.2, 440]]))[0].check, /recomeçar/); assert.match(decidir(fazer(900, [[20, 800]]))[0].check, /longo/);
});
test('perfil estranho: tolera valores ruins e recusa o que não é perfil', () => {
  const p = fazer(300, [[30, 200]]); p.musica[500] = null; p.musica[501] = NaN; p.inicio[3] = 'x'; p.fim.length -= 40; p.duration = Infinity; delete p.hop;
  perto(decidir(p, { sensitivity: NaN, minSong: undefined, maxGap: null }), [[30, 200]]);
  assert.deepEqual(decidir({ musica: [], inicio: [], fim: [] }), []); assert.deepEqual(decidir({ musica: [99], inicio: [0], fim: [0], duration: .16 }), []);
  for (const x of [null, {}, [], { musica: 'abc', inicio: [], fim: [] }]) assert.throws(() => decidir(x), TypeError);
});
test('perfis sorteados: sempre em ordem, sem sobrepor, dentro da gravação, sem mudar a entrada', () => {
  let s = 7; const r = () => (s = s * 48271 % 2147483647) / 2147483647;
  for (let k = 0; k < 200; k++) {
    const n = 1 + Math.floor(r() * 6000), v = z => { let a = 50; return Array.from({ length: n }, () => Math.round(a = Math.min(100, Math.max(0, a + (r() - .5) * z)))); };
    const p = { hop: HOP, duration: n * HOP, musica: v(30), inicio: v(90), fim: v(90) }, antes = JSON.stringify(p), o = decidir(p, { sensitivity: r(), minSong: r() * 60, maxGap: r() * 20 });
    let f = 0; for (const t of o) { assert.ok(t.start >= f && t.end > t.start && t.end <= n * HOP + .01, JSON.stringify(o)); f = t.end; } assert.equal(JSON.stringify(p), antes);
  }
});
test('3 h em menos de 200 ms', () => {
  const m = Array.from({ length: 40 }, (_, i) => [i * 260 + 20, i * 260 + 220]), p = fazer(10800, m); decidir(p); const t = performance.now(), r = decidir(p); assert.ok(performance.now() - t < 200); assert.equal(r.length, 40);
});

/* ---------- com áudio ---------- */
const pronto = disponivel() || 'sem o ambiente de cortes';
test('perfil: ouve um arquivo de verdade, mostra o andamento e o som atrasado fica no lugar', { skip: pronto !== true && pronto, timeout: 120_000 }, async () => {
  const d = mkdtempSync(path.join(tmpdir(), 'cortes-')), f = path.join(d, 'ensaio.mkv'), ff = process.env.BM_FFMPEG || 'ffmpeg';
  try {
    // 100 s de acordes com batida (sintetizados aqui), som começando 5 s depois do vídeo
    const nota = (f0, i) => `0.12*sin(2*PI*${f0}*t*(1+0.122*mod(floor(t/2)\\,3)))*exp(-${i}*mod(t\\,0.5))`;
    execFileSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=64x64:r=5:d=110', '-itsoffset', '5', '-f', 'lavfi', '-i', `aevalsrc=${[110, 220, 277.2, 329.6, 440].map((x, i) => nota(x, i + 1)).join('+')}+0.3*random(0)*exp(-30*mod(t\\,0.5)):s=44100:d=100`,
      '-c:v', 'mpeg4', '-c:a', 'aac', f]);
    const passos = [], p = await perfil(f, { aoAndar: (t, x) => passos.push(x) });
    assert.equal(p.musica.length, p.volume.length); assert.ok(Math.abs(p.duration - 105) < 1 || Math.abs(p.duration - 110) < 1, String(p.duration)); assert.ok(passos.length > 2 && passos.every((x, i) => x >= 0 && x <= 1 && (!i || x >= passos[i - 1])));
    const som = p.volume.findIndex(v => v > Math.max(...p.volume) - 30) * p.hop; assert.ok(Math.abs(som - 5) < .5, `som em ${som}`); assert.ok(Array.isArray(decidir(p)));
    await assert.rejects(perfil(f, { signal: AbortSignal.timeout(300) })); await assert.rejects(perfil(path.join(d, 'nada.mp4')), /não encontrado/);
    writeFileSync(path.join(d, 'lista.mp4'), '#EXTM3U\n#EXTINF:10,\nensaio.mkv\n'); await assert.rejects(perfil(path.join(d, 'lista.mp4')), /cortes: /);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
