import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  assetChoices, buildDomain, COMMON_ASSETS, DEFAULT_SENSITIVE, emptyRule, evaluate, exampleTransaction, exportPolicyJson, findGaps, parseCsv, parsePolicyJson, parseScenarioCsv,
  parseTemplateRows, csvToObjects, runBulk, scenarioCount, toCsv, wordsToSensitivePattern, type Policy, type Rule, type Transaction,
} from './index';

const sample = parsePolicyJson(readFileSync(new URL('../../public/sample-policy.json', import.meta.url), 'utf8'));
const sampleV2 = parsePolicyJson(readFileSync(new URL('../../public/sample-policy-v2.json', import.meta.url), 'utf8'));

const ASSETS = ['BTC', 'ETH', 'USDT_ERC20', 'USDC', 'SOL', 'MATIC_POLYGON', 'XRP', 'LTC', 'TRX_USDT'];

const tx = (o: Partial<Transaction>): Transaction => ({
  initiator: 'API: Payments Service',
  source: { type: 'VAULT', id: 'Payments' },
  destination: { type: 'UNMANAGED', id: 'Vendor Payout Wallet', subType: 'EXTERNAL' },
  dstAddressType: 'WHITELISTED',
  asset: 'BTC',
  amount: 100,
  txType: 'TRANSFER',
  ...o,
});
const pol = (rules: Partial<Rule>[]): Policy => ({ rules: rules.map((r) => ({ ...emptyRule(), ...r })), labels: {}, warnings: [], sourceFormat: 'test' });

