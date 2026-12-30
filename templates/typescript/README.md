# Build a Template Agent with the ArmorIQ SDK

TODO: two or three sentences on what this agent does, for someone who knows ArmorIQ but has never seen your agent. Credit any work you adapted, with a link.

## What you'll build

TODO: the flow in a few lines, then which tools are allowed, held, and blocked.

| Tool | Policy action | What happens |
|---|---|---|
| `read_record` | allow | Runs immediately |
| `update_record` | hold | Waits for a person to approve |
| `delete_record` | block | Never runs |
| anything else | block (default) | Never runs |

## Run it offline

Offline mode runs the real `src/agent.js` with a local stand-in for ArmorIQ. It needs no keys, no accounts, and no network.

```bash
npm install
npm run demo:offline    # TODO: say what the reader should see
npm run test:offline    # the same run as a pass or fail check
```

The stand-in reads `policy.yaml`, so changing a rule there changes the result. To play the person who says no to a held call:

```bash
OFFLINE_APPROVAL=reject npm run demo:offline
```

## Before you start

TODO: the accounts, keys, and versions needed for the live run (Node 20 or later, an ArmorIQ account and API key, anything else).

## Steps

TODO: numbered steps from creating the policy in the console to running the agent live. Use the console's current page names (for example **Activity** and **Held actions**).

## The policy

TODO: show `policy.yaml` and say how to apply it.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| TODO | TODO |
