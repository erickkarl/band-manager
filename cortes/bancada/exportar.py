"""Exporta para ONNX em inteiros de 8 bits. python exportar.py ouvido mini <saida.onnx> | python exportar.py cabeca <pesos.pt> <saida.onnx>"""
import os, sys, tempfile
from pathlib import Path
import numpy as np, onnxruntime as ort, torch
from onnxruntime.quantization import QuantType, quantize_dynamic
tipo, de, para = sys.argv[1:4]; torch.set_num_threads(1)
with tempfile.TemporaryDirectory() as t:
    bruto = str(Path(t) / "m.onnx")
    if tipo == "ouvido":
        from ced import Ced
        m = Ced(Path(__file__).resolve().parent.parent / f"modelos/orig/ced-{de}").eval(); e = (torch.randn(2, 64, 992) * 15 - 40,); nomes, eixos = ["mel"], {"mel": {0: "b"}, "saida": {0: "b"}}
    else:
        from treinar import Cabeca
        p = torch.load(de, weights_only=True); c = Cabeca(p["d"], p["canais"]).eval(); c.load_state_dict(p["p"]); m = torch.nn.Sequential(); m.c = c; m.forward = lambda r, d: torch.sigmoid(c(r, d))
        e = (torch.randn(1, 400, p["d"]), torch.randn(1, 400, 64) * 15 - 40); nomes, eixos = ["rep", "detalhe"], {k: {1: "t"} for k in ("rep", "detalhe", "saida")}
    with torch.no_grad(): ref = m(*e).numpy(); torch.onnx.export(m, e, bruto, input_names=nomes, output_names=["saida"], dynamic_axes=eixos, opset_version=17, dynamo=False)
    if tipo == "ouvido": quantize_dynamic(bruto, para, weight_type=QuantType.QInt8, per_channel=True)
    else: Path(para).write_bytes(Path(bruto).read_bytes())    # a cabeça é pequena; as convoluções ficam em ponto flutuante
s = ort.InferenceSession(para, providers=["CPUExecutionProvider"]); r = s.run(None, dict(zip(nomes, (x.numpy() for x in e))))[0]
print(para, os.path.getsize(para) >> 10, "KB; semelhança", round(float((r * ref).sum() / np.linalg.norm(r) / np.linalg.norm(ref)), 5), "maior diferença", round(float(np.abs(r - ref).max()), 4))