describe('parsing', () => {
  it('parses the legacy sample policy', () => {
    expect(sample.rules).toHaveLength(14);
    expect(sample.sourceFormat).toMatch(/legacy/);
    expect(sample.rules[0].action).toBe('ALLOW');
    expect(sample.rules[0].amountMax).toBe(1000);
    expect(sample.rules[0].sources).toEqual([{ type: 'VAULT', id: 'Quarantine/Incoming' }]);
    expect(sample.rules[3].action).toBe('REQUIRE_APPROVAL');
    expect(sample.rules[3].approvals).toBe(3);
    expect(sample.rules[3].initiators).toEqual(['Treasury Ops', 'Finance Approvers']);
    expect(sample.rules[7].approvals).toBe(1);
    expect(sample.rules[8].assets).toEqual(ASSETS);
    expect(sample.rules[13].action).toBe('BLOCK');
    expect(sample.rules[13].initiators).toEqual(['*']);
    expect(sample.warnings).toEqual([]);
  });

  it('parses Policy Editor V2 rules', () => {
    expect(sampleV2.rules).toHaveLength(4);
    const [block, large, medium, small] = sampleV2.rules;
    expect(block.action).toBe('BLOCK');
    expect(block.assets).toEqual(ASSETS);
    expect(block.destinations).toEqual([{ type: 'EXTERNAL', id: '*' }]);
    expect(block.dstAddressType).toBe('WHITELISTED');
    expect(large.approvals).toBe(2);
    expect(medium.approvals).toBe(1);
    expect(medium.amountMax).toBe(99999.99);
    expect(small.amountMax).toBe(24999.99);
    expect(small.action).toBe('ALLOW');
  });

  it('parses a V2 amountOverTime rule as velocity', () => {
    const p = parsePolicyJson(JSON.stringify({
      policy: {
        rules: [{
          policyEngineVersion: 'v2', type: 'TRANSFER', initiator: '*',
          source: { type: ['VAULT'], operator: 'INCLUDES' },
          destination: { type: ['VAULT'], operator: 'INCLUDES' },
          amountOverTime: { range: { min: '1000000' }, currency: 'USD', timePeriod: { seconds: '86400' } },
          verdict: { action: 'ALLOW' },
        }],
      },
    }));
    expect(p.rules[0].velocity).toBe(true);
    expect(p.rules[0].initiators).toEqual(['*']);
    expect(p.warnings.join(' ')).toMatch(/not simulated/i);
  });

  it('accepts single srcId/dstId legacy fields, operator string and bare arrays', () => {
    const p = parsePolicyJson(JSON.stringify([{ action: 'ALLOW', operator: 'u1', srcType: 'VAULT', srcId: '3', dstType: 'EXCHANGE', dstId: 'ex1', asset: 'ETH', amount: 5, weird: 1 }]));
    expect(p.rules[0].sources).toEqual([{ type: 'VAULT', id: '3' }]);
    expect(p.rules[0].destinations).toEqual([{ type: 'EXCHANGE', id: 'ex1' }]);
    expect(p.rules[0].initiators).toEqual(['u1']);
    expect(p.rules[0].notes.join()).toMatch(/weird/);
  });

  it('rejects input without rules', () => {
    expect(() => parsePolicyJson('{"foo":1}')).toThrow(/rules/);
    expect(() => parsePolicyJson('not json')).toThrow(/JSON/);
  });

  it('parses the CSV template', () => {
    const p = parseTemplateRows(csvToObjects(readFileSync(new URL('../../public/tap-rules-template.csv', import.meta.url), 'utf8')));
    expect(p.rules).toHaveLength(4);
    expect(p.rules[0].assets).toEqual(ASSETS);
    expect(p.rules[0].approvals).toBe(2);
    expect(p.rules[1].amountMax).toBe(24999.99);
    expect(p.rules[3].destinations[0].type).toBe('ONE_TIME_ADDRESS');
  });

  it('round-trips through the JSON export', () => {
    const again = parsePolicyJson(exportPolicyJson(sample));
    expect(again.rules).toHaveLength(sample.rules.length);
    again.rules.forEach((r, i) => {
      const o = sample.rules[i];
      expect([r.action, r.approvals, r.amountMin, r.amountMax, r.txType, r.velocity]).toEqual([o.action, o.approvals, o.amountMin, o.amountMax, o.txType, o.velocity]);
      expect(r.initiators).toEqual(o.initiators);
    });
  });

  it('CSV helpers quote and neutralise formulas', () => {
    expect(parseCsv('a,"b,c","d""e"\n1,2,3')).toEqual([['a', 'b,c', 'd"e'], ['1', '2', '3']]);
    expect(toCsv(['x'], [['=1+1'], ['-5']])).toBe("x\r\n'=1+1\r\n-5\r\n");
  });
});

