// Um arquivo Guitar Pro curto, escrito aqui mesmo, para testes e demonstração.
import { createRequire } from 'node:module';
const at = createRequire(import.meta.url)('@coderline/alphatab');
const TEX = `\\title "Rua Molhada"
\\artist "Os Exemplos"
\\tempo 96
.
\\track "Guitarra" "Gtr"
\\instrument 27
\\tuning E4 B3 G3 D3 A2 E2
\\ts 4 4
\\section "Introdução"
0.6.8 2.5.8 2.4.8 0.3.8 0.2.8 0.3.8 2.4.8 2.5.8 | 3.5.8 2.4.8 0.3.8 1.2.8 0.1.8 1.2.8 0.3.8 2.4.8 | 3.6.8 2.5.8 0.4.8 0.3.8 0.2.8 0.3.8 0.4.8 2.5.8 | 0.4.8 2.3.8 3.2.8 2.1.8 3.2.8 2.3.8 0.4.4 |
\\section "Refrão"
(0.6 2.5 2.4 0.3 0.2 0.1).2 (0.6 2.5 2.4 0.3 0.2 0.1).2 | (3.5 2.4 0.3 1.2 0.1).1 | (3.6 2.5 0.4 0.3 0.2 3.1).1 | (0.4 2.3 3.2 2.1).1
\\track "Baixo" "Bx"
\\instrument 33
\\tuning G2 D2 A1 E1
0.4.8 0.4.8 0.4.8 0.4.8 0.4.8 0.4.8 0.4.8 0.4.8 | 3.3.8 3.3.8 3.3.8 3.3.8 3.3.8 3.3.8 3.3.8 3.3.8 | 3.4.8 3.4.8 3.4.8 3.4.8 3.4.8 3.4.8 3.4.8 3.4.8 | 0.2.8 0.2.8 0.2.8 0.2.8 0.2.8 0.2.8 2.4.8 3.4.8 |
0.4.4 0.4.4 2.3.4 0.4.4 | 3.3.4 3.3.4 0.2.4 3.3.4 | 3.4.4 3.4.4 0.2.4 3.4.4 | 0.2.4 0.2.4 2.1.4 0.2.4
`;
export function makeGp() {
  const settings = new at.Settings(), imp = new at.importer.AlphaTexImporter();
  imp.initFromString(TEX, settings);
  return Buffer.from(new at.exporter.Gp7Exporter().export(imp.readScore(), settings));
}
