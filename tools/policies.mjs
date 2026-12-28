// Policy library loader (spec 0005). Reads policies/<tier>/<group>/<id>.yaml.
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { root } from './recipes.mjs';

export const POLICY_DIR = path.join(root, 'policies');

export function loadPolicies() {
  const out = [];
  if (!fs.existsSync(POLICY_DIR)) return out;
  for (const tier of fs.readdirSync(POLICY_DIR)) {
    const tdir = path.join(POLICY_DIR, tier);
    if (!fs.statSync(tdir).isDirectory()) continue;
    for (const group of fs.readdirSync(tdir)) {
      const gdir = path.join(tdir, group);
      if (!fs.statSync(gdir).isDirectory()) continue;
      for (const f of fs.readdirSync(gdir).filter((x) => x.endsWith('.yaml'))) {
        out.push(yaml.load(fs.readFileSync(path.join(gdir, f), 'utf8')));
      }
    }
  }
  return out.sort((a, b) => a.tier.localeCompare(b.tier) || a.group.localeCompare(b.group) || a.id.localeCompare(b.id));
}

export function loadPolicyTaxonomy() {
  return yaml.load(fs.readFileSync(path.join(root, 'schema', 'policy-taxonomy.yaml'), 'utf8'));
}
