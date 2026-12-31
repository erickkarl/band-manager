"""Da nota em segundos à partitura: compassos, ritmo, dedilhado e alphaTex. Só contas, sem modelo."""
from __future__ import annotations

import re

import numpy as np

T = 12                       # divisões por batida: cabe semicolcheia (3) e tercina (4)
NOMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]


def altura(n: str) -> int:
    """'E1' -> 28 (dó central = C4 = 60)."""
    m = re.fullmatch(r"([A-Ga-g])([#b]?)(-?\d)", n.strip())
    if not m:
        raise ValueError(f"nota de afinação inválida: {n!r} (exemplo: E1)")
    return {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}[m[1].upper()] + {"#": 1, "b": -1, "": 0}[m[2]] + 12 * (int(m[3]) + 1)


def nome(p: int) -> str:
    return f"{NOMES[p % 12]}{p // 12 - 1}"


# ---------------------------------------------------------------- compassos

class Grade:
    """Batidas em segundos organizadas em compassos. A posição de uma nota é contada em divisões desde o compasso 1."""

    def __init__(self, batidas, primeiras=None, porcompasso: int = 4, dur: float = 0.0, pistas=None):
        b = np.asarray(sorted(batidas), float)
        if len(b) < 4:
            raise ValueError("poucas batidas para escrever a partitura")
        passo = float(np.median(np.diff(b)))
        b = b[np.concatenate([[True], np.diff(b) > passo * .4])]
        self.n = n = max(2, int(porcompasso))
        antes = max(0, int(np.ceil((b[0] - .05) / passo)))              # batidas que faltam no começo e no fim
        depois = max(1, int(np.ceil((dur - b[-1]) / passo)))
        b = np.concatenate([b[0] - passo * np.arange(antes, 0, -1), b, b[-1] + passo * np.arange(1, depois + 1)])
        marca = np.zeros(len(b))
        if primeiras is not None and len(primeiras) >= 2:
            for d in primeiras:
                j = int(np.argmin(np.abs(b - d)))
                if abs(b[j] - d) < .3 * passo:
                    marca[j] = 1
        elif pistas is not None:
            marca = np.interp(b, *pistas)
        fase = self._fases(marca, n)
        # começa sempre no tempo 1: completa o primeiro compasso para trás
        k = int(fase[0])
        b = np.concatenate([b[0] - passo * np.arange(k, 0, -1), b])
        fase = np.concatenate([np.arange(k), fase])
        self.b, self.fase, self.passo = b, fase, passo
        ini = np.flatnonzero(fase == 0)
        self.compassos = [(int(a), int(c - a)) for a, c in zip(ini, np.append(ini[1:], len(b)))]     # (1ª batida, quantas)
        a, q = self.compassos[-1]
        if q < n:                                                        # completa o último
            self.b = np.concatenate([self.b, self.b[-1] + passo * np.arange(1, n - q + 1)])
            self.compassos[-1] = (a, n)

    @staticmethod
    def _fases(marca, n):
        """Posição de cada batida no compasso. Prefere compassos iguais; só muda quando as marcas insistem."""
        N, custo = len(marca), np.zeros(n)
        volta = np.zeros((N, n), int)
        quebra = 3.0
        for i in range(N):
            c = np.roll(custo, 1)                                         # p-1 -> p
            de = np.roll(np.arange(n), 1)
            m = int(np.argmin(custo))
            if i and custo[m] + quebra < c[0]:                            # recomeça antes da hora
                c[0], de[0] = custo[m] + quebra, m
            alvo = np.arange(n) == 0
            custo = c + np.where(alvo, 1 - marca[i], marca[i])
            volta[i] = de
        p = int(np.argmin(custo))
        r = np.zeros(N, int)
        for i in range(N - 1, -1, -1):
            r[i] = p
            p = volta[i, p]
        return r

    def pos(self, t):
        """segundos -> batidas (fração) desde a primeira."""
        b, i = self.b, np.arange(len(self.b))
        t = np.asarray(t, float)
        return np.where(t < b[0], (t - b[0]) / self.passo, np.where(t > b[-1], len(b) - 1 + (t - b[-1]) / self.passo, np.interp(t, b, i)))

    def inicio(self, k: int) -> float:
        return float(self.b[self.compassos[k][0]])


