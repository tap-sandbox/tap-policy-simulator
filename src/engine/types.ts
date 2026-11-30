// Canonical, format-independent model used by the simulator.

export const ANY = '*';

/** An account reference as used in rule sources/destinations and in transactions. */
export interface Endpoint {
  /** Fireblocks peer type, e.g. VAULT, EXCHANGE, UNMANAGED, ONE_TIME_ADDRESS, NETWORK_CONNECTION, FIAT_ACCOUNT, or '*'. */
  type: string;
  /** Account id (vault id/name, wallet id, ...) or '*'. */
  id: string;
  /** Optional sub type (INTERNAL / EXTERNAL / CONTRACT) or '*'. */
  subType?: string;
}

export type AddressType = '*' | 'WHITELISTED' | 'ONE_TIME';
export type RuleAction = 'ALLOW' | 'BLOCK' | 'REQUIRE_APPROVAL';

export interface Rule {
  uid: string;
  name: string;
  /** TRANSFER, CONTRACT_CALL, RAW, TYPED_MESSAGE, ... Only TRANSFER is simulated. */
  txType: string;
  /** User ids, group ids or service ids. ['*'] = anyone. */
  initiators: string[];
  sources: Endpoint[];
  destinations: Endpoint[];
  dstAddressType: AddressType;
  /** Asset ids. ['*'] = any asset. */
  assets: string[];
  currency: string;
  /** Inclusive lower bound of the per-transaction amount. */
  amountMin: number;
  /** Inclusive upper bound, or null for "no upper limit". */
  amountMax: number | null;
  action: RuleAction;
  /** Number of approvals required (0 unless action is REQUIRE_APPROVAL). */
  approvals: number;
  approvers: string[];
  /** Rule uses a time-window / velocity amount that is NOT simulated. */
  velocity: boolean;
  periodSec?: number;
  /** Interpretation warnings produced while importing this rule. */
  notes: string[];
  disabled?: boolean;
}

export interface Policy {
  rules: Rule[];
  /** Optional display names for ids (vault ids, user/group ids). */
  labels: Record<string, string>;
  /** Import-level warnings. */
  warnings: string[];
  sourceFormat: string;
}

export type TxType = string;

export interface Transaction {
  initiator: string;
  source: Endpoint;
  destination: Endpoint;
  /** Address type of the destination: vaults and whitelisted wallets are WHITELISTED, one-time addresses are ONE_TIME. */
  dstAddressType: Exclude<AddressType, '*'>;
  asset: string;
  amount: number;
  txType: TxType;
}

export type Outcome = 'ALLOW' | 'BLOCK' | 'REQUIRE_APPROVAL' | 'DEFAULT_BLOCK' | 'NOT_SIMULATED';

export interface RuleCheck {
  ruleIndex: number;
  matched: boolean;
  skipped?: string;
  /** Human readable reasons the rule did not match (empty when matched). */
  reasons: string[];
}

export interface EvalResult {
  outcome: Outcome;
  /** Index into policy.rules of the matched rule, or -1. */
  ruleIndex: number;
  approvals: number;
  checks: RuleCheck[];
  notes: string[];
}
