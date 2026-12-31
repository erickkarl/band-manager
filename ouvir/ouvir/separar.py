"""Separação. Na placa de vídeo: Mel-Band RoFormer (voz) e DeFormer (faixas de estudo). No processador o
DeFormer é inviável (passou de 5 min de processador em 4 s de música) e quem faz as faixas é o HTDemucs: 7,8 s de música em cerca
de 2 s por modelo. O RoFormer continua valendo para a voz enterrada do ensaio, mas só em pedaços escolhidos."""
from __future__ import annotations

import gc
import os

import numpy as np
import torch

from . import modelos

SR = 44100


def aparelho() -> str:
    return "cuda" if modelos.APARELHO == "cuda" and torch.cuda.is_available() else "cpu"


def nucleos() -> int:
    """Núcleos que este processo pode mesmo usar (o contêiner pode ter menos que a máquina)."""
    n = len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else os.cpu_count() or 4
    try:                                                                 # docker --cpus não muda a afinidade, só a cota
        cota, periodo = open("/sys/fs/cgroup/cpu.max").read().split()
        n = min(n, -(-int(cota) // int(periodo)))
    except (OSError, ValueError):
        pass
    return max(1, n)


def liberar() -> None:
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


class Voz:
    """Isola a voz. Janela de 8 s com metade de sobreposição, somada com janela de Hann. emendar=False: janelas quase lado a lado, metade do tempo."""

    JANELA = 352800
    CFG = dict(dim=384, depth=6, stereo=True, num_stems=1, time_transformer_depth=1, freq_transformer_depth=1,
               num_bands=60, dim_head=64, heads=8, attn_dropout=0.0, ff_dropout=0.0, flash_attn=True,
               dim_freqs_in=1025, sample_rate=SR, stft_n_fft=2048, stft_hop_length=441, stft_win_length=2048,
               stft_normalized=False, mask_estimator_depth=2)

    def __init__(self, lote: int = 4, emendar: bool = True):
        from .terceiros.mel_band_roformer import MelBandRoformer

        self.dev = aparelho()
        if self.dev == "cpu":
            torch.set_num_threads(nucleos())
        self.lote, self.emendar = lote, emendar
        self.m = MelBandRoformer(**self.CFG)
        pesos = torch.load(modelos.pasta("voz") / "MelBandRoformer.ckpt", map_location="cpu", weights_only=True)
        self.m.load_state_dict(pesos.get("state_dict", pesos))
        self.m.eval().to(self.dev)

    @torch.inference_mode()
    def __call__(self, x: np.ndarray, aoAndar=None) -> np.ndarray:
        """[2, N] a 44,1 kHz -> voz [2, N]."""
        n, w, salto = x.shape[1], self.JANELA, self.JANELA // 2
        borda = salto if n > w and self.emendar else 0
        t = torch.from_numpy(x)
        t = torch.nn.functional.pad(t, (borda, borda + max(0, w - n)))
        total = t.shape[1]
        inicios = list(range(0, total - w + 1, salto))
        if inicios[-1] + w < total:
            inicios.append(total - w)
        if not self.emendar:
            inicios = np.linspace(0, total - w, -(-(total - SR // 4) // (w - SR // 4)), dtype=int).tolist()   # 0,25 s em comum, no mínimo
        peso = torch.hann_window(w, periodic=True).clamp_min(1e-3)
        soma, norma = torch.zeros_like(t), torch.zeros(total)
        for i in range(0, len(inicios), self.lote):
            grupo = inicios[i:i + self.lote]
            lote = torch.stack([t[:, a:a + w] for a in grupo]).to(self.dev)
            with torch.autocast(self.dev, dtype=torch.float16, enabled=self.dev == "cuda"):
                saida = self.m(lote)
            saida = torch.nan_to_num(saida.float()).cpu()
            for a, s in zip(grupo, saida):
                m = min(w, s.shape[-1])
                soma[:, a:a + m] += s[:, :m] * peso[:m]
                norma[a:a + m] += peso[:m]
            if aoAndar:
                aoAndar(min(1.0, (i + len(grupo)) / len(inicios)))
        return (soma / norma.clamp_min(1e-6))[:, borda:borda + n].numpy()


class Demucs:
    """HTDemucs (Meta, MIT) no processador. Um ou mais modelos, cada um entregando as fontes pedidas.

    receita: [(pasta, arquivo, {fonte do modelo: nome da faixa})]"""

    SOBRA = .25                                                          # fração que cada janela divide com a seguinte

    def __init__(self, receita):
        from demucs.hf import load_safetensors_model

        torch.set_num_threads(nucleos())
        self.ms = []
        for pasta, arq, quais in receita:
            m = load_safetensors_model(modelos.pasta(pasta) / arq).eval()
            self.ms.append((m, [(m.sources.index(f), n) for f, n in quais.items()]))

    @torch.inference_mode()
    def __call__(self, x: np.ndarray, aoAndar=None, nova=lambda forma: np.zeros(forma, np.float32)) -> dict[str, np.ndarray]:
        """[2, N] a 44,1 kHz -> faixa -> [2, N]. nova() cria cada faixa: em disco, a memória não cresce com a música."""
        n, media, desvio = x.shape[1], float(x.mean()), float(x.std()) + 1e-6
        saida = {nome: nova(x.shape) for _, quais in self.ms for _, nome in quais}
        w = int(self.ms[0][0].segment * SR)
        salto = int(w * (1 - self.SOBRA))
        rampa = np.minimum(np.arange(1, w + 1), np.arange(w, 0, -1)).astype(np.float32) / (w / 2)
        inicios = list(range(0, max(1, n - w + salto), salto))
        norma = np.zeros(n, np.float32)
        for a in inicios:
            norma[a:a + w] += rampa[: min(w, n - a)]
        for i, a in enumerate(inicios):
            p = torch.from_numpy((x[:, a:a + w] - media) / desvio)
            k = p.shape[1]
            p = torch.nn.functional.pad(p, (0, w - k))[None]
            peso = rampa[:k] / norma[a:a + k] * desvio
            for m, quais in self.ms:
                y = torch.nan_to_num(m(p)[0]).numpy()
                for j, nome in quais:
                    saida[nome][:, a:a + k] += y[j, :, :k] * peso
            if aoAndar:
                aoAndar((i + 1) / len(inicios))
        return saida


# Cada modelo "ft" é especialista numa fonte; guitarra e teclado só existem no de seis fontes. O que sobra vai para "outros".
FAIXAS_LEVES = [("demucs-ft", "f7e0c4bc.safetensors", {"drums": "bateria"}), ("demucs-ft", "d12395a8.safetensors", {"bass": "baixo"}),
                ("demucs-ft", "04573f0d.safetensors", {"vocals": "voz"}), ("demucs-6", "5c90dfd2.safetensors", {"guitar": "guitarra", "piano": "teclado"})]
