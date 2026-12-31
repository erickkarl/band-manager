"""automatic-harmony-analyzer (crnn e conformer) no tinyAAM e em parte do RWC-P. Uso: uv run --with music21 python -m bancada.acordes_aha"""
import sys, time, warnings
from pathlib import Path
import torch
warnings.filterwarnings("ignore")
A = Path(__file__).resolve().parent; R = A / "externo/aha"; sys.path.insert(0, str(R))
from acr import inference as I
torch.set_num_threads(6); ms = {}
for b in ("crnn", "conformer"):
    (A / f"saida/analise/{b}").mkdir(parents=True, exist_ok=True); ms[b] = I._build_model(b, R / f"ckpt/{b}_pop.ckpt", R / "ckpt/pretrained_mpe.ckpt")
orig = I._audio_path_to_hcqt; memo = {}
def hc(p):
    if p not in memo: memo.clear(); memo[p] = orig(p)
    return memo[p].clone()
I._audio_path_to_hcqt = hc
for p in sorted((A / "dados/aam/x/audio-mixes-mp3").glob("*.mp3")) + sorted((A / "dados/rwc/x/RWC-P").glob("*.wav"))[:30]:
    t = time.time()
    for b, m in ms.items():
        if not (A / f"saida/analise/{b}/{p.stem}.lab").exists(): I._infer_audio(m, p, A / f"saida/analise/{b}" / p.stem)
    print("ok", p.stem, round(time.time() - t, 1), flush=True)
