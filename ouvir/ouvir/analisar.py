"""Batidas, andamento, compasso, tom, acordes e faixas de estudo de uma gravação enviada pela banda."""
from __future__ import annotations

import os
import re
import tempfile
from collections import Counter
from pathlib import Path

import numpy as np
import soundfile as sf
import soxr
import torch

from . import audio, modelos, separar

SR_B = 22050
LIMITE = 30 * 60          # s; acima disto não é uma música

# ---------------------------------------------------------------- batidas

def batidas(x: np.ndarray, sr: int = SR_B):
    """mono -> (batidas, primeiras do compasso) em segundos."""
    from beat_this.inference import Audio2Beats

    m = Audio2Beats(str(modelos.pasta("batidas") / "final0.ckpt"), separar.aparelho(), separar.aparelho() == "cuda")
    b, d = m(x, sr)
    return np.asarray(b, float), np.asarray(d, float)


def andamento(b: np.ndarray) -> tuple[float | None, float]:
    """BPM do pulso que mais se repete e quanto da música fica nele (0..1)."""
    if len(b) < 8:
        return None, 0.0
    i = np.diff(b)
    i = i[(i > .2) & (i < 2.0)]
    if len(i) < 6:
        return None, 0.0
    # centro: o intervalo que cobre mais tempo de música; a mediana erra quando o modelo alterna entre pulso e meio pulso
    centro = i[int(np.argmax([i[np.abs(i / c - 1) < .05].sum() for c in i]))]
    bons = i[np.abs(i / centro - 1) < .08]
    # média dos intervalos próximos do centro: um intervalo sozinho fica preso à grade de 20 ms do modelo
    bpm = 60 / bons.mean()
    firme = float(np.mean(np.abs(i / centro - 1) < .05))
    return round(float(bpm), 1), round(firme, 3)


def compasso(b: np.ndarray, d: np.ndarray) -> str | None:
    """Batidas por compasso mais comum; None se não houver maioria clara."""
    if len(d) < 4 or len(b) < 8:
        return None
    pos = np.searchsorted(b, d - .03)
    n = Counter(int(v) for v in np.diff(pos) if 1 < v < 13)
    if not n:
        return None
    k, q = n.most_common(1)[0]
    if q / sum(n.values()) < .5:
        return None
    return {2: "2/4", 3: "3/4", 4: "4/4", 5: "5/4", 6: "6/8", 7: "7/4"}.get(k)


# ---------------------------------------------------------------- tom

def tom(x: np.ndarray, sr: int = SR_B) -> dict:
    import keysh

    r = keysh.Keysh().from_excerpts([x], sr)
    p = np.asarray(r["song"], float)
    o = np.argsort(-p)

    def nome(j):
        nota, modo = keysh.KEYS[int(j)].split()
        if modo == "minor":
            return {"Db": "C#", "Gb": "F#", "Ab": "G#", "D#": "Eb", "A#": "Bb"}.get(nota, nota) + "m"
        return {"C#": "Db", "G#": "Ab", "D#": "Eb", "A#": "Bb", "Gb": "F#"}.get(nota, nota)

    return dict(key=nome(o[0]), confianca=round(float(p[o[0]]), 3), segundo=nome(o[1]), cents=r["cents"])


# ---------------------------------------------------------------- acordes

_QUAL = {"maj": "", "min": "m", "7": "7", "maj7": "7M", "min7": "m7", "dim": "dim", "aug": "aug", "sus2": "sus2", "sus4": "sus4",
         "maj6": "6", "min6": "m6", "dim7": "dim7", "hdim7": "m7(b5)", "minmaj7": "m(7M)", "9": "9", "maj9": "7M(9)", "min9": "m7(9)",
         "11": "11", "min11": "m11", "13": "13", "maj13": "7M(13)", "min13": "m13", "sus4(b7)": "7sus4", "sus4(b7,9)": "9sus4"}
_INTERVALO = {"b2": 1, "2": 2, "b3": 3, "3": 4, "4": 5, "#4": 6, "b5": 6, "5": 7, "#5": 8, "b6": 8, "6": 9, "b7": 10, "7": 11, "9": 2, "b9": 1}
_NOTAS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
_ALTURA = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def _altura(n: str) -> int:
    return (_ALTURA[n[0]] + n.count("#") - n.count("b")) % 12


def cifra(rotulo: str, bemol: bool | None = None) -> str:
    """'E:min7/b3' -> 'Em7/G'. Sem acorde vira ''. bemol escolhe C#/Db conforme o tom."""
    if rotulo in ("N", "X", "N.C."):
        return ""
    base, _, baixo = rotulo.partition("/")
    raiz, _, q = base.partition(":")
    nomes = list(_NOTAS)
    if bemol is True:
        nomes[1], nomes[6] = "Db", "Gb"
    elif bemol is False:
        nomes[3], nomes[8], nomes[10] = "D#", "G#", "A#"
    r = _altura(raiz)
    s = nomes[r] + _QUAL.get(q or "maj", re.sub(r"^min", "m", re.sub(r"^maj", "", q)))
    if baixo in _INTERVALO:
        s += "/" + nomes[(r + _INTERVALO[baixo]) % 12]
    return s


