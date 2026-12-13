#!/usr/bin/env node
// The vendor's invoice agent, scripted, run through the stand in's decision order.
// No OpenShell, Linux host, keys, or network needed.
//
//   node offline/demo.mjs                  middleware without -capture-plan
//   node offline/demo.mjs --capture-plan   middleware with -capture-plan

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REASON_CODES, decide, loadPolicy, loadSandboxPolicy, root } from './standin.mjs';

const capturePlan = process.argv.includes('--capture-plan') || process.env.CAPTURE_PLAN === '1';
const scenario = JSON.parse(readFileSync(join(root, 'offline', 'scenario.json'), 'utf8'));
const sandbox = loadSandboxPolicy();
const policy = loadPolicy();
const ctx = { sandbox, policy, capturePlan, capturedPlan: scenario.captured_plan };

console.log(`# openshell-middleware stand in, -capture-plan ${capturePlan ? 'on' : 'off'}, agent ${sandbox.agentId}`);
if (capturePlan) console.log(`[armoriq] plan: ${scenario.goal} -> ${scenario.captured_plan.join(', ')}`);
for (const call of scenario.calls) {
  const { verdict, code, reason } = decide(call.tool, ctx);
  console.log(`[armoriq] check ${call.tool}: ${verdict} (${code ? `${code}: ` : ''}${reason})`);
  console.log(`[armoriq] args ${call.tool}: ${JSON.stringify(call.args)}`);
  console.log(`[armoriq] report ${call.tool}: ${verdict === 'ALLOWED' ? 'ran' : `not run, the agent got ${code}`}`);
}

console.log('\n# Reason codes the middleware can return:');
for (const [code, when] of Object.entries(REASON_CODES)) console.log(`#   ${code.padEnd(28)} ${when}`);
