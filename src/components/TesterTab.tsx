import { useMemo, type ReactNode } from 'react';
import { outcomeLabel, assetChoices, buildDomain, describeEndpoint, endpointKey, evaluate, fmtAmount, ONE_TIME, OTHER_VAULT, UNKNOWN_INITIATOR, UNLISTED_ASSET, WHITELISTED_EXTERNAL, type Endpoint, type EvalResult, type Policy, type Rule, type Transaction } from '../engine';
import { ComboBox, type ComboGroup } from './ComboBox';
import { ActionBadge, Label, ScopeNotice, amountRange, endpoints, listOrAny, outcomeKind } from './common';

const TYPES = ['VAULT', 'UNMANAGED', 'EXCHANGE', 'ONE_TIME_ADDRESS', 'NETWORK_CONNECTION', 'FIAT_ACCOUNT'];
const TX_TYPES = ['TRANSFER', 'CONTRACT_CALL', 'RAW', 'TYPED_MESSAGE', 'APPROVE', 'MINT', 'BURN', 'STAKE'];

const catchAllLabel = (e: Endpoint): string | null => {
  const key = endpointKey(e);
  if (key === endpointKey(OTHER_VAULT)) return 'Other / unknown';
  if (key === endpointKey(WHITELISTED_EXTERNAL)) return 'Whitelisted external address';
  if (key === endpointKey(ONE_TIME)) return 'One-time address';
  if (e.id.startsWith('(')) return describeEndpoint(e);
  return null;
};

