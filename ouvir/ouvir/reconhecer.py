"""Reconhecedores de fala: Whisper (transformers na placa, CTranslate2 em 8 bits no processador) e Qwen3-ASR (transformers).

Cada um recebe pedaços mono de até 30 s a 16 kHz e devolve texto e medidas de confiança por pedaço."""
from __future__ import annotations

import zlib

import numpy as np
import torch

from . import modelos
from .separar import aparelho, nucleos

SR = 16000
IDIOMAS = ("pt", "en", "es")          # candidatos da detecção automática
NOMES = {"pt": "Portuguese", "en": "English", "es": "Spanish"}


def compressao(texto: str) -> float:
    b = texto.encode("utf8")
    return len(b) / len(zlib.compress(b)) if b else 0.0


class Whisper:
    def __init__(self, nome: str = "whisper", lote: int = 8, feixes: int = 1):
        from transformers import WhisperForConditionalGeneration, WhisperProcessor

        self.dev, self.lote, self.feixes = aparelho(), lote, feixes
        self.tipo = torch.float16 if self.dev == "cuda" else torch.float32
        p = modelos.pasta(nome)
        self.proc = WhisperProcessor.from_pretrained(p)
        self.m = WhisperForConditionalGeneration.from_pretrained(p, dtype=self.tipo, attn_implementation="sdpa").to(self.dev).eval()
        tok = self.proc.tokenizer
        self.id = lambda s: tok.convert_tokens_to_ids(s)
        self.sot = self.id("<|startoftranscript|>")
        self.nsp = self.id("<|nospeech|>")
        if self.nsp in (None, tok.unk_token_id):
            self.nsp = self.id("<|nocaptions|>")
        self.ts0 = self.id("<|notimestamps|>") + 1
        self.eot = tok.eos_token_id

    def _entrada(self, pedacos):
        f = self.proc.feature_extractor(pedacos, sampling_rate=SR, return_tensors="pt", device=self.dev)
        return f.input_features.to(self.dev, self.tipo)

    @torch.inference_mode()
    def idiomas(self, pedacos) -> np.ndarray:
        """[pedaços, IDIOMAS] em log-probabilidade."""
        ids = [self.id(f"<|{i}|>") for i in IDIOMAS]
        sai = []
        for i in range(0, len(pedacos), self.lote):
            f = self._entrada(pedacos[i:i + self.lote])
            d = torch.full((len(f), 1), self.sot, device=self.dev)
            sai.append(self.m(input_features=f, decoder_input_ids=d).logits[:, 0].float()[:, ids].log_softmax(-1).cpu())
        return torch.cat(sai).numpy() if sai else np.zeros((0, len(IDIOMAS)))

    @torch.inference_mode()
    def __call__(self, pedacos, idiomas, aoAndar=None) -> list[dict]:
        sai = []
        for i in range(0, len(pedacos), self.lote):
            grupo, ling = pedacos[i:i + self.lote], list(idiomas[i:i + self.lote])
            f = self._entrada(grupo)
            enc = self.m.model.encoder(f)
            seq = self.m.generate(input_features=f, encoder_outputs=enc, language=ling, task="transcribe",
                                  return_timestamps=True, num_beams=self.feixes, do_sample=False,
                                  condition_on_prev_tokens=False, max_new_tokens=440)
            if seq.shape[0] and seq[0, 0] != self.sot:      # o generate pode devolver só o texto novo
                pre = torch.tensor([[self.sot, self.id(f"<|{l}|>"), self.id("<|transcribe|>")] for l in ling], device=self.dev)
                seq = torch.cat([pre, seq], 1)
            seq = seq[:, :448]
            logits = self.m(encoder_outputs=enc, decoder_input_ids=seq).logits
            for k, ped in enumerate(grupo):
                lp = logits[k].float().log_softmax(-1)
                s = seq[k]
                sem_voz = float(lp[0, self.nsp].exp())
                g = [(j, int(s[j])) for j in range(3, len(s)) if int(s[j]) < self.eot]
                notas = [float(lp[j - 1, t]) for j, t in g]
                texto = self.proc.tokenizer.decode([t for _, t in g], skip_special_tokens=True).strip()
                sai.append(dict(text=texto, language=ling[k], logprob=float(np.mean(notas)) if notas else -9.0,
                                sem_voz=sem_voz, compressao=compressao(texto), linhas=self._linhas(s[3:].tolist(), len(ped) / SR)))
            if aoAndar:
                aoAndar(min(1.0, (i + len(grupo)) / len(pedacos)))
        return sai

    def _linhas(self, toks, dur):
        linhas, ini, atual, t = [], 0.0, [], 0.0
        for k in toks:
            if k >= self.ts0:
                t = min(dur, (k - self.ts0) * .02)
                if atual:
                    linhas.append((ini, t, self.proc.tokenizer.decode(atual).strip()))
                    atual = []
                ini = t
            elif k < self.eot:
                atual.append(k)
        if atual:
            linhas.append((ini, dur, self.proc.tokenizer.decode(atual).strip()))
        return [l for l in linhas if l[2]]


