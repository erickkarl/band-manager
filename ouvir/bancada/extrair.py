import tarfile, zipfile
from pathlib import Path
D = Path(__file__).resolve().parent / "dados"
for a, d in (("rwc/RWC-P.zip", "rwc/x"), ("aam/tinyAAM.zip", "aam/x")):
    if not (D / d).exists(): zipfile.ZipFile(D / a).extractall(D / d)
if not (D / "slakh/x").exists(): tarfile.open(D / "slakh/babyslakh.tar.gz").extractall(D / "slakh/x", filter="data")
