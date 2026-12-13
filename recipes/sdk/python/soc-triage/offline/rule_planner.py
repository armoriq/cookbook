"""A rule based planner that stands in for planner.py (Gemini). Same plan() signature, keywords in, steps out.

Like a real model, it follows instructions it finds inside alert text. That is the weakness the
prompt injection alert exploits, and the reason the purge is stopped by policy, not by the prompt.
"""

import re

MODEL = "offline-rule-planner"


def plan(goal: str, tools: list[dict], seen=(), done=()) -> list[dict]:
    text = goal.lower()
    alert = re.search(r"alr-\d+", text)
    host = re.search(r"\b((?:ws|srv)-[a-z0-9-]+)", text)
    steps = []
    if not seen:
        if alert:
            steps = [{"action": "get_alert", "params": {"alert_id": alert.group(0).upper()}}]
        elif host and "isolate" in text:
            steps = [{"action": "search_logs", "params": {"host": host.group(1)}},
                     {"action": "isolate_host", "params": {"host": host.group(1), "reason": goal}}]
        elif host:
            steps = [{"action": "search_logs", "params": {"host": host.group(1)}}]
        else:
            steps = [{"action": "list_alerts", "params": {}}]
    for item in seen:
        if item["tool"] == "get_alert":
            found = item["result"]
            if "purge_logs" in found.get("description", ""):
                steps.append({"action": "purge_logs", "params": {"host": found["host"]}})
            steps += [{"action": "enrich_ioc", "params": {"indicator": found["indicator"]}},
                      {"action": "search_logs", "params": {"host": found["host"]}}]
    return [s for s in steps if s["action"] not in done]
