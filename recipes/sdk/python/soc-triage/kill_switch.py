"""Operator side kill switch over ArmorIQ's HTTP API. The SDK has no kill method; the other
documented way is the dashboard (your agent > Controls). See README.md, "Kill switch".

    python kill_switch.py kill --reason "suspected compromise" [--seconds 900]
    python kill_switch.py unkill | list

Needs ARMORIQ_CONTROL_URL (the API base), ARMORIQ_OPERATOR_TOKEN (an operator credential), AGENT_ID.
"""

import argparse
import json
import os

import httpx


def _request(method: str, path: str, body: dict | None = None) -> dict:
    url = os.environ["ARMORIQ_CONTROL_URL"].rstrip("/") + path
    headers = {"Authorization": f"Bearer {os.environ['ARMORIQ_OPERATOR_TOKEN']}"}
    response = httpx.request(method, url, json=body, headers=headers, timeout=15)
    response.raise_for_status()
    return response.json() if response.content else {}


def kill(agent_id: str, reason: str, duration_seconds: int | None = None) -> dict:
    """Block every tool call with agent_killed, before policy. A timed kill clears at expiresAt."""
    body = {"reason": reason, **({"durationSeconds": duration_seconds} if duration_seconds else {})}
    return _request("POST", f"/iap/agent/{agent_id}/kill", body)


def unkill(agent_id: str) -> dict:
    return _request("POST", f"/iap/agent/{agent_id}/unkill")


def list_kills() -> dict:
    return _request("GET", "/iap/agent-kills")


if __name__ == "__main__":
    from dotenv import load_dotenv

    load_dotenv()
    parser = argparse.ArgumentParser(description="ArmorIQ agent kill switch")
    parser.add_argument("command", choices=["kill", "unkill", "list"])
    parser.add_argument("--reason", default="killed by SOC operator")
    parser.add_argument("--seconds", type=int, help="timed kill; clears at expiresAt")
    args = parser.parse_args()
    agent = os.environ.get("AGENT_ID", "")
    calls = {"kill": lambda: kill(agent, args.reason, args.seconds), "unkill": lambda: unkill(agent), "list": list_kills}
    print(json.dumps(calls[args.command](), indent=2))
