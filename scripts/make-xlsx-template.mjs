// Regenerates public/tap-rules-template.xlsx from public/tap-rules-template.csv.
import { readFileSync, writeFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
const rows = XLSX.read(readFileSync('public/tap-rules-template.csv', 'utf8'), { type: 'string', raw: true });
const ws = rows.Sheets[rows.SheetNames[0]];
ws['!cols'] = [28, 18, 24, 24, 16, 14, 9, 11, 11, 18, 9, 18, 12, 10].map((w) => ({ wch: w }));
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, 'TAP rules');
writeFileSync('public/tap-rules-template.xlsx', XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
console.log('wrote public/tap-rules-template.xlsx');
