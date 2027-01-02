import './ambiente.js';
import path from 'node:path';
import { on, need, serve } from './http.js';
import fs from 'node:fs';
import { DATA, get } from './db.js';
import { currentUser } from './contas.js';
import { bandCtx } from './acesso.js';
import { resume } from './jobs.js';
import { backup } from './copias.js';
import { makeRoom } from './espaco.js';
import './bandas.js';
import './ensaios.js';
import './repertorio.js';
import './notas.js';
import './tabs.js';
import './tabs-drive.js';

function authorize(ctx, access) {
  ctx.user = currentUser(ctx.req);
  if (access === 'open') return;
  need(ctx.user, 'Entre na sua conta.', 401);
  if (access === 'owner') need(ctx.user.owner, 'Só quem instalou o Band Manager pode fazer isso.', 403);
  if (access === 'member' || access === 'admin') bandCtx(ctx, Number(ctx.req.headers['x-band'] || ctx.q.get('band')), access === 'admin');
}
on('GET', '/api/health', 'open', () => ({ ok: Boolean(get('SELECT 1 AS n')) }));
serve({ port: Number(process.env.PORT || 4310), host: process.env.HOST || '127.0.0.1', dir: path.join(import.meta.dirname, '..', 'public'), mounts: { '/alphatab/': path.join(import.meta.dirname, '..', 'node_modules', '@coderline', 'alphatab', 'dist') }, authorize, ready });
/** Só depois de garantir a porta: um segundo Band Manager aberto por engano não mexe nos dados do primeiro. */
function ready() {
  for (const f of fs.readdirSync(DATA)) if (f.startsWith('envio-')) fs.rmSync(path.join(DATA, f), { force: true }); // envios interrompidos
  resume();
  backup();
  setInterval(backup, 6 * 3600_000).unref();
  setInterval(() => makeRoom().catch((e) => console.error('[espaço]', e.message)), 3600_000).unref();
}
