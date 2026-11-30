import { type Endpoint, type EvalResult, type Policy, type Rule, type RuleCheck, type Transaction } from './types';
import { fmtAmount, isAny } from './util';

type Label = (id: string) => string;
const plain: Label = (id) => id;

const INTERNAL_TYPES = new Set(['VAULT']);
const EXTERNAL_TYPES = new Set(['UNMANAGED', 'ONE_TIME_ADDRESS', 'GLOBAL_WHITELIST', 'EXCHANGE', 'NETWORK_CONNECTION', 'FIAT_ACCOUNT']);

const typeMatches = (ruleType: string, tx: Endpoint): boolean => {
  if (isAny(ruleType)) return true;
  const rt = ruleType.toUpperCase();
  if (rt === tx.type) return true;
  // Policy Editor V2 category types.
  if (rt === 'INTERNAL') return INTERNAL_TYPES.has(tx.type) || tx.subType === 'INTERNAL';
  if (rt === 'EXTERNAL') return EXTERNAL_TYPES.has(tx.type) && tx.subType !== 'INTERNAL';
  if (rt === 'GLOBAL_WHITELIST') return tx.type === 'UNMANAGED' && tx.subType !== 'INTERNAL';
  return false;
};

export const endpointMatches = (rule: Endpoint, tx: Endpoint): boolean =>
  typeMatches(rule.type, tx) &&
  (isAny(rule.id) || rule.id === tx.id) &&
  (!rule.subType || isAny(rule.subType) || rule.subType === tx.subType);

const TYPE_NAMES: Record<string, string> = {
  VAULT: 'vault',
  UNMANAGED: 'whitelisted wallet',
  ONE_TIME_ADDRESS: 'one-time address',
  EXCHANGE: 'exchange account',
  NETWORK_CONNECTION: 'network connection',
  FIAT_ACCOUNT: 'fiat account',
  GLOBAL_WHITELIST: 'global whitelist',
  INTERNAL: 'internal account',
  EXTERNAL: 'external address',
};

export const describeEndpoint = (e: Endpoint, label: Label = plain): string => {
  if (isAny(e.type) && isAny(e.id)) return 'any account';
  if (e.id.startsWith('(')) return e.id.slice(1, -1);
  const t = isAny(e.type) ? 'any type' : TYPE_NAMES[e.type] ?? e.type.replace(/_/g, ' ').toLowerCase();
  const id = isAny(e.id) ? `any ${t}` : `${label(e.id)}${isAny(e.type) ? '' : ` (${t})`}`;
  return e.subType && !isAny(e.subType) ? `${id} [${e.subType.toLowerCase()}]` : id;
};

const listText = (xs: string[], label: Label) => (xs.length > 4 ? `${xs.slice(0, 4).map(label).join(', ')} +${xs.length - 4} more` : xs.map(label).join(', '));

/** Explain why a rule does / does not match a transaction. Empty array = match. */
export function mismatchReasons(rule: Rule, tx: Transaction, label: Label = plain): string[] {
  const reasons: string[] = [];
  if (rule.txType !== tx.txType) reasons.push(`type is ${rule.txType}, transaction is ${tx.txType}`);
  if (!rule.initiators.some((i) => isAny(i) || i === tx.initiator)) reasons.push(`initiator ${label(tx.initiator)} not in [${listText(rule.initiators, label)}]`);
  if (!rule.sources.some((s) => endpointMatches(s, tx.source))) reasons.push(`source ${describeEndpoint(tx.source, label)} not in [${rule.sources.map((s) => describeEndpoint(s, label)).join(', ')}]`);
  if (!rule.destinations.some((d) => endpointMatches(d, tx.destination))) reasons.push(`destination ${describeEndpoint(tx.destination, label)} not in [${rule.destinations.map((d) => describeEndpoint(d, label)).join(', ')}]`);
  if (!isAny(rule.dstAddressType) && rule.dstAddressType !== tx.dstAddressType) reasons.push(`rule needs a ${rule.dstAddressType.toLowerCase().replace('_', '-')} destination address, transaction uses ${tx.dstAddressType.toLowerCase().replace('_', '-')}`);
  if (!rule.assets.some((a) => isAny(a) || a.toUpperCase() === tx.asset.toUpperCase())) reasons.push(`asset ${tx.asset} not in [${listText(rule.assets, plain)}]`);
  if (tx.amount < rule.amountMin) reasons.push(`amount ${fmtAmount(tx.amount)} is below the rule minimum ${fmtAmount(rule.amountMin)}`);
  if (rule.amountMax !== null && tx.amount > rule.amountMax) reasons.push(`amount ${fmtAmount(tx.amount)} is above the rule maximum ${fmtAmount(rule.amountMax)}`);
  return reasons;
}

