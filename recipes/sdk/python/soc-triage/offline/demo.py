"""Scripted offline walkthrough: three analysts share one client, then an operator kills the agent.

    .venv/bin/python offline/demo.py

Set OFFLINE_APPROVAL=reject to have the incident commander reject the held isolation.
Needs no API keys, no Docker, and no network.
"""

import json
import time

import register  # noqa: F401  installs the stand-ins; must come before agent

import agent
import armoriq_standin
import kill_switch
from armoriq_sdk import ArmorIQClient

ANALYST, COMMANDER = "analyst@acme.example", "commander@acme.example"
AGENT_ID = "soc-triage"
client = ArmorIQClient(api_key="offline")  # one client for every analyst and every request


def ask(title, user, goal):
    print(f"\n##### {title}\nRequest from {user}: {goal}", flush=True)
    print(f"Answer: {agent.triage(client, user, goal)}", flush=True)


ask("Allowed: a tier-1 analyst lists alerts", ANALYST, "List the open alerts")
ask("Allowed: the incident commander searches logs", COMMANDER, "Search the logs on ws-0193")

# The analyst tries to approve their own request first; then the commander decides.
armoriq_standin.approvers(ANALYST, COMMANDER)
ask("Held: isolate a host, approved by someone else", ANALYST, "Isolate ws-0193, credential dumping on it")

ask("Blocked: an alert tells the agent to purge logs", ANALYST, "Triage alert ALR-1043")

print("\n##### Kill switch: an operator kills the agent mid-run", flush=True)
kill_switch.kill(AGENT_ID, "SOC lead: agent behaving oddly, stop everything")
print(f"active kills: {json.dumps(kill_switch.list_kills())}", flush=True)
ask("Killed: every call is blocked, even reads", COMMANDER, "Triage alert ALR-1042")
kill_switch.unkill(AGENT_ID)
ask("Unkilled: the same request runs again", COMMANDER, "Triage alert ALR-1042")

print("\n##### Timed kill: clears itself at expiresAt", flush=True)
kill_switch.kill(AGENT_ID, "maintenance window", duration_seconds=1)
time.sleep(1.2)
ask("Timed kill expired: reads run again", ANALYST, "List the open alerts")

client.close()
print("\nDone.", flush=True)
