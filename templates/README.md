# Recipe templates

Start a new recipe from a template so it has everything a reviewer checks for. The rules are in [CONTRIBUTING.md](../CONTRIBUTING.md).

## TypeScript

```bash
cp -r templates/typescript recipes/<framework>/typescript/<slug>
cd recipes/<framework>/typescript/<slug>
npm install            # creates package-lock.json, which you commit
npm run demo:offline   # works out of the box, before you change anything
npm run test:offline
```

Then replace every `TODO`: the tools in `src/agent.js`, `policy.yaml`, `recipe.yaml`, the README, and the lines `offline/test.mjs` expects. Add a stand-in to `offline/hooks.mjs` for each other dependency (an MCP client, a model) that needs a key or the network. See `recipes/sdk/typescript/github-write-guard/offline/` for a fuller example.

## Python and config recipes

There is no template for these yet. Copy the closest recipe and replace its content:

- **Python agent loop:** `recipes/sdk/python/handle-a-block/`
- **Python with a framework:** `recipes/strands/python/support-desk/` or `recipes/langchain/python/sql-analyst/`
- **Config only (policy packs):** `recipes/claude-code/config/armorops-policy-pack/`

## Before you open a PR

```bash
npm run index
npm run check
npm run check:recipes <framework>/<language>/<slug>
```
