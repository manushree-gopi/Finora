import React, { useMemo, useState } from 'react';
import { parseExpenseDate, formatDisplayDate } from '../utils/dateUtils';
import {
  downloadCSV,
  printReport,
  formatMoney,
  asArray,
  reportStyles,
} from '../utils/reportExport';
import { downloadReportPdf } from '../utils/proofPdf';

const round2 = (value) => Math.round(value * 100) / 100;

const daysBetween = (from, to) =>
  Math.round((to.getTime() - from.getTime()) / 86400000);

const typeLabel = (type) => (type === 'borrowed' ? 'Borrowed' : 'Lent');

// Same rule as Dashboard / Borrow & Lend: principal + simple interest - repaid
const loanFigures = (record) => {
  const principal = Number(record.amount || 0);
  const rate = Number(record.rate || 0);
  const start = parseExpenseDate(record.date);
  const end = parseExpenseDate(record.dueDate);
  let interest = 0;

  if (record.interestType === 'simple' && rate && start && end && end > start) {
    const days = daysBetween(start, end);
    const divisor = record.ratePeriod === 'month' ? 30 : 365;

    interest = round2((principal * rate * (days / divisor)) / 100);
  }

  const repayments = asArray(record.repayments);
  const repaid = repayments.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const total = round2(principal + interest);
  const remaining = Math.max(round2(total - repaid), 0);

  let status = 'Pending';

  if (remaining <= 0.005) {
    status = 'Completed';
  } else if (end) {
    const today = new Date();

    today.setHours(0, 0, 0, 0);
    if (daysBetween(today, end) < 0) status = 'Overdue';
  }

  return { principal, interest, total, repaid, remaining, status, repayments };
};

const statusClass = (status) =>
  status === 'Completed' ? 'rpt-done' : status === 'Overdue' ? 'rpt-overdue' : 'rpt-pending';

