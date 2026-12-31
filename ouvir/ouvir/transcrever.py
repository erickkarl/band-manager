"""Letra cantada em trechos de ensaio: isola a voz, transcreve com dois modelos e só devolve o que se sustenta."""
from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher

import numpy as np
import soxr

from . import audio, separar
from .reconhecer import IDIOMAS, SR, Qwen, Whisper, WhisperLeve, compressao

BLOCO = 480.0        # s de áudio separados por vez: limita a memória em ensaios longos
FOLGA = 2.0          # s a mais em volta de cada bloco, para a separação não errar nas bordas
QUADRO = 800         # 50 ms a 16 kHz
MAX_PEDACO = 28.0

# Frases que os reconhecedores inventam em silêncio ou instrumental (vêm de legendas de vídeo).
_PRONTAS = re.compile(
    r"legendas? (pela|por|em|da)|legendado por|amara ?org|inscreva se|(se inscreva|subscribe|suscr[ií]b)|"
    r"(obrigad[oa]|thanks?|thank you|gracias)( \w+){0,2} por (assistir|ver)|(thanks?|thank you) for (watching|listening)|"
    r"subt[ií]tulos|subtitles? by|deixe? (o )?(seu )?like|ative o sininho|at[eé] (o )?pr[oó]ximo v[ií]deo|"
    r"see you (in the )?next|transcri(ção|bed|pt) (por|by)|www |\bhttps?\b|copyright|todos os direitos")
_SOLTAS = {"obrigado", "obrigada", "tchau", "thank you", "thanks", "you", "bye", "bye bye", "gracias", "música", "music", "aplausos",
           "applause", "suscríbete", "gracias por ver", "e aí", "amém", "ok", "okay", "so", "the", "e", "é", "o", "a", "i", "y", "uh", "um", "hum", "hmm", "mm"}


def normalizar(t: str) -> str:
    t = unicodedata.normalize("NFC", t.lower()).replace("’", "'")
    return " ".join(re.sub(r"[^\w' ]+", " ", t).split())


def semelhanca(a: str, b: str) -> float:
    """Quanto dois textos concordam, 0..1, palavra por palavra com crédito para palavras parecidas."""
    pa, pb = normalizar(a).split(), normalizar(b).split()
    if not pa or not pb:
        return 0.0
    # programação dinâmica: soma das semelhanças de letra no melhor alinhamento
    s = np.zeros((len(pa) + 1, len(pb) + 1), np.float32)
    memo: dict = {}
    for i, x in enumerate(pa, 1):
        for j, y in enumerate(pb, 1):
            v = memo.get((x, y))
            if v is None:
                v = 1.0 if x == y else SequenceMatcher(None, x, y, autojunk=False).ratio()
                v = memo[x, y] = v if v >= .6 else 0.0
            s[i, j] = max(s[i - 1, j], s[i, j - 1], s[i - 1, j - 1] + v)
    return float(2 * s[-1, -1] / (len(pa) + len(pb)))


def sem_repeticao(t: str) -> str:
    """Corta laços do modelo: a mesma sequência curta repetida mais de 4 vezes seguidas."""
    return re.sub(r"\b(\S+(?:\s+\S+){0,7}?)(?:[\s,.!?]+\1\b){4,}", lambda m: " ".join([m[1]] * 4), t, flags=re.I)


_VOGAIS = {"oh", "ah", "uh", "eh", "ooh", "aah", "la", "na", "da", "hey", "ei", "ey", "ay", "ai", "yeah", "ô", "ó", "á", "é", "ê", "o", "a", "e", "hum", "mm", "mmm"}


def inventada(t: str) -> bool:
    n = normalizar(t)
    return not n or n in _SOLTAS or bool(_PRONTAS.search(n)) or set(n.split()) <= _VOGAIS   # "oh oh oh" é o que sai de solo de guitarra


# ---------------------------------------------------------------- onde há voz

