"""CED (Xiaomi/mispeech, Apache-2.0) só até as representações por instante: um vetor a cada 0,16 s."""
import json, torch, torchaudio, torch.nn.functional as F
from pathlib import Path
from safetensors.torch import load_file
from torch import nn
class At(nn.Module):
    def __init__(s, d, h): super().__init__(); s.h = h; s.qkv = nn.Linear(d, 3 * d); s.proj = nn.Linear(d, d)
    def forward(s, x):
        B, N, C = x.shape; q, k, v = s.qkv(x).reshape(B, N, 3, s.h, C // s.h).permute(2, 0, 3, 1, 4).unbind(0)
        return s.proj(F.scaled_dot_product_attention(q, k, v).transpose(1, 2).reshape(B, N, C))
class Mlp(nn.Module):
    def __init__(s, d, m): super().__init__(); s.fc1 = nn.Linear(d, m); s.fc2 = nn.Linear(m, d)
    def forward(s, x): return s.fc2(F.gelu(s.fc1(x)))
class Bloco(nn.Module):
    def __init__(s, d, h, m): super().__init__(); s.norm1 = nn.LayerNorm(d, 1e-6); s.attn = At(d, h); s.norm2 = nn.LayerNorm(d, 1e-6); s.mlp = Mlp(d, m)
    def forward(s, x): x = x + s.attn(s.norm1(x)); return x + s.mlp(s.norm2(x))
class Ced(nn.Module):
    def __init__(s, pasta):
        super().__init__(); c = json.load(open(Path(pasta) / "config.json")); d = c["embed_dim"]; s.d = d
        p = load_file(Path(pasta) / "model.safetensors"); w = {k.removeprefix("encoder."): v for k, v in p.items() if k.startswith("encoder.")}
        s.init_bn = nn.BatchNorm1d(64); s.patch_embed = nn.Module(); s.patch_embed.proj = nn.Conv2d(1, d, 16, 16)
        s.time_pos_embed = nn.Parameter(w["time_pos_embed"]); s.freq_pos_embed = nn.Parameter(w["freq_pos_embed"])
        s.blocks = nn.ModuleList([Bloco(d, c["num_heads"], int(d * c["mlp_ratio"])) for _ in range(c["depth"])]); s.norm = nn.LayerNorm(d, 1e-6)
        s.load_state_dict(w); s.saida = nn.Sequential(nn.LayerNorm(d), nn.Linear(d, 527))
        s.saida.load_state_dict({k.removeprefix("outputlayer."): v for k, v in p.items() if k.startswith("outputlayer.")})
        s.rot = c["id2label"]; s.mel = torchaudio.transforms.MelSpectrogram(16000, 512, 512, 160, f_min=0, f_max=None, n_mels=64)
    def melspec(s, x):
        m = 10 * torch.log10(s.mel(x).clamp_min(1e-10)); return torch.maximum(m, m.amax((-1, -2), keepdim=True) - 120)
    def forward(s, m):
        """mel em dB [B,64,T] (T múltiplo de 16, até 1008) -> [B, T/16, d]"""
        x = s.patch_embed.proj(s.init_bn(m)[:, None]); t = x.shape[-1]
        x = (x + s.time_pos_embed[..., :t] + s.freq_pos_embed).flatten(2).transpose(1, 2)
        for b in s.blocks: x = b(x)
        return s.norm(x).reshape(x.shape[0], 4, t, s.d).mean(1)
