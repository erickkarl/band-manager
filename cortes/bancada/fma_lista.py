"""Escolhe no FMA faixas CC BY / CC BY-SA / CC0 de banda e grava dados/fma.json."""
import csv, io, json, sys, zipfile, collections
from pathlib import Path
from remoto import Remoto
D = Path(__file__).parent / "dados"; D.mkdir(exist_ok=True)
z = zipfile.ZipFile(Remoto("https://os.unil.cloud.switch.ch/fma/fma_metadata.zip"))
print([ (i.filename, i.file_size) for i in z.infolist()])
csv.field_size_limit(10**9)
f = io.TextIOWrapper(z.open("fma_metadata/tracks.csv"), "utf8")
r = csv.reader(f); a, b = next(r), next(r); next(r)
c = {(x, y): i for i, (x, y) in enumerate(zip(a, b))}
lic = collections.Counter(); out = []
for l in r:
    L = l[c["track", "license"]]; lic[L] += 1
    out.append(dict(id=int(l[0]), lic=L, g=l[c["track", "genre_top"]], dur=float(l[c["track", "duration"]] or 0), tipo=l[c["album", "type"]],
                    titulo=l[c["track", "title"]], artista=l[c["artist", "id"]], nome=l[c["artist", "name"]], br=int(l[c["track", "bit_rate"]] or 0)))
for k, v in lic.most_common(60): print(v, k)
json.dump(out, open(D / "fma_todos.json", "w", encoding="utf8"), ensure_ascii=False)
