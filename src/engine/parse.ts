import { ANY, type AddressType, type Endpoint, type Policy, type Rule, type RuleAction } from './types';
import { isAny, parseEndpointString, splitList, toNum, uid } from './util';

type Obj = Record<string, any>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const KNOWN_LEGACY = new Set([
  'name', 'ruleName', 'description', 'id', 'index', 'policyEngineVersion',
  'operator', 'operators', 'operatorServices', 'transactionType', 'type', 'action', 'asset', 'assets',
  'srcType', 'srcSubType', 'srcId', 'src', 'dstType', 'dstSubType', 'dstId', 'dst', 'dstAddressType',
  'amountCurrency', 'amountScope', 'amount', 'amountMax', 'periodSec', 'authorizers', 'authorizersCount',
  'authorizationGroups', 'amountAggregation', 'designatedSigner', 'designatedSigners', 'applyForApprove',
  'applyForTypedMessage', 'externalDescriptor', 'allowedAssetTypes', 'rawMessageSigning', 'disabled',
]);
const KNOWN_V2 = new Set([
  'name', 'id', 'index', 'policyEngineVersion', 'type', 'subType', 'initiator', 'asset', 'source',
  'destination', 'verdict', 'amount', 'amountOverTime', 'externalDescriptor', 'isGlobalPolicy', 'account',
  'disabled',
]);

const normAction = (raw: unknown, notes: string[]): RuleAction => {
  const a = String(raw ?? '').trim().toUpperCase().replace(/[\s_]+/g, '-');
  if (['ALLOW', 'ACCEPT', 'PASS'].includes(a)) return 'ALLOW';
  if (['BLOCK', 'REJECT', 'DENY'].includes(a)) return 'BLOCK';
  if (['2-TIER', 'REQUIRE-APPROVAL', 'APPROVAL', 'REQUIRES-APPROVAL', 'REQUEST-APPROVAL', 'APPROVE'].includes(a)) return 'REQUIRE_APPROVAL';
  notes.push(`Unknown action "${String(raw)}"; treated as BLOCK.`);
  return 'BLOCK';
};

const normAddressType = (raw: unknown, notes: string[]): AddressType => {
  if (isAny(raw)) return ANY;
  const a = String(raw).trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (a === 'WHITELISTED') return 'WHITELISTED';
  if (a === 'ONE_TIME' || a === 'ONETIME' || a === 'ONE_TIME_ADDRESS') return 'ONE_TIME';
  notes.push(`Unknown destination address type "${String(raw)}"; treated as any.`);
  return ANY;
};

const uniq = <T>(xs: T[]): T[] => Array.from(new Set(xs));

/** Approvals from legacy authorizationGroups / authorizersCount. */
const legacyApprovals = (r: Obj, notes: string[]): { count: number; approvers: string[] } => {
  const ag = r.authorizationGroups;
  if (isObj(ag) && Array.isArray(ag.groups) && ag.groups.length) {
    const ths = ag.groups.map((g: Obj) => toNum(g.th ?? g.threshold) ?? 1);
    const approvers = uniq(ag.groups.flatMap((g: Obj) => [...splitList(g.users), ...splitList(g.usersGroups ?? g.groups)]));
    const logic = String(ag.logic ?? 'AND').toUpperCase();
    if (ag.groups.length > 1) notes.push(`Approval groups combined with ${logic}; simulated as ${logic === 'OR' ? 'the smallest' : 'the total'} approval count.`);
    return { count: logic === 'OR' ? Math.min(...ths) : ths.reduce((a: number, b: number) => a + b, 0), approvers };
  }
  const count = toNum(r.authorizersCount);
  const approvers = splitList(r.authorizers);
  if (count !== null) return { count, approvers };
  return { count: approvers.length ? 1 : 0, approvers };
};

