import { useState } from 'react';
import { emptyRule, endpointToString, parseEndpointString, splitList, type Policy, type Rule, type RuleAction, type AddressType } from '../engine';
import { ActionBadge, Badge, Label, Modal, amountRange, endpoints, listOrAny } from './common';

export function RulesTab({ policy, setPolicy, label, hits }: { policy: Policy; setPolicy: (p: Policy) => void; label: Label; hits?: number[] }) {
  const [editing, setEditing] = useState<{ rule: Rule; index: number } | null>(null);
  const rules = policy.rules;
  const update = (next: Rule[]) => setPolicy({ ...policy, rules: next });
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= rules.length) return;
    const next = [...rules];
    [next[i], next[j]] = [next[j], next[i]];
    update(next);
  };
  const remove = (i: number) => {
    if (confirm(`Delete rule ${i + 1} "${rules[i].name}"?`)) update(rules.filter((_, k) => k !== i));
  };
  const duplicate = (i: number) => {
    const next = [...rules];
    next.splice(i + 1, 0, { ...structuredClone(rules[i]), uid: `${rules[i].uid}c${Date.now()}`, name: `${rules[i].name} (copy)` });
    update(next);
  };
  const save = (rule: Rule, index: number) => {
    const next = [...rules];
    if (index < 0) next.push(rule);
    else next[index] = rule;
    update(next);
    setEditing(null);
  };

  return (
    <section>
      <div className="section-head">
        <div>
          <h2>Policy rules</h2>
          <p className="muted">Evaluated top-down. The first matching rule decides; if nothing matches, Fireblocks blocks the transaction.</p>
        </div>
        <button className="btn primary" onClick={() => setEditing({ rule: emptyRule(), index: -1 })}>
          + Add rule
        </button>
      </div>
      {rules.length === 0 ? (
        <div className="empty">No rules loaded. Every transaction would be blocked by default. Load the sample or upload your policy above.</div>
      ) : (
        <div className="table-wrap">
          <table className="rules">
            <thead>
              <tr>
                <th>#</th>
                <th>Rule</th>
                <th>Initiator</th>
                <th>Source → Destination</th>
                <th>Asset</th>
                <th>Amount</th>
                <th>Action</th>
                {hits && <th title="Generated scenarios decided by this rule in the last Find gaps run">Hits</th>}
                <th aria-label="Actions"></th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r, i) => (
                <tr key={r.uid} className={r.disabled || r.txType !== 'TRANSFER' ? 'dim' : ''}>
                  <td className="num">{i + 1}</td>
                  <td>
                    <div className="rule-name">{r.name}</div>
                    <div className="tags">
                      {r.txType !== 'TRANSFER' && <Badge kind="muted">{r.txType} · not simulated</Badge>}
                      {r.velocity && <Badge kind="muted">velocity · not simulated</Badge>}
                      {r.disabled && <Badge kind="muted">disabled</Badge>}
                      {r.notes.length > 0 && (
                        <Badge kind="warn" title={r.notes.join('\n')}>
                          {r.notes.length} note{r.notes.length > 1 ? 's' : ''}
                        </Badge>
                      )}
                    </div>
                  </td>
                  <td>{listOrAny(r.initiators, label)}</td>
                  <td>
                    {endpoints(r.sources, label)} <span className="arrow">→</span> {endpoints(r.destinations, label)}
                    {r.dstAddressType !== '*' && <div className="small muted">{r.dstAddressType === 'ONE_TIME' ? 'one-time address' : 'whitelisted address'}</div>}
                  </td>
                  <td>{listOrAny(r.assets, (x) => x, 'Any')}</td>
                  <td className="nowrap">
                    {amountRange(r)} <span className="small muted">{r.currency}</span>
                  </td>
                  <td>
                    <ActionBadge rule={r} />
                  </td>
                  {hits && <td className="num">{r.txType === 'TRANSFER' ? hits[i] ?? 0 : '–'}</td>}
                  <td className="row-actions nowrap">
                    <button className="icon" title="Move up" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                    <button className="icon" title="Move down" onClick={() => move(i, 1)} disabled={i === rules.length - 1}>↓</button>
                    <button className="icon" title="Edit" onClick={() => setEditing({ rule: structuredClone(r), index: i })}>✎</button>
                    <button className="icon" title="Duplicate" onClick={() => duplicate(i)}><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="1.5" /><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5" /></svg></button>
                    <button className="icon danger" title="Delete" onClick={() => remove(i)}>✕</button>
                  </td>
                </tr>
              ))}
              <tr className="default-row">
                <td className="num">–</td>
                <td colSpan={hits ? 8 : 7}>
                  <strong>Default:</strong> anything not matched above is <strong>blocked</strong> (Fireblocks default reject).
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {editing && <RuleEditor initial={editing.rule} isNew={editing.index < 0} onCancel={() => setEditing(null)} onSave={(r) => save(r, editing.index)} />}
    </section>
  );
}

