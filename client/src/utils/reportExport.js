// src/utils/reportExport.js
// Shared CSV / PDF (print) helpers and styles for the Analytics reports.

const csvCell = (value) => {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// rows = array of arrays. Returns an error message, or '' when it worked.
export const downloadCSV = (fileName, rows) => {
  try {
    const safeRows = Array.isArray(rows) ? rows : [];
    const text = safeRows.map((row) => row.map(csvCell).join(',')).join('\r\n');
    // \uFEFF makes Excel read ₹ and Tamil text correctly
    const blob = new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    return '';
  } catch (error) {
    return 'The CSV file could not be downloaded.';
  }
};

const escapeHtml = (value) =>
  String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// Opens a clean print window. Choose "Save as PDF" in the print dialog.
// blocks = [{ heading, headers: [], rows: [[]] }]
// Returns an error message, or '' when it worked.
export const printReport = ({ title, subtitle = '', blocks = [] }) => {
  try {
    const win = window.open('', '_blank');

    if (!win) return 'Pop-up blocked. Please allow pop-ups for this site and try again.';

    const body = (Array.isArray(blocks) ? blocks : [])
      .map((block) => {
        const headers = Array.isArray(block.headers) ? block.headers : [];
        const rows = Array.isArray(block.rows) ? block.rows : [];

        return `
          ${block.heading ? `<h2>${escapeHtml(block.heading)}</h2>` : ''}
          <table>
            <thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
            <tbody>
              ${
                rows.length === 0
                  ? `<tr><td colspan="${headers.length || 1}">No data</td></tr>`
                  : rows
                      .map(
                        (row) =>
                          `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
                      )
                      .join('')
              }
            </tbody>
          </table>`;
      })
      .join('');

    win.document.write(`<!doctype html><html><head><meta charset="utf-8">
      <title>${escapeHtml(title)}</title>
      <style>
        body { font-family: Arial, sans-serif; padding: 24px; color: #111; }
        h1 { margin: 0 0 4px; font-size: 22px; }
        h2 { margin: 22px 0 8px; font-size: 16px; }
        p { margin: 0 0 12px; color: #555; font-size: 13px; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; }
        th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; }
        th { background: #f0f0f0; }
      </style></head><body>
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(subtitle)}</p>
      ${body}
      </body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => {
      try {
        win.print();
      } catch (printError) {
        /* user can still print from the window */
      }
    }, 400);

    return '';
  } catch (error) {
    return 'The PDF could not be created.';
  }
};

export const formatMoney = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

export const asArray = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);

export const reportStyles = `
.rpt-panel { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); border-radius:16px; padding:18px; color:#e5e7eb; margin-top:18px; }
.rpt-panel h4 { margin:0 0 4px; color:#fff; font-size:18px; }
.rpt-sub { margin:0 0 14px; color:#9ca3af; font-size:13px; }
.rpt-filters { display:flex; gap:10px; flex-wrap:wrap; margin-bottom:14px; }
.rpt-filters select { background:#111827; color:#fff; border:1px solid rgba(255,255,255,0.15); border-radius:10px; padding:9px 12px; font-size:14px; }
.rpt-btn { background:#8b5cf6; color:#fff; border:none; border-radius:10px; padding:9px 14px; font-size:14px; font-weight:600; cursor:pointer; }
.rpt-btn:disabled { opacity:.5; cursor:not-allowed; }
.rpt-btn-alt { background:#38bdf8; color:#04202e; }
.rpt-cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px; margin-bottom:14px; }
.rpt-card { background:rgba(255,255,255,0.06); border-radius:12px; padding:12px; }
.rpt-card span { display:block; color:#9ca3af; font-size:12px; }
.rpt-card strong { color:#fff; font-size:17px; }
.rpt-wrap { overflow-x:auto; }
.rpt-table { width:100%; border-collapse:collapse; font-size:13px; min-width:640px; }
.rpt-table th, .rpt-table td { text-align:left; padding:8px 10px; border-bottom:1px solid rgba(255,255,255,0.08); white-space:nowrap; }
.rpt-table th { color:#9ca3af; font-weight:600; }
.rpt-table h5 { margin:16px 0 6px; color:#fff; }
.rpt-done { color:#34d399; font-weight:600; }
.rpt-pending { color:#fbbf24; font-weight:600; }
.rpt-overdue { color:#f87171; font-weight:600; }
.rpt-empty { text-align:center; color:#9ca3af; padding:22px 8px; }
.rpt-error { color:#f87171; font-size:13px; margin:8px 0 0; }
.rpt-heading2 { margin:18px 0 8px; color:#fff; font-size:15px; }
`;