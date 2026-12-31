"""Leitura e recorte das fontes da bancada (16 kHz mono)."""
import os, shutil, subprocess
import numpy as np
SR = 16000; FF = os.environ.get("BM_FFMPEG") or shutil.which("ffmpeg")

def ler(p, ini=0, fim=None):
    c = [FF, "-v", "error", "-nostdin", "-protocol_whitelist", "file,pipe"] + (["-ss", str(ini)] if ini else []) + ["-i", str(p)] + (["-t", str(fim - ini)] if fim else [])
    return np.frombuffer(subprocess.run(c + ["-map", "0:a:0", "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], capture_output=True, check=True).stdout, np.int16)
def nivel(x, h=1600):
    q = x[: len(x) // h * h].reshape(-1, h).astype("f4") / 32768
    return 10 * np.log10((q ** 2).mean(1) + 1e-10)
def bordas(x, abaixo=42):
    """Primeiro e último instante com som (0,1 s), relativo ao nível forte."""
    n = nivel(x); ref = np.percentile(n, 90); i = np.flatnonzero(n > max(ref - abaixo, -75))
    return i[0] * .1, (i[-1] + 1) * .1
def fade(x):
    """Instante em que começa o fade-out de estúdio, ou None."""
    n = nivel(x); k = len(n) // 10; m = np.median(n[: k * 10].reshape(k, 10), 1)
    if k < 40: return None
    ref = np.median(m[-60:-20]) if k > 60 else np.median(m)
    f = k
    while f > 1 and m[f - 1] < ref - 4: f -= 1
    t = k - f
    if 4 <= t <= 30 and np.mean(np.diff(m[f - 1:]) < .7) > .85: return max(0, (f - 2)) * 1.0
    return None
