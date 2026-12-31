"""Simula gravação de celular para as músicas em português geradas e para instrumentais puros (negativos).
Uso: python -m bancada.material"""
from pathlib import Path
import numpy as np, soundfile as sf, soxr
from ouvir import audio
from bancada.ensaio import simular, gravar, NIVEIS, SR
A = Path(__file__).resolve().parent; D = A / "dados"
def negativos():
    yield from sorted((D / "instr").glob("*.flac"))
    yield from sorted((D / "aam/x/audio-mixes-mp3").glob("*.mp3"))
    yield from sorted((D / "slakh/x/babyslakh_16k").glob("Track*/mix.wav"))
if __name__ == "__main__":
    for i, p in enumerate(negativos()):
        n = p.parent.name if p.name == "mix.wav" else p.stem; d = D / "ensaio/instr" / n
        if (d / "pesado.m4a").exists(): continue
        x = audio.ler(p, 0, 150)
        for k in NIVEIS: gravar(d / f"{k}.m4a", simular(np.zeros_like(x), x, k, i))
    voz = None
    for i, p in enumerate(sorted((D / "pt").glob("*.flac"))):
        d = D / "ensaio/pt" / p.stem
        if (d / "pesado.m4a").exists(): continue
        if voz is None:
            from ouvir.separar import Voz
            voz = Voz()
        x = audio.ler(p); v = voz(x)
        for k in NIVEIS: gravar(d / f"{k}.m4a", simular(v, x - v, k, i))
        sf.write(d / "voz16.flac", soxr.resample(v.mean(0), SR, 16000), 16000)
        print(p.stem, flush=True)
