// node testes/abre_tex.mjs <arquivo.alphatex> <pasta do @coderline/alphatab> : abre no alphaTab, exporta .gp e reabre
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
const at = createRequire(import.meta.url)(path.resolve(process.argv[3]));
const s = new at.Settings(), i = new at.importer.AlphaTexImporter();
i.logErrors = true;
i.initFromString(readFileSync(process.argv[2], 'utf8'), s);
let score;
try { score = i.readScore(); } catch (e) {
  const d = [...(i.lexerDiagnostics ?? []), ...(i.parserDiagnostics ?? []), ...(i.semanticDiagnostics ?? [])];
  console.error(e.message, JSON.stringify(d.slice(0, 5))); process.exit(1);
}
const avisos = [...i.lexerDiagnostics, ...i.parserDiagnostics, ...i.semanticDiagnostics].map(d => d.message);
const gp = new at.exporter.Gp7Exporter().export(score, s);
if (process.argv[4]) writeFileSync(process.argv[4], gp);
const dois = at.importer.ScoreLoader.loadScoreFromBytes(gp, s);
const ver = sc => sc.tracks.map(t => {
  const st = t.staves[0]; let notas = 0, errados = 0;
  for (const b of st.bars) for (const v of b.voices) {
    let soma = 0; for (const be of v.beats) { soma += be.playbackDuration; if (!be.isRest) notas += be.notes.filter(n => !n.isTieDestination).length; }
    if (v.beats.length && soma !== b.masterBar.calculateDuration()) errados++;
  }
  return { nome: t.name, afinacao: st.stringTuning.pitches, transp: st.displayTranspositionPitch, clave: st.bars[0].clef, compassos: st.bars.length, notas, compassosErrados: errados };
});
console.log(JSON.stringify({ avisos: [...new Set(avisos)], original: ver(score), gp: ver(dois) }));
