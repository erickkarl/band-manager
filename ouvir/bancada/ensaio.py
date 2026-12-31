"""Simula ensaio gravado por celular: voz abaixo da banda, sala reverberante, faixa estreita, compressão/estouro, ruído, AAC mono.

Uso: python bancada/ensaio.py            (gera a partir de dados/jam-alt)
A voz e a banda vêm da própria música, separadas; a soma das duas é a gravação original. Assim só muda a proporção."""
import json, subprocess, sys, time
from pathlib import Path
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from ouvir import audio
SR = 44100
AQUI = Path(__file__).resolve().parent
NIVEIS = {"medio": (-8, .45, 28), "pesado": (-14, .7, 22)}  # (voz em dB sobre a banda, RT60 s, relação sinal/ruído dB)

def rms_ativa(x):
    m = x.mean(0); q = m[: len(m) // 4410 * 4410].reshape(-1, 4410); e = np.sqrt((q ** 2).mean(1) + 1e-12)
    return np.sqrt((e[e > e.max() * .1] ** 2).mean()), e

def simular(voz, banda, nivel, semente=0):
    db, rt, snr = NIVEIS[nivel]; r = np.random.default_rng(semente)
    rv, ev = rms_ativa(voz); rb, _ = rms_ativa(banda)
    x = (voz * (rb / rv if rv > 1e-5 else 0) * 10 ** (db / 20) + banda).mean(0)
    n = int(rt * SR); t = np.arange(n) / SR
    ir = r.standard_normal(n) * np.exp(-6.9 * t / rt); ir[: int(.004 * SR)] = 0
    ir *= 10 ** (-3 / 20) / np.sqrt((ir ** 2).sum()); ir[0] = 1.0            # som direto só 3 dB acima da sala
    x = fftconvolve(x, ir)[: len(x)]
    x = sosfilt(butter(2, [110, 9000], "bandpass", fs=SR, output="sos"), x)   # microfone de celular
    x += r.standard_normal(len(x)) * np.sqrt((x ** 2).mean()) * 10 ** (-snr / 20)
    x = x / np.sqrt((x ** 2).mean()) * .28                                      # ganho automático alto
    return np.clip(np.tanh(1.6 * x) / 1.2, -.75, .75).astype("f4")            # compressão e estouro

def gravar(p, x):
    p.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([audio.ffmpeg(), "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-protocol_whitelist", "file,pipe", "-format_whitelist", "f32le", "-i", "pipe:0", "-c:a", "aac", "-b:a", "96k", str(p)],
                   input=x.tobytes(), check=True)

if __name__ == "__main__":
    import torch
    from ouvir.separar import Voz
    voz = Voz(); seg = dur = 0
    torch.cuda.reset_peak_memory_stats()
    for l in ("en", "es"):
        for p in sorted((AQUI / "dados/jam-alt/subsets" / l / "audio").glob("*.mp3")):
            d = AQUI / "dados/ensaio" / l / p.stem
            if (d / "pesado.m4a").exists(): continue
            x = audio.ler(p); t = time.time(); v = voz(x); seg += time.time() - t; dur += x.shape[1] / SR
            b = x - v
            d.mkdir(parents=True, exist_ok=True); sf.write(d / "voz16.flac", __import__("soxr").resample(v.mean(0), SR, 16000), 16000)
            for i, n in enumerate(NIVEIS): gravar(d / f"{n}.m4a", simular(v, b, n, i))
            print(p.stem, round(dur), round(seg), flush=True)
    print(f"separação: {seg/max(dur,1)*60:.2f} s por minuto de áudio; pico de memória {torch.cuda.max_memory_allocated()/2**30:.2f} GiB")
