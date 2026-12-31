"""lv-chordia no RWC-P e no tinyAAM. Grava json por música. Uso: python -m bancada.acordes_lv cpu|cuda"""
import json, sys, time
import numpy as np
if not hasattr(np, "row_stack"): np.row_stack = np.vstack
from pathlib import Path
from lv_chordia.session import LVChordiaSession
A = Path(__file__).resolve().parent; S = A / "saida/analise/lv"; S.mkdir(parents=True, exist_ok=True)
if __name__ == "__main__":
    s = LVChordiaSession(device=sys.argv[1]).load()
    for p in sorted((A / "dados/rwc/x/RWC-P").glob("*.wav")) + sorted((A / "dados/aam/x/audio-mixes-mp3").glob("*.mp3")):
        o = S / f"{p.stem}.json"
        if o.exists(): continue
        t = time.time(); r = s.infer(p); o.write_text(json.dumps(r)); print(p.stem, len(r), round(time.time() - t, 1), flush=True)
