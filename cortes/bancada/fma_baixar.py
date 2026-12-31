"""Baixa do FMA (fonte oficial, por partes) faixas CC BY / CC0 de banda; guarda em 16 kHz mono."""
import json, random, zipfile, subprocess, collections, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from remoto import Remoto, pedir
import struct, zlib, bz2
D = Path(__file__).parent / "dados"; S = D / "fma"; S.mkdir(exist_ok=True)
FF = sys.argv[1]
def livre(l):
    s = l.lower()
    if any(k in s for k in ("noncommercial", "non-commercial", "noderiv", "no deriv", "sharealike", "share alike")): return False
    return s.startswith("attribution") or s.startswith("creative commons attribution") or "cc0" in s
G = {"Rock": 95, "Folk": 35, "Pop": 22, "Blues": 12, "Country": 5, "Soul-RnB": 8, "Jazz": 8, "International": 15, "Hip-Hop": 5}
t = [x for x in json.load(open(D / "fma_todos.json", encoding="utf8")) if livre(x["lic"]) and 100 <= x["dur"] <= 400]
random.Random(7).shuffle(t)
t.sort(key=lambda x: "live" not in x["tipo"].lower())
q, a, esc = collections.Counter(), collections.Counter(), []
for x in t:
    if x["g"] in G and q[x["g"]] < G[x["g"]] and a[x["artista"]] < 2:
        q[x["g"]] += 1; a[x["artista"]] += 1; esc.append(x)
print(q, len(a))
r = Remoto("https://os.unil.cloud.switch.ch/fma/fma_full.zip"); z = zipfile.ZipFile(r)
info = {int(Path(i.filename).stem): i for i in z.infolist() if i.filename.endswith(".mp3")}
print(len(info), "no zip", flush=True)
def um(x):
    p = S / f"{x['id']}.flac"
    i = info.get(x["id"])
    if p.exists() or not i: return
    d = pedir(r.url, (i.header_offset, i.header_offset + 30 + len(i.filename) + 400 + i.compress_size))
    n, e = struct.unpack("<HH", d[26:30]); d = d[30 + n + e:][: i.compress_size]
    d = bz2.decompress(d) if i.compress_type == 12 else zlib.decompress(d, -15) if i.compress_type == 8 else d
    tmp = p.with_suffix(".mp3"); tmp.write_bytes(d)
    q = subprocess.run([FF, "-v", "error", "-y", "-protocol_whitelist", "pipe,file", "-f", "mp3", "-i", str(tmp), "-ac", "1", "-ar", "16000", str(p)], capture_output=True); tmp.unlink()

    if q.returncode: print(x["id"], q.stderr[-200:]); p.unlink(missing_ok=True)
with ThreadPoolExecutor(6) as ex: list(ex.map(um, esc))
json.dump([x for x in esc if (S / f"{x['id']}.flac").exists()], open(D / "fma.json", "w", encoding="utf8"), ensure_ascii=False, indent=0)
print(len(list(S.glob("*.flac"))), "faixas")
