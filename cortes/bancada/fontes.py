"""Prepara as fontes da bancada em 16 kHz mono (dados/f/*.npy int16) e o índice dados/fontes.json, já dividido em ajuste, escolha e teste.
Uso: python fontes.py <pasta dados do bot de áudio>"""
import csv, io, json, sys, tarfile, zipfile, random
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np, soundfile as sf, soxr
from som import SR, bordas, fade, ler, nivel
O = Path(sys.argv[1]); D = Path(__file__).resolve().parent / "dados"; F = D / "f"; F.mkdir(parents=True, exist_ok=True)

def guarda(nome, x):
    np.save(F / f"{nome}.npy", x); return nome

mus, falas, inst = [], [], []
def musica(nome, p, parte, origem, lim=None, extra=None):
    x = ler(p)
    a, b = bordas(x)
    if lim: a, b = max(a, lim[0] - .2), min(b, lim[1] + .3)
    x = x[int(a * SR): int(b * SR)]
    if len(x) < 75 * SR: return
    f = fade(x)
    return dict(nome=guarda(nome, x), parte=parte, origem=origem, dur=len(x) / SR, fade=f, **(extra or {}))

tar = []
fma = json.load(open(D / "fma.json", encoding="utf8"))
arts = sorted({x["artista"] for x in fma}); random.Random(1).shuffle(arts); n = len(arts)
pa = {a: "ajuste" if i < .72 * n else "escolha" if i < .84 * n else "teste" for i, a in enumerate(arts)}
for x in fma: tar.append((f"fma{x['id']}", D / "fma" / f"{x['id']}.flac", pa[x["artista"]], "fma", None, dict(genero=x["g"])))
for i, l in enumerate(csv.DictReader(open(O / "rwc/anotx/metadata.csv", encoding="utf8"), delimiter=";")):
    p = O / "rwc/x/RWC-P" / f"{l['RWCID']}.wav"
    if p.exists():
        k = int(l["PieceNo"]); tar.append((l["RWCID"], p, "escolha" if k % 4 == 0 else "teste", "rwc", (float(l["audio_start"]), float(l["audio_end"])), dict(genero=l["GenreSub"])))
for l in ("en", "es"):
    for i, p in enumerate(sorted((O / "jam-alt/subsets" / l / "audio").glob("*.mp3"))): tar.append((f"jam_{l}{i}", p, "teste", "jam", None, {}))
for p in sorted((O / "pt").glob("*.flac")): tar.append((f"pt_{p.stem}", p, "teste", "gerada", None, {}))
for p in sorted((O / "instr").glob("*.flac")): tar.append((f"in_{p.stem}", p, "teste", "gerada", None, {}))
def m(t):
    try: return musica(*t)
    except Exception as e: print("pulei", t[0], e)
with ThreadPoolExecutor(12) as ex: mus = [x for x in ex.map(m, tar) if x]
print(len(mus), "músicas;", sum(x["fade"] is not None for x in mus), "com fade", flush=True)

json.dump(mus, open(D / "musicas.json", "w", encoding="utf8"), ensure_ascii=False)
for x in mus:
    if x["origem"] == "fma": (D / "fma" / f"{x['nome'][3:]}.flac").unlink()
# conjuntos de faixas separadas: servem de música remixada e de instrumento sozinho
import yaml
def faixas(t):
    nome, parte, ps, origem = t; r = []; ini = None; todos = [(c, ler(p)) for c, p in ps]
    todos = [(c, x) for c, x in todos if len(x) and np.abs(x).max() > 300]
    L = max(len(x) for _, x in todos); soma = np.zeros(L, "f4")
    for _, x in todos: soma[: len(x)] += x
    a, b = bordas(np.clip(soma, -32767, 32767).astype("i2"))
    for i, (c, x) in enumerate(todos):
        x = np.pad(x, (0, L - len(x)))[int(a * SR): int(b * SR)]
        r.append(dict(nome=guarda(f"{nome}_{i}", x), classe=c))
    return dict(nome=nome, parte=parte, origem=origem, dur=b - a, faixas=r)
g = []
for i, d in enumerate(sorted((O / "slakh/x/babyslakh_16k").glob("Track*"))):
    y = yaml.safe_load(open(d / "metadata.yaml"))["stems"]
    ps = [(v["inst_class"], d / "stems" / f"{k}.wav") for k, v in y.items() if (d / "stems" / f"{k}.wav").exists()]
    g.append((d.name, "ajuste" if i < 11 else "escolha" if i < 14 else "teste", ps, "slakh"))
ids = sorted({p.name[:4] for p in (O / "aam/x/audio-multitracks-mp3").glob("*.mp3")})
for i, k in enumerate(ids):
    g.append((f"aam{k}", "ajuste" if i < 12 else "escolha" if i < 15 else "teste", [(p.stem[5:], p) for p in sorted((O / "aam/x/audio-multitracks-mp3").glob(f"{k}_*.mp3"))], "aam"))
with ThreadPoolExecutor(10) as ex: multi = list(ex.map(faixas, g))
print(len(multi), "conjuntos de faixas", flush=True)

import time
def espera(p):
    while not p.exists(): time.sleep(3)
    return p
z = zipfile.ZipFile(espera(D / "guitarset.zip")); rr = random.Random(3)
for nome in sorted(x for x in z.namelist() if x.endswith(".wav")):
    b = Path(nome).stem; jog = int(b[:2])
    if rr.random() < .45: continue
    x, s = sf.read(io.BytesIO(z.read(nome)), dtype="int16"); x = soxr.resample(x, s, SR)
    inst.append(dict(nome=guarda("gs_" + b, x), classe="violao", parte="ajuste" if jog < 4 else "escolha" if jog == 4 else "teste", dur=len(x) / SR))
print(len(inst), "violões", flush=True)

for s, partes in (("dev", ["ajuste"]), ("test", ["escolha", "teste", "teste"])):
    k = 0
    with tarfile.open(espera(D / f"fleurs_{s}.tar.gz")) as t:
        buf, dur, idx = [], 0, []
        for m_ in t:
            if not m_.name.endswith(".wav"): continue
            x, sr = sf.read(io.BytesIO(t.extractfile(m_).read()), dtype="float32")
            if x.ndim > 1: x = x.mean(1)
            if sr != SR: x = soxr.resample(x, sr, SR)
            q = (np.clip(x / (np.sqrt((x ** 2).mean()) + 1e-6) * .06, -1, 1) * 32767).astype("i2")
            nv = nivel(q); i = np.flatnonzero(nv > np.percentile(nv, 90) - 28); q = q[i[0] * 1600: (i[-1] + 1) * 1600]
            falas.append(dict(nome=guarda(f"fl_{s}{k}", q), parte=partes[k % len(partes)], dur=len(q) / SR)); k += 1
            if k >= 700: break
print(len(falas), "falas")
reun = []
for i, p in enumerate(sorted((D / "ami").glob("*.wav"))):
    x = ler(p); reun.append(dict(nome=guarda(f"ami_{p.stem}", x), parte=["ajuste", "ajuste", "teste", "ajuste", "escolha", "teste"][i], dur=len(x) / SR)); p.unlink()
json.dump(dict(musicas=mus, multi=multi, inst=inst, falas=falas, reunioes=reun), open(D / "fontes.json", "w", encoding="utf8"), ensure_ascii=False)
