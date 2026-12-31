"""Jam-ALT (músicas do Jamendo com licença Creative Commons e letra conferida): só inglês e espanhol, para teste."""
import json, time
from pathlib import Path
from huggingface_hub import hf_hub_download
D = Path(__file__).resolve().parent / "dados" / "jam-alt"; REV = "28302224954ef050fe752d1628dd9bac4fc8c02b"
def pega(a):
    for i in range(6):
        try: return hf_hub_download("jamendolyrics/jam-alt", a, repo_type="dataset", revision=REV, local_dir=str(D))
        except Exception as e: print("falhou", a, type(e).__name__, str(e)[:150], flush=True); time.sleep(30*(i+1))
pega("metadata.csv"); pega("README.md")
for l in ("en", "es"):
    for x in open(pega(f"subsets/{l}/metadata.jsonl"), encoding="utf8"):
        d = json.loads(x); pega(f"subsets/{l}/" + d["file_name"])
    print(l, "ok", flush=True)
