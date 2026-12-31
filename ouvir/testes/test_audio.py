import subprocess

import numpy as np
import pytest

from ouvir import audio


@pytest.fixture(scope="module")
def m4a(tmp_path_factory):
    x = (np.sin(np.arange(44100) / 20) * .3).astype(np.float32)[None].repeat(2, 0)
    return audio.gravar_m4a(tmp_path_factory.mktemp("a") / "som.m4a", x)


@pytest.mark.parametrize("ext", ["wav", "mp3", "flac", "ogg", "mkv", "mp4", "aac", "webm", "avi", "mov", "wma", "3gp"])
def test_le_os_formatos_que_a_banda_manda(m4a, tmp_path, ext):
    a = tmp_path / f"b.{ext}"
    subprocess.run([audio.ffmpeg(), "-v", "error", "-y", "-i", m4a, *(["-ar", "8000", "-ac", "1", "-c:a", "aac"] if ext == "3gp" else []), str(a)], check=True)
    x = audio.ler(a)
    assert x.shape[0] == 2 and .9 < x.shape[1] / 44100 < 1.3 and np.abs(x).max() > .1


@pytest.mark.parametrize("texto", ["#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\n{}\n#EXT-X-ENDLIST\n", "ffconcat version 1.0\nfile '{}'\n"])
def test_lista_disfarcada_de_audio_nao_abre_outro_arquivo(m4a, tmp_path, texto):
    a = tmp_path / "ensaio.mp3"
    a.write_text(texto.format(str(m4a).replace("\\", "/")))
    with pytest.raises(audio.ErroAudio):
        audio.ler(a)


def test_trecho_e_arquivo_ausente(m4a):
    assert abs(audio.ler(m4a, .25, .75, 16000, 1).shape[1] - 8000) < 50
    with pytest.raises(audio.ErroAudio, match="não encontrado"):
        audio.ler("nao-existe.mp3")
