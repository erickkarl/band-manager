"""Medidas: músicas achadas, falsas, partidas, coladas e erro nas bordas."""
import json, sys, collections
from pathlib import Path
import numpy as np
S = Path(__file__).resolve().parent / "dados/e"
def comparar(P, G, minimo=60):
    G = [g for g in G if g["end"] - g["start"] >= minimo]; r = dict(n=len(G), p=len(P), achadas=0, falsas=0, partidas=0, coladas=0, ei=[], ef=[], det=[])
    I = np.array([[max(0, min(p["end"], g["end"]) - max(p["start"], g["start"])) for g in G] for p in P]).reshape(len(P), len(G))
    dp = np.array([p["end"] - p["start"] for p in P]); dg = np.array([g["end"] - g["start"] for g in G])
    for j, g in enumerate(G):
        u = I[:, j] / (dp + dg[j] - I[:, j]) if len(P) else np.zeros(0); i = int(u.argmax()) if len(u) else -1
        ok = i >= 0 and u[i] >= .5; r["achadas"] += ok
        partida = int((I[:, j] > 10).sum()) > 1; r["partidas"] += partida
        a, b = (P[i]["start"] - g["start"], P[i]["end"] - g["end"]) if ok else (None, None)
        if ok: r["ei"].append(a); r["ef"].append(b)
        r["det"].append((g, ok, partida, a, b))
    for i in range(len(P)):
        c = int((I[i] > .5 * dg).sum()); r["coladas"] += c > 1; r["falsas"] += I[i].sum() < .5 * dp[i] and c == 0
    return r
def somar(rs):
    s = {k: sum(r[k] for r in rs) for k in ("n", "p", "achadas", "falsas", "partidas", "coladas")}; ei = np.abs(np.concatenate([r["ei"] for r in rs])); ef = np.abs(np.concatenate([r["ef"] for r in rs]))
    s |= dict(ini_med=np.median(ei), ini_p90=np.percentile(ei, 90), fim_med=np.median(ef), fim_p90=np.percentile(ef, 90), ini_1s=(ei <= 1).sum() / s["n"], fim_2s=(ef <= 2).sum() / s["n"], ambas_1s=((ei <= 1) & (ef <= 1)).sum() / s["n"], ambas_2s=((ei <= 2) & (ef <= 2)).sum() / s["n"], certas=((ei <= 1) & (ef <= 2)).sum() / s["n"])
    return {k: round(float(v), 3) if isinstance(v, (float, np.floating)) else int(v) for k, v in s.items()}
def por_etiqueta(rs):
    c = collections.defaultdict(list)
    for r in rs:
        for g, ok, pt, a, b in r["det"]:
            for e in set(t for t in g["tags"] if not any(ch.isdigit() for ch in t)) | {"todas"}: c[e].append((ok, pt, ok and abs(a) <= 1, ok and abs(b) <= 2))
    return {k: (len(v), *[round(float(np.mean([x[i] for x in v])), 2) for i in range(4)]) for k, v in sorted(c.items())}
def carregar(pref): return {p.stem: json.load(open(p)) for p in sorted(S.glob(pref + "_*.json"))}
if __name__ == "__main__":     # python medir.py <previsões.json> <parte>   (uma previsão só, ou várias: {ajuste: {ensaio: [...]}})
    P = json.load(open(sys.argv[1])); G = carregar(sys.argv[2]); varias = P if isinstance(next(iter(P.values())), dict) else {"": P}
    for nome, p in varias.items():
        rs = [comparar(p[k], G[k]["musicas"]) for k in G if k in p]; print(nome, somar(rs))
    if len(varias) == 1:
        print("etiqueta: (n, achada, partida, começo ≤1 s, fim ≤2 s)")
        for k, v in por_etiqueta(rs).items(): print(f"  {k:14}", v)
