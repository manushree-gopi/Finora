import React, { useMemo, useState } from 'react';
import { parseExpenseDate, formatDisplayDate } from '../utils/dateUtils';
import {
  downloadCSV,
  printReport,
  formatMoney,
  asArray,
  reportStyles,
} from '../utils/reportExport';

// "2027-03" -> "Mar 2027"
const monthLabel = (key) => {
  const match = /^(\d{4})-(\d{2})$/.exec(String(key || ''));

  if (!match) return '-';

  return new Date(Number(match[1]), Number(match[2]) - 1, 1).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });
};

const goalName = (goal, index) => goal.name || `Goal ${index + 1}`;

const goalFigures = (goal) => {
  const transactions = asArray(goal.transactions);
  let contributed = 0;
  let withdrawn = 0;

  transactions.forEach((item) => {
    if (item.type === 'contribution') contributed += Number(item.amount || 0);
    else if (item.type === 'withdrawal') withdrawn += Number(item.amount || 0);
  });

  const saved = contributed - withdrawn;
  const target = Number(goal.target || 0) || 0;
  const remaining = Math.max(target - saved, 0);
  const progress =
    target > 0 ? Math.min(Math.max(Math.round((saved / target) * 100), 0), 100) : 0;
  const status = target > 0 && saved >= target ? 'Completed' : 'In progress';

  return { transactions, contributed, withdrawn, saved, target, remaining, progress, status };
};

function SavingsReport({ goals = [] }) {
  const [selected, setSelected] = useState('All'); // goal id or All
  const [error, setError] = useState('');

  const list = useMemo(() => asArray(goals), [goals]);

  const keyed = useMemo(
    () =>
      list.map((goal, index) => ({
        key: String(goal.id ?? `idx-${index}`),
        name: goalName(goal, index),
        goal,
      })),
    [list]
  );

  const activeKey =
    selected === 'All' || keyed.some((entry) => entry.key === selected) ? selected : 'All';

  const rows = useMemo(
    () =>
      keyed
        .filter((entry) => activeKey === 'All' || entry.key === activeKey)
        .map((entry) => ({ ...entry, ...goalFigures(entry.goal) })),
    [keyed, activeKey]
  );

  const summary = rows.reduce(
    (acc, row) => {
      acc.saved += row.saved;
      acc.target += row.target;
      acc.contributed += row.contributed;
      acc.withdrawn += row.withdrawn;
      if (row.status === 'Completed') acc.completed += 1;
      return acc;
    },
    { saved: 0, target: 0, contributed: 0, withdrawn: 0, completed: 0 }
  );

  const filterText = activeKey === 'All' ? 'All goals' : rows[0] ? rows[0].name : '';

  const headers = [
    'Goal', 'Target', 'Deposited', 'Withdrawn', 'Saved',
    'Remaining', 'Progress', 'Target month', 'Status',
  ];

  const tableRows = rows.map((row) => [
    row.name,
    formatMoney(row.target),
    formatMoney(row.contributed),
    formatMoney(row.withdrawn),
    formatMoney(row.saved),
    formatMoney(row.remaining),
    `${row.progress}%`,
    row.goal.targetMonth ? monthLabel(row.goal.targetMonth) : '-',
    row.status,
  ]);

  const historyHeaders = ['Goal', 'Date', 'Type', 'Amount', 'Note'];

  // Full deposit / withdrawal history is shown when one goal is selected
  const historyRows =
    activeKey === 'All'
      ? []
      : rows.flatMap((row) =>
          row.transactions
            .slice()
            .sort(
              (a, b) =>
                (parseExpenseDate(a.date)?.getTime() || 0) -
                (parseExpenseDate(b.date)?.getTime() || 0)
            )
            .map((item) => [
              row.name,
              item.date ? formatDisplayDate(item.date) : '-',
              item.type === 'withdrawal' ? 'Withdrawal' : 'Deposit',
              formatMoney(item.amount),
              item.note || '-',
            ])
        );

  const summaryRows = [
    ['Total target', formatMoney(summary.target)],
    ['Total deposited', formatMoney(summary.contributed)],
    ['Total withdrawn', formatMoney(summary.withdrawn)],
    ['Total saved', formatMoney(summary.saved)],
    ['Goals completed', `${summary.completed} of ${rows.length}`],
  ];

  const handleCSV = () => {
    const out = [
      ['Savings Goals Report'],
      ['Filter', filterText],
      [],
      ...summaryRows,
      [],
      headers,
      ...tableRows,
    ];

    if (historyRows.length > 0) out.push([], ['History'], historyHeaders, ...historyRows);

    setError(downloadCSV('savings-goals-report.csv', out));
  };

  const handlePDF = () => {
    const blocks = [
      { heading: 'Summary', headers: ['Item', 'Value'], rows: summaryRows },
      { heading: 'Goals', headers, rows: tableRows },
    ];

    if (historyRows.length > 0) {
      blocks.push({ heading: 'History', headers: historyHeaders, rows: historyRows });
    }

    setError(printReport({ title: 'Savings Goals Report', subtitle: filterText, blocks }));
  };

  return (
    <div className="rpt-panel">
      <style>{reportStyles}</style>

      <h4>Savings Goals Report</h4>
      <p className="rpt-sub">
        Choose All goals or one goal to see saved amount, remaining and history.
      </p>

      <div className="rpt-filters">
        <select value={activeKey} onChange={(e) => setSelected(e.target.value)}>
          <option value="All">All goals</option>
          {keyed.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {entry.name}
            </option>
          ))}
        </select>

        <button className="rpt-btn" onClick={handleCSV} disabled={rows.length === 0}>
          ⬇ CSV
        </button>
        <button className="rpt-btn rpt-btn-alt" onClick={handlePDF} disabled={rows.length === 0}>
          ⬇ PDF
        </button>
      </div>

      {error && <p className="rpt-error">{error}</p>}

      {rows.length === 0 ? (
        <div className="rpt-empty">No savings goals yet.</div>
      ) : (
        <>
          <div className="rpt-cards">
            <div className="rpt-card"><span>Total target</span><strong>{formatMoney(summary.target)}</strong></div>
            <div className="rpt-card"><span>Saved</span><strong>{formatMoney(summary.saved)}</strong></div>
            <div className="rpt-card"><span>Withdrawn</span><strong>{formatMoney(summary.withdrawn)}</strong></div>
            <div className="rpt-card"><span>Completed</span><strong>{summary.completed} of {rows.length}</strong></div>
          </div>

          <div className="rpt-wrap">
            <table className="rpt-table">
              <thead>
                <tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.key}>
                    {tableRows[index].slice(0, 8).map((cell, i) => <td key={i}>{cell}</td>)}
                    <td className={row.status === 'Completed' ? 'rpt-done' : 'rpt-pending'}>
                      {row.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {activeKey !== 'All' && (
            <>
              <h5 className="rpt-heading2">History: {filterText}</h5>
              {historyRows.length === 0 ? (
                <div className="rpt-empty">No deposits or withdrawals yet.</div>
              ) : (
                <div className="rpt-wrap">
                  <table className="rpt-table">
                    <thead>
                      <tr>{historyHeaders.map((h) => <th key={h}>{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {historyRows.map((row, index) => (
                        <tr key={index}>{row.map((cell, i) => <td key={i}>{cell}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

export default SavingsReport;