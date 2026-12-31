"""Notas da voz cantada (GAME, OpenVPI, MIT). Roda no processador."""
from __future__ import annotations

import numpy as np

from . import modelos
from .separar import nucleos

SR, PASSO = 44100, .01


class Canto:
    def __init__(self, pasta=None, passos: int = 8, corte: float = .2, raio: int = 2):
        import onnxruntime as ort

        p = pasta or modelos.pasta("canto")
        ort.set_seed(0)                                                   # o modelo sorteia: assim o mesmo áudio dá as mesmas notas
        o = ort.SessionOptions()
        o.intra_op_num_threads = max(2, nucleos() // 2)
        o.log_severity_level = 3
        self.s = {n: ort.InferenceSession(str(p / f"{n}.onnx"), o, providers=["CPUExecutionProvider"])
                  for n in ("encoder", "dur2bd", "segmenter", "bd2dur", "estimator")}
        self.passos, self.corte, self.raio = passos, corte, raio

    def _pedaco(self, x: np.ndarray) -> list[tuple[float, float, float]]:
        s, d = self.s, np.array([len(x) / SR], np.float32)
        xs, xe, mt = s["encoder"].run(["x_seg", "x_est", "maskT"], {"waveform": x[None].astype(np.float32), "duration": d})
        known, = s["dur2bd"].run(None, {"durations": d[:, None], "maskT": mt})
        b = known
        for i in range(self.passos):
            b, = s["segmenter"].run(None, {"x_seg": xs, "language": np.zeros(1, np.int64), "known_boundaries": known, "prev_boundaries": b,
                                           "t": np.array([i / self.passos], np.float32), "maskT": mt,
                                           "threshold": np.array(self.corte, np.float32), "radius": np.array(self.raio, np.int64)})
        dur, mn = s["bd2dur"].run(["durations", "maskN"], {"boundaries": b, "maskT": mt})
        tem, alt = s["estimator"].run(["presence", "scores"], {"x_est": xe, "boundaries": b, "maskT": mt, "maskN": mn, "threshold": np.array(self.corte, np.float32)})
        fim = np.cumsum(dur[0])
        return [(float(f - q), float(f), float(a)) for f, q, a, t, m in zip(fim, dur[0], alt[0], tem[0], mn[0]) if t and m and q > .03]

    def __call__(self, x: np.ndarray, aoAndar=None) -> list[dict]:
        """mono 44,1 kHz (voz isolada) -> [{ini, fim, nota (inteira), altura, certeza}]"""
        r = []
        ped = _pedacos(x)
        for i, (a, b) in enumerate(ped):
            for u, v, p in self._pedaco(x[a:b]):
                r.append(dict(ini=a / SR + u, fim=a / SR + v, nota=int(round(p)), altura=p, certeza=1 - 2 * abs(p - round(p)) * .5))
            if aoAndar:
                aoAndar((i + 1) / len(ped))
        return r


def _pedacos(x: np.ndarray, maximo: float = 25.0) -> list[tuple[int, int]]:
    """Trechos com voz, cortados nos silêncios (amostras)."""
    h = SR // 100
    n = len(x) // h
    e = np.sqrt((x[: n * h].reshape(n, h) ** 2).mean(1))
    e = np.convolve(e, np.ones(5) / 5, "same")
    som = e > max(float(np.quantile(e, .98)) * 10 ** (-38 / 20), 1e-4)
    d = np.flatnonzero(np.diff(np.concatenate([[0], som.astype(int), [0]])))
    g: list[list[int]] = []
    for a, b in zip(d[::2], d[1::2]):
        if g and a - g[-1][1] < 40 and b - g[-1][0] < maximo * 100:
            g[-1][1] = b
        else:
            g.append([a, b])
    r = []
    for a, b in g:
        if b - a < 8:
            continue
        a, b = max(0, a - 15), min(n, b + 15)
        while b - a > maximo * 100:
            i = a + int(maximo * 60)
            c = i + int(np.argmin(e[i:a + int(maximo * 100)]))
            r.append((a * h, c * h))
            a = c
        r.append((a * h, b * h))
    return r
