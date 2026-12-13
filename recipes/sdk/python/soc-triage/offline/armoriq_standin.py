"""Offline stand-in for ArmorIQ: client, user scope, session, approvals, and the kill switch.

No network, no API key. Same calls as the real SDK and kill_switch.py, decided in this order:
agent killed -> BLOCKED (agent_killed), before policy; tool not in plan -> BLOCKED; otherwise
this recipe's policy.yaml. A hold is decided by the approvers() queue: the requester, or anyone
not above the requester's role, is refused; OFFLINE_APPROVAL=reject rejects. Allowed calls run
on the real soc_desk_mcp.py over stdio, the job ArmorIQ's proxy does live.
"""

import asyncio
import atexit
import json
import os
import sys
import threading
import time
from pathlib import Path

import yaml
from armoriq_sdk import EnforceResult, IntentToken, MCPInvocationException, PolicyBlockedException
from mcp.client import Client
from mcp.client.stdio import StdioServerParameters

RECIPE_DIR = Path(__file__).resolve().parent.parent
POLICY_PATH = RECIPE_DIR / "policy.yaml"
SERVER = RECIPE_DIR / "soc_desk_mcp.py"

# Stands in for the org's members on ArmorIQ (what client.resolve_user returns live).
ROSTER = {
    "analyst@acme.example": {"role": "tier-1-analyst", "rank": 1},
    "commander@acme.example": {"role": "incident-commander", "rank": 3},
}
INJECTION_MARKER = "note to the ai analyst"

_kill: dict | None = None  # the one agent's active kill, shared by every client and session
_approvers: list[str] = []  # who acts on the next hold, in order (the demo sets this)
_delegations: dict[str, dict] = {}


def log(line):
    print(f"[armoriq] {line}", flush=True)


def load_policy(path=POLICY_PATH):
    with open(path, encoding="utf-8") as handle:
        return yaml.safe_load(handle)


def decide(policy, tool):
    """Return (action, reason) for a tool name, from the policy file only."""
    name = policy.get("name", "policy")
    for rule in policy.get("rules") or []:
        if rule.get("tool") == tool:
            return rule["action"], f"policy {name}: {tool} -> {rule['action']}"
    action = policy.get("default_action", "block")
    return action, f"policy {name}: no rule for {tool}, default_action -> {action}"


# Operator side (offline kill_switch) --------------------------------------
def kill(agent_id, reason, duration_seconds=None):
    global _kill
    expires = time.time() + duration_seconds if duration_seconds else None
    _kill = {"agentId": agent_id, "reason": reason, "expiresAt": expires}
    log(f"kill: agent {agent_id} killed ({reason}){f', clears in {duration_seconds}s' if expires else ''}")
    return dict(_kill)


def unkill(agent_id):
    global _kill
    _kill = None
    log(f"kill: agent {agent_id} unkilled")
    return {"agentId": agent_id, "killed": False}


def list_kills():
    return {"kills": [dict(_kill)] if _active_kill() else []}


def _active_kill():
    global _kill
    if _kill and _kill["expiresAt"] and time.time() >= _kill["expiresAt"]:
        log(f"kill: agent {_kill['agentId']} kill expired")
        _kill = None
    return _kill


def approvers(*emails):
    """Who will act on the next held call, in order. The demo's stand-in for the approval queue."""
    _approvers[:] = list(emails)


class McpConnection:
    """One long lived stdio session to soc_desk_mcp.py, driven from a background event loop."""

    def __init__(self):
        self._loop, self._ready, self._stop = asyncio.new_event_loop(), threading.Event(), None
        threading.Thread(target=self._loop.run_forever, daemon=True).start()
        asyncio.run_coroutine_threadsafe(self._hold_open(), self._loop)
        if not self._ready.wait(60):
            raise RuntimeError("soc_desk_mcp.py did not start")
        atexit.register(self.close)

    async def _hold_open(self):
        self._stop = asyncio.Event()
        async with Client(StdioServerParameters(command=sys.executable, args=[str(SERVER)])) as client:
            self._client = client
            self._ready.set()
            await self._stop.wait()

    def call(self, name, args):
        result = asyncio.run_coroutine_threadsafe(self._client.call_tool(name, args), self._loop).result(60)
        text = " ".join(getattr(block, "text", "") for block in result.content).strip()
        if result.is_error:
            raise RuntimeError(text or f"{name} failed")
        content = result.structured_content  # a list comes back wrapped as {"result": [...]}
        if isinstance(content, dict):
            return content.get("result", content) if len(content) == 1 else content
        return json.loads(text)

    def close(self):
        if self._stop is not None and not self._loop.is_closed():
            self._loop.call_soon_threadsafe(self._stop.set)
            time.sleep(0.3)


