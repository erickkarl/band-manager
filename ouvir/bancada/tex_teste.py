"""Escreve o rascunho de uma música sem separação prévia (BabySlakh), só para conferir o alphaTex."""
import sys, json, numpy as np, soundfile as sf
from pathlib import Path
from ouvir import escrever as E, analisar as A, audio
from bancada.medir_baixo import D
n=sys.argv[1]; d=D/f"slakh/x/babyslakh_16k/{n}"
import yaml; m=yaml.safe_load(open(d/"metadata.yaml"))["stems"]; f={}
for s,v in m.items():
    k="bateria" if v["is_drum"] else "baixo" if v["inst_class"]=="Bass" else None
    if k and (d/f"stems/{s}.wav").exists(): f[k]=str(d/f"stems/{s}.wav")
import soxr; x=audio.ler(str(d/"mix.wav"),canais=1)[0]; b,p=A.batidas(soxr.resample(x,44100,22050).astype(np.float32))
an=dict(beats=b.tolist(),downbeats=p.tolist(),bpm=A.andamento(b)[0],time=A.compasso(b,p),key="G",chords=[dict(start=float(p[2]),end=float(p[4]),chord="F#m7")])
print(an["bpm"],an["time"]); f["voz"]=f["baixo"]
r=E.escrever(f,an,"Teste \"aspas\" ção","X",saida=str(D.parent/"saida/tex"),aoAndar=lambda *a:None); print(r)
