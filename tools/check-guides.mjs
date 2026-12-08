#!/usr/bin/env node
// Fails when a recipe guide uses a retired console page name.
// Only the bold page name is checked, so API names such as flushObservability are left alone.
// Add a line to RETIRED when the console renames a page.

import { readFileSync } from 'node:fs';
import { repoFiles } from './recipes.mjs';

const RETIRED = [
  { pattern: /\*\*Observability\*\*|\bObservability table\b/, use: 'Activity' },
  { pattern: /\*\*Approvals\*\*/, use: 'Held actions' },
];

let problems = 0;
for (const file of repoFiles('recipes/').filter((f) => f.endsWith('.md'))) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      for (const { pattern, use } of RETIRED) {
        if (pattern.test(line)) {
          problems++;
          console.log(`${file}:${i + 1}: retired console page name, say "${use}" instead`);
        }
      }
    });
}

if (problems > 0) {
  console.log(`\n${problems} retired page name${problems === 1 ? '' : 's'} in recipe guides`);
  process.exit(1);
}
console.log('ok    recipe guides use current console page names');
