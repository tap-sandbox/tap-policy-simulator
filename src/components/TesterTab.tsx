import { useMemo, type ReactNode } from 'react';
import { outcomeLabel, buildDomain, describeEndpoint, endpointKey, evaluate, fmtAmount, type Endpoint, type Policy, type Transaction } from '../engine';
import { ActionBadge, Label, ScopeNotice, amountRange, endpoints, listOrAny, outcomeKind } from './common';

const TYPES = ['VAULT', 'UNMANAGED', 'EXCHANGE', 'ONE_TIME_ADDRESS', 'NETWORK_CONNECTION', 'FIAT_ACCOUNT'];
const TX_TYPES = ['TRANSFER', 'CONTRACT_CALL', 'RAW', 'TYPED_MESSAGE', 'APPROVE', 'MINT', 'BURN', 'STAKE'];

function EndpointPicker({ value, options, onChange, label, idLabel }: { value: Endpoint; options: Endpoint[]; onChange: (e: Endpoint) => void; label: Label; idLabel: string }) {
  const key = endpointKey(value);
  const known = options.some((o) => endpointKey(o) === key);
  return (
    <div className="picker">
      <select value={known ? key : '__custom'} onChange={(e) => {
        if (e.target.value === '__custom') onChange({ type: 'VAULT', id: '' });
        else onChange(options.find((o) => endpointKey(o) === e.target.value)!);
      }}>
        {options.map((o) => (
          <option key={endpointKey(o)} value={endpointKey(o)}>{describeEndpoint(o, label)}</option>
        ))}
        <option value="__custom">Custom…</option>
      </select>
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
            <input list="initiators" value={tx.initiator} onChange={(e) => set({ initiator: e.target.value })} />
            <datalist id="initiators">{domain.initiators.map((i) => <option key={i} value={i}>{label(i)}</option>)}</datalist>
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
              <input list="assets" value={tx.asset} onChange={(e) => set({ asset: e.target.value })} />
              <datalist id="assets">{domain.assets.map((a) => <option key={a} value={a} />)}</datalist>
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
          {result.notes.length > 0 && (
            <ul className="notes">{result.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          )}
          {result.checks.length > 0 && (
            <>
              <h4>Evaluation trace</h4>
              <ol className="trace">
                {result.checks.map((c) => (
                  <li key={c.ruleIndex} className={c.matched ? 'hit' : c.skipped ? 'skip' : 'miss'}>
                    <span className="mark">{c.matched ? '✓' : c.skipped ? '–' : '✗'}</span>
                    <div>
                      <strong>Rule {c.ruleIndex + 1}</strong> {policy.rules[c.ruleIndex].name}
                      {c.matched ? <div className="small ok">Matched: this rule decides the transaction.</div> : (
                        <ul className="reasons">{c.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
                      )}
                    </div>
                  </li>
                ))}
                {result.ruleIndex >= 0 && result.ruleIndex < policy.rules.length - 1 && (
                  <li className="skip"><span className="mark">·</span><div className="small muted">Rules {result.ruleIndex + 2}–{policy.rules.length} are not evaluated (first match wins).</div></li>
                )}
              </ol>
            </>
          )}
        </div>
      </div>
      <ScopeNotice />
    </section>
  );
}