# tons escritos com bemóis; os demais usam sustenidos
_BEMOIS = {"F", "Bb", "Eb", "Ab", "Db", "Dm", "Gm", "Cm", "Fm", "Bbm", "Ebm"}


class Acordes:
    """lv-chordia (cinco redes somadas + HMM). Guarda também a certeza média por acorde."""

    def __init__(self):
        from lv_chordia.session import LVChordiaSession

        self.s = LVChordiaSession(device="cpu").load()     # 4 s por música no processador: não vale ocupar a placa

    def __call__(self, x: np.ndarray, sr: int = SR_B) -> list[dict]:
        redes, guardado = self.s._ensemble, []

        class Espia:
            def __init__(self, r): self.r = r
            def __getattr__(self, n): return getattr(self.r, n)
            def inference(self, c):
                p = self.r.inference(c)
                guardado.append(np.asarray(p[0]))          # 1ª saída: fundamental + tríade
                return p

        with tempfile.TemporaryDirectory() as t:
            a = Path(t) / "m.wav"
            sf.write(a, x, sr, subtype="PCM_16")
            self.s._ensemble = [Espia(r) for r in redes]
            try:
                r = self.s.infer(a)
            finally:
                self.s._ensemble = redes
        p = np.mean(guardado, 0).max(-1)
        qps = len(p) / (len(x) / sr)
        return [dict(start=c["start_time"], end=c["end_time"], rotulo=c["chord"],
                     certeza=float(p[int(c["start_time"] * qps):max(int(c["start_time"] * qps) + 1, int(c["end_time"] * qps))].mean() if c["end_time"] > c["start_time"] else 0)) for c in r]


def na_batida(ac: list[dict], b: np.ndarray, dur: float) -> list[dict]:
    """Puxa cada troca para a batida (ou metade dela) mais próxima quando está a menos de 1/4 de batida; junta iguais."""
    if len(b) >= 4:
        meio = np.sort(np.concatenate([b, (b[1:] + b[:-1]) / 2]))
        passo = float(np.median(np.diff(b)))

        def puxa(t):
            j = int(np.argmin(np.abs(meio - t)))
            return float(meio[j]) if abs(meio[j] - t) < .25 * passo else t
    else:
        puxa = float
    r: list[dict] = []
    for c in ac:
        a, f = (0.0 if c["start"] <= .05 else puxa(c["start"])), (dur if c["end"] >= dur - .1 else puxa(c["end"]))
        if f - a < .12:
            continue
        if r and r[-1]["rotulo"] == c["rotulo"]:
            r[-1]["end"] = f
        else:
            r.append(dict(c, start=a, end=f))
    for u, v in zip(r, r[1:]):
        u["end"] = v["start"]
    return r


# ---------------------------------------------------------------- faixas de estudo

# faixa no app -> saídas do DeFormer
FAIXAS = {"voz": ["vocals"], "bateria": ["drums"], "baixo": ["bass"], "guitarra": ["e_guitar"], "violao": ["ac_guitar"],
          "teclado": ["piano", "keys"], "sopro": ["wind"], "cordas": ["strings"], "outros": ["pitched_perc", "sitar", "sfx"]}


class FaixasPlaca:
    """DeFormer-M, só na placa de vídeo. Trabalha em blocos com emenda suave, para não segurar 12 faixas inteiras na memória."""

    BLOCO, EMENDA = 120.0, 2.0

    def __init__(self, sobreposicao: float = .5, lote: int = 4):
        from deformer import Separator, load_model

        m = load_model(modelos.pasta("faixas") / "deformer_m.pt", separar.aparelho())
        self.fontes, self.sr = list(m.cfg.sources), m.cfg.sample_rate
        self.s = Separator(m, overlap=sobreposicao, batch_size=lote)

    def __call__(self, x: np.ndarray, aoAndar=None) -> dict[str, np.ndarray]:
        """[2, N] a self.sr -> faixa -> [2, N]. A soma das faixas é a gravação ('outros' leva a sobra)."""
        n, L, E = x.shape[1], int(self.BLOCO * self.sr), int(self.EMENDA * self.sr)
        saida = {f: np.zeros_like(x) for f in FAIXAS}
        a = 0
        while True:
            fim = min(n, a + L)
            if n - fim < 10 * self.sr:
                fim = n
            y = self.s.separate_tensor(torch.from_numpy(x[:, a:fim])).numpy()
            peso = np.ones(fim - a, np.float32)
            if a:
                peso[:E] = np.linspace(0, 1, E, dtype=np.float32)
            if fim < n:
                peso[-E:] = np.linspace(1, 0, E, dtype=np.float32)
            for f, fontes in FAIXAS.items():
                saida[f][:, a:fim] += peso * sum(y[self.fontes.index(k)] for k in fontes)
            if aoAndar:
                aoAndar(fim / n)
            if fim == n:
                break
            a = fim - E
        saida["outros"] += x - sum(saida.values())
        return saida


