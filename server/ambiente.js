// Lê data/config.env, se existir, antes de todo o resto. O que já está no ambiente vale mais.
import path from 'node:path';

const file = path.join(process.env.BM_DATA || path.join(import.meta.dirname, '..', 'data'), 'config.env');
try { process.loadEnvFile(file); } catch (e) { if (e.code !== 'ENOENT') console.error(`Não deu para ler ${file}: ${e.message}`); }
if (process.env.PUBLIC_URL) process.env.PUBLIC_URL = process.env.PUBLIC_URL.trim().replace(/\/+$/, '');
