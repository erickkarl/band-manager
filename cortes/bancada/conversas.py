"""Conversa de podcast (CC BY, CC BY-SA ou domínio público, Internet Archive), um programa por autor, para o treino não confundir voz alta e
comprimida com música. Guarda só as janelas em que o próprio CED não ouve música, passadas pelo "celular" do gerador,
já como representação.
Uso: BM_FFMPEG=... python conversas.py ouvido [quantos] [identificadores a evitar...]   -> dados/e/conversa_*.npz"""
import json, os, re, sys, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
AQUI = Path(__file__).resolve().parent; sys.path.insert(0, str(AQUI.parent)); os.environ.setdefault("BM_CORTES_FIOS", "1")
import torch; torch.set_num_threads(1)
import perfil as P
from ced import Ced
from remoto import pedir
from som import SR, ler
from ensaio import Ensaio
IA = "https://archive.org"; D = AQUI / "dados"; T = D / "conv"; T.mkdir(exist_ok=True); m, N, fora = sys.argv[1], int(sys.argv[2]), sys.argv[3:]

def lista():
    r, autores = [], set()
    for lingua, k in (("por", .5), ("spa", .25), ("eng", .25)):
        q = f'subject:podcast AND language:({lingua}) AND mediatype:audio AND licenseurl:*creativecommons* AND item_size:[8000000 TO 90000000]'
        d = json.loads(pedir(f"{IA}/advancedsearch.php?q={urllib.parse.quote(q)}&fl[]=identifier&fl[]=creator&fl[]=licenseurl&rows=4000&output=json"))["response"]["docs"]; np.random.default_rng(1).shuffle(d); n = 0
        for x in d:
            a = str(x.get("creator") or re.sub(r"[\d_.-]+", "", x["identifier"]))[:40]
            if not re.search(r"/(by|by-sa|publicdomain)/", x.get("licenseurl", "")) or a in autores or any(f in x["identifier"] for f in fora) or n >= k * N: continue
            autores.add(a); r.append(x["identifier"]); n += 1
    return r
def baixa(i):
    p = T / f"{i}.npy"
    try:
        if not p.exists():
            f = min((f for f in json.loads(pedir(f"{IA}/metadata/{i}", tentativas=2))["files"] if f["name"].lower().endswith(".mp3")), key=lambda f: int(f.get("size", 1 << 40)))
            t = T / f"{i}.mp3"; t.write_bytes(pedir(f"{IA}/download/{i}/{urllib.parse.quote(f['name'])}", tentativas=2)); x = ler(t, 120, 120 + 660); t.unlink(); np.save(p, x)
        return i
    except Exception as e: print("pulei", i, repr(e)[:80], flush=True)
s = P.sessao(m + ".onnx"); C = Ced(AQUI / f"../modelos/orig/ced-{os.environ.get('CED', 'mini')}").eval(); mus = int(next(k for k, v in C.rot.items() if v == "Music")); j = 0
with ThreadPoolExecutor(8) as ex:
    for i in ex.map(baixa, lista()):
        if not i: continue
        x = np.load(T / f"{i}.npy", mmap_mode="r")[: 660 * SR].astype("f4") / 32768; e = Ensaio(j, "ajuste"); e.falad = 0; x = x / (np.sqrt((x ** 2).mean()) + 1e-6) * .06 * 10 ** (e.u(-14, 0) / 20)
        y = e.celular(x)[0].astype("f4") / 32768 if e.p(.6) else np.clip(x * 10 ** (e.u(0, 12) / 20), -1, 1)      # às vezes gravação limpa e perto
        r, det, vol, _ = P.ouvir((y[a: a + 512000] for a in range(0, len(y), 512000)), s); k = len(r) // 62
        if k < 12: continue
        with torch.no_grad(): q = torch.sigmoid(C.saida(torch.from_numpy(r[: k * 62].astype("f4")).reshape(k, 62, -1).mean(1)))[:, mus].numpy()
        ok = (q < .08).repeat(62); print(i, k, "janelas,", int(ok.sum()) // 62, "sem música", flush=True)
        if ok.sum() > 700: np.savez(D / "e" / f"conversa_{j:04d}.npz", **{m: r[: k * 62][ok], "local": det[: k * 62][ok], "vol": vol[: k * 62][ok].astype("f2")}); j += 1
print(j, "conversas")
