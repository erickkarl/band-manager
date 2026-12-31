// node medir.mjs <saida.json> [guias|musicas|videos ...]   usa as variáveis de local.mjs; BM_LEVA=2 ou 3 troca os casos, BM_ATE=n para no enésimo
import fs from 'node:fs';
import { perguntar, encerrar, medir } from '../../local.mjs';
import * as P from '../pedidos.mjs';
import * as C from './casos.mjs';

const [saida, ...quais] = process.argv.slice(2), tempos = [], r = { modelo: process.env.BM_MODELO?.split('/').pop(), guias: [], musicas: [], videos: [] };
let pico = 0, ultimo;
medir(x => {
  ultimo = x;
  try { const s = fs.readFileSync(`/proc/${x.pid}/status`, 'utf8'); pico = Math.max(pico, Number(/VmHWM:\s+(\d+)/.exec(s)[1]) / 1024); r.anonima = Number(/RssAnon:\s+(\d+)/.exec(s)[1]) / 1024; } catch { /* fora do Linux não mede */ }
});
const um = async (tipo, caso, pedido) => {
  const t = performance.now(), o = { nome: caso.nome };
  try { o.resposta = await perguntar(pedido); } catch (e) { o.erro = e.message; }
  o.s = (performance.now() - t) / 1000;
  if (!o.erro) { o.saida = ultimo.saida; o.entrada = ultimo.entrada; o.tps = ultimo.tempos?.predicted_per_second; o.lendo = ultimo.tempos?.prompt_per_second; }
  tempos.push([tipo, o.s]); r[tipo].push(o); fs.writeFileSync(saida, JSON.stringify(r, null, 1)); return o;   // grava a cada caso: a bancada pode ser interrompida
};
const lote = n => (C[n + (process.env.BM_LEVA ?? '')] ?? C[n]).slice(0, Number(process.env.BM_ATE) || 99);   // guias só têm uma leva
const quer = t => !quais.length || quais.includes(t);
if (quer('guias')) for (const c of lote('guias')) {
  const o = await um('guias', c, P.pedidoGuia(c));
  if (o.resposta) { const l = P.lerGuia(c, o.resposta); o.final = { resumo: l.resumo, dicas: l.dicas }; o.cortes = l.cortes; o.textos = o.resposta.dicas.length + 1; }
}
if (quer('musicas')) for (const c of lote('musicas')) { const o = await um('musicas', c, P.pedidoQualMusica(c)); o.certa = c.certa; o.semConferir = P.lerQualMusica(o.resposta) + 1; o.deu = P.lerQualMusica(o.resposta, c) + 1; o.ok = o.deu === c.certa; }
if (quer('videos')) for (const c of lote('videos')) { const o = await um('videos', c, P.pedidoAula(c)); o.certa = c.aula; o.semConferir = P.lerAula(o.resposta, c.instrumento); o.deu = P.lerAula(o.resposta, c.instrumento, c); o.ok = o.deu === c.aula; }
await encerrar();
const media = l => l.length ? +(l.reduce((a, b) => a + b, 0) / l.length).toFixed(1) : null, seg = t => tempos.filter(x => x[0] === t).map(x => x[1]);
r.resumo = {
  modelo: r.modelo, picoMB: Math.round(pico), anonimaMB: Math.round(r.anonima ?? 0), erros: [...r.guias, ...r.musicas, ...r.videos].filter(x => x.erro).length,
  tokensPorSegundo: media([...r.guias, ...r.musicas, ...r.videos].map(x => x.tps).filter(Boolean)), lendoPorSegundo: media([...r.guias, ...r.musicas, ...r.videos].map(x => x.lendo).filter(Boolean)),
  guias: { textos: r.guias.reduce((a, x) => a + (x.textos ?? 0), 0), cortados: r.guias.reduce((a, x) => a + (x.cortes?.length ?? 0), 0), s: media(seg('guias')), maior: +Math.max(0, ...seg('guias')).toFixed(1) },
  musicas: { ok: r.musicas.filter(x => x.ok).length, de: r.musicas.length, inventou: r.musicas.filter(x => x.deu && x.deu !== x.certa).length, okSemConferir: r.musicas.filter(x => x.semConferir === x.certa).length, s: media(seg('musicas')) },
  videos: { ok: r.videos.filter(x => x.ok).length, de: r.videos.length, aceitouErrado: r.videos.filter(x => x.deu && !x.certa).length, okSemConferir: r.videos.filter(x => x.semConferir === x.certa).length, s: media(seg('videos')) },
};
fs.writeFileSync(saida, JSON.stringify(r, null, 1));
console.log(JSON.stringify(r.resumo));
