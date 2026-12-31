// Motor "claude": Claude Code sem tela (`claude -p`), quando o dono pôs um token. Sem terminal e sem ler arquivos: as
// únicas ferramentas são a busca na web e as de ferramentas.mjs. https://code.claude.com/docs/en/headless
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'

const ESTADO = () => path.resolve(process.env.BM_ESTADO || path.join(import.meta.dirname, 'estado'))
const token = () => process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.ANTHROPIC_API_KEY || ''
const marca = () => crypto.createHash('sha256').update(token()).digest('hex').slice(0, 12)
const arquivo = () => path.join(ESTADO(), 'claude.json')
const lerPausa = () => { try { return JSON.parse(fs.readFileSync(arquivo(), 'utf8')) } catch { return {} } }

export class ErroClaude extends Error { constructor(tipo, m) { super(m); this.tipo = tipo } }

/** Por que não dá para usar agora, ou "" se dá. Token novo zera a pausa. */
export function impedimento() {
  if (!token()) return 'sem token'
  const p = lerPausa(); return p.chave === marca() && p.ate > Date.now() ? `em pausa até ${new Date(p.ate).toISOString()} (${p.motivo})` : ''
}
export const disponivel = () => !impedimento()

const HORA = 3600e3
const PAUSAS = { limite: [2 * HORA, 6 * HORA], login: [6 * HORA, 24 * HORA], cheio: [10 * 60e3, HORA], ausente: [HORA, HORA] }
function pausar(tipo) {
  const [ini, max] = PAUSAS[tipo], p = lerPausa(), seguidas = p.chave === marca() && p.motivo === tipo ? (p.seguidas ?? 0) + 1 : 0
  fs.mkdirSync(ESTADO(), { recursive: true })
  fs.writeFileSync(arquivo(), JSON.stringify({ chave: marca(), motivo: tipo, seguidas, ate: Date.now() + Math.min(max, ini * 2 ** seguidas) }))
}
export function classificar(t, status) {
  if (/hit your .{0,40}(limit|budget)|usage limit|spend limit|usage credits|credit balance|request rejected \(429\)|group's budget/i.test(t) || status === 429) return 'limite'
  if (/not logged in|authentication|authenticate|invalid (api key|auth token)|oauth|login (expired|not accepted)|please run \/login|does not have access to claude/i.test(t) || status === 401 || status === 403) return 'login'
  if (/overloaded|high load|temporarily limiting|\b(500|502|503|529)\b/i.test(t) || status >= 500) return 'cheio'
  return 'outro'
}

const matar = (p, s) => { try { process.platform === 'win32' ? p.kill(s) : process.kill(-p.pid, s) } catch {} }

/** Pergunta e devolve o objeto no formato pedido. Lança ErroClaude; limite e login também pausam o motor por horas. */
export async function perguntar({ sistema, texto, esquema, ferramentas = [], arquivoPedido = '', registro = '', prazo = 12 * 60e3, voltas = 40 }, { signal } = {}) {
  const pausa = impedimento(); if (pausa) throw new ErroClaude('pausa', pausa)
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-')) // pasta vazia: nada de configuração, memória ou arquivos
  const bin = process.env.BM_CLAUDE_BIN || 'claude', js = /\.m?js$/.test(bin)
  const mcp = { mcpServers: { fila: { command: process.execPath, args: ['--no-warnings', path.join(import.meta.dirname, 'ferramentas.mjs')], env: { BM_PEDIDO: arquivoPedido, BM_REGISTRO: registro, BM_SO: ferramentas.join(), BM_LETRAS: process.env.BM_LETRAS ?? '', BM_ESTADO: ESTADO(), HOME: casa } } } }
  fs.writeFileSync(path.join(casa, 'sistema.md'), sistema); fs.writeFileSync(path.join(casa, 'mcp.json'), JSON.stringify(mcp)); fs.mkdirSync(path.join(casa, 'vazia'))
  const args = ['-p', '--output-format', 'json', '--model', process.env.BM_CLAUDE_MODELO || 'sonnet', '--max-turns', String(voltas), '--system-prompt-file', path.join(casa, 'sistema.md'), '--json-schema', JSON.stringify(esquema),
    '--tools', 'WebSearch', '--allowedTools', ['WebSearch', ...ferramentas.map(f => 'mcp__fila__' + f)].join(), '--permission-mode', 'dontAsk', '--strict-mcp-config', '--mcp-config', path.join(casa, 'mcp.json'), '--disable-slash-commands', '--no-session-persistence']
  if (process.env.ANTHROPIC_API_KEY && !process.env.CLAUDE_CODE_OAUTH_TOKEN) args.push('--max-budget-usd', process.env.BM_CLAUDE_USD || '0.50') // chave cobra por uso: teto por pedido
  // só o necessário: o resto do ambiente do serviço não vai para o processo
  const env = { PATH: process.env.PATH, HOME: casa, CLAUDE_CONFIG_DIR: path.join(casa, 'config'), TMPDIR: casa, LANG: 'C.UTF-8', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
  for (const k of ['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'SystemRoot', ...Object.keys(process.env).filter(k => k.startsWith('FALSO_'))]) if (process.env[k]) env[k] = process.env[k]
  if (env.CLAUDE_CODE_OAUTH_TOKEN) delete env.ANTHROPIC_API_KEY
  try {
    const { codigo, saida, erro, motivo } = await new Promise(ok => {
      // detached: vira líder do próprio grupo, e o grupo inteiro (com o servidor de ferramentas) morre junto
      const p = spawn(js ? process.execPath : bin, js ? [bin, ...args] : args, { cwd: path.join(casa, 'vazia'), env, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] })
      let saida = '', erro = '', motivo = '', forca, fim = false
      const parar = m => { if (motivo || fim) return; motivo = m; matar(p, 'SIGTERM'); forca = setTimeout(() => matar(p, 'SIGKILL'), 3000) }
      const relogio = setTimeout(parar, prazo, 'tempo'), cancelar = () => parar('cancelado')
      signal?.aborted ? cancelar() : signal?.addEventListener('abort', cancelar, { once: true })
      const acabar = o => { if (fim) return; fim = true; clearTimeout(relogio); clearTimeout(forca); signal?.removeEventListener('abort', cancelar); matar(p, 'SIGKILL'); ok({ saida, erro, motivo, ...o }) }
      p.stdout.on('data', b => { saida += b; if (saida.length > 5e6) parar('formato') }); p.stderr.on('data', b => { erro = (erro + b).slice(-4000) })
      p.on('error', e => acabar({ codigo: -1, motivo: e.code === 'ENOENT' ? 'ausente' : 'outro', erro: e.message }))
      p.on('exit', c => setTimeout(acabar, 200, { codigo: c })) // um neto com a saída aberta não pode prender a espera
      p.on('close', c => acabar({ codigo: c }))
      p.stdin.on('error', () => {}); p.stdin.end(texto)
    })
    if (motivo === 'ausente') { pausar('ausente'); throw new ErroClaude('ausente', 'o comando claude não está instalado') }
    if (motivo) throw new ErroClaude(motivo, motivo === 'tempo' ? `passou de ${Math.round(prazo / 1000)} s` : erro || motivo)
    let r = null; try { r = JSON.parse(saida) } catch {}
    if (Array.isArray(r)) r = r.findLast(x => x?.type === 'result') ?? null
    if (codigo !== 0 || r?.is_error) {
      const t = `${typeof r?.result === 'string' ? r.result : r ? '' : saida.slice(-2000)} ${(r?.errors ?? []).join?.(' ') ?? ''} ${erro}`.trim(), tipo = classificar(t, r?.api_error_status)
      if (PAUSAS[tipo]) pausar(tipo)
      throw new ErroClaude(tipo, (t || r?.subtype || 'saiu com ' + codigo).slice(0, 300))
    }
    fs.rmSync(arquivo(), { force: true })
    let o = r?.structured_output
    if (!o && typeof r?.result === 'string') try { o = JSON.parse(r.result.replace(/^[^{]*/, '').replace(/[^}]*$/, '')) } catch {}
    if (!o || typeof o !== 'object') throw new ErroClaude('formato', 'resposta fora do formato')
    return o
  } finally { fs.rmSync(casa, { recursive: true, force: true, maxRetries: 3 }) }
}
