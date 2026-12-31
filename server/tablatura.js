// Transforma o rascunho em texto (alphaTex) escrito pelo módulo de áudio em um arquivo Guitar Pro.
// Assim ele abre no app, no Guitar Pro, no MuseScore e no TuxGuitar, e pode ser corrigido por qualquer pessoa.
import fs from 'node:fs';
import { createRequire } from 'node:module';

let at;
export function toGp(file, { title, artist }) {
  if (fs.statSync(file).size > 3e6) throw new Error('O rascunho da tablatura ficou grande demais.');
  at ||= createRequire(import.meta.url)('@coderline/alphatab');
  const settings = new at.Settings(), read = new at.importer.AlphaTexImporter();
  read.initFromString(fs.readFileSync(file, 'utf8'), settings);
  const score = read.readScore();
  if (!score.tracks.some((t) => t.staves.some((s) => s.bars.some((b) => b.voices.some((v) => v.beats.some((x) => x.notes.length)))))) return null; // só pausas não ajuda ninguém
  score.title = title; score.artist = artist; score.subTitle = 'Rascunho automático, falta conferir';
  return Buffer.from(new at.exporter.Gp7Exporter().export(score, settings));
}
