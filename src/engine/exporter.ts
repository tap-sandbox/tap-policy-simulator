import { type Endpoint, type Policy, type Rule } from './types';
import { isAny, isAnyEndpoint } from './util';

const accountCfg = (eps: Endpoint[]) =>
  eps.some(isAnyEndpoint)
    ? { type: ['*'], operator: 'INCLUDES' }
    : { ids: eps.map((e) => ({ type: e.type, id: e.id, ...(e.subType ? { subType: e.subType } : {}) })), operator: 'INCLUDES' };

export function ruleToV2(r: Rule, i: number): Record<string, unknown> {
  const out: Record<string, unknown> = {
    name: r.name,
    id: `rule_${i + 1}`,
    policyEngineVersion: 'v2',
    type: r.txType,
    initiator: r.initiators.some(isAny) ? '*' : { users: r.initiators, operator: 'INCLUDES' },
    asset: r.assets.some(isAny) ? { nftTransfer: false, assetTypes: ['*'], operator: 'INCLUDES' } : { nftTransfer: false, assetTypes: r.assets, operator: 'INCLUDES' },
    source: accountCfg(r.sources),
    destination: { ...accountCfg(r.destinations), addressType: r.dstAddressType },
    amount: { range: { min: String(r.amountMin), ...(r.amountMax !== null ? { max: String(r.amountMax) } : {}) }, currency: r.currency },
    verdict:
      r.action === 'REQUIRE_APPROVAL'
        ? { action: '2-TIER', approvers: { canInitiatorApprove: false, operator: 'AND', approvalGroups: [{ threshold: r.approvals, ...(r.approvers.length ? { users: r.approvers } : {}) }] } }
        : { action: r.action },
    index: i + 1,
  };
  if (r.velocity) out.amountOverTime = { range: { min: String(r.amountMin) }, currency: r.currency, timePeriod: { seconds: String(r.periodSec ?? 86400), initiator: 'PER_SINGLE_MATCH', source: 'PER_SINGLE_MATCH', destination: 'PER_SINGLE_MATCH' } };
  if (r.disabled) out.disabled = true;
  return out;
}

/** Export in Policy Editor V2 shape (supports lists and amount ranges). Re-importable by this tool. */
export function exportPolicyJson(p: Policy): string {
  return JSON.stringify(
    {
      'x-generator': 'TAP Policy Simulator (independent tool, not affiliated with Fireblocks). Review before using it anywhere else.',
      ...(Object.keys(p.labels).length ? { labels: p.labels } : {}),
      rules: p.rules.map(ruleToV2),
    },
    null,
    2,
  );
}
