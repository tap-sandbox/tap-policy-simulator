import { buildDomain, isCatchAll, scenarios, UNKNOWN_INITIATOR, UNLISTED_ASSET, type Domain } from './domain';
import { describeEndpoint, ruleMatches } from './evaluate';
import { type Endpoint, type Policy, type Transaction } from './types';
import { endpointKey, fmtAmount, isAny, isAnyEndpoint } from './util';

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

export interface Finding {
  id: string;
  severity: Severity;
  category: string;
  title: string;
  detail: string;
  ruleIndexes: number[];
  /** Number of generated scenarios that showed this issue (0 for static checks). */
  count: number;
  example?: Transaction;
}

export interface GapOptions {
  /** Amount at/above which a transfer is considered "large". Default: derived from the policy. */
  highAmount?: number;
  /** Regex source for vault names treated as quarantine / cold storage. */
  sensitivePattern?: string;
  /** Safety cap on generated scenarios. */
  maxScenarios?: number;
  label?: (id: string) => string;
}

export interface GapReport {
  findings: Finding[];
  scenarioCount: number;
  truncated: boolean;
  durationMs: number;
  highAmount: number;
  domain: Domain;
  ruleFirstHits: number[];
  outcomeCounts: Record<string, number>;
}

/** Plain words shown in Find gaps. Matched as case-insensitive substrings of vault names. */
export const DEFAULT_SENSITIVE_WORDS = 'quarantine, cold, frozen, suspended, escrow, segregated, deep storage, offline';

/**
 * Turn a comma-separated word list into a regex source. Empty input returns ''
 * so callers can fall back to {@link DEFAULT_SENSITIVE}. Spaces in a phrase
 * also match a hyphen ("deep storage" matches "deep-storage").
 */
export function wordsToSensitivePattern(input: string): string {
  const words = input.split(',').map((w) => w.trim()).filter(Boolean);
  if (!words.length) return '';
  return words
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s-]+'))
    .join('|');
}

export const DEFAULT_SENSITIVE = wordsToSensitivePattern(DEFAULT_SENSITIVE_WORDS);

/** Default "large transfer" amount: the lowest amount at which the policy itself asks for approvals; else the largest threshold; else 10,000. */
export function defaultHighAmount(policy: Policy): number {
  const rules = policy.rules.filter((r) => r.txType === 'TRANSFER' && !r.disabled);
  const appr = rules.filter((r) => r.action === 'REQUIRE_APPROVAL' && r.amountMin > 0).map((r) => r.amountMin);
  if (appr.length) return Math.min(...appr);
  const th = rules.flatMap((r) => [r.amountMin, r.amountMax ?? 0]).filter((n) => n > 0);
  return th.length ? Math.max(...th) : 10_000;
}

interface Agg {
  count: number;
  example: Transaction;
  extra: Set<string>;
}

