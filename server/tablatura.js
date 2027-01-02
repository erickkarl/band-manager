// Transforma o rascunho em texto (alphaTex) escrito pelo módulo de áudio em um arquivo Guitar Pro.
// Assim ele abre no app, no Guitar Pro, no MuseScore e no TuxGuitar, e pode ser corrigido por qualquer pessoa.
import fs from 'node:fs';
import { createRequire } from 'node:module';

let at;
export function toGp(file, about) {
  if (fs.statSync(file).size > 3e6) throw new Error('O rascunho da tablatura ficou grande demais.');
  return texToGp(fs.readFileSync(file, 'utf8'), { subtitle: 'Rascunho automático, falta conferir', ...about });
}
/** alphaTex para Guitar Pro. Devolve null quando só há pausas, que não ajudam ninguém. */
export function texToGp(tex, { title, artist, subtitle = '' }) {
  at ||= createRequire(import.meta.url)('@coderline/alphatab');
  const settings = new at.Settings(), read = new at.importer.AlphaTexImporter();
  read.initFromString(tex, settings);
  const score = read.readScore();
  if (!score.tracks.some((t) => t.staves.some((s) => s.bars.some((b) => b.voices.some((v) => v.beats.some((x) => x.notes.length)))))) return null;
  // Baixo se escreve na clave de fá; sem isso as notas ficam penduradas muito abaixo da pauta.
  for (const s of score.tracks.flatMap((t) => t.staves)) if (!s.isPercussion && s.tuning.length && Math.max(...s.tuning) <= 48) for (const b of s.bars) if (b.clef === at.model.Clef.G2) b.clef = at.model.Clef.F4;
  score.title = title; score.artist = artist; score.subTitle = subtitle;
  return Buffer.from(new at.exporter.Gp7Exporter().export(score, settings));
}