describe('evaluator', () => {
  it('first match wins, top-down', () => {
    expect(evaluate(sample, tx({ amount: 1_500 })).outcome).toBe('ALLOW');
    const medium = evaluate(sample, tx({ amount: 50_000 }));
    expect(medium.outcome).toBe('REQUIRE_APPROVAL');
    expect(medium.approvals).toBe(1);
    expect(medium.ruleIndex).toBe(7);
    const big = evaluate(sample, tx({ amount: 150_000 }));
    expect(big.outcome).toBe('REQUIRE_APPROVAL');
    expect(big.approvals).toBe(2);
    expect(big.ruleIndex).toBe(6);
    expect(big.checks[0].reasons.join()).toMatch(/source/);
    expect(evaluate(sample, tx({ amount: 1_000_000 })).outcome).toBe('BLOCK');
  });

  it('blocks by default when nothing matches', () => {
    const p = pol([{ action: 'ALLOW', initiators: ['Treasury Ops'], sources: [{ type: 'VAULT', id: 'Payments' }], destinations: [{ type: '*', id: '*' }] }]);
    const r = evaluate(p, tx({ initiator: 'Nobody' }));
    expect(r.outcome).toBe('DEFAULT_BLOCK');
    expect(r.checks).toHaveLength(1);
  });

  it('catch-all block covers an initiator no other rule names', () => {
    const r = evaluate(sample, tx({ initiator: 'Nobody' }));
    expect(r.outcome).toBe('BLOCK');
    expect(r.ruleIndex).toBe(13);
  });

  it('explicit block rule', () => {
    const r = evaluate(sample, tx({ initiator: 'Treasury Ops', source: { type: 'VAULT', id: 'Cold Storage' }, destination: { type: 'UNMANAGED', id: 'Vendor Payout Wallet', subType: 'EXTERNAL' } }));
    expect(r.outcome).toBe('BLOCK');
    expect(r.ruleIndex).toBe(13);
    const cold = evaluate(sample, tx({ initiator: 'Treasury Ops', source: { type: 'VAULT', id: 'Cold Storage' }, destination: { type: 'VAULT', id: 'Treasury Warm' }, amount: 8_000_000 }));
    expect(cold.outcome).toBe('REQUIRE_APPROVAL');
    expect(cold.approvals).toBe(3);
    expect(cold.ruleIndex).toBe(3);
  });

  it('respects destination address type', () => {
    const r = evaluate(sample, tx({ destination: { type: 'ONE_TIME_ADDRESS', id: '(one-time address)' }, dstAddressType: 'ONE_TIME' }));
    expect(r.outcome).toBe('BLOCK');
    expect(r.ruleIndex).toBe(2);
  });

  it('amount bounds are inclusive and V2 max is respected', () => {
    const p = pol([{ action: 'ALLOW', amountMin: 10, amountMax: 20, sources: [{ type: '*', id: '*' }], destinations: [{ type: '*', id: '*' }] }]);
    expect(evaluate(p, tx({ amount: 10 })).outcome).toBe('ALLOW');
    expect(evaluate(p, tx({ amount: 20 })).outcome).toBe('ALLOW');
    expect(evaluate(p, tx({ amount: 20.01 })).outcome).toBe('DEFAULT_BLOCK');
    expect(evaluate(p, tx({ amount: 9.99 })).outcome).toBe('DEFAULT_BLOCK');
  });

  it('V2 EXTERNAL category types', () => {
    expect(evaluate(sampleV2, tx({ amount: 50 })).outcome).toBe('ALLOW');
    expect(evaluate(sampleV2, tx({ amount: 25_000 })).outcome).toBe('REQUIRE_APPROVAL');
    expect(evaluate(sampleV2, tx({ amount: 25_000 })).approvals).toBe(1);
    expect(evaluate(sampleV2, tx({ amount: 100_000 })).approvals).toBe(2);
    expect(evaluate(sampleV2, tx({ destination: { type: 'VAULT', id: 'Treasury Warm' } })).outcome).toBe('DEFAULT_BLOCK');
  });

  it('does not simulate non-transfer transactions', () => {
    expect(evaluate(sample, tx({ txType: 'CONTRACT_CALL' })).outcome).toBe('NOT_SIMULATED');
  });

  it('asset matching is case-insensitive', () => {
    const r = evaluate(sample, tx({ asset: 'btc', amount: 100 }));
    expect(r.outcome).toBe('ALLOW');
  });
});

describe('bulk scenarios', () => {
  it('runs the scenario template with expectations', () => {
    const rows = runBulk(sample, parseScenarioCsv(readFileSync(new URL('../../public/scenarios-template.csv', import.meta.url), 'utf8')));
    expect(rows).toHaveLength(8);
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by.T1.pass).toBe(true);
    expect(by.T2.outcome).toBe('APPROVAL:2');
    expect(by.T2.pass).toBe(true);
    expect(by.T3.pass).toBe(true);
    expect(by.T4.outcome).toBe('APPROVAL:2');
    expect(by.T4.pass).toBe(true);
    expect(by.T5.pass).toBe(true);
    expect(by.T6.pass).toBe(true);
    expect(by.T7.outcome).toBe('NOT_SIMULATED');
    expect(by.T7.pass).toBe(null);
    expect(by.T8.outcome).toBe('ALLOW');
    expect(by.T8.pass).toBe(true);
    expect(rows.filter((r) => r.expected).every((r) => r.pass)).toBe(true);
  });
});