export function findGaps(policy: Policy, opts: GapOptions = {}): GapReport {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const label = opts.label ?? ((id: string) => id);
  const rules = policy.rules;
  const domain = buildDomain(policy);
  const highAmount = opts.highAmount ?? defaultHighAmount(policy);
  const sensitive = new RegExp(opts.sensitivePattern || DEFAULT_SENSITIVE, 'i');
  const maxScenarios = opts.maxScenarios ?? 400_000;
  const isSensitive = (e: Endpoint) => !isCatchAll(e.id) && !isAny(e.id) && (sensitive.test(e.id) || sensitive.test(label(e.id)));
  const ep = (e: Endpoint) => describeEndpoint(e, label);

  const firstHits = new Array(rules.length).fill(0);
  const anyHits = new Array(rules.length).fill(0);
  const shadowedBy: Map<number, Set<number>>[] = [];
  const shadowExample: (Transaction | undefined)[] = [];
  const aggs = new Map<string, Agg>();
  const outcomeCounts: Record<string, number> = {};
  const bump = (key: string, tx: Transaction, extra?: string, preferLarger = false) => {
    let a = aggs.get(key);
    if (!a) {
      a = { count: 0, example: tx, extra: new Set() };
      aggs.set(key, a);
    }
    a.count++;
    if (preferLarger && tx.amount > a.example.amount && tx.amount < domain.large) a.example = tx;
    if (extra) a.extra.add(extra);
  };
  // route coverage: key = route (no amount) -> covered amounts / uncovered amounts
  const routeCov = new Map<string, { covered: number; uncovered: number; example: Transaction; uncoveredAmounts: Set<number> }>();

  let n = 0;
  let truncated = false;
  const active = rules.map((r) => !r.disabled && r.txType === 'TRANSFER');
  for (const tx of scenarios(domain)) {
    if (n >= maxScenarios) {
      truncated = true;
      break;
    }
    n++;
    let first = -1;
    for (let i = 0; i < rules.length; i++) {
      if (!active[i] || !ruleMatches(rules[i], tx)) continue;
      anyHits[i]++;
      if (first === -1) {
        first = i;
        firstHits[i]++;
      } else {
        let m = shadowedBy[i];
        if (!m) m = shadowedBy[i] = new Map();
        if (!m.has(first)) m.set(first, new Set());
        if (!shadowExample[i]) shadowExample[i] = tx;
      }
    }
    const rule = first >= 0 ? rules[first] : null;
    const outcome = rule ? rule.action : 'DEFAULT_BLOCK';
    outcomeCounts[outcome] = (outcomeCounts[outcome] ?? 0) + 1;
    const allowed = outcome === 'ALLOW';

    // Catch-all probes
    if (tx.initiator === UNKNOWN_INITIATOR && (allowed || outcome === 'REQUIRE_APPROVAL')) bump(`unknown-init|${first}|${outcome}`, tx, undefined, true);
    if (tx.dstAddressType === 'ONE_TIME' && allowed) bump(`onetime|${first}`, tx, undefined, true);
    if (tx.asset === UNLISTED_ASSET && allowed) bump(`unlisted|${first}`, tx);
    // Amount checks
    if (allowed && tx.amount >= domain.large) bump(`unlimited|${first}`, tx);
    else if (allowed && tx.amount >= highAmount) bump(`large-allow|${first}`, tx, undefined, true);
    if (outcome === 'REQUIRE_APPROVAL' && rule && rule.approvals <= 1 && tx.amount >= highAmount) bump(`single-approver|${first}`, tx, undefined, true);
    // Sensitive vaults
    if (allowed && isSensitive(tx.source)) bump(`sens-out|${first}|${endpointKey(tx.source)}`, tx, undefined, true);
    if (allowed && isSensitive(tx.destination)) bump(`sens-in|${first}|${endpointKey(tx.destination)}`, tx, undefined, true);
    // Coverage of "known" routes
    if (!isCatchAll(tx.initiator) && !isCatchAll(tx.asset) && !isCatchAll(tx.source.id) && !isCatchAll(tx.destination.id)) {
      const rk = `${tx.initiator}|${endpointKey(tx.source)}|${endpointKey(tx.destination)}|${tx.dstAddressType}|${tx.asset}`;
      let rc = routeCov.get(rk);
      if (!rc) routeCov.set(rk, (rc = { covered: 0, uncovered: 0, example: tx, uncoveredAmounts: new Set() }));
      if (outcome === 'DEFAULT_BLOCK') {
        if (rc.uncovered === 0) rc.example = tx;
        rc.uncovered++;
        rc.uncoveredAmounts.add(tx.amount);
      } else rc.covered++;
    }
  }

  const findings: Finding[] = [];
  const push = (f: Omit<Finding, 'id'>) => findings.push({ ...f, id: `f${findings.length + 1}` });
  const rn = (i: number) => (i >= 0 ? `Rule ${i + 1} "${rules[i].name}"` : 'no rule (default block)');

  for (const [key, a] of aggs) {
    if (key.startsWith('large-allow|') && aggs.has(key.replace('large-allow', 'unlimited'))) continue;
    const [kind, firstS, extra] = key.split('|');
    const ri = Number(firstS);
    const r = rules[ri];
    const tx = a.example;
    switch (kind) {
      case 'unknown-init':
        push({
          severity: extra === 'ALLOW' ? 'critical' : 'medium',
          category: 'Unknown initiator',
          title: extra === 'ALLOW' ? `Anyone, including an initiator not named in any rule, can move funds without approval via ${rn(ri)}` : `An initiator not named in any rule can start transfers via ${rn(ri)} (approval still required)`,
          detail: `${rn(ri)} accepts any initiator. A user, service or group you did not anticipate (for example a newly created one) would be ${extra === 'ALLOW' ? 'auto-allowed' : 'stopped only by approvers'}. Consider naming explicit users/groups.`,
          ruleIndexes: [ri],
          count: a.count,
          example: tx,
        });
        break;
      case 'onetime':
        push({
          severity: 'high',
          category: 'One-time address',
          title: `Transfers to one-time (non-whitelisted) addresses are auto-allowed by ${rn(ri)}`,
          detail: `${rn(ri)} allows transfers to a one-time address with no approval, e.g. ${fmtAmount(tx.amount)} ${tx.asset}. One-time addresses bypass the whitelist, so these usually need approval or a block.`,
          ruleIndexes: [ri],
          count: a.count,
          example: tx,
        });
        break;
      case 'unlisted':
        push({
          severity: 'low',
          category: 'Unlisted asset',
          title: `${rn(ri)} also allows assets not named anywhere in the policy`,
          detail: `The rule applies to any asset, so assets added to the workspace later are covered automatically. Make sure that is intended.`,
          ruleIndexes: [ri],
          count: a.count,
          example: tx,
        });
        break;
      case 'unlimited': {
        const external = tx.destination.type !== 'VAULT';
        const broad = r.initiators.some(isAny) || r.destinations.some(isAnyEndpoint);
        push({
          severity: broad || external ? 'critical' : 'high',
          category: 'Unlimited amount',
          title: `${rn(ri)} auto-allows transfers of any size (no upper limit)`,
          detail: `A transfer of ${fmtAmount(tx.amount)} ${tx.asset} from ${ep(tx.source)} to ${ep(tx.destination)} is allowed with no approval. Add a maximum to the rule or place an approval / block rule for large amounts above it.`,
          ruleIndexes: [ri],
          count: a.count,
          example: tx,
        });
        break;
      }
      case 'large-allow':
        push({
          severity: 'medium',
          category: 'Large amount, no approval',
          title: `${rn(ri)} auto-allows large transfers (≥ ${fmtAmount(highAmount)}) without approval`,
          detail: `Example: ${fmtAmount(tx.amount)} ${tx.asset} from ${ep(tx.source)} to ${ep(tx.destination)} by ${label(tx.initiator)}. Elsewhere in the policy this amount needs approval.`,
          ruleIndexes: [ri],
          count: a.count,
          example: tx,
        });
        break;
      case 'single-approver':
        push({
          severity: 'medium',
          category: 'Single approver',
          title: `${rn(ri)} lets large transfers through with a single approval`,
          detail: `Transfers of ${fmtAmount(highAmount)} or more need only one approver. A single compromised or coerced approver could release them; consider 2 or more.`,
          ruleIndexes: [ri],
          count: a.count,
          example: tx,
        });
        break;
      case 'sens-out':
      case 'sens-in': {
        const vault = kind === 'sens-out' ? tx.source : tx.destination;
        push({
          severity: 'high',
          category: 'Quarantine / cold vault',
          title: `Funds can move ${kind === 'sens-out' ? 'out of' : 'into'} "${label(vault.id)}" without approval (${rn(ri)})`,
          detail: `"${label(vault.id)}" looks like a quarantine / cold / restricted vault, but ${rn(ri)} auto-allows transfers ${kind === 'sens-out' ? 'from' : 'to'} it, e.g. ${kind === 'sens-out' ? 'to ' + ep(tx.destination) : 'from ' + ep(tx.source)}. Check that this path is intended.`,
          ruleIndexes: [ri],
          count: a.count,
          example: tx,
        });
        break;
      }
    }
  }

  // Shadowed / never-used rules
  rules.forEach((r, i) => {
    if (r.disabled || r.txType !== 'TRANSFER') return;
    if (firstHits[i] > 0) return;
    if (anyHits[i] > 0) {
      const by = [...(shadowedBy[i]?.keys() ?? [])].sort((a, b) => a - b);
      push({
        severity: 'medium',
        category: 'Shadowed rule',
        title: `Rule ${i + 1} "${r.name}" can never take effect`,
        detail: `Every generated transaction it covers is caught first by ${by.map((b) => `Rule ${b + 1}`).join(', ')}. Its ${r.action === 'REQUIRE_APPROVAL' ? 'approval requirement' : r.action === 'BLOCK' ? 'block' : 'allow'} is dead code. Move it above or narrow the earlier rule.`,
        ruleIndexes: [i, ...by],
        count: anyHits[i],
        example: shadowExample[i],
      });
    } else {
      const reason = r.amountMax !== null && r.amountMax < r.amountMin ? ' Its maximum amount is below its minimum.' : r.sources.some((s) => s.type === 'TAG') || r.destinations.some((s) => s.type === 'TAG') ? ' It uses tags, which are not simulated.' : '';
      push({
        severity: 'low',
        category: 'Unreachable rule',
        title: `Rule ${i + 1} "${r.name}" matched none of the generated transactions`,
        detail: `No combination of the initiators, accounts, assets and amounts found in the policy reaches this rule.${reason} Check its fields.`,
        ruleIndexes: [i],
        count: 0,
      });
    }
  });

  // Broad wildcard allow rules (static)
  rules.forEach((r, i) => {
    if (r.disabled || r.txType !== 'TRANSFER' || r.action !== 'ALLOW') return;
    const anySrc = r.sources.some(isAnyEndpoint);
    const anyDst = r.destinations.some(isAnyEndpoint);
    if (!anySrc || !anyDst) return;
    const anyInit = r.initiators.some(isAny);
    const anyAsset = r.assets.some(isAny);
    push({
      severity: anyInit && anyAsset && r.amountMax === null ? 'critical' : 'high',
      category: 'Broad wildcard',
      title: `Rule ${i + 1} "${r.name}" allows any source to any destination`,
      detail: `Source and destination are both "any"${anyInit ? ', the initiator is anyone' : ''}${anyAsset ? ', the asset is any' : ''}, and the amount range is ${fmtAmount(r.amountMin)} to ${fmtAmount(r.amountMax)} with no approval. Wildcard allow rules are the most common cause of unintended transfers.`,
      ruleIndexes: [i],
      count: firstHits[i],
    });
  });

  // Partial coverage & uncovered routes (route = source -> destination pair)
  const pairs = new Map<string, { covered: boolean; partialCombos: number; amounts: Set<number>; partialExample?: Transaction; uncoveredExample?: Transaction }>();
  for (const rc of routeCov.values()) {
    const pk = `${endpointKey(rc.example.source)}|${endpointKey(rc.example.destination)}|${rc.example.dstAddressType}`;
    let p = pairs.get(pk);
    if (!p) pairs.set(pk, (p = { covered: false, partialCombos: 0, amounts: new Set() }));
    if (rc.covered > 0) p.covered = true;
    if (rc.covered > 0 && rc.uncovered > 0) {
      p.partialCombos++;
      rc.uncoveredAmounts.forEach((x) => p!.amounts.add(x));
      p.partialExample ??= rc.example;
    }
    if (rc.uncovered > 0) p.uncoveredExample ??= rc.example;
  }
  const uncoveredBySource = new Map<string, { src: Endpoint; dests: Endpoint[]; example: Transaction }>();
  for (const p of pairs.values()) {
    if (p.partialCombos && p.partialExample) {
      const amts = [...p.amounts].sort((a, b) => a - b);
      const ex = p.partialExample;
      push({
        severity: 'low',
        category: 'Partial coverage',
        title: `${ep(ex.source)} → ${ep(ex.destination)} is covered only at some amounts`,
        detail: `For ${p.partialCombos} initiator/asset combination(s) this route matches a rule at some amounts but falls to the default block at others (e.g. ${amts.slice(0, 4).map(fmtAmount).join(', ')}${amts.length > 4 ? ', …' : ''}). Usually a gap between amount bands, or a band that stops early.`,
        ruleIndexes: [],
        count: p.partialCombos,
        example: ex,
      });
    }
    if (!p.covered && p.uncoveredExample) {
      const ex = p.uncoveredExample;
      const k = endpointKey(ex.source);
      const g = uncoveredBySource.get(k) ?? { src: ex.source, dests: [], example: ex };
      g.dests.push(ex.destination);
      uncoveredBySource.set(k, g);
    }
  }
  for (const g of uncoveredBySource.values()) {
    const names = g.dests.map(ep);
    push({
      severity: 'info',
      category: 'Uncovered route',
      title: `${ep(g.src)} → ${names.length} destination(s) with no rule (blocked by default)`,
      detail: `No rule covers transfers from ${ep(g.src)} to: ${names.slice(0, 12).join(', ')}${names.length > 12 ? `, +${names.length - 12} more` : ''}. Fireblocks would reject them. That is safe, but check that no legitimate flow (sweeps, top-ups, withdrawals) needs one of these paths.`,
      ruleIndexes: [],
      count: names.length,
      example: g.example,
    });
  }

  // Not simulated
  rules.forEach((r, i) => {
    if (r.disabled) return;
    if (r.txType !== 'TRANSFER')
      push({ severity: 'info', category: 'Not simulated', title: `Rule ${i + 1} "${r.name}" (${r.txType}) is not simulated`, detail: 'Only plain transfers are simulated. Contract calls, raw signing, typed messages and other types are listed but not evaluated.', ruleIndexes: [i], count: 0 });
    else if (r.velocity)
      push({ severity: 'info', category: 'Not simulated', title: `Rule ${i + 1} "${r.name}" has a time-window (velocity) limit that is not simulated`, detail: 'Its amount is compared per transaction only. Cumulative limits over a period are not modelled.', ruleIndexes: [i], count: firstHits[i] });
  });

  const order = (s: Severity) => SEVERITIES.indexOf(s);
  findings.sort((a, b) => order(a.severity) - order(b.severity) || (a.ruleIndexes[0] ?? 1e9) - (b.ruleIndexes[0] ?? 1e9) || b.count - a.count);
  findings.forEach((f, i) => (f.id = `F${String(i + 1).padStart(3, '0')}`));
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return { findings, scenarioCount: n, truncated, durationMs: Math.round(t1 - t0), highAmount, domain, ruleFirstHits: firstHits, outcomeCounts };
}
