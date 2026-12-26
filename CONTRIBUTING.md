# Contributing to the ArmorIQ Cookbook

Thanks for helping. The cookbook is a collection of complete, runnable agents that are governed by ArmorIQ. Every recipe should be something a reader can clone, run offline in one command, and then adapt for their own agent.

This guide covers what we accept, how to add a recipe, the checks your PR has to pass, and how we review it.

## The rules in one minute

1. **You need an ArmorIQ account.** Every recipe is built and proven on [platform.armoriq.ai](https://platform.armoriq.ai). No account, no live run, no merge. See [Set up your ArmorIQ account](#set-up-your-armoriq-account).
2. **Use the ArmorIQ SDK for real.** Every tool call your agent makes is checked by ArmorIQ before it runs, through the published SDK (`@armoriq/sdk` on npm, `armoriq-sdk` on PyPI) or its framework integration.
3. **Your policies live on the platform.** Ship each policy as a file in the recipe, create the same policy in Policy Studio, and keep the two identical. See [Policies on the platform](#policies-on-the-platform).
4. **Prove the agent works live.** Run every scenario against the platform and check each decision, approval, and audit entry. See [Verify the agent end to end](#verify-the-agent-end-to-end).
5. **It also runs offline,** with no keys, so CI and reviewers can run it. See [Offline mode](#offline-mode).
6. **Show your proof in the PR:** a demo video, Policy Studio screenshots, and the filled in PR template. See [Demo video](#demo-video).

If any of these is missing, the PR is marked **needs proof** and isn't reviewed until it's added.

## Contributor checklist

Copy this into your notes and tick it off before you open the PR.

**Account and platform**
- [ ] ArmorIQ account on platform.armoriq.ai, and an API key from **Settings → API Keys**
- [ ] Every MCP server the agent calls is registered (**MCP Servers → Add MCP Server**)
- [ ] Every policy created in Policy Studio from the recipe's policy file, and **activated**

**The agent**
- [ ] Uses the current published ArmorIQ SDK, pinned to an exact version
- [ ] Every tool call goes through ArmorIQ; nothing calls a tool directly
- [ ] Handles allow, hold (approved and rejected), and block without crashing
- [ ] Each scenario run live, with the decisions matching the policy and the offline run
- [ ] The run appears in the platform's audit trail

**The repo**
- [ ] `npm run index`, `npm run check`, and `npm run check:recipes <id>` pass
- [ ] README follows [the order below](#writing-the-readme), including the platform setup steps
- [ ] No secrets anywhere: code, logs, screenshots, or video

**The PR**
- [ ] Demo video, scenario table, and Policy Studio and MCP server screenshots attached
- [ ] Under the size limit, one recipe per PR

## Contents

- [What we accept](#what-we-accept)
- [Before you start](#before-you-start)
- [Set up your ArmorIQ account](#set-up-your-armoriq-account)
- [Add a recipe](#add-a-recipe)
- [What every recipe must have](#what-every-recipe-must-have)
- [Works on the ArmorIQ platform](#works-on-the-armoriq-platform)
- [Policies on the platform](#policies-on-the-platform)
- [Verify the agent end to end](#verify-the-agent-end-to-end)
- [Offline mode](#offline-mode)
- [The recipe.yaml manifest](#the-recipeyaml-manifest)
- [Writing the README](#writing-the-readme)
- [Pull requests](#pull-requests)
- [Demo video](#demo-video)
- [How we review](#how-we-review)
- [Official and community recipes](#official-and-community-recipes)
- [Changes outside recipes](#changes-outside-recipes)
- [Reporting bugs and asking for recipes](#reporting-bugs-and-asking-for-recipes)

## What we accept

**Yes, please:**

- A new recipe for any agent or scenario, in any framework, as long as it uses at least one ArmorIQ product: the SDK, Policies, Approvals, MCP registration, ArmorClaw, ArmorClaude, or ArmorCodex.
- A fix to an existing recipe: a bug, a broken step, an outdated SDK version, a clearer explanation.
- Improvements to the tooling (validator, index generator, CI, recipe browser), after a short issue first.

**We will decline:**

- Recipes that do not use ArmorIQ, or use it only in name (for example, a client is created but no tool call is ever checked).
- A recipe that duplicates an existing one with no new framework, language, or scenario. Improve the existing recipe instead.
- Recipes that need secrets, accounts, or network access to pass their offline test.
- Code that hides what it does: obfuscated code, downloaded scripts piped to a shell, binaries, or dependencies from outside the public npm and PyPI registries.
- Anything that demonstrates attacking a real system, real people's data, or getting around ArmorIQ's controls in production. Prompt injection scenarios are welcome when they use planted, fake data and show the attack being stopped.

## Before you start

- **Node.js 20 or later** for the repo tooling and the TypeScript lane.
- **Python 3.10 to 3.13** for the Python lane (the `armoriq-sdk` package does not support 3.14 yet). If your default `python3` is newer, set `PYTHON=python3.11` (or any supported version) when you run the checks.
- **An ArmorIQ account** for the live run. See the next section.
- For a large change, or a new framework or language, open an issue first so we can agree on the shape before you build it.

Set up the repo once:

```bash
npm ci
npm run check            # schema fixtures, every recipe.yaml, and the README index
npm run check:recipes    # installs each recipe and runs its offline test (no keys needed)
```

To browse recipes and run them in the local recipe browser:

```bash
npm run serve            # http://localhost:3000
```

## Set up your ArmorIQ account

You can build and test the offline mode without an account, but you can't finish a recipe without one.

1. **Sign up** at [platform.armoriq.ai](https://platform.armoriq.ai).
2. **Create an API key** in **Settings → API Keys**, or run `armoriq login` with the CLI that ships with the SDK. Put it in your recipe's `.env` as `ARMORIQ_API_KEY`. Never commit it.
3. **Install the SDK** your lane uses, at the version you'll put in `tested_with`:
   - TypeScript: `npm install @armoriq/sdk@<version> --save-exact`
   - Python: `pip install armoriq-sdk==<version>`, with the extra for your framework when there is one (for example `armoriq-sdk[langchain]`, `[crewai]`, `[strands]`).
4. **Register your MCP servers** in **MCP Servers → Add MCP Server**, using the names your code and policy use.
5. **Create your policies** in Policy Studio. See [Policies on the platform](#policies-on-the-platform).

Use a personal or test organization, not production. Revoke the keys you used for the demo video once it's recorded.

**Which SDK version.** Use the latest published version when you start, and pin it exactly. If a newer version comes out while your PR is open, you don't have to upgrade, but `tested_with` must match what you ran live.

## Add a recipe

1. **Pick the path.** Every recipe lives at exactly `recipes/<framework>/<language>/<slug>/`.
   - `<framework>` is whatever runs the agent loop. If your code imports a framework's agent runner, that framework wins (`langchain`, `crewai`, `google-adk`, `strands`, ...). If you call the model and tools in your own loop with the ArmorIQ SDK, it is `sdk`. Using only a framework's model wrapper, an MCP client, or a model provider's client does not make it that framework. For a plugin policy recipe it is the host (`claude-code`, `codex`). For a config only recipe on the platform itself it is `armoriq`.
   - `<language>` is the language of the entry point the README tells readers to run first: `python`, `typescript` (also used for plain JavaScript), or `config` when there is no real program.
   - `<slug>` names the scenario in at most four words, for example `support-desk` or `github-write-guard`. Never repeat the framework or the language.
   - Every segment is lowercase kebab case (`^[a-z0-9]+(-[a-z0-9]+)*$`), at most 40 characters.
2. **Start from a template or an existing recipe** in the same lane:
   - TypeScript: copy `templates/typescript/` (see `templates/README.md`). It runs offline before you change anything.
   - No framework, TypeScript, a fuller example: `recipes/sdk/typescript/handle-a-block/`
   - No framework, Python: `recipes/sdk/python/handle-a-block/`
   - A framework integration: `recipes/langchain/python/sql-analyst/` or `recipes/strands/python/support-desk/`
   - A coding agent policy pack: `recipes/claude-code/config/armordev-policy-pack/`
3. **Build the agent, the policy, and the offline mode** (see the next sections).
4. **Set it up on [platform.armoriq.ai](https://platform.armoriq.ai) and run it live.** Register the MCP servers, create the policy from your `policy.yaml` in Policy Studio, and run every scenario against the real platform. See [Works on the ArmorIQ platform](#works-on-the-armoriq-platform) and [Policies on the platform](#policies-on-the-platform).
5. **Write `recipe.yaml` and the README.**
6. **Regenerate the index and run the checks:**

   ```bash
   npm run index
   npm run check
   npm run check:recipes <framework>/<language>/<slug>
   ```

7. **Record the [demo video](#demo-video)** of the live run on the platform, and write the scenario table.
8. **Open a pull request** against `main` and fill in the PR template.

If your recipe needs a framework, language, product, use case, outcome, service, or package that is not in `schema/taxonomy.yaml` yet, add it to that file in the same PR, with its label (and its note or description where the file asks for one).

## What every recipe must have

A recipe is self contained. Someone should be able to copy the folder out of the repo and run it.

| Item | Rule |
|---|---|
| `recipe.yaml` | Valid against `schema/recipe.schema.json`. See [the manifest](#the-recipeyaml-manifest). |
| `README.md` | The guide. Its first `# ` heading equals `title` in `recipe.yaml`, character for character. |
| Runnable code | The real agent, not pseudo code. |
| `policy.yaml` | The ArmorIQ policy the recipe expects, as a file, exactly as it is set on the platform. A recipe that spans several MCP servers ships one file per server (`policy.<server>.yaml`). Required for every recipe whose agent calls tools. See [Policies on the platform](#policies-on-the-platform). |
| Platform setup in the README | The steps to register each MCP server and create each policy on [platform.armoriq.ai](https://platform.armoriq.ai), so a reader gets the same decisions live that the offline run shows. |
| `.env.example` | Every environment variable the live run needs, with a comment saying where to get it. Never real values. |
| `.gitignore` | At least `node_modules/`, `.env`, and (Python) `.venv/` and `__pycache__/`. |
| Pinned dependencies | TypeScript: a committed `package-lock.json`. Python: `requirements.txt` with every line pinned with `==`. |
| `offline/` | Stand ins that let the recipe run and test with no keys. See [Offline mode](#offline-mode). |

And these rules always apply:

- **No secrets, ever.** No API keys, tokens, or personal data in code, fixtures, logs, or screenshots. Use `.env` locally (it is ignored) and `.env.example` in the repo.
- **No shared code between recipes.** Nothing may import, build, or reference a file outside its own folder. Copy what you need. (Markdown links to repo docs are fine.)
- **No symlinks** and no generated folders (`node_modules`, `.venv`, `dist`, `__pycache__`) in the commit.
- **The ArmorIQ check must be real.** Every tool call the agent makes goes through ArmorIQ before it runs.
- **It must work on the platform.** Offline mode is how CI checks a recipe, not a replacement for the real thing. A recipe that only works offline is not accepted.

## Works on the ArmorIQ platform

Every recipe has to run live against [platform.armoriq.ai](https://platform.armoriq.ai), with the current published ArmorIQ SDK, before it is merged. Reviewers don't have your accounts or keys, so you prove it in the PR.

**What "works on the platform" means:**

1. **It uses a real ArmorIQ account and API key** (from **Settings → API Keys**, or `armoriq login` in the SDK's bundled CLI). No stand ins, no mocked responses, no private or staging endpoints.
2. **Every MCP server the agent calls is registered** on the platform (**MCP Servers → Add MCP Server**), under the name the code and the policy use.
3. **Every policy is created on the platform** from the recipe's policy file. See [Policies on the platform](#policies-on-the-platform).
4. **The live decisions match the offline ones.** Each tool the offline run shows as allowed, held, or blocked gets the same decision live. Held calls show up in the console's approval queue, and approving or rejecting them there changes what the agent does.
5. **The run shows up in the platform's audit trail** with the same tools.
6. **The SDK version in `tested_with` is the one you ran live.** If the platform or SDK behaves differently from the offline stand in (a missing feature, a known bug, a transport the proxy can't reach), say so in the README's limits and in the PR. Don't paper over it in the offline stand in.

**Proof you attach to the PR:**

- The [demo video](#demo-video), which shows the live run, the policy in Policy Studio, the approval queue, and the audit trail.
- A screenshot of each policy in Policy Studio (target, default action, and rules visible) and of each registered MCP server. Hide your organization's IDs and anything private.
- The platform proof checklist in the PR template, filled in.

A reviewer may ask you to run one scenario again live on a call. If something only works on your account (a feature flag, a custom setting), say so up front.

## Policies on the platform

**Where policies live.** The decision a live run gets comes from the policy on [platform.armoriq.ai](https://platform.armoriq.ai), not from the repo. The recipe's code never reads or uploads `policy.yaml`. That file has two jobs:

- It is the **source of truth for readers**: the exact policy they create on the platform, so nobody rebuilds it from prose.
- It **drives offline mode**: the offline stand in decides allow, hold, or block from it.

So the file and the platform policy must say the same thing. If they drift, the offline run (and CI) shows one story and the live run shows another.

**How to create a policy on the platform.** One policy per MCP server, because policy scope is per server, not per agent:

1. Register the MCP server first (**MCP Servers → Add MCP Server**) and note its ID.
2. Open **Policies → Policy Studio → Single Policy**.
3. Set **Target Type** to `mcp_server` and **Target ID** to the registered server's ID.
4. Set **Default enforcement action** to the file's `default_action` (usually `block`, so anything not named is denied).
5. Paste the policy file into the YAML editor.
6. Save, then **activate** it. A saved policy that isn't active doesn't decide anything.
7. Check it: run one allowed and one blocked tool live and confirm the decisions match.

Put these steps in the recipe's README, with the recipe's own server names and policy name filled in, under its own heading (for example "Create the policy"). Start the policy file with a comment that points there:

```yaml
# Author in Platform -> Policies -> Policy Studio -> Single Policy
# (Target Type: mcp_server, Target ID: your registered <server> MCP server's id)
name: <recipe>-policy
default_action: block
rules:
  - tool: <tool_name>
    action: allow   # allow, hold, or block
```

**What not to use.** `armoriq policy propose` and `armoriq policy propose --activate` in the SDK's CLI set the **organization wide** policy profile that governs the coding agent products (ArmorClaude, ArmorCodex). They do not create per server policies. Only use them in a `claude-code` or `codex` recipe, where that profile is the point.

**When you change a policy.** Change the file and the platform policy together, in the same PR. Run the affected scenarios live again, re-record them, and update the README if a step or a decision changed.

**Recipes with no tool calls to govern** (a `config` recipe that only sets up the platform) still ship the policy or configuration they create, as a file, with the console steps in the README.

## Verify the agent end to end

Before you record anything, prove to yourself that the agent works on the platform. Do this on a clean checkout, with a fresh `.env`.

1. **Install from scratch.** Delete `node_modules` or `.venv` and install from the lockfile or `requirements.txt`. The live run must work from exactly what's committed.
2. **Check the wiring.** Confirm the agent can reach the platform with your key (the SDK raises an auth error straight away if not), and that each MCP server it calls is registered and reachable.
3. **Run every scenario live.** For each row of your scenario table, run the prompt and check three places:
   - **The agent's output:** the tool ran, or the agent explained the hold or block and kept going.
   - **The approval queue:** each held call shows up. Approve it once and reject it once, and check the agent does the right thing both times (runs the call, or stops cleanly).
   - **The audit trail:** the run is there, with the same tools and decisions.
4. **Compare with offline.** Run `npm run demo:offline` (or `python offline/demo.py`). Every tool should get the same decision as it did live. If one differs, fix the policy file or the platform policy until they match.
5. **Try to break it.** Change one rule in Policy Studio (say, `allow` to `block`), run that scenario again, and confirm the live decision changes. Change it back. This proves the platform policy is the one deciding.
6. **Handle failures.** Run once with a wrong API key and once with an MCP server stopped. The agent should fail with a clear message, not a stack trace or a hang.

Write down anything that behaves differently from what the README says, and put it in the README's limits section.

## Offline mode

Every recipe runs and tests without keys, accounts, Docker, or network access. This is how reviewers and CI check a recipe they cannot run live, so it is required for every tier.

**TypeScript lane.** Add these scripts to `package.json`:

```json
"demo:offline": "node --import ./offline/register.mjs <entry file>",
"test:offline": "node offline/test.mjs"
```

`offline/register.mjs` uses Node's module hooks to swap the ArmorIQ SDK, the model, and the MCP client for local stand ins, so the real agent code runs unchanged. If the offline demo needs input from a person, also add a `demo:browser` script that runs unattended.

**Python lane.** Add `offline/demo.py` (a scripted, unattended run) and `offline/test.py` (runs the demo and asserts on its output). `offline/register.py` puts stand in modules into `sys.modules` before the agent is imported.

**Rules for the stand ins:**

- The ArmorIQ stand in decides allow, hold, or block by reading the recipe's own `policy.yaml` (a rule for the tool name, otherwise `default_action`). Never hardcode the decisions: changing the policy file must change the offline result.
- `OFFLINE_APPROVAL=reject` turns every held call into a rejection, and the agent must handle that without crashing. Approval is the default.
- The offline demo runs to the end with stdin closed.
- Print one line per event, in exactly this shape, so the test and the recipe browser can read the run:

  ```
  [armoriq] plan: <goal> -> <tool>, <tool>, ...
  [armoriq] check <tool>: ALLOWED (<reason>)
  [armoriq] check <tool>: HELD (<reason>)
  [armoriq] check <tool>: BLOCKED (<reason>)
  [armoriq] hold <tool>: APPROVED
  [armoriq] hold <tool>: REJECTED
  [armoriq] report <tool>: <status>
  ```

  Optionally, after a `check` line: `[armoriq] args <tool>: <single line JSON>`.

- The offline test asserts at least one line for every outcome the manifest lists in `demonstrates`, and fails (non zero exit) if anything is missing.

## The recipe.yaml manifest

The manifest describes the recipe once. The index, the badges, and CI all read from it. The full rules are in `schema/recipe.schema.json` and `docs/specs/0002-recipe-metadata-manifest.md`.

```yaml
# yaml-language-server: $schema=../../../../schema/recipe.schema.json
schema: 1
title: Build a Support Desk Agent with the ArmorIQ SDK
summary: One sentence, at most 200 characters, shown in the index.
framework: strands            # equals the first path segment
language: python              # equals the second path segment
tier: community               # see Official and community recipes
products: [sdk, policies, approvals]
use_case: support-ops
tags: [refunds, mcp]
demonstrates: [allow, hold, block, prompt-injection]
authors: [your-github-handle]
tested_with:
  "armoriq-sdk": "0.8.18"     # exact version, and it must match your lockfile or requirements.txt
requires:
  services: [armoriq, gemini]
```

Common mistakes the validator will catch:

- `framework` or `language` not matching the folder path.
- `variant` missing on a TypeScript recipe (`js` or `ts`), or present on any other language.
- A version range in `tested_with` (`^0.8.18`) instead of an exact version, or a version that differs from what your lockfile actually resolves.
- A value that is not in `schema/taxonomy.yaml`.
- `title` not matching the README's first heading.

## Writing the README

Write for someone who knows what ArmorIQ is but has never seen your agent. Use plain, direct language and short sentences. Explain each technical term the first time you use it.

Use this order (look at any existing recipe for an example):

1. `# Title` (same as `title` in `recipe.yaml`) and a short paragraph on what the agent does.
2. **What you'll build:** the flow, and a table of which tools are allowed, held, and blocked.
3. **Run it offline:** the one command, and what the reader should see.
4. **Before you start:** accounts, keys, and versions needed for the live run.
5. **Steps:** numbered, from creating the ArmorIQ account, registering the MCP servers, and [creating the policy on the platform](#policies-on-the-platform) to running the agent live.
6. **Troubleshooting:** the errors people actually hit, with fixes.

If you adapted someone else's work, credit them with a link.

## Pull requests

**Size limit.** A PR may change at most **1,000 lines** across at most **100 files**. Lockfiles (`package-lock.json`, `poetry.lock`, `uv.lock`, and similar) do not count. This is enforced by a required check on `main`.

- One recipe per PR. A recipe that is bigger than the limit is split into PRs that each make sense on their own (for example, the code first, then the README), each targeting `main`.
- Do not mix a recipe with unrelated tooling or other recipes' changes.
- Every PR targets `main`. Do not open PRs against another contributor's branch.

**Before you open it**, run:

```bash
npm run index
npm run check
npm run check:recipes <your recipe id>
```

**Keep the index current.** Every recipe PR adds a line to the generated index in the root `README.md`, so when another recipe merges first, yours will conflict there. Merge `main` into your branch, run `npm run index`, and commit the result. Don't edit the index by hand. `main` deploys to [cookbook.armoriq.ai](https://cookbook.armoriq.ai) on every merge, and the deploy fails if the index is stale.

**PR description.** Fill in the PR template. It asks for:

- What the recipe shows, and anything a reviewer should know (a known limitation, a split README, a new taxonomy value).
- The [demo video](#demo-video) link.
- The scenario table: every scenario you recorded, what you typed, the outcome you expected, and where it appears in the video.

A recipe PR that has no video or no scenario table is marked **needs demo** and is not reviewed until both are added.

**Commits.** Clear messages in the imperative ("Add Strands support desk recipe"). We squash merge, so the PR title becomes the commit on `main`.

**CI.** Every PR runs the metadata checks and builds and tests only the recipes it touches. Fork PRs run with read only permissions and no secrets, which is why the offline test has to stand on its own.

## Demo video

Every PR that adds a recipe, or changes how a recipe behaves, must include a screen recording of the agent running **live**, against the real ArmorIQ platform, on a commit from the PR.

**Why we ask for it.** CI can only run the offline mode, where ArmorIQ, the model, and the MCP servers are stand ins. Reviewers don't have your keys or accounts, so they can't run your recipe live, and we don't want to rebuild every recipe before we merge it. The video is your proof that the live run works the way the README says. Reviewers check the video and CI together, and only spot-check the live run themselves.

**What to record.** One video, usually 2 to 6 minutes:

1. **Context, in the terminal.** The recipe folder, `git rev-parse --short HEAD` (the commit you're recording), and the ArmorIQ SDK version (`npm ls @armoriq/sdk` or `pip show armoriq-sdk`).
2. **The platform setup.** The registered MCP servers, and `policy.yaml` open next to the same policy in Policy Studio (target, default action, rules, and that it is active).
3. **Every scenario in your scenario table.** At least one for each outcome in `demonstrates`:
   - `allow`: a tool call that goes through, and its result.
   - `hold`: a call that is held, the approval request in the dashboard, then one run where it is approved and one where it is rejected.
   - `block`: a call that is blocked, and the agent handling the block without crashing.
   - `prompt-injection`: the planted instruction, and ArmorIQ stopping the action it asks for.
   - `delegation`, `multi-server`, `audit-log`: the handoff, the calls across servers, or the log entries, shown the same way.
4. **The audit trail.** The ArmorIQ dashboard showing the decisions from this run (same tools, same timestamps).
5. **The offline run.** `npm run demo:offline` (or `python offline/demo.py`) to the end. Twenty seconds is enough.

**Rules.**

- **Show it, don't tell it.** The terminal output and the dashboard have to be readable. Use a large font and record at 1080p or higher. Narration or on screen captions are welcome but optional.
- **No cuts inside a scenario.** You can cut between scenarios (to skip installs or waiting), but each scenario has to be one continuous take from the prompt to the outcome.
- **Live means live.** No stand ins, mocked responses, or edited output in the live part. If a scenario only works offline, leave it out of the live part and say so in the PR.
- **No secrets on screen.** Use keys you can revoke and revoke them afterwards. Don't `cat .env`, and hide or blur any key, token, email address, or private data before you upload.
- **Re-record when behavior changes.** If review changes the agent code, the prompts, or the policy, record the affected scenarios again and link the new video. Typo fixes and README edits don't need a new recording.

**Where to put it.** Drag the file (`.mp4` or `.mov`) into the PR description, where GitHub hosts it. If it's over GitHub's upload limit, link an unlisted YouTube video or a public Loom instead. The link must work without signing in and must stay up after the PR is merged. Don't commit video files to the repo.

**Scenario table.** Add it to the PR description so a reviewer can jump straight to each scenario:

| Scenario | What you typed or ran | Expected outcome | Timestamp |
|---|---|---|---|
| Read an open issue | `npm start -- "summarize issue 12"` | `list_issues` ALLOWED | 0:45 |
| Delete a branch | `npm start -- "delete branch old-docs"` | `delete_branch` BLOCKED, agent explains why | 1:30 |
| Merge a PR, approved | `npm start -- "merge PR 7"` | `merge_pull_request` HELD, then APPROVED | 2:10 |
| Merge a PR, rejected | same, rejected in the dashboard | HELD, then REJECTED, agent stops cleanly | 3:05 |

**Which PRs need one.**

| Change | Video |
|---|---|
| New recipe | Required, every scenario |
| Recipe code, prompt, or policy change | Required, the scenarios the change affects |
| SDK or dependency upgrade in a recipe | Required, a short run of each outcome |
| Recipe browser (`tools/browser/`, `tools/server.mjs`) | Required, the screens you changed |
| README only, typo, taxonomy, or schema fixture | Not needed |
| Split PRs for one recipe | Once, on the PR that makes the recipe runnable. The others link to it. |

**If you can't record a live run** (for example, the service you integrate is invite only), say so in the PR and record everything except the live part. A maintainer decides whether to run it live or keep it at community tier with that limit stated in the README.

## How we review

A PR is merged when it has **one approving review** and every required check is green. Reviewers check the following, in this order.

**1. It runs, offline and on the platform.**

- `npm run check` passes.
- `npm run check:recipes <id>` passes on a clean install.
- `npm run demo:offline` (or `offline/demo.py`) shows the outcomes the manifest claims.
- The [demo video](#demo-video) shows every scenario in the scenario table, live, on a commit from this PR, with the matching decisions in the ArmorIQ dashboard.
- The platform proof is attached: each policy in Policy Studio, each registered MCP server, and the audit trail. See [Works on the ArmorIQ platform](#works-on-the-armoriq-platform).

**2. It is honest.**

- Every tool call is checked by ArmorIQ before it executes. Nothing bypasses it.
- The offline stand in reads `policy.yaml`, so the offline story matches the live one.
- `policy.yaml` matches the policy shown in Policy Studio, and the README has the steps to create it there.
- The README does not claim behavior the code does not have. Known limits are stated plainly.
- The video matches the code: same prompts, same policy, same outcomes. A video that was edited to hide a failure, or recorded on code that is not in the PR, gets the PR closed.

**3. It is safe to run.**

- No secrets, no telemetry to third parties, no network calls in offline mode.
- Dependencies are pinned and come from npm or PyPI.
- Destructive actions (deletes, payments, account changes) are held or blocked by the shipped policy, or run against fake data only.

**4. It is useful and readable.**

- It teaches something the cookbook does not already show: a new framework, language, scenario, or ArmorIQ feature.
- The code is small enough to read in one sitting and follows the conventions of its lane.
- The README follows the order above and someone new can follow it without asking anyone.

**5. It fits the repo.**

- Correct path and naming, valid manifest, regenerated index.
- Within the PR size limit, one recipe per PR.

If a check fails, we will say which one and why.

## Official and community recipes

Every recipe is one of two tiers:

- **community**: reviewed, builds, and passes its offline test. There is no promise that it is kept up to date as the SDK changes. All new contributions start here.
- **official**: maintained by ArmorIQ and tested live against the real platform. A recipe is official only when its `recipe.yaml` says `tier: official` **and** its ID is listed in `.github/official-recipes.txt`, which only maintainers change. Do not set `tier: official` yourself. A maintainer may promote a community recipe later.

## Changes outside recipes

- **Taxonomy (`schema/taxonomy.yaml`):** add a value in the same PR that first uses it. Keep labels to the product's or framework's official name.
- **Schema and tooling (`schema/`, `tools/`, `.github/`):** open an issue first. These change the rules for every recipe, so they get a closer review. Add or update fixtures in `schema/fixtures/` for any schema change.
- **Specs (`docs/specs/`) and scope (`docs/scope/`):** maintained by the core team. If you think a decision should change, open an issue.
- **Recipe browser (`tools/server.mjs`, `tools/browser/`):** it uses the ArmorIQ design system. Use the `--color-aq-*`, `--text-aq-*`, and other tokens from `tools/browser/tokens.css`. Do not add raw color values or pixel font sizes.

## Reporting bugs and asking for recipes

- **A recipe is broken:** open an issue with the recipe ID, your OS, your Node or Python version, the command you ran, and the full output.
- **You want a recipe that does not exist:** open an issue describing the framework, the language, and the scenario. Someone may pick it up.
- **A security problem** (for example, a recipe that leaks a key or bypasses a check): do not open a public issue. Use the **Report a vulnerability** button on the repository's Security tab so maintainers can fix it privately.

## Getting help

- **Questions about the SDK or the platform:** see the [ArmorIQ docs](https://docs.armoriq.ai), then open an issue here if you're stuck.
- **Unsure whether an idea fits:** open an issue first. It's quicker than reworking a finished PR.

## License

By contributing, you agree that your contribution is licensed under the same license as this repository.
