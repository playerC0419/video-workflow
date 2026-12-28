"""Generate the offline web editor schema using only the shipped node definitions."""
from pathlib import Path
import json
import sys

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"studio"))
from spec import TYPES, PORTS, GROUPS, templates
target=ROOT/"docs/web/spec.js"
schema=dict(spec=TYPES,ports=PORTS,groups=GROUPS,templates=templates())
data="// Generated from studio/spec.py using python tools/schema.py\nexport default "+json.dumps(schema,ensure_ascii=False,indent=2)+"\n"
if "--check" in sys.argv:
    if not target.exists() or data!=target.read_text(encoding="utf-8"):sys.exit("Run python tools/schema.py")
else:
    target.write_text(data,encoding="utf-8",newline="\n")
