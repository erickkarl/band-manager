import subprocess, os, json
from pathlib import Path
import numpy as np, pytest
from ouvir import partitura as P
AT = os.environ.get("BM_ALPHATAB")
def cena(sem, tercina=False, n=4):
    r = np.random.default_rng(sem); bpm = 70 + 90 * r.random(); p = 60 / bpm; b = .7 + p * np.arange(64) + r.normal(0, .006, 64)
    pos, v = 0.0, []
    while pos < 60:
        d = float(r.choice([1/3, 2/3, 1] if tercina and int(pos) % 8 < 4 and abs(pos % 1 * 3 - round(pos % 1 * 3)) < 1e-6 else [.25, .5, .5, 1, 1, 2, .75])) 
        if not tercina: pos = round(pos * 4) / 4
        elif abs(pos - round(pos)) < 1e-6: pos = float(round(pos))
        if r.random() > .15:
            t = float(np.interp(pos, np.arange(64), b)); v.append(dict(ini=t + r.normal(0, .008), fim=float(np.interp(min(63, pos + d * .95), np.arange(64), b)), nota=int(r.integers(28, 50)), certeza=.9, pos=pos))
        pos += d
    return b, v, p
@pytest.mark.parametrize("sem", range(8))
def test_ritmo_volta_ao_lugar(sem):
    b, v, p = cena(sem); g = P.Grade(b, b[::4], 4, b[-1] + 1); q, t = P.quantizar(v, g)
    base = int(round(float(g.pos(b[0]))))
    certo = {round((n["pos"] + base) * 12) for n in v}; assert len({n["a"] for n in q} & certo) >= .97 * len(certo); assert not t
@pytest.mark.parametrize("sem", range(12))
def test_compassos_fecham_e_abrem(sem, tmp_path):
    n = 3 if sem % 3 == 2 else 4; b, v, _ = cena(sem, sem % 2 == 1, n); g = P.Grade(b, b[1::n], n, b[-1] + 1); q, t = P.quantizar(v, g)
    for x, cf in zip(q, P.dedilhar(q, P.AFINACAO_BAIXO)): x["cf"] = cf; assert P.AFINACAO_BAIXO[cf[0] - 1] + cf[1] == x["nota"] and 0 <= cf[1] <= 20
    l = P.compassos_tex(q, t, g, lambda n, lig: f"{'-' if lig else n['cf'][1]}.{n['cf'][0]}", lambda k: f"\\ts ({g.compassos[k][1]} 4)" if k == 0 or g.compassos[k][1] != g.compassos[k-1][1] else "")
    for a, x in enumerate(q[:-1]): assert x["b"] <= q[a + 1]["a"]
    if not AT: pytest.skip("BM_ALPHATAB não definido")
    f = tmp_path / "a.alphatex"; f.write_text('\\title "Áé \'x\'"\n\\tempo 100\n\\track ("Baixo" "Bx")\n\\instrument 33\n\\tuning (G2 D2 A1 E1)\n\\displaytranspose 12\n' + " |\n".join(l), encoding="utf8")
    r = subprocess.run(["node", "testes/abre_tex.mjs", str(f), AT], capture_output=True, text=True, encoding="utf8"); assert r.returncode == 0, r.stderr[:800]
    j = json.loads(r.stdout.splitlines()[-1]); assert not j["avisos"], j; assert j["original"][0]["compassosErrados"] == 0 == j["gp"][0]["compassosErrados"], j; assert j["original"][0]["notas"] == len(q) == j["gp"][0]["notas"]; assert j["original"][0]["compassos"] == len(g.compassos)
def test_uma_batida_a_menos_vira_um_compasso_curto():
    b = np.arange(64) * .5; d = list(b[:24:4]) + list(b[23::4]); g = P.Grade(b, d, 4, 32); assert sorted({q for _, q in g.compassos}) == [3, 4] and [q for _, q in g.compassos].count(3) == 1
def test_marcas_erradas_nao_quebram_o_compasso():
    b = np.arange(80) * .5; d = list(b[::4]); d[7] += .5; d[12] -= 1; g = P.Grade(b, d, 4, 40); assert {q for _, q in g.compassos} == {4}
def test_afinacao():
    assert P.afinar_baixo([28, 30, 40])[0] == [43, 38, 33, 28]; assert P.afinar_baixo([26] * 5 + [33] * 20)[0][-1] == 26; assert P.afinar_baixo([23] * 5 + [33] * 20)[0] == [43, 38, 33, 28, 23]
    assert P.afinar_baixo([], "Eb1 Ab1 Db2 Gb2")[0] == [42, 37, 32, 27]
def test_dedilhado_fica_na_posicao():
    v = [dict(ini=i * .2, nota=n) for i, n in enumerate([28, 33, 31, 33, 35, 36, 35, 33] * 4)]; f = [t for _, t in P.dedilhar(v, P.AFINACAO_BAIXO)]; assert max(f) <= 5
