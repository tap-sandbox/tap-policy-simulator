import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildDomain, emptyRule, evaluate, exportPolicyJson, findGaps, parseCsv, parsePolicyJson, parseScenarioCsv,
  parseTemplateRows, csvToObjects, runBulk, scenarioCount, toCsv, type Policy, type Rule, type Transaction,
} from './index';

const sample = parsePolicyJson(readFileSync(new URL('../../public/sample-policy.json', import.meta.url), 'utf8'));
const sampleV2 = parsePolicyJson(readFileSync(new URL('../../public/sample-policy-v2.json', import.meta.url), 'utf8'));

const tx = (o: Partial<Transaction>): Transaction => ({
  initiator: 'Withdrawal-API',
  source: { type: 'VAULT', id: 'Hot-Wallet' },
  destination: { type: 'UNMANAGED', id: 'Client-1', subType: 'EXTERNAL' },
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
    const r2 = sample.rules[1];
    expect(r2.action).toBe('REQUIRE_APPROVAL');
    expect(r2.approvals).toBe(3);
    expect(r2.initiators).toEqual(['Treasury-Team']);
    expect(sample.rules[4].approvals).toBe(1); // authorizersCount
    expect(sample.rules[11].initiators).toEqual(['*']);
    expect(sample.rules[12].velocity).toBe(true);
    expect(sample.rules[13].txType).toBe('CONTRACT_CALL');
    expect(sample.warnings.join(' ')).toMatch(/not simulated/i);
  });

  it('parses Policy Editor V2 rules', () => {
    expect(sampleV2.rules).toHaveLength(3);
    const [a, b, c] = sampleV2.rules;
    expect(a.assets).toEqual(['BTC', 'ETH']);
    expect(a.destinations).toEqual([{ type: 'EXTERNAL', id: '*' }]);
    expect(a.dstAddressType).toBe('WHITELISTED');
    expect(a.approvals).toBe(2);
    expect(b.amountMax).toBe(9999.99);
    expect(c.initiators).toEqual(['*']);
    expect(c.velocity).toBe(true);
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
    expect(p.rules[0].assets).toEqual(['BTC', 'ETH']);
    expect(p.rules[1].amountMax).toBe(9999.99);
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
    expect(evaluate(sample, tx({ amount: 49_999 })).outcome).toBe('ALLOW');
    const big = evaluate(sample, tx({ amount: 50_000 }));
    expect(big.outcome).toBe('REQUIRE_APPROVAL');
    expect(big.approvals).toBe(2);
    expect(big.ruleIndex).toBe(2);
    expect(big.checks[0].reasons.join()).toMatch(/source/);
    expect(big.checks[1].reasons.join()).toMatch(/initiator/);
  });

  it('blocks by default when nothing matches', () => {
    const r = evaluate(sample, tx({ initiator: 'Nobody' }));
    expect(r.outcome).toBe('DEFAULT_BLOCK');
    expect(r.checks.length).toBe(sample.rules.length);
  });

  it('explicit block rule', () => {
    const r = evaluate(sample, tx({ source: { type: 'VAULT', id: 'Cold-Storage' } }));
    expect(r.outcome).toBe('BLOCK');
    expect(r.ruleIndex).toBe(0);
  });

  it('respects destination address type', () => {
    const r = evaluate(sample, tx({ destination: { type: 'ONE_TIME_ADDRESS', id: '(one-time address)' }, dstAddressType: 'ONE_TIME' }));
    expect(r.outcome).toBe('DEFAULT_BLOCK');
    const r2 = evaluate(sample, tx({ initiator: 'Ops-Team', destination: { type: 'ONE_TIME_ADDRESS', id: '(one-time address)' }, dstAddressType: 'ONE_TIME' }));
    expect(r2.outcome).toBe('REQUIRE_APPROVAL');
  });

  it('amount bounds are inclusive and V2 max is respected', () => {
    const p = pol([{ action: 'ALLOW', amountMin: 10, amountMax: 20, sources: [{ type: '*', id: '*' }], destinations: [{ type: '*', id: '*' }] }]);
    expect(evaluate(p, tx({ amount: 10 })).outcome).toBe('ALLOW');
    expect(evaluate(p, tx({ amount: 20 })).outcome).toBe('ALLOW');
    expect(evaluate(p, tx({ amount: 20.01 })).outcome).toBe('DEFAULT_BLOCK');
    expect(evaluate(p, tx({ amount: 9.99 })).outcome).toBe('DEFAULT_BLOCK');
  });

  it('V2 EXTERNAL / INTERNAL category types', () => {
    expect(evaluate(sampleV2, tx({ initiator: 'Ops-Team', amount: 50 })).outcome).toBe('ALLOW');
    expect(evaluate(sampleV2, tx({ initiator: 'Ops-Team', amount: 10_000 })).outcome).toBe('REQUIRE_APPROVAL');
    const internal = evaluate(sampleV2, tx({ initiator: 'x', destination: { type: 'VAULT', id: 'B' } }));
    expect(internal.outcome).toBe('ALLOW');
    expect(internal.notes.join()).toMatch(/velocity/i);
  });

  it('does not simulate non-transfer transactions', () => {
    expect(evaluate(sample, tx({ txType: 'CONTRACT_CALL' })).outcome).toBe('NOT_SIMULATED');
  });

  it('asset matching is case-insensitive', () => {
    const r = evaluate(sample, tx({ initiator: 'Ops-Team', source: { type: 'VAULT', id: 'Gas-Station' }, destination: { type: 'VAULT', id: 'X' }, asset: 'eth' }));
    expect(r.outcome).toBe('ALLOW');
  });
});

