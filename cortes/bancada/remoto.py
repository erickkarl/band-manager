"""Arquivo zip remoto lido por partes (HTTP Range), para baixar só o que a bancada usa."""
import io, time, urllib.request
UA = {"User-Agent": "BandManager/0.2"}

def pedir(url, faixa=None, tentativas=6):
    for i in range(tentativas):
        try:
            h = dict(UA)
            if faixa: h["Range"] = f"bytes={faixa[0]}-{faixa[1]}"
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=60) as r:
                return r.read()
        except Exception as e:
            erro = e; time.sleep(2 ** i)
    raise erro

class Remoto(io.RawIOBase):
    def __init__(self, url, bloco=1 << 20):
        self.url, self.bloco, self.p, self.cache = url, bloco, 0, {}
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA, method="HEAD"), timeout=60) as r:
            self.n = int(r.headers["Content-Length"])
    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.p
    def seek(self, o, w=0):
        self.p = o if w == 0 else self.p + o if w == 1 else self.n + o
        return self.p
    def read(self, k=-1):
        if k < 0: k = self.n - self.p
        k = min(k, self.n - self.p)
        if k <= 0: return b""
        if k > 4 * self.bloco:
            d = pedir(self.url, (self.p, self.p + k - 1)); self.p += k; return d
        out = b""
        while k:
            b = self.p // self.bloco
            if b not in self.cache:
                if len(self.cache) > 32: self.cache.pop(next(iter(self.cache)))
                self.cache[b] = pedir(self.url, (b * self.bloco, min(self.n, (b + 1) * self.bloco) - 1))
            o = self.p % self.bloco; d = self.cache[b][o:o + k]
            out += d; self.p += len(d); k -= len(d)
        return out
    def readinto(self, b):
        d = self.read(len(b)); b[:len(d)] = d; return len(d)