class WhisperLeve:
    """Whisper large-v3 em 8 bits pelo CTranslate2: cerca de 5 s por pedaço de 28 s em 4 núcleos, 3 GB de memória."""

    def __init__(self, nome: str = "whisper-int8"):
        from faster_whisper import WhisperModel

        self.m = WhisperModel(str(modelos.pasta(nome)), device="cpu", compute_type="int8", cpu_threads=nucleos(), local_files_only=True)

    def idiomas(self, pedacos) -> np.ndarray:
        """[pedaços, IDIOMAS] em log-probabilidade."""
        r = []
        for p in pedacos:
            d = dict(self.m.detect_language(p)[2])
            r.append(np.log([d.get(i, 0) + 1e-6 for i in IDIOMAS]))
        return np.array(r).reshape(-1, len(IDIOMAS))

    def __call__(self, pedacos, idiomas, aoAndar=None) -> list[dict]:
        sai = []
        for i, (p, l) in enumerate(zip(pedacos, idiomas)):
            # sem segunda tentativa com temperatura: ela troca silêncio e barulho por frases sorteadas
            g = list(self.m.transcribe(p, language=l, beam_size=1, temperature=0.0, condition_on_previous_text=False, vad_filter=False,
                                       max_new_tokens=220, no_speech_threshold=None, log_prob_threshold=None, compression_ratio_threshold=None)[0])
            texto = " ".join(z.text.strip() for z in g).strip()
            sai.append(dict(text=texto, language=l, logprob=float(np.mean([z.avg_logprob for z in g])) if g else -9.0,
                            sem_voz=float(g[0].no_speech_prob) if g else 1.0, compressao=compressao(texto),
                            linhas=[(z.start, z.end, z.text.strip()) for z in g]))
            if aoAndar:
                aoAndar((i + 1) / len(pedacos))
        return sai


class SemLaco:
    """Para o Qwen quando ele prende numa repetição: sem isto um pedaço difícil leva 40 s em vez de 5."""

    def __init__(self, entrada: int):
        self.entrada = entrada

    def __call__(self, ids, scores, **k):
        def preso(v):
            return any(len(v) >= 5 * p and v[-5 * p:] == v[-p:] * 5 for p in range(1, 13) if p * 5 >= 15)

        return torch.tensor([preso(v[self.entrada:].tolist()) for v in ids], device=ids.device)


class Qwen:
    def __init__(self, lote: int = 8):
        from transformers import AutoProcessor, Qwen3ASRForConditionalGeneration

        self.dev, self.lote = aparelho(), lote
        self.tipo = torch.bfloat16                    # no processador também: em 32 bits seriam 8 GB
        if self.dev == "cpu":
            torch.set_num_threads(nucleos())
        p = modelos.pasta("qwen")
        self.proc = AutoProcessor.from_pretrained(p)
        self.m = Qwen3ASRForConditionalGeneration.from_pretrained(p, dtype=self.tipo, attn_implementation="sdpa").to(self.dev).eval()

    @torch.inference_mode()
    def __call__(self, pedacos, idiomas=None, aoAndar=None) -> list[dict]:
        sai = []
        for i in range(0, len(pedacos), self.lote):
            grupo = [np.pad(p, (0, max(0, SR - len(p)))) for p in pedacos[i:i + self.lote]]
            ling = [NOMES.get(l, None) for l in idiomas[i:i + self.lote]] if idiomas is not None else None
            e = self.proc.apply_transcription_request(audio=grupo, language=ling).to(self.dev, self.tipo)
            from transformers import StoppingCriteriaList

            n = e["input_ids"].shape[1]
            teto = min(400, 30 + round(8 * max(len(p) for p in grupo) / SR))      # ninguém canta mais de 8 pedaços de palavra por segundo
            r = self.m.generate(**e, max_new_tokens=teto, do_sample=False, return_dict_in_generate=True, output_logits=True,
                                stopping_criteria=StoppingCriteriaList([SemLaco(n)]))
            novo = r.sequences[:, n:]
            textos = self.proc.decode(novo, return_format="parsed")
            lp = torch.stack([l.float().log_softmax(-1).gather(1, novo[:, j:j + 1])[:, 0] for j, l in enumerate(r.logits)], 1)
            especiais = set(self.proc.tokenizer.all_special_ids)
            for k, t in enumerate(textos):
                bons = [float(lp[k, j]) for j, tk in enumerate(novo[k].tolist()) if tk not in especiais]
                nome = {v: c for c, v in NOMES.items()}.get(t["language"], t["language"])
                sai.append(dict(text=t["transcription"], language=(ling and idiomas[i + k]) or nome,
                                logprob=float(np.mean(bons)) if bons else -9.0, compressao=compressao(t["transcription"])))
            if aoAndar:
                aoAndar(min(1.0, (i + len(grupo)) / len(pedacos)))
        return sai
