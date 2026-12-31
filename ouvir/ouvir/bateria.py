"""Bumbo, caixa, tons, chimbal e pratos. Rede ADTOF Frame-RNN (Zehren e outros), pesos portados por xavriley para PyTorch (CC BY-NC-SA 4.0).

Reescrita só da parte de uso: sem madmom, sem librosa, roda no processador.
"""
from __future__ import annotations

import numpy as np
import torch
from torch import nn

from . import modelos

SR, SALTO, N = 44100, 441, 2048
PECAS = ["bumbo", "caixa", "tom", "chimbal", "prato"]
CORTES = [.22, .24, .32, .22, .30]


def _filtros() -> np.ndarray:
    """Filtros triangulares, 12 por oitava, de 20 Hz a 20 kHz."""
    f = 20.0 * 2 ** (np.arange(0, 121) / 12)
    f = f[f <= 20000]
    bins = np.unique(np.abs(np.fft.rfftfreq(N, 1 / SR)[: N // 2][None] - f[:, None]).argmin(1))
    m = np.zeros((len(bins) - 2, N // 2), np.float32)
    for i, (a, c, b) in enumerate(zip(bins, bins[1:], bins[2:])):
        m[i, a:c] = (np.arange(a, c) - a) / (c - a)
        m[i, c:b] = (b - np.arange(c, b)) / (b - c)
    return m / m.sum(1, keepdims=True)


class _Rede(nn.Module):
    def __init__(self, bandas: int):
        super().__init__()
        self.cnn_blocks, e = nn.ModuleList(), 1
        for s in (32, 64):
            self.cnn_blocks.append(nn.Sequential(nn.Conv2d(e, s, 3, padding=1), nn.ReLU(), nn.BatchNorm2d(s, eps=1e-3),
                                                 nn.Conv2d(s, s, 3, padding=1), nn.ReLU(), nn.BatchNorm2d(s, eps=1e-3)))
            e, bandas = s, -(-bandas // 3)
        self.gru_layers = nn.ModuleList(nn.GRU(64 * bandas if i == 0 else 120, 60, batch_first=True, bidirectional=True) for i in range(3))
        self.output_layer = nn.Linear(120, 5)

    def forward(self, x):                                                 # [1, T, F]
        x = x[:, None]
        for b in self.cnn_blocks:
            x = b(x)
            falta = max(0, (-(-x.shape[-1] // 3) - 1) * 3 + 3 - x.shape[-1])
            x = nn.functional.max_pool2d(nn.functional.pad(x, (falta // 2, falta - falta // 2)), (1, 3))
        x = x.permute(0, 2, 3, 1).flatten(2)
        for g in self.gru_layers:
            x = g(x)[0]
        return self.output_layer(x).sigmoid()


class Bateria:
    def __init__(self, arquivo=None, cortes=CORTES):
        self.f = _filtros()
        d = torch.load(arquivo or modelos.pasta("bateria") / "adtof_frame_rnn_pytorch_weights.pth", map_location="cpu", weights_only=True)
        self.m = _Rede(len(self.f))
        self.m.load_state_dict({k: v for k, v in d.get("model_weights", d).items() if ".fw." not in k and ".bw." not in k})
        self.m.eval()
        self.cortes = cortes

    @torch.inference_mode()
    def curvas(self, x: np.ndarray) -> np.ndarray:
        """mono 44,1 kHz -> [quadros de 10 ms, 5]"""
        s = torch.stft(torch.from_numpy(x.astype(np.float32)), N, SALTO, window=torch.from_numpy(np.hanning(N).astype(np.float32)),
                       center=True, pad_mode="constant", return_complex=True).abs()[: N // 2]
        return self.m(torch.log10(1 + torch.from_numpy(self.f) @ s).T[None])[0].numpy()

    def __call__(self, x: np.ndarray, aoAndar=None) -> list[dict]:
        r = []
        for k, c in enumerate(self.curvas(x).T):
            media = np.convolve(np.pad(c, (10, 1), "edge"), np.ones(12) / 12, "valid")
            p = np.maximum(0, c - media)
            viz = np.max(np.stack([np.pad(p, (2, 1), "edge")[i:i + len(p)] for i in range(4)]), 0)
            q = np.flatnonzero((p >= viz) & (p >= self.cortes[k]))
            for g in np.split(q, np.flatnonzero(np.diff(q) > 2) + 1) if len(q) else []:
                j = int(g[np.argmax(p[g])])
                r.append(dict(ini=j / 100, fim=j / 100 + .1, nota=k, certeza=float(p[j])))
        return sorted(r, key=lambda n: (n["ini"], n["nota"]))
