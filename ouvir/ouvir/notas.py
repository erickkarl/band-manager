"""Notas de baixo a partir da faixa isolada.

Rede CRNN de alta resolução de Q. Kong e outros (2020), pesos treinados em contrabaixo por X. Riley (FiloBass, licença MIT).
A rede foi reescrita aqui só para inferência; as leituras de espectro saem dos próprios pesos."""
from __future__ import annotations

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from . import modelos
from .separar import aparelho

SR = 16000
QPS = 100
PRIMEIRA = 21            # nota MIDI da primeira saída da rede
SEG = 10 * SR


class _Bloco(nn.Module):
    def __init__(self, a, b):
        super().__init__()
        self.conv1, self.conv2 = nn.Conv2d(a, b, 3, padding=1, bias=False), nn.Conv2d(b, b, 3, padding=1, bias=False)
        self.bn1, self.bn2 = nn.BatchNorm2d(b, .01), nn.BatchNorm2d(b, .01)

    def forward(self, x):
        return F.avg_pool2d(F.relu(self.bn2(self.conv2(F.relu(self.bn1(self.conv1(x)))))), (1, 2))


class _Ramo(nn.Module):
    def __init__(self, n=88):
        super().__init__()
        self.conv_block1, self.conv_block2, self.conv_block3, self.conv_block4 = _Bloco(1, 48), _Bloco(48, 64), _Bloco(64, 96), _Bloco(96, 128)
        self.fc5, self.bn5 = nn.Linear(1792, 768, bias=False), nn.BatchNorm1d(768)
        self.gru = nn.GRU(768, 256, 2, batch_first=True, bidirectional=True)
        self.fc = nn.Linear(512, n)

    def forward(self, x):
        x = self.conv_block4(self.conv_block3(self.conv_block2(self.conv_block1(x)))).transpose(1, 2).flatten(2)
        x = F.relu(self.bn5(self.fc5(x).transpose(1, 2)).transpose(1, 2))
        return torch.sigmoid(self.fc(self.gru(x)[0]))


