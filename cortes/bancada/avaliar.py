"""Roda a cabeça sobre as representações prontas e grava um perfil por linha, no formato de perfil.py. python avaliar.py <cabeca.pt|.onnx> ouvido <parte> <saida.jsonl>"""
import json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent.parent)); import perfil as P
S = Path(__file__).resolve().parent / "dados/e"; cab, m, parte, saida = sys.argv[1:5]
if cab.endswith(".pt"):
    import torch; from treinar import Cabeca
    torch.set_num_threads(2); p = torch.load(cab, weights_only=True); c = Cabeca(p["d"], p["canais"]).eval(); c.load_state_dict(p["p"])
    def f(r, d):
        with torch.no_grad(): return torch.sigmoid(c(torch.from_numpy(r), torch.from_numpy(d))).numpy()
else: import os; os.environ["BM_CORTES_MODELOS"] = str(Path(cab).resolve().parent); f = P.sessao(Path(cab).name)
q = lambda v: np.clip(np.rint(v * 100), 0, 100).astype(int).tolist()
with open(saida, "w") as o:
    for j in sorted(S.glob(parte + "_*.json")):
        if not j.with_suffix(".npz").exists(): continue
        z = np.load(j.with_suffix(".npz")); g = json.load(open(j)); k = np.nan_to_num(P.curvas(z[m], z["local"], f))
        o.write(json.dumps(dict(nome=j.stem, perfil=dict(versao=1, hop=.16, duration=g["dur"], musica=q(k[:, 0]), inicio=q(k[:, 1]), fim=q(k[:, 2])))) + "\n")
