# TAP Policy Simulator (for Fireblocks users)

A free, open-source, **browser-only** tool to test Fireblocks Transaction Authorization Policy (TAP) rules and find gaps in them before they bite you in production.

> **Independent tool, not affiliated with or endorsed by Fireblocks. No warranty.**
> "Fireblocks" is used only to describe what the tool works with.
>
> **Runs entirely in your browser. Nothing is uploaded.** There is no backend, no analytics and no AI. The production build ships with a Content-Security-Policy of `connect-src 'none'`, so the page cannot send your policy anywhere.

## What it does

| Feature | What you get |
| --- | --- |
| **Load rules** | Upload or paste the policy JSON exported from Fireblocks (legacy TAP rules *or* Policy Editor V2), or fill in a simple CSV / XLSX template. Fields it can't interpret are listed as notes. A made-up sample policy is preloaded. |
| **Rules table** | Ordered, readable rules. Add, edit, duplicate, reorder, disable and delete rules, then export the edited policy as JSON. |
| **Test a transaction** | Pick initiator, source, destination (including a one-time address), asset, amount and type. Each picker lists values from the loaded policy first, then an “Other / unknown” choice. The asset field also offers common Fireblocks asset ids and accepts any other asset id you type. See *Allowed / Blocked / Requires N approvals*, the rule that matched, and why every earlier rule did not. |
| **Bulk scenarios** | Upload a CSV of transactions (optionally with expected results) and get a pass / fail report you can export as CSV. |
| **Find gaps** | One click. Optional settings sit behind “Settings (optional)”: what counts as a large transfer, and a comma-separated list of words (not a regular expression) that mark cold or quarantine vaults. Generates scenarios from *your* policy (every initiator, account and asset it mentions, plus an asset that is not in the policy and other catch-alls) at 0, around every threshold and at a very large amount, then reports: unknown initiators that can move funds, unlimited or large auto-allowed amounts, single-approver large transfers, any-to-any wildcard allow rules, auto-allowed paths into/out of quarantine or cold vaults, one-time addresses auto-allowed, shadowed / unreachable rules, partial coverage and uncovered routes. Findings are grouped by severity, each with an example transaction you can replay in the tester, and the report exports to CSV. |

### Evaluation model

- Rules are evaluated **top-down; the first match wins**. If no rule matches, the transaction is **blocked** (Fireblocks default).
- A rule matches when transaction type, initiator, source, destination, destination address type (whitelisted / one-time), asset and amount all match. `*` means any.
- Amounts are **per transaction**, compared in the rule's currency as entered (no price conversion). Minimum and maximum are inclusive. Legacy rules only have a minimum (`amount`); V2 rules may also have a maximum.

### Scope (v1): plain transfers only

Not simulated, and flagged as such instead of guessed: contract calls, raw signing, typed messages and other non-`TRANSFER` types; time-window / velocity limits (`amountScope: TIMEFRAME`, `periodSec`, `amountOverTime`); designated signers; tags; AML / travel-rule screening policies; exchange / order policies. Group membership is not resolved: a transaction's initiator is a single user, group or service id.

## Input formats

**Legacy TAP rules**

```json
{ "rules": [ {
  "operators": { "usersGroups": ["<group-id>"] },
  "transactionType": "TRANSFER",
  "src": { "ids": [["<vault-id>", "VAULT", "*"]] },
  "dst": { "ids": [["*", "UNMANAGED", "*"]] },
  "dstAddressType": "WHITELISTED",
  "asset": "*", "amountCurrency": "USD", "amountScope": "SINGLE_TX", "amount": "50000", "periodSec": 0,
  "action": "2-TIER",
  "authorizationGroups": { "logic": "AND", "groups": [{ "usersGroups": ["<group-id>"], "th": 2 }] }
} ] }
```

Also accepted: `operator` (single user), `operators.wildcard` / `users` / `services`, `srcId` + `srcType` / `dstId` + `dstType`, `authorizers` + `authorizersCount`, and action aliases `REQUIRE_APPROVAL`. An `ALLOW` rule with approvers is treated as *requires approval*.

**Policy Editor V2**: `initiator`, `source` / `destination` (`ids`, `type`, `addressType`), `asset.assetTypes`, `amount.range.min/max` + `currency`, `amountOverTime`, `verdict.action` and `verdict.approvers.approvalGroups` (AND = thresholds add up, OR = smallest threshold).

Wrappers: a bare array, `{"rules": [...]}`, `{"policy": {"rules": [...]}}` and similar are all detected.

**Friendly names.** Fireblocks exports use ids (vault ids, user / group UUIDs). Add an optional top-level `"labels": { "<id>": "Treasury-Vault" }` object to the JSON to show names instead.

**CSV / XLSX template** — see [`public/tap-rules-template.csv`](public/tap-rules-template.csv) / `.xlsx`. Columns: `name, initiators, sources, destinations, dst_address_type, assets, currency, min_amount, max_amount, action, approvals, approvers, tx_type, period_sec`. Lists use `|`; accounts are `TYPE:id` (`VAULT:Treasury-Vault`, `UNMANAGED:*`, `ONE_TIME_ADDRESS:*`) or `*`.

**Bulk scenarios CSV** — see [`public/scenarios-template.csv`](public/scenarios-template.csv). Columns: `id, initiator, source, destination, address_type, asset, amount, tx_type, expected` where `expected` is `ALLOW`, `BLOCK`, `APPROVAL` or `APPROVAL:<n>`.

**Export.** "Export JSON" writes the edited policy in the Policy Editor V2 shape (it supports lists and amount ranges) and can be loaded back into this tool. Review it before using it anywhere else.

## Local development

Requires Node.js 18+.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest unit tests for the parser, evaluator and gap finder
npm run build      # static site in dist/
npx serve dist     # preview the production build
```

`node scripts/make-xlsx-template.mjs` regenerates the XLSX template from the CSV one. `node scripts/screenshots.mjs http://localhost:3000/` captures review screenshots (needs a local Chrome).

## Deploy (free)

The build is a static site with relative asset paths (`base: './'`), so the same `dist/` works at a domain root or under a sub-path.

**Cloudflare Pages**
1. Push this repo to GitHub (or GitLab).
2. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → pick the repo.
3. Framework preset: *Vite* (or none). Build command `npm run build`, output directory `dist`.
4. Deploy. You get `https://<project>.pages.dev`; add a custom domain later if you want. `public/_headers` adds security headers.

Or without Git: `npm run build && npx wrangler pages deploy dist --project-name tap-policy-simulator`.

**GitHub Pages**
1. Push to GitHub, then Settings → Pages → Source: **GitHub Actions**.
2. The included workflow `.github/workflows/pages.yml` tests, builds and publishes `dist/` on every push to `main`.
3. The site appears at `https://<user>.github.io/<repo>/`.

## Contributing

Issues and pull requests are welcome, especially sample (anonymised) exports in formats the parser doesn't handle yet. Please never post real policies, vault ids or user ids publicly.

## Disclaimer

**Disclaimer:** This is an independent, free tool for testing and education only. Results are a simulation and may not match how Fireblocks evaluates your policy. Do not rely on it for production, security or compliance decisions. Always verify your policy in Fireblocks before use. Provided “as is” under the [MIT licence](https://github.com/tap-sandbox/tap-policy-simulator/blob/main/LICENSE), with no warranty of any kind; the authors accept no liability for any loss or damage arising from its use. Not affiliated with or endorsed by Fireblocks.

## License

[MIT](LICENSE) © 2026 tap-sandbox