class _Rede(nn.Module):
    def __init__(self, n=88):
        super().__init__()
        self.bn0 = nn.BatchNorm2d(229, .01)
        self.frame_model, self.reg_onset_model, self.reg_offset_model, self.velocity_model = (_Ramo(n) for _ in range(4))
        self.reg_onset_gru, self.reg_onset_fc = nn.GRU(2 * n, 256, batch_first=True, bidirectional=True), nn.Linear(512, n)
        self.frame_gru, self.frame_fc = nn.GRU(3 * n, 256, batch_first=True, bidirectional=True), nn.Linear(512, n)
        self.register_buffer("mel", torch.zeros(1025, 229))
        self.register_buffer("janela", torch.hann_window(2048), persistent=False)

    def forward(self, x):
        s = torch.stft(x, 2048, SR // QPS, window=self.janela, center=True, pad_mode="reflect", return_complex=True)
        x = (10 * torch.log10((s.abs() ** 2).transpose(1, 2) @ self.mel + 1e-10))[:, None]
        x = self.bn0(x.transpose(1, 3)).transpose(1, 3)
        quadro, ini, fim, forca = self.frame_model(x), self.reg_onset_model(x), self.reg_offset_model(x), self.velocity_model(x)
        ini = torch.sigmoid(self.reg_onset_fc(self.reg_onset_gru(torch.cat([ini, ini.sqrt() * forca], 2))[0]))
        quadro = torch.sigmoid(self.frame_fc(self.frame_gru(torch.cat([quadro, ini, fim], 2))[0]))
        return torch.stack([ini, fim, quadro, forca], -1)


def _carregar(caminho):
    core = np._core.multiarray
    livres = [(core._reconstruct, "numpy.core.multiarray._reconstruct"), (core.scalar, "numpy.core.multiarray.scalar"), np.ndarray, np.dtype,
              np.dtypes.Float32DType, np.dtypes.Float64DType, np.dtypes.Int64DType, (__import__("_codecs").encode, "_codecs.encode")]
    with torch.serialization.safe_globals(livres):       # só números: o arquivo não consegue executar código
        d = torch.load(caminho, map_location="cpu", weights_only=True)["model"]
    d = {k: v for k, v in d.items() if not k.startswith("spectrogram_extractor")}
    d["mel"] = d.pop("logmel_extractor.melW")
    return d


class Notas:
    def __init__(self, nome: str = "baixo", arquivo: str = "filobass_20000_iterations.pth", lote: int = 8, dev: str | None = None):
        self.dev, self.lote = dev or aparelho(), lote
        self.m = _Rede()
        self.m.load_state_dict(_carregar(modelos.pasta(nome) / arquivo))
        self.m.to(self.dev).eval()

    @torch.inference_mode()
    def curvas(self, x: np.ndarray, aoAndar=None) -> np.ndarray:
        """mono 16 kHz -> [quadros de 10 ms, 88, (início, fim, soando, força)]"""
        n = int(np.ceil(len(x) / SR * QPS))
        passo, q = SEG // 2, SEG // 2 * QPS // SR
        x = np.pad(x.astype(np.float32), (passo // 2, SEG))          # meia margem: o miolo de cada janela é o que vale
        ini = list(range(0, passo // 2 + n * SR // QPS, passo))
        sai = []
        for i in range(0, len(ini), self.lote):
            y = torch.from_numpy(np.stack([x[a:a + SEG] for a in ini[i:i + self.lote] if a + SEG <= len(x)])).to(self.dev)
            sai.append(self.m(y)[:, q // 2:q // 2 + q].float().cpu().numpy())
            if aoAndar:
                aoAndar(min(1.0, (i + self.lote) / len(ini)))
        return np.concatenate(sai).reshape(-1, 88, 4)[:n]

    def __call__(self, x: np.ndarray, aoAndar=None, **k) -> list[dict]:
        return eventos(self.curvas(x, aoAndar), **k)


def eventos(c: np.ndarray, inicio: float = .3, fim: float = .3, quadro: float = .1) -> list[dict]:
    """Curvas -> notas [{ini, fim, nota, certeza}] na ordem do tempo."""
    def picos(v, corte, viz):
        o = v > corte
        for k in range(viz):
            o[viz:-viz] &= (v[viz - k:len(v) - viz - k] >= v[viz - k - 1:len(v) - viz - k - 1]) & (v[viz + k:len(v) - viz + k] >= v[viz + k + 1:len(v) - viz + k + 1])
        o[:viz] = o[len(v) - viz:] = False
        return o

    n = len(c)
    pi, pf = picos(c[..., 0], inicio, 2), picos(c[..., 1], fim, 4)
    r = []
    for k in np.flatnonzero(pi.any(0)):
        v, soa = c[:, k, 0], c[:, k, 2]
        q = np.flatnonzero(pi[:, k])
        fins = np.flatnonzero(pf[:, k])
        for j, a in enumerate(q):
            lim = q[j + 1] if j + 1 < len(q) else n
            cala = np.flatnonzero(soa[a + 1:lim] <= quadro)
            b = a + 1 + cala[0] if len(cala) else lim
            f = fins[(fins > a + 1) & (fins <= b)]
            if len(f) and b - f[0] < (b - a) * .5:           # o fim previsto vale se não cortar a nota no meio
                b = f[0]
            e, d = v[a - 1], v[a + 1]
            desvio = (d - e) / (v[a] - min(e, d) + 1e-9) / 2     # pico entre quadros
            r.append(dict(ini=float((a + desvio) / QPS), fim=float(b / QPS), nota=int(k + PRIMEIRA), certeza=float(v[a]), forca=float(c[a:min(n, a + 5), k, 3].max())))
    return sorted((t for t in r if t["fim"] - t["ini"] > .03), key=lambda t: (t["ini"], t["nota"]))
