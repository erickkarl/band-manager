"""Batidas (Beat This!) e tom (keysh) no tinyAAM, BabySlakh e RWC-P. Uso: python -m bancada.batidas_tom cpu|cuda"""
import csv, json, re, sys, time
from pathlib import Path
import mir_eval, numpy as np, torch, pretty_midi, keysh
from beat_this.inference import Audio2Beats
from ouvir import audio
A = Path(__file__).resolve().parent; D = A / "dados"; S = A / "saida/analise/bt"; S.mkdir(parents=True, exist_ok=True)
def itens():
    for p in sorted((D / "aam/x/audio-mixes-mp3").glob("*.mp3")):
        n = p.stem.split("_")[0]
        r = [l.strip().split(",") for l in open(D / f"aam/x/annotations/{n}_beatinfo.arff") if re.match(r"[\d.]+,", l)]
        s = [l.strip().split(",") for l in open(D / f"aam/x/annotations/{n}_segments.arff") if re.match(r"[\d.]+,", l)]
        tons = {}
        for a, b in zip(s, s[1:]): k = a[3].strip("'"); tons[k] = tons.get(k, 0) + float(b[0]) - float(a[0])
        yield "aam", p, [float(x[0]) for x in r], [float(x[0]) for x in r if x[2] == "1"], tons
    for d in sorted((D / "slakh/x/babyslakh_16k").glob("Track*")):
        m = pretty_midi.PrettyMIDI(str(d / "all_src.mid")); fim = m.get_end_time()
        tons = {re.sub(r"(.+) (Major|minor)", lambda g: g[1] + ("maj" if g[2] == "Major" else "min"), pretty_midi.key_number_to_key_name(k.key_number)): 1 for k in m.key_signature_changes}
        yield "slakh", d / "mix.wav", list(m.get_beats()), list(m.get_downbeats()), tons
    for p in sorted((D / "rwc/x/RWC-P").glob("*.wav")):
        r = list(csv.reader(open(D / f"rwc/anotx/01_annotations_preprocessed/beats/RWC-P/{p.stem}.csv"), delimiter=";"))[1:]
        yield "rwc", p, [float(a) for a, _ in r], [float(a) for a, b in r if b == "1"], {}
if __name__ == "__main__":
    b = Audio2Beats("modelos/batidas/final0.ckpt", sys.argv[1], sys.argv[1] == "cuda"); k = keysh.Keysh()
    for c, p, bt, db, tons in itens():
        o = S / f"{c}_{p.parent.name if c == 'slakh' else p.stem}.json"
        if o.exists(): continue
        x = audio.ler(p, sr=22050, canais=1)[0]; t = time.time(); eb, ed = b(x, 22050); t1 = time.time(); q = k.from_excerpts([x], 22050); t2 = time.time()
        o.write_text(json.dumps(dict(beats=list(map(float, eb)), down=list(map(float, ed)), rbeats=bt, rdown=db, tons=tons, tom=[float(v) for v in q["song"]], dur=len(x) / 22050, tb=t1 - t, tk=t2 - t1)))
        print(o.stem, round(mir_eval.beat.f_measure(np.array(bt), eb), 3), round(t1 - t, 1), round(t2 - t1, 1), keysh.KEYS[int(np.argmax(q["song"]))], tons, flush=True)
