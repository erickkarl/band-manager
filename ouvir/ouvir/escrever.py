"""Rascunho de tablatura e partitura a partir das faixas separadas: notas -> ritmo -> dedilhado -> um arquivo alphaTex."""
from __future__ import annotations

import re
from pathlib import Path

import numpy as np
import soxr

from . import audio, partitura as P, separar

SR = 44100


def _faixa(caminho: str) -> np.ndarray:
    return audio.ler(caminho, canais=1)[0]


def _porcompasso(time) -> int:
    m = re.match(r"\s*(\d+)", str(time or ""))
    n = int(m[1]) if m else 4
    return n if 2 <= n <= 12 else 4


def _uma_por_vez(notas: list[dict], corte: float) -> list[dict]:
    """Instrumento de uma nota por vez: tira as fracas, os harmônicos e as sobreposições."""
    v = [n for n in notas if n["certeza"] >= corte]
    r: list[dict] = []
    for n in v:
        if r and n["ini"] - r[-1]["ini"] < .05:                       # duas ao mesmo tempo: fica a mais certa
            if n["certeza"] > r[-1]["certeza"]:
                r[-1] = n
            continue
        r.append(n)
    for a, b in zip(r, r[1:]):
        a["fim"] = min(a["fim"], b["ini"])
    return r


# ---------------------------------------------------------------- baixo

class Baixo:
    nome, faixa = "Baixo", "baixo"

    def __init__(self, x: np.ndarray, andar):
        from .notas import Notas

        x = soxr.resample(x, SR, 16000).astype(np.float32)
        m = Notas()
        nivel = float(np.quantile(np.abs(x), .999))
        self.notas = _uma_por_vez(m(x / max(nivel, 1e-3) * .7, andar), .3)
        self.notas = [n for n in self.notas if 21 <= n["nota"] <= 67]

    def confianca(self) -> float:
        return float(np.mean([n["certeza"] for n in self.notas])) if self.notas else 0.0

    def tex(self, g: P.Grade, afinacao, comuns) -> tuple[str, int, str]:
        v, terc = P.quantizar(self.notas, g)
        cordas, aviso = P.afinar_baixo([n["nota"] for n in v], afinacao)
        for n, cf in zip(v, P.dedilhar(v, cordas)):
            n["cf"] = cf
        v = [n for n in v if n["cf"]]
        cab = ['\\track ("Baixo" "Bx")', "\\instrument 33", "\\tuning (" + " ".join(P.nome(c) for c in cordas) + ")", "\\displaytranspose 12"]
        ini, bat = comuns(tem_clave="\\clef f4")
        linhas = P.compassos_tex(v, terc, g, lambda n, lig: f"{'-' if lig else n['cf'][1]}.{n['cf'][0]}", ini, bat)
        self.escritas = v
        return "\n".join(cab) + "\n" + " |\n".join(linhas), len(v), aviso


# ---------------------------------------------------------------- voz

class Voz:
    nome, faixa = "Voz", "voz"

    def __init__(self, x: np.ndarray, andar):
        from .canto import Canto

        self.notas = [n for n in Canto()(x, andar) if 36 <= n["nota"] <= 88]

    def confianca(self) -> float:
        return float(np.mean([n["certeza"] for n in self.notas])) if self.notas else 0.0

    def tex(self, g: P.Grade, afinacao, comuns) -> tuple[str, int, str]:
        v, terc = P.quantizar(self.notas, g)
        v = [dict(n) for n in v]
        # voz grave na clave de sol fica cheia de linhas: escreve uma oitava acima do som, como em qualquer partitura de canto
        grave = float(np.median([n["nota"] for n in v])) < 62
        cab = ['\\track ("Voz" "Vz")', "\\instrument 53", "\\staff {score}", "\\tuning piano"] + (["\\displaytranspose 12"] if grave else [])
        ini, bat = comuns(tem_clave="\\clef g2")
        linhas = P.compassos_tex(v, terc, g, lambda n, lig: P.nome(n["nota"]) + ("{t}" if lig else ""), ini, bat)
        return "\n".join(cab) + "\n" + " |\n".join(linhas), len(v), ""


# ---------------------------------------------------------------- bateria

