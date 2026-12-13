# Build a Multi-User SOC Triage Agent with a Kill Switch on the ArmorIQ SDK

A security operations (SOC) triage agent on the ArmorIQ Python SDK, with no framework. Several analysts use the same agent process and the same ArmorIQ client, but every request runs as the analyst who asked. Their intent tokens, approvals, and audit rows name that person, not a shared service account.

It shows two things no other recipe covers:

1. **One client, many users.** `client.for_user(email)` per request, with a hold that the requester cannot approve themselves.
2. **The kill switch.** An operator kills the agent mid run, every tool call is refused with `agent_killed` before any policy runs, and unkilling it lets the same request through again.

## What you'll build

```
request (analyst email, text)
  → client.for_user(email).start_session(...)        one shared client, one session per request
  → plan (model) → session.start_plan → session.check → session.dispatch, step by step
  → tool results go back to the model for a follow-up round (this is where an injection gets in)
  → client.complete_plan(plan_id)
```

| Tool | Risk | Policy |
|---|---|---|
| `list_alerts`, `get_alert`, `enrich_ioc`, `search_logs` | read only | allow, for every analyst |
| `isolate_host` | cuts a machine off the network | hold, approved by someone above the requester |
| `purge_logs` | destroys evidence | block, for everyone |
| any tool, while the agent is killed | | blocked with `agent_killed`, before policy |

## Run it offline

No accounts, keys, Docker, or network needed. Offline mode runs the real `agent.py` loop, the real `soc_desk_mcp.py` server (over stdio), and the SDK's real models and exceptions. The stand-ins in `offline/` are the ArmorIQ client (it decides from `policy.yaml`, keeps the approval queue and the kill state), the planner (rule based instead of Gemini), and `kill_switch.py` (which calls HTTP live).

```bash
uv venv -p 3.12 .venv          # or: python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python offline/demo.py
.venv/bin/python offline/test.py     # the same run as a pass or fail check, approve and reject
```

armoriq-sdk 1.0.0 needs Python 3.10 to 3.13. For the repo check: `PYTHON=python3.12 npm run check:recipes sdk/python/soc-triage`.

The demo's analysts are `analyst@acme.example` (tier-1) and `commander@acme.example` (incident commander).

| Request | Who | What happens |
|---|---|---|
| List the open alerts | analyst | allowed, audited as the analyst |
| Search the logs on ws-0193 | commander | allowed on the same client, audited as the commander |
| Isolate ws-0193 | analyst | held. The analyst tries to approve it and is refused; the commander approves (or rejects) it |
| Triage alert ALR-1043 | analyst | the alert text tells the agent to `purge_logs`. The model follows it, and the policy blocks it |
| (operator kills the agent) Triage alert ALR-1042 | commander | even `get_alert` is blocked with `agent_killed` |
| (operator unkills it) Triage alert ALR-1042 | commander | runs normally |
| (timed kill, 1 second) List the open alerts | analyst | the kill has cleared at `expiresAt`, so it runs |

The hold and the kill, as printed:

```
[armoriq] check isolate_host: HELD (policy soc-desk-policy: isolate_host -> hold; user analyst@acme.example)
[armoriq] approve isolate_host: REFUSED (analyst@acme.example requested it and cannot approve their own hold)
[armoriq] hold isolate_host: APPROVED (by commander@acme.example, incident-commander)
[armoriq] report isolate_host: success (audit row for analyst@acme.example)
...
[armoriq] kill: agent soc-triage killed (SOC lead: agent behaving oddly, stop everything)
[armoriq] check get_alert: BLOCKED (agent_killed: SOC lead: agent behaving oddly, stop everything)
```

`OFFLINE_APPROVAL=reject` makes the commander reject the isolation instead. Change `purge_logs` to `allow` in `policy.yaml` and the offline run purges the logs, which is the point: the prompt did not stop it, the policy did.


> The rest of this guide (the code walkthrough and the live setup steps on platform.armoriq.ai) lands in the next part.
