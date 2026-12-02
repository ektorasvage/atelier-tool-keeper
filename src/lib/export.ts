import * as XLSX from "xlsx";

export type ExportTable = { title: string; filename: string; headers: string[]; rows: (string | number | null | undefined)[][] };

const cell = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : v);
const stamp = () => new Date().toISOString().slice(0, 10);

/** Κατεβάζει τον πίνακα ως αρχείο Excel (.xlsx). */
export function exportExcel(t: ExportTable) {
  const ws = XLSX.utils.aoa_to_sheet([t.headers, ...t.rows.map((r) => r.map(cell))]);
  ws["!cols"] = t.headers.map((h, i) => ({ wch: Math.min(50, Math.max(h.length, ...t.rows.map((r) => String(cell(r[i])).length)) + 2) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, t.title.slice(0, 31).replace(/[\\/?*[\]:]/g, " "));
  XLSX.writeFile(wb, `${t.filename}-${stamp()}.xlsx`);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Ανοίγει εκτυπώσιμη σελίδα· ο χρήστης επιλέγει «Αποθήκευση ως PDF». Υποστηρίζει ελληνικά. */
export function exportPdf(t: ExportTable) {
  const w = window.open("", "_blank");
  if (!w) return false;
  const date = new Date().toLocaleDateString("el-GR");
  w.document.write(`<!doctype html><html lang="el"><head><meta charset="utf-8"><title>${esc(t.title)} ${stamp()}</title>
<style>@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;font-size:11px;color:#111}
h1{font-size:16px;margin:0 0 2px}p{margin:0 0 10px;color:#555}table{width:100%;border-collapse:collapse}
th,td{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}th{background:#eee;-webkit-print-color-adjust:exact;print-color-adjust:exact}
tr{break-inside:avoid}</style></head><body>
<h1>${esc(t.title)}</h1><p>Εργαστήριο Προπλασμάτων ΕΜΠ · ${date} · ${t.rows.length} εγγραφές</p>
<table><thead><tr>${t.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>
${t.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(String(cell(c)))}</td>`).join("")}</tr>`).join("")}
</tbody></table></body></html>`);
  w.document.close();
  w.focus();
  w.onafterprint = () => w.close();
  setTimeout(() => w.print(), 300);
  return true;
}
