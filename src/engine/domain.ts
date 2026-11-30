import { type Endpoint, type Policy, type Rule, type Transaction } from './types';
import { endpointKey, isAny } from './util';

/** Catch-all values used by the tester and the gap finder. */
export const UNKNOWN_INITIATOR = '(unknown initiator)';
export const UNLISTED_ASSET = 'UNLISTED_ASSET';
export const OTHER_VAULT: Endpoint = { type: 'VAULT', id: '(other vault)' };
export const WHITELISTED_EXTERNAL: Endpoint = { type: 'UNMANAGED', id: '(whitelisted external address)', subType: 'EXTERNAL' };
export const ONE_TIME: Endpoint = { type: 'ONE_TIME_ADDRESS', id: '(one-time address)' };

export const isCatchAll = (v: string): boolean => v.startsWith('(') || v === UNLISTED_ASSET;

export interface DestOption {
  endpoint: Endpoint;
  addressType: 'WHITELISTED' | 'ONE_TIME';
}

export interface Domain {
  initiators: string[];
  sources: Endpoint[];
  destinations: DestOption[];
  assets: string[];
  thresholds: number[];
  amounts: number[];
  large: number;
}

const otherOf = (type: string): Endpoint => ({ type, id: `(other ${type.toLowerCase().replace(/_/g, ' ')})` });

export function buildDomain(policy: Policy): Domain {
  const rules = policy.rules.filter((r) => r.txType === 'TRANSFER' && !r.disabled);
  const inits = new Set<string>();
  const assets = new Set<string>();
  const src = new Map<string, Endpoint>();
  const dst = new Map<string, DestOption>();
  const add = (m: Map<string, Endpoint>, e: Endpoint) => m.set(endpointKey(e), e);
  const addDst = (e: Endpoint, addressType: 'WHITELISTED' | 'ONE_TIME' = e.type === 'ONE_TIME_ADDRESS' ? 'ONE_TIME' : 'WHITELISTED') =>
    dst.set(`${endpointKey(e)}|${addressType}`, { endpoint: e, addressType });

  const concrete = (e: Endpoint): Endpoint | null => {
    if (isAny(e.type) && isAny(e.id)) return null;
    if (e.type === 'TAG') return null;
    if (isAny(e.type)) return { type: 'VAULT', id: e.id };
    if (e.type === 'INTERNAL') return isAny(e.id) ? null : { type: 'VAULT', id: e.id };
    if (e.type === 'EXTERNAL' || e.type === 'GLOBAL_WHITELIST') return isAny(e.id) ? null : { type: 'UNMANAGED', id: e.id, subType: 'EXTERNAL' };
    if (isAny(e.id)) return { ...otherOf(e.type), ...(e.subType && !isAny(e.subType) ? { subType: e.subType } : {}) };
    return { type: e.type, id: e.id, ...(e.subType && !isAny(e.subType) ? { subType: e.subType } : {}) };
  };

  for (const r of rules) {
    r.initiators.forEach((i) => !isAny(i) && inits.add(i));
    r.assets.forEach((a) => !isAny(a) && assets.add(a));
    r.sources.forEach((s) => {
      const c = concrete(s);
      if (c) add(src, c);
    });
    r.destinations.forEach((d) => {
      const c = concrete(d);
      if (c) addDst(c);
    });
  }
  add(src, OTHER_VAULT);
  addDst(OTHER_VAULT);
  addDst(WHITELISTED_EXTERNAL);
  addDst(ONE_TIME, 'ONE_TIME');
  // A source vault can usually also receive, so known vaults are also tested as destinations.
  for (const s of src.values()) if (s.type === 'VAULT') addDst(s);

  const th = new Set<number>();
  for (const r of rules) {
    if (r.amountMin > 0) th.add(r.amountMin);
    if (r.amountMax !== null) th.add(r.amountMax);
  }
  const thresholds = [...th].sort((a, b) => a - b);
  const maxT = thresholds.length ? thresholds[thresholds.length - 1] : 0;
  const large = Math.max(1_000_000_000, maxT * 1000);
  const amounts = new Set<number>([0, large]);
  for (const t of thresholds) {
    const step = t >= 1 ? 1 : t / 10;
    if (t - step >= 0) amounts.add(+(t - step).toFixed(8));
    amounts.add(t);
    amounts.add(+(t + step).toFixed(8));
  }
  return {
    initiators: [...inits, UNKNOWN_INITIATOR],
    sources: [...src.values()],
    destinations: [...dst.values()],
    assets: [...assets, UNLISTED_ASSET],
    thresholds,
    amounts: [...amounts].sort((a, b) => a - b),
    large,
  };
}

