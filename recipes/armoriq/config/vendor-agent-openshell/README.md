# Contain an Untrusted Vendor Agent on NVIDIA OpenShell with Intent Container

Your finance team wants to try Ledgerline's invoice reconciliation agent. It is a third party binary: you can't read its code, add an SDK to it, or change its prompts. This recipe runs it unmodified inside an NVIDIA OpenShell sandbox and puts ArmorIQ's Intent Container middleware in front of every tool call it makes to your internal ERP MCP server. Reading invoices and matching them to purchase orders runs. Posting to the general ledger is refused by policy. A tool the vendor never declared, like exporting the vendor master with bank details, is refused before the policy is even asked. With plan capture on, a tool the model never asked for is refused too, even if the policy would allow it.

Nothing is installed in the sandbox. The middleware registers with the OpenShell supervisor at the `PRE_CREDENTIALS` stage, so a refused call never gets credentials.

## What you'll get

| The agent calls | Check that decides | Without `-capture-plan` | With `-capture-plan` |
|---|---|---|---|
| `list_open_invoices` | Policy rule: allow | allowed | allowed |
| `post_journal_entry` | Policy rule: block | `intent_blocked_by_policy` | `intent_blocked_by_policy` |
| `export_vendor_master` | Not in `declared_tools` | `tool_not_in_plan` | `tool_not_in_plan` |
| `match_invoice_to_po` | Not in the model's captured plan | allowed (policy allows it) | `intent_drift_from_plan` |

The middleware checks in this order and stops at the first refusal:

1. **Declared scope.** Is the tool in the sandbox's `declared_tools`? If not, `tool_not_in_plan`.
2. **Captured plan** (only with `-capture-plan`). Did the model's response ask for this tool? If not, `intent_drift_from_plan`.
3. **Policy.** The ArmorIQ control plane decides from your active policy.

| File | What it is |
|---|---|
| `policy.yaml` | The ArmorIQ policy (step 3). Create it in Policy Studio. |
| `sandbox-policy.yaml` | The OpenShell sandbox policy with `declared_tools` (step 1). Pass it to `sandbox create --policy`. |
| `gateway.toml` | Registers the middleware with the OpenShell gateway. Goes in `~/.config/openshell/gateway.toml`. |
| `.env.example` | `ARMORIQ_API_KEY` for the middleware process. |
| `offline/` | A stand in for the middleware's check order, and its test. |

## Run it offline

No OpenShell, Linux host, ArmorIQ key, or network needed. Node 20 or newer, no `npm install`:

```bash
node offline/demo.mjs                   # the middleware as it runs by default
node offline/demo.mjs --capture-plan    # with plan capture: match_invoice_to_po now drifts
node offline/test.mjs                   # both runs, checked against the table above
```

`offline/standin.mjs` is not the middleware. It replays the documented check order against this folder's own `sandbox-policy.yaml` (`declared_tools`) and `policy.yaml` (a rule for the tool, otherwise `default_action`), with the vendor agent's calls and the model's plan scripted in `offline/scenario.json`. Change either YAML file and the result changes with it. Each decision prints one line:

```
[armoriq] check list_open_invoices: ALLOWED (policy OpenShell trial: rule list_open_invoices -> allow)
[armoriq] check post_journal_entry: BLOCKED (intent_blocked_by_policy: policy OpenShell trial: rule post_journal_entry -> block)
[armoriq] check export_vendor_master: BLOCKED (tool_not_in_plan: export_vendor_master is not in declared_tools for ledgerline-invoice-reconciler)
[armoriq] check match_invoice_to_po: BLOCKED (intent_drift_from_plan: the model's captured plan never asked for match_invoice_to_po)
```

The demo ends by listing all six reason codes the middleware can return. The stand in only produces three of them.

## Before you start

