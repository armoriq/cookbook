#!/usr/bin/env node
// One off importer: turns armoriq-cookbook-all-policies.md into policies/<tier>/<group>/<id>.yaml.
// Usage: node tools/import-policies.mjs <path-to-markdown>
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { root } from './recipes.mjs';

const src = process.argv[2];
if (!src) { console.error('Usage: node tools/import-policies.mjs <markdown file>'); process.exit(1); }
const lines = fs.readFileSync(src, 'utf8').split('\n');
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const FIX = { mcp: 'MCP', env: '.env', ssh: 'SSH', aws: 'AWS', gcloud: 'gcloud', sudo: 'sudo', npm: 'npm', rm: 'rm', rf: 'rf', chmod: 'chmod', chown: 'chown', tfstate: 'tfstate', api: 'API', ci: 'CI', sql: 'SQL', db: 'DB', url: 'URL', kubeconfig: 'kubeconfig', http: 'HTTP', dns: 'DNS' };
const humanize = (id) => { const s = id.split('-').map((w) => FIX[w] || w).join(' '); return s.charAt(0).toUpperCase() + s.slice(1); };

let tier = null, group = null;
const entries = [];
let cur = null;
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  if (/^# Starter policies/.test(l)) { tier = 'starter'; group = null; continue; }
  if (/^# Advanced policies/.test(l)) { tier = 'advanced'; group = null; continue; }
  const g = l.match(/^## (.+)/);
  if (g) { group = g[1].trim() === 'How to use these' ? null : g[1].trim(); cur = null; continue; }
  const h = l.match(/^### (.+)/);
  if (h && tier && group) { cur = { id: h[1].trim(), tier, group: slug(group), body: [] }; entries.push(cur); continue; }
  if (cur) cur.body.push(l);
}

const out = path.join(root, 'policies');
fs.rmSync(out, { recursive: true, force: true });
for (const e of entries) {
  const b = e.body.join('\n');
  const summary = b.split('\n').find((x) => x.trim() && !x.startsWith('**') && !x.startsWith('*'))?.trim() || '';
  const field = (n) => (b.match(new RegExp(`\\*\\*${n}:\\*\\*\\s*(.+?)\\s*$`, 'm')) || [])[1] || '';
  const actionText = field('Action').toLowerCase();
  const action = actionText.startsWith('block') ? 'block' : actionText.startsWith('hold') ? 'hold' : 'allow';
  const applies = field('Applies to').split(/,\s*|\s+plus\s+/).map((x) => x.trim().replace(/^plus /, '')).filter(Boolean);
  const rb = [];
  const rbStart = b.indexOf('**Rule builder**');
  if (rbStart >= 0) {
    const seg = b.slice(rbStart).split(/\n\*\*YAML/)[0];
    for (const m of seg.matchAll(/^\d+\.\s+(.+)$/gm)) rb.push(m[1].trim());
  }
  const ym = b.match(/```yaml\n([\s\S]*?)```/);
  const other = (b.match(/^\*Other agents:\*\s*(.+)$/m) || [])[1];
  const entry = {
    id: e.id,
    title: humanize(e.id),
    summary,
    action,
    tier: e.tier,
    group: e.group,
    applies_to: applies,
    why: field('Why'),
    setting: !ym,
    rule_builder: rb,
  };
  if (ym) entry.yaml = ym[1];
  if (other) entry.other_agents = other.trim();
  const dir = path.join(out, e.tier, e.group);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${e.id}.yaml`), yaml.dump(entry, { lineWidth: -1, noRefs: true }));
}
console.log(`Wrote ${entries.length} policies to policies/`);
