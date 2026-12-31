// Faz de conta que é o Claude Code: FALSO_MODO escolhe o que acontece. Grava os argumentos em FALSO_DIARIO.
import fs from 'node:fs'
import { spawn } from 'node:child_process'
const modo = process.env.FALSO_MODO, a = process.argv.slice(2); let texto = ''
for await (const b of process.stdin) texto += b
fs.appendFileSync(process.env.FALSO_DIARIO, JSON.stringify({ a, env: Object.keys(process.env), cwd: fs.readdirSync('.'), sistema: fs.readFileSync(a[a.indexOf('--system-prompt-file') + 1], 'utf8').slice(0, 2000), texto }) + '\n')
const fim = (o, c = 0) => { process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, ...o })); process.exitCode = c }
// conversa com o servidor de ferramentas de verdade, como o Claude Code faz
async function ferramenta(nome, args) {
  const c = JSON.parse(fs.readFileSync(a[a.indexOf('--mcp-config') + 1], 'utf8')).mcpServers.fila, p = spawn(c.command, c.args, { env: { ...process.env, ...c.env }, stdio: ['pipe', 'pipe', 'inherit'] })
  const l = []; let resto = ''; p.stdout.on('data', b => { resto += b; const v = resto.split('\n'); resto = v.pop(); l.push(...v.map(x => JSON.parse(x))) })
  const espera = async id => { for (let i = 0; i < 400; i++) { const r = l.find(x => x.id === id); if (r) return r.result; await new Promise(r => setTimeout(r, 25)) } throw new Error('sem resposta da ferramenta') }
  const manda = o => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n')
  manda({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }); await espera(1); manda({ method: 'notifications/initialized' })
  manda({ id: 2, method: 'tools/list' }); const nomes = (await espera(2)).tools.map(t => t.name)
  manda({ id: 3, method: 'tools/call', params: { name: nome, arguments: args } }); const r = await espera(3); p.kill(); return { nomes, texto: r.content[0].text }
}
if (modo === 'limite') fim({ is_error: true, result: "You've hit your session limit · resets 3:45pm" }, 1)
else if (modo === 'login') fim({ is_error: true, result: 'Not logged in · Please run /login' }, 1)
else if (modo === 'lixo') process.stdout.write('isto não é JSON {{{')
else if (modo === 'trava') { spawn(process.execPath, ['-e', `setInterval(()=>require('fs').writeFileSync(${JSON.stringify(process.env.FALSO_NETO)},String(Date.now())),100)`], { stdio: 'inherit' }); process.on('SIGTERM', () => {}); setInterval(() => {}, 1000) } // teimoso, com um filho
else if (modo === 'invalido') fim({ structured_output: { referencia: { title: 'X' }, estrutura: 'nada', guias: 7 } })
else if (modo === 'identificar') { const r = await ferramenta('comparar', { trecho: '1', hipoteses: [process.env.FALSO_HIPOTESE] }); fs.appendFileSync(process.env.FALSO_DIARIO, JSON.stringify(r) + '\n'); const [title, artist] = process.env.FALSO_HIPOTESE.split('|'); fim({ structured_output: { resultados: [{ trecho: '1', title, artist, fonte: 'https://exemplo.com/nao-aberta', motivo: 'bate' }] } }) }
else if (modo === 'ficha') fim({ structured_output: JSON.parse(process.env.FALSO_FICHA) })
