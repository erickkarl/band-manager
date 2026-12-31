"""Gera rock cantado em português (letras originais) e instrumentais puros com o ACE-Step 1.5 XL turbo.
Uso: uv run --no-sync --with "diffusers>=0.38" python bancada/gerar_pt.py"""
import sys, time
from pathlib import Path
import torch, soundfile as sf
A = Path(__file__).resolve().parent; sys.path.insert(0, str(A / "letras"))
from pt import ESTILOS, LETRAS
from diffusers import AceStepPipeline
p = AceStepPipeline.from_pretrained(A / "dados/acestep", torch_dtype=torch.bfloat16); p.enable_model_cpu_offload()
def faz(dest, estilo, letra, dur, sem, bpm=None):
    if dest.exists(): return
    dest.parent.mkdir(parents=True, exist_ok=True); t = time.time()
    a = p(prompt=estilo, lyrics=letra, audio_duration=dur, vocal_language="pt", num_inference_steps=8, guidance_scale=1.0, bpm=bpm,
          generator=torch.Generator("cuda").manual_seed(sem)).audios[0]
    a = a.float().cpu().numpy(); sf.write(dest, a.T, p.vae.config.sampling_rate); print(dest.name, a.shape, round(time.time() - t, 1), "s", flush=True)
for i, (n, l) in enumerate(LETRAS.items()):
    faz(A / f"dados/pt/{n}.flac", ESTILOS[i % len(ESTILOS)], l, 95.0, 100 + i)
for i, e in enumerate(ESTILOS[:8]):
    e = ", ".join(x for x in e.split(", ") if "voz" not in x)
    faz(A / f"dados/instr/gerado{i}.flac", e + ", instrumental, sem voz", "[Instrumental]", 90.0, 500 + i)
