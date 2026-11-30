import { UNLISTED_ASSET } from './domain';
import { isAny } from './util';

/**
 * Common Fireblocks asset ids offered in the tester when a policy does not
 * list them. Rules only name assets they restrict, so this is a convenience
 * list, not the workspace's supported-asset catalogue.
 */
export const COMMON_ASSETS: readonly string[] = [
  'BTC',
  'ETH',
  'USDT_ERC20',
  'USDC',
  'SOL',
  'USDT_TRX',
  'TRX',
  'XRP',
  'LTC',
  'MATIC_POLYGON',
  'POL_POLYGON',
  'BNB_BSC',
  'AVAX',
  'DOT',
  'ADA',
  'DOGE',
  'LINK',
  'UNI',
  'AAVE',
  'ARB',
  'OP',
  'BASECHAIN_ETH',
  'BCH',
  'ATOM',
  'XLM',
  'ALGO',
  'SUI',
  'TON',
  'APT',
];

export interface AssetChoiceGroup {
  label: 'In your policy' | 'Common assets';
  assets: string[];
}

/** Policy assets first, then common ids not already named by the policy. */
export function assetChoices(policyAssets: readonly string[]): AssetChoiceGroup[] {
  const inPolicy: string[] = [];
  const seen = new Set<string>();
  for (const raw of policyAssets) {
    const asset = raw.trim();
    if (!asset || isAny(asset) || asset === UNLISTED_ASSET || asset.startsWith('(')) continue;
    const key = asset.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    inPolicy.push(asset);
  }
  const common = COMMON_ASSETS.filter((asset) => !seen.has(asset.toUpperCase()));
  return [
    { label: 'In your policy', assets: inPolicy },
    { label: 'Common assets', assets: common },
  ];
}