/** A concrete account a tester can send, taken from one rule endpoint. */
function exampleEndpoint(e: Endpoint): Endpoint | null {
  if (e.type === 'TAG') return null;
  if (isAny(e.type) && isAny(e.id)) return null;
  if (e.type === 'ONE_TIME_ADDRESS' || e.type === 'ONE_TIME') return { ...ONE_TIME };
  if (e.type === 'EXTERNAL' || e.type === 'GLOBAL_WHITELIST') {
    return isAny(e.id) ? { ...WHITELISTED_EXTERNAL } : { type: 'UNMANAGED', id: e.id, subType: 'EXTERNAL' };
  }
  if (e.type === 'INTERNAL' || isAny(e.type)) {
    return isAny(e.id) ? { type: 'VAULT', id: 'Vault' } : { type: 'VAULT', id: e.id };
  }
  if (isAny(e.id)) {
    if (e.type === 'VAULT') return { type: 'VAULT', id: 'Vault' };
    if (e.type === 'UNMANAGED') return { ...WHITELISTED_EXTERNAL };
    return { type: e.type, id: `(other ${e.type.toLowerCase().replace(/_/g, ' ')})` };
  }
  return { type: e.type, id: e.id, ...(e.subType && !isAny(e.subType) ? { subType: e.subType } : {}) };
}

function exampleAmount(rule: Rule): number {
  const min = rule.amountMin;
  const max = rule.amountMax;
  if (max !== null && min > max) return min;
  if (min > 0) return min;
  if (max !== null) return Math.min(1000, max);
  return 1000;
}

/**
 * A complete test transaction drawn from the policy, so loading a file replaces
 * every tester field (not only the initiator) with something that rule can match.
 */
export function exampleTransaction(policy: Policy): Transaction {
  const rules = policy.rules.filter((r) => !r.disabled && r.txType === 'TRANSFER');
  const rule = rules.find((r) => r.action !== 'BLOCK') ?? rules[0];
  if (!rule) {
    return {
      initiator: UNKNOWN_INITIATOR,
      source: { type: 'VAULT', id: 'Vault' },
      destination: { ...WHITELISTED_EXTERNAL },
      dstAddressType: 'WHITELISTED',
      asset: 'BTC',
      amount: 1000,
      txType: 'TRANSFER',
    };
  }
  const initiator = rule.initiators.find((i) => !isAny(i)) ?? UNKNOWN_INITIATOR;
  const source = rule.sources.map(exampleEndpoint).find((e): e is Endpoint => e !== null) ?? { type: 'VAULT', id: 'Vault' };
  const destination = rule.destinations.map(exampleEndpoint).find((e) => e && endpointKey(e) !== endpointKey(source))
    ?? rule.destinations.map(exampleEndpoint).find((e): e is Endpoint => e !== null)
    ?? { ...WHITELISTED_EXTERNAL };
  const asset = rule.assets.find((a) => !isAny(a)) ?? 'BTC';
  const dstAddressType = rule.dstAddressType === 'ONE_TIME' || destination.type === 'ONE_TIME_ADDRESS' ? 'ONE_TIME' : 'WHITELISTED';
  return { initiator, source, destination, dstAddressType, asset, amount: exampleAmount(rule), txType: 'TRANSFER' };
}

export function scenarioCount(d: Domain): number {
  return d.initiators.length * d.sources.length * d.destinations.length * d.assets.length * d.amounts.length;
}

/** Iterate every generated scenario (skipping same-account transfers). */
export function* scenarios(d: Domain): Generator<Transaction> {
  for (const source of d.sources)
    for (const dest of d.destinations) {
      if (endpointKey(source) === endpointKey(dest.endpoint)) continue;
      for (const initiator of d.initiators)
        for (const asset of d.assets)
          for (const amount of d.amounts)
            yield { initiator, source, destination: dest.endpoint, dstAddressType: dest.addressType, asset, amount, txType: 'TRANSFER' };
    }
}
