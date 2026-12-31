"""Compara reconhecedores em Jam-ALT (original, medio, pesado), com e sem separação. Uso: python -m bancada.reconhecer [modelo...]"""
import json, re, sys, time, unicodedata
from pathlib import Path
import numpy as np, soundfile as sf, soxr, torch, jiwer
from ouvir import audio, separar
from ouvir.reconhecer import Whisper, Qwen
D = Path(__file__).resolve().parent / "dados"; S = Path(__file__).resolve().parent / "saida/rec"; S.mkdir(parents=True, exist_ok=True)

def norma(t):
    t = unicodedata.normalize("NFC", t.lower()).replace("’", "'")
    return " ".join(re.sub(r"[^\w' ]+", " ", t).split())

def cortar(x, sr=16000, maxs=28):
    """cortes no ponto mais quieto entre 18 e 28 s"""
    p, i = [], 0
    while len(x) - i > maxs * sr:
        z = x[i + 18 * sr:i + maxs * sr]; q = 1600
        e = np.convolve((z[: len(z) // q * q].reshape(-1, q) ** 2).mean(1), np.ones(3), "same")
        c = i + 18 * sr + int(e.argmin()) * q + q // 2; p.append(x[i:c]); i = c
    return p + [x[i:]]

def preparar():
    voz = None
    for l in ("en", "es"):
        for d in sorted((D / "ensaio" / l).glob("*")):
            for n in ("medio", "pesado"):
                a = d / f"{n}_voz16.flac"
                if a.exists() or not (d / f"{n}.m4a").exists(): continue
                voz = voz or separar.Voz()
                v = voz(audio.ler(d / f"{n}.m4a")); sf.write(a, soxr.resample(v.mean(0), 44100, 16000), 16000)

def ler16(d, l, cond):
    if cond == "original": x = audio.ler(D / "jam-alt/subsets" / l / "audio" / f"{d.name}.mp3", sr=16000, canais=1)[0]
    elif cond == "original+sep": x = sf.read(d / "voz16.flac", dtype="float32")[0]
    elif cond.endswith("+sep"): x = sf.read(d / f"{cond[:-4]}_voz16.flac", dtype="float32")[0]
    else: x = audio.ler(d / f"{cond}.m4a", sr=16000, canais=1)[0]
    return x / max(np.abs(x).max(), 1e-3) * .9

import os
CONDS = (os.environ.get("CONDS") or "original original+sep medio medio+sep pesado pesado+sep").split()
if __name__ == "__main__":
    preparar(); separar.liberar()
    ref = {(l, r["name"]): r["text"] for l in ("en", "es") for r in map(json.loads, open(D / f"jam-alt/subsets/{l}/metadata.jsonl", encoding="utf8"))}
    for nome in sys.argv[1:] or ["qwen", "whisper", "whisper2", "turbo"]:
        m = Qwen() if nome == "qwen" else Whisper(nome); torch.cuda.reset_peak_memory_stats()
        for c in CONDS:
            r, t, dur = {}, 0, 0
            for l in ("en", "es"):
                for d in sorted((D / "ensaio" / l).glob("*")):
                    if (l, d.name) not in ref: print("sem letra", d.name); continue
                    x = ler16(d, l, c); p = cortar(x); t0 = time.time()
                    o = m(p, [l] * len(p)); t += time.time() - t0; dur += len(x) / 16000
                    r[f"{l}/{d.name}"] = dict(ref=ref[l, d.name], hip=[{k: v for k, v in q.items() if k != "linhas"} for q in o])
            json.dump(r, open(S / f"{nome}_{c}.json", "w", encoding="utf8"), ensure_ascii=False, indent=1)
            w = [100 * jiwer.wer([norma(v["ref"]) for k, v in r.items() if k[:2] == l], [norma(" ".join(q["text"] for q in v["hip"])) for k, v in r.items() if k[:2] == l]) for l in ("en", "es")]
            print(f"{nome:9s} {c:13s} WER en {w[0]:5.1f} es {w[1]:5.1f}  {t/dur*60:.2f} s/min  pico {torch.cuda.max_memory_allocated()/2**30:.1f} GiB", flush=True)
        del m; separar.liberar()