function EndpointPicker({ value, options, onChange, label, idLabel }: { value: Endpoint; options: Endpoint[]; onChange: (e: Endpoint) => void; label: Label; idLabel: string }) {
  const key = endpointKey(value);
  const known = options.some((o) => endpointKey(o) === key);
  const groups: ComboGroup[] = useMemo(() => {
    const policy: ComboGroup['options'] = [];
    const other: ComboGroup['options'] = [];
    for (const o of options) {
      // Rules that say "any exchange" also produce a generic "(other …)" probe. The tester already offers Other / unknown, a whitelisted address and a one-time address.
      if (o.id.startsWith('(other ') && endpointKey(o) !== endpointKey(OTHER_VAULT)) continue;
      const special = catchAllLabel(o);
      const opt = { value: endpointKey(o), label: special ?? describeEndpoint(o, label) };
      if (special) other.push(opt);
      else policy.push(opt);
    }
    other.push({ value: '__custom', label: 'Custom…' });
    return [
      { label: 'In your policy', options: policy },
      { label: 'Other / unknown', options: other },
    ];
  }, [options, label]);
  return (
    <div className="picker">
      <ComboBox
        ariaLabel={idLabel}
        value={known ? key : '__custom'}
        groups={groups}
        onChange={(next) => {
          if (next === '__custom') onChange({ type: 'VAULT', id: '' });
          else {
            const found = options.find((o) => endpointKey(o) === next);
            if (found) onChange(found);
          }
        }}
      />
      {!known && (
        <div className="picker-custom">
          <select value={value.type} onChange={(e) => onChange({ ...value, type: e.target.value })} aria-label={`${idLabel} type`}>
            {TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
          <input value={value.id} placeholder={`${idLabel} id or name`} onChange={(e) => onChange({ ...value, id: e.target.value })} />
          <select value={value.subType ?? ''} onChange={(e) => onChange({ ...value, subType: e.target.value || undefined })} aria-label={`${idLabel} sub type`}>
            <option value="">no sub type</option>
            <option value="INTERNAL">INTERNAL</option>
            <option value="EXTERNAL">EXTERNAL</option>
            <option value="CONTRACT">CONTRACT</option>
          </select>
        </div>
      )}
    </div>
  );
}

function traceSummary(result: EvalResult): string | null {
  if (result.ruleIndex < 0) return result.checks.length ? 'No rule matched, blocked by default' : null;
  if (result.ruleIndex === 0) return null;
  if (result.ruleIndex === 1) return 'Rule 1 did not match';
  return `Rules 1–${result.ruleIndex} did not match`;
}

function Trace({ result, rules, tx }: { result: EvalResult; rules: Rule[]; tx: Transaction }) {
  const missed = result.checks.filter((c) => !c.matched);
  const later = result.ruleIndex >= 0 && result.ruleIndex < rules.length - 1;
  const summary = traceSummary(result);
  const notes = result.notes.filter((n) => !n.startsWith('No rule matched'));
  if (!summary && missed.length === 0 && !later && notes.length === 0) return null;
  const key = `${tx.initiator}|${endpointKey(tx.source)}|${endpointKey(tx.destination)}|${tx.dstAddressType}|${tx.asset}|${tx.amount}|${tx.txType}`;
  return (
    <>
      {notes.length > 0 && <ul className="notes">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      {summary && <p className="trace-summary">{summary}</p>}
      {(missed.length > 0 || later) && (
        <details className="trace-details" key={key}>
          <summary>Show details</summary>
          <ol className="trace">
            {missed.map((c) => (
              <li key={c.ruleIndex} className={c.skipped ? 'skip' : 'miss'}>
                <span className="mark">{c.skipped ? '–' : '✗'}</span>
                <div>
                  <strong>Rule {c.ruleIndex + 1}</strong> {rules[c.ruleIndex].name}
                  {c.reasons.length > 0 && <ul className="reasons">{c.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>}
                </div>
              </li>
            ))}
            {later && (
              <li className="skip"><span className="mark">·</span><div className="small muted">Rules {result.ruleIndex + 2}–{rules.length} are not evaluated (first match wins).</div></li>
            )}
          </ol>
        </details>
      )}
    </>
  );
}

export function TesterTab({ policy, tx, setTx, label, hint, step }: { policy: Policy; tx: Transaction; setTx: (t: Transaction) => void; label: Label; hint?: ReactNode; step?: number }) {
  const domain = useMemo(() => buildDomain(policy), [policy]);
  const result = useMemo(() => evaluate(policy, tx, label), [policy, tx, label]);
  const set = (patch: Partial<Transaction>) => setTx({ ...tx, ...patch });
  const srcOptions = useMemo(() => {
    const m = new Map(domain.sources.map((s) => [endpointKey(s), s]));
    if (!m.has(endpointKey(tx.source)) && tx.source.id) m.set(endpointKey(tx.source), tx.source);
    return [...m.values()];
  }, [domain, tx.source]);
  const dstOptions = useMemo(() => {
    const m = new Map(domain.destinations.map((d) => [endpointKey(d.endpoint), d.endpoint]));
    if (!m.has(endpointKey(tx.destination)) && tx.destination.id) m.set(endpointKey(tx.destination), tx.destination);
    return [...m.values()];
  }, [domain, tx.destination]);
  const currencies = [...new Set(policy.rules.map((r) => r.currency))];
  const matched = result.ruleIndex >= 0 ? policy.rules[result.ruleIndex] : null;
  const initiatorGroups = useMemo<ComboGroup[]>(() => {
    const named = domain.initiators.filter((i) => i !== UNKNOWN_INITIATOR);
    return [
      { label: 'In your policy', options: named.map((i) => ({ value: i, label: label(i) })) },
      { label: 'Other / unknown', options: [{ value: UNKNOWN_INITIATOR, label: 'Other / unknown' }] },
    ];
  }, [domain.initiators, label]);
  const assetGroups = useMemo<ComboGroup[]>(
    () => assetChoices(domain.assets.filter((a) => a !== UNLISTED_ASSET)).map((g) => ({ label: g.label, options: g.assets.map((a) => ({ value: a, label: a })) })),
    [domain.assets],
  );

  return (
    <section>
      <div className="section-head">
        <div>
          {step && <div className="step"><span className="step-num">{step}</span> Test a transaction or find gaps</div>}
          <h2>Test a transaction</h2>
          <p className="muted">Describe a transfer and see how the policy treats it. The result updates as you type.</p>
          {hint && <p className="hint">{hint}</p>}
        </div>
      </div>
      <div className="tester">
        <div className="card form">
          <label>Initiator
            <ComboBox allowCustom ariaLabel="Initiator" value={tx.initiator} groups={initiatorGroups} onChange={(initiator) => set({ initiator })} />
          </label>
          <label>Source
            <EndpointPicker value={tx.source} options={srcOptions} onChange={(source) => set({ source })} label={label} idLabel="Source" />
          </label>
          <label>Destination
            <EndpointPicker value={tx.destination} options={dstOptions} label={label} idLabel="Destination"
              onChange={(destination) => set({ destination, dstAddressType: destination.type === 'ONE_TIME_ADDRESS' ? 'ONE_TIME' : 'WHITELISTED' })} />
          </label>
          <label>Destination address
            <select value={tx.dstAddressType} onChange={(e) => set({ dstAddressType: e.target.value as Transaction['dstAddressType'] })}>
              <option value="WHITELISTED">Whitelisted / internal</option>
              <option value="ONE_TIME">One-time (not whitelisted)</option>
            </select>
          </label>
          <div className="row2">
            <label>Asset
              <ComboBox allowCustom ariaLabel="Asset" value={tx.asset} groups={assetGroups} onChange={(asset) => set({ asset })} />
              <span className="field-help">Assets come from your rules. Type any other Fireblocks asset ID to test it.</span>
            </label>
            <label>Amount ({currencies.length === 1 ? currencies[0] : 'rule currency'})
              <input type="number" min="0" step="any" value={Number.isFinite(tx.amount) ? tx.amount : ''} onChange={(e) => set({ amount: e.target.value === '' ? 0 : Number(e.target.value) })} />
            </label>
          </div>
          <label>Transaction type
            <select value={tx.txType} onChange={(e) => set({ txType: e.target.value })}>
              {TX_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          {domain.thresholds.length > 0 && (
            <div className="quick">
              <span className="small muted">Thresholds in this policy:</span>
              {domain.thresholds.slice(0, 12).map((t) => (
                <button key={t} className="chip" onClick={() => set({ amount: t })}>{fmtAmount(t)}</button>
              ))}
            </div>
          )}
        </div>

        <div className="result-col">
        <ScopeNotice />
        <div className="card result" aria-live="polite">
          <div className={`result-head out-${outcomeKind(result.outcome)}`}>
            <div className="result-kicker">Result</div>
            <div className="result-title">{outcomeLabel(result.outcome, result.approvals)}</div>
            <span className="muted small">
              {fmtAmount(tx.amount)} {tx.asset} · {describeEndpoint(tx.source, label)} → {describeEndpoint(tx.destination, label)} · by {label(tx.initiator)}
            </span>
          </div>
          {matched ? (
            <div className="matched">
              <div className="small muted">Matched rule</div>
              <div className="matched-title">Rule {result.ruleIndex + 1}: {matched.name} <ActionBadge rule={matched} /></div>
              <div className="small">
                {listOrAny(matched.initiators, label)} · {endpoints(matched.sources, label)} → {endpoints(matched.destinations, label)} · {listOrAny(matched.assets, (x) => x, 'Any asset')} · {amountRange(matched)}
              </div>
            </div>
          ) : null}
          <Trace result={result} rules={policy.rules} tx={tx} />
        </div>
        </div>
      </div>
    </section>
  );
}
