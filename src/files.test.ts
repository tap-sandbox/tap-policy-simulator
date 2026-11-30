import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readPolicyFile } from './files';

const file = (path: string, name: string) => new File([readFileSync(new URL(`../public/${path}`, import.meta.url))], name);

describe('policy file upload', () => {
  it('reads a Fireblocks JSON export', async () => {
    const p = await readPolicyFile(file('sample-policy-v2.json', 'export.json'));
    expect(p.rules).toHaveLength(4);
    expect(p.sourceFormat).toMatch(/V2/);
  });
  it('reads the CSV template', async () => {
    expect((await readPolicyFile(file('tap-rules-template.csv', 'rules.csv'))).rules).toHaveLength(4);
  });
  it('reads the XLSX template', async () => {
    const p = await readPolicyFile(file('tap-rules-template.xlsx', 'rules.xlsx'));
    expect(p.rules).toHaveLength(4);
    expect(p.rules[0].approvals).toBe(2);
  });
  it('reports a clear error for a non-policy file', async () => {
    await expect(readPolicyFile(new File(['{"hello":1}'], 'x.json'))).rejects.toThrow(/rules/);
  });
  it('rejects an empty, whitespace-only, or zero-rule upload', async () => {
    await expect(readPolicyFile(new File([], 'empty.json'))).rejects.toThrow(/empty or has no rules/);
    await expect(readPolicyFile(new File([' \n\t '], 'blank.json'))).rejects.toThrow(/empty or has no rules/);
    await expect(readPolicyFile(new File(['{"rules":[]}'], 'empty.json'))).rejects.toThrow(/empty or has no rules/);
    await expect(readPolicyFile(new File(['name,initiators\n'], 'rules.csv'))).rejects.toThrow(/empty or has no rules/);
  });
});