function RuleEditor({ initial, isNew, onSave, onCancel }: { initial: Rule; isNew: boolean; onSave: (r: Rule) => void; onCancel: () => void }) {
  const [f, setF] = useState({
    name: initial.name,
    txType: initial.txType,
    initiators: initial.initiators.join(' | '),
    sources: initial.sources.map(endpointToString).join(' | '),
    destinations: initial.destinations.map(endpointToString).join(' | '),
    dstAddressType: initial.dstAddressType as AddressType,
    assets: initial.assets.join(' | '),
    currency: initial.currency,
    amountMin: String(initial.amountMin),
    amountMax: initial.amountMax === null ? '' : String(initial.amountMax),
    action: initial.action as RuleAction,
    approvals: String(initial.approvals || 2),
    approvers: initial.approvers.join(' | '),
    disabled: !!initial.disabled,
  });
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const list = (s: string) => {
    const l = splitList(s);
    return l.length && !l.includes('*') ? l : ['*'];
  };
  const submit = () => {
    const min = Number(f.amountMin || 0);
    const max = f.amountMax.trim() === '' ? null : Number(f.amountMax);
    if (!Number.isFinite(min) || (max !== null && !Number.isFinite(max))) return setErr('Amounts must be numbers.');
    if (max !== null && max < min) return setErr('Maximum must be greater than or equal to minimum.');
    const approvals = Math.max(1, Math.round(Number(f.approvals) || 1));
    const eps = (s: string) => {
      const l = splitList(s);
      return !l.length || l.includes('*') ? [{ type: '*', id: '*' }] : l.map(parseEndpointString);
    };
    onSave({
      ...initial,
      name: f.name.trim() || 'Unnamed rule',
      txType: f.txType,
      initiators: list(f.initiators),
      sources: eps(f.sources),
      destinations: eps(f.destinations),
      dstAddressType: f.dstAddressType,
      assets: list(f.assets),
      currency: f.currency,
      amountMin: min,
      amountMax: max,
      action: f.action,
      approvals: f.action === 'REQUIRE_APPROVAL' ? approvals : 0,
      approvers: splitList(f.approvers),
      disabled: f.disabled,
      notes: initial.notes.filter((n) => !/^Edited/.test(n)),
    });
  };
  return (
    <Modal
      title={isNew ? 'Add rule' : 'Edit rule'}
      onClose={onCancel}
      footer={
        <>
          {err && <span className="error">{err}</span>}
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn primary" onClick={submit}>{isNew ? 'Add rule' : 'Save rule'}</button>
        </>
      }
    >
      <p className="small muted">
        Separate multiple values with <code>|</code>. Use <code>*</code> for any. Accounts are written <code>TYPE:id</code>, e.g. <code>VAULT:Treasury-Vault</code>,{' '}
        <code>UNMANAGED:*</code> (any whitelisted wallet), <code>EXCHANGE:*</code>, <code>ONE_TIME_ADDRESS:*</code>. A bare name means a vault.
      </p>
      <div className="form-grid">
        <label className="span2">Name<input value={f.name} onChange={set('name')} /></label>
        <label>Initiators (users / groups / services)<input value={f.initiators} onChange={set('initiators')} placeholder="* or Ops-Team | Withdrawal-API" /></label>
        <label>Transaction type
          <select value={f.txType} onChange={set('txType')}>
            {['TRANSFER', 'CONTRACT_CALL', 'APPROVE', 'MINT', 'BURN', 'STAKE', 'RAW', 'TYPED_MESSAGE', 'PROGRAM_CALL'].map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>Sources<input value={f.sources} onChange={set('sources')} placeholder="VAULT:Hot-Wallet" /></label>
        <label>Destinations<input value={f.destinations} onChange={set('destinations')} placeholder="UNMANAGED:*" /></label>
        <label>Destination address type
          <select value={f.dstAddressType} onChange={set('dstAddressType')}>
            <option value="*">Any</option>
            <option value="WHITELISTED">Whitelisted only</option>
            <option value="ONE_TIME">One-time address only</option>
          </select>
        </label>
        <label>Assets<input value={f.assets} onChange={set('assets')} placeholder="* or BTC | ETH | USDC_ETH" /></label>
        <label>Min amount (inclusive)<input type="number" min="0" value={f.amountMin} onChange={set('amountMin')} /></label>
        <label>Max amount (inclusive, empty = no limit)<input type="number" min="0" value={f.amountMax} onChange={set('amountMax')} /></label>
        <label>Currency
          <select value={f.currency} onChange={set('currency')}>
            {['USD', 'EUR', 'NATIVE'].map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>Action
          <select value={f.action} onChange={set('action')}>
            <option value="ALLOW">Allow</option>
            <option value="REQUIRE_APPROVAL">Require approval (2-TIER)</option>
            <option value="BLOCK">Block</option>
          </select>
        </label>
        {f.action === 'REQUIRE_APPROVAL' && (
          <>
            <label>Approvals required<input type="number" min="1" value={f.approvals} onChange={set('approvals')} /></label>
            <label>Approvers (optional)<input value={f.approvers} onChange={set('approvers')} placeholder="Security-Officers" /></label>
          </>
        )}
        <label className="check span2">
          <input type="checkbox" checked={f.disabled} onChange={(e) => setF({ ...f, disabled: e.target.checked })} /> Disabled (skip this rule during simulation)
        </label>
      </div>
    </Modal>
  );
}