const legacyEndpoints = (r: Obj, side: 'src' | 'dst', notes: string[]): Endpoint[] => {
  const block = r[side];
  if (isObj(block) && Array.isArray(block.ids) && block.ids.length) {
    return block.ids.map((entry: unknown) => {
      if (Array.isArray(entry)) {
        const [id, type, subType] = entry;
        return { id: isAny(id) ? ANY : String(id), type: isAny(type) ? ANY : String(type).toUpperCase(), ...(subType && !isAny(subType) ? { subType: String(subType).toUpperCase() } : {}) };
      }
      if (isObj(entry)) return { id: isAny(entry.id) ? ANY : String(entry.id), type: isAny(entry.type) ? ANY : String(entry.type).toUpperCase(), ...(entry.subType && !isAny(entry.subType) ? { subType: String(entry.subType).toUpperCase() } : {}) };
      if (typeof entry === 'string') return parseEndpointString(entry);
      notes.push(`Could not read a ${side} entry (${JSON.stringify(entry)}); ignored.`);
      return null;
    }).filter(Boolean) as Endpoint[];
  }
  const id = r[`${side}Id`];
  const type = r[`${side}Type`];
  const subType = r[`${side}SubType`];
  if (id === undefined && type === undefined) return [{ type: ANY, id: ANY }];
  return [{ id: isAny(id) ? ANY : String(id), type: isAny(type) ? ANY : String(type).toUpperCase(), ...(subType && !isAny(subType) ? { subType: String(subType).toUpperCase() } : {}) }];
};

const legacyInitiators = (r: Obj, notes: string[]): string[] => {
  const ops = r.operators;
  if (isObj(ops)) {
    if (isAny(ops.wildcard) && ops.wildcard !== undefined) return [ANY];
    const ids = [...splitList(ops.users), ...splitList(ops.usersGroups), ...splitList(ops.userGroups), ...splitList(ops.services)];
    if (ids.length) return uniq(ids);
    if (ops.wildcard === undefined) notes.push('Empty "operators" object; treated as anyone.');
    return [ANY];
  }
  if (r.operator !== undefined) return isAny(r.operator) ? [ANY] : splitList(r.operator);
  if (r.operatorServices) return splitList(r.operatorServices);
  return [ANY];
};

export function parseLegacyRule(r: Obj, index: number): Rule {
  const notes: string[] = [];
  for (const k of Object.keys(r)) if (!KNOWN_LEGACY.has(k)) notes.push(`Field "${k}" is not interpreted.`);
  const txType = String(r.transactionType ?? 'TRANSFER').toUpperCase();
  const scope = String(r.amountScope ?? 'SINGLE_TX').toUpperCase();
  const velocity = scope === 'TIMEFRAME' || (toNum(r.periodSec) ?? 0) > 0;
  if (velocity) notes.push('Time-window (velocity) amount: NOT simulated. Amount is compared per transaction only.');
  if (r.designatedSigner || r.designatedSigners) notes.push('Designated signers are not simulated.');
  if (r.amountAggregation) notes.push('Amount aggregation is not simulated.');
  let action = normAction(r.action, notes);
  const ap = legacyApprovals(r, notes);
  if (action === 'ALLOW' && ap.count > 0) action = 'REQUIRE_APPROVAL';
  if (action === 'REQUIRE_APPROVAL' && ap.count === 0) {
    notes.push('Approval action without an approver count; assumed 1 approval.');
    ap.count = 1;
  }
  const assets = r.asset !== undefined ? (isAny(r.asset) ? [ANY] : splitList(r.asset)) : r.assets ? splitList(r.assets) : [ANY];
  if (r.allowedAssetTypes) notes.push(`allowedAssetTypes "${r.allowedAssetTypes}" is not simulated.`);
  return {
    uid: uid(),
    name: String(r.name ?? r.ruleName ?? r.description ?? r.externalDescriptor ?? `Rule ${index + 1}`),
    txType,
    initiators: legacyInitiators(r, notes),
    sources: legacyEndpoints(r, 'src', notes),
    destinations: legacyEndpoints(r, 'dst', notes),
    dstAddressType: normAddressType(r.dstAddressType, notes),
    assets: assets.length ? assets : [ANY],
    currency: String(r.amountCurrency ?? 'USD').toUpperCase(),
    amountMin: toNum(r.amount) ?? 0,
    amountMax: toNum(r.amountMax),
    action,
    approvals: action === 'REQUIRE_APPROVAL' ? ap.count : 0,
    approvers: ap.approvers,
    velocity,
    periodSec: toNum(r.periodSec) ?? undefined,
    notes,
    disabled: r.disabled === true,
  };
}

