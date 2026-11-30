import { ANY, type Endpoint } from './types';

let counter = 0;
export const uid = (): string => `r${Date.now().toString(36)}${(counter++).toString(36)}`;

export const isAny = (v: unknown): boolean =>
  v === undefined || v === null || v === ANY || (typeof v === 'string' && ['ANY', 'ALL', '*'].includes(v.trim().toUpperCase()));

export const toNum = (v: unknown): number | null => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[$,\s]/g, '').toLowerCase();
  if (['', 'unlimited', 'none', 'inf', 'infinity', 'null', 'max'].includes(s)) return null;
  const m = s.match(/^(-?\d+(?:\.\d+)?)([kmb])?$/);
  if (!m) return null;
  const mult = m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : m[2] === 'b' ? 1e9 : 1;
  return Number(m[1]) * mult;
};

export const endpointKey = (e: Endpoint): string => `${e.type}:${e.id}${e.subType && e.subType !== ANY ? ':' + e.subType : ''}`;

export const isAnyEndpoint = (e: Endpoint): boolean => isAny(e.type) && isAny(e.id);

/** Parse "VAULT:Treasury-Vault" / "*" / "Treasury-Vault" (defaults to VAULT) / "UNMANAGED:*:EXTERNAL". */
export const parseEndpointString = (raw: string): Endpoint => {
  const s = raw.trim();
  if (isAny(s)) return { type: ANY, id: ANY };
  const parts = s.split(':').map((p) => p.trim());
  if (parts.length === 1) return { type: 'VAULT', id: parts[0] };
  const [type, id, subType] = parts;
  return { type: (type || ANY).toUpperCase(), id: id === undefined || id === '' ? ANY : id, ...(subType ? { subType: subType.toUpperCase() } : {}) };
};

export const endpointToString = (e: Endpoint): string => {
  if (isAnyEndpoint(e) && (!e.subType || isAny(e.subType))) return '*';
  return endpointKey(e);
};

export const splitList = (v: unknown): string[] => {
  if (v === undefined || v === null) return [];
  if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean);
  return String(v)
    .split(/[|;\n]|,(?![^(]*\))/)
    .map((s) => s.trim())
    .filter(Boolean);
};

export const fmtAmount = (n: number | null): string => {
  if (n === null) return '∞';
  return n.toLocaleString('en-US', { maximumFractionDigits: 8 });
};
