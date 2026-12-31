"""Conferência fora do gerador: ensaios de bandas de verdade publicados no Internet Archive (uma faixa por música, gravação ambiente), remontados com
conversa de podcasts entre as músicas. Nada disso entra no treino nem é redistribuído; só mede.
Uso: BM_FFMPEG=... python reais.py <lista.txt>     linhas "banda <identificador>" ou "conversa <identificador>"
Grava dados/e/real_*.m4a/.json (remontados, gabarito = bordas da faixa) e dados/fita/*.npy (fitas inteiras, sem gabarito: "fita <identificador>")."""
import json, re, subprocess, sys, urllib.parse
from pathlib import Path
import numpy as np
from remoto import pedir
from som import FF, SR, bordas, ler
D = Path(__file__).resolve().parent / "dados"; C, S, T = D / "ia", D / "e", D / "fita"
for p in (C, S, T): p.mkdir(exist_ok=True)
IA = "https://archive.org"

def baixa(ident, limite=40):
    """Faixas de um item como PCM de 16 kHz, na ordem dos nomes; prefere o .mp3 derivado."""
    fs = [f["name"] for f in json.loads(pedir(f"{IA}/metadata/{urllib.parse.quote(ident)}"))["files"]]; r = []
    fs = [f for f in fs if f.lower().endswith((".mp3", ".m4a")) and not re.search(r"_64kb|(^|/)Z-|edit|^go ", f)]
    for i, f in enumerate(sorted(fs)[:limite]):
        p = C / f"{ident}_{i:02d}.npy"
        if not p.exists():
            t = C / ("t" + Path(f).suffix); t.write_bytes(pedir(f"{IA}/download/{urllib.parse.quote(ident)}/{urllib.parse.quote(f)}")); np.save(p, ler(t)); t.unlink()
        r.append(np.load(p, mmap_mode="r"))
    print(ident, len(r), "faixas", round(sum(map(len, r)) / SR / 60), "min", flush=True); return r
def forte(x): q = x[: len(x) // 3200 * 3200].reshape(-1, 3200).astype("f4"); return np.sqrt(np.percentile((q ** 2).mean(1), 85) + 1)

def main():
    L = [l.split() for l in open(sys.argv[1]) if l.strip()]; pega = lambda t: [(i, baixa(i)) for k, i in L if k == t]
    falas = [x[SR * 300: -SR * 120] for _, xs in pega("conversa") for x in xs if len(x) > SR * 900]; bandas = pega("banda")
    for i, xs in pega("fita"):
        for j, x in enumerate(xs): np.save(T / f"{i}_{j}.npy", x)
    r = np.random.default_rng(77)
    for n, (ident, xs) in enumerate(bandas):
        fora = [x for i, ys in bandas if i != ident for x in ys]; out, G, t = [], [], 0
        def poe(y): nonlocal t; out.append(np.clip(y, -32767, 32767).astype("i2")); t += len(y)
        def conversa(seg):
            f = falas[int(r.integers(len(falas)))]; i = int(r.integers(0, len(f) - seg * SR)); y = f[i: i + int(seg * SR)].astype("f4"); y *= nv * 10 ** (r.uniform(-16, 0) / 20) / forte(y)
            if r.random() < .5:      # frases tocadas por cima e entre a conversa
                for _ in range(int(r.integers(1, 4))):
                    q = fora[int(r.integers(len(fora)))]; k = int(r.uniform(2, 9) * SR); a = int(r.integers(0, len(q) - k)); b = int(r.integers(0, max(1, len(y) - k))); z = q[a: a + k].astype("f4"); z *= nv * 10 ** (r.uniform(-14, -2) / 20) / forte(z); z[-800:] *= np.linspace(1, 0, 800); y[b: b + k] += z[: len(y) - b]
            y[:1600] *= np.linspace(0, 1, 1600); y[-1600:] *= np.linspace(1, 0, 1600); return y
        nv = forte(np.concatenate([x[: 60 * SR] for x in xs])); poe(conversa(r.uniform(10, 60)))
        for x in xs:
            a, b = bordas(x, 32); x = x[int(a * SR): int(b * SR)]; ini = t; poe(x.astype("f4"))
            if len(x) > 20 * SR: G.append(dict(start=ini / SR, musica=ini / SR, end=t / SR, tags=["real"]))
            poe(conversa(r.uniform(12, 70)))
        x = np.concatenate(out); p = S / f"real_{n:04d}"; ruido = r.standard_normal(len(x)).astype("f4") * nv * 10 ** (-38 / 20); x = np.clip(x + ruido, -32767, 32767).astype("i2")
        subprocess.run([FF, "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "pipe:0", "-c:a", "aac", "-b:a", "96k", str(p) + ".m4a"], input=x.tobytes(), check=True)
        json.dump(dict(dur=len(x) / SR, musicas=G, toca=[[g["start"], g["end"], 0] for g in G], ignora=[]), open(str(p) + ".json", "w")); print(p.name, len(G), "músicas", round(len(x) / SR / 60), "min", flush=True)
if __name__ == "__main__": main()
