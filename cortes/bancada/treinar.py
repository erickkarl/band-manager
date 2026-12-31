"""Treina a cabeça temporal sobre as representações congeladas do CED e exporta em ONNX.
Uso: python treinar.py ouvido <saida.pt> [passos=6000] [canais=96] [minutos=0] [de=pesos.pt] [lr=20 (décimos de milésimo)]
Ensaios novos que aparecem em dados/e durante o treino entram a cada 250 passos. Com minutos, o passo de aprendizado cai pelo relógio."""
import json, math, sys, time
from pathlib import Path
import numpy as np, torch, torch.nn.functional as F
from torch import nn
S = Path(__file__).resolve().parent / "dados/e"; H = .16

class Bloco(nn.Module):
    def __init__(s, c, d, p): super().__init__(); s.n = nn.GroupNorm(1, c); s.a = nn.Conv1d(c, 2 * c, 5, padding=2 * d, dilation=d); s.b = nn.Conv1d(c, c, 1); s.p = nn.Dropout(p)
    def forward(s, x): return x + s.p(s.b(F.glu(s.a(s.n(x)), 1)))
class Cabeca(nn.Module):
    """Convoluções dilatadas em dois ritmos: a cada 0,64 s para o contexto (uns 2 min para cada lado, o bastante para separar música de
    brincadeira no instrumento) e a cada 0,16 s para as bordas."""
    def __init__(s, d, c=96, p=.2):
        super().__init__(); f = c // 2; s.nr = nn.LayerNorm(d); s.r = nn.Linear(d, f); s.l = nn.Linear(128, f); s.ent = nn.Dropout(.2)
        s.fino = nn.Sequential(Bloco(f, 1, p), Bloco(f, 2, p)); s.desce = nn.Conv1d(f, c, 4, 4); s.largo = nn.Sequential(*[Bloco(c, 2 ** i, p) for i in (0, 1, 2, 3, 4, 5, 6)])
        s.sobe = nn.ConvTranspose1d(c, f, 4, 4); s.fim = nn.Sequential(Bloco(f, 1, p), Bloco(f, 2, p), nn.GroupNorm(1, f)); s.o = nn.Conv1d(f, 3, 1)
    def forward(s, rep, det):
        """rep [B, T, d], det [B, T, 64] em dB, T múltiplo de 4 -> [B, T, 3] em logit: tocando, começo, fim"""
        d = det.clamp(-60, 60) / 20; v = torch.cat([torch.zeros_like(d[:, :1]), d[:, 1:] - d[:, :-1]], 1)
        x = s.fino(s.ent(s.r(s.nr(rep)) + s.l(torch.cat([d, v], -1))).transpose(1, 2)); return s.o(s.fim(x + s.sobe(s.largo(s.desce(x))))).transpose(1, 2)
def inteira(c, rep, det):
    """Uma gravação de qualquer tamanho: completa até múltiplo de 4."""
    T = len(rep); n = -T % 4; f = lambda x, v: torch.from_numpy(np.pad(x.astype("f4"), ((0, n), (0, 0)), constant_values=v))[None]
    return c(f(rep, 0), f(det, -60))[0, :T]

def alvos(g, T):
    """[T, 3] alvos e [T, 3] pesos: tocando (inclui falso começo e passagem, que são música e caem por duração), começo e fim."""
    y, w = np.zeros((T, 3), "f4"), np.ones((T, 3), "f4"); t = (np.arange(T) + .5) * H; ev = []
    for a, b, *_ in g["toca"]: y[(t >= a) & (t < b), 0] = 1; ev.append((a, b))
    for m in g["musicas"]: y[(t >= m["start"]) & (t < m["end"]), 0] = 1
    ini = {m["musica"]: m["start"] for m in g["musicas"]}
    for a, b in ev:
        a = next((v for k, v in ini.items() if abs(k - a) < .3), a)
        for j, c, q in ((1, a, .35), (2, b, .6)): y[:, j] = np.maximum(y[:, j], np.exp(-.5 * ((t - c) / q) ** 2)); w[np.abs(t - c) < .3 + q, 0] = .3
    for a, b in g["ignora"]: w[(t > a) & (t < b)] = 0       # parada curta: tanto faz, quem emenda é o decidir()
    return y, w

def carrega(parte, m, ja=()):
    r = []
    for p in sorted(S.glob(parte + "_*.json")):
        if p.stem in ja: continue
        z = np.load(p.with_suffix(".npz"))
        if m in z: g = json.load(open(p)); r.append((p.stem, z[m], z["local"], *(a.astype("f2") for a in alvos(g, len(z[m]))), g))
    return r
def conversas(m):
    """Conversa de podcast (conversas.py): entra no lugar do que havia entre as músicas. Uma em cada seis fica de fora para conferir."""
    l = [(z[m], z["local"]) for z in map(np.load, sorted(S.glob("conversa_*.npz"))) if m in z]; return [x for i, x in enumerate(l) if i % 6], l[::6]
