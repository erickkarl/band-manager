"""Pesos usados pelo módulo: de onde vêm, licença, versão fixada e download."""
from __future__ import annotations

import os
import time
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PASTA = Path(os.environ.get("BM_MODELOS") or RAIZ / "modelos")

# Que caminho esta máquina usa: "cuda" (placa de vídeo) ou "cpu". O ouvir.js decide igual para saber quais arquivos conferir.
APARELHO = os.environ.get("BM_APARELHO") or ("cuda" if os.name == "nt" else "cpu")

_WHISPER = ["config.json", "generation_config.json", "preprocessor_config.json", "tokenizer.json", "tokenizer_config.json",
            "vocab.json", "merges.txt", "normalizer.json", "added_tokens.json", "special_tokens_map.json", "model.safetensors"]

# nome -> (repositório, revisão, arquivos, licença)
MODELOS = {
    "voz": ("KimberleyJSN/melbandroformer", "ac9b0614ab3cd7f77219e18ba494dfd93956c348", ["MelBandRoformer.ckpt"], "MIT"),
    "qwen": ("Qwen/Qwen3-ASR-1.7B-hf", "bcd2b5b7f32b480ab5790554cfa8347f246a14f3",
             ["chat_template.jinja", "config.json", "generation_config.json", "processor_config.json", "tokenizer.json",
              "tokenizer_config.json", "model.safetensors"], "Apache-2.0"),
    "whisper": ("openai/whisper-large-v3", "06f233fe06e710322aca913c1bc4249a0d71fce1", _WHISPER, "Apache-2.0"),
    "faixas": ("facebook/DeFormer", "5e8783ca563f997dc697bc10c0241a1e42d63ee7", ["deformer_m.pt", "LICENSE", "checksums.sha256"], "CC-BY-NC-4.0"),
    "batidas": ("https://cloud.cp.jku.at/public.php/dav/files/7ik4RrBKTS273gp", None, ["final0.ckpt"], "MIT"),
    "baixo": ("xavriley/midi-transcription-models", "b7bec65a2b860aca72856b0feef58b5df407b777", ["filobass_20000_iterations.pth"], "MIT"),
    "canto": ("https://github.com/openvpi/GAME/releases/download/v1.0.3/GAME-1.0.3-large-onnx.zip", None,
              ["encoder.onnx", "dur2bd.onnx", "segmenter.onnx", "bd2dur.onnx", "estimator.onnx"], "MIT"),
    # só no processador (o "voz" acima também)
    "detector": ("mispeech/ced-tiny", "ace276d29dd0bb3f3517b0fa8cf300738c409019", ["config.json", "model.safetensors"], "Apache-2.0"),
    "whisper-int8": ("Systran/faster-whisper-large-v3", "edaa852ec7e145841d8ffdb056a99866b5f0a478",
                     ["config.json", "preprocessor_config.json", "tokenizer.json", "vocabulary.json", "model.bin"], "MIT"),
    "demucs-ft": ("adefossez/HTDemucs-ft", "d74ac89c3a1e874fc78f152555cf4d8533f06cd4",
                  ["f7e0c4bc.safetensors", "d12395a8.safetensors", "04573f0d.safetensors"], "MIT"),
    "demucs-6": ("adefossez/HTDemucs-6s", "3c5ee475be622df764938de97e4281a7b07ffa58", ["5c90dfd2.safetensors"], "MIT"),
    "bateria": ("https://raw.githubusercontent.com/xavriley/ADTOF-pytorch/85c192e78f716ea0b111cc8a5ee4a8f6a3a4f8a9/src/adtof_pytorch/data", None,
                ["adtof_frame_rnn_pytorch_weights.pth"], "CC-BY-NC-SA-4.0"),
}
# Conferência dos pesos: os em formato pickle executariam código se viessem trocados; os outros, para não usar arquivo pela metade.
SHA256 = {
    "detector/model.safetensors": "0e086f0cd62814c6def89001f3f25193f75955696f6975ef6800af31d00d6dd7",
    "whisper-int8/model.bin": "69f74147e3334731bc3a76048724833325d2ec74642fb52620eda87352e3d4f1",
    "qwen/model.safetensors": "2db53c7d81bd9b8cbc6a074e89be2c968a0d373fb4ee68bb1b1e14f7042dfee1",
    "demucs-ft/f7e0c4bc.safetensors": "2c85ab3c62dd6edd8e0b965e38b16fd1cdde357cc25de6b6bc9ce7c83f60925f",
    "demucs-ft/d12395a8.safetensors": "5b01a97567ae9a3178a6236fb520251045c03eb8834bc8c24a4eec11d6c8fb56",
    "demucs-ft/04573f0d.safetensors": "68854b0d7c2b3274723b5761f6fd9f5aec5f1bcd3f0de7c1669546fdb7871b7c",
    "demucs-6/5c90dfd2.safetensors": "d2a1745f0744721f6b8ca5bf469b67c651ea5ed1b52998cab033b2158609d411",
    "faixas/deformer_m.pt": "71e7349625f591af13ecfb2a6dee3411f80609be7066bb278826ef0952d6f7ae",
    "batidas/final0.ckpt": "8c328b45f59d8dd3dff219253ff6a8d6482be57d0133a29140e2febbf8eb8331",
    "voz/MelBandRoformer.ckpt": "87201f4d31afb5bc79993230fc49446918425574db48c01c405e44f365c7559e",
    "baixo/filobass_20000_iterations.pth": "cbc792a1b6b6002a73ee0a433c0fe5e097ee728034fe2ea70b24bd06b5026e84",
    "canto/encoder.onnx": "fbda7df8791d5cafd02ed33c65f9926c5514c750278c27fb8a59259b4c1d7464",
    "canto/dur2bd.onnx": "49d10d1ea186e43c51fd2c51cedb01a3852d363f1c7056ae77df50f7e8dd0996",
    "canto/segmenter.onnx": "bf05ba683f47f605bc154519032bee0141d3630febccb40e9545ab4a92b28e66",
    "canto/bd2dur.onnx": "6672d56b00f27a20e9bfaa92801c15e394bb520e49031d3ed2515b0a6cf27402",
    "canto/estimator.onnx": "0d4a6e13bf475f79967e252b401bb5f317aa6b96bbe6665d5f8b14b42b179926",
    "bateria/adtof_frame_rnn_pytorch_weights.pth": "1bc986e596ec47ba0b44916f87cd4a39f0b2bec23596df3fb5d0e87749217320",
}
# Só para comparação na bancada; o módulo não usa.
EXTRAS = {
    "whisper2": ("openai/whisper-large-v2", "ae4642769ce2ad8fc292556ccea8e901f1530655", _WHISPER, "Apache-2.0"),
    "turbo": ("openai/whisper-large-v3-turbo", "41f01f3fe87f28c78e2fbf8b568835947dd65ed9", _WHISPER, "MIT"),
}
TRANSCREVER = {"cuda": ["voz", "qwen", "whisper"], "cpu": ["detector", "voz", "whisper-int8", "qwen"]}[APARELHO]
ANALISAR = {"cuda": ["faixas", "batidas"], "cpu": ["demucs-ft", "demucs-6", "batidas"]}[APARELHO]
ESCREVER = ["baixo", "canto", "bateria"]
USADOS = list(dict.fromkeys(TRANSCREVER + ANALISAR + ESCREVER))          # o que "baixar" traz para esta máquina


