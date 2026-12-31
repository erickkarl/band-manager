"""Um trabalho pesado por vez, mesmo entre processos e contêineres diferentes.

BM_TRAVA: arquivo da trava (padrão: bandmanager-ouvir.trava na pasta temporária). Contêineres que dividem a mesma máquina
precisam apontar para o mesmo arquivo, num volume comum."""
from __future__ import annotations

import os
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path


def arquivo() -> Path:
    return Path(os.environ.get("BM_TRAVA") or Path(tempfile.gettempdir()) / "bandmanager-ouvir.trava")


def _abrir():
    a = arquivo()
    a.parent.mkdir(parents=True, exist_ok=True)
    try:
        novo = not a.exists()
        f = open(a, "a+b")
        if novo and os.name != "nt":
            os.chmod(a, 0o666)       # outro contêiner pode rodar com outro usuário
        return f
    except PermissionError:
        return open(a, "rb")         # criado por outro usuário: no Linux dá para travar mesmo só com leitura


@contextmanager
def vez(aoEsperar=None):
    """aoEsperar(minutos) é chamado ao entrar na fila e depois a cada minuto: quem vigia o trabalho vê que ele não morreu."""
    f = _abrir()
    try:
        desde, dito = time.monotonic(), -1
        while not _travar(f):
            m = int((time.monotonic() - desde) // 60)
            if m != dito and aoEsperar:
                aoEsperar(m)
            dito = m
            time.sleep(.5)
        yield
    finally:
        f.close()  # fechar o arquivo solta a trava; o sistema faz o mesmo se o processo morrer


def _travar(f) -> bool:
    f.seek(0)
    try:
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except OSError:
        return False
