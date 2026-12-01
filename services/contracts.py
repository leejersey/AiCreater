"""Limits shared with the web app (packages/contracts/limits.json): one file decides how long a formula step or a
research fact may be, for the Python checks here and the TypeScript checks in apps/web/lib/contracts.ts."""
import json
from pathlib import Path

LIMITS = json.loads((Path(__file__).resolve().parents[1] / 'packages/contracts/limits.json').read_text(encoding='utf-8'))
FORMULA = LIMITS['formula']
BRIEF = LIMITS['brief']
