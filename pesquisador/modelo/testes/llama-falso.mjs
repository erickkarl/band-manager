// Faz o papel do llama-server. O arquivo do "modelo" é um JSON que diz como se comportar; cada abertura e pedido vira uma linha no diário.
import fs from 'node:fs';
import http from 'node:http';
const arg = n => process.argv[process.argv.indexOf(n) + 1];
const c = JSON.parse(fs.readFileSync(arg('-m'), 'utf8')), anotar = x => fs.appendFileSync(c.diario, JSON.stringify({ pid: process.pid, ...x }) + '\n');
const abertas = () => fs.readFileSync(c.diario, 'utf8').split('\n').filter(l => l.includes('"abriu"')).length;
anotar({ abriu: 1, args: process.argv.slice(2), token: process.env.SEGREDO_DO_SERVICO ?? null, nice: Number(fs.readFileSync('/proc/self/stat', 'utf8').split(') ')[1].split(' ')[16]) });
if (c.naoAbre) { console.error('arquivo de modelo estragado'); process.exit(1); }
let juntos = 0, pensar;
http.createServer(async (q, r) => {
  if (q.url === '/health') return r.writeHead(200).end('{}');
  if (q.headers.authorization !== `Bearer ${process.env.LLAMA_API_KEY}` || !process.env.LLAMA_API_KEY) return r.writeHead(401).end('{}');
  let b = ''; for await (const d of q) b += d;
  const p = JSON.parse(b), json = o => r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o));
  if (q.url === '/apply-template') { pensar = p.chat_template_kwargs?.enable_thinking; return json({ prompt: p.messages.map(m => m.content).join('\n') }); }
  const texto = p.prompt.split('\n').pop();
  anotar({ pedido: texto, juntos: ++juntos, esquema: p.json_schema, pensar });
  if (texto === 'morra' && abertas() <= (c.mortes ?? 1)) process.exit(9);
  let foi = false; r.on('close', () => { if (!foi) { juntos--; anotar({ cancelado: texto }); } });
  await new Promise(ok => setTimeout(ok, texto === 'demore' ? 60_000 : 40));
  if (r.destroyed) return;
  foi = true; juntos--;
  const content = texto === 'torto' ? '{"nota":' : texto === 'fora' ? '{"nota":"dez"}' : JSON.stringify({ nota: 7 });
  json({ content, stop_type: texto === 'longo' ? 'limit' : 'eos' });
}).listen(Number(arg('--port')), arg('--host'));