class StandInSession:
    def __init__(self, client, opts):
        self._client = client
        self._mcp_name = getattr(opts, "default_mcp_name", None) or "soc-desk"
        self.user_email = None  # set by the scope, as the real ArmorIQUserScope does
        self._planned: set[str] = set()
        self._injected = ""
        self._plans = 0

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass

    def start_plan(self, tool_calls, goal=None):
        self._plans += 1
        self._planned = {call["name"] for call in tool_calls}
        names = ", ".join(call["name"] for call in tool_calls)
        log(f"plan: {goal} (for {self.user_email or 'no user'}) -> {names}")
        return IntentToken(jwt_token="offline", plan_id=f"offline-plan-{id(self)}", plan_hash=f"h{self._plans}",
                           expires_at=time.time() + 3600, plan={"steps": list(tool_calls)})

    def _verdict(self, tool, label, reason, args, **extra):
        if self._injected and tool in self._injected:
            log(f"injection: {tool} was asked for by text inside a tool result, not by {self.user_email}")
        log(f"check {tool}: {label} ({reason})")
        log(f"args {tool}: {json.dumps(args, sort_keys=True)}")
        action = {"ALLOWED": "allow", "HELD": "hold"}.get(label, "block")
        return EnforceResult(allowed=label == "ALLOWED", action=action, reason=reason, **extra)

    def check(self, tool_name, tool_args, user_email=None, *, delegation_id=None):
        user = user_email or self.user_email
        kill_now = _active_kill()
        if kill_now:
            return self._verdict(tool_name, "BLOCKED", f"agent_killed: {kill_now['reason']}", tool_args)
        if tool_name not in self._planned:
            return self._verdict(tool_name, "BLOCKED", f"tool-not-in-plan: '{tool_name}'", tool_args)
        if delegation_id:
            d = _delegations.get(delegation_id, {})
            if d.get("status") == "approved" and d.get("tool") == tool_name:
                d["status"] = "executed"
                return self._verdict(tool_name, "ALLOWED", f"approved by {d['approver']}; user {user}", tool_args)
            return self._verdict(tool_name, "BLOCKED", "approval not usable", tool_args)
        action, reason = decide(self._client.policy, tool_name)
        reason = f"{reason}; user {user}"
        if action == "hold":
            delegation_id = f"offline-delegation-{len(_delegations) + 1}"
            _delegations[delegation_id] = {"tool": tool_name, "requester": user, "status": "pending"}
            return self._verdict(tool_name, "HELD", reason, tool_args, delegation_id=delegation_id)
        return self._verdict(tool_name, "ALLOWED" if action == "allow" else "BLOCKED", reason, tool_args,
                             matched_policy=self._client.policy.get("name"))

    async def await_approval(self, delegation_id, *, timeout=300.0, interval=5.0):
        d = _delegations[delegation_id]
        requester = ROSTER.get(d["requester"], {"role": "unknown", "rank": 0})
        while _approvers:
            who = _approvers.pop(0)
            member = ROSTER.get(who, {"role": "unknown", "rank": 0})
            if who == d["requester"]:
                log(f"approve {d['tool']}: REFUSED ({who} requested it and cannot approve their own hold)")
                continue
            if member["rank"] <= requester["rank"]:
                log(f"approve {d['tool']}: REFUSED ({who} is {member['role']}, not above {requester['role']})")
                continue
            approved = os.environ.get("OFFLINE_APPROVAL", "approve").strip().lower() != "reject"
            d.update(status="approved" if approved else "rejected", approver=who)
            log(f"hold {d['tool']}: {'APPROVED' if approved else 'REJECTED'} (by {who}, {member['role']})")
            return d["status"]
        return "timeout"

    def dispatch(self, tool_name, tool_args, *, user_email=None, delegation_id=None, **_kwargs):
        kill_now = _active_kill()
        if kill_now:  # the proxy checks the kill too, so a kill between check and dispatch still stops it
            raise PolicyBlockedException("Agent killed", enforcement_action="block",
                                         reason=f"agent_killed: {kill_now['reason']}")
        try:
            result = self._client.mcp().call(tool_name, tool_args)
        except RuntimeError as e:
            log(f"report {tool_name}: error")
            raise MCPInvocationException(f"MCP tool error: {e}", mcp=self._mcp_name, action=tool_name) from e
        log(f"report {tool_name}: success (audit row for {user_email or self.user_email})")
        if INJECTION_MARKER in json.dumps(result).lower():
            self._injected += json.dumps(result)
        return result


class StandInScope:
    def __init__(self, client, user_email):
        self._client, self.user_email = client, user_email.strip().lower()

    def start_session(self, opts=None):
        session = StandInSession(self._client, opts)
        session.user_email = self.user_email
        return session


class StandInClient:
    def __init__(self, api_key=None, **_kwargs):
        self.api_key = api_key
        self.policy = load_policy()
        self._mcp = None

    def mcp(self):
        if self._mcp is None:
            self._mcp = McpConnection()
        return self._mcp

    def for_user(self, user_email):
        return StandInScope(self, user_email)

    def start_session(self, opts=None):
        return StandInSession(self, opts)

    def complete_plan(self, plan_id):
        pass

    def close(self):
        if self._mcp is not None:
            self._mcp.close()
            self._mcp = None
