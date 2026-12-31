"""analisar() inteiro, com as faixas gravadas, sobre RWC-P e BabySlakh. Uso: python -m bancada.faixas <nº RWC> <nº Slakh>"""
import json, sys, time
from pathlib import Path
import torch
from ouvir.analisar import analisar
from bancada.medir_baixo import rwc, slakh
S = Path(__file__).resolve().parent / "saida/faixas"
if __name__ == "__main__":
    r = list(rwc()); r = r[:: max(1, len(r) // int(sys.argv[1]))][: int(sys.argv[1])]
    for n, p, _, _ in r + list(slakh())[: int(sys.argv[2])]:
        if (S / n / "analise.json").exists(): continue
        torch.cuda.reset_peak_memory_stats(); t = time.time(); a = analisar(str(p), str(S / n), True); dt = time.time() - t
        a["segundos"] = dt; (S / n / "analise.json").write_text(json.dumps(a, ensure_ascii=False), encoding="utf8")
        print(n, f"{a['duration']:.0f} s de música em {dt:.0f} s ({dt/a['duration']*60:.1f} s/min), pico {torch.cuda.max_memory_allocated()/2**30:.2f} GiB, reservado {torch.cuda.max_memory_reserved()/2**30:.2f}", a["bpm"], a["key"], a["time"], list(a["stems"]), flush=True)
