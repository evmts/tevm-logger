import hashlib
import re
from pathlib import Path

actual = {str(p): hashlib.sha256(p.read_bytes()).hexdigest()
          for p in Path("src").rglob("*") if p.is_file() and not p.name.endswith(".spec.ts")}
rows = re.findall(r"^\| `(src/[^`]+)` \| `([0-9a-f]{64})` \| \[(?:FV|FUZZ|TEST|ARG)\]",
                  Path("SAFETY.md").read_text(), re.M)
if len(rows) != len(actual) or dict(rows) != actual or not actual:
    raise SystemExit("Review shipped source and update SAFETY.md")
print(f"{len(rows)} audited source entries, zero drift")
