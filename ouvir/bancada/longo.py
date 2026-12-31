"""Junta as gravações simuladas num ensaio longo e transcreve tudo num pedido só, com um trecho por música.
Uso: python -m bancada.longo <nome> <grupo:nível>..."""
import json, sys, time
from pathlib import Path
import numpy as np, torch
from ouvir import audio
from ouvir.transcrever import transcrever
from bancada.ensaio import gravar
A = Path(__file__).resolve().parent; S = A / "saida/completo"; S.mkdir(parents=True, exist_ok=True)
if __name__ == "__main__":
    nome = sys.argv[1]; xs, tr, q, t = [], [], [], 0.0
    for g in sys.argv[2:]:
        l, n = g.split(":")
        for p in sorted((A / "dados/ensaio" / l).glob(f"*/{n}.m4a")):
            x = audio.ler(p, canais=1)[0]; xs += [x, np.zeros(44100 * 3, np.float32)]; d = len(x) / 44100
            tr.append(dict(start=round(t, 2), end=round(t + d, 2))); q.append(f"{l}/{n}/{p.parent.name}"); t += d + 3
    arq = A / f"saida/completo/{nome}.m4a"; gravar(arq, np.concatenate(xs)); del xs
    fase = {}
    def andar(s, f): fase.setdefault(s, time.time())
    t0 = time.time(); torch.cuda.reset_peak_memory_stats(); o = transcrever(str(arq), tr, detalhes=True, aoAndar=andar); dt = time.time() - t0
    print(f"{nome}: {t/60:.1f} min de áudio em {dt:.0f} s = {dt/t*60:.2f} s/min; pico {torch.cuda.max_memory_allocated()/2**30:.2f} GiB (reservado {torch.cuda.max_memory_reserved()/2**30:.2f})", {k: round(v - t0) for k, v in fase.items()}, "sobra na placa", round(torch.cuda.memory_reserved() / 2**30, 2))
    (S / f"{nome}.json").write_text(json.dumps(dict(zip(q, o)), ensure_ascii=False, indent=1), encoding="utf8")
