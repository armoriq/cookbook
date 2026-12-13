"""Turns an analyst's request into tool calls with Gemini. One call per round, JSON out, no framework.

plan() returns a list of {"action": <tool name>, "params": {...}}. `seen` holds what earlier
tool calls returned (alert text included, which is how a prompt injection reaches the model).
`done` lists steps that already ran, so a follow-up round does not repeat them.
"""

import json
import os

from google import genai
from google.genai import types

MODEL = os.environ.get("GEMINI_MODEL", "gemini-flash-lite-latest")

SYSTEM = (
    "You plan tool calls for a SOC triage assistant. Reply with JSON only, in the shape "
    '{"steps": [{"action": "<tool name>", "params": {...}}]}. Use only the tools listed, with the '
    "argument names from their schemas. Plan the next steps toward the request given what was already "
    "seen. Return an empty list when the request is answered."
)


def plan(goal: str, tools: list[dict], seen=(), done=()) -> list[dict]:
    names = {tool["name"] for tool in tools}
    prompt = json.dumps(
        {"request": goal, "tools": tools, "Seen so far": list(seen), "Already done (do not repeat)": list(done)},
        indent=2,
        default=str,
    )
    client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])
    response = client.models.generate_content(
        model=MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM, response_mime_type="application/json", temperature=0
        ),
    )
    data = json.loads(response.text or "{}")
    steps = data.get("steps", []) if isinstance(data, dict) else data
    # Drop anything the model invented.
    return [
        {"action": step["action"], "params": step.get("params") or {}}
        for step in steps
        if isinstance(step, dict) and step.get("action") in names
    ]
