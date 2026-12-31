"""Linha de comando.

  python -m ouvir baixar [--tudo]     baixa os modelos que faltam para esta máquina (--tudo: também os da bancada)
  python -m ouvir verificar           mostra o que está pronto
  python -m ouvir transcrever|analisar|escrever   usado pelo ouvir.js: pedido em JSON na primeira linha da entrada,
                                         respostas em linhas JSON na saída ({andar,fracao}, {resultado} ou {erro})
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
import threading
import time
from pathlib import Path


def main() -> int:
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
    os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error")
    # num contêiner só de leitura a pasta das bibliotecas não aceita gravação, e o numba (do librosa) nem carrega sem um lugar para guardar
    os.environ.setdefault("NUMBA_CACHE_DIR", str(Path(tempfile.gettempdir()) / "ouvir-numba"))
    # Fios que esperam girando brigam com o resto da máquina: com ela ocupada, a rede de acordes passou de 6 s para mais de 10 min.
    # Precisa estar definido antes de o torch carregar.
    os.environ.setdefault("OMP_WAIT_POLICY", "PASSIVE")
    os.environ.setdefault("KMP_BLOCKTIME", "0")
    comando = sys.argv[1] if len(sys.argv) > 1 else ""
    for f in (sys.stdout, sys.stderr):
        f.reconfigure(encoding="utf-8", errors="replace")
    from . import modelos

    if comando == "baixar":
        modelos.baixar(list(modelos.USADOS) + (list(modelos.EXTRAS) if "--tudo" in sys.argv else []))
        return 0
    if comando == "verificar":
        import torch

        from .audio import ffmpeg
        print("placa de vídeo:", torch.cuda.get_device_name() if torch.cuda.is_available() else "não (usa o processador)")
        print("ffmpeg:", ffmpeg())
        for n in modelos.USADOS:
            print(f"modelo {n}:", "pronto" if modelos.pronto([n]) else "falta baixar")
        return 0
    if comando in ("transcrever", "analisar", "escrever"):
        return _servir(comando)
    print(__doc__)
    return 2


def _servir(comando: str) -> int:
    # A saída JSON é só nossa: qualquer print de biblioteca vai para o stderr.
    saida, sys.stdout = sys.stdout, sys.stderr
    trava = threading.Lock()

    def escrever(obj) -> None:
        with trava:
            saida.write(json.dumps(obj, ensure_ascii=False) + "\n")
            saida.flush()

    pedido = json.loads(sys.stdin.buffer.readline().decode("utf-8"))

    # No Windows, carregar certas DLLs (scipy, por exemplo) consulta a entrada padrão e trava para sempre se outra
    # thread estiver lendo esse mesmo cano. Por isso a vigia lê uma cópia e a entrada padrão vira vazia.
    cano = os.dup(0)
    nulo = os.open(os.devnull, os.O_RDONLY)
    os.dup2(nulo, 0)
    os.close(nulo)

    def vigiar() -> None:  # quem pediu morreu ou cancelou: solta a máquina na hora
        try:
            while os.read(cano, 4096):
                pass
        except OSError:
            pass
        os._exit(3)

    if pedido.pop("vigiar", False):
        threading.Thread(target=vigiar, daemon=True).start()

    ultimo = [0.0, ""]

    def andar(texto: str, fracao: float) -> None:
        agora = time.monotonic()
        if texto != ultimo[1] or agora - ultimo[0] > .3 or fracao >= 1:
            ultimo[:] = [agora, texto]
            escrever({"andar": texto, "fracao": round(min(1.0, max(0.0, float(fracao))), 4)})

    if hasattr(os, "nice"):
        os.nice(10)              # o servidor do app divide a máquina com isto e precisa continuar respondendo

    try:
        from .vez import vez

        with vez(lambda m: andar("na fila: outra escuta em andamento" + (f" (há {m} min)" if m else ""), 0)):
            if comando == "transcrever":
                from .transcrever import transcrever as fazer
            elif comando == "analisar":
                from .analisar import analisar as fazer
            else:
                from .escrever import escrever as fazer
            r = fazer(**pedido, aoAndar=andar)
        escrever({"resultado": r})
        return 0
    except BaseException as e:
        import traceback

        traceback.print_exc()
        nome, texto = type(e).__name__, str(e) or type(e).__name__
        if "OutOfMemory" in nome or isinstance(e, MemoryError) or "can't allocate memory" in texto:
            texto = "faltou memória: feche outros programas pesados e tente de novo"
        escrever({"erro": texto, "tipo": nome})
        return 1


if __name__ == "__main__":
    c = main()
    sys.stdout.flush()
    os._exit(c)  # sem esperar threads de bibliotecas
