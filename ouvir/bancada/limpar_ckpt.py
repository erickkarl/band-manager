"""Regrava checkpoints só com tensores, sem executar classes de fora do torch. Uso: python -I bancada/limpar_ckpt.py a.ckpt ..."""
import collections, pickle, sys, types, torch
class Vazio(dict):
    def __init__(self, *a, **k): super().__init__()
    def __setstate__(self, s): pass
    def __reduce_ex__(self, p): return (dict, ())
class Leitor(pickle.Unpickler):
    def find_class(self, m, n):
        if (m, n) in {("collections", "OrderedDict"), ("torch._utils", "_rebuild_tensor_v2"), ("torch._utils", "_rebuild_parameter")} or (m == "torch" and (n.endswith("Storage") or n in ("float32", "int64", "Size"))):
            return super().find_class(m, n)
        print("  ignorado:", m, n); return type("Vazio_" + n, (Vazio,), {})
pk = types.ModuleType("leitor"); pk.Unpickler = Leitor; pk.load = lambda f, **k: Leitor(f, **k).load()
for a in sys.argv[1:]:
    d = torch.load(a, map_location="cpu", pickle_module=pk, weights_only=False)
    sd = {k: v for k, v in d["state_dict"].items() if isinstance(v, torch.Tensor)}
    hp = {k: v for k, v in d.items() if k in ("epoch", "global_step") and isinstance(v, int)}
    torch.save(dict(state_dict=sd, **hp), a); torch.load(a, weights_only=True); print(a, len(sd), hp)
