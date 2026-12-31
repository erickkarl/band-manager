"""F1 por peça da bateria nas faixas separadas. Uso: python -m bancada.medir_bateria [n]"""
import json, sys, time, yaml
from pathlib import Path
import numpy as np, mir_eval, pretty_midi
from ouvir import audio
from ouvir.bateria import Bateria, PECAS
from bancada.medir_baixo import D
S = Path(__file__).resolve().parent / "saida/faixas"
MAPA = {**{k: 0 for k in (35, 36)}, **{k: 1 for k in (37, 38, 39, 40)}, **{k: 2 for k in (41, 43, 45, 47, 48, 50)}, **{k: 3 for k in (42, 44, 46)}, **{k: 4 for k in (49, 51, 52, 53, 55, 57, 59)}}
def certo(n):
    if n.startswith("RWC"): fs = [D / f"rwc/anotx/01_annotations_preprocessed/MIDI_aligned/RWC-P/{n}.mid"]
    else: d = D / f"slakh/x/babyslakh_16k/{n}"; fs = [d / f"MIDI/{s}.mid" for s, m in yaml.safe_load(open(d / "metadata.yaml"))["stems"].items() if m["is_drum"]]
    return sorted((x.start, MAPA[x.pitch]) for f in fs if f.exists() for i in pretty_midi.PrettyMIDI(str(f)).instruments if i.is_drum for x in i.notes if x.pitch in MAPA)
if __name__ == "__main__":
    m = Bateria(); T = {}
    for p in sorted(S.glob("*/bateria.m4a"))[: int(sys.argv[1]) if len(sys.argv) > 1 else 999]:
        n = p.parent.name; r = certo(n)
        if not r: continue
        t = time.time(); e = m(audio.ler(str(p), canais=1)[0]); v = []; b = "rwc" if n[0] == "R" else "slakh"
        for k in range(5):
            a, c = np.unique([x[0] for x in r if x[1] == k]), np.array([x["ini"] for x in e if x["nota"] == k])
            f = mir_eval.onset.f_measure(a, c, .05) if len(a) and len(c) else ((0, 0, 0) if len(a) else None)
            if f and len(a) >= 10: T.setdefault((b, k), []).append(f); v.append(f"{PECAS[k]} {f[0]:.2f}")
        print(n, *v, f"{time.time()-t:.1f} s", flush=True)
    for (b, k), v in sorted(T.items()): print(b, PECAS[k], len(v), "músicas: F1 médio", round(np.mean([x[0] for x in v]), 3), "mediana", round(np.median([x[0] for x in v]), 3), "precisão", round(np.mean([x[1] for x in v]), 3), "cobertura", round(np.mean([x[2] for x in v]), 3))
