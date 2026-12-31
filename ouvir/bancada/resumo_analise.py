"""Resume andamento, compasso e tom medidos em saida/analise/bt."""
import json, re, sys
from collections import defaultdict
from pathlib import Path
import mir_eval, numpy as np, keysh
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from ouvir.analisar import andamento, compasso
S = Path(__file__).resolve().parent / "saida/analise/bt"
N = {"Db":1,"C#":1,"D#":3,"Eb":3,"F#":6,"Gb":6,"G#":8,"Ab":8,"A#":10,"Bb":10,"C":0,"D":2,"E":4,"F":5,"G":7,"A":9,"B":11}
def alt(s):
    m = re.match(r"([A-G][#b]?)\s*(.*)", s); return N[m[1]], ("min" if m[2].startswith("min") or m[2] == "m" else "maj")
r = defaultdict(lambda: defaultdict(list))
for a in sorted(S.glob("*.json")):
    j = json.loads(a.read_text()); c = a.name.split("_")[0]; b, d, rb, rd = (np.array(j[k]) for k in ("beats", "down", "rbeats", "rdown")); q = r[c]
    q["batida"].append(mir_eval.beat.f_measure(rb, b)); q["compasso"].append(mir_eval.beat.f_measure(rd, d))
    ref = 60 / np.median(np.diff(rb)); bpm, firme = andamento(b); v = bpm / ref if bpm else 0
    q["bpm4%"].append(abs(v - 1) < .04); q["bpm4%_oitava"].append(any(abs(v / k - 1) < .04 for k in (1, 2, .5, 3, 1/3, 1.5, 2/3)))
    q["erro%"].append(abs(v - 1) * 100 if abs(v - 1) < .04 else np.nan); q["firme_ok" if abs(v - 1) < .04 else "firme_ruim"].append(firme)
    if abs(v - 1) >= .04: print("bpm", a.stem, bpm, round(ref, 1), firme)
    n = np.bincount(np.diff(np.searchsorted(rb, rd - .03)).clip(0, 20)).argmax(); ct = compasso(b, d); q["n/4 certo"].append(str(ct or "").startswith(str(n))); 
    if not str(ct or "").startswith(str(n)): print("compasso", a.stem, ct, n)
    if c == "aam":
        o = int(np.argmax(j["tom"])); e = alt(keysh.KEYS[o]); ts = {alt(k): s for k, s in j["tons"].items()}; m = max(ts, key=ts.get)
        rel = lambda x: ((x[0] + 3) % 12, "maj") if x[1] == "min" else ((x[0] - 3) % 12, "min")
        q["tom_principal"].append(e == m); q["tom_da_musica"].append(e in ts); q["tom_ou_relativo"].append(e in ts or rel(e) in ts)
        q["conf_certo" if e in ts else "conf_errado"].append(j["tom"][o])
        if e not in ts: print("tom", a.stem, keysh.KEYS[o], j["tons"], round(j["tom"][o], 2))
for c, q in r.items(): print(c, len(q["batida"]), {k: round(float(np.nanmean(v)), 3) for k, v in q.items()})
