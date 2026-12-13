"""A SOC triage agent: one shared ArmorIQ client serving many analysts, one session per request.

Every request runs as the analyst who asked (client.for_user(email)), so tokens, approvals,
and audit rows name that person, not a shared service account. Reads run for everyone,
isolating a host waits for a human approver, purging logs is always blocked, and when an
operator kills the agent on ArmorIQ every call is refused until it is unkilled.

    python agent.py --as analyst@acme.example "Triage alert ALR-1042" \
                    --as commander@acme.example "Search the logs on ws-0193"
"""

import argparse
import asyncio
import json
import os
import sys

from dotenv import load_dotenv

from armoriq_sdk import (
    ArmorIQClient,
    ArmorIQException,
    IntentReanchorException,
    InvalidTokenException,
    MCPInvocationException,
    PolicyBlockedException,
    PolicyHoldException,
    SessionOptions,
    TokenExpiredException,
)

import mcp_stdio
import planner

load_dotenv()

MCP_NAME = os.environ.get("SOC_DESK_MCP_NAME", "soc-desk")
MAX_ROUNDS = 3  # plan, read what came back, plan the follow up; then stop


def say(line: str) -> None:
    print(f"[agent] {line}", flush=True)


class Killed(Exception):
    """ArmorIQ refused a call because an operator killed this agent."""


class Run:
    """What happened during one request, for the answer at the end."""

    def __init__(self):
        self.done, self.refused = [], []

    def answer(self, stopped: str | None = None) -> str:
        parts = [f"Done: {', '.join(self.done)}." if self.done else "Nothing was done."]
        parts += [f"Refused: {'; '.join(self.refused)}."] if self.refused else []
        return " ".join(parts + ([stopped] if stopped else []))


def enforce(session, user: str, name: str, args: dict, record: Run) -> str | None:
    """Ask ArmorIQ about one call. Returns the delegation id to dispatch with (or "" if none),
    None if the call must not run. Raises Killed or PolicyBlockedException."""
    decision = session.check(name, args)
    delegation_id = ""
    if decision.action == "hold" and decision.delegation_id:
        # Held. The requester cannot approve their own hold: someone above them must.
        say(f"{name} is held for approval ({decision.reason}); waiting for an approver other than {user}")
        timeout = float(os.environ.get("APPROVAL_TIMEOUT_SECONDS", "300"))
        outcome = asyncio.run(session.await_approval(decision.delegation_id, timeout=timeout))
        if outcome != "approved":
            say(f"approval for {name} came back '{outcome}', so it does not run")
            record.refused.append(f"{name} (approval {outcome})")
            return None
        # Approved means "send it again": re-check against the approved request, then run it.
        delegation_id = decision.delegation_id
        decision = session.check(name, args, delegation_id=delegation_id)
    if decision.allowed:
        return delegation_id
    if "agent_killed" in (decision.reason or ""):
        raise Killed(decision.reason)
    raise PolicyBlockedException(
        f"{name} blocked", enforcement_action=decision.action, reason=decision.reason,
        matched_policy=decision.matched_policy,
    )


def triage(client: ArmorIQClient, user: str, goal: str) -> str:
    tools = mcp_stdio.list_tools()
    record = Run()
    calls: list[dict] = []
    seen: list[dict] = []
    tried: list[str] = []  # every step attempted, allowed or not, so no round asks for it twice
    token = None
    scope = client.for_user(user)  # no network call; the session it starts mints and audits as `user`

    with scope.start_session(SessionOptions(default_mcp_name=MCP_NAME, llm=planner.MODEL)) as session:
        try:
            for _ in range(MAX_ROUNDS):
                steps = planner.plan(goal, tools, seen=seen, done=tried)
                if not steps:
                    break
                calls += [{"name": s["action"], "args": s["params"]} for s in steps]
                # First round mints the intent token; a grown plan re-anchors it.
                token = session.start_plan(calls, goal=goal)
                for step in steps:
                    name, args = step["action"], step["params"]
                    tried.append(name)
                    try:
                        delegation_id = enforce(session, user, name, args, record)
                        if delegation_id is None:
                            continue
                        result = session.dispatch(name, args, delegation_id=delegation_id or None)
                    except PolicyBlockedException as e:
                        if "agent_killed" in (e.reason or ""):
                            raise Killed(e.reason) from e  # killed between check and dispatch
                        # A hard no. Never retry it, never look for a way around it.
                        say(f"PolicyBlockedException: {name} was blocked ({e.reason or e})")
                        record.refused.append(f"{name} (blocked by policy)")
                        continue
                    except (PolicyHoldException, MCPInvocationException) as e:
                        say(f"{type(e).__name__}: {name} did not run ({e})")
                        record.refused.append(f"{name} ({type(e).__name__})")
                        continue
                    say(f"{name} -> {json.dumps(result, default=str)}")
                    record.done.append(name)
                    seen.append({"tool": name, "result": result})
        except Killed as e:
            say(f"ArmorIQ refused {name}: {e}. An operator killed this agent, so I stopped.")
            record.refused.append(f"{name} (agent killed)")
            return record.answer("The agent is killed on ArmorIQ; nothing runs until an operator unkills it.")
        except IntentReanchorException as e:
            say(f"IntentReanchorException: ArmorIQ refused the grown plan ({e})")
            return record.answer("The follow-up plan was refused, so I stopped.")
        except TokenExpiredException as e:  # before InvalidTokenException: it is a subclass
            say(f"TokenExpiredException: {e}")
            return record.answer("My intent token expired; ask again.")
        except InvalidTokenException as e:
            # A revoked agent or token lands here too (RevokedTokenError is never raised).
            say(f"InvalidTokenException: {e}")
            return record.answer("ArmorIQ no longer accepts this agent's token (revoked?).")
        finally:
            if token is not None:
                client.complete_plan(token.plan_id)
    return record.answer()


def main() -> None:
    parser = argparse.ArgumentParser(description="SOC triage agent on the ArmorIQ SDK")
    parser.add_argument("--as", dest="requests", nargs=2, action="append", metavar=("EMAIL", "REQUEST"),
                        help="one request, made by EMAIL; repeat for several analysts on the same client")
    args = parser.parse_args()
    requests = args.requests or [(os.environ.get("USER_EMAIL", "analyst@acme.example"), "List the open alerts")]
    for name in ("ARMORIQ_API_KEY", "GEMINI_API_KEY"):
        if not os.environ.get(name):
            print(f"[ERROR] {name} environment variable is required. Copy .env.example to .env and fill it in.")
            sys.exit(1)

    # One client for the whole process. Each request gets its own user scope and session.
    client = ArmorIQClient(api_key=os.environ["ARMORIQ_API_KEY"])
    try:
        for user, goal in requests:
            print(f"Request from {user}: {goal}", flush=True)
            try:
                answer = triage(client, user, goal)
            except ArmorIQException as e:
                say(f"{type(e).__name__}: {e}")
                answer = "ArmorIQ refused this in a way I could not recover from, so nothing more was done."
            print(f"Answer: {answer}", flush=True)
    finally:
        client.close()


if __name__ == "__main__":
    main()