class Bateria:
    nome, faixa = "Bateria", "bateria"
    TEX = {0: "KickHit", 1: "SnareHit", 2: "MidTomHit", 3: "HiHatClosed", 4: "CrashHighHit"}

    def __init__(self, x: np.ndarray, andar):
        from .bateria import Bateria as Rede

        self.notas = []
        for n in Rede()(x):
            u = self.notas[-1] if self.notas else None
            if u and n["ini"] - u["ini"] < .035:                             # mesma batida em peças diferentes
                u["pecas"] = u["pecas"] | {n["nota"]}
                u["certeza"] = max(u["certeza"], n["certeza"])
            else:
                self.notas.append(dict(ini=n["ini"], fim=n["fim"], certeza=n["certeza"], pecas={n["nota"]}))
        andar(1.0)

    def confianca(self) -> float:
        return float(np.mean([n["certeza"] for n in self.notas])) if self.notas else 0.0

    def tex(self, g: P.Grade, afinacao, comuns) -> tuple[str, int, str]:
        v, terc = P.quantizar(self.notas, g)
        for n, p in zip(v, v[1:] + [None]):                                  # cada golpe vai até o próximo ou até o fim da batida
            n["b"] = min((n["a"] // P.T + 1) * P.T, p["a"] if p else 10 ** 9)
        ini, bat = comuns(com_tom=False)
        linhas = P.compassos_tex(v, terc, g, lambda n, lig: "(" + " ".join(self.TEX[k] for k in sorted(n["pecas"])) + ")", ini, bat)
        return "\n".join(['\\track ("Bateria" "Bt")', "\\instrument percussion", "\\articulation defaults"]) + "\n" + " |\n".join(linhas), len(v), ""


INSTRUMENTOS = {"voz": Voz, "baixo": Baixo, "bateria": Bateria}


# ---------------------------------------------------------------- arquivo

def _acordes_por_batida(g: P.Grade, acordes) -> dict:
    """batida -> propriedade alphaTex com a cifra, só nas trocas."""
    r = {}
    for c in acordes or []:
        if c.get("chord"):
            b = int(round(float(g.pos(c["start"]))))
            if 0 <= b < len(g.b):
                r[b] = f"ch {P.aspas(c['chord'])}"
    return r


def escrever(faixas: dict, analise: dict, title: str = "", artist: str = "", afinacao=None, saida: str = ".", aoAndar=None) -> list[dict]:
    andar = aoAndar or (lambda *_: None)
    quais = [(k, c) for k, c in INSTRUMENTOS.items() if faixas.get(k)]
    if not quais:
        raise ValueError("nenhuma das faixas enviadas pode ser escrita (aceitas: " + ", ".join(INSTRUMENTOS) + ")")
    andar("lendo as faixas", 0)
    sons = {k: _faixa(faixas[k]) for k, _ in quais}
    dur = max(len(x) for x in sons.values()) / SR
    g = P.Grade(analise.get("beats") or [], analise.get("downbeats"), _porcompasso(analise.get("time")), dur, _pistas(sons))
    feitos = []
    for i, (k, c) in enumerate(quais):
        f0, passo = .05 + .85 * i / len(quais), .85 / len(quais)
        texto = f"ouvindo {'a' if k in ('voz', 'bateria') else 'o'} {k}"
        andar(texto, f0)
        feitos.append((k, c(sons[k], lambda f, a=f0, b=passo: andar(texto, a + b * f))))
        separar.liberar()
    andar("escrevendo a partitura", .92)
    bpm = analise.get("bpm") or 60 / g.passo
    tom = P.armadura(analise.get("key"))
    acordes = _acordes_por_batida(g, analise.get("chords"))
    pecas, r, primeira = [], [], True
    for k, inst in feitos:
        if not inst.notas:
            r.append(dict(instrumento=k, arquivo=None, confianca=0.0, notas=0, aviso="nenhuma nota encontrada nesta faixa"))
            continue

        def comuns(tem_clave="", com_tom=True, primeira=primeira):
            def comeco(j):
                s, q = [], g.compassos[j][1]
                if j == 0 or q != g.compassos[j - 1][1]:
                    s.append(f"\\ts ({q} 4)")
                if j == 0:
                    s += [x for x in (tom if com_tom else None, tem_clave) if x]
                return " ".join(s)
            return comeco, (acordes if primeira else None)

        t, n, aviso = inst.tex(g, afinacao if k == "baixo" else None, comuns)
        pecas.append(t)
        primeira = False
        r.append(dict(instrumento=k, arquivo="", confianca=round(inst.confianca(), 2), notas=n,
                      aviso="; ".join(x for x in ("rascunho feito pelo computador: confira ouvindo", aviso) if x)))
    if pecas:
        pasta = Path(saida)
        pasta.mkdir(parents=True, exist_ok=True)
        arq = pasta / "rascunho.alphatex"
        cab = f"\\title {P.aspas(title or 'Sem título')}\n" + (f"\\artist {P.aspas(artist)}\n" if artist else "")
        cab += "\\subtitle \"Rascunho automático\"\n" + f"\\tempo {max(20, min(400, round(bpm)))}\n"
        arq.write_text(cab + "\n".join(pecas) + "\n", encoding="utf-8")
        for d in r:
            if d["notas"]:
                d["arquivo"] = str(arq)
    andar("pronto", 1)
    return r


def _pistas(sons: dict):
    """Força dos ataques graves ao longo do tempo: só usada quando a análise não traz o começo dos compassos."""
    x = sons.get("bateria", sons.get("baixo"))
    if x is None:
        return None
    from scipy.signal import butter, sosfilt

    h = SR // 100
    y = sosfilt(butter(2, 150, fs=SR, output="sos"), x)
    e = np.sqrt((y[: len(y) // h * h].reshape(-1, h) ** 2).mean(1) + 1e-9)
    d = np.maximum(0, np.diff(np.log(e + 1e-4), prepend=np.log(e[0] + 1e-4)))
    d = np.convolve(d, np.ones(9), "same")
    return np.arange(len(d)) / 100, np.clip(d / max(float(np.quantile(d, .99)), 1e-6), 0, 1)
