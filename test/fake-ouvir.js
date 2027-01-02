// Módulo de áudio de mentira: o 1º trecho canta a letra que já está no repertório, o 2º uma música nova, o 3º é instrumental.
import fs from 'node:fs';
import path from 'node:path';
// Rascunho de tablatura: um certo, um só com pausas, um fora da pasta e um instrumento que ninguém pediu.
export const escrever = async ({ faixas, analise, title }, { saida, aoAndar }) => {
  if (!analise.bpm || !title) throw new Error('faltou a análise');
  aoAndar?.('Escrevendo o baixo', 0.5);
  const save = (n, tex) => { const f = path.join(saida, `${n}.alphatex`); fs.writeFileSync(f, tex); return f; };
  const bass = '\\track "Baixo"\n\\instrument 33\n\\tuning G2 D2 A1 E1\n\\ts 4 4\n0.4.4 0.4.4 2.3.4 0.4.4 | 3.3.4 3.3.4 0.2.4 3.3.4';
  return Object.keys(faixas).map((k) => ({ instrumento: k, arquivo: save(k, k === 'baixo' ? bass : '\\track "X"\nr.1 | r.1'), confianca: 0.6, notas: 8, aviso: 'Oitavas podem estar trocadas' })).concat({ instrumento: 'baixo', arquivo: path.join(saida, '..', 'x.alphatex') }, { instrumento: 'tuba', arquivo: save('tuba', bass) });
};
export const disponivel = () => true;
const TEXT = ['a rua dorme cedo e eu acordo tarde a chuva lava o muro da cidade', 'quero ver o farol piscando no fim da estrada antes do dia nascer de novo', ''];
let stuck = process.env.BM_PARADO; // no teste, a primeira escuta trava e o app precisa tentar de novo sozinho
export const transcrever = async (file, parts, { aoAndar, signal } = {}) => { if (stuck) { stuck = ''; await new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))); } if (!fs.existsSync(file)) throw new Error('sem arquivo'); aoAndar?.('ouvindo', 0.5); return parts.map((p) => { const n = p.start < 120 ? 0 : p.start < 270 ? 1 : 2; return { ...p, text: TEXT[n], language: 'pt', confidence: 0.8, vocal: n < 2 }; }); };
export const analisar = async (file, { saida, aoAndar }) => {
  if (!saida) { // o som de um take: 4/4 a 120, Em C G D, com um acorde de ruído; o take de 99 s não tem acorde nenhum
    const dur = Math.round((fs.statSync(file).size - 44) / 176400); aoAndar?.('Ouvindo os acordes', 0.5);
    if (dur === 98 && !fs.existsSync(path.join(path.dirname(file), '..', '..', 'consertado'))) throw new Error('o módulo de áudio caiu');
    const beats = Array.from({ length: dur * 2 }, (_, i) => i / 2), chords = Array.from({ length: Math.floor(dur / 2) }, (_, i) => ({ start: i * 2, end: i * 2 + 2, chord: i === 5 ? 'C/G' : ['Em', 'C', 'G', 'D'][i % 4] }));
    return { duration: dur, bpm: 120, key: 'Em', time: '4/4', beats, downbeats: beats.filter((_, i) => i % 4 === 0), chords: dur === 99 ? [] : chords, stems: {}, confidence: { bpm: 0.9, key: 0.8, chords: 0.8 } };
  }
  aoAndar?.('Separando os instrumentos', 0.5);
  const stems = {};
  for (const n of ['voz', 'bateria', 'baixo']) { stems[n] = path.join(saida, `${n}.m4a`); fs.copyFileSync(file, stems[n]); }
  stems.fora = path.join(saida, '..', '..', 'fora.m4a'); // tem de ser recusado
  return { duration: 200, bpm: 119.6, key: 'Em', chords: Array.from({ length: 20 }, (_, i) => ({ start: i * 2.5, end: i * 2.5 + 2.5, chord: ['Em', 'C', 'G', 'D'][i % 4] })), beats: [0, 0.5, 1], stems, confidence: { bpm: 0.9, key: 0.8, chords: 0.6 } };
};
