// Contas, sessões e senhas.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { get, run } from './db.js';
import { Fail, need, text } from './http.js';

export const DAY = 86400_000;
const scrypt = promisify(crypto.scrypt);
export const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const token = () => crypto.randomBytes(32).toString('base64url');

export async function hashPass(pass) {
  need(pass.length >= 8 && pass.length <= 200, 'A senha precisa de 8 caracteres ou mais.');
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(pass, salt, 64)).toString('hex')}`;
}
export async function checkPass(pass, stored) {
  const [salt, hash] = stored.split(':');
  return crypto.timingSafeEqual(await scrypt(String(pass ?? '').slice(0, 200), Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}
const DUMMY = await hashPass(token());

const cookie = (req) => /(?:^|;\s*)bm=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
export function startSession(req, res, userId) {
  const t = token();
  run('DELETE FROM sessions WHERE expires < ?', Date.now());
  run('INSERT INTO sessions (hash, user_id, expires) VALUES (?, ?, ?)', sha(t), userId, Date.now() + 60 * DAY);
  const secure = req.headers['x-forwarded-proto']?.split(',')[0].trim() === 'https' ? '; Secure' : '';
  res.setHeader('set-cookie', `bm=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 86400}${secure}`);
}
export function endSession(req, res) {
  run('DELETE FROM sessions WHERE hash = ?', sha(cookie(req)));
  res.setHeader('set-cookie', 'bm=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}
export const currentUser = (req) => {
  const c = cookie(req);
  return c ? get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires > ?', sha(c), Date.now()) : null;
};
export async function createUser(b, owner = 0) {
  const name = text(b.name, 60), login = text(b.login, 60).toLowerCase();
  need(name, 'Escreva seu nome.');
  need(/^[\w.@+-]{3,}$/.test(login), 'O usuário precisa de 3 letras ou mais, sem espaços.');
  const hash = await hashPass(String(b.pass ?? ''));
  need(!get('SELECT 1 FROM users WHERE login = ?', login), 'Este usuário já existe. Escolha outro.', 409);
  return Number(run('INSERT INTO users (name, login, pass, owner) VALUES (?, ?, ?, ?)', name, login, hash, owner).lastInsertRowid);
}
export const isLocal = (req) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '') && !req.headers['x-forwarded-for'] && !req.headers['cf-connecting-ip'];

const failures = new Map(); // tentativas de login por usuário e por origem
function throttle(key, max) {
  const f = failures.get(key);
  if (f && f.until < Date.now()) failures.delete(key);
  else need(!f || f.n < max, 'Muitas tentativas. Espere 10 minutos e tente de novo.', 429);
}
const count = (key) => { const f = failures.get(key) || { n: 0 }; failures.set(key, { n: f.n + 1, until: Date.now() + 600_000 }); };
const uncount = (key) => { const f = failures.get(key); if (f && --f.n <= 0) failures.delete(key); };
setInterval(() => { for (const [k, f] of failures) if (f.until < Date.now()) failures.delete(k); }, 600_000).unref();
/** Endereço de quem chama. O cabeçalho só vale vindo do túnel deste computador, que põe o endereço real no fim. */
export function clientIp(req) {
  const peer = req.socket.remoteAddress || '';
  if (!/^(::1|(::ffff:)?127\.\d+\.\d+\.\d+)$/.test(peer)) return peer;
  return network(String(req.headers['x-forwarded-for']?.split(',').at(-1) || peer).trim().slice(0, 60));
}
/** Uma casa ou servidor com IPv6 tem 2^64 endereços: conta como uma origem só. */
export function network(ip) {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [a, b] = ip.split('::').map((s) => s.split(':').filter(Boolean));
  return [...a, ...(b ? [...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : [])].slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(':');
}
export async function login(req, res, body) {
  const name = text(body.login, 60).toLowerCase(), ip = clientIp(req), pair = `${name}|${ip}`;
  // Por pessoa e origem, para que um estranho não consiga trancar a conta de alguém da banda.
  const keys = ['p' + pair, 'u' + name, 'i' + ip];
  [8, 60, 40].forEach((max, i) => throttle(keys[i], max));
  keys.forEach(count); // conta antes de conferir, que demora: senão várias tentativas juntas passariam
  const u = get('SELECT * FROM users WHERE login = ?', name), ok = await checkPass(body.pass, u?.pass || DUMMY);
  if (!u || !ok) throw new Fail(401, 'Usuário ou senha incorretos.');
  keys.forEach(uncount); failures.delete(keys[0]);
  startSession(req, res, u.id);
}
