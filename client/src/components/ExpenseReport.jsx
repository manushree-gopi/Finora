import React, { useMemo, useState } from 'react';
import { parseExpenseDate } from '../utils/dateUtils';
import { downloadReportPdf, proofDocsForExpenses } from '../utils/proofPdf';

const PERIODS = [
  { value: '7d', label: 'Weekly (last 7 days)', title: 'Last 7 days', days: 7 },
  { value: '1m', label: 'Monthly (last 1 month)', title: 'Last 1 month', months: 1 },
  { value: '6m', label: 'Last 6 months', title: 'Last 6 months', months: 6 },
  { value: '9m', label: 'Last 9 months', title: 'Last 9 months', months: 9 },
  { value: '12m', label: 'Last 12 months', title: 'Last 12 months', months: 12 },
  { value: 'custom', label: 'Custom (enter number of days)', title: 'Custom' },
];

const formatCurrency = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const startOfDay = (date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
};

const endOfDay = (date) => {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
};

const addDays = (date, days) => {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
};

// Same day N months ago (31 Mar - 1 month = 28/29 Feb, not 3 Mar)
const monthsAgo = (date, count) => {
  const target = new Date(date.getFullYear(), date.getMonth() - count, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();

  target.setDate(Math.min(date.getDate(), lastDay));

  return target;
};

const isoDate = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;

const showDate = (date) =>
  date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function ExpenseReport({ expenses = [], documents = [] }) {
  const [period, setPeriod] = useState('1m');
  const [customDays, setCustomDays] = useState('15');
  const [selected, setSelected] = useState([]); // empty = all categories
  const [proofMode, setProofMode] = useState('without'); // without | with
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const allExpenses = Array.isArray(expenses) ? expenses.filter(Boolean) : [];
  const docList = Array.isArray(documents) ? documents.filter(Boolean) : [];

  // Categories the user has used
  const categories = useMemo(
    () => [...new Set(allExpenses.map((item) => item.category || 'Other'))].sort(),
    [expenses] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Date range of the report (null when the custom days value is not valid)
  const range = useMemo(() => {
    const option = PERIODS.find((item) => item.value === period) || PERIODS[1];
    const today = new Date();
    const end = endOfDay(today);

    if (option.value === 'custom') {
      const days = Math.floor(Number(customDays));

      if (!days || days < 1 || days > 3650) return null;

      return {
        start: startOfDay(addDays(today, -(days - 1))),
        end,
        title: `Last ${days} ${days === 1 ? 'day' : 'days'}`,
      };
    }

    const start = option.days
      ? startOfDay(addDays(today, -(option.days - 1)))
      : startOfDay(addDays(monthsAgo(today, option.months), 1));

    return { start, end, title: option.title };
  }, [period, customDays]);

  // Report data
  const report = useMemo(() => {
    if (!range) return null;

    const rows = allExpenses
      .map((item) => ({ ...item, parsed: parseExpenseDate(item.date) }))
      .filter((item) => {
        if (!item.parsed) return false;

        const time = item.parsed.getTime();
        const name = item.category || 'Other';

        return (
          time >= range.start.getTime() &&
          time <= range.end.getTime() &&
          (selected.length === 0 || selected.includes(name))
        );
      })
      .sort(
        (a, b) =>
          b.parsed.getTime() - a.parsed.getTime() ||
          (Number(b.id) || 0) - (Number(a.id) || 0)
      );

    const total = rows.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const byCategory = {};

    rows.forEach((item) => {
      const name = item.category || 'Other';

      byCategory[name] = (byCategory[name] || 0) + Number(item.amount || 0);
    });

    const breakdown = Object.entries(byCategory)
      .map(([name, amount]) => ({
        name,
        amount,
        percent: total > 0 ? (amount / total) * 100 : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    return {
      rows,
      total,
      count: rows.length,
      average: rows.length > 0 ? total / rows.length : 0,
      breakdown,
    };
  }, [expenses, range, selected]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bills attached to the expenses in this report
  const proofs = useMemo(
    () => (report ? proofDocsForExpenses(report.rows, docList) : []),
    [report, documents] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const categoryText = selected.length === 0 ? 'All categories' : selected.join(', ');

  const toggleCategory = (name) =>
    setSelected((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );

  const fileBase = () => {
    const part = period === 'custom' ? `${Math.floor(Number(customDays))}-days` : period;

    return `expense-report_${part}_${isoDate(range.start)}_to_${isoDate(range.end)}`;
  };

  // ---------- CSV (opens in Excel / Google Sheets) ----------
  const downloadCsv = () => {
    if (!range || !report || report.count === 0) return;

    try {
      const line = (cells) => cells.map(csvCell).join(',');

      const lines = [
        line(['Expense Report']),
        line(['Period', `${showDate(range.start)} to ${showDate(range.end)} (${range.title})`]),
        line(['Categories', categoryText]),
        line(['Total Expenses', report.total.toFixed(2)]),
        line(['Transactions', report.count]),
        line(['Average per Transaction', report.average.toFixed(2)]),
        '',
        line(['Category', 'Amount', 'Share %']),
        ...report.breakdown.map((item) =>
          line([item.name, item.amount.toFixed(2), item.percent.toFixed(1)])
        ),
        '',
        line(['Date', 'Description', 'Category', 'Amount']),
        ...report.rows.map((item) =>
          line([
            isoDate(item.parsed),
            item.description || '',
            item.category || 'Other',
            Number(item.amount || 0).toFixed(2),
          ])
        ),
      ];

      // BOM so Excel shows the characters correctly
      const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
        type: 'text/csv;charset=utf-8',
      });

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');

      link.href = url;
      link.download = `${fileBase()}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError('');
    } catch (csvError) {
      setError('The CSV file could not be downloaded.');
    }
  };

  // ---------- PDF without proofs (print window: choose "Save as PDF") ----------
  const printPdf = () => {
    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(fileBase())}</title>
<style>
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #17213b; padding: 28px; font-size: 13px; }
  h1 { margin: 0 0 4px; font-size: 22px; }
  h2 { font-size: 15px; margin: 24px 0 8px; }
  .meta { color: #5b6479; margin: 2px 0; }
  .summary { display: flex; gap: 12px; margin: 18px 0 4px; }
  .box { flex: 1; border: 1px solid #dfe3ed; border-radius: 8px; padding: 10px 12px; }
  .box span { display: block; color: #7b8499; font-size: 11px; text-transform: uppercase; }
  .box strong { font-size: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid #e6e9f2; }
  th { background: #f3f5fb; font-size: 12px; }
  td.num, th.num { text-align: right; }
  tr { page-break-inside: avoid; }
</style>
</head>
<body>
  <h1>Expense Report</h1>
  <div class="meta">Period: ${escapeHtml(showDate(range.start))} to ${escapeHtml(showDate(range.end))} (${escapeHtml(range.title)})</div>
  <div class="meta">Categories: ${escapeHtml(categoryText)}</div>
  <div class="meta">Generated on: ${escapeHtml(showDate(new Date()))}</div>

  <div class="summary">
    <div class="box"><span>Total Expenses</span><strong>${escapeHtml(formatCurrency(report.total))}</strong></div>
    <div class="box"><span>Transactions</span><strong>${report.count}</strong></div>
    <div class="box"><span>Average</span><strong>${escapeHtml(formatCurrency(report.average))}</strong></div>
  </div>

  <h2>Category-wise Summary</h2>
  <table>
    <thead><tr><th>Category</th><th class="num">Amount</th><th class="num">Share</th></tr></thead>
    <tbody>
      ${report.breakdown
        .map(
          (item) =>
            `<tr><td>${escapeHtml(item.name)}</td><td class="num">${escapeHtml(
              formatCurrency(item.amount)
            )}</td><td class="num">${item.percent.toFixed(1)}%</td></tr>`
        )
        .join('')}
    </tbody>
  </table>

  <h2>All Expenses</h2>
  <table>
    <thead><tr><th>Date</th><th>Description</th><th>Category</th><th class="num">Amount</th></tr></thead>
    <tbody>
      ${report.rows
        .map(
          (item) =>
            `<tr><td>${escapeHtml(showDate(item.parsed))}</td><td>${escapeHtml(
              item.description || ''
            )}</td><td>${escapeHtml(item.category || 'Other')}</td><td class="num">${escapeHtml(
              formatCurrency(item.amount)
            )}</td></tr>`
        )
        .join('')}
    </tbody>
  </table>
</body>
</html>`;

    const frame = document.createElement('iframe');

    frame.style.cssText =
      'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
    document.body.appendChild(frame);

    try {
      const doc = frame.contentWindow.document;

      doc.open();
      doc.write(html);
      doc.close();

      setTimeout(() => {
        try {
          frame.contentWindow.focus();
          frame.contentWindow.print();
        } catch (printError) {
          setError('Could not open the print window. Please try the CSV download.');
        }

        setTimeout(() => frame.remove(), 1500);
      }, 300);
    } catch (frameError) {
      frame.remove();
      setError('Could not create the PDF. Please try the CSV download.');
    }
  };

  // ---------- PDF with proofs (one PDF: report pages, then every bill) ----------
  const proofPdf = async () => {
    const blocks = [
      {
        heading: 'Summary',
        headers: ['Item', 'Value'],
        rows: [
          ['Period', `${showDate(range.start)} to ${showDate(range.end)} (${range.title})`],
          ['Categories', categoryText],
          ['Total Expenses', formatCurrency(report.total)],
          ['Transactions', String(report.count)],
          ['Average per Transaction', formatCurrency(report.average)],
        ],
      },
      {
        heading: 'Category-wise Summary',
        headers: ['Category', 'Amount', 'Share'],
        rows: report.breakdown.map((item) => [
          item.name,
          formatCurrency(item.amount),
          `${item.percent.toFixed(1)}%`,
        ]),
      },
      {
        heading: 'All Expenses',
        headers: ['Date', 'Description', 'Category', 'Amount'],
        rows: report.rows.map((item) => [
          showDate(item.parsed),
          item.description || '',
          item.category || 'Other',
          formatCurrency(item.amount),
        ]),
      },
    ];

    setBusy(true);

    try {
      const message = await downloadReportPdf({
        title: 'Expense Report',
        subtitle: `${range.title}: ${showDate(range.start)} to ${showDate(range.end)} | ${categoryText} | with proofs`,
        blocks,
        proofs,
        fileName: `${fileBase()}-with-proofs.pdf`,
      });

      setError(message);
    } catch (pdfError) {
      setError('The PDF with proofs could not be created. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = () => {
    if (!range || !report || report.count === 0 || busy) return;

    setError('');

    if (proofMode === 'with') {
      proofPdf();
    } else {
      printPdf();
    }
  };

  const hasData = Boolean(report && report.count > 0);

  return (
    <div className="er-panel">
      <style>{`
        .er-panel { margin-top: 24px; padding: 22px; border-radius: 16px; border: 1px solid rgba(128,128,128,0.3); background: rgba(128,128,128,0.07); color: inherit; }
        .er-panel h3 { margin: 0 0 4px; font-size: 18px; }
        .er-sub { margin: 0 0 18px; opacity: 0.7; font-size: 13px; }
        .er-controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-bottom: 16px; }
        .er-field label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 6px; opacity: 0.85; }
        .er-field select, .er-field input { width: 100%; height: 42px; border: 1px solid #dfe3ed; border-radius: 10px; padding: 0 12px; font-size: 14px; background: #fff; color: #17213b; }
        .er-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 18px; }
        .er-chip { border: 1px solid rgba(128,128,128,0.5); background: transparent; color: inherit; border-radius: 999px; padding: 6px 14px; font-size: 13px; cursor: pointer; }
        .er-chip.active { background: #5145b8; border-color: #5145b8; color: #fff; }
        .er-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
        .er-stat { border: 1px solid rgba(128,128,128,0.3); border-radius: 12px; padding: 12px 14px; }
        .er-stat span { display: block; font-size: 11px; opacity: 0.7; text-transform: uppercase; letter-spacing: 0.4px; }
        .er-stat strong { font-size: 18px; }
        .er-breakdown { margin-bottom: 18px; }
        .er-row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid rgba(128,128,128,0.2); font-size: 14px; }
        .er-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
        .er-actions select { height: 44px; border: 1px solid #dfe3ed; border-radius: 10px; padding: 0 12px; font-size: 14px; background: #fff; color: #17213b; }
        .er-btn { border: none; border-radius: 10px; padding: 12px 20px; font-size: 14px; font-weight: 700; cursor: pointer; background: linear-gradient(100deg, #5145b8, #7565df); color: #fff; }
        .er-btn.secondary { background: transparent; color: inherit; border: 1px solid rgba(128,128,128,0.6); }
        .er-btn:disabled { opacity: 0.45; cursor: not-allowed; }
        .er-note { font-size: 13px; opacity: 0.8; margin: 8px 0 16px; }
        .er-error { color: #dc2626; font-size: 13px; margin: 6px 0 14px; }
      `}</style>

      <h3>Download Expense Report</h3>
      <p className="er-sub">
        Pick a period and categories, then download your report as CSV (Excel) or PDF.
        The PDF can also include your bills.
      </p>

      <div className="er-controls">
        <div className="er-field">
          <label htmlFor="er-period">Report period</label>
          <select id="er-period" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {PERIODS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        {period === 'custom' && (
          <div className="er-field">
            <label htmlFor="er-days">Number of days (e.g. 15, 40)</label>
            <input
              id="er-days"
              type="number"
              min="1"
              max="3650"
              value={customDays}
              onChange={(e) => setCustomDays(e.target.value)}
              placeholder="Enter days"
            />
          </div>
        )}
      </div>

      {period === 'custom' && !range && (
        <p className="er-error">Enter a number of days between 1 and 3650.</p>
      )}

      <div className="er-field">
        <label>Categories (select one or more)</label>
      </div>

      <div className="er-chips">
        <button
          type="button"
          className={`er-chip ${selected.length === 0 ? 'active' : ''}`}
          onClick={() => setSelected([])}
        >
          All Expenses
        </button>

        {categories.map((name) => (
          <button
            type="button"
            key={name}
            className={`er-chip ${selected.includes(name) ? 'active' : ''}`}
            onClick={() => toggleCategory(name)}
          >
            {name}
          </button>
        ))}
      </div>

      {range && (
        <p className="er-note">
          {range.title}: {showDate(range.start)} to {showDate(range.end)} | {categoryText}
        </p>
      )}

      {report && (
        <>
          <div className="er-stats">
            <div className="er-stat">
              <span>Total Expenses</span>
              <strong>{formatCurrency(report.total)}</strong>
            </div>

            <div className="er-stat">
              <span>Transactions</span>
              <strong>{report.count}</strong>
            </div>

            <div className="er-stat">
              <span>Average</span>
              <strong>{formatCurrency(report.average)}</strong>
            </div>
          </div>

          {hasData ? (
            <div className="er-breakdown">
              {report.breakdown.map((item) => (
                <div className="er-row" key={item.name}>
                  <span>
                    {item.name} ({item.percent.toFixed(0)}%)
                  </span>
                  <strong>{formatCurrency(item.amount)}</strong>
                </div>
              ))}
            </div>
          ) : (
            <p className="er-note">No expenses found for this period and category selection.</p>
          )}
        </>
      )}

      <div className="er-actions">
        <button className="er-btn" onClick={downloadCsv} disabled={!hasData}>
          ⬇ Download CSV (Excel)
        </button>

        <select value={proofMode} onChange={(e) => setProofMode(e.target.value)}>
          <option value="without">PDF without proofs</option>
          <option value="with">PDF with proofs ({proofs.length})</option>
        </select>

        <button className="er-btn secondary" onClick={downloadPdf} disabled={!hasData || busy}>
          {busy ? 'Creating PDF...' : '⬇ Download PDF'}
        </button>
      </div>

      {proofMode === 'with' && (
        <p className="er-note">
          {proofs.length > 0
            ? `${proofs.length} bill ${proofs.length === 1 ? 'file' : 'files'} will be added after the report pages in the same PDF.`
            : 'No bills are attached to these expenses. The PDF will have the report only.'}
        </p>
      )}

      {error && <p className="er-error">{error}</p>}
    </div>
  );
}

export default ExpenseReport;