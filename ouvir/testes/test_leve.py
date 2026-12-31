"""O que é próprio do processador: escolha das janelas, separação em janelas, trava e corte de repetição. Não precisa dos modelos."""
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
import torch

from ouvir import separar, vez
from ouvir.detector import melhores
from ouvir.reconhecer import SemLaco
from ouvir.transcrever import _votar
from ouvir import transcrever as T

RAIZ = Path(__file__).resolve().parent.parent


def test_escolhe_as_janelas_com_mais_canto_sem_sobrepor():
    canto = np.zeros(100)                       # uma nota a cada 2,4 s: 4 min
    canto[20:32], canto[70:82] = .2, .1
    r = melhores(canto, 3, 242.0, 28.0)
    assert abs(r[0][0] - 48) < 3 and abs(r[1][0] - 168) < 3
    assert r[0][1] > r[1][1] > r[2][1]
    ini = sorted(a for a, _ in r)
    assert all(b - a >= 27.9 for a, b in zip(ini, ini[1:])) and ini[-1] + 28 <= 242.01


def test_trecho_curto_vira_uma_janela_so():
    assert melhores(np.full(3, .1), 6, 9.0, 28.0) == [(0.0, pytest.approx(.1))]


def test_separacao_em_janelas_soma_de_volta_o_que_entrou():
    s = object.__new__(separar.Demucs)

    class Rede:
        segment = 1.0
        def __call__(self, p): return torch.stack([p * .25, p * .75], 1)
    s.ms = [(Rede(), [(0, "um"), (1, "dois")])]
    for n in (1000, 44100, 44101, 44100 * 5 + 123):
        x = np.random.default_rng(0).standard_normal((2, n)).astype(np.float32) * .1
        passos = []
        y = s(x, passos.append)
        assert np.abs(y["um"] + y["dois"] - x).max() < 1e-3 + abs(float(x.mean())) * 2
        assert passos[-1] == 1 and passos == sorted(passos)


def test_corta_o_laco_mas_nao_o_refrao():
    para = SemLaco(2)
    refrao = [9, 9] + [1, 2, 3, 4, 5, 6] * 3
    laco = [9, 9] + [1, 2, 3] * 5
    assert not para(torch.tensor([refrao]), None)[0]
    assert para(torch.tensor([laco]), None)[0]


def test_trava_no_arquivo_pedido_vale_entre_processos(tmp_path, monkeypatch):
    a = tmp_path / "pasta nova" / "um.trava"
    monkeypatch.setenv("BM_TRAVA", str(a))
    codigo = "from ouvir.vez import vez\nwith vez():\n print('peguei', flush=True)\n input()"
    p = subprocess.Popen([sys.executable, "-c", codigo], cwd=RAIZ, env={**os.environ, "BM_TRAVA": str(a)}, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    try:
        assert p.stdout.readline().strip() == "peguei" and a.is_file()
        ditos = []

        def esperar(minutos):
            ditos.append(minutos)
            p.kill()                             # quem segurava morreu: a vez passa sozinha
        with vez.vez(esperar):
            pass
        assert ditos == [0]
    finally:
        p.kill()
        p.wait()


def test_votacao_so_aceita_o_que_dois_ouviram():
    a, b = "o trem das nove já passou e eu fiquei na estação", "trem das nove passou e fiquei na estação"
    t, conf, outra = _votar([a, b])
    assert (t, outra) == (a, b) and conf > .8
    assert _votar([a, "compre pão e leite amanhã cedo"])[0] == ""
    assert _votar(["compre pão e leite amanhã cedo", "nada a ver com isso", b, a])[0] in (a, b)
    assert _votar([a, "Obrigado."]) == _votar(["Oh, oh, oh, oh", "Oh oh oh"]) == _votar([]) == ("", 0.0, "")


def test_so_separa_a_voz_de_quem_rendeu_pouco(monkeypatch):
    """Dois trechos: um que se entende direto e um que só se entende com a voz isolada. Modelos de mentira."""
    longa = " ".join(f"palavra{i} inventada{i}" for i in range(25))
    separadas = []

    class Detector:
        def __call__(self, x): return np.full(max(1, int(len(x) / T.SR / 2.4)), .1)

    class Voz:
        def __init__(self, lote=1, emendar=True): pass
        def __call__(self, x, passo):
            separadas.append(x.shape[1] / separar.SR)
            return x * 0 + .5                      # som constante: é assim que os reconhecedores de mentira sabem que é a voz

    def reconhecedor(outro):
        class R:
            def __init__(self, lote=1): pass
            def idiomas(self, sons): return np.array([np.eye(len(T.IDIOMAS))[1 if np.ptp(s[2000:-2000]) < .01 else 0] for s in sons])
            def __call__(self, sons, por, passo):
                def ouvir(s):
                    if np.ptp(s[2000:-2000]) < .01: return "a lua subiu no telhado da casa amarela"
                    return longa if (np.diff(np.signbit(s)).mean() > .1) else outro   # agudo se entende; grave sai cada um de um jeito
                return [dict(text=ouvir(s)) for s in sons]
        return R

    def ler(arquivo, ini, fim, sr=44100, canais=2):   # antes dos 100 s, agudo; depois, grave
        t = np.arange(round((fim - ini) * sr)) / sr + ini
        return np.tile(np.sin(2 * np.pi * (2000 if ini < 100 else 100) * t).astype(np.float32), (canais, 1))
    monkeypatch.setattr("ouvir.detector.Detector", Detector)
    monkeypatch.setattr(separar, "Voz", Voz)
    monkeypatch.setattr(T.audio, "ler", ler)
    # no idioma errado os dois inventam parecido, mas não igual: não basta, e some quando a voz isolada mostra o idioma certo
    monkeypatch.setattr(T, "WhisperLeve", reconhecedor("quero ficar do seu lado agora"))
    monkeypatch.setattr(T, "Qwen", reconhecedor("quero ficar bem perto de você"))
    r = T._so_o_bastante("x", [dict(start=0, end=95), dict(start=120, end=240)], None, lambda *_: None, False)
    assert longa in r[0]["text"] and r[0]["vocal"] and r[0]["language"] == T.IDIOMAS[0]
    assert len(separadas) == T.SEPARA and all(27 < s < 30 for s in separadas)
    assert [p["text"] for p in r[1]["partes"]] == ["a lua subiu no telhado da casa amarela"] * T.SEPARA
    assert r[1]["language"] == T.IDIOMAS[1] and "quero" not in r[1]["text"]
    assert all(120 <= p["start"] < p["end"] <= 240 for p in r[1]["partes"])
