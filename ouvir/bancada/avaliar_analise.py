"""Acordes contra as anotações do RWC-P e do tinyAAM. Uso: python -m bancada.avaliar_analise [pasta...]"""
import csv, json, re, sys
from pathlib import Path
import mir_eval, numpy as np
A = Path(__file__).resolve().parent; D = A / "dados"

def ref_rwc(n):
    r = list(csv.reader(open(D / f"rwc/anotx/01_annotations_preprocessed/chords/RWC-P/{n}.csv"), delimiter=";"))[1:]
    return np.array([[float(a), float(b)] for a, b, _ in r]), [c for *_, c in r]

def ref_aam(n):
    r = [l.strip().split(",") for l in open(D / f"aam/x/annotations/{n}_beatinfo.arff") if re.match(r"[\d.]+,", l)]
    t = [float(x[0]) for x in r]; t.append(2 * t[-1] - t[-2])
    r = [x[:3] + [x[3].replace("'", "")] for x in r]
    c = [re.sub(r"^'?([A-G][#b]?)(\w*)'?$", r"\1:\2", x[3]) if x[3] != "N.C." else "N" for x in r]
    return np.array([[t[i], t[i + 1]] for i in range(len(r))]), c

def est(p):
    if p.suffix == ".json":
        r = json.load(open(p)); return np.array([[x["start_time"], x["end_time"]] for x in r]), [x["chord"] for x in r]
    r = [l.split("\t") for l in open(p).read().splitlines()]; return np.array([[float(a), float(b)] for a, b, _ in r]), ["N" if c == "N.C." else c for *_, c in r]

if __name__ == "__main__":
    for q in sys.argv[1:] or ["lv", "crnn", "conformer"]:
        for nome, ref, g in (("RWC-P", ref_rwc, "RWC_P*"), ("AAM", ref_aam, "*_mix.*")):
            v = []
            for p in sorted((A / "saida/analise" / q).glob(g)):
                if p.suffix not in (".json", ".lab"): continue
                try: s = mir_eval.chord.evaluate(*ref(p.stem.replace("_mix", "")), *est(p))
                except Exception as e: print("erro", p.stem, repr(e)[:150]); continue
                v.append([s[k] for k in ("root", "majmin", "sevenths", "mirex", "seg")])
            if v: print(f"{q:10s} {nome:6s} n={len(v):3d} fundamental {np.mean(v,0)[0]*100:.1f} maior/menor {np.mean(v,0)[1]*100:.1f} (mediana {np.median(v,0)[1]*100:.1f}, pior {np.min(v,0)[1]*100:.1f}) sétimas {np.mean(v,0)[2]*100:.1f} mirex {np.mean(v,0)[3]*100:.1f} seg {np.mean(v,0)[4]*100:.1f}")