describe('bulk scenarios', () => {
  it('runs the scenario template with expectations', () => {
    const rows = runBulk(sample, parseScenarioCsv(readFileSync(new URL('../../public/scenarios-template.csv', import.meta.url), 'utf8')));
    expect(rows).toHaveLength(7);
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by.T1.pass).toBe(true);
    expect(by.T2.pass).toBe(true);
    expect(by.T3.pass).toBe(true);
    expect(by.T4.outcome).toBe('APPROVAL:2'); // rule 6 shadows the 500k rule
    expect(by.T4.pass).toBe(false);
    expect(by.T5.pass).toBe(false);
    expect(by.T6.pass).toBe(false);
    expect(by.T7.outcome).toBe('NOT_SIMULATED');
  });
});

describe('gap finder', () => {
  const report = findGaps(sample);
  const cats = (c: string) => report.findings.filter((f) => f.category === c);

  it('generates scenarios from the policy domain', () => {
    const d = buildDomain(sample);
    expect(d.initiators).toContain('(unknown initiator)');
    expect(d.assets).toContain('UNLISTED_ASSET');
    expect(d.amounts).toEqual(expect.arrayContaining([0, 49_999, 50_000, 50_001, 250_000, 500_001]));
    expect(scenarioCount(d)).toBeGreaterThan(1000);
    expect(report.scenarioCount).toBeGreaterThan(1000);
    expect(report.truncated).toBe(false);
  });

  it('finds the shadowed 500k rule', () => {
    const s = cats('Shadowed rule');
    expect(s.map((f) => f.ruleIndexes[0])).toContain(7);
    expect(s.find((f) => f.ruleIndexes[0] === 7)!.ruleIndexes).toContain(5);
  });

  it('flags unknown initiator, unlimited allows, quarantine path, single approver and wildcard asset', () => {
    expect(cats('Unknown initiator').some((f) => f.severity === 'critical' && f.ruleIndexes[0] === 11)).toBe(true);
    expect(cats('Unlimited amount').map((f) => f.ruleIndexes[0])).toEqual(expect.arrayContaining([8, 9, 10]));
    expect(cats('Quarantine / cold vault').some((f) => f.title.includes('Quarantine-Vault'))).toBe(true);
    expect(cats('Single approver').map((f) => f.ruleIndexes[0])).toContain(4);
    expect(cats('Not simulated')).toHaveLength(2);
    expect(cats('Uncovered route').length).toBeGreaterThan(0);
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
