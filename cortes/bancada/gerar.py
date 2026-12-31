"""Gera ensaios e guarda só as representações (para o treino) ou também o áudio .m4a (para o teste completo). Só processador.
Uso: BM_FFMPEG=... python gerar.py <parte> <primeira semente> <quantos> [audio] [chave=valor...]   (NP = processos, OUVIDO = modelos .onnx)
Depois de reais.py: python gerar.py real 0 <quantos>"""
import json, os, subprocess, sys, time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
AQUI = Path(__file__).resolve().parent; S = AQUI / "dados/e"; S.mkdir(exist_ok=True); sys.path.insert(0, str(AQUI.parent))
os.environ.setdefault("BM_CORTES_FIOS", "1")
import perfil as P                       # o mesmo código do uso: o treino vê exatamente o que o app vai ver
OUVIDO = os.environ.get("OUVIDO", "ouvido").split(","); _s = {}

def rep(x):
    """x int16 -> dict com as representações de cada modelo e o detalhe."""
    f = x.astype("f4") / 32768; r = {}
    for m in OUVIDO:
        if m not in _s: _s[m] = P.sessao(m + ".onnx")
        a, det, vol, _ = P.ouvir((f[i: i + 512000] for i in range(0, len(f), 512000)), _s[m]); r |= {m: a, "local": det, "vol": vol.astype("f2")}
    return r
def um(a):
    parte, sem, audio, o = a; from ensaio import ensaio
    b = S / f"{parte}{o.get('grupo', '')}_{sem:04d}"
    if parte == "real" and not b.with_suffix(".npz").exists():        # já montado por reais.py: só falta ouvir
        x = (np.concatenate(list(P.pcm(str(b) + ".m4a"))) * 32768).astype("i2"); np.savez(str(b) + ".npz", **rep(x)); return len(x) / 16000
    if b.with_suffix(".json").exists(): return 0
    try: x, g = ensaio(sem, parte, **{k: v for k, v in o.items() if k != "grupo"})
    except ValueError as e: print("pulei a semente", sem, e, flush=True); return 0
    if audio:
        tx = str(np.random.default_rng(sem).choice([48, 64, 96, 128])) + "k"
        subprocess.run([P.ffmpeg(), "-v", "error", "-y", "-f", "s16le", "-ar", "16000", "-ac", "1", "-i", "pipe:0", "-ar", "44100", "-c:a", "aac", "-b:a", tx, str(b) + ".m4a"], input=x.tobytes(), check=True)
        x = (np.concatenate(list(P.pcm(str(b) + ".m4a"))) * 32768).astype("i2")
    np.savez(str(b) + ".npz", **rep(x)); json.dump(g, open(str(b) + ".tmp", "w")); os.replace(str(b) + ".tmp", str(b) + ".json"); return len(x) / 16000

if __name__ == "__main__":
    parte, ini, n = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); o = {k: json.loads(v) for k, v in (a.split("=", 1) for a in sys.argv[4:] if "=" in a)}; t0 = time.time(); seg = 0
    with ProcessPoolExecutor(int(os.environ.get("NP", 3))) as ex:
        for i, r in enumerate(ex.map(um, [(parte, s, "audio" in sys.argv[4:], o) for s in range(ini, ini + n)])):
            seg += r
            if i % 10 == 9: print(parte, i + 1, f"{seg/3600:.1f} h de ensaio em {time.time()-t0:.0f} s", flush=True)
