// Offline mode: run the real agent with no API keys and no network.
//
//   npm run demo:offline
//
// Node loads this file first (node --import). It swaps @armoriq/sdk for offline/armoriq-sdk.mjs, which decides
// allow, hold, or block from policy.yaml. src/agent.js runs unchanged. OFFLINE_APPROVAL=reject rejects every held call.

import { register } from 'node:module';

process.env.ARMORIQ_API_KEY ??= 'offline';
process.env.USER_EMAIL ??= 'you@example.com';

register('./hooks.mjs', import.meta.url);

console.log('[offline] No API keys or network: ArmorIQ is a local stand-in.\n');