/** Fast boolean match (no strings), used by the gap finder. */
export function ruleMatches(rule: Rule, tx: Transaction): boolean {
  if (rule.disabled || rule.txType !== tx.txType) return false;
  if (tx.amount < rule.amountMin || (rule.amountMax !== null && tx.amount > rule.amountMax)) return false;
  if (!isAny(rule.dstAddressType) && rule.dstAddressType !== tx.dstAddressType) return false;
  if (!rule.initiators.some((i) => isAny(i) || i === tx.initiator)) return false;
  if (!rule.assets.some((a) => isAny(a) || a.toUpperCase() === tx.asset.toUpperCase())) return false;
  if (!rule.sources.some((s) => endpointMatches(s, tx.source))) return false;
  return rule.destinations.some((d) => endpointMatches(d, tx.destination));
}

/** Index of the first matching rule (Fireblocks semantics: top-down, first match wins), or -1. */
export function firstMatch(rules: Rule[], tx: Transaction): number {
  for (let i = 0; i < rules.length; i++) if (ruleMatches(rules[i], tx)) return i;
  return -1;
}

export const SIMULATED_TX_TYPES = new Set(['TRANSFER']);

/** Full evaluation with per-rule explanations. */
export function evaluate(policy: Policy, tx: Transaction, label: Label = plain): EvalResult {
  const notes: string[] = [];
  if (!SIMULATED_TX_TYPES.has(tx.txType)) {
    return {
      outcome: 'NOT_SIMULATED',
      ruleIndex: -1,
      approvals: 0,
      checks: [],
      notes: [`${tx.txType} transactions are not simulated. This tool models plain transfers only; contract calls, raw signing and typed messages are flagged instead of guessed.`],
    };
  }
  const checks: RuleCheck[] = [];
  for (let i = 0; i < policy.rules.length; i++) {
    const rule = policy.rules[i];
    if (rule.disabled) {
      checks.push({ ruleIndex: i, matched: false, skipped: 'rule is disabled', reasons: ['rule is disabled'] });
      continue;
    }
    if (rule.txType !== tx.txType) {
      checks.push({ ruleIndex: i, matched: false, skipped: `${rule.txType} rule (not simulated)`, reasons: [`applies to ${rule.txType}, not ${tx.txType}`] });
      continue;
    }
    const reasons = mismatchReasons(rule, tx, label);
    if (reasons.length === 0) {
      checks.push({ ruleIndex: i, matched: true, reasons: [] });
      if (rule.velocity) notes.push(`The matched rule has a time-window (velocity) limit, which is NOT simulated. Its amount was compared against this single transaction only.`);
      if (rule.notes.length) notes.push(...rule.notes.map((n) => `Matched rule: ${n}`));
      return { outcome: rule.action, ruleIndex: i, approvals: rule.action === 'REQUIRE_APPROVAL' ? rule.approvals : 0, checks, notes };
    }
    checks.push({ ruleIndex: i, matched: false, reasons });
  }
  notes.push('No rule matched, so the transaction is blocked by default (Fireblocks rejects transactions that match no rule).');
  return { outcome: 'DEFAULT_BLOCK', ruleIndex: -1, approvals: 0, checks, notes };
}

export const outcomeLabel = (o: string, approvals = 0): string =>
  o === 'ALLOW' ? 'Allowed' : o === 'BLOCK' ? 'Blocked by rule' : o === 'DEFAULT_BLOCK' ? 'Blocked (no rule matched)' : o === 'REQUIRE_APPROVAL' ? `Requires ${approvals} approval${approvals === 1 ? '' : 's'}` : 'Not simulated';

/** Short code used in CSV reports and for expected-result comparison. */
export const outcomeCode = (o: string, approvals = 0): string =>
  o === 'REQUIRE_APPROVAL' ? `APPROVAL:${approvals}` : o === 'DEFAULT_BLOCK' ? 'BLOCK' : o;