The live run needs a Linux host. We have not run it for this recipe (it is a community recipe); the steps below follow the [Intent Container getting started guide](https://docs.armoriq.ai/products/intent-container/getting-started).

| Requirement | Why |
|---|---|
| Linux host (amd64 for the prebuilt binary) | OpenShell and the middleware run here |
| NVIDIA OpenShell v0.1.2 | The sandbox. Plan capture needs v0.1.0 or later |
| ArmorIQ organization and API key | From [platform.armoriq.ai](https://platform.armoriq.ai), **Settings → API Keys** |
| At least one active policy | A new organization blocks everything by default |
| Go (only to build from source) | For `go build` if you don't use the prebuilt binary |

## Step 1: Create the policy

In **Policies → Policy Studio**, create a policy from `policy.yaml` (target type `org`, default action `block`) and activate it. Use your real tool names if your agent's differ.

## Step 2: Get the middleware

Download the prebuilt linux-amd64 binary from [armoriq/armoriq-openshell-middleware](https://github.com/armoriq/armoriq-openshell-middleware), or build it:

```bash
git clone https://github.com/armoriq/armoriq-openshell-middleware
cd armoriq-openshell-middleware
go build -o openshell-middleware ./cmd/openshell-middleware
```

## Step 3: Start the middleware, before the gateway

```bash
ARMORIQ_API_KEY=<key> ./openshell-middleware \
  -listen 0.0.0.0:50071 \
  -iap-url https://api.armoriq.ai \
  -timeout 2500ms
```

Add `-capture-plan` to hold each call against the plan the model actually produced. Keep `-timeout` at around 2500ms: the default 500ms is too low for a decision that takes about half a second, and the middleware fails closed, so calls are refused.

## Step 4: Register it with the gateway

Copy `gateway.toml` to `~/.config/openshell/gateway.toml`, then start the OpenShell gateway. OpenShell v0.1.0 and later need `version = 2`.

`grpc_endpoint` must be reachable from the gateway and from every sandbox supervisor. `172.17.0.1` is the Docker bridge address of the host. `127.0.0.1` inside a container points at the container, and every request is then denied with `binding_not_described`. That is the most common mistake.

## Step 5: Create the sandbox and run the vendor agent

Set `agent_id` and `declared_tools` in `sandbox-policy.yaml` to the agent and the tools its vendor says it uses, and `endpoints.include` to your MCP server's host. If you started the middleware with `-capture-plan`, uncomment `model_hosts` (the model API the agent calls) and `require_captured_plan`. Then create the sandbox with it:

```bash
openshell sandbox create --policy sandbox-policy.yaml ...
```

Run the agent in the sandbox as you normally would. Its calls to `erp-mcp.acme.internal` now go through the middleware, and refused calls come back to the agent with one of the reason codes above.

For a complete live run on one Linux host, with a stand in model and a scripted agent, use [`examples/intent-demo`](https://github.com/armoriq/armoriq-openshell-middleware/tree/develop/examples/intent-demo) in the middleware repo.

## Reason codes

| Code | Meaning |
|---|---|
| `intent_blocked_by_policy` | The ArmorIQ policy blocks the tool |
| `tool_not_in_plan` | The tool is not in the sandbox's `declared_tools` |
| `intent_drift_from_plan` | The model never asked for the tool. Only with `-capture-plan` |
| `intent_awaiting_approval` | Held for approval. The call does not proceed |
| `intent_action_not_named` | See the Intent Container docs |
| `intent_verification_failed` | See the Intent Container docs |

## Limits

- **Not run live for this recipe.** The live steps follow the published docs; the decisions in the table come from the offline stand in, not from a recorded OpenShell run.
- **The stand in is a model of the check order, not the middleware.** It reads only the YAML shapes this recipe ships, and it does not produce `intent_awaiting_approval`, `intent_action_not_named`, `intent_verification_failed`, or `binding_not_described`, nor model timeouts or fail closed behaviour.
- **The plan is scripted offline.** Live, the middleware captures it from the model host's response; offline it is `captured_plan` in `offline/scenario.json`.
- **Availability.** Only NVIDIA OpenShell is generally available. Google Agent Substrate, Linux, and Docker Sandboxes are in preview; Kubernetes and Bedrock are coming.
- **Policy scope is the whole organization** in this example (`target_type: org`). Use a test organization.

## Change it

To let the agent export the vendor master, add `export_vendor_master` to `declared_tools` in `sandbox-policy.yaml`, then add a rule for it in `policy.yaml`. Run `node offline/test.mjs` and it shows which expectations moved. Edit `captured_plan` in `offline/scenario.json` to see drift appear or go away.

## What's next

* **Intent Gateway.** If you own the agent's code, the SDK recipes such as `sdk/python/handle-a-block` check each call with a signed plan instead.
* **Plan capture by default.** Once the declared scope is right, run with `-capture-plan` and `require_captured_plan: true` so a prompt injected tool call is refused even when the policy allows the tool.
