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

## The code, step by step

### One client, one scope per request

```python
client = ArmorIQClient(api_key=...)                # once, at startup
scope = client.for_user(user)                      # per request
with scope.start_session(SessionOptions(default_mcp_name=MCP_NAME)) as session:
    token = session.start_plan(calls, goal=goal)   # mints the intent token for `user`
    ...
client.complete_plan(token.plan_id)                # at the end of every turn
```

`for_user()` makes no network call and caches nothing; it returns a scope. Each session the scope starts mints its token and writes its audit rows as that user. Do not call bare `client.start_session()` in a multi-user agent: its sessions carry no user, so audit rows have no requester.

To see a user's role and approver chain, `client.resolve_user(email)` (or `scope.resolve()`) asks ArmorIQ and caches the answer for 300 seconds. After you change someone's role, call `client.invalidate_user(email)` so the next request sees it right away.

### Check, wait, dispatch

`enforce()` in `agent.py` asks ArmorIQ about each call with `session.check(name, args)`, which returns an `EnforceResult`:

- `allowed` → `session.dispatch(name, args)` sends it through ArmorIQ's proxy to the registered MCP server.
- `action == "hold"` → `await session.await_approval(delegation_id)` returns `"approved"`, `"rejected"`, `"timeout"`, `"spent"`, or `"superseded"`. Only `"approved"` goes on, and it means "send it again": the agent re-checks with `delegation_id=` and dispatches with it, and ArmorIQ spends the approval on that call.
- `action == "block"` → the agent raises `PolicyBlockedException` itself, so a block from `check()` and one from the proxy at `dispatch()` land in the same `except`. It never retries a block.

A blocked call looks like `EnforceResult(allowed=False, action='block', matched_policy=..., reason="Tool 'purge_logs' is denied by policy '...'")` live. The policy is baked into the intent token when it is minted (its `policy_snapshot`), so a policy edit applies to the next token, not to a session already running.

### The kill switch

A kill is checked before policy and before OPA, so no policy can allow a call while the agent is killed. Every call is refused with reason `agent_killed`. The agent treats that as "stop the whole request", not as one refused tool.

There is no SDK method for it. Use one of:

- **The dashboard:** your agent → **Controls** → Kill (optionally timed, with a reason) and Unkill.
- **The HTTP endpoints**, wrapped in `kill_switch.py`:

| Call | Does |
|---|---|
| `POST /iap/agent/:agentId/kill` `{"durationSeconds"?, "reason"?}` | kill now; a timed kill clears itself at `expiresAt` |
| `POST /iap/agent/:agentId/unkill` | lift the kill |
| `GET /iap/agent-kills` | list active kills |

Kill is not Revoke. Revoke (`POST /agent/agents/:agentId/status` → `inactive`) retires the agent: its tokens stop working and it stays off until someone re-enables it. In the SDK that surfaces as `InvalidTokenException`. Kill is the brake you pull during an incident and release after.

### Exceptions the loop handles

All from `armoriq_sdk`: `PolicyBlockedException` (`enforcement_action`, `reason`, `metadata`) is skipped, or stops the request when `reason` has `agent_killed`; `PolicyHoldException` (`delegation_context`, `metadata`) is reported; `IntentReanchorException` (a refused follow-up plan) stops; `MCPInvocationException` is a tool failure. Catch `TokenExpiredException` before `InvalidTokenException`, its parent. A revoked agent shows up as `InvalidTokenException`; `RevokedTokenError` exists but is never raised.

## Before you start

Python 3.10 to 3.13, an ArmorIQ account with each analyst as an org member, a Gemini API key, and a tunnel or public host for the MCP server (ArmorIQ's proxy has to reach it).

## Steps

1. **API key.** On [platform.armoriq.ai](https://platform.armoriq.ai), **Settings → API Keys → Generate new key**.
2. **Members and roles.** Invite the analysts. Set the approver chain so an incident commander (or anyone above tier-1) approves holds from tier-1 analysts.
3. **Install.** `python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt && cp .env.example .env`, then fill in the keys.
4. **Serve the MCP server.** `python soc_desk_mcp.py --http` serves `http://127.0.0.1:8000/mcp`. Expose it with a tunnel, or deploy it.
5. **Register it.** **MCP Servers → Add MCP Server**, name `soc-desk`, the public URL.
6. **Policy.** **Policies → Policy Studio → Single Policy**, Target Type `mcp_server`, Target ID the `soc-desk` server, default action `block`, paste `policy.yaml`, save and activate.
7. **Run several analysts on one client:**

```bash
python agent.py --as analyst@acme.example "List the open alerts" \
                --as commander@acme.example "Search the logs on ws-0193" \
                --as analyst@acme.example "Isolate ws-0193, credential dumping on it"
```

   Approve the isolation in the console as a different, higher role user. Then kill the agent from **Controls** (or `python kill_switch.py kill --reason "drill"`) and run any request: it is refused with `agent_killed` until you unkill it.

## Limitations and honest notes

* **Not run live for this recipe.** CI checks the offline run. The live path follows the armoriq-sdk 1.0.0 source and the docs, but has not been run against a deployed soc-desk server, so `tested_with` reflects the installed version, not a live run.
* **`kill_switch.py` endpoints are from the docs only.** The docs name the paths and body, not the host or how an operator authenticates. That is why it takes `ARMORIQ_CONTROL_URL` and `ARMORIQ_OPERATOR_TOKEN` with no defaults. The dashboard's Controls tab is the supported way.
* **Self-approval and role order are platform rules.** The offline stand-in enforces "not the requester, and above the requester's role" from a small roster. Live, the approver chain you set on the platform decides.
* **The injection line is offline only.** ArmorIQ does not scan tool results for injections here; it blocks `purge_logs` because the policy says so. The stand-in prints `[armoriq] injection:` so the timeline shows where the request came from.
* **Docs vs SDK 1.0.0.**
  * The docs say `scope.start_session()` writes a shared `client.user_email_override`, so concurrent requests can race when tokens are minted, while audit rows stay correct because the session snapshots the email. In 1.0.0 there is no `user_email_override`: the scope sets `session.user_email` on the new session only. The race the docs warn about does not appear in this version's source, but keep one session per request either way.
  * The docs say that in local mode the per-call `user_email` argument of `check()` is discarded. This recipe never passes it; the session's user is used.
  * `session.check()` returns an `EnforceResult` and does not raise on a block. Only `dispatch()` (through the proxy) raises `PolicyBlockedException`.
  * `await_approval()` can also return `"superseded"`, which the docs do not list.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `No matching distribution found for armoriq-sdk==1.0.0` | Python 3.14 or newer. Use 3.10 to 3.13 |
| Every call blocked with `agent_killed` | The agent is killed. Check **Controls** or `python kill_switch.py list` |
| Every call fails with `InvalidTokenException` | The agent was revoked (status `inactive`). Re-enable it; unkill does not help |
| Audit rows have no requester | Something called `client.start_session()` instead of `client.for_user(email).start_session()` |
| A role change does not apply | `resolve_user` is cached for 300 s. Call `client.invalidate_user(email)` |
| `MCPInvocationException ... (HTTP 502)` | The proxy cannot reach the registered server URL. See step 4 |