def poe_conversa(r, X, b, K):
    if not K or r.random() < .35: return
    c = lambda n: (lambda k: (lambda i: (k[0][i: i + n], k[1][i: i + n]))(int(r.integers(0, max(1, len(k[0]) - n)))))(K[int(r.integers(len(K)))])
    if r.random() < .08: v = [(0, X[0].shape[1])]; X[2][b] = 0; X[3][b] = 1
    else:
        q = np.concatenate([[0], (X[2][b].max(1) < .02) & (X[3][b, :, 0] == 1), [0]]).astype(int); d = np.diff(q); v = [(i + 3, j - 3) for i, j in zip(np.flatnonzero(d == 1), np.flatnonzero(d == -1)) if j - i > 30 and r.random() < .6]
    for i, j in v:
        if r.random() < .3: j = i + int(r.integers(20, j - i + 1)) if j - i > 20 else j
        a, e = c(j - i); X[0][b, i: i + len(a)] = a; X[1][b, i: i + len(a)] = e
def perda(o, y, w):
    q = F.binary_cross_entropy_with_logits(o, y, reduction="none") * w; p = torch.sigmoid(o.detach())
    foco = torch.where(y > .05, 12., 1.) * (y - p).abs().sqrt()      # os picos são raros
    return q[..., 0].mean() + 3 * (q[..., 1:] * foco[..., 1:]).mean()

def main():
    m, saida = sys.argv[1:3]; o = dict(passos=6000, canais=96, minutos=0, fios=2, de="", lr=20) | {k: v if k == "de" else int(v) for k, v in (a.split("=") for a in sys.argv[3:])}
    torch.set_num_threads(o["fios"]); torch.manual_seed(0); r = np.random.default_rng(0); A, V = carrega("ajuste", m), carrega("escolha", m); d = A[0][1].shape[1]; K, KV = conversas(m)
    print(m, d, len(A), "ensaios de ajuste,", len(V), "de escolha,", len(K) + len(KV), "conversas", flush=True); dur = np.array([len(a[1]) for a in A], "f8"); dur /= dur.sum()
    c = Cabeca(d, o["canais"])
    if o["de"]: c.load_state_dict(torch.load(o["de"], weights_only=True)["p"])
    media = {k: v.clone() for k, v in c.state_dict().items()}; op = torch.optim.AdamW(c.parameters(), 1e-3, weight_decay=.05); N = o["passos"]; L, B = 2048, 8; t0 = time.time(); ac = []; melhor = 9
    print(sum(p.numel() for p in c.parameters()) // 1000, "mil parâmetros", flush=True)
    for i in range(N):
        feito = min(1, max(i / N, (time.time() - t0) / 60 / o["minutos"] if o["minutos"] else 0)); X = [np.zeros((B, L, k), "f4") for k in (d, 64, 3, 3)]
        for b in range(B):
            a = A[r.choice(len(A), p=dur)]; j = int(r.integers(-200, max(1, len(a[1]) - L + 200))); u, v = max(0, j), min(len(a[1]), j + L); X[1][b] = -60
            for k in range(4): X[k][b, u - j: v - j] = a[1 + k][u:v]
            poe_conversa(r, X, b, K); X[1][b] += r.normal(0, 5) + r.normal(0, 2, (16, 1)).repeat(4, 1).reshape(64)      # outro volume e outra equalização
            for _ in range(int(r.integers(0, 4))): q = int(r.integers(L)); X[int(r.integers(2))][b, q: q + int(r.integers(3, 25))] = 0       # às vezes falta um dos dois sentidos
        rep, det, y, w = map(torch.from_numpy, X); rep = rep + torch.randn_like(rep) * rep.std() * .25      # poucas horas de fonte: o ruído segura a decoreba
        for g in op.param_groups: g["lr"] = o["lr"] * 1e-4 * min(1, i / 200) * (.02 + .98 * .5 * (1 + math.cos(math.pi * feito)))
        with torch.autocast("cpu", torch.bfloat16): s = c(rep, det)
        l = perda(s.float(), y, w); op.zero_grad(); l.backward(); nn.utils.clip_grad_norm_(c.parameters(), 1.); op.step(); ac.append(l.item())
        k = min(.998, i / (i + 20))
        for n, v in c.state_dict().items(): media[n].lerp_(v, 1 - k)
        if i == 20: print(f"{(time.time()-t0)/21:.2f} s por passo", flush=True)
        if i % 250 == 249 or feito >= 1:
            e = Cabeca(d, o["canais"]).eval(); e.load_state_dict(media); q, ce, n = 0, 0, 0
            with torch.no_grad():
                for _, rep, det, y, w, _ in V:
                    s = inteira(e, rep, det)[None]; q += perda(s, torch.from_numpy(y)[None].float(), torch.from_numpy(w)[None].float()).item(); ce += (((s[0, :, 0] > 0).numpy() == (y[:, 0] > .5)) * w[:, 0].astype("f4")).sum(); n += w[:, 0].astype("f4").sum()
                fala = np.mean([(inteira(e, *k)[:, 0] > 0).float().mean().item() for k in KV]) if KV else 0
            q /= len(V); print(i + 1, f"ajuste {np.mean(ac):.4f} escolha {q:.4f} acerto {ce/n:.4f} conversa como música {fala:.3f} com {len(A)} ensaios {time.time()-t0:.0f} s", flush=True); ac = []
            torch.save(dict(m=m, d=d, canais=o["canais"], p=media), saida.replace(".pt", f".{i+1}.pt"))      # quem escolhe é a medida do decidir() na parte "escolha"
            if q < melhor: melhor = q; torch.save(dict(m=m, d=d, canais=o["canais"], p=media), saida)
            K, KV = conversas(m); A += carrega("ajuste", m, {a[0] for a in A}); dur = np.array([len(a[1]) for a in A], "f8"); dur /= dur.sum()
        if feito >= 1: break
if __name__ == "__main__": main()
