"""Junta Qwen e Whisper por pedaço e mede quantas palavras de cada um estão certas."""
import json, sys
from pathlib import Path
import numpy as np, jiwer
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from ouvir.transcrever import normalizar as N, semelhanca, sem_repeticao, inventada
S = Path(__file__).resolve().parent / "saida"
def certas(ref, hips):
    """por pedaço: (palavras certas, palavras ditas)"""
    ws = [N(h).split() for h in hips]; dono = [i for i, w in enumerate(ws) for _ in w]; c = np.zeros(len(ws)); n = np.array([len(w) for w in ws])
    if not dono: return c, n
    a = jiwer.process_words(N(ref), " ".join(" ".join(w) for w in ws if w)).alignments[0]
    for x in a:
        if x.type == "equal":
            for k in range(x.hyp_start_idx, x.hyp_end_idx): c[dono[k]] += 1
    return c, n
def linhas(conds=("medio+sep", "pesado+sep", "original+sep")):
    for cond in conds:
        q, w = (json.load(open(S / f"rec/{m}_{cond}.json", encoding="utf8")) for m in ("qwen", "whisper"))
        for k in q:
            hq = [sem_repeticao(h["text"]) for h in q[k]["hip"]]; hw = [sem_repeticao(h["text"]) for h in w[k]["hip"]]
            if len(hq) != len(hw): print("pedaços diferentes", k); continue
            cq, nq = certas(q[k]["ref"], hq); cw, nw = certas(w[k]["ref"], hw)
            for i in range(len(hq)):
                yield dict(cond=cond, mus=k, i=i, q=hq[i], w=hw[i], cq=cq[i], nq=nq[i], cw=cw[i], nw=nw[i], ac=semelhanca(hq[i], hw[i]),
                           lq=q[k]["hip"][i]["logprob"], lw=w[k]["hip"][i]["logprob"], sv=w[k]["hip"][i]["sem_voz"], kq=q[k]["hip"][i]["compressao"], kw=w[k]["hip"][i]["compressao"])
if __name__ == "__main__":
    L = list(linhas()); print(len(L))
    L = [l for l in L if l["nq"] >= 1]
    p = np.array([l["cq"] / l["nq"] for l in L]); peso = np.array([l["nq"] for l in L])
    for f in ("ac", "lq", "lw", "sv", "kq", "kw", "nq"):
        v = np.array([l[f] for l in L], float); o = np.argsort(v); print(f, "corr", round(np.corrcoef(v, p)[0, 1], 3), [f"{v[g].mean():.2f}:{(p[g]*peso[g]).sum()/peso[g].sum():.2f}" for g in np.array_split(o, 8)])
    X = np.array([[l["ac"], np.exp(l["lq"]), np.exp(l["lw"]), l["ac"] * np.exp(l["lq"]), 1] for l in L]); W = np.sqrt(peso)[:, None]
    c = np.linalg.lstsq(X * W, p * W[:, 0], rcond=None)[0]; print("ajuste", c.round(3), "corr", np.corrcoef(X @ c, p)[0, 1].round(3))
    # e quando o Whisper vence?
    for a, b in ((0, .2), (.2, .4), (.4, .6), (.6, .8), (.8, 1.01)):
        g = [l for l in L if a <= l["ac"] < b]
        if g: print(a, len(g), "qwen certas/ditas", round(sum(l["cq"] for l in g) / sum(l["nq"] for l in g), 3), "whisper", round(sum(l["cw"] for l in g) / max(1, sum(l["nw"] for l in g)), 3), "recuperadas q/w", sum(l["cq"] for l in g), sum(l["cw"] for l in g))
    for cond in ("medio+sep", "pesado+sep", "original+sep"):
        g = [l for l in L if l["cond"] == cond]; print(cond, "precisão das palavras do Qwen", round(sum(l["cq"] for l in g) / sum(l["nq"] for l in g), 3), "Whisper", round(sum(l["cw"] for l in g) / sum(l["nw"] for l in g), 3))
