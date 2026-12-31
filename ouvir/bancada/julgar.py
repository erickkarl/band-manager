"""Escolhe os cortes de _julgar: palavras certas em português e em inglês/espanhol contra frases inventadas nos instrumentais."""
import json, sys, re
from pathlib import Path
import numpy as np
from ouvir.transcrever import normalizar as N, semelhanca, sem_repeticao, inventada, _julgar
from bancada.calibrar import certas, linhas, S
from bancada.letras.pt import LETRAS
C = S / "completo"
def pt():
    d = {}
    for a in ("pt_medio", "pt"):
        if (C / f"{a}.json").exists(): d.update({k if "/" in k else f"pt/medio/{k}": v for k, v in json.load(open(C / f"{a}.json", encoding="utf8")).items()})
    for k, v in d.items():
        n = k.split("/")[-1]; ref = LETRAS[n] if isinstance(LETRAS[n], str) else LETRAS[n][-1]
        ref = re.sub(r"\[[^\]]*\]", " ", ref); p = v["partes"]
        cq, nq = certas(ref, [sem_repeticao(x["qwen"]["text"]) for x in p]); cw, nw = certas(ref, [sem_repeticao(x["whisper"]["text"]) for x in p])
        for x, a, b, c, e in zip(p, cq, nq, cw, nw): yield dict(mus=k, cond="pt-" + k.split("/")[1], w=x["whisper"], q=x["qwen"], cq=a, nq=b, cw=c, nw=e, nref=len(N(ref).split()))
def neg():
    for k, v in json.load(open(C / "negativos.json", encoding="utf8")).items():
        for x in v["partes"]: yield dict(mus=k, w=x["whisper"], q=x["qwen"], dur=x["end"] - x["start"])
if __name__ == "__main__":
    if (C / "negativos.json").exists():
        d = json.load(open(C / "negativos.json", encoding="utf8")); V = list(neg()); print("trechos", len(d), "com algum pedaço ativo", sum(bool(v["partes"]) for v in d.values()), "pedaços", len(V), "min", round(sum(v["dur"] for v in V) / 60, 1))
        for v in sorted(V, key=lambda v: -semelhanca(v["q"]["text"], v["w"]["text"]))[:40]: print(round(semelhanca(v["q"]["text"], v["w"]["text"]), 2), v["mus"][:30], round(v["dur"], 1), "| q", round(v["q"]["logprob"], 2), v["q"]["text"][:70].replace("\n", "/"), "| w", round(v["w"]["logprob"], 2), round(v["w"]["sem_voz"], 2), v["w"]["text"][:70].replace("\n", "/"))
        print("com texto do qwen", sum(bool(v["q"]["text"]) for v in V), "whisper", sum(bool(v["w"]["text"]) for v in V))
    L = list(pt())
    for c in sorted({l["cond"] for l in L}):
        g = [l for l in L if l["cond"] == c]; t = sum({l["mus"]: l["nref"] for l in g}.values()); print(c, "palavras", t, "q certas", sum(l["cq"] for l in g) / t, "de", sum(l["nq"] for l in g), "w certas", sum(l["cw"] for l in g) / t, "de", sum(l["nw"] for l in g))
    for a, b in ((0, .1), (.1, .2), (.2, .4), (.4, .6), (.6, .8), (.8, 1.01)):
        g = [l for l in L if a <= semelhanca(l["q"]["text"], l["w"]["text"]) < b]
        if g: print(a, len(g), "q", round(sum(l["cq"] for l in g) / max(1, sum(l["nq"] for l in g)), 2), "w", round(sum(l["cw"] for l in g) / max(1, sum(l["nw"] for l in g)), 2), sum(l["cq"] for l in g), sum(l["cw"] for l in g))
    X = [l for l in L if l["nw"]]; y = np.array([l["cw"] / l["nw"] for l in X]); A = np.array([[semelhanca(l["q"]["text"], l["w"]["text"]), np.exp(l["w"]["logprob"]), l["w"]["sem_voz"], np.exp(l["q"]["logprob"])] for l in X])
    if len(X) > 5: print("corr certeza w pt: acordo, lw, sem_voz, lq", [round(np.corrcoef(a, y)[0, 1], 3) for a in A.T])
