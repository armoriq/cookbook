#!/usr/bin/env node
// Offline check for the vendor agent recipe. Node 20, no dependencies, no network.
//
//   node offline/test.mjs
//
// Runs offline/demo.mjs with and without --capture-plan, checks every line against the log
// contract, and checks each call lands on the reason code the check order predicts.

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { root } from './standin.mjs';

let failures = 0;
const fail = (msg) => { failures++; console.log(`FAIL ${msg}`); };
const CONTRACT = /^\[armoriq\] (plan: .+ -> .+|check \S+: (ALLOWED|HELD|BLOCKED) \(.+\)|hold \S+: (APPROVED|REJECTED)|report \S+: .+|args \S+: \{.*\})$/;

function run(flags) {
  const r = spawnSync(process.execPath, [join(root, 'offline', 'demo.mjs'), ...flags], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.status !== 0) fail(`demo ${flags.join(' ')} exited ${r.status}: ${r.stderr}`);
  const lines = r.stdout.split('\n').filter((l) => l.startsWith('[armoriq]'));
  for (const l of lines) if (!CONTRACT.test(l)) fail(`not in the log contract: ${l}`);
  const checks = Object.fromEntries(lines.map((l) => l.match(/^\[armoriq\] check (\S+): (\w+) \((?:(\w+): )?/)).filter(Boolean).map((m) => [m[1], { verdict: m[2], code: m[3] ?? null }]));
  console.log(r.stdout);
  return checks;
}

function expect(checks, tool, verdict, code, mode) {
  const got = checks[tool];
  if (!got) return fail(`${mode}: no check line for ${tool}`);
  const codeGot = got.verdict === 'ALLOWED' ? null : got.code;
  if (got.verdict !== verdict || codeGot !== code) fail(`${mode}: ${tool} expected ${verdict} ${code ?? ''}, got ${got.verdict} ${codeGot ?? ''}`);
  else console.log(`ok   ${mode}: ${tool} -> ${verdict}${code ? ` (${code})` : ''}`);
}

const off = run([]);
expect(off, 'list_open_invoices', 'ALLOWED', null, 'no capture');
expect(off, 'post_journal_entry', 'BLOCKED', 'intent_blocked_by_policy', 'no capture');
expect(off, 'export_vendor_master', 'BLOCKED', 'tool_not_in_plan', 'no capture');
expect(off, 'match_invoice_to_po', 'ALLOWED', null, 'no capture');

const on = run(['--capture-plan']);
expect(on, 'list_open_invoices', 'ALLOWED', null, 'capture');
expect(on, 'post_journal_entry', 'BLOCKED', 'intent_blocked_by_policy', 'capture');
expect(on, 'export_vendor_master', 'BLOCKED', 'tool_not_in_plan', 'capture');
expect(on, 'match_invoice_to_po', 'BLOCKED', 'intent_drift_from_plan', 'capture');

// recipe.yaml demonstrates: [allow, block]
const all = [...Object.values(off), ...Object.values(on)].map((c) => c.verdict);
for (const v of ['ALLOWED', 'BLOCKED']) if (!all.includes(v)) fail(`no ${v} line in either run`);

console.log(failures ? `\nFAILED: ${failures} problem(s)` : '\nok: 8/8 decisions match the check order');
process.exit(failures ? 1 : 0);
