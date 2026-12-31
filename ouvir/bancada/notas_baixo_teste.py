import sys, time
from pathlib import Path
import numpy as np, soundfile as sf, pretty_midi, mir_eval, torch, yaml
A = Path(__file__).resolve().parent; sys.path.insert(0, str(A / "externo/pti"))
from piano_transcription_inference import PianoTranscription
torch.set_num_threads(6)
def f1(r, e, tol=.05):
    ri = np.array([[a, max(b, a + .01)] for a, b, _ in r]); ei = np.array([[a, max(b, a + .01)] for a, b, _ in e]).reshape(-1, 2)
    if not len(e): return 0, 0, 0
    return mir_eval.transcription.precision_recall_f1_overlap(ri, 440 * 2 ** ((np.array([n[2] for n in r]) - 69) / 12), ei, 440 * 2 ** ((np.array([n[2] for n in e]) - 69) / 12), onset_tolerance=tol, offset_ratio=None)[:3]
if __name__ == "__main__":
    ms = {n: PianoTranscription("Regress_onset_offset_frame_velocity_CRNN", str(A / f"externo/midimod/{n}.pth"), "cpu") for n in ["filobass_20000_iterations"]}
    for d in sorted((A / "dados/slakh/x/babyslakh_16k").glob("Track*")):
        for s, m in yaml.safe_load(open(d / "metadata.yaml"))["stems"].items():
            if m["inst_class"] != "Bass" or not (d / f"stems/{s}.wav").exists(): continue
            x, sr = sf.read(d / f"stems/{s}.wav", dtype="float32"); ref = [(n.start, n.end, n.pitch) for i in pretty_midi.PrettyMIDI(str(d / f"MIDI/{s}.mid")).instruments for n in i.notes]
            x = x / max(1e-6, np.abs(x).max()) * .7
            for k, md in ms.items():
                t = time.time(); r = md.transcribe(x, None)["est_note_events"]; e = [(q["onset_time"], q["offset_time"], q["midi_note"]) for q in r]
                print("F1", d.name, s, m["midi_program_name"], m["plugin_name"], len(ref), len(e), *[round(v, 3) for v in f1(ref, e)], "croma", round(f1([(a, b, p % 12 + 60) for a, b, p in ref], [(a, b, p % 12 + 60) for a, b, p in e])[2], 3), "100ms", round(f1(ref, e, .1)[2], 3), round(time.time() - t, 1), flush=True)
