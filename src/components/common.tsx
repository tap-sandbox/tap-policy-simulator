import { useEffect, type ReactNode } from 'react';
import { type Endpoint, type Rule, describeEndpoint, fmtAmount, isAny, outcomeLabel } from '../engine';

export type Label = (id: string) => string;

export function Badge({ kind, children, title }: { kind: string; children: ReactNode; title?: string }) {
  return (
    <span className={`badge badge-${kind}`} title={title}>
      {children}
    </span>
  );
}

export const outcomeKind = (o: string) =>
  o === 'ALLOW' ? 'allow' : o === 'REQUIRE_APPROVAL' || o.startsWith('APPROVAL') ? 'approval' : o === 'NOT_SIMULATED' ? 'muted' : 'block';

export function OutcomeBadge({ outcome, approvals = 0 }: { outcome: string; approvals?: number }) {
  return <Badge kind={outcomeKind(outcome)}>{outcomeLabel(outcome, approvals)}</Badge>;
}

export function ActionBadge({ rule }: { rule: Rule }) {
  if (rule.action === 'ALLOW') return <Badge kind="allow">Allow</Badge>;
  if (rule.action === 'BLOCK') return <Badge kind="block">Block</Badge>;
  return <Badge kind="approval">{rule.approvals} approval{rule.approvals === 1 ? '' : 's'}</Badge>;
}

export const listOrAny = (xs: string[], label: Label, anyText = 'Anyone') => (xs.some(isAny) ? <em className="any">{anyText}</em> : xs.map(label).join(', '));

export const endpoints = (eps: Endpoint[], label: Label) =>
  eps.some((e) => isAny(e.type) && isAny(e.id)) ? <em className="any">Any</em> : eps.map((e) => describeEndpoint(e, label)).join(', ');

export const amountRange = (r: Rule) =>
  r.amountMax === null ? (r.amountMin > 0 ? `≥ ${fmtAmount(r.amountMin)}` : 'Any amount') : `${fmtAmount(r.amountMin)} – ${fmtAmount(r.amountMax)}`;

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn ghost" onClick={onClose} aria-label="Close">
            Close
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function ScopeNotice() {
  return (
    <p className="scope">
      Plain transfers only. Contract calls, raw signing, typed messages and velocity limits are marked “not simulated” rather than guessed.
    </p>
  );
}
