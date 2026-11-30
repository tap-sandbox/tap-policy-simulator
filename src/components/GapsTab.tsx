import { useMemo, useState } from 'react';
import { defaultHighAmount, describeEndpoint, DEFAULT_SENSITIVE_WORDS, fmtAmount, SEVERITIES, toCsv, wordsToSensitivePattern, type GapReport, type Policy, type Severity, type Transaction } from '../engine';
import { download } from '../files';
import { Badge, Label, ScopeNotice } from './common';

const SEV_TEXT: Record<Severity, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Info' };

export function GapsTab({ policy, report, run, label, replay, step }: { policy: Policy; report: GapReport | null; run: (high: number, pattern: string) => void; label: Label; replay: (t: Transaction) => void; step?: number }) {
  const suggested = useMemo(() => defaultHighAmount(policy), [policy]);
  const [high, setHigh] = useState<string>('');
  const [words, setWords] = useState(DEFAULT_SENSITIVE_WORDS);
  const [filter, setFilter] = useState<Severity | 'all'>('all');
  const [busy, setBusy] = useState(false);
  const go = () => {
    setBusy(true);
    setTimeout(() => {
      run(high.trim() === '' ? suggested : Number(high), wordsToSensitivePattern(words));
      setBusy(false);
    }, 20);
  };
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, report?.findings.filter((f) => f.severity === s).length ?? 0])) as Record<Severity, number>;
  const shown = report?.findings.filter((f) => filter === 'all' || f.severity === filter) ?? [];
  const exportCsv = () => {
    if (!report) return;
    const ex = (t?: Transaction) => (t ? [t.initiator, `${t.source.type}:${t.source.id}`, `${t.destination.type}:${t.destination.id}`, t.dstAddressType, t.asset, t.amount] : ['', '', '', '', '', '']);
    download(
      'tap-gap-report.csv',
      toCsv(
        ['id', 'severity', 'category', 'title', 'detail', 'rules', 'scenario_count', 'example_initiator', 'example_source', 'example_destination', 'example_address_type', 'example_asset', 'example_amount'],
        report.findings.map((f) => [f.id, f.severity, f.category, f.title, f.detail, f.ruleIndexes.map((i) => i + 1).join(' '), f.count, ...ex(f.example)]),
      ),
      'text/csv',
    );
  };
  return (
    <section>
      <div className="section-head">
        <div>
          {step && <div className="step"><span className="step-num">{step}</span> Test a transaction or find gaps</div>}
          <h2>Find gaps</h2>
          <p className="muted">
            Generates test transactions from your policy (every initiator, account and asset it mentions, plus unknown ones) at zero, around each threshold and at a very
            large amount, then reports likely gaps. Nothing leaves your browser.
          </p>
        </div>
      </div>
      <div className="gap-actions">
        <button className="btn primary gap-run" onClick={go} disabled={busy || policy.rules.length === 0}>{busy ? 'Running…' : report ? 'Run again' : 'Find gaps'}</button>
        <details className="gap-settings">
          <summary>Settings (optional)</summary>
          <div className="gap-settings-grid">
            <label>
              <span className="gap-label">What counts as a large transfer?</span>
              <input type="number" min="0" value={high} placeholder={fmtAmount(suggested)} onChange={(e) => setHigh(e.target.value)} />
              <span className="field-help">Transfers at or above this amount are checked for approval and multiple approvers. Leave blank to use the lowest amount your policy already sends for approval.</span>
            </label>
            <label>
              <span className="gap-label">Words that mark cold or quarantine vaults</span>
              <input value={words} onChange={(e) => setWords(e.target.value)} spellCheck={false} />
              <span className="field-help">Vaults whose names contain any of these words are checked for transfers that are allowed without approval.</span>
            </label>
          </div>
        </details>
      </div>

      <ScopeNotice />

      {report && (
        <>
          <div className="summary-bar">
            <span><strong>{report.scenarioCount.toLocaleString()}</strong> scenarios in {report.durationMs} ms</span>
            <span className="small muted">
              allowed {(report.outcomeCounts.ALLOW ?? 0).toLocaleString()} · approval {(report.outcomeCounts.REQUIRE_APPROVAL ?? 0).toLocaleString()} · blocked by rule {(report.outcomeCounts.BLOCK ?? 0).toLocaleString()} · default block {(report.outcomeCounts.DEFAULT_BLOCK ?? 0).toLocaleString()}
            </span>
            <span className="spacer" />
            <button className="btn" onClick={exportCsv}>Export report CSV</button>
          </div>
          {report.truncated && <div className="notice warn">The policy produced more scenarios than the safety cap; only the first {report.scenarioCount.toLocaleString()} were evaluated.</div>}
          <div className="sev-filter">
            <button className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>All ({report.findings.length})</button>
            {SEVERITIES.map((s) => (
              <button key={s} className={`chip sev-${s} ${filter === s ? 'on' : ''}`} onClick={() => setFilter(s)} disabled={!counts[s]}>
                {SEV_TEXT[s]} ({counts[s]})
              </button>
            ))}
          </div>
          {report.findings.length === 0 && <div className="empty">No findings. Nice.</div>}
          {SEVERITIES.filter((s) => filter === 'all' || filter === s).map((s) => {
            const list = shown.filter((f) => f.severity === s);
            if (!list.length) return null;
            return (
              <div key={s} className="sev-group">
                <h3 className={`sev-title sev-${s}`}>{SEV_TEXT[s]} <span className="muted">({list.length})</span></h3>
                {list.map((f) => (
                  <article key={f.id} className={`finding sev-${f.severity}`}>
                    <div className="finding-head">
                      <Badge kind={`sev-${f.severity}`}>{SEV_TEXT[f.severity]}</Badge>
                      <span className="cat">{f.category}</span>
                      <span className="fid muted small">{f.id}</span>
                    </div>
                    <h4>{f.title}</h4>
                    <p>{f.detail}</p>
                    <div className="finding-foot">
                      {f.example && (
                        <span className="small muted example">
                          Example: {fmtAmount(f.example.amount)} {f.example.asset} · {describeEndpoint(f.example.source, label)} → {describeEndpoint(f.example.destination, label)}
                          {f.example.dstAddressType === 'ONE_TIME' && f.example.destination.type !== 'ONE_TIME_ADDRESS' ? ' (one-time)' : ''} · by {label(f.example.initiator)}
                        </span>
                      )}
                      {f.count > 0 && <span className="small muted">{f.count.toLocaleString()} {f.category === 'Uncovered route' ? 'destination(s)' : f.category === 'Partial coverage' ? 'combination(s)' : 'scenario(s)'}</span>}
                      <span className="spacer" />
                      {f.example && <button className="btn small" onClick={() => replay(f.example!)}>Replay in tester</button>}
                    </div>
                  </article>
                ))}
              </div>
            );
          })}
        </>
      )}
      {!report && <div className="empty">Press <strong>Find gaps</strong> to analyse the loaded policy. Nothing leaves your browser.</div>}
    </section>
  );
}
