"""F1 das notas de baixo. Uso: python -m bancada.medir_baixo isolado|separado [n] [cpu]"""
import sys, time, json
from pathlib import Path
import numpy as np, soundfile as sf, soxr, pretty_midi, mir_eval, yaml, torch
from ouvir import audio, separar
A = Path(__file__).resolve().parent; D = A / "dados"
def f1(ref, est, tol=.05, croma=False):
    """ref, est: [(ini, fim, nota)] -> precisão, cobertura, F1 (altura certa e início a menos de tol)"""
    if not len(ref) or not len(est): return 0., 0., 0.
    p = lambda v: 440 * 2 ** ((np.array([(n[2] % 12 + 60) if croma else n[2] for n in v]) - 69) / 12); i = lambda v: np.array([[max(0, n[0]), max(n[1], n[0] + .01, .01)] for n in v])
    return mir_eval.transcription.precision_recall_f1_overlap(i(ref), p(ref), i(est), p(est), onset_tolerance=tol, offset_ratio=None)[:3]
def slakh():
    for d in sorted((D / "slakh/x/babyslakh_16k").glob("Track*")):
        r, xs = [], []
        for s, m in yaml.safe_load(open(d / "metadata.yaml"))["stems"].items():
            if m["inst_class"] != "Bass" or not (d / f"stems/{s}.wav").exists(): continue
            xs.append(sf.read(d / f"stems/{s}.wav", dtype="float32")[0])
            r += [(n.start, n.end, n.pitch - 12) for i in pretty_midi.PrettyMIDI(str(d / f"MIDI/{s}.mid")).instruments for n in i.notes]  # as amostras soam uma oitava abaixo do MIDI
        if len(xs) == 1 and len(r) > 30: yield d.name, d / "mix.wav", xs[0], sorted(r)
def rwc():
    for p in sorted((D / "rwc/x/RWC-P").glob("*.wav")):
        m = D / f"rwc/anotx/01_annotations_preprocessed/MIDI_aligned/RWC-P/{p.stem}.mid"
        if not m.exists(): continue
        b = [i for i in pretty_midi.PrettyMIDI(str(m)).instruments if not i.is_drum and 32 <= i.program <= 39]
        r = [(n.start, n.end, n.pitch) for i in b for n in i.notes]
        if r: yield p.stem, p, None, sorted(r)
if __name__ == "__main__":
    from ouvir.notas import Notas
    m = Notas(dev="cpu" if "cpu" in sys.argv else None); v = []
    if sys.argv[1] == "isolado":
        for n, _, x, r in list(slakh())[: int(sys.argv[2])]:
            t = time.time(); e = [(q["ini"], q["fim"], q["nota"]) for q in m(x / np.abs(x).max() * .7)]
            v.append([*f1(r, e), f1(r, e, croma=True)[2]]); print(n, len(r), len(e), np.round(v[-1], 3), round(time.time() - t, 1), flush=True)
    print("média", np.mean(v, 0).round(3))