describe('example transaction for a newly loaded policy', () => {
  it('fills every tester field from the first usable rule, not only the initiator', () => {
    const ex = exampleTransaction(sample);
    expect(ex).toMatchObject({
      initiator: 'Treasury Ops',
      source: { type: 'VAULT', id: 'Quarantine/Incoming' },
      destination: { type: 'VAULT', id: 'Treasury Warm' },
      dstAddressType: 'WHITELISTED',
      asset: 'BTC',
      txType: 'TRANSFER',
    });
    expect(ex.amount).toBeGreaterThanOrEqual(0);
    expect(ex.amount).toBeLessThanOrEqual(1000);
    expect(evaluate(sample, ex).ruleIndex).toBe(0);

    const v2 = exampleTransaction(sampleV2);
    expect(v2.initiator).toBe('API: Payments Service');
    expect(v2.source).toEqual({ type: 'VAULT', id: 'Payments' });
    expect(v2.destination.type).toBe('UNMANAGED');
    expect(v2.asset).toBe('BTC');
    expect(v2.amount).toBe(100_000);
    expect(v2.dstAddressType).toBe('WHITELISTED');
    const matched = evaluate(sampleV2, v2);
    expect(matched.outcome).toBe('REQUIRE_APPROVAL');
    expect(matched.ruleIndex).toBe(1);
  });
});

describe('gap finder', () => {
  const report = findGaps(sample);
  const cats = (c: string) => report.findings.filter((f) => f.category === c);

  it('generates scenarios from the policy domain, including an asset the policy never names', () => {
    const d = buildDomain(sample);
    expect(d.initiators).toEqual(expect.arrayContaining(['Treasury Ops', 'Trading Desk', 'Finance Approvers', 'API: Payments Service', 'API: Market Maker Bot', '(unknown initiator)']));
    expect(d.assets).toEqual(expect.arrayContaining([...ASSETS, 'UNLISTED_ASSET']));
    expect(d.assets.filter((a) => a !== 'UNLISTED_ASSET').sort()).toEqual([...ASSETS].sort());
    expect(d.sources.map((s) => s.id)).toEqual(expect.arrayContaining(['Treasury Hot', 'Treasury Warm', 'Cold Storage', 'Trading', 'Client Omnibus', 'Payments', 'Quarantine/Incoming', 'Exchange A', 'Exchange B']));
    expect(d.amounts).toEqual(expect.arrayContaining([0, 999, 1_000, 1_001, 24_999, 25_000, 25_001, 100_000, 1_000_000, 5_000_000]));
    expect(scenarioCount(d)).toBeGreaterThan(1000);
    expect(report.scenarioCount).toBeGreaterThan(1000);
    expect(report.truncated).toBe(false);
  });

  it('finds the shadowed cold-storage cap', () => {
    const s = cats('Shadowed rule');
    expect(s.map((f) => f.ruleIndexes[0])).toContain(4);
    expect(s.find((f) => f.ruleIndexes[0] === 4)!.ruleIndexes).toContain(3);
  });

  it('flags the deliberate demo weaknesses and still probes an unlisted asset', () => {
    expect(cats('Unlimited amount').map((f) => f.ruleIndexes[0])).toContain(9);
    expect(cats('Quarantine / cold vault').some((f) => f.title.includes('Quarantine/Incoming'))).toBe(true);
    expect(cats('Single approver').map((f) => f.ruleIndexes[0])).toContain(7);
    expect(cats('Unknown initiator')).toHaveLength(0);
    expect(cats('One-time address')).toHaveLength(0);
    expect(cats('Not simulated')).toHaveLength(0);
    expect(report.domain.assets).toContain('UNLISTED_ASSET');
  });

  it('every scenario finding has a replayable example that reproduces the outcome', () => {
    for (const f of report.findings.filter((f) => f.example && f.ruleIndexes.length && f.category !== 'Shadowed rule')) {
      const r = evaluate(sample, f.example!);
      expect(r.ruleIndex).toBe(f.ruleIndexes[0]);
    }
  });

  it('flags a broad any-to-any allow rule as critical', () => {
    const p = pol([{ action: 'ALLOW', approvals: 0, sources: [{ type: '*', id: '*' }], destinations: [{ type: '*', id: '*' }] }]);
    const r = findGaps(p);
    expect(r.findings.some((f) => f.category === 'Broad wildcard' && f.severity === 'critical')).toBe(true);
  });

  it('flags a rule whose max is below its min as unreachable', () => {
    const p = pol([{ action: 'ALLOW', amountMin: 100, amountMax: 10, sources: [{ type: 'VAULT', id: 'A' }], destinations: [{ type: 'VAULT', id: 'B' }] }]);
    expect(findGaps(p).findings.some((f) => f.category === 'Unreachable rule')).toBe(true);
  });

  it('stays fast on a large policy', () => {
    const rules: Partial<Rule>[] = [];
    for (let i = 0; i < 60; i++)
      rules.push({
        name: `r${i}`,
        initiators: [`G${i % 7}`],
        sources: [{ type: 'VAULT', id: `V${i % 12}` }],
        destinations: [{ type: 'VAULT', id: `V${(i + 3) % 12}` }, { type: 'UNMANAGED', id: '*' }],
        assets: [`A${i % 9}`],
        amountMin: (i % 5) * 10_000,
        action: i % 3 ? 'ALLOW' : 'REQUIRE_APPROVAL',
        approvals: i % 3 ? 0 : 2,
      });
    const r = findGaps(pol(rules));
    expect(r.scenarioCount).toBeGreaterThan(50_000);
    expect(r.durationMs).toBeLessThan(10_000);
  });
});