const v2Endpoints = (cfg: unknown, side: string, notes: string[]): Endpoint[] => {
  if (cfg === undefined || isAny(cfg)) return [{ type: ANY, id: ANY }];
  if (!isObj(cfg)) {
    notes.push(`Unreadable ${side} config; treated as any.`);
    return [{ type: ANY, id: ANY }];
  }
  if (cfg.operator && String(cfg.operator).toUpperCase() !== 'INCLUDES') notes.push(`${side} operator "${cfg.operator}" is not simulated; treated as INCLUDES.`);
  if (Array.isArray(cfg.tags) && cfg.tags.length) notes.push(`${side} tags (${cfg.tags.map((t: Obj) => t.id ?? t).join(', ')}) are not simulated; tags will never match.`);
  const out: Endpoint[] = [];
  if (Array.isArray(cfg.ids) && cfg.ids.length) {
    for (const e of cfg.ids) {
      if (!isObj(e)) continue;
      const t = String(e.type ?? ANY).toUpperCase();
      out.push({ type: t === 'ANY' ? ANY : t, id: isAny(e.id) ? ANY : String(e.id), ...(e.subType && !isAny(e.subType) ? { subType: String(e.subType).toUpperCase() } : {}) });
    }
  }
  if (Array.isArray(cfg.tags)) for (const t of cfg.tags) out.push({ type: 'TAG', id: String(isObj(t) ? t.id : t) });
  if (!out.length && Array.isArray(cfg.type) && cfg.type.length) {
    const subTypes: string[] = Array.isArray(cfg.subType) ? cfg.subType.map((s: unknown) => (isObj(s) ? String(s.subType ?? s.type ?? ANY) : String(s))).map((s: string) => s.toUpperCase()) : [];
    for (const t of cfg.type) {
      const tt = String(t).toUpperCase();
      if (tt === 'ANY' || tt === '*') return [{ type: ANY, id: ANY }];
      if (subTypes.length) for (const st of subTypes) out.push({ type: tt, id: ANY, subType: st });
      else out.push({ type: tt, id: ANY });
    }
  }
  return out.length ? out : [{ type: ANY, id: ANY }];
};

export function parseV2Rule(r: Obj, index: number): Rule {
  const notes: string[] = [];
  for (const k of Object.keys(r)) if (!KNOWN_V2.has(k)) notes.push(`Field "${k}" is not interpreted.`);
  const txType = String(r.type ?? 'TRANSFER').toUpperCase();
  let initiators: string[] = [ANY];
  if (isObj(r.initiator)) {
    const i = r.initiator;
    const ids = [...splitList(i.users), ...splitList(i.groups), ...splitList(i.services), ...splitList(i.fbAdminGroups), ...splitList(i.exchange)];
    if (ids.length) initiators = uniq(ids);
  }
  let assets = [ANY];
  if (isObj(r.asset)) {
    const list = splitList(r.asset.assetTypes);
    if (list.length && !list.some(isAny)) assets = list;
    if (r.asset.nftTransfer) notes.push('NFT transfer flag is not simulated.');
  } else if (typeof r.asset === 'string' && !isAny(r.asset)) assets = [r.asset];
  const amount = isObj(r.amount) ? r.amount : {};
  const range = isObj(amount.range) ? amount.range : {};
  const velocity = isObj(r.amountOverTime);
  if (velocity) notes.push('amountOverTime (velocity) limit: NOT simulated.');
  const verdict = isObj(r.verdict) ? r.verdict : {};
  const va = String(verdict.action ?? '').toUpperCase();
  if (['ALERT', 'SCREEN', 'WAIT', 'FREEZE', 'CANCEL'].includes(va)) notes.push(`Verdict "${va}" is a screening verdict and is not simulated; treated as BLOCK.`);
  let action = normAction(verdict.action, notes);
  let count = 0;
  const approvers: string[] = [];
  const ap = isObj(verdict.approvers) ? verdict.approvers : null;
  if (ap && Array.isArray(ap.approvalGroups) && ap.approvalGroups.length) {
    const ths = ap.approvalGroups.map((g: Obj) => toNum(g.threshold) ?? 1);
    for (const g of ap.approvalGroups) approvers.push(...splitList(g.users), ...splitList(g.groups));
    count = String(ap.operator ?? 'AND').toUpperCase() === 'OR' ? Math.min(...ths) : ths.reduce((a: number, b: number) => a + b, 0);
  }
  if (action === 'ALLOW' && count > 0) action = 'REQUIRE_APPROVAL';
  if (action === 'REQUIRE_APPROVAL' && count === 0) {
    notes.push('Approval verdict without approval groups; assumed 1 approval.');
    count = 1;
  }
  if (verdict.designatedSigners) notes.push('Designated signers are not simulated.');
  const dest = isObj(r.destination) ? r.destination : undefined;
  return {
    uid: uid(),
    name: String(r.name ?? r.externalDescriptor ?? `Rule ${index + 1}`),
    txType,
    initiators,
    sources: v2Endpoints(r.source, 'source', notes),
    destinations: v2Endpoints(r.destination, 'destination', notes),
    dstAddressType: normAddressType(dest?.addressType, notes),
    assets,
    currency: String(amount.currency ?? 'USD').toUpperCase(),
    amountMin: toNum(range.min) ?? 0,
    amountMax: toNum(range.max),
    action,
    approvals: action === 'REQUIRE_APPROVAL' ? count : 0,
    approvers: uniq(approvers),
    velocity,
    notes,
    disabled: r.disabled === true,
  };
}

