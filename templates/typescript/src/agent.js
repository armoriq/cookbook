// A minimal ArmorIQ agent: plan, check each tool call against policy, run what is allowed, report.
// TODO: replace the three demo tools with your real tools (an MCP server, an API, a framework agent).
// The lifecycle below is the one every SDK recipe follows: startPlan, check, execute, report, completePlan.

import dotenv from 'dotenv';
import { ArmorIQClient } from '@armoriq/sdk';

dotenv.config();

const apiKey = process.env.ARMORIQ_API_KEY;
if (!apiKey) {
  console.error('[ERROR] ARMORIQ_API_KEY is required. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

const mcp = process.env.MCP_NAME || 'demo';
const userEmail = process.env.USER_EMAIL || 'you@example.com';
const armoriq = new ArmorIQClient({ apiKey });
await armoriq.bootstrap();

// mode "sdk": ArmorIQ decides allow, hold, or block. This process runs the approved call itself.
const session = armoriq.forUser(userEmail).startSession({ mode: 'sdk', defaultMcpName: mcp, validitySeconds: 600 });

// TODO: your real tools. These stand-ins just return a value.
const tools = {
  read_record: async () => ({ id: 1, status: 'open' }),
  update_record: async () => ({ id: 1, status: 'closed' }),
  delete_record: async () => ({ deleted: true }),
};

const plan = [
  { name: `${mcp}__read_record`, args: { id: 1 }, description: 'Read a record' },
  { name: `${mcp}__update_record`, args: { id: 1, status: 'closed' }, description: 'Change a record' },
  { name: `${mcp}__delete_record`, args: { id: 1 }, description: 'Delete a record' },
];

const token = await session.startPlan(plan, `Template session for ${userEmail}`);

for (const call of plan) {
  const action = call.name.slice(call.name.indexOf('__') + 2);
  const decision = await session.check(call.name, call.args, userEmail);

  if (!decision.allowed) {
    // hold: a person approves in the ArmorIQ console, then you run the call. block: it never runs.
    // TODO: for a live hold, wait with session.awaitApproval(decision.delegationId, { userEmail }) and run only on approval.
    console.log(`${decision.action === 'hold' ? '[HELD]' : '[BLOCKED]'} ${call.name}: ${decision.reason}`);
    continue;
  }

  const result = await tools[action](call.args);
  await session.report(call.name, call.args, result, { status: 'success' });
  console.log(`[ALLOWED] ${call.name}:`, JSON.stringify(result));
}

await session.flushObservability();
if (token?.planId) await armoriq.completePlan(token.planId).catch(() => {});
console.log('\nDONE');
