"""Roda ouvir.transcrever inteiro, com detalhes, nas gravações simuladas. Uso: python -m bancada.completo pt|en|es|instr [medio pesado]"""
import json, sys, time
from pathlib import Path
from ouvir import audio
from ouvir import transcrever as T
A = Path(__file__).resolve().parent; S = A / "saida/completo"; S.mkdir(parents=True, exist_ok=True)
for l in sys.argv[1].split(","):
    for n in sys.argv[2:] or ["medio", "pesado"]:
        ps = sorted((A / "dados/ensaio" / l).glob(f"*/{n}.m4a")); r = {}
        tm = T.Modelos() if hasattr(T, "Modelos") else None
        for p in ps:
            t = time.time(); dur = audio.ler(p, sr=8000, canais=1).shape[1] / 8000
            o = T.transcrever(str(p), [dict(start=0, end=dur)], detalhes=True)[0]; r[p.parent.name] = dict(o, dur=dur, t=time.time() - t)
            print(l, n, p.parent.name, o["language"], o["confidence"], repr(o["text"][:80]), round(time.time() - t, 1), flush=True)
        (S / f"{l}_{n}.json").write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf8")
