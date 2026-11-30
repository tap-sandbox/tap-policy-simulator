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

/** Read an uploaded policy file: .json, .csv or .xlsx/.xls (SheetJS is loaded lazily, locally bundled). */
export async function readPolicyFile(file: File): Promise<Policy> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.ods')) {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const sheetName = wb.SheetNames.find((n) => /rule/i.test(n)) ?? wb.SheetNames[0];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '', raw: false });
    return parseTemplateRows(rows.filter((r) => !String(Object.values(r)[0] ?? '').trim().startsWith('#')));
  }
  const text = await file.text();
  if (name.endsWith('.csv') || (!text.trim().startsWith('{') && !text.trim().startsWith('['))) return parseTemplateRows(csvToObjects(text));
  return parsePolicyJson(text);
}

