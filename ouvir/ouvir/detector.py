"""Onde há gente cantando, sem separar nada: CED-tiny (Xiaomi/mispeech, Apache-2.0), um classificador de sons do AudioSet.

Custa cerca de 1 s de processador por minuto de áudio, contra minutos da separação. Reescrito só para uso, sem o código do repositório."""
from __future__ import annotations

import json

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

from . import modelos

SR = 16000
QUADRO = 160 * 16                    # 0,16 s: um passo do modelo
JANELA, PASSO = 31 * QUADRO, 15 * QUADRO   # 4,96 s a cada 2,4 s
CANTO = ("Singing", "Male singing", "Female singing", "Child singing", "Rapping", "Chant", "Choir", "Vocal music", "A capella")


class _Atencao(nn.Module):
    def __init__(self, d, h):
        super().__init__()
        self.h, self.qkv, self.proj = h, nn.Linear(d, 3 * d), nn.Linear(d, d)

    def forward(self, x):
        b, n, c = x.shape
        q, k, v = self.qkv(x).reshape(b, n, 3, self.h, c // self.h).permute(2, 0, 3, 1, 4).unbind(0)
        return self.proj(F.scaled_dot_product_attention(q, k, v).transpose(1, 2).reshape(b, n, c))


class _Bloco(nn.Module):
    def __init__(self, d, h, m):
        super().__init__()
        self.norm1, self.attn, self.norm2 = nn.LayerNorm(d, 1e-6), _Atencao(d, h), nn.LayerNorm(d, 1e-6)
        self.mlp = nn.ModuleDict(dict(fc1=nn.Linear(d, m), fc2=nn.Linear(m, d)))

    def forward(self, x):
        x = x + self.attn(self.norm1(x))
        return x + self.mlp["fc2"](F.gelu(self.mlp["fc1"](self.norm2(x))))


class Detector(nn.Module):
    def __init__(self):
        import torchaudio
        from safetensors.torch import load_file

        super().__init__()
        p = modelos.pasta("detector")
        c = json.loads((p / "config.json").read_text(encoding="utf-8"))
        pesos = load_file(p / "model.safetensors")
        d = c["embed_dim"]
        self.init_bn, self.patch_embed = nn.BatchNorm1d(64), nn.ModuleDict(dict(proj=nn.Conv2d(1, d, 16, 16)))
        self.time_pos_embed, self.freq_pos_embed = (nn.Parameter(pesos[f"encoder.{n}_pos_embed"]) for n in ("time", "freq"))
        self.blocks = nn.ModuleList(_Bloco(d, c["num_heads"], int(d * c["mlp_ratio"])) for _ in range(c["depth"]))
        self.norm = nn.LayerNorm(d, 1e-6)
        self.load_state_dict({k.removeprefix("encoder."): v for k, v in pesos.items() if k.startswith("encoder.")})
        self.saida = nn.Sequential(nn.LayerNorm(d), nn.Linear(d, len(c["id2label"])))
        self.saida.load_state_dict({k.removeprefix("outputlayer."): v for k, v in pesos.items() if k.startswith("outputlayer.")})
        self.quais = [int(i) for i, n in c["id2label"].items() if n in CANTO]
        self.mel = torchaudio.transforms.MelSpectrogram(SR, 512, 512, 160, f_min=0, n_mels=64)
        self.eval()

    @torch.inference_mode()
    def __call__(self, x: np.ndarray) -> np.ndarray:
        """mono 16 kHz -> chance de canto (0..1) em cada janela de 4,96 s, uma a cada 2,4 s."""
        x = x / max(float(np.abs(x).max(initial=0)), 1e-3) * .9
        inicios, r = range(0, max(1, len(x) - JANELA), PASSO), []
        for i in range(0, len(inicios), 16):
            lote = np.stack([np.pad(p, (0, JANELA - len(p))) for p in (x[a:a + JANELA] for a in inicios[i:i + 16])])
            m = 10 * torch.log10(self.mel(torch.from_numpy(lote).float()).clamp_min(1e-10))
            m = torch.maximum(m, m.amax((-1, -2), keepdim=True) - 120)
            h = self.patch_embed["proj"](self.init_bn(m[..., : m.shape[-1] // 16 * 16])[:, None])
            h = (h + self.time_pos_embed[..., : h.shape[-1]] + self.freq_pos_embed).flatten(2).transpose(1, 2)
            for b in self.blocks:
                h = b(h)
            r.append(self.saida(self.norm(h).mean(1)).sigmoid()[:, self.quais].amax(1))
        return torch.cat(r).numpy()


def melhores(canto: np.ndarray, quantas: int, dur: float, segundos: float) -> list[tuple[float, float]]:
    """Curva do detector -> [(início em s, nota)] das janelas com mais canto, da melhor para a pior, sem sobreposição."""
    p = PASSO / SR
    a = np.minimum(canto, .3)                          # acima disto já é canto certo: não deixa um grito decidir a janela
    n = max(1, round((segundos - JANELA / SR) / p) + 1)
    if len(a) <= n:
        return [(0.0, float(a.mean()))]
    livre, r = a.astype(float), []
    for _ in range(quantas):
        m = np.convolve(livre, np.ones(n) / n, "valid")
        i = int(m.argmax())
        if m[i] < 0:
            break
        r.append((min(i * p, max(0.0, dur - segundos)), float(m[i])))
        livre[max(0, i - 1):i + n + 1] = -9          # quem encosta nesta fica com média negativa
    return r
