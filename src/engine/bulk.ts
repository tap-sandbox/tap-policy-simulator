import { csvToObjects } from './csv';
import { evaluate, outcomeCode } from './evaluate';
import { type Policy, type Transaction } from './types';
import { parseEndpointString, toNum } from './util';

export interface BulkRow {
  id: string;
  tx: Transaction | null;
  error?: string;
  expected?: string;
  outcome?: string;
  ruleIndex?: number;
  pass?: boolean | null;
}

const get = (row: Record<string, string>, ...keys: string[]) => {
  const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const [k, v] of Object.entries(row)) if (keys.map(norm).includes(norm(k)) && v !== '') return v;
  return undefined;
};

export function parseScenarioCsv(text: string): BulkRow[] {
  return csvToObjects(text).map((row, i) => {
    const id = get(row, 'id', 'name', 'scenario') ?? `S${i + 1}`;
    const amount = toNum(get(row, 'amount', 'usd', 'value'));
    const src = get(row, 'source', 'src');
    const dstRaw = get(row, 'destination', 'dst', 'dest');
    if (amount === null || !src || !dstRaw) return { id, tx: null, error: 'Missing amount, source or destination' };
    const dst = /^one[-_ ]?time$/i.test(dstRaw) ? { type: 'ONE_TIME_ADDRESS', id: '*' } : parseEndpointString(dstRaw);
    if (dst.type === 'ONE_TIME_ADDRESS' && dst.id === '*') dst.id = '(one-time address)';
    const at = (get(row, 'address_type', 'dst_address_type', 'addresstype') ?? '').toUpperCase().replace(/[-\s]/g, '_');
    const tx: Transaction = {
      initiator: get(row, 'initiator', 'operator', 'user') ?? '(unknown initiator)',
      source: parseEndpointString(src),
      destination: dst,
      dstAddressType: at === 'ONE_TIME' || dst.type === 'ONE_TIME_ADDRESS' ? 'ONE_TIME' : 'WHITELISTED',
      asset: get(row, 'asset', 'coin', 'token') ?? 'UNLISTED_ASSET',
      amount,
      txType: (get(row, 'tx_type', 'type', 'transaction_type') ?? 'TRANSFER').toUpperCase(),
    };
    const expected = get(row, 'expected', 'expected_result', 'expect')?.toUpperCase().replace(/\s/g, '');
    return { id, tx, expected };
  });
}

/** Expected "APPROVAL" matches any approval count; "APPROVAL:2" requires exactly 2. "ALLOW"/"BLOCK" as-is. */
export const expectationMet = (expected: string, code: string): boolean => {
  const e = expected.replace('REQUIRE_APPROVAL', 'APPROVAL').replace('2-TIER', 'APPROVAL');
  if (e === 'APPROVAL') return code.startsWith('APPROVAL');
  if (e === 'BLOCKED' || e === 'REJECT') return code === 'BLOCK';
  if (e === 'ALLOWED') return code === 'ALLOW';
  return e === code;
};

export function runBulk(policy: Policy, rows: BulkRow[]): BulkRow[] {
  return rows.map((r) => {
    if (!r.tx) return { ...r, pass: null };
    const res = evaluate(policy, r.tx);
    const code = outcomeCode(res.outcome, res.approvals);
    return { ...r, outcome: code, ruleIndex: res.ruleIndex, pass: r.expected ? expectationMet(r.expected, code) : null };
  });
}
