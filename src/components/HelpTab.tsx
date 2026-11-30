export function HelpContent() {
  return (
    <section className="help">
      <div className="help-grid">
        <div className="help-item">
          <h3>1. Load a policy</h3>
          <p>Upload or paste the JSON you get from Fireblocks, or fill in the CSV / XLSX template. A made-up sample policy is preloaded so you can explore first.</p>
          <ul>
            <li><strong>Legacy TAP rules</strong>: <code>operators</code>/<code>operator</code>, <code>src</code>/<code>dst</code> <code>ids</code> as <code>[id, type, subType]</code> or <code>srcId</code>/<code>srcType</code>, <code>dstAddressType</code>, <code>asset</code>, <code>amount</code> (minimum), <code>amountCurrency</code>, <code>amountScope</code>, <code>periodSec</code>, <code>action</code> (ALLOW / BLOCK / 2-TIER), <code>authorizationGroups</code> or <code>authorizers</code> + <code>authorizersCount</code>, <code>transactionType</code>.</li>
            <li><strong>Policy Editor V2</strong>: <code>initiator</code>, <code>source</code>, <code>destination</code> (+ <code>addressType</code>), <code>asset.assetTypes</code>, <code>amount.range.min/max</code>, <code>amountOverTime</code>, <code>verdict.action</code> and <code>verdict.approvers.approvalGroups</code>.</li>
            <li>Any wrapper works: a bare array, <code>{'{"rules": [...]}'}</code> or <code>{'{"policy": {"rules": [...]}}'}</code>. Fields the tool cannot interpret are listed as notes on each rule.</li>
            <li>Optional <code>{'"labels": {"<id>": "Display name"}'}</code> at the top level shows friendly names for numeric vault ids or user/group UUIDs.</li>
          </ul>
        </div>
        <div className="help-item">
          <h3>2. Evaluation model</h3>
          <ul>
            <li>Rules are checked top-down; the <strong>first match wins</strong>. If nothing matches, the transaction is <strong>blocked</strong> (Fireblocks default).</li>
            <li>A rule matches when type, initiator, source, destination, destination address type, asset and amount all match. <code>*</code> means any.</li>
            <li>Amounts are per transaction, compared as entered in the rule currency (no price conversion). Minimum and maximum are inclusive. Legacy rules only have a minimum.</li>
            <li>An initiator in a transaction is a single user, group or service id. Group membership is not resolved: test with the group id the rule names.</li>
            <li>V2 <code>INTERNAL</code> / <code>EXTERNAL</code> destination categories are approximated: vaults are internal; whitelisted external wallets, exchanges, network connections, fiat accounts and one-time addresses are external.</li>
            <li>Approval counts: AND-combined approval groups add up; OR-combined groups use the smallest threshold.</li>
          </ul>
        </div>
        <div className="help-item">
          <h3>3. Find gaps: checks</h3>
          <ul>
            <li><strong>Unknown initiator</strong>: an initiator not named anywhere can move funds.</li>
            <li><strong>Unlimited amount</strong> / <strong>Large amount, no approval</strong>: auto-allowed transfers of any size, or at or above the amount you set under Settings (optional). Leave that amount blank to use the lowest amount your policy already sends for approval.</li>
            <li><strong>Single approver</strong>: large transfers released by one approval.</li>
            <li><strong>Broad wildcard</strong>: allow rules from any source to any destination.</li>
            <li><strong>Quarantine / cold vault</strong>: auto-allowed paths in or out of vaults whose names contain one of the words in Settings (optional). The words are matched as plain text, not as a regular expression.</li>
            <li><strong>One-time address</strong>: non-whitelisted destinations auto-allowed.</li>
            <li><strong>Shadowed / unreachable rules</strong>: rules that can never take effect.</li>
            <li><strong>Partial coverage</strong> and <strong>uncovered routes</strong>: paths that fall to the default block (info, often intended).</li>
          </ul>
          <p className="small muted">The checks are fixed and the scenarios are generated from your own rules. No AI, no stored scenario library.</p>
        </div>
        <div className="help-item">
          <h3>Privacy and limits</h3>
          <ul>
            <li>Everything runs in your browser. The page makes no network requests after it loads (enforced by a strict Content-Security-Policy), has no analytics and stores nothing. Reloading the page discards your data.</li>
            <li>Not simulated: contract calls, raw signing, typed messages, staking and other non-transfer types, velocity / time-window limits, designated signers, tags, AML / travel-rule screening and exchange order policies.</li>
            <li>This is a planning aid. Always confirm behaviour in your Fireblocks workspace (for example in a sandbox) before relying on a policy.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}
