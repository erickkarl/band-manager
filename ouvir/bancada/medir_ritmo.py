"""O ritmo escrito está certo? Compara a posição escrita (semicolcheia dentro do compasso) com a do MIDI, no BabySlakh.
Uso: python -m bancada.medir_ritmo isolado|separado"""
import json, sys
from pathlib import Path
import numpy as np, pretty_midi, yaml, soxr, mir_eval
from ouvir import analisar as A, audio, partitura as P, escrever as E
from bancada.medir_baixo import slakh, D
S = Path(__file__).resolve().parent / "saida"
if __name__ == "__main__":
    sep = sys.argv[1] == "separado"; T = []
    for n, mix, x, ref in slakh():
        g0 = S / f"ritmo_{n}.json"
        if sep:
            if not (S / f"faixas/{n}/analise.json").exists(): continue
            an = json.load(open(S / f"faixas/{n}/analise.json", encoding="utf8"))
            if "baixo" not in an["stems"]: print(n, "sem faixa"); continue
            y = E._faixa(an["stems"]["baixo"])
        else:
            if g0.exists(): an = json.load(open(g0))
            else:
                m = audio.ler(str(mix), canais=1)[0]; b, d = A.batidas(soxr.resample(m, 44100, 22050).astype(np.float32)); an = dict(beats=b.tolist(), downbeats=d.tolist(), time=A.compasso(b, d)); g0.write_text(json.dumps(an))
            y = soxr.resample(x, 16000, 44100)
        nt = S / f"notas_{n}_{sys.argv[1]}.json"
        if nt.exists(): notas = json.load(open(nt))
        else: notas = E.Baixo(y, lambda *_: None).notas; nt.write_text(json.dumps(notas))
        g = P.Grade(an["beats"], an["downbeats"], E._porcompasso(an["time"]), len(y) / 44100); v, terc = P.quantizar(notas, g)
        d = D / f"slakh/x/babyslakh_16k/{n}"; s = next(s for s, m in yaml.safe_load(open(d / "metadata.yaml"))["stems"].items() if m["inst_class"] == "Bass" and (d / f"stems/{s}.wav").exists())
        pm = pretty_midi.PrettyMIDI(str(d / f"MIDI/{s}.mid")); r = sorted((k.start, k.end, k.pitch - 12) for i in pm.instruments for k in i.notes)
        i = lambda z: np.array([[max(0, k[0]), k[0] + .1] for k in z]); hz = lambda z: 440 * 2 ** ((np.array([k[2] for k in z], float) - 69) / 12)
        e = [(k["ini"], k["fim"], k["nota"]) for k in v]; par = mir_eval.transcription.match_notes(i(r), hz(r), i(e), hz(e), onset_tolerance=.08, offset_ratio=None)
        res = pm.resolution; db = pm.get_downbeats(); ts = pm.time_signature_changes; num = ts[0].numerator if ts else 4
        def lugar(t): j = np.searchsorted(db, t + 1e-4) - 1; return (pm.time_to_tick(t) - pm.time_to_tick(db[max(j, 0)])) / res * 4     # em semicolcheias
        ini = {b0: q for b0, q in g.compassos}; bs = np.array(sorted(ini))
        def meu(k): b = k["a"] / P.T; j = np.searchsorted(bs, b, "right") - 1; return (b - bs[j]) * 4
        ok = okb = 0; larg = []
        for a, c in par:
            dif = (meu(v[c]) - lugar(r[a][0])) % (4 * num); ok += min(dif, 4 * num - dif) < .5; dif = dif % 4; okb += min(dif, 4 - dif) < .5
        T.append((len(r), len(par) / len(r), okb / max(1, len(par)), ok / max(1, len(par)))); print(n, len(r), f"achadas {T[-1][1]:.2f}, lugar certo na batida {T[-1][2]:.2f}, no compasso {T[-1][3]:.2f}", an["time"], f"MIDI {num}", "tercinas", len(terc), flush=True)
    t = np.array(T); print("média", t[:, 1:].mean(0).round(3), "mediana", np.median(t[:, 1:], 0).round(3))