def _db(x: np.ndarray) -> np.ndarray:
    n = max(1, len(x) // QUADRO)
    x = np.pad(x, (0, max(0, n * QUADRO - len(x))))[: n * QUADRO].reshape(n, QUADRO).astype(np.float32)
    return 10 * np.log10((x ** 2).mean(1) + 1e-10)


def atividade(voz: np.ndarray, mistura: np.ndarray, relativa: float = -20.0, absoluta: float = -58.0) -> np.ndarray:
    """Quadros de 50 ms em que a voz isolada tem energia de voz de verdade, comparada à banda."""
    v, m = _db(voz), _db(mistura)
    nivel = 10 * np.log10(np.mean(10 ** (m / 10)) + 1e-10)
    # por energia média do trecho (nivel) e do momento (m): sobra de guitarra na voz fica bem abaixo dos dois
    q = (v > max(nivel + relativa, absoluta)) & (v > m + relativa)
    q = np.convolve(q, np.ones(7) / 7, "same") > .4          # tira estalos, fecha buracos de consoante
    return q


def pedacos_ativos(q: np.ndarray, folga: float = .4, juntar: float = 2.5, minimo: float = .7) -> list[tuple[int, int]]:
    """Quadros ativos -> intervalos [ini, fim) em quadros, com folga e juntando pausas curtas."""
    qps = SR / QUADRO
    d = np.flatnonzero(np.diff(np.concatenate([[0], q.astype(int), [0]])))
    grupos: list[list[int]] = []
    for a, b in zip(d[::2], d[1::2]):
        if grupos and a - grupos[-1][1] <= juntar * qps:
            grupos[-1][1] = b
            grupos[-1][2] += b - a
        else:
            grupos.append([a, b, b - a])
    f = round(folga * qps)
    return [(max(0, a - f), min(len(q), b + f)) for a, b, soma in grupos if soma >= minimo * qps]


def cortar(voz: np.ndarray, intervalos) -> list[tuple[int, int]]:
    """Intervalos em quadros -> pedaços de até 28 s, cortados no ponto mais quieto da voz."""
    qps = SR / QUADRO
    e = np.convolve(10 ** (_db(voz) / 10), np.ones(5) / 5, "same")
    maximo, fim = int(MAX_PEDACO * qps), []
    for a, b in intervalos:
        while b - a > maximo:
            i = a + int(maximo * .6)
            c = i + int(np.argmin(e[i:a + maximo]))
            fim.append((a, c))
            a = c
        # junta com o anterior quando cabem no mesmo pedaço e estão próximos: mais contexto para os modelos
        if fim and a - fim[-1][1] <= 4 * qps and b - fim[-1][0] <= maximo:
            fim[-1] = (fim[-1][0], b)
        else:
            fim.append((a, b))
    return fim


def _nivelar(x: np.ndarray) -> np.ndarray:
    x = x.astype(np.float32) / 32767
    return x / max(float(np.abs(x).max()), 1e-3) * .9


# ---------------------------------------------------------------- trabalho completo

def _ouvir_voz(arquivo, trechos, andar):
    """Separa a voz de cada trecho. Devolve [(voz16, mistura16)] em int16 a 16 kHz."""
    m = separar.Voz()
    total, feito, saida = sum(t["end"] - t["start"] for t in trechos), 0.0, []
    for t in trechos:
        vs, xs, a = [], [], t["start"]
        while a < t["end"] - 1e-3:
            b = min(t["end"], a + BLOCO)
            if t["end"] - b < 5:                       # não deixa um resto minúsculo
                b = t["end"]
            ini = max(0.0, a - FOLGA)
            x = audio.ler(arquivo, ini, b + FOLGA)
            i, n = round((a - ini) * separar.SR), round((b - a) * separar.SR)
            if x.shape[1] <= i + separar.SR // 20:     # o arquivo acabou antes
                break
            v = m(x, lambda f, a=a, b=b: andar((feito + f * (b - a)) / total))
            for lista, y in ((vs, v), (xs, x)):
                y = soxr.resample(y[:, i:i + n].mean(0), separar.SR, SR)
                lista.append((np.clip(y, -1, 1) * 32767).astype(np.int16))
            feito += b - a
            a = b
        vazio = np.zeros(0, np.int16)
        saida.append((np.concatenate(vs or [vazio]), np.concatenate(xs or [vazio])))
        feito = sum(u["end"] - u["start"] for u in trechos[: len(saida)])
    return saida


def _julgar(w: dict, q: dict) -> tuple[str, float]:
    """Texto do Qwen (o que mais acertou nos testes) e a fração esperada de palavras certas, dada a concordância com o Whisper."""
    tq, tw = sem_repeticao(q["text"]), sem_repeticao(w["text"])
    if inventada(tq):
        return "", 0.0
    return tq, semelhanca(tq, tw)


def transcrever(arquivo: str, trechos: list[dict], idioma: str | None = None, aoAndar=None, detalhes: bool = False) -> list[dict]:
    andar = aoAndar or (lambda *_: None)
    idioma = (idioma or "").split("-")[0].lower() or None
    if idioma and idioma not in IDIOMAS:
        raise ValueError(f"idioma não atendido: {idioma} (use {', '.join(IDIOMAS)} ou deixe em branco)")
    if separar.aparelho() == "cpu":
        return _so_o_bastante(arquivo, trechos, idioma, andar, detalhes)
    andar("isolando a voz", 0)
    sons = _ouvir_voz(arquivo, trechos, lambda f: andar("isolando a voz", .55 * f))
    separar.liberar()

    onde, aud = [], []                                    # onde: (trecho, ini, fim) em quadros
    for i, (v, x) in enumerate(sons):
        if len(v) < SR // 4:
            continue
        q = atividade(v / 32767, x / 32767)
        for a, b in cortar(v / 32767, pedacos_ativos(q)):
            onde.append((i, a, b))
            aud.append(_nivelar(v[a * QUADRO:b * QUADRO]))
    lings = [idioma or "pt"] * len(trechos)
    w: list = []
    q: list = []
    if aud:
        andar("ouvindo a letra", .56)
        m = Whisper("whisper")
        if not idioma:
            lp = m.idiomas(aud)
            for i in range(len(trechos)):
                k = [j for j, o in enumerate(onde) if o[0] == i]
                if k:   # o trecho todo tem um idioma só: soma o que cada pedaço diz, pesando pela duração
                    peso = np.array([onde[j][2] - onde[j][1] for j in k], float)
                    lings[i] = IDIOMAS[int((lp[k] * peso[:, None]).sum(0).argmax())]
        por = [lings[o[0]] for o in onde]
        w = m(aud, por, lambda f: andar("ouvindo a letra", .58 + .2 * f))
        del m
        separar.liberar()
        andar("conferindo a letra", .79)
        m = Qwen(lote=4)
        q = m(aud, por, lambda f: andar("conferindo a letra", .8 + .19 * f))
        del m
        separar.liberar()

    saida = []
    for i, t in enumerate(trechos):
        partes, soma, peso = [], 0.0, 0.0
        for j, (k, a, b) in enumerate(onde):
            if k != i:
                continue
            texto, conf = _julgar(w[j], q[j])
            d = dict(start=round(t["start"] + a * QUADRO / SR, 2), end=round(t["start"] + b * QUADRO / SR, 2), text=texto, confidence=round(conf, 3))
            if detalhes:
                d.update(whisper=w[j], qwen=q[j])
            if texto or detalhes:
                partes.append(d)
            if texto:
                n = len(texto.split())
                soma, peso = soma + conf * n, peso + n
        texto = "\n".join(p["text"] for p in partes if p["text"])
        saida.append(dict(start=t["start"], end=t["end"], text=texto, language=lings[i] if texto else "",
                          confidence=round(soma / peso, 3) if peso else 0.0, vocal=bool(texto), partes=partes))
    andar("pronto", 1)
    return saida


# ---------------------------------------------------------------- no processador: só um pedaço de cada trecho

JANELA = 28.0        # s: o Whisper gasta o mesmo por pedaço de 1 ou de 30 s
QUANTAS = 3          # janelas ouvidas por trecho
SEPARA = 2           # e quantas delas, no máximo, ganham a segunda chance: separar a voz leva uns 45 s por janela em 4 núcleos
CANTO = .01          # nota mínima do detector. Na bancada, 46 dos 48 instrumentais ficam abaixo e toda música cantada passa (a voz mais enterrada deu 0,024)
CONCORDA = .25       # abaixo disto, só 1 em cada 50 sequências de três palavras estava certa; acima de 0,6, mais da metade
BASTA = 25           # palavras × concordância, somadas no trecho: o app reconhece a música por sequências de três palavras. Pesa a
                     # concordância porque, com o idioma errado, os dois modelos inventam versos parecidos (45 palavras a 0,44 num teste)


def _votar(ouvidas: list[str]) -> tuple[str, float, str]:
    """Textos do mesmo pedaço, por ordem de preferência -> o que mais concorda com outro, quanto, e esse outro. Sem dois que concordem, nada."""
    v = [t for t in map(sem_repeticao, ouvidas) if not inventada(t)]
    if len(v) < 2:
        return "", 0.0, ""
    apoio = [max((round(semelhanca(a, b), 3), -j) for j, b in enumerate(v) if j != i) for i, a in enumerate(v)]
    i = max(range(len(v)), key=lambda i: (apoio[i][0], -i))
    s, j = apoio[i]
    return (v[i], s, v[-j]) if s >= CONCORDA else ("", s, "")


def _so_o_bastante(arquivo, trechos, idioma, andar, detalhes) -> list[dict]:
    """Acha onde há canto com um detector barato e transcreve só ali, direto da mistura. Só onde isso rende pouco a voz é separada
    e ouvida de novo: separar custa mais que todo o resto. Basta para reconhecer a música; não é a letra toda."""
    from .detector import Detector, melhores

    det, ped = Detector(), []                              # ped: um por janela
    for i, t in enumerate(trechos):
        andar("procurando onde há canto", .08 * i / len(trechos))
        x = audio.ler(arquivo, t["start"], t["end"], SR, 1)[0]
        dur = len(x) / SR
        for a, nota in melhores(det(x), QUANTAS, dur, JANELA) if dur > 1 else []:
            if nota >= CANTO:
                a, b = max(0.0, a), min(dur, a + JANELA)
                ped.append(dict(i=i, start=t["start"] + a, end=t["start"] + b, canto=round(nota, 3), ouvidas=[], som=x[round(a * SR):round(b * SR)].copy()))
    del det
    lings = [idioma or "pt"] * len(trechos)
    _ouvir(ped, lings, not idioma, lambda s, f: andar(s, .08 + .37 * f))
    falta = []
    for i in range(len(trechos)):
        meus = [p for p in ped if p["i"] == i]
        if sum(len(p["text"].split()) * p["confidence"] for p in meus) < BASTA:   # primeiro as que não deram nada, e entre elas as de canto mais claro
            falta += sorted(meus, key=lambda p: (bool(p["text"]), -p["canto"]))[:SEPARA]
    if falta:
        sep = separar.Voz(1, emendar=False)
        for k, p in enumerate(falta):
            def passo(f, k=k):
                andar("isolando a voz", .45 + .35 * (k + f) / len(falta))
            passo(0)
            ini = max(0.0, p["start"] - .5)
            v = sep(audio.ler(arquivo, ini, p["end"] + .5), passo)
            c = round((p["start"] - ini) * separar.SR)
            p["som"] = soxr.resample(v[:, c:c + round((p["end"] - p["start"]) * separar.SR)].mean(0), separar.SR, SR)
        del sep
        separar.liberar()
        antes = list(lings)
        _ouvir(falta, lings, not idioma, lambda s, f: andar(s, .8 + .19 * f))
        for p in ped:                                      # a voz isolada mostrou outro idioma: o que foi ouvido no errado não vale
            if lings[p["i"]] != antes[p["i"]]:
                p["ouvidas"] = p["ouvidas"][:-2]
                _decidir(p)
    saida = []
    for i, t in enumerate(trechos):
        partes = sorted((p for p in ped if p["i"] == i), key=lambda p: p["start"])
        bons = [p for p in partes if p["text"]]
        peso = sum(len(p["text"].split()) for p in bons)
        # outra: como o segundo modelo ouviu o mesmo pedaço; soma palavras certas para quem compara com letras
        campos = ("start", "end", "text", "outra", "confidence", "canto") + (("ouvidas",) if detalhes else ())
        saida.append(dict(start=t["start"], end=t["end"], text="\n".join(p["text"] for p in bons), language=lings[i] if bons else "",
                          confidence=round(sum(p["confidence"] * len(p["text"].split()) for p in bons) / peso, 3) if peso else 0.0,
                          vocal=bool(bons), partes=[{k: p[k] for k in campos} for p in (partes if detalhes else bons)]))
    andar("pronto", 1)
    return saida


def _ouvir(ped, lings, descobrir, andar) -> None:
    """Passa os dois reconhecedores nos pedaços, um de cada vez na memória, e refaz a votação de cada pedaço."""
    if not ped:
        return
    sons = [p["som"] / max(float(np.abs(p["som"]).max(initial=0)), 1e-3) * .9 for p in ped]
    andar("ouvindo a letra", 0)
    m = WhisperLeve()
    if descobrir:                                          # o trecho todo tem um idioma só: soma o que cada pedaço diz
        lp = m.idiomas(sons)
        for i in {p["i"] for p in ped}:
            lings[i] = IDIOMAS[int(sum(l for l, p in zip(lp, ped) if p["i"] == i).argmax())]
    por = [lings[p["i"]] for p in ped]
    ws = m(sons, por, lambda f: andar("ouvindo a letra", .08 + .37 * f))
    del m
    separar.liberar()
    andar("conferindo a letra", .45)
    m = Qwen(lote=1)
    qs = m(sons, por, lambda f: andar("conferindo a letra", .5 + .5 * f))
    del m
    separar.liberar()
    for p, w, q in zip(ped, ws, qs):
        p["ouvidas"] = [q["text"], w["text"], *p["ouvidas"]]   # o Qwen acerta mais; a rodada com a voz separada vem antes
        p["som"] = None
        _decidir(p)


def _decidir(p) -> None:
    texto, conf, outra = _votar(p["ouvidas"])
    p.update(text=texto, outra=outra, confidence=round(conf, 3))
