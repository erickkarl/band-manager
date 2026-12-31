// Experimentar de verdade neste computador, sem a chave do Google: node test/local.js [pasta]
// O "Drive" é a pasta <pasta>/Drive/Banda de teste: solte um vídeo nela e o app o encontra. Os dados ficam guardados.
// Entrada: http://localhost:4396, usuário `teste`, senha `teste-local`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { folderDrive } from './drive-pasta.js';
import { makeWav, makeVideo } from './fixture.js';

const PORT = Number(process.env.PORT) || 4396, O = `http://localhost:${PORT}`, here = import.meta.dirname, dir = path.resolve(process.argv[2] || path.join(os.homedir(), 'Band Manager - teste')), band = path.join(dir, 'Drive', 'Banda de teste');
const first = !fs.existsSync(path.join(dir, 'dados', 'band.db'));
fs.mkdirSync(path.join(band, 'Gravações'), { recursive: true });
if (first) { // um ensaio de exemplo, só com sons sintéticos
  const wav = path.join(dir, 'exemplo.wav'), mp4 = path.join(dir, 'exemplo.mp4'); makeWav(wav); makeVideo(wav, mp4);
  fs.renameSync(mp4, path.join(band, 'Gravações', 'ensaio exemplo.mp4')); fs.rmSync(wav);
}
const google = await folderDrive(path.join(dir, 'Drive'), path.join(dir, 'drive.json'), PORT + 1);
const env = { ...process.env, PORT, HOST: '127.0.0.1', PUBLIC_URL: '', BM_DATA: path.join(dir, 'dados'), BM_QUEUE: path.join(dir, 'fila'), BM_GOOGLE_API: google.base, BM_GOOGLE_TOKEN: `${google.base}/token`, BM_GOOGLE_AUTH: `${google.base}/auth`, BM_VIGIA: '10000' };
// A escuta usa a placa de vídeo no Windows: aqui só com BM_OUVIR dito por quem roda.
env.BM_OUVIR ||= path.join(dir, 'sem-escuta.js');
const proc = spawn(process.execPath, ['server/index.js'], { cwd: path.join(here, '..'), env, stdio: 'inherit' });
process.on('exit', () => proc.kill()); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit());
proc.on('exit', (c) => process.exit(c ?? 1));
for (let i = 0; !(await fetch(O).then(() => true, () => false)); i++) { if (i > 60) throw new Error('O servidor não abriu.'); await new Promise((r) => setTimeout(r, 250)); }
if (first) {
  let cookie = '';
  const api = async (method, url, body) => { const r = await fetch(`${O}/api${url}`, { method, redirect: 'manual', headers: { origin: O, cookie, 'x-band': '1', ...(method !== 'GET' && { 'content-type': 'application/json' }) }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0]; if (r.status >= 400) throw new Error(`${url}: ${await r.text()}`); return /json/.test(r.headers.get('content-type')) ? r.json() : null; };
  await api('POST', '/setup', { band: 'Banda de teste', name: 'Teste', login: 'teste', pass: 'teste-local', instruments: ['guitarra', 'voz'] });
  await api('PATCH', '/google', { google_id: 'teste.apps.googleusercontent.com', google_secret: 'teste' });
  const s = new URL((await api('POST', '/drive/connect')).url).searchParams.get('state'); await api('GET', `/drive/callback?code=x&state=${s}`);
  await api('POST', '/drive/root', { id: [...google.files.values()].find((f) => f.at === band).id });
}
console.log(`\nPronto: ${O} (usuário teste, senha teste-local)\nSolte vídeos em: ${band}`);
