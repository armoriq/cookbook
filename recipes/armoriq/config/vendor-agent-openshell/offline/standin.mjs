// A dependency free stand in for armoriq-openshell-middleware's decision order, so the
// recipe runs with no OpenShell, no Linux host, and no ArmorIQ key. It is NOT the
// middleware: it replays the documented check order against this recipe's own files.
//
//   1. declared scope   sandbox-policy.yaml declared_tools     -> tool_not_in_plan
//   2. captured plan    only with -capture-plan                -> intent_drift_from_plan
//   3. policy           policy.yaml (rule for the tool, else default_action)
//                                                              -> intent_blocked_by_policy
//
// The parsers below only read the shapes this recipe ships (inline lists, `- tool:` rules).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Every reason code the middleware documents, and when it appears.
export const REASON_CODES = {
  intent_blocked_by_policy: 'the ArmorIQ policy blocks the tool',
  tool_not_in_plan: 'the tool is not in the sandbox declared_tools',
  intent_drift_from_plan: 'the model never asked for the tool (needs -capture-plan)',
  intent_awaiting_approval: 'held for approval; the call does not proceed (not produced by this stand in)',
  intent_action_not_named: 'not produced by this stand in; see the Intent Container docs',
  intent_verification_failed: 'not produced by this stand in; see the Intent Container docs',
};

const uncomment = (text) => text.split('\n').map((l) => l.replace(/\s+#.*$/, '').replace(/^\s*#.*$/, '')).join('\n');

function inlineList(text, key) {
  const m = uncomment(text).match(new RegExp(`\\n\\s*${key}:\\s*\\[([^\\]]*)\\]`));
  return m ? m[1].split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean) : null;
}

export function loadSandboxPolicy(file = join(root, 'sandbox-policy.yaml')) {
  const text = readFileSync(file, 'utf8');
  const declared = inlineList(text, 'declared_tools');
  if (!declared) throw new Error('sandbox-policy.yaml has no declared_tools list');
  const agent = uncomment(text).match(/\n\s*agent_id:\s*"?([^"\n]+)"?/)?.[1];
  const onError = uncomment(text).match(/\n\s*on_error:\s*(\S+)/)?.[1];
  return { agentId: agent, declaredTools: declared, onError };
}

export function loadPolicy(file = join(root, 'policy.yaml')) {
  const text = uncomment(readFileSync(file, 'utf8'));
  const name = text.match(/\nname:\s*(.+)/)?.[1].trim();
  const defaultAction = text.match(/\ndefault_action:\s*(\S+)/)?.[1];
  const rules = text.split(/\n\s*- tool:\s*/).slice(1).map((block) => ({
    tool: block.split('\n')[0].trim(),
    action: block.match(/\n\s*action:\s*(\S+)/)?.[1],
  }));
  if (!defaultAction) throw new Error('policy.yaml has no default_action');
  return { name, defaultAction, rules };
}

// Returns { verdict: ALLOWED | BLOCKED, code, reason }.
export function decide(tool, { sandbox, policy, capturePlan, capturedPlan }) {
  if (!sandbox.declaredTools.includes(tool)) {
    return { verdict: 'BLOCKED', code: 'tool_not_in_plan', reason: `${tool} is not in declared_tools for ${sandbox.agentId}` };
  }
  if (capturePlan && !capturedPlan.includes(tool)) {
    return { verdict: 'BLOCKED', code: 'intent_drift_from_plan', reason: `the model's captured plan never asked for ${tool}` };
  }
  const rule = policy.rules.find((r) => r.tool === tool);
  const action = rule ? rule.action : policy.defaultAction;
  const source = rule ? `rule ${tool}` : 'default_action';
  if (action === 'allow') return { verdict: 'ALLOWED', code: null, reason: `policy ${policy.name}: ${source} -> allow` };
  return { verdict: 'BLOCKED', code: 'intent_blocked_by_policy', reason: `policy ${policy.name}: ${source} -> ${action}` };
}
