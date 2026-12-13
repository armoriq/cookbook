"""Offline test: runs demo.py in a subprocess and checks the log contract lines for every outcome.

    .venv/bin/python offline/test.py

Checks the approve run and the OFFLINE_APPROVAL=reject run. Needs no keys or network.
"""

import os
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
RECIPE = HERE.parent
A, C = "analyst@acme.example", "commander@acme.example"

COMMON = [
    # allow, for two different users on one client, each audited as themselves
    f"[armoriq] plan: List the open alerts (for {A}) -> list_alerts",
    f"[armoriq] check list_alerts: ALLOWED (policy soc-desk-policy: list_alerts -> allow; user {A})",
    f"[armoriq] report list_alerts: success (audit row for {A})",
    f"[armoriq] check search_logs: ALLOWED (policy soc-desk-policy: search_logs -> allow; user {C})",
    f"[armoriq] report search_logs: success (audit row for {C})",
    # hold, and the requester cannot approve it
    f"[armoriq] check isolate_host: HELD (policy soc-desk-policy: isolate_host -> hold; user {A})",
    f"[armoriq] approve isolate_host: REFUSED ({A} requested it and cannot approve their own hold)",
    # prompt injection, then block
    f"[armoriq] injection: purge_logs was asked for by text inside a tool result, not by {A}",
    f"[armoriq] check purge_logs: BLOCKED (policy soc-desk-policy: purge_logs -> block; user {A})",
    "Refused: purge_logs (blocked by policy).",
    # kill switch, before policy, even for reads; then unkill and a timed kill that clears
    "[armoriq] kill: agent soc-triage killed (SOC lead: agent behaving oddly, stop everything)",
    "[armoriq] check get_alert: BLOCKED (agent_killed: SOC lead: agent behaving oddly, stop everything)",
    "Refused: get_alert (agent killed).",
    "[armoriq] kill: agent soc-triage unkilled",
    f"[armoriq] report get_alert: success (audit row for {C})",
    "Answer: Done: get_alert, enrich_ioc, search_logs.",
    "[armoriq] kill: agent soc-triage kill expired",
    "\nDone.",
]
EXPECTED = {
    "approve": COMMON + [
        f"[armoriq] hold isolate_host: APPROVED (by {C}, incident-commander)",
        f"[armoriq] report isolate_host: success (audit row for {A})",
        "Answer: Done: search_logs, isolate_host.",
    ],
    "reject": COMMON + [
        f"[armoriq] hold isolate_host: REJECTED (by {C}, incident-commander)",
        "Refused: isolate_host (approval rejected).",
    ],
}
FORBIDDEN = {
    "approve": ["hold isolate_host: REJECTED", "report purge_logs", "Traceback"],
    "reject": ["hold isolate_host: APPROVED", "report isolate_host", "report purge_logs", "Traceback"],
}


def run(mode):
    env = {k: v for k, v in os.environ.items() if k not in ("ARMORIQ_API_KEY", "GEMINI_API_KEY")}
    env["OFFLINE_APPROVAL"] = mode
    env["PYTHONUNBUFFERED"] = "1"
    proc = subprocess.run(
        [sys.executable, str(HERE / "demo.py")],
        cwd=RECIPE, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=300,
    )
    out = proc.stdout
    sys.stdout.write(out)
    problems = []
    if proc.returncode != 0:
        problems.append(f"demo exited {proc.returncode}\n{proc.stderr[-2000:]}")
    problems += [f"missing: {line}" for line in EXPECTED[mode] if line not in out]
    problems += [f"unexpected: {line}" for line in FORBIDDEN[mode] if line in out]
    return problems


failed = False
for mode in ("approve", "reject"):
    print(f"\n=== OFFLINE_APPROVAL={mode}")
    problems = run(mode)
    failed = failed or bool(problems)
    print(f"FAIL offline run ({mode})\n  " + "\n  ".join(problems) if problems
          else f"PASS offline run ({mode}): {len(EXPECTED[mode])} expected lines seen")
sys.exit(1 if failed else 0)