describe('asset combo source list', () => {
  it('lists policy assets first and common ids that the policy does not already name', () => {
    const groups = assetChoices(['eth', 'USDT_ERC20', 'UNLISTED_ASSET', '*', 'eth']);
    expect(groups.map((g) => g.label)).toEqual(['In your policy', 'Common assets']);
    expect(groups[0].assets).toEqual(['eth', 'USDT_ERC20']);
    expect(groups[1].assets).not.toContain('USDT_ERC20');
    expect(groups[1].assets).not.toContain('ETH');
    expect(groups[1].assets).toContain('BTC');
    expect(groups[1].assets).toContain('DOGE');
    expect(groups[1].assets).toContain('BASECHAIN_ETH');
    expect(COMMON_ASSETS.length).toBeGreaterThanOrEqual(25);
    const demo = assetChoices(buildDomain(sample).assets);
    expect(demo[0].assets).toEqual(ASSETS);
    expect(demo[1].assets).toContain('USDT_TRX');
    expect(demo[1].assets).not.toContain('BTC');
  });
});

describe('word list to sensitive regex', () => {
  it('matches vault names case-insensitively and escapes regex metacharacters', () => {
    const re = new RegExp(wordsToSensitivePattern('quarantine, cold, deep storage, a.b'), 'i');
    expect(re.test('Quarantine/Incoming')).toBe(true);
    expect(re.test('Cold Storage')).toBe(true);
    expect(re.test('deep-storage')).toBe(true);
    expect(re.test('deep storage')).toBe(true);
    expect(re.test('Treasury Hot')).toBe(false);
    expect(re.test('a.b')).toBe(true);
    expect(re.test('axb')).toBe(false);
    expect(wordsToSensitivePattern('  ,  ')).toBe('');
    const defaults = new RegExp(DEFAULT_SENSITIVE, 'i');
    expect(defaults.test('Quarantine/Incoming')).toBe(true);
    expect(defaults.test('Cold Storage')).toBe(true);
    expect(defaults.test('Treasury Warm')).toBe(false);
  });
});
