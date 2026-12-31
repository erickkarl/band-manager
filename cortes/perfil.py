"""Parte pesada dos cortes: ouve o ensaio inteiro e devolve curvas por instante. Só numpy + onnxruntime, no processador.
Quem chama é cortes.js: um pedido JSON na primeira linha da entrada, respostas JSON por linha na saída.
O áudio passa em blocos: 4 h de ensaio ocupam a mesma memória que 10 min, fora as representações (uns 60 MB por hora)."""
import json, os, re, shutil, subprocess, sys, threading
from pathlib import Path
import numpy as np

AQUI = Path(__file__).resolve().parent
SR, SALTO, JANELA = 16000, 160, 512   # espectro de 64 faixas a cada 10 ms, como o CED espera
PASSO = 16                            # quadros por instante: 0,16 s
MEIO, BORDA = 50, 6                   # cada janela tem 62 instantes; aproveita os 50 do meio, que têm vizinhança dos dois lados
LOTE = 4                              # janelas por vez no modelo
MAX_S = 4.5 * 3600                    # carimbos de tempo estragados não podem virar horas de silêncio inventado
VERSAO = 1
# Só arquivo local e só formatos de áudio e vídeo (o mesmo cuidado de ouvir/ouvir/audio.py): uma lista de reprodução
# disfarçada faria o ffmpeg abrir outros arquivos do computador ou da rede.
SEGURO = ["-protocol_whitelist", "file,pipe", "-format_whitelist", "mov,matroska,avi,mpegts,mpeg,asf,flv,ogg,wav,mp3,flac,aac"]
_SEM_JANELA = getattr(subprocess, "CREATE_NO_WINDOW", 0)


class Erro(RuntimeError):
    pass


def ffmpeg():
    for c in (os.environ.get("BM_FFMPEG"), shutil.which("ffmpeg")):
        if c and Path(c).is_file():
            return c
    raise Erro("ffmpeg não encontrado: informe o caminho em BM_FFMPEG ou coloque no PATH")


def duracao(arquivo):
    """Duração que o arquivo declara, ou 0. Só serve para mostrar o andamento."""
    p = subprocess.run([ffmpeg(), "-hide_banner", "-nostdin", *SEGURO, "-i", str(arquivo)], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, creationflags=_SEM_JANELA)
    m = re.search(rb"Duration: (\d+):(\d+):(\d+)", p.stderr)
    return int(m[1]) * 3600 + int(m[2]) * 60 + int(m[3]) if m else 0


