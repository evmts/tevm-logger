"""Run from the repository root. Each model requires a witness and no counterexample."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser()
parser.add_argument("--check", action="store_true", help="only check model source pins")
args = parser.parse_args()
root = Path("verify/smt")
paths = ["src/createLogger.js", "src/LogOptions.ts", "pnpm-lock.yaml"]
pins = {path: hashlib.sha256(Path(path).read_bytes()).hexdigest() for path in paths}
if pins != json.loads((root / "model_pins.json").read_text()):
    raise SystemExit("wrapper, level declaration or resolved serializer dependency drift")
print(f"{len(pins)} matching pins")
if not args.check:
    proofs = {path.stem: path for path in (root / "proofs").glob("*.smt2")}
    if set(proofs) != {"threshold", "redaction", "formatter"}:
        raise SystemExit("unexpected model inventory")
    for name, path in sorted(proofs.items()):
        result = subprocess.run(["z3", "-smt2", path], check=True, capture_output=True,
                                text=True, timeout=30)
        if result.stderr or result.stdout.splitlines() != ["sat", "unsat"]:
            raise SystemExit(f"{name}: {result.stdout} {result.stderr}")
        print(f"{name}: witness and proof passed")