const looksV2 = (r: Obj): boolean =>
  r.policyEngineVersion === 'v2' || 'verdict' in r || 'initiator' in r || 'source' in r || 'destination' in r;

const findRules = (data: unknown): { rules: unknown[]; labels: Record<string, string> } | null => {
  if (Array.isArray(data)) return { rules: data, labels: {} };
  if (!isObj(data)) return null;
  const labels: Record<string, string> = {};
  const lab = data.labels ?? data['x-labels'];
  if (isObj(lab)) for (const [k, v] of Object.entries(lab)) labels[k] = String(v);
  if (Array.isArray(data.rules)) return { rules: data.rules, labels };
  for (const key of ['policy', 'data', 'activePolicy', 'draft', 'result']) {
    const inner = findRules(data[key]);
    if (inner) return { rules: inner.rules, labels: { ...inner.labels, ...labels } };
  }
  return null;
};

/** Parse any supported JSON policy text (legacy TAP rules, Policy Editor V2, or simulator export). */
export function parsePolicyJson(text: string): Policy {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`Not valid JSON: ${(e as Error).message}`);
  }
  const found = findRules(data);
  if (!found) throw new Error('No "rules" array found. Expected an array of rules, {"rules": [...]}, or {"policy": {"rules": [...]}}.');
  const warnings: string[] = [];
  let v2 = 0;
  let legacy = 0;
  const rules: Rule[] = [];
  found.rules.forEach((r, i) => {
    if (!isObj(r)) {
      warnings.push(`Rule #${i + 1} is not an object; skipped.`);
      return;
    }
    if (looksV2(r)) {
      v2++;
      rules.push(parseV2Rule(r, i));
    } else {
      legacy++;
      rules.push(parseLegacyRule(r, i));
    }
  });
  if (!rules.length) warnings.push('The policy contains no rules: every transaction will be blocked by default.');
  return finalize({ rules, labels: found.labels, warnings, sourceFormat: v2 && legacy ? 'mixed JSON' : v2 ? 'Policy Editor V2 JSON' : 'TAP rules JSON (legacy / v1)' });
}

const pick = (row: Obj, ...keys: string[]): unknown => {
  const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, '');
  const map = new Map(Object.keys(row).map((k) => [norm(k), k]));
  for (const k of keys) {
    const real = map.get(norm(k));
    if (real !== undefined && row[real] !== '' && row[real] !== undefined && row[real] !== null) return row[real];
  }
  return undefined;
};

