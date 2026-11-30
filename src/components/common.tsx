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

const LICENSE_URL = 'https://github.com/tap-sandbox/tap-policy-simulator/blob/main/LICENSE';

function CalloutIcon({ kind }: { kind: 'warn' | 'info' }) {
  if (kind === 'warn') {
    return (
      <svg className="callout-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path fill="currentColor" d="M8.9 1.7a1 1 0 0 0-1.8 0L1.2 13.1A1 1 0 0 0 2.1 14.5h11.8a1 1 0 0 0 .9-1.4L8.9 1.7zM8 6.2a.7.7 0 0 1 .7.7v3.2a.7.7 0 1 1-1.4 0V6.9A.7.7 0 0 1 8 6.2zm0 6.5a.8.8 0 1 1 0-1.6.8.8 0 0 1 0 1.6z" />
      </svg>
    );
  }
  return (
    <svg className="callout-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path fill="currentColor" d="M8 1.4a6.6 6.6 0 1 0 0 13.2A6.6 6.6 0 0 0 8 1.4zM7.2 7.1a.8.8 0 0 1 1.6 0V11a.8.8 0 1 1-1.6 0V7.1zM8 4.3a.85.85 0 1 1 0 1.7.85.85 0 0 1 0-1.7z" />
    </svg>
  );
}

export function Disclaimer() {
  return (
    <aside className="callout callout-warn" role="note">
      <CalloutIcon kind="warn" />
      <p>
        <strong>Disclaimer:</strong> This is an independent, free tool for testing and education only. Results are a simulation and may not match how Fireblocks evaluates your policy. Do not rely on it for production, security or compliance decisions. Always verify your policy in Fireblocks before use. Provided “as is” under the <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer">MIT licence</a>, with no warranty of any kind; the authors accept no liability for any loss or damage arising from its use. Not affiliated with or endorsed by Fireblocks.
      </p>
    </aside>
  );
}

export function ScopeNotice() {
  return (
    <aside className="callout callout-info" role="note">
      <CalloutIcon kind="info" />
      <p>Tests standard transfers. Smart-contract calls, message signing and time-based limits are not simulated.</p>
    </aside>
  );
}
