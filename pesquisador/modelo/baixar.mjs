// Baixa o modelo escolhido (peso.json: endereço fixado por commit, tamanho e SHA-256).  node baixar.mjs [pasta]
// Só grava com o nome final depois de conferir a soma; o que já está lá e confere não é baixado de novo.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { createHash } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

const soma = async arq => { const h = createHash('sha256'); for await (const b of fs.createReadStream(arq, { highWaterMark: 1 << 20 })) h.update(b); return h.digest('hex'); };

// https puro: neste arquivo de 4 GB o fetch do Node ficou em 0,9 MB/s, e assim passou de 25 MB/s na mesma máquina
const abrir = (url, voltas = 5) => new Promise((ok, erro) => {
  const q = (url.startsWith('http:') ? http : https).get(url, { headers: { 'user-agent': 'BandManager/0.2' } }, r => {
    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && voltas) { r.resume(); return ok(abrir(new URL(r.headers.location, url).href, voltas - 1)); }
    if (r.statusCode !== 200) { r.resume(); return erro(new Error(`o endereço respondeu ${r.statusCode}`)); }
    ok(r);
  });
  q.on('error', erro).setTimeout(60_000, () => q.destroy(new Error('a conexão parou')));
});

export async function baixar(pasta, peso, avisar = () => {}) {
  const arq = path.join(pasta, peso.arquivo), parte = arq + '.parte';
  if (fs.existsSync(arq)) {
    if (fs.statSync(arq).size === peso.bytes && await soma(arq) === peso.sha256) return { arq, novo: false };
    throw new Error(`${arq} já existe e não confere com o esperado: apague e rode de novo`);
  }
  fs.mkdirSync(pasta, { recursive: true });
  const r = await abrir(peso.url);
  const h = createHash('sha256'); let n = 0, dito = 0;
  try {
    await pipeline(r, new Transform({ transform(b, _, ok) {
      h.update(b); n += b.length;
      if (n > peso.bytes) return ok(new Error('o arquivo é maior do que o esperado'));
      const p = Math.floor(n / peso.bytes * 10); if (p > dito) avisar(`${(dito = p) * 10}%`);
      ok(null, b);
    } }), fs.createWriteStream(parte));
    if (h.digest('hex') !== peso.sha256) throw new Error('a soma SHA-256 não confere: arquivo descartado');
  } catch (e) { fs.rmSync(parte, { force: true }); throw e; }
  fs.renameSync(parte, arq);
  return { arq, novo: true };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const peso = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'peso.json'), 'utf8'));
  const { arq, novo } = await baixar(path.resolve(process.argv[2] ?? path.join(import.meta.dirname, 'pesos')), peso, t => console.log(t));
  console.log(`${novo ? 'baixado e conferido' : 'já estava lá e confere'}: ${arq}`);
}