/** Parse rows from the CSV / XLSX template (one object per row, keyed by header). */
export function parseTemplateRows(rows: Obj[]): Policy {
  const warnings: string[] = [];
  const rules: Rule[] = [];
  rows.forEach((row, i) => {
    if (!Object.values(row).some((v) => String(v ?? '').trim() !== '')) return;
    const notes: string[] = [];
    const action = normAction(pick(row, 'action'), notes);
    const approvals = toNum(pick(row, 'approvals', 'approvals_required', 'authorizersCount')) ?? (action === 'REQUIRE_APPROVAL' ? 1 : 0);
    const finalAction: RuleAction = action === 'ALLOW' && approvals > 0 ? 'REQUIRE_APPROVAL' : action;
    const list = (v: unknown) => {
      const l = splitList(v);
      return !l.length || l.some(isAny) ? [ANY] : l;
    };
    const eps = (v: unknown) => {
      const l = splitList(v);
      return !l.length || l.some(isAny) ? [{ type: ANY, id: ANY }] : l.map(parseEndpointString);
    };
    const period = toNum(pick(row, 'period_sec', 'periodSec'));
    const velocity = (period ?? 0) > 0;
    if (velocity) notes.push('Time-window (velocity) amount: NOT simulated.');
    const minRaw = pick(row, 'min_amount', 'amount_min', 'min', 'amount');
    if (minRaw !== undefined && toNum(minRaw) === null) notes.push(`Could not read min amount "${minRaw}"; using 0.`);
    rules.push({
      uid: uid(),
      name: String(pick(row, 'name', 'rule', 'rule_name') ?? `Rule ${rules.length + 1}`),
      txType: String(pick(row, 'tx_type', 'transaction_type', 'type') ?? 'TRANSFER').toUpperCase(),
      initiators: list(pick(row, 'initiators', 'initiator', 'operators')),
      sources: eps(pick(row, 'sources', 'source', 'src')),
      destinations: eps(pick(row, 'destinations', 'destination', 'dst')),
      dstAddressType: normAddressType(pick(row, 'dst_address_type', 'address_type', 'dstAddressType'), notes),
      assets: list(pick(row, 'assets', 'asset')),
      currency: String(pick(row, 'currency', 'amount_currency') ?? 'USD').toUpperCase(),
      amountMin: toNum(minRaw) ?? 0,
      amountMax: toNum(pick(row, 'max_amount', 'amount_max', 'max')),
      action: finalAction,
      approvals: finalAction === 'REQUIRE_APPROVAL' ? Math.max(1, approvals) : 0,
      approvers: splitList(pick(row, 'approvers', 'authorizers')),
      velocity,
      periodSec: period ?? undefined,
      notes,
    });
    if (!pick(row, 'action')) warnings.push(`Template row ${i + 2} has no action; treated as BLOCK.`);
  });
  return finalize({ rules, labels: {}, warnings, sourceFormat: 'CSV / XLSX template' });
}

/** Policy-level warnings that depend on all rules. */
export function finalize(p: Policy): Policy {
  const warnings = [...p.warnings];
  const currencies = new Set(p.rules.map((r) => r.currency));
  if (currencies.size > 1) warnings.push(`Rules use mixed amount currencies (${[...currencies].join(', ')}). Amounts are compared as entered, with no conversion.`);
  if (currencies.has('NATIVE')) warnings.push('Some rules use NATIVE amounts (units of the asset). The simulator compares the number you enter without price conversion.');
  const nonTransfer = p.rules.filter((r) => r.txType !== 'TRANSFER').length;
  if (nonTransfer) warnings.push(`${nonTransfer} rule(s) apply to non-transfer types (contract calls, raw signing, typed messages, ...). They are listed but NOT simulated.`);
  const vel = p.rules.filter((r) => r.velocity).length;
  if (vel) warnings.push(`${vel} rule(s) use time-window / velocity limits, which are NOT simulated (only the per-transaction amount is compared).`);
  return { ...p, warnings };
}

export const emptyRule = (): Rule => ({
  uid: uid(),
  name: 'New rule',
  txType: 'TRANSFER',
  initiators: [ANY],
  sources: [{ type: 'VAULT', id: ANY }],
  destinations: [{ type: 'VAULT', id: ANY }],
  dstAddressType: ANY,
  assets: [ANY],
  currency: 'USD',
  amountMin: 0,
  amountMax: null,
  action: 'REQUIRE_APPROVAL',
  approvals: 2,
  approvers: [],
  velocity: false,
  notes: [],
});
