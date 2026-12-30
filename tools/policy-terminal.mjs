// Turns a cookbook policy (armor.io/v2 YAML, the console format) into the armor.policy.v1 JSON
// that the ArmorClaude `/armor policy stage <json>` command accepts in the terminal.
//
//   import { toArmorPolicy, terminalCommand } from './policy-terminal.mjs'
//   node tools/policy-terminal.mjs            print how many policies convert, and why the rest do not
//   npm run -s policies:terminal             print every command as markdown
//
// A policy is only converted when the local engine can enforce it the same way. Anything else
// returns { ok: false, reason } so the browser can say so instead of offering a wrong command.

import yaml from 'js-yaml';
import { pathToFileURL } from 'node:url';

const EFFECT = { block: 'forbid', hold: 'require_approval', allow: 'permit' };
const DEFAULT = { allow: 'allow', hold: 'hold', block: 'deny' };
// The local engine reads the whole shell command as bash.raw and a tool's file_path or path as file.path.
const FIELD = { 'args.command': 'bash.raw', 'args.file_path': 'file.path' };
const FIELD_TOOLS = {
  'bash.raw': new Set(['Bash']),
  'file.path': new Set(['Read', 'Edit', 'Write', 'Grep', 'Glob']),
};
const TOOLS = new Set(['Agent', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Skill', 'WebFetch', 'WebSearch', 'Write']);

const no = (reason) => ({ ok: false, reason });

export function toArmorPolicy(policy) {
  if (!policy?.yaml) return no('This one is a setting in the ArmorIQ console, so there is no rule to add from the terminal.');
  let doc;
  try { doc = yaml.load(policy.yaml); } catch { return no('The policy file could not be read.'); }
  const tools = doc?.spec?.tools;
  if (!tools || !DEFAULT[tools.default]) return no('The policy file has no tool rules.');

  const statements = [];
  for (const [tool, rules] of Object.entries(tools.rules || {})) {
    if (!TOOLS.has(tool)) {
      return no(tool.startsWith('mcp__')
        ? 'It matches connected app tools by pattern, which the terminal command cannot express yet.'
        : `The terminal command does not know the tool ${tool} yet.`);
    }
    // The console checks rules in order; the local engine lets the strictest rule win. They only
    // agree when every rule for a tool has the same action, so mixed rules are left to the console.
    if (new Set(rules.map((r) => r.action)).size > 1) {
      return no(`It mixes allow, ask and block rules for ${tool}, which the terminal command cannot express yet.`);
    }
    for (const rule of rules) {
      if (!EFFECT[rule.action]) return no('It uses an action the terminal command does not know.');
      const conditions = [];
      for (const [field, test] of Object.entries(rule.when || {})) {
        const local = FIELD[field];
        const ops = Object.keys(test || {});
        if (!local || !FIELD_TOOLS[local].has(tool)) {
          return no(`It checks ${field} on ${tool}, which the terminal command cannot express yet.`);
        }
        if (ops.length !== 1 || ops[0] !== 'matches' || typeof test.matches !== 'string') {
          return no('It uses a condition the terminal command cannot express yet.');
        }
        try { new RegExp(test.matches); } catch { return no('Its pattern is not valid in the terminal engine.'); }
        conditions.push({ field: local, op: 'matches', value: test.matches });
      }
      statements.push({
        id: '',
        effect: EFFECT[rule.action],
        principal: { type: 'agent', id: 'claude-code' },
        action: { type: 'tool', eq: tool },
        resource: { type: 'workspace', scope: 'current' },
        conditions,
      });
    }
  }
  // No rules is fine when the policy only changes what happens to every other tool call.
  if (!statements.length && tools.default === 'allow') return no('The policy file has no tool rules.');
  statements.forEach((s, i) => { s.id = statements.length === 1 ? policy.id : `${policy.id}-${i + 1}`; });

  return {
    ok: true,
    policy: {
      schemaVersion: 'armor.policy.v1',
      kind: 'PolicyProfile',
      metadata: { name: policy.id, description: policy.summary || policy.title || policy.id },
      defaults: { decision: DEFAULT[tools.default], conflictResolution: 'deny_overrides' },
      statements,
    },
  };
}

const VERB = { permit: 'allow', require_approval: 'hold', forbid: 'deny' };

// One line to paste into Claude Code, in the shortest form `/armor` accepts:
//   default  the policy only sets what happens to every tool call         /armor policy default hold
//   add      plain tool rules with no pattern; adds to the rules you have  /armor policy add hold Bash
//   stage    rules with a pattern; replaces the rules you have             /armor policy stage {...}
// Returns { ok: false, reason } when the policy does not convert.
export function terminalCommand(policy) {
  const r = toArmorPolicy(policy);
  if (!r.ok) return r;
  const { statements, defaults } = r.policy;
  if (!statements.length) return { ok: true, mode: 'default', command: `/armor policy default ${defaults.decision}` };
  if (defaults.decision === 'allow' && statements.every((s) => !s.conditions.length)) {
    const byVerb = {};
    for (const s of statements) (byVerb[VERB[s.effect]] ||= []).push(s.action.eq);
    const parts = Object.entries(byVerb).map(([verb, list]) => `${verb} ${list.join(' and ')}`);
    return { ok: true, mode: 'add', command: `/armor policy add ${parts.join(', ')}` };
  }
  return { ok: true, mode: 'stage', command: `/armor policy stage ${JSON.stringify(r.policy)}` };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { loadPolicies } = await import('./policies.mjs');
  const policies = loadPolicies();
  if (process.argv.includes('--all')) {
    // Every command as markdown, grouped the way the browser groups them.
    const out = ['# Terminal commands for the Tools policies', '', 'Paste one into Claude Code with ArmorClaude installed, read the change it shows, then type `/armor yes`.', '`/armor policy add` and `/armor policy default` add to the rules you have. `/armor policy stage` replaces them.'];
    let heading = '';
    for (const p of policies) {
      const r = terminalCommand(p);
      if (!r.ok) continue;
      const h = `${p.tier} / ${p.group}`;
      if (h !== heading) { heading = h; out.push('', `## ${h}`); }
      out.push('', `**${p.title}** (\`${p.id}\`): ${p.summary}`, '', '```text', r.command, '```');
    }
    console.log(out.join('\n'));
    process.exit(0);
  }
  const reasons = {};
  const modes = {};
  let ok = 0;
  for (const p of policies) {
    const r = terminalCommand(p);
    if (r.ok) { ok += 1; modes[r.mode] = (modes[r.mode] || 0) + 1; }
    else reasons[r.reason] = (reasons[r.reason] || 0) + 1;
  }
  console.log(`${ok} of ${policies.length} policies have a terminal command`);
  for (const [mode, n] of Object.entries(modes)) console.log(`  ${String(n).padStart(3)}  /armor policy ${mode}`);
  console.log('no terminal command:');
  for (const [reason, n] of Object.entries(reasons).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(3)}  ${reason}`);
}