def todos_de(nome: str) -> list[str]:
    return {**MODELOS, **EXTRAS}[nome][2]


def pasta(nome: str) -> Path:
    return PASTA / nome


def pronto(nomes) -> bool:
    todos = {**MODELOS, **EXTRAS}
    return all((pasta(n) / a).is_file() for n in nomes for a in todos[n][2])


def _conferir(nome: str, arq: str) -> None:
    import hashlib

    certo = SHA256.get(f"{nome}/{arq}")
    if not certo:
        return
    with open(pasta(nome) / arq, "rb") as f:
        visto = hashlib.file_digest(f, "sha256").hexdigest()
    if visto != certo:
        (pasta(nome) / arq).unlink()
        raise OSError(f"{nome}/{arq} veio diferente do esperado e foi apagado")


def _buscar(repo: str, arq: str, revisao: str | None, destino: Path) -> None:
    if not repo.startswith("https://"):
        from huggingface_hub import hf_hub_download

        hf_hub_download(repo, arq, revision=revisao, local_dir=str(destino))
        return
    import urllib.request
    import zipfile

    destino.mkdir(parents=True, exist_ok=True)
    zipado = repo.endswith(".zip")
    parcial = destino / ((repo.rsplit("/", 1)[1] if zipado else arq) + ".parcial")
    pedido = urllib.request.Request(repo if zipado else f"{repo}/{arq}", headers={"User-Agent": "BandManager/0.2"})
    with urllib.request.urlopen(pedido, timeout=60) as r, open(parcial, "wb") as f:
        while b := r.read(1 << 20):
            f.write(b)
    if not zipado:
        parcial.replace(destino / arq)
        return
    with zipfile.ZipFile(parcial) as z:                    # tira só os arquivos da lista, pelo nome final, sem criar pastas
        for i in z.infolist():
            n = i.filename.rsplit("/", 1)[-1]
            if n in todos_de(destino.name):
                (destino / n).write_bytes(z.read(i))
    parcial.unlink()


def baixar(nomes=None, avisar=print) -> None:
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    todos = {**MODELOS, **EXTRAS}
    for nome in nomes or USADOS:
        repo, revisao, arquivos, licenca = todos[nome]
        for arq in arquivos:
            if (pasta(nome) / arq).is_file():
                continue
            for tentativa in range(6):
                try:
                    _buscar(repo, arq, revisao, pasta(nome))
                    _conferir(nome, arq)
                    break
                except Exception as e:  # rede ou limite de pedidos: espera e tenta de novo
                    if tentativa == 5:
                        raise
                    avisar(f"  {repo}/{arq}: {type(e).__name__}, nova tentativa em {30 * (tentativa + 1)} s")
                    time.sleep(30 * (tentativa + 1))
        avisar(f"{nome}: {repo} ({licenca}) pronto")
