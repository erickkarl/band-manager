"""Baixa o gerador de músicas usado só para criar material de teste em português (MIT)."""
import time
from pathlib import Path
from huggingface_hub import hf_hub_download
R, V = "ACE-Music/acestep-v15-xl-turbo-diffusers", "200ba991ae448051e14b0183157e35c2d27c9fb0"
D = Path(__file__).resolve().parent / "dados/acestep"
ARQ = """model_index.json silence_latent.pt condition_encoder/config.json condition_encoder/diffusion_pytorch_model.safetensors text_encoder/config.json text_encoder/model.safetensors tokenizer/added_tokens.json tokenizer/chat_template.jinja tokenizer/merges.txt tokenizer/special_tokens_map.json tokenizer/tokenizer.json tokenizer/tokenizer_config.json tokenizer/vocab.json transformer/config.json transformer/diffusion_pytorch_model.safetensors.index.json transformer/diffusion_pytorch_model-00001-of-00002.safetensors transformer/diffusion_pytorch_model-00002-of-00002.safetensors vae/config.json vae/diffusion_pytorch_model.safetensors scheduler/scheduler_config.json""".split()
for f in ARQ:
    if f.startswith(".") or f.endswith((".mp3", ".wav", ".png")): continue
    for k in range(3):
        try: hf_hub_download(R, f, revision=V, local_dir=D); print(f, flush=True); break
        except Exception as e: print("tentando de novo", f, str(e)[:120], flush=True); time.sleep(30 * (k + 1))