def pcm(arquivo, bloco=32 * SR):
    """Áudio em 16 kHz mono, em blocos. O filtro repõe os buracos e o atraso do som em relação ao vídeo, senão o corte sairia fora do lugar."""
    cmd = [ffmpeg(), "-v", "error", "-nostdin", *SEGURO, "-i", str(arquivo), "-map", "0:a:0", "-vn", "-t", str(int(MAX_S)),
           "-af", "aresample=16000:async=1:first_pts=0", "-ac", "1", "-f", "s16le", "-"]
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=_SEM_JANELA) as p:
        erros = []; fio = threading.Thread(target=lambda: erros.append(p.stderr.read()[-2000:]), daemon=True); fio.start(); n = 0
        try:
            while d := p.stdout.read(bloco * 2):
                n += len(d); yield np.frombuffer(d[: len(d) // 2 * 2], np.int16).astype("f4") / 32768
        finally:
            if p.poll() is None and sys.exc_info()[0]: p.kill()
        p.wait(); fio.join(5)
        if not n: raise Erro("o arquivo não tem som que o ffmpeg consiga ler: " + b"".join(erros).decode("utf8", "replace").strip()[-300:])


def filtros(n=64):
    """Filtros mel (escala HTK, 0 a 8 kHz), iguais aos do treino do CED."""
    mel = lambda f: 2595 * np.log10(1 + f / 700); f = np.linspace(0, SR / 2, JANELA // 2 + 1)
    c = 700 * (10 ** (np.linspace(0, mel(SR / 2), n + 2) / 2595) - 1); d = np.diff(c); r = c[None] - f[:, None]
    return np.maximum(0, np.minimum(-r[:, :-2] / d[:-1], r[:, 2:] / d[1:])).astype("f4")


_FB, _HANN = filtros(), (.5 - .5 * np.cos(2 * np.pi * np.arange(JANELA) / JANELA)).astype("f4")


def espectro(x):
    """Potência mel [quadros, 64] dos quadros inteiros que cabem em x."""
    q = np.lib.stride_tricks.sliding_window_view(x, JANELA)[::SALTO] * _HANN; e = np.fft.rfft(q, axis=1)
    return (e.real ** 2 + e.imag ** 2).astype("f4") @ _FB


def ouvir(blocos, modelo, ao_andar=None):
    """blocos de PCM -> (representações [T, d] f2, detalhe [T, 64] f2 em dB, volume [T] em dB). modelo: mel [B, 64, 992] -> [B, 62, d]."""
    resto, sobra, faixa = np.zeros(JANELA // 2, "f4"), np.zeros((0, 64), "f4"), np.full((BORDA * PASSO, 64), -100., "f4")
    reps, dets, vols, lote, total = [], [], [], [], 0; larg, uso = (MEIO + 2 * BORDA) * PASSO, MEIO * PASSO

    def roda():
        if lote: r = modelo(np.stack(lote).transpose(0, 2, 1))[:, BORDA:BORDA + MEIO]; reps.append(r.reshape(-1, r.shape[-1]).astype("f2")); lote.clear()

    def poe(p):
        nonlocal faixa, sobra
        p = np.concatenate([sobra, p]); k = len(p) // PASSO * PASSO; sobra = p[k:]; p = p[:k]
        if k:
            vols.append(10 * np.log10(p[:, 2:].sum(1).reshape(-1, PASSO).mean(1) + 1e-10)); p = 10 * np.log10(np.maximum(p, 1e-10))
            dets.append(p.reshape(-1, 4, 4, 16, 4).mean((2, 4)).transpose(0, 2, 1).reshape(-1, 64).astype("f2")); faixa = np.concatenate([faixa, p])
        avanca()

    def avanca():
        nonlocal faixa
        while len(faixa) >= larg:
            lote.append(faixa[:larg].copy()); faixa = faixa[uso:]
            if len(lote) == LOTE: roda()

    for x in blocos:
        total += len(x); resto = np.concatenate([resto, x])
        if len(resto) >= JANELA: poe(espectro(resto)); resto = resto[(len(resto) - JANELA) // SALTO * SALTO + SALTO:]
        if ao_andar: ao_andar(total / SR)
    resto = np.concatenate([resto, np.zeros(JANELA // 2 + PASSO * SALTO, "f4")]); poe(espectro(resto))   # completa o último instante
    T = -(-total // (SALTO * PASSO)); faixa = np.concatenate([faixa, np.full((larg, 64), -100., "f4")]); avanca(); roda()
    return np.concatenate(reps)[:T], np.concatenate(dets)[:T], np.concatenate(vols)[:T], total / SR


def sessao(nome):
    import onnxruntime as ort
    o = ort.SessionOptions(); o.intra_op_num_threads = int(os.environ.get("BM_CORTES_FIOS") or min(4, os.cpu_count() or 1)); o.inter_op_num_threads = 1
    o.add_session_config_entry("session.intra_op.allow_spinning", "0"); o.log_severity_level = 3   # sem girar à toa: os núcleos são divididos com o app
    p = Path(os.environ.get("BM_CORTES_MODELOS") or AQUI / "pesos") / nome
    if not p.is_file(): raise Erro(f"falta o modelo {nome}")
    s = ort.InferenceSession(str(p), o, providers=["CPUExecutionProvider"]); e = s.get_inputs()
    return lambda *a: s.run(None, {i.name: v for i, v in zip(e, a)})[0]


def curvas(rep, det, cabeca, bloco=6000, sobra=1200):
    """Cabeça temporal sobre o ensaio todo, em pedaços com sobra dos dois lados -> [T, 3]: tocando, começo, fim (0..1)."""
    n = -len(rep) % 4; rep, det = (np.pad(x.astype("f4"), ((0, n), (0, 0)), constant_values=v) for x, v in ((rep, 0), (det, -60))); out = []   # ela trabalha de 4 em 4 instantes
    for i in range(0, len(rep), bloco):
        a = max(0, i - sobra); out.append(cabeca(rep[None, a: i + bloco + sobra], det[None, a: i + bloco + sobra])[0, i - a: i - a + bloco])
    return np.concatenate(out)[: len(rep) - n]


def perfil(arquivo, ao_andar=lambda t, f: None):
    arquivo = Path(arquivo).resolve()
    if not arquivo.is_file(): raise Erro("arquivo não encontrado")
    d = duracao(arquivo); ouvido, cabeca = sessao("ouvido.onnx"), sessao("cabeca.onnx"); ao_andar("ouvindo o ensaio", 0.)
    rep, det, vol, dur = ouvir(pcm(arquivo), ouvido, lambda s: ao_andar("ouvindo o ensaio", min(.97, .97 * s / d) if d else .5))
    ao_andar("procurando as músicas", .98); c = np.nan_to_num(curvas(rep, det, cabeca))
    q = lambda v: np.clip(np.rint(v * 100), 0, 100).astype(int).tolist()
    return dict(versao=VERSAO, hop=.16, duration=round(dur, 2), musica=q(c[:, 0]), inicio=q(c[:, 1]), fim=q(c[:, 2]), volume=np.clip(np.rint(vol), -100, 60).astype(int).tolist())


def main():
    sys.stdout.reconfigure(encoding="utf8"); diz = lambda o: print(json.dumps(o, ensure_ascii=False, separators=(",", ":")), flush=True)
    pedido = json.loads(sys.stdin.buffer.readline())
    if pedido.get("vigiar"):   # se o app fechar a entrada (cancelou ou morreu), sai na hora; o ffmpeg cai junto quando o cano fecha
        def vigia():
            sys.stdin.buffer.read(); os._exit(3)
        threading.Thread(target=vigia, daemon=True).start()
    ultimo = [-1.]

    def anda(t, f):
        if f - ultimo[0] >= .005 or f == 0: ultimo[0] = f; diz(dict(andar=t, fracao=round(f, 3)))
    try: diz(dict(resultado=perfil(pedido["arquivo"], anda)))
    except Erro as e: diz(dict(erro=str(e))); sys.exit(2)


if __name__ == "__main__":
    main()
