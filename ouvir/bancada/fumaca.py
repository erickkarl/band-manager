import json, sys
from bancada.reconhecer import *
l, nome = "es", "Baila_-_Alfonso_Lugo"
d = D / "ensaio" / l / nome
for M in (lambda: Qwen(4), lambda: Whisper("whisper", 4)):
    m = M(); x = ler16(d, l, "original") if not (d/"medio.m4a").exists() else ler16(d, l, "medio"); p = cortar(x)[:4]
    if isinstance(m, Whisper): print(m.idiomas(p))
    for r in m(p, ["es"] * len(p)): print({k: (v if k != "text" else v[:200]) for k, v in r.items()})
    if isinstance(m, Qwen):
        for r in m(p): print("auto", r["language"], r["text"][:80])
    del m; separar.liberar()