class FaixasLeves:
    """HTDemucs no processador. As faixas ficam em arquivos temporários: a memória não cresce com a duração da música."""

    def __init__(self, pasta: str):
        self.s, self.pasta = separar.Demucs(separar.FAIXAS_LEVES), Path(pasta)

    def __call__(self, x: np.ndarray, aoAndar=None) -> dict[str, np.ndarray]:
        n = iter(range(99))

        def nova(forma):
            a = self.pasta / f"{next(n)}.f32"
            y = np.memmap(a, np.float32, "w+", shape=forma)
            if os.name != "nt":
                a.unlink()           # no Linux o espaço volta sozinho quando o processo acaba, mesmo morto no meio
            return y

        saida = self.s(x, aoAndar, nova)
        saida["outros"] = nova(x.shape)
        saida["outros"][:] = x
        for f, y in saida.items():
            if f != "outros":
                saida["outros"] -= y
        return saida


def presentes(faixas: dict[str, np.ndarray], x: np.ndarray, sr: int) -> dict[str, np.ndarray]:
    """Faixas com som de verdade. As outras (instrumento que a música não tem) somam em 'outros'."""
    def alto(y, q):
        m = y.mean(0)
        e = np.sqrt((m[: len(m) // sr * sr].reshape(-1, sr) ** 2).mean(1)) if len(m) >= sr else np.sqrt((m ** 2).mean(keepdims=True))
        return float(np.quantile(e, q))

    total = max(alto(x, .9), 1e-6)
    r, sobra = {}, faixas["outros"]
    for f, y in faixas.items():
        if f == "outros":
            continue
        if alto(y, .9) >= total * 10 ** (-24 / 20):       # nos 10% mais fortes, até 24 dB abaixo da música
            r[f] = y
        else:
            sobra += y
    r["outros"] = sobra
    return r


# ---------------------------------------------------------------- trabalho completo

def analisar(arquivo: str, saida: str | None = None, faixas: bool = False, aoAndar=None) -> dict:
    andar = aoAndar or (lambda *_: None)
    andar("lendo a gravação", 0)
    x = audio.ler(arquivo, 0, LIMITE + 5)
    dur = x.shape[1] / 44100
    if dur > LIMITE:
        raise audio.ErroAudio("gravação com mais de 30 minutos: envie uma música por arquivo")
    if dur < 5 or float(np.abs(x).max()) < 1e-4:
        raise audio.ErroAudio("a gravação está vazia ou é curta demais para analisar")
    resto = .25 if faixas else 1.0
    mono = soxr.resample(x.mean(0), 44100, SR_B).astype(np.float32)
    andar("marcando as batidas", .05 * resto)
    b, d = batidas(mono)
    separar.liberar()
    bpm, firme = andamento(b)
    andar("achando o tom", .3 * resto)
    t = tom(mono)
    andar("achando os acordes", .4 * resto)
    ac = Acordes()(mono)
    bemol = t["key"] in _BEMOIS
    ac = na_batida(ac, b, dur)
    certezas = [(c["certeza"], c["end"] - c["start"]) for c in ac if c["rotulo"] != "N"]
    peso = sum(p for _, p in certezas)
    r = dict(duration=round(dur, 2), bpm=bpm, key=t["key"],
             chords=[dict(start=round(c["start"], 2), end=round(c["end"], 2), chord=cifra(c["rotulo"], bemol)) for c in ac],
             beats=[round(float(v), 3) for v in b], stems={},
             confidence=dict(bpm=firme, key=t["confianca"], chords=round(sum(c * p for c, p in certezas) / peso, 3) if peso else 0.0),
             downbeats=[round(float(v), 3) for v in d], time=compasso(b, d), key_alt=t["segundo"], tuning_cents=t["cents"])
    if faixas:
        andar("separando os instrumentos", .26)
        pasta = Path(saida)
        pasta.mkdir(parents=True, exist_ok=True)
        # na pasta de saída e não na temporária: no contêiner a temporária fica na memória, e são 2 GB a cada 15 min de música
        with tempfile.TemporaryDirectory(prefix=".ouvir-", dir=pasta, ignore_cleanup_errors=True) as tmp:
            s = FaixasPlaca() if separar.aparelho() == "cuda" else FaixasLeves(tmp)
            ys = s(x, lambda f: andar("separando os instrumentos", .26 + .62 * f))
            del s
            separar.liberar()
            ys = presentes(ys, x, 44100)
            for i, (nome, y) in enumerate(ys.items()):
                andar("gravando as faixas", .88 + .12 * i / len(ys))
                r["stems"][nome] = audio.gravar_m4a(pasta / f"{nome}.m4a", np.clip(y, -1, 1))
            del ys, y
    andar("pronto", 1)
    return r
