import { useRef, useState } from 'react';
import { describeEndpoint, fmtAmount, parseScenarioCsv, runBulk, toCsv, type BulkRow, type Policy, type Transaction } from '../engine';
import { download } from '../files';
import { Badge, Label, OutcomeBadge, ScopeNotice } from './common';

export function BulkTab({ policy, rows, setRows, label, replay }: { policy: Policy; rows: BulkRow[] | null; setRows: (r: BulkRow[] | null) => void; label: Label; replay: (t: Transaction) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');
  const results = rows ? runBulk(policy, rows) : null;
  const load = (text: string) => {
    try {
      const parsed = parseScenarioCsv(text);
      if (!parsed.length) throw new Error('No scenario rows found. Check the header row (see the template).');
      setRows(parsed);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const withExp = results?.filter((r) => r.expected) ?? [];
  const passed = withExp.filter((r) => r.pass).length;
  const exportCsv = () => {
    if (!results) return;
    download(
      'tap-bulk-results.csv',
      toCsv(
        ['id', 'initiator', 'source', 'destination', 'address_type', 'asset', 'amount', 'tx_type', 'expected', 'result', 'matched_rule', 'pass', 'error'],
        results.map((r) => [
          r.id, r.tx?.initiator, r.tx && `${r.tx.source.type}:${r.tx.source.id}`, r.tx && `${r.tx.destination.type}:${r.tx.destination.id}`, r.tx?.dstAddressType,
          r.tx?.asset, r.tx?.amount, r.tx?.txType, r.expected ?? '', r.outcome ?? '', r.ruleIndex !== undefined && r.ruleIndex >= 0 ? `${r.ruleIndex + 1}: ${policy.rules[r.ruleIndex]?.name}` : r.outcome ? 'default block' : '',
          r.pass === null || r.pass === undefined ? '' : r.pass ? 'PASS' : 'FAIL', r.error ?? '',
        ]),
      ),
      'text/csv',
    );
  };
  return (
    <section>
      <div className="section-head">
        <div>
          <h2>Bulk scenarios</h2>
          <p className="muted">Upload your own list of transactions (CSV). Add an <code>expected</code> column to get a pass / fail report. Results re-run automatically when you edit rules.</p>
        </div>
        <div className="btn-row">
          <a className="btn" href="./scenarios-template.csv" download>Scenario template (CSV)</a>
          <button className="btn primary" onClick={() => fileRef.current?.click()}>Upload scenarios CSV</button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) load(await f.text());
            e.target.value = '';
          }} />
        </div>
      </div>
      <details className="paste">
        <summary>…or paste CSV</summary>
        <textarea rows={6} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="id,initiator,source,destination,address_type,asset,amount,tx_type,expected" />
        <button className="btn" onClick={() => load(paste)} disabled={!paste.trim()}>Run pasted scenarios</button>
      </details>
      {error && <div className="notice error">{error}</div>}
      {results && (
        <>
          <div className="summary-bar">
            <span><strong>{results.length}</strong> scenarios</span>
            {withExp.length > 0 && <><Badge kind="allow">{passed} pass</Badge><Badge kind="block">{withExp.length - passed} fail</Badge></>}
            <span className="muted small">{results.length - withExp.length} without expectation</span>
            <span className="spacer" />
            <button className="btn" onClick={exportCsv}>Export CSV</button>
            <button className="btn ghost" onClick={() => setRows(null)}>Clear</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>ID</th><th>Transaction</th><th>Expected</th><th>Result</th><th>Matched rule</th><th>Check</th><th></th></tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr key={i} className={r.pass === false ? 'fail-row' : ''}>
                    <td>{r.id}</td>
                    <td>{r.tx ? <>{fmtAmount(r.tx.amount)} {r.tx.asset} · {describeEndpoint(r.tx.source, label)} → {describeEndpoint(r.tx.destination, label)}{r.tx.dstAddressType === 'ONE_TIME' && r.tx.destination.type !== 'ONE_TIME_ADDRESS' ? ' (one-time)' : ''} · by {label(r.tx.initiator)}{r.tx.txType !== 'TRANSFER' ? ` · ${r.tx.txType}` : ''}</> : <span className="error">{r.error}</span>}</td>
                    <td className="nowrap">{r.expected ?? <span className="muted">–</span>}</td>
                    <td>{r.outcome && <OutcomeBadge outcome={r.outcome.startsWith('APPROVAL') ? 'REQUIRE_APPROVAL' : r.outcome} approvals={Number(r.outcome.split(':')[1] ?? 0)} />}</td>
                    <td>{r.ruleIndex !== undefined && r.ruleIndex >= 0 ? `Rule ${r.ruleIndex + 1}: ${policy.rules[r.ruleIndex]?.name}` : r.outcome === 'BLOCK' ? <span className="muted">no rule (default block)</span> : ''}</td>
                    <td>{r.pass === true ? <Badge kind="allow">PASS</Badge> : r.pass === false ? <Badge kind="block">FAIL</Badge> : <span className="muted">–</span>}</td>
                    <td>{r.tx && <button className="btn small" onClick={() => replay(r.tx!)}>Open in tester</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {!results && !error && <div className="empty">No scenarios loaded yet. Download the template to see the columns, or use <strong>Find gaps</strong> to generate scenarios automatically.</div>}
      <ScopeNotice />
    </section>
  );
}
