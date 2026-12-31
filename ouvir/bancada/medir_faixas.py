"""F1 das notas de cada instrumento nas faixas separadas por analisar(). Uso: python -m bancada.medir_faixas baixo|voz [n]"""
import json, sys, time
from pathlib import Path
import numpy as np, pretty_midi
from ouvir import audio
from bancada.medir_baixo import f1, slakh, rwc, D
S = Path(__file__).resolve().parent / "saida/faixas"
def melodia(nome):
    m = pretty_midi.PrettyMIDI(str(D / f"rwc/anotx/01_annotations_preprocessed/MIDI_aligned/RWC-P/{nome}.mid"))
    v = [i for i in m.instruments if "MELODY" in i.name.upper()]
    return sorted((n.start, n.end, n.pitch) for i in v for n in i.notes)
def linha(n, r, e):
    v = [*f1(r, e), f1(r, e, .1)[2], f1(r, e, croma=True)[2], f1(r, e, .1, croma=True)[2]]; return n, len(r), len(e), *[round(x, 3) for x in v]
CAB = "nome, nº certo, nº achado, precisão, cobertura, F1 50ms, F1 100ms, F1 croma 50ms, F1 croma 100ms"
if __name__ == "__main__":
    q, lim = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 999; print(CAB); L = []
    if q == "baixo":
        from ouvir.notas import Notas; m = Notas(dev="cpu" if "cpu" in sys.argv else None)
        for base, it in (("rwc", rwc()), ("slakh", slakh())):
            for n, _, _, r in it:
                a = S / n / "baixo.m4a"
                if not (S / n / "analise.json").exists() or len([l for l in L if l[0] == base]) >= lim: continue
                if not a.exists(): L.append((base, n, len(r), 0, 0, 0, 0, 0, 0, 0)); print(n, "sem faixa"); continue
                x = audio.ler(str(a), sr=16000, canais=1)[0]; e = [(z["ini"], z["fim"], z["nota"]) for z in m(x / max(np.quantile(np.abs(x), .999), 1e-3) * .7)]
                L.append((base, *linha(n, r, e))); print(*L[-1], flush=True)
    else:
        from ouvir.canto import Canto; m = Canto()
        for n, _, _, _ in rwc():
            a = S / n / "voz.m4a"
            if not a.exists() or len(L) >= lim: continue
            t = time.time(); x = audio.ler(str(a), canais=1)[0]; nn = m(x); e = [(z["ini"], z["fim"], z["nota"]) for z in nn]
            L.append(("rwc", *linha(n, melodia(n), e))); print(*L[-1], round(time.time() - t, 1), "s", flush=True)
            (S / n / "voz.json").write_text(json.dumps(nn))
    for b in sorted({l[0] for l in L}):
        v = np.array([l[4:] for l in L if l[0] == b], float); print(b, len(v), "média", v.mean(0).round(3), "mediana", np.median(v, 0).round(3), "pior F1", v[:, 2].min())
