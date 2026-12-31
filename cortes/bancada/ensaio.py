"""Gera um ensaio sintético com gabarito exato: músicas de várias fontes e, entre elas, conversa, afinação, brincadeira nos
instrumentos, batidas, palmas, contagem, falsos começos e silêncio, tudo passado por um "celular" (sala, ganho automático, ruído, AAC).
ensaio(semente, parte) -> (x int16 16 kHz, gabarito)"""
import json, os, subprocess
from functools import lru_cache
from pathlib import Path
import numpy as np
from numba import njit
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly
SR = 16000
D = Path(__file__).resolve().parent / "dados"

@lru_cache(1)
def fontes():
    f = json.load(open(D / "fontes.json", encoding="utf8")); m = D / "fontes_mais.json"
    for k, v in (json.load(open(m, encoding="utf8")) if m.exists() else {}).items(): f[k] = f[k] + v
    return f
def onda(nome): return np.load(D / "f" / f"{nome}.npy", mmap_mode="r")
def som(nome, a=0.0, b=None):
    x = onda(nome); return np.asarray(x[int(a * SR): None if b is None else int(b * SR)], "f4") / 32768
db = lambda d: 10 ** (d / 20)
def forte(x, h=3200):
    if len(x) < h: return np.sqrt((x ** 2).mean() + 1e-12)
    q = x[: len(x) // h * h].reshape(-1, h); return np.sqrt(np.percentile((q ** 2).mean(1), 85) + 1e-12)
def norm(x, d=0.0): return x / forte(x) * .1 * db(d)
def rampa(x, a=.005, b=.02):
    x = x.copy(); n, m = min(len(x), int(a * SR)), min(len(x), int(b * SR))
    if n: x[:n] *= np.linspace(0, 1, n, dtype="f4")
    if m: x[-m:] *= np.linspace(1, 0, m, dtype="f4")
    return x

@njit(cache=True)
def agc(x, alvo, ataque, solta, gmax, gmin):
    y = np.empty_like(x); env = alvo; h = 160; g = 1.0
    for i in range(0, len(x), h):
        f = min(len(x), i + h); s = 0.0
        for j in range(i, f): s += x[j] * x[j]
        r = np.sqrt(s / (f - i) + 1e-12); k = ataque if r > env else solta
        env += (r - env) * k
        n = min(gmax, max(gmin, alvo / (env + 1e-9)))
        for j in range(i, f):
            y[j] = x[j] * (g + (n - g) * (j - i) / h)
        g = n
    return y
@njit(cache=True)
def corda(f, n, brilho, semente):
    np.random.seed(semente); L = max(2, int(16000 / f)); b = np.random.uniform(-1, 1, L).astype(np.float32); y = np.empty(n, np.float32)
    for i in range(n):
        j = i % L; y[i] = b[j]; b[j] = brilho * (.5 * b[j] + .5 * b[(j + 1) % L])
    return y

class Mesa:
    """Fita de áudio em que os eventos são somados."""
    def __init__(s, dur): s.x = np.zeros(int(dur * SR), "f4")
    def pos(s, t, y, g=1.0):
        i = int(t * SR); n = i + len(y)
        if n > len(s.x): s.x = np.pad(s.x, (0, n - len(s.x) + 60 * SR))
        s.x[i:n] += y * g

def final(x, r, seg):
    """Acorde final soando: a última fatia continua, caindo, por `seg` segundos."""
    n = int(seg * SR); t = np.arange(n) / SR; k = min(len(x), int(r.uniform(.15, .4) * SR))
    ir = r.standard_normal(n).astype("f4") * np.exp(-6.9 * t / seg).astype("f4")
    c = fftconvolve(x[-k:], ir)[: n + k]; ref = np.sqrt((x[-k:] ** 2).mean() + 1e-12)
    c *= ref / (np.sqrt((c[k // 2: k // 2 + k] ** 2).mean()) + 1e-9)
    j = min(len(x), int(.03 * SR)); y = np.concatenate([x[:-j], x[-j:] * np.linspace(1, 0, j, dtype="f4"), np.zeros(n, "f4")])
    y[len(x) - k // 2: len(x) - k // 2 + len(c)][: ] += (c * np.minimum(1, np.arange(len(c)) / (k // 2 + 1)))[: len(y) - (len(x) - k // 2)]
    return y

def clique(r):
    n = int(.05 * SR); t = np.arange(n) / SR; f = r.uniform(1500, 3500)
    return (np.sin(2 * np.pi * f * t) * .6 + r.standard_normal(n) * .5).astype("f4") * np.exp(-t * r.uniform(90, 200)).astype("f4")
def palma(r):
    n = int(.12 * SR); t = np.arange(n) / SR; y = r.standard_normal(n).astype("f4") * np.exp(-t * r.uniform(40, 90)).astype("f4")
    return sosfilt(butter(1, [r.uniform(500, 1000), r.uniform(3000, 6000)], "bandpass", fs=SR, output="sos"), y).astype("f4") * 2

class Ensaio:
    def __init__(s, semente, parte, **o):
        s.r = np.random.default_rng([semente, {"ajuste": 1, "escolha": 2, "teste": 3}[parte]]); s.parte = parte; F = fontes()
        q = lambda l: [x for x in l if x["parte"] == parte]
        s.mus, s.multi, s.inst, s.falas = q(F["musicas"]), q(F["multi"]), q(F["inst"]), q(F["falas"])
        if o.get("origens"): s.mus = [m for m in s.mus if m["origem"] in o["origens"]]
        s.reun = [x for x in F.get("reunioes", []) if x["parte"] == parte]
        s.o = o; s.usadas = set()
    def u(s, a, b): return float(s.r.uniform(a, b))
    def p(s, q): return s.r.random() < q
    def um(s, l): return l[int(s.r.integers(len(l)))]
    # ---------- músicas ----------
    def crua(s):
        """Uma música inteira pronta para tocar: (onda, etiquetas)."""
        r = s.r
        if s.p(s.o.get("p_multi", .3)):
            m = s.um(s.multi); fx = m["faixas"]; e = [m["origem"]]
            xs = [som(f["nome"]) for f in fx]; L = min(map(len, xs))
            at = [np.sqrt((x[:L] ** 2).mean()) for x in xs]; ordem = np.argsort(at)[::-1]
            if s.p(.25) and len(xs) > 3: ordem = ordem[: int(r.integers(2, 4))]; e.append("dupla")
            xs = [norm(xs[i][:L], s.u(-7, 3)) for i in ordem if at[i] > 1e-4]
            a, b = s.recorte(L / SR); 
            if len(xs) > 2 and s.p(.35):      # introdução com um instrumento baixinho
                k = int(r.integers(len(xs))); t = s.u(6, 25); i0 = int(a * SR); i1 = i0 + int(t * SR)
                if (xs[k][i0:i1] ** 2).mean() > 1e-5:
                    for j, x in enumerate(xs): x[i0:i1] *= db(s.u(-9, 0)) if j == k else 0
                    e.append("intro_so")
            if len(xs) > 2 and s.p(.3):       # ponte quieta
                k = int(r.integers(len(xs))); t = s.u(8, 28); i0 = int(s.u(a + 30, max(a + 31, b - 40)) * SR); i1 = i0 + int(t * SR)
                if (xs[k][i0:i1] ** 2).mean() > 1e-5:
                    for j, x in enumerate(xs): x[i0:i1] *= db(s.u(-8, 0)) if j == k else 0
                    e.append("ponte")
            x = sum(xs)[int(a * SR): int(b * SR)]
            if b < L / SR - .5: x = final(x, r, s.u(1, 5))
            n = np.flatnonzero(np.abs(x) > np.abs(x).max() * .01); x = x[n[0]: n[-1] + 1]
            return norm(x), e
        m = s.um([m for m in s.mus if m["nome"] not in s.usadas] or s.mus); s.usadas.add(m["nome"]); e = [m["origem"], m["nome"]]
        x = som(m["nome"]); fim = m["dur"]
        if m["fade"]: fim = m["fade"]
        if m["fade"] or s.p(.2): x = final(x[: int((fim - (0 if m["fade"] else s.u(2, 10))) * SR)], r, s.u(1, 6)); e.append("acorde_final")
        L = len(x) / SR; alvo = s.u(70, 250)
        if L > alvo + 20 and s.p(.7):         # encurta tirando o meio: começo e final continuam os de verdade
            a = s.u(.35, .65) * alvo; i, j = int(a * SR), int((L - alvo + a) * SR); h = int(.04 * SR); w = np.linspace(0, 1, h, dtype="f4")
            x = np.concatenate([x[: i - h], x[i - h: i] * (1 - w) + x[j - h: j] * w, x[j:]])
        x = norm(x)
        if s.p(.2) and len(x) > 100 * SR:     # ponte quieta por volume
            t = s.u(8, 25); i = int(s.u(35, len(x) / SR - 45) * SR); n = int(t * SR); g = np.ones(n, "f4") * db(s.u(-18, -9)); k = int(.5 * SR)
            g[:k] = np.linspace(1, g[k], k); g[-k:] = np.linspace(g[-k - 1], 1, k); x[i: i + n] *= g; e.append("ponte")
        if s.p(.12):
            n = int(s.u(6, 20) * SR); x[:n] *= np.linspace(db(s.u(-16, -8)), 1, n, dtype="f4") ** 1; e.append("intro_baixa")
        return x, e
    def recorte(s, L):
        n = s.u(70, min(240, max(80, L))); a = 0 if s.p(.6) or L < n + 5 else s.u(0, L - n - 1); return a, min(L, a + n)
    # ---------- entre músicas ----------
    def fala(s, m, t, dur, d):
        r = s.r
        if s.reun and s.p(.55):
            q = s.um(s.reun); a = s.u(0, q["dur"] - dur - 1); y = som(q["nome"], a, a + dur); m.pos(t, rampa(y, .3, .3) / (forte(y) + 1e-6) * .1, db(d)); return
        f = t; vozes = [(s.um(s.falas), s.u(-6, 3)) for _ in range(int(r.integers(2, 5)))]
        while f < t + dur - 1:
            q, g = vozes[int(r.integers(len(vozes)))]; q = s.um(s.falas) if s.p(.8) else q; a = s.u(0, max(.1, q["dur"] - 3)); n = min(s.u(.6, 7), q["dur"] - a, t + dur - f)
            if n < .4: break
            m.pos(f, rampa(som(q["nome"], a, a + n), .03, .05), db(d + g) * (1.3 if s.p(.15) else 1)); f += n * s.u(.5, 1.0) + (s.u(0, 5) if s.p(.35) else s.u(0, .6))
    def solo(s):
        """Um instrumento sozinho tocando algo contínuo de ~n segundos."""
        if s.p(.45): q = s.um(s.inst); return q["nome"], q["dur"], q["classe"]
        g = s.um(s.multi); f = s.um(g["faixas"]); return f["nome"], g["dur"], f["classe"]
    def brinca(s, m, t, dur, d):
        nome, L, _ = s.solo(); f = t; v = s.p(.4) and s.u(.85, 1.18); tent = 0; frase = None; longo = s.p(.3)
        while f < t + dur - .5 and tent < 60:
            tent += 1
            if frase is None or s.p(.6):
                n = s.u(8, 40) if longo else s.u(.6, 9); a = s.u(0, max(.1, L - n)); y = som(nome, a, a + n)
                if len(y) < SR // 3 or forte(y) < 1.5e-3:
                    if tent % 12 == 11: nome, L, _ = s.solo()
                    continue
                if v: y = np.interp(np.arange(0, len(y) - 1, v), np.arange(len(y)), y).astype("f4")
                frase = rampa(norm(y), .01, s.u(.02, .3))
            y = frase[: int(max(.4, t + dur - f) * SR)]; m.pos(f, rampa(y, 0, .05), db(d + s.u(-3, 3))); f += len(y) / SR + (s.u(0, .5) if s.p(.35) else s.u(.3, 6))
    def afina(s, m, t, dur, d):
        cordas = [41.2, 55, 73.4, 98] if s.p(.3) else [82.4, 110, 146.8, 196, 246.9, 329.6]; f = t
        while f < t + dur - 1:
            h = s.um(cordas) * s.u(.95, 1.05)
            for _ in range(int(s.r.integers(1, 5))):
                n = s.u(.7, 2.5); y = corda(h, int(n * SR), .9965, int(s.r.integers(1 << 30))); h *= s.u(.99, 1.012); m.pos(f, rampa(y / (forte(y) + 1e-6) * .1, .002, .1), db(d + s.u(-3, 2))); f += n * s.u(.6, 1.1)
                if f > t + dur - 1: break
            f += s.u(0, 2)
    def batidas(s, m, t, dur, d):
        g = s.um(s.multi); b = [f for f in g["faixas"] if "rum" in f["classe"] or "erc" in f["classe"]]
        f = t
        while f < t + dur:
            if b and s.p(.8):
                n = s.u(.12, .5); a = s.u(0, g["dur"] - 1); y = som(b[0]["nome"], a, a + n)
                if np.abs(y).max() < .01: f += .05; continue
                y = y / (np.abs(y).max() + 1e-6) * .35
            else: y = palma(s.r) * .25 if s.p(.6) else clique(s.r) * .3
            m.pos(f, rampa(y, .001, .05), db(d + s.u(-6, 3))); f += s.u(.15, .6) if s.p(.6) else s.u(.6, 5)
    def aplauso(s, m, t, dur, d):
        for _ in range(int(s.r.integers(2, 6))):
            f = t + s.u(0, .5); p = s.u(.18, .32)
            while f < t + dur * s.u(.7, 1): m.pos(f, palma(s.r), db(d - 8 + s.u(-3, 3))); f += p * s.u(.85, 1.15)
    def meio(s, m, t, dur, ini=False):
        """Preenche o intervalo com atividades que não são música."""
        r = s.r; fim = t + dur; e = []
        if s.p(.12) and dur < 60: return ["silencio"]
        if not ini and s.p(.2): s.aplauso(m, t + s.u(.2, 1), min(dur - .5, s.u(2, 6)), s.u(-6, 2)); e.append("palmas")
        f = t + (0 if ini else s.u(0, min(3, dur * .3)))
        while f < fim - 2:
            n = min(fim - f, s.u(4, 45)); k = r.random(); quais = []
            if k < .30: quais = ["fala"]
            elif k < .62: quais = ["fala", "brinca"]
            elif k < .74: quais = ["brinca"] * int(r.integers(1, 4))
            elif k < .84: quais = ["fala"] * int(s.p(.5)) + ["afina"]
            elif k < .93: quais = ["fala"] * int(s.p(.6)) + ["batidas"]
            for q in quais: getattr(s, q)(m, f, n, s.falad if q == "fala" else s.u(-16, 0))
            e += quais or ["silencio"]; f += n + (s.u(0, 4) if s.p(.3) else 0)
        return sorted(set(e))
    # ---------- o ensaio ----------
    def monta(s):
        r = s.r; alvo = s.o.get("dur", s.u(12, 26)) * 60; m = Mesa(alvo + 420); limpo = Mesa(alvo + 420); G, toca, ign, vaos = [], [], [], []
        s.falad = s.u(-20, 0); t = 0.0 if s.p(.12) else s.u(3, 90)
        if t: vaos.append([0, t, s.meio(m, 0, t, True)])
        while True:
            x, e = s.crua(); g = db(s.u(-9, 1)); ini = t
            if s.p(.18):      # falso começo: toca um pouco, para, conversa e recomeça
                n = int(s.u(6, 42) * SR); y = final(x[:n], r, s.u(.4, 2)); m.pos(t, y, g); limpo.pos(t, y, g); toca.append([t, t + len(y) / SR, 0]); t += len(y) / SR
                v = s.u(12, 45); vaos.append([t, t + v, s.meio(m, t, v) + ["falso_comeco"]]); t += v; ini = t
            elif s.p(.08):    # ensaia uma passagem algumas vezes
                L = len(x) / SR; n = s.u(6, 28); a = s.u(0, L - n - 1); y = final(rampa(x[int(a * SR): int((a + n) * SR)]), r, s.u(.3, 1.5))
                for _ in range(int(r.integers(1, 4))):
                    m.pos(t, y, g); limpo.pos(t, y, g); toca.append([t, t + len(y) / SR, 0]); t += len(y) / SR; v = s.u(12, 35); vaos.append([t, t + v, s.meio(m, t, v) + ["passagem"]]); t += v
                ini = t
            if s.p(.3):       # contagem: baquetas ou voz
                p = 60 / s.u(80, 190); k = 4 if p < .7 or s.p(.5) else 3; voz = s.p(.35); ini = t
                for i in range(k):
                    if voz: q = s.um(s.falas); a = s.u(0, max(.1, q["dur"] - 1)); m.pos(t, rampa(som(q["nome"], a, a + min(.3, p * .7)), .01, .04), db(s.falad + s.u(2, 8)))
                    else: m.pos(t, clique(r) * .3, g * db(s.u(-8, 2)))
                    t += p
                e.append("contagem")
            t0 = t
            if s.p(.07) and len(x) > 90 * SR:       # recomeça do início em menos de 8 s: conta como uma só
                y = final(x[: int(s.u(8, 40) * SR)], r, s.u(.3, 1.2)); m.pos(t, y, g); limpo.pos(t, y, g); t += len(y) / SR; v = s.u(2, 5.5); ign.append([t - 1, t + v]); toca.append([t0, t, 1]); t += v; e.append("recomeco"); t1 = t
            else: t1 = t
            if s.p(.12):       # para no meio e continua
                i = int(s.u(.3, .7) * len(x)); y = final(x[:i], r, s.u(.3, 1.2)); v = s.u(1, 5.5); m.pos(t, y, g); limpo.pos(t, y, g); t += len(y) / SR; toca.append([t1, t, 1]); ign.append([t - 1, t + v]); t += v; t1 = t; x = x[i:]; e.append("parada")
            m.pos(t, x, g); limpo.pos(t, x, g); t += len(x) / SR
            if s.p(.22): s.fala(m, max(0, t0 - s.u(1, 4)), s.u(3, 9), s.falad); e.append("fala_no_inicio")      # gente falando por cima da entrada
            if s.p(.22): s.fala(m, t - s.u(1, 7), s.u(3, 10), s.falad); e.append("fala_no_fim")
            if s.p(.15): s.fala(m, s.u(t1, max(t1, t - 12)), s.u(2, 10), s.falad); e.append("fala_no_meio")
            if s.p(.06):       # emendada na outra, sem pausa
                y, e2 = s.crua(); h = int(s.u(.05, 1) * SR); t -= h / SR; m.pos(t, rampa(y, .02, 0), g); limpo.pos(t, y, g); t += len(y) / SR; e += ["emendada"] + e2
            toca.append([t1, t, 1]); G.append(dict(start=ini, musica=t0, end=t, tags=e))
            ultimo = t > alvo
            v = s.u(1, 60) if ultimo else s.u(11.5, 25) if s.p(.35) else s.u(20, 110)
            if ultimo and s.p(.15): v = .3
            vaos.append([t, t + v, s.meio(m, t, v) if v > 3 else []]); t += v
            if ultimo: break
        n = int(t * SR); x, c = m.x[:n], limpo.x[:n]
        x, ruido = s.celular(x)
        # fim ouvido: quando a cauda da música some debaixo do ruído (medido na música sozinha)
        h = 800
        for g in G + [dict(start=a, end=b, t=i) for i, (a, b, _) in enumerate(toca)]:
            i, j = int(max(g["start"], g["end"] - 12) * SR), int(g["end"] * SR); q = c[i:j]; q = q[: len(q) // h * h].reshape(-1, h); nv = np.sqrt((q ** 2).mean(1)); ref = np.percentile(np.abs(c[int(g["start"] * SR): j]), 90)
            k = np.flatnonzero(nv > max(ruido, ref * db(-42)))
            if len(k): g["end"] = i / SR + (k[-1] + 1) * h / SR
            if "t" in g: toca[g["t"]][1] = g["end"]
        return x, dict(dur=n / SR, musicas=G, toca=toca, ignora=ign, vaos=vaos, celular=s.info)
    def celular(s, x):
        r = s.r; rt = s.u(.2, .9); n = int(rt * SR); t = np.arange(n) / SR; dr = s.u(-2, 9)
        ir = r.standard_normal(n) * np.exp(-6.9 * t / rt); ir[: int(.004 * SR)] = 0; ir *= db(-dr) / np.sqrt((ir ** 2).sum()); ir[0] = 1
        x = fftconvolve(x, ir.astype("f4"))[: len(x)].astype("f4")
        lo, hi = s.u(50, 180), s.u(5000, 7800); x = sosfilt(butter(2, [lo, hi], "bandpass", fs=SR, output="sos"), x).astype("f4")
        snr = s.u(24, 55); nv = .1 * db(-snr); b = np.cumsum(r.standard_normal(len(x)).astype("f4")); b = sosfilt(butter(1, 60, "high", fs=SR, output="sos"), b).astype("f4"); b /= b.std() + 1e-9
        cor = s.u(0, 1); chiado = r.standard_normal(len(x)).astype("f4") * (1 - cor) + b * cor; zum = np.sin(2 * np.pi * 60 * np.arange(len(x)) / SR).astype("f4") * (s.u(0, 1) if s.p(.3) else 0)
        x = x + nv * (chiado + zum)
        tipo = s.um(["nenhum", "leve", "forte", "forte"]); s.info = dict(rt=rt, snr=snr, agc=tipo, fala=s.falad)
        if tipo == "nenhum": x = x * (.16 / forte(x))
        else:
            x = x * (.12 / forte(x)); al = s.u(.1, .2); x = agc(x, al, s.u(.05, .4), .01 / s.u(.5, 5), db(s.u(6, 14) if tipo == "leve" else s.u(16, 34)), db(-20))
        k = s.u(.6, 2.2); x = np.tanh(k * x) / np.tanh(k) if s.p(.8) else np.clip(x, -.6, .6)
        return (np.clip(x * .9, -1, 1) * 32767).astype("i2"), nv * 1.0
def ensaio(semente, parte, **o): return Ensaio(semente, parte, **o).monta()
