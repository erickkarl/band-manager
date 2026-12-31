"""Mede transcrever() do jeito que o app usa: a letra ouvida basta para achar a música certa entre todas? Instrumental fica calado?
Uso: python -m bancada.leve <saida.json> <pt|en|es|instr>:<medio|pesado>[:de:até]...   (dados/ensaio, feito por ensaio.py e material.py)"""
import json, re, resource, sys, time, unicodedata
from pathlib import Path
import numpy as np, soundfile as sf
from bancada.letras.pt import LETRAS
from ouvir import audio
from ouvir.separar import nucleos
from ouvir.transcrever import transcrever
D = Path(__file__).resolve().parent / "dados"

# mesma regra de matchLyrics (server/pesquisa.js)
def palavras(s):
    s = "".join(c for c in unicodedata.normalize("NFD", re.sub(r"\[[^\]]*\]", " ", s).lower()) if not unicodedata.combining(c)); return [w for w in re.split(r"[^\w]+|_", s) if w]
def trios(s): w = palavras(s); return {tuple(w[i:i + 3]) for i in range(len(w) - 2)}
def acervo():
    r = {f"pt/{k}": v if isinstance(v, str) else v[-1] for k, v in LETRAS.items()}
    for l in ("en", "es"):
        f = D / f"jam-alt/subsets/{l}/metadata.jsonl"
        if f.exists(): r.update({f"{l}/{j['name']}": j["text"] for j in map(json.loads, open(f, encoding="utf8"))})
    return {k: trios(v) for k, v in r.items()}
def achar(texto, G):
    h = trios(texto); s = sorted(((len(h & g), k) for k, g in G.items()), reverse=True); (n, k), (m, _) = s[0], s[1]
    return (k if len(h) >= 6 and n >= 5 and n / len(h) >= .15 and m * 2 <= n else None), n, round(n / max(1, len(h)), 2)

def resumo(R, G):
    for g in sorted({(k.split("/")[0], k.split("/")[1]) for k in R}):
        v = {k: r for k, r in R.items() if tuple(k.split("/")[:2]) == g}; q = {k: achar(r["text"], G) for k, r in v.items()}
        certo = sum(a[0] == f"{g[0]}/{k.split('/', 2)[2]}" for k, a in q.items()); errado = sum(a[0] is not None for a in q.values()) - certo
        print(*g, f"músicas {len(v)} reconhecidas {certo} trocadas {errado} com texto {sum(bool(r['text']) for r in v.values())}",
              f"palavras {sum(len(palavras(r['text'])) for r in v.values()) / len(v):.0f} trios certos {sorted(a[1] for a in q.values())} idioma certo {sum(r['language'] == g[0] for r in v.values())}",
              f"s por música {sum(r['t'] for r in v.values()) / len(v):.0f} (processador/núcleos {sum(r['tc'] for r in v.values()) / len(v):.0f})", flush=True)

if __name__ == "__main__":
    G = acervo()
    if len(sys.argv) == 2: resumo(json.load(open(sys.argv[1], encoding="utf8")), G); sys.exit()
    # um ensaio só com todas as músicas emendadas, como o app faz: os modelos carregam uma vez
    ks, tr, t = [], [], 0.0; sai = Path(sys.argv[1]); som = sai.with_suffix(".wav")
    with sf.SoundFile(som, "w", 44100, 1) as w:
        for g in sys.argv[2:]:
            l, n, *q = g.split(":")
            for p in sorted((D / "ensaio" / l).glob(f"*/{n}.m4a"))[slice(*map(int, q))] if q else sorted((D / "ensaio" / l).glob(f"*/{n}.m4a")):
                x = audio.ler(p, canais=1)[0]; w.write(np.concatenate([x, np.zeros(44100 * 3, np.float32)])); d = len(x) / 44100
                ks.append(f"{l}/{n}/{p.parent.name}"); tr.append(dict(start=round(t, 2), end=round(t + d, 2))); t += d + 3
    fases, t0, c0 = {}, time.time(), time.process_time()
    def andar(s, f):
        if s not in fases: fases[s] = round(time.time() - t0); print(fases[s], "s", s, round(f, 2), flush=True)
    r = transcrever(str(som), tr, aoAndar=andar, detalhes=True); n = len(tr); dt, dc = (time.time() - t0) / n, (time.process_time() - c0) / nucleos() / n
    R = {k: dict(o, t=dt, tc=dc) for k, o in zip(ks, r)}; sai.write_text(json.dumps(R, ensure_ascii=False, indent=1), encoding="utf8"); som.unlink()
    for k, o in R.items(): print(k[:40], o["language"], o["confidence"], achar(o["text"], G), "separou" if any(len(p["ouvidas"]) > 2 for p in o["partes"]) else "", [(p["canto"], p["confidence"]) for p in o["partes"]], repr(o["text"][:70]))
    resumo(R, G); print(f"{t / 60:.0f} min de ensaio, {n} trechos em {dt * n:.0f} s; pico de memória {resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e6:.1f} GB")