function BorrowLendReport({ records = [], documents = [] }) {
  const [typeFilter, setTypeFilter] = useState('all'); // all | borrowed | lent
  const [person, setPerson] = useState('All');
  const [proofMode, setProofMode] = useState('without'); // without | with
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const list = useMemo(() => asArray(records), [records]);
  const docList = useMemo(() => asArray(documents), [documents]);

  const people = useMemo(
    () =>
      [...new Set(list.map((item) => String(item.person || '').trim()).filter(Boolean))].sort(),
    [list]
  );

  // If the chosen person no longer exists, fall back to everyone
  const activePerson = person === 'All' || people.includes(person) ? person : 'All';

  const rows = useMemo(
    () =>
      list
        .filter((item) => typeFilter === 'all' || item.type === typeFilter)
        .filter(
          (item) => activePerson === 'All' || String(item.person || '').trim() === activePerson
        )
        .map((item) => ({ item, ...loanFigures(item) }))
        .sort(
          (a, b) =>
            (parseExpenseDate(b.item.date)?.getTime() || 0) -
            (parseExpenseDate(a.item.date)?.getTime() || 0)
        ),
    [list, typeFilter, activePerson]
  );

  // Proofs (agreement photo, UPI screenshot, receipt) of the records in this report
  const proofs = useMemo(() => {
    const result = [];

    rows.forEach((row) => {
      const record = row.item;
      const base = `${record.person || '-'} (${typeLabel(record.type)})`;

      docList
        .filter(
          (doc) =>
            doc.link &&
            doc.link.type === 'loan' &&
            String(doc.link.id) === String(record.id)
        )
        .sort((a, b) => {
          // Proofs of the whole record first, then proofs of each payment
          const aRep = a.link.repaymentId ? 1 : 0;
          const bRep = b.link.repaymentId ? 1 : 0;

          return aRep - bRep || String(a.id).localeCompare(String(b.id));
        })
        .forEach((doc) => {
          let what = 'Loan proof';

          if (doc.link.repaymentId) {
            const payment = row.repayments.find(
              (item) => String(item.id) === String(doc.link.repaymentId)
            );

            what = `${record.type === 'borrowed' ? 'Repayment' : 'Payment received'} proof`;

            if (payment) {
              what += ` - ${formatMoney(payment.amount)} on ${formatDisplayDate(payment.date)}`;
            }
          }

          result.push({ doc, label: `${base} - ${what}` });
        });
    });

    return result;
  }, [rows, docList]);

  const summary = useMemo(
    () =>
      rows.reduce(
        (acc, row) => {
          acc.principal += row.principal;
          acc.interest += row.interest;
          acc.total += row.total;
          acc.repaid += row.repaid;
          acc.remaining += row.remaining;
          if (row.status === 'Completed') acc.completed += 1;
          else acc.pending += 1;
          return acc;
        },
        { principal: 0, interest: 0, total: 0, repaid: 0, remaining: 0, completed: 0, pending: 0 }
      ),
    [rows]
  );

  const filterText = `${
    typeFilter === 'all' ? 'Borrowed + Lent' : typeLabel(typeFilter)
  } | ${activePerson === 'All' ? 'All people' : activePerson}`;

  const headers = [
    'Person', 'Type', 'Date', 'Due date', 'Amount', 'Interest',
    'Total', 'Returned', 'Balance', 'Status',
  ];

  const tableRows = rows.map((row) => [
    row.item.person || '-',
    typeLabel(row.item.type),
    formatDisplayDate(row.item.date),
    row.item.dueDate ? formatDisplayDate(row.item.dueDate) : '-',
    formatMoney(row.principal),
    formatMoney(row.interest),
    formatMoney(row.total),
    formatMoney(row.repaid),
    formatMoney(row.remaining),
    row.status,
  ]);

  const historyHeaders = ['Person', 'Type', 'Repayment date', 'Amount'];

  // Repayment history is shown when one person is selected
  const historyRows =
    activePerson === 'All'
      ? []
      : rows.flatMap((row) =>
          row.repayments.map((payment) => [
            row.item.person || '-',
            typeLabel(row.item.type),
            payment.date ? formatDisplayDate(payment.date) : '-',
            formatMoney(payment.amount),
          ])
        );

  const summaryRows = [
    ['Total amount', formatMoney(summary.principal)],
    ['Interest', formatMoney(summary.interest)],
    ['Total to settle', formatMoney(summary.total)],
    ['Returned so far', formatMoney(summary.repaid)],
    ['Balance', formatMoney(summary.remaining)],
    ['Completed records', summary.completed],
    ['Pending records', summary.pending],
  ];

  const handleCSV = () => {
    const out = [
      ['Borrow & Lend Report'],
      ['Filter', filterText],
      [],
      ...summaryRows,
      [],
      headers,
      ...tableRows,
    ];

    if (historyRows.length > 0) out.push([], ['Repayment history'], historyHeaders, ...historyRows);

    setError(downloadCSV('borrow-lend-report.csv', out));
  };

  const handlePDF = async () => {
    const blocks = [
      { heading: 'Summary', headers: ['Item', 'Value'], rows: summaryRows },
      { heading: 'Records', headers, rows: tableRows },
    ];

    if (historyRows.length > 0) {
      blocks.push({ heading: 'Repayment history', headers: historyHeaders, rows: historyRows });
    }

    setError('');

    if (proofMode === 'with') {
      setBusy(true);

      try {
        const message = await downloadReportPdf({
          title: 'Borrow & Lend Report',
          subtitle: `${filterText} | with proofs`,
          blocks,
          proofs,
          fileName: 'borrow-lend-report-with-proofs.pdf',
        });

        setError(message);
      } catch (pdfError) {
        setError('The PDF with proofs could not be created. Please try again.');
      } finally {
        setBusy(false);
      }

      return;
    }

    setError(printReport({ title: 'Borrow & Lend Report', subtitle: filterText, blocks }));
  };

  return (
    <div className="rpt-panel">
      <style>{reportStyles}</style>

      <h4>Borrow &amp; Lend Report</h4>
      <p className="rpt-sub">Choose All or one person to see amount, returned and balance.</p>

      <div className="rpt-filters">
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="all">Overall (Borrowed + Lent)</option>
          <option value="borrowed">Borrowed only</option>
          <option value="lent">Lent only</option>
        </select>

        <select value={activePerson} onChange={(e) => setPerson(e.target.value)}>
          <option value="All">All people</option>
          {people.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>

        <select value={proofMode} onChange={(e) => setProofMode(e.target.value)}>
          <option value="without">PDF without proofs</option>
          <option value="with">PDF with proofs ({proofs.length})</option>
        </select>

        <button className="rpt-btn" onClick={handleCSV} disabled={rows.length === 0}>
          ⬇ CSV
        </button>
        <button
          className="rpt-btn rpt-btn-alt"
          onClick={handlePDF}
          disabled={rows.length === 0 || busy}
        >
          {busy ? 'Creating PDF...' : '⬇ PDF'}
        </button>
      </div>

      {proofMode === 'with' && (
        <p className="rpt-sub">
          {proofs.length > 0
            ? `${proofs.length} proof ${proofs.length === 1 ? 'file' : 'files'} will be added after the report pages in the same PDF.`
            : 'No proofs are attached for this selection. The PDF will have the report only.'}
        </p>
      )}

      {error && <p className="rpt-error">{error}</p>}

      {rows.length === 0 ? (
        <div className="rpt-empty">No borrow / lend records for this selection.</div>
      ) : (
        <>
          <div className="rpt-cards">
            <div className="rpt-card"><span>Total amount</span><strong>{formatMoney(summary.principal)}</strong></div>
            <div className="rpt-card"><span>Interest</span><strong>{formatMoney(summary.interest)}</strong></div>
            <div className="rpt-card"><span>Returned</span><strong>{formatMoney(summary.repaid)}</strong></div>
            <div className="rpt-card"><span>Balance</span><strong>{formatMoney(summary.remaining)}</strong></div>
            <div className="rpt-card"><span>Completed / Pending</span><strong>{summary.completed} / {summary.pending}</strong></div>
          </div>

          <div className="rpt-wrap">
            <table className="rpt-table">
              <thead>
                <tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.item.id || index}>
                    {tableRows[index].slice(0, 9).map((cell, i) => <td key={i}>{cell}</td>)}
                    <td className={statusClass(row.status)}>{row.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {activePerson !== 'All' && (
            <>
              <h5 className="rpt-heading2">Repayment history: {activePerson}</h5>
              {historyRows.length === 0 ? (
                <div className="rpt-empty">No repayments recorded yet.</div>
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

export default BorrowLendReport;