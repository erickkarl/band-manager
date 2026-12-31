"""Mais fontes abertas, só para o ajuste (nunca para escolha ou teste): faixas CC BY / BY-SA / CC0 do FMA de artistas que não estão nas
outras partes, bateria de verdade (Groove, CC BY) e reuniões gravadas de longe (AMI, CC BY). Depois de fma_lista.py e fontes.py.
Uso: BM_FFMPEG=... python fontes_mais.py [quantas faixas]   -> dados/fontes_mais.json"""
import bz2, collections, json, random, struct, sys, tempfile, zipfile, zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from remoto import Remoto, pedir
from som import SR, bordas, fade, ler
D = Path(__file__).resolve().parent / "dados"; F = D / "f"; F.mkdir(exist_ok=True); N = int(sys.argv[1]) if len(sys.argv) > 1 else 420
FMA = "https://os.unil.cloud.switch.ch/fma/fma_full.zip"; GROOVE = "https://storage.googleapis.com/magentadata/datasets/groove/groove-v1.0.0.zip"
AMI = "https://groups.inf.ed.ac.uk/ami/AMICorpusMirror/amicorpus/{0}/audio/{0}.Array1-01.wav"

def membro(z, i):
    """Um arquivo do zip remoto num pedido só."""
    d = pedir(z.fp.url, (i.header_offset, i.header_offset + 30 + len(i.filename) + 400 + i.compress_size)); n, e = struct.unpack("<HH", d[26:30])
    d = d[30 + n + e:][: i.compress_size]; return bz2.decompress(d) if i.compress_type == 12 else zlib.decompress(d, -15) if i.compress_type == 8 else d
def onda(dados, ext):
    with tempfile.TemporaryDirectory() as t: p = Path(t) / f"x{ext}"; p.write_bytes(dados); return ler(p)
def livre(l):
    s = l.lower(); return not any(k in s for k in ("noncommercial", "non-commercial", "noderiv", "no deriv")) and (s.startswith(("attribution", "creative commons attribution", "public domain")) or "cc0" in s)

def fma():
    usados = {x["artista"] for x in json.load(open(D / "fma.json", encoding="utf8"))}; q, a, esc = collections.Counter(), collections.Counter(), []
    G = dict(Rock=.42, Folk=.14, Pop=.12, Blues=.05, Country=.05, Jazz=.05, International=.09, Experimental=0); G["Soul-RnB"] = .04; G["Hip-Hop"] = .04
    t = [x for x in json.load(open(D / "fma_todos.json", encoding="utf8")) if livre(x["lic"]) and 90 <= x["dur"] <= 420 and x["artista"] not in usados]
    random.Random(11).shuffle(t); t.sort(key=lambda x: "live" not in x["tipo"].lower())
    for x in t:
        if q[x["g"]] < G.get(x["g"], 0) * N and a[x["artista"]] < 3: q[x["g"]] += 1; a[x["artista"]] += 1; esc.append(x)
    print(dict(q), len(a), "artistas", flush=True); z = zipfile.ZipFile(Remoto(FMA)); info = {int(Path(i.filename).stem): i for i in z.infolist() if i.filename.endswith(".mp3")}
    def um(x):
        try:
            y = onda(membro(z, info[x["id"]]), ".mp3"); i, j = bordas(y); y = y[int(i * SR): int(j * SR)]
            if len(y) < 75 * SR: return
            n = f"fma{x['id']}"; np.save(F / f"{n}.npy", y); return dict(nome=n, parte="ajuste", origem="fma", dur=len(y) / SR, fade=fade(y), genero=x["g"])
        except Exception as e: print("pulei", x["id"], repr(e)[:100], flush=True)
    with ThreadPoolExecutor(4) as ex: return [x for x in ex.map(um, esc) if x]
def groove(n=170):
    z = zipfile.ZipFile(Remoto(GROOVE)); l = [i for i in z.infolist() if i.filename.endswith(".wav") and 600_000 < i.file_size < 14_000_000]; random.Random(5).shuffle(l); r = []
    def um(i):
        try: y = onda(membro(z, i), ".wav"); k = "gr_" + "_".join(Path(i.filename).parts[-3:])[:-4]; np.save(F / f"{k}.npy", y); return dict(nome=k, classe="drums", parte="ajuste", dur=len(y) / SR)
        except Exception as e: print("pulei", i.filename, repr(e)[:100], flush=True)
    with ThreadPoolExecutor(4) as ex: return [x for x in ex.map(um, l[:n]) if x and x["dur"] > 3]
def ami():
    r = []
    for k in ("ES2003a", "ES2005b", "ES2007a", "ES2010b", "ES2013a", "IS1001a", "IS1004b", "IS1007a", "TS3004a", "TS3007a"):
        try: y = onda(pedir(AMI.format(k), tentativas=2), ".wav"); np.save(F / f"amil_{k}.npy", y); r.append(dict(nome=f"amil_{k}", parte="ajuste", dur=len(y) / SR))
        except Exception as e: print("pulei", k, repr(e)[:100], flush=True)
    return r
if __name__ == "__main__":
    r = {}
    for k, f in (("reunioes", ami), ("inst", groove), ("musicas", fma)):
        r[k] = f(); print(k, len(r[k]), round(sum(x["dur"] for x in r[k]) / 3600, 2), "h", flush=True); json.dump(r, open(D / "fontes_mais.json", "w", encoding="utf8"))
