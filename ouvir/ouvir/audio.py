"""Leitura e gravação de áudio pelo ffmpeg."""
from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import numpy as np

# Só arquivo local e só formatos de áudio e vídeo: sem isto, uma lista de reprodução disfarçada de áudio
# (m3u8, concat...) faria o ffmpeg abrir outros arquivos do computador ou da rede. Vai antes de cada -i.
_PROTOCOLOS = ["-protocol_whitelist", "file,pipe"]
SEGURO = [*_PROTOCOLOS, "-format_whitelist", "mov,matroska,avi,mpegts,mpeg,asf,flv,ogg,wav,mp3,flac,aac"]
_PCM = [*_PROTOCOLOS, "-format_whitelist", "f32le"]          # o que nós mesmos mandamos pelo cano
_SEM_JANELA = getattr(subprocess, "CREATE_NO_WINDOW", 0)


class ErroAudio(RuntimeError):
    pass


def ffmpeg() -> str:
    for c in (os.environ.get("BM_FFMPEG"), shutil.which("ffmpeg")):
        if c and Path(c).is_file():
            return c
    raise ErroAudio("ffmpeg não encontrado: informe o caminho em BM_FFMPEG ou coloque no PATH")


def ler(arquivo, inicio: float = 0.0, fim: float | None = None, sr: int = 44100, canais: int = 2) -> np.ndarray:
    """Devolve [canais, amostras] em float32. Mono vira estéreo repetido quando canais=2."""
    if not Path(arquivo).is_file():
        raise ErroAudio(f"arquivo não encontrado: {arquivo}")
    cmd = [ffmpeg(), "-v", "error", "-nostdin"]
    if inicio > 0:
        cmd += ["-ss", f"{inicio:.3f}"]
    cmd += [*SEGURO, "-i", str(Path(arquivo).resolve())]
    if fim is not None:
        cmd += ["-t", f"{max(0.0, fim - inicio):.3f}"]
    cmd += ["-map", "0:a:0", "-vn", "-ac", str(canais), "-ar", str(sr), "-f", "f32le", "-"]
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=_SEM_JANELA)
    if p.returncode != 0:
        raise ErroAudio(f"o ffmpeg não leu o áudio: {p.stderr.decode('utf8', 'replace').strip()[-400:]}")
    x = np.frombuffer(p.stdout, dtype=np.float32)
    x = x[: len(x) // canais * canais].reshape(-1, canais).T
    return np.nan_to_num(x).copy()


def gravar_m4a(caminho, x: np.ndarray, sr: int = 44100, taxa: str = "192k") -> str:
    """Grava [canais, amostras] em AAC."""
    caminho = Path(caminho)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    tmp = caminho.with_name(caminho.stem + ".parcial.m4a")
    cmd = [ffmpeg(), "-v", "error", "-nostdin", "-y", "-f", "f32le", "-ar", str(sr), "-ac", str(x.shape[0]), *_PCM, "-i", "pipe:0",
           "-c:a", "aac", "-b:a", taxa, "-movflags", "+faststart", str(tmp)]
    p = subprocess.run(cmd, input=np.ascontiguousarray(x.T, dtype=np.float32).tobytes(), stderr=subprocess.PIPE,
                       creationflags=_SEM_JANELA)
    if p.returncode != 0:
        tmp.unlink(missing_ok=True)
        raise ErroAudio(f"o ffmpeg não gravou {caminho.name}: {p.stderr.decode('utf8', 'replace').strip()[-400:]}")
    os.replace(tmp, caminho)
    return str(caminho)
