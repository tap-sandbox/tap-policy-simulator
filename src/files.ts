import { csvToObjects, parsePolicyJson, parseTemplateRows, type Policy } from './engine';

/** Trigger a browser download of in-memory content (no network involved). */
export function download(name: string, content: string | Blob, type = 'text/plain') {
  const blob = typeof content === 'string' ? new Blob([content], { type }) : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const EMPTY_POLICY = 'the file is empty or has no rules.';

/** Read an uploaded policy file: .json, .csv or .xlsx/.xls (SheetJS is loaded lazily, locally bundled). */
export async function readPolicyFile(file: File): Promise<Policy> {
  if (file.size === 0) throw new Error(EMPTY_POLICY);
  const name = file.name.toLowerCase();
  let policy: Policy;
  if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.ods')) {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const sheetName = wb.SheetNames.find((n) => /rule/i.test(n)) ?? wb.SheetNames[0];
    if (!sheetName) throw new Error(EMPTY_POLICY);
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '', raw: false });
    policy = parseTemplateRows(rows.filter((r) => !String(Object.values(r)[0] ?? '').trim().startsWith('#')));
  } else {
    const text = await file.text();
    if (!text.trim()) throw new Error(EMPTY_POLICY);
    const trimmed = text.trim();
    policy = name.endsWith('.csv') || (!trimmed.startsWith('{') && !trimmed.startsWith('['))
      ? parseTemplateRows(csvToObjects(text))
      : parsePolicyJson(text);
  }
  if (!policy.rules.length) throw new Error(EMPTY_POLICY);
  return policy;
}