# ---------------------------------------------------------------- ritmo

def quantizar(notas: list[dict], g: Grade, corrigir: bool = True) -> tuple[list[dict], set]:
    """Encaixa inícios e fins na grade. Devolve notas com 'a' e 'b' em divisões e o conjunto de batidas em tercina."""
    if not notas:
        return [], set()
    u = g.pos([n["ini"] for n in notas])
    f = g.pos([n["fim"] for n in notas])
    if corrigir and len(u) >= 16:                                        # atraso constante entre a batida e as notas
        z = np.exp(2j * np.pi * 4 * u).mean()
        d = float(np.angle(z) / (2 * np.pi * 4)) if abs(z) > .35 else 0.0
        u, f = u - d, f - d
    N = int(np.ceil(u.max())) + 2
    por = [[] for _ in range(N)]
    for x in u:
        k = int(np.floor(x + .125))                                       # pouco antes da batida já é a batida
        por[max(0, min(N - 1, k))].append(x - k)
    sig = max(.05, .022 / g.passo)
    grades = [(np.array([0, 6, 12]), 0.0), (np.array([0, 3, 6, 9, 12]), .7), (np.array([0, 4, 8, 12]), 1.6)]
    custos = np.zeros((N, 3))
    for k, xs in enumerate(por):
        for j, (q, pena) in enumerate(grades):
            if not xs:
                continue
            d = np.abs(np.array(xs)[:, None] * T - q)
            m = d.argmin(1)
            custos[k, j] = np.minimum((d.min(1) / T / sig) ** 2, 9).sum() * .5 + pena + 3.0 * (len(m) - len(set(m.tolist())))
    # tercina isolada é quase sempre erro de tempo: trocar de grade custa
    ac, volta = custos[0].copy(), np.zeros((N, 3), int)
    troca = np.array([[0, .1, 1.2], [.1, 0, 1.2], [1.2, 1.2, 0]])
    for k in range(1, N):
        c = ac[:, None] + troca
        volta[k] = c.argmin(0)
        ac = c.min(0) + custos[k]
    s = int(ac.argmin())
    esc = np.zeros(N, int)
    for k in range(N - 1, -1, -1):
        esc[k] = s
        s = volta[k, s]
    tercinas = {k for k in range(N) if esc[k] == 2 and por[k]}

    def encaixa(x, fim=False):
        k = max(0, int(np.floor(x + (.125 if not fim else 0))))
        q = grades[2][0] if k in tercinas else grades[1][0]
        return k * T + int(q[np.argmin(np.abs(q - (x - k) * T))])

    r: dict[int, dict] = {}
    for n, x, y in zip(notas, u, f):
        a = encaixa(max(0.0, x))
        if a in r and "pecas" in n:                                        # bateria: golpes no mesmo lugar tocam juntos
            r[a]["pecas"] = r[a]["pecas"] | n["pecas"]
        elif a not in r or n["certeza"] > r[a]["certeza"]:
            r[a] = dict(n, a=a, b=max(a + 1, encaixa(max(0.0, y), True)), seg=float(y - x))
    v = [r[k] for k in sorted(r)]
    for m, p in zip(v, v[1:] + [None]):
        minimo = 4 if m["a"] // T in tercinas else 3
        m["b"] = max(m["b"], m["a"] + minimo)
        if p is not None:
            falta = p["a"] - m["b"]
            # silêncio curto não vira pausa: quem toca lê melhor a nota cheia
            if falta < 0 or falta <= 3 or falta < .3 * (p["a"] - m["a"]):
                m["b"] = p["a"]
        if m["b"] % T % 3 and (m["b"] // T) not in tercinas:              # fim só pode cair em divisão que a grade tem
            m["b"] = (m["b"] // T) * T + min((0, 3, 6, 9, 12), key=lambda q: abs(q - m["b"] % T))
        elif m["b"] % T % 4 and (m["b"] // T) in tercinas:
            m["b"] = (m["b"] // T) * T + min((0, 4, 8, 12), key=lambda q: abs(q - m["b"] % T))
        if p is not None:
            m["b"] = min(m["b"], p["a"])
        m["b"] = max(m["b"], m["a"] + 1)
    return v, tercinas


_DUR = {48: "1", 36: "2 {d}", 24: "2", 18: "4 {d}", 12: "4", 9: "8 {d}", 6: "8", 3: "16", 8: "4 {tu 3}", 4: "8 {tu 3}"}


def partes(a: int, b: int, q: int, tercinas: set, base: int) -> list[int]:
    """Divide [a, b) (divisões dentro do compasso de q batidas) em figuras que se leem bem."""
    r, p, metade = [], a, q * T // 2 if q % 2 == 0 else None
    while p < b:
        k, x, falta = p // T, p % T, b - p
        if (base + k) in tercinas and (x or falta < T):
            d = min(falta, T - x)
            r += [d] if d in (4, 8) else [4] * (d // 4) if d % 4 == 0 else [d]
            p += d
            continue
        ate = falta                                                      # não atravessa batida em tercina que será partida
        for j in range(k + 1, (b - 1) // T + 1):
            if (base + j) in tercinas and b - j * T < T:
                ate = min(ate, j * T - p)
        if x == 0:
            cand = [48] if p % 48 == 0 else []
            cand += [36] if p % 48 in (0, 12) and q != 2 else []
            cand += [24] if (p % 24 == 0 or q == 3) else []
            cand += [18, 12, 9, 6, 3]
        elif x == 6:
            cand = [12, 6, 3] if metade is None or not p < metade < p + 12 else [6, 3]
        elif x == 3:
            cand = [9, 6, 3]
        else:
            cand = [3]
        d = next((c for c in cand if c <= ate and p + c <= q * T), None)
        if d is None:                                                     # resto que não existe na grade
            d = min(ate, T - x)
        r.append(d)
        p += d
    return r


# ---------------------------------------------------------------- dedilhado

AFINACAO_BAIXO = [43, 38, 33, 28]


def afinar_baixo(notas: list[int], pedida=None) -> tuple[list[int], str]:
    """Afinação (da corda aguda para a grave) e aviso quando não é a comum."""
    if pedida:
        v = [altura(x) for x in (re.split(r"[\s,]+", pedida.strip()) if isinstance(pedida, str) else pedida)]
        return sorted(v, reverse=True), ""
    graves = [n for n in notas if n < 28]
    if len(graves) < max(3, .015 * len(notas)):
        return AFINACAO_BAIXO, ""
    m = int(np.quantile(graves, .1))
    if m >= 26:
        return [43, 38, 33, 26], "há notas abaixo do Mi grave: escrito com a corda Mi afinada em Ré"
    return AFINACAO_BAIXO + [23], "há notas abaixo do Mi grave: escrito para baixo de 5 cordas"


def dedilhar(notas: list[dict], cordas: list[int], trastes: int = 20) -> list[tuple[int, int]]:
    """Corda (1 = aguda) e traste de cada nota com o menor movimento de mão."""
    P = trastes                                                          # posição = traste do indicador
    pos = np.arange(1, P + 1)
    # custo de mudar de posição, igual para todas as notas; o tempo entre elas entra como fator
    dist = np.abs(pos[:, None] - pos[None])
    mover = np.where(dist == 0, 0, .35 + .3 * dist)
    ordem, ant = [], None
    S = len(cordas)
    dc = np.abs(np.arange(S)[:, None] - np.arange(S)[None])
    pulo = np.array([0, .08, .3, .55, .8, 1.0])[np.minimum(dc, 5)]
    ac = None
    for n in notas:
        e = np.full((S, P), np.inf)
        for s, c in enumerate(cordas):
            f = n["nota"] - c
            if f == 0:
                e[s] = .05
            elif 0 < f <= trastes:
                alcance = 3 if f < 7 else 4
                ok = (pos <= f) & (f <= pos + alcance)
                e[s, ok] = .1 + .035 * f + .06 * (f - pos[ok])
        e += .01 * pos
        if not np.isfinite(e).any():
            ordem.append(None)
            continue
        if ac is None:
            ac = e
            ordem.append(np.zeros((S, P), int))
        else:
            tempo = 1.0 if ant is None else float(np.clip(.35 / max(.05, n["ini"] - ant), .4, 2.0))
            # separável: primeiro a melhor posição de origem por corda, depois a corda
            m1 = ac[:, :, None] + tempo * mover[None]
            q1 = m1.argmin(1)
            m1 = m1.min(1)                                               # [corda antiga, posição nova]
            m2 = m1[:, None, :] + pulo[:, :, None]
            q2 = m2.argmin(0)                                            # [corda nova, posição nova] -> corda antiga
            ac = m2.min(0) + e
            ordem.append(q2 * P + q1[q2, np.arange(P)[None]])
        ant = n["ini"]
    r: list = [None] * len(notas)
    if ac is None:
        return r
    est = int(np.argmin(ac))
    for i in range(len(notas) - 1, -1, -1):
        if ordem[i] is None:
            continue
        s, _ = divmod(est, P)
        r[i] = (s + 1, notas[i]["nota"] - cordas[s])
        est = int(ordem[i].reshape(-1)[est])
    return r


# ---------------------------------------------------------------- alphaTex

_TONS = {"C", "G", "D", "A", "E", "B", "F#", "C#", "F", "Bb", "Eb", "Ab", "Db", "Gb", "Cb"}


def armadura(tom: str | None) -> str | None:
    if not tom:
        return None
    menor = tom.endswith("m")
    t = tom[:-1] if menor else tom
    if menor:
        t = {"Db": "C#", "Gb": "F#"}.get(t, t)
        return f"\\ks {t}minor" if t in {"A", "E", "B", "F#", "C#", "G#", "D#", "A#", "D", "G", "C", "F", "Bb", "Eb", "Ab"} else None
    return f"\\ks {t}" if t in _TONS else None


def aspas(s) -> str:
    return '"' + re.sub(r"\s+", " ", str(s or "")).replace("\\", "/").replace('"', "'").strip()[:120] + '"'


def compassos_tex(notas: list[dict], tercinas: set, g: Grade, escrever_nota, comeco=None, por_batida=None) -> list[str]:
    """Um texto por compasso. escrever_nota(nota, ligada) -> 'traste.corda' ou 'C4'. comeco(k) -> comandos do compasso k."""
    r, i, resto = [], 0, None                                            # resto: nota que continua no compasso seguinte
    for k, (b0, q) in enumerate(g.compassos):
        ini, fim, itens, p = b0 * T, (b0 + q) * T, [], b0 * T
        usados: set = set()

        def poe(a, b, nota, ligada):
            for d in partes(a - ini, b - ini, q, tercinas, b0):
                dur, _, efeito = _DUR.get(d, "16").partition(" ")
                extra = efeito.strip("{}")
                bt = a // T if a % T == 0 else None
                if por_batida and bt is not None and bt in por_batida and bt not in usados:
                    usados.add(bt)
                    extra = (extra + " " + por_batida[bt]).strip()
                itens.append(f"{escrever_nota(nota, ligada) if nota else 'r'}.{dur}" + (f" {{{extra}}}" if extra else ""))
                ligada, a = True, a + d

        while p < fim:
            if resto:
                b = min(fim, resto["b"])
                poe(p, b, resto, True)
                resto = resto if resto["b"] > fim else None
                p = b
            elif i < len(notas) and notas[i]["a"] < fim:
                n = notas[i]
                if n["a"] > p:
                    poe(p, n["a"], None, False)
                b = min(fim, n["b"])
                poe(n["a"], b, n, False)
                resto = n if n["b"] > fim else None
                p, i = b, i + 1
            else:
                poe(p, fim, None, False)
                p = fim
        r.append(((comeco(k) + " ") if comeco and comeco(k) else "") + " ".join(itens))
    return r
