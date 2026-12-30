// ArmorIQ Cookbook: policy library view (spec 0005). Vanilla JS, no build step.
// Plain language first: cards, a Start here list, and a detail drawer with one main action:
// copy the terminal command when the policy has one, otherwise copy the policy file.
(() => {
  'use strict';

  const ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    check: '<path d="m5 12 5 5L20 7"/>',
    pause: '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>',
    block: '<circle cx="12" cy="12" r="9"/><path d="m4.93 4.93 14.14 14.14"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v4h1"/>',
  };
  const icon = (n, s = 14) =>
    `<svg class="icon" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const $ = (sel, root = document) => root.querySelector(sel);
  const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>').replace(/\*(.+?)\*/g, '<em>$1</em>');

  // Plain words for what a policy does.
  const ACTION = {
    block: { tone: 'bad', icon: 'block', label: 'Blocked', pill: 'Blocked', hint: 'never runs', explain: 'The agent <strong>cannot</strong> do this, whatever it is asked.' },
    hold: { tone: 'warn', icon: 'pause', label: 'Asks first', pill: 'Asks first', hint: 'waits for your OK', explain: 'The agent <strong>stops and waits</strong> until you approve it.' },
    allow: { tone: 'good', icon: 'check', label: 'Allowed', pill: 'Allowed', hint: 'runs freely', explain: 'The agent <strong>can do this</strong> without asking.' },
  };
  const TOOL_WORDS = {
    Bash: 'Shell commands',
    Read: 'Reading files',
    Edit: 'Editing files',
    Write: 'Creating files',
    Grep: 'Searching files',
    Glob: 'Finding files',
    WebFetch: 'Opening web pages',
    WebSearch: 'Web search',
    Skill: 'Skills',
    Agent: 'Sub agents',
    'Policy setting': 'A policy setting',
    'Any other tool': 'Every other tool',
  };
  const toolWord = (t) => (/^mcp/i.test(t) ? 'Connected apps (MCP)' : TOOL_WORDS[t] || t);

  const state = { loaded: false, policies: [], taxonomy: null, q: '', tier: 'all', action: 'all', group: 'all', target: 'all', open: null, item: null };
  const keyOf = (p) => `${p.tier}/${p.id}`;
  const groupLabel = (tier, g) => {
    const hit = (state.taxonomy?.groups?.[tier] || []).find((o) => g in o);
    return hit ? hit[g] : g;
  };
  const groupsFor = (tier) => {
    const tiers = tier === 'all' ? ['starter', 'advanced'] : [tier];
    const seen = new Map();
    for (const t of tiers) for (const o of state.taxonomy?.groups?.[t] || []) {
      const [k, v] = Object.entries(o)[0];
      if (!seen.has(k)) seen.set(k, v);
    }
    return [...seen];
  };

  function matches(p, { ignore } = {}) {
    if (ignore !== 'tier' && state.tier !== 'all' && p.tier !== state.tier) return false;
    if (ignore !== 'action' && state.action !== 'all' && p.action !== state.action) return false;
    if (ignore !== 'group' && state.group !== 'all' && p.group !== state.group) return false;
    if (ignore !== 'target' && state.target !== 'all' && !(p.targets || []).includes(state.target)) return false;
    const q = state.q.trim().toLowerCase();
    if (!q) return true;
    const hay = [p.id, p.title, p.summary, p.why, groupLabel(p.tier, p.group), ...p.applies_to.map(toolWord), ...p.applies_to].join(' ').toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  }

  const badge = (a) => {
    const m = ACTION[a];
    return `<span class="aq-status aq-status--${m.tone}">${icon(m.icon, 12)}<span>${m.label}</span></span>`;
  };

  const card = (p, step) => `<button type="button" class="p-card" data-key="${esc(keyOf(p))}">
      <span class="p-card-top">${badge(p.action)}${step ? `<span class="p-card-step">Step ${step}</span>` : ''}</span>
      <h3>${esc(p.title)}</h3>
      <p>${esc(p.summary)}</p>
      <span class="p-card-foot">${esc(p.applies_to.slice(0, 2).map(toolWord).join(', '))}</span>
    </button>`;

  const pill = (kind, value, text, n) =>
    `<button type="button" class="p-pill" data-filter="${kind}" data-value="${esc(value)}" aria-pressed="${state[kind] === value}">${esc(text)}${n != null ? ` <span class="n">${n}</span>` : ''}</button>`;

  function render() {
    const view = $('#p-view');
    const plugins = Object.values(state.taxonomy?.plugins || {});
    const filtering = state.q.trim() || state.tier !== 'all' || state.action !== 'all' || state.group !== 'all' || state.target !== 'all';
    const list = state.policies.filter((p) => matches(p));
    const count = (kind, v) => state.policies.filter((p) => matches(p, { ignore: kind }) && (kind === 'tier' ? p.tier === v : kind === 'action' ? p.action === v : true)).length;
    const total = (kind) => state.policies.filter((p) => matches(p, { ignore: kind })).length;

    let body = '';
    if (!list.length) {
      body = `<div class="aq-page-state"><span class="ps-icon">${icon('search', 18)}</span><h2>No policies match</h2><p>Try a different word, or clear the filters.</p></div>`;
    } else if (!filtering) {
      const byId = new Map(state.policies.filter((p) => p.tier === 'starter').map((p) => [p.id, p]));
      const start = (state.taxonomy?.start_here || []).map((id) => byId.get(id)).filter(Boolean);
      body =
        `<section class="p-section"><h2>New here? Start with these</h2><p>Six simple policies, in the order we suggest adopting them.</p><div class="p-grid">${start.map((p, i) => card(p, i + 1)).join('')}</div></section>` +
        ['starter', 'advanced']
          .map((t) => {
            const startIds = new Set(start.map((p) => p.id));
            const items = state.policies.filter((p) => p.tier === t && !(t === 'starter' && startIds.has(p.id)));
            return `<section class="p-section"><h2>${t === 'starter' ? 'More starter policies' : 'Advanced policies'}</h2><p>${
              t === 'starter' ? 'Simple, one job each. Good for any team.' : 'Targeted rules for teams that let agents run on their own.'
            }</p><div class="p-grid">${items.map((p) => card(p)).join('')}</div></section>`;
          })
          .join('');
    } else {
      body = `<div class="p-grid">${list.map((p) => card(p)).join('')}</div>`;
    }

    view.innerHTML = `
      <header class="p-hero">
        <span class="eyebrow">ArmorIQ Tools · tools.armoriq.ai</span>
        <h1>Policies for ArmorIQ Tools</h1>
        <p>A collection of ready made policies for the coding agent plugins (ArmorClaude, ArmorCodex, ArmorOpencode, ArmorAntiGravity). Browse them, take inspiration, and copy any you like into your own setup. They are separate from the SDK recipes.</p>
        <div class="p-works"><span>Works with</span>${plugins.map((n) => `<span class="aq-chip aq-chip--md">${esc(n)}</span>`).join('')}</div>
      </header>
      <div class="p-controls">
        <div class="p-control-row">
          <label class="aq-search"><span class="icon-slot">${icon('search', 14)}</span><input id="p-search" type="search" placeholder="Search policies" value="${esc(state.q)}" autocomplete="off" aria-label="Search policies"></label>
          <div class="aq-segmented" role="radiogroup" aria-label="Level">
            ${[['all', 'All levels'], ['starter', 'Starter'], ['advanced', 'Advanced']].map(([v, t]) => `<button type="button" role="radio" data-filter="tier" data-value="${v}" aria-checked="${state.tier === v}">${t}</button>`).join('')}
          </div>
          <div class="aq-segmented" role="radiogroup" aria-label="What happens">
            ${[['all', 'Any'], ...Object.entries(ACTION).filter(([k]) => count('action', k) > 0 || state.action === k).map(([k, m]) => [k, m.pill])].map(([v, t]) => `<button type="button" role="radio" data-filter="action" data-value="${v}" aria-checked="${state.action === v}">${t}</button>`).join('')}
          </div>
          ${filtering ? `<button type="button" class="link-button" id="p-clear">Clear all (${list.length} shown)</button>` : ''}
        </div>
        <div class="p-pills p-targets" role="group" aria-label="Works on"><span class="p-ctl-label">Works on</span>
          ${pill('target', 'all', 'Everything', total('target'))}${(state.taxonomy?.targets || []).map((t) => [t, state.policies.filter((p) => matches(p, { ignore: 'target' }) && (p.targets || []).includes(t.id)).length]).filter(([t, n]) => n > 0 || state.target === t.id).map(([t, n]) => pill('target', t.id, t.label, n)).join('')}
        </div>
      </div>
      ${body}`;
    const s = $('#p-search');
    if (state.refocus) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); state.refocus = false; }
  }

  // ───────── detail drawer ─────────
  // What to say under the terminal command. The command is for ArmorClaude (Claude Code) only:
  // the other plugins have no command that takes a full policy. "stage" swaps the whole local policy, so it says so.
  const TERMINAL_NOTE = {
    add: 'Paste it into Claude Code with ArmorClaude installed. It adds to the rules you already have. ArmorClaude shows the change first, then type <code>/armor yes</code> to apply it.',
    default: 'Paste it into Claude Code with ArmorClaude installed. It changes what happens to every tool call your other rules do not cover. ArmorClaude shows the change first, then type <code>/armor yes</code> to apply it.',
    stage: 'Paste it into Claude Code with ArmorClaude installed. ArmorClaude shows the change first, then type <code>/armor yes</code> to apply it. <strong>It replaces the rules you have now</strong>, so check the change before you say yes.',
  };
  const section = (title, inner) => `<section class="p-section"><h3>${title}</h3>${inner}</section>`;
  const copyButton = (what, label, primary) => `<button type="button" class="aq-button aq-button--${primary ? 'primary' : 'secondary'} aq-button--sm" data-copy="${what}" data-label="${label}">${icon('clipboard', 14)}<span>${label}</span></button>`;

  function closeDrawer({ push = true } = {}) {
    state.open = null;
    $('#p-drawer-root').innerHTML = '';
    if (push) history.replaceState(null, '', '#/policies');
    state.opener?.focus();
  }

  async function openDrawer(key, { push = true } = {}) {
    const [tier, id] = key.split('/');
    state.open = key;
    if (push) history.replaceState(null, '', '#/policies/' + key);
    let p;
    try {
      const r = await fetch(`/api/policy-item/${encodeURIComponent(tier)}/${encodeURIComponent(id)}`);
      if (!r.ok) throw new Error();
      p = await r.json();
    } catch {
      return closeDrawer({ push });
    }
    if (state.open !== key) return;
    state.item = p;
    const a = ACTION[p.action];
    const t = p.terminal || { ok: false, reason: '' };
    let yamlHtml = esc(p.yaml || '');
    if (p.yaml && window.hljs) { try { yamlHtml = window.hljs.highlight(p.yaml, { language: 'yaml' }).value; } catch {} }
    $('#p-drawer-root').innerHTML = `
      <div class="p-backdrop" data-close></div>
      <aside class="p-drawer" role="dialog" aria-modal="true" aria-label="${esc(p.title)}">
        <div class="p-drawer-head">${badge(p.action)}<button type="button" class="aq-button aq-button--ghost aq-button--sm aq-button--icon" data-close aria-label="Close">${icon('x', 16)}</button></div>
        <div class="p-drawer-body">
          <div><h2>${esc(p.title)}</h2><p class="p-lede">${esc(p.summary)}</p></div>
          <div class="p-explain"><span class="legend-icon legend-icon--${a.tone}">${icon(a.icon, 16)}</span><div>${a.explain}<br>${esc(p.why)}.</div></div>
          ${t.ok ? section('Add it in Claude Code', `
            <div class="p-code p-code--wrap"><pre><code>${esc(t.command)}</code></pre></div>
            <div class="p-actions">${copyButton('terminal', 'Copy command', true)}</div>
            <p class="p-after">${TERMINAL_NOTE[t.mode]}</p>
            <p class="p-after">This command works in Claude Code only. For ArmorCodex, ArmorOpencode and ArmorAntiGravity, use the policy file below.</p>`) : ''}
          ${p.yaml ? section(t.ok ? 'Or paste it in the ArmorIQ console' : 'Paste it in the ArmorIQ console', `
            <div class="p-code p-code--tall"><pre><code class="hljs">${yamlHtml}</code></pre></div>
            <div class="p-actions">${copyButton('yaml', 'Copy policy file', !t.ok)}</div>
            <p class="p-after">Go to <strong>Policies, New policy</strong>, open the <strong>YAML</strong> tab, paste it and press <strong>Check</strong>. Keep it on <strong>Watch only</strong> for a few days before you activate it.${t.ok ? '' : ` ${esc(t.reason)}`}</p>`)
            : section('Set it up in the ArmorIQ console', `
            <p class="p-after">This one is a setting, not a pasted policy, so there is nothing to copy.</p>
            <ol class="p-steps">${p.rule_builder.map((s) => `<li>${md(s)}</li>`).join('')}</ol>`)}
          <dl class="p-facts">
            <dt>Covers</dt><dd>${esc(p.applies_to.map(toolWord).join(', '))}</dd>
            <dt>Works on</dt><dd>${esc((p.targets || []).map((id) => (state.taxonomy?.targets || []).find((t) => t.id === id)?.label || 'General').join(', '))}</dd>
            <dt>Level</dt><dd>${p.tier === 'starter' ? 'Starter' : 'Advanced'} · ${esc(groupLabel(p.tier, p.group))}</dd>
            <dt>Name</dt><dd><code>${esc(p.id)}</code></dd>
            ${p.other_agents ? `<dt>Other plugins</dt><dd>${md(p.other_agents.charAt(0).toUpperCase() + p.other_agents.slice(1))}</dd>` : ''}
          </dl>
        </div>
      </aside>`;
    $('.p-drawer [data-close]').focus();
  }

  // ───────── mode toggle (Recipes | Policies) ─────────
  async function setMode(mode, { push = true } = {}) {
    const pol = mode === 'policies';
    $('#recipes-shell').hidden = pol;
    $('#policies-shell').hidden = !pol;
    document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
    document.title = pol ? 'ArmorIQ Tools Policies' : 'ArmorIQ Cookbook';
    if (!pol) {
      if (push && location.hash.startsWith('#/policies')) history.replaceState(null, '', location.pathname);
      closeDrawer({ push: false });
      return;
    }
    if (push && !location.hash.startsWith('#/policies')) history.replaceState(null, '', '#/policies');
    if (!state.loaded) {
      try {
        const data = await (await fetch('/api/policies')).json();
        state.policies = data.policies;
        state.taxonomy = data.taxonomy;
        state.loaded = true;
      } catch (e) {
        $('#p-view').innerHTML = `<div class="aq-page-state aq-page-state--error"><h2>Could not load policies</h2><p>${esc(e)}</p></div>`;
        return;
      }
    }
    render();
    const m = location.hash.match(/^#\/policies\/([^/]+\/[^/]+)$/);
    if (m) {
      let key = null;
      try { key = decodeURIComponent(m[1]); } catch { /* a broken link just opens the list */ }
      if (key) openDrawer(key, { push: false });
    }
  }

  function bind() {
    document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
    const root = $('#policies-shell');
    root.addEventListener('input', (e) => {
      if (e.target.id !== 'p-search') return;
      state.q = e.target.value;
      state.refocus = true;
      render();
    });
    root.addEventListener('change', (e) => { if (e.target.id === 'p-topic') { state.group = e.target.value; render(); } });
    root.addEventListener('click', async (e) => {
      const f = e.target.closest('[data-filter]');
      if (f) {
        state[f.dataset.filter] = f.dataset.value;
        if (f.dataset.filter === 'tier' && !groupsFor(state.tier).some(([k]) => k === state.group)) state.group = 'all';
        return render();
      }
      if (e.target.id === 'p-clear') { state.q = ''; state.tier = 'all'; state.action = 'all'; state.group = 'all'; state.target = 'all'; return render(); }
      if (e.target.closest('[data-close]')) return closeDrawer();
      const c = e.target.closest('[data-key]');
      if (c) { state.opener = c; return openDrawer(c.dataset.key); }
      const cp = e.target.closest('[data-copy]');
      if (cp) {
        const label = cp.querySelector('span');
        const text = cp.dataset.copy === 'terminal' ? state.item.terminal.command : state.item.yaml;
        try { await navigator.clipboard.writeText(text); label.textContent = 'Copied'; } catch { label.textContent = 'Copy failed'; }
        setTimeout(() => (label.textContent = cp.dataset.label), 1600);
      }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.open) closeDrawer(); });
    $('#brand-home').addEventListener('click', () => { if (!$('#policies-shell').hidden) setMode('recipes'); });
    window.addEventListener('hashchange', () => {
      if (location.hash.startsWith('#/policies') && $('#policies-shell').hidden) setMode('policies', { push: false });
    });
  }

  window.addEventListener('DOMContentLoaded', () => {
    bind();
    if (location.hash.startsWith('#/policies')) setMode('policies', { push: false });
  });
})();
