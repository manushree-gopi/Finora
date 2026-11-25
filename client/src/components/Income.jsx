import React, { useMemo, useState } from 'react';
import DatePicker, { isFutureDate } from './DatePicker';
import {
  parseExpenseDate,
  formatDisplayDate,
  getTodayISO,
} from '../utils/dateUtils';

// Income sources change with the account type
const SOURCES_BY_ACCOUNT = {
  Student: [
    'Pocket Money',
    'Allowance',
    'Scholarship',
    'Part-time income',
    'Other income',
  ],
  'Working Individual': [
    'Salary',
    'Freelancing',
    'Business income',
    'Bonus',
    'Other income',
  ],
  default: ['Salary', 'Pocket Money', 'Other income'],
};

// Special dropdown value that means "the user will type a new source"
const NEW_SOURCE = '__new__';

function Income({ incomes = [], setIncomes, expenses = [], userType }) {
  const sources = SOURCES_BY_ACCOUNT[userType] || SOURCES_BY_ACCOUNT.default;

  // Expense Tracker Only accounts do not have to enter income
  const isTrackerOnly =
    userType !== 'Student' && userType !== 'Working Individual';

  // Form states
  const [source, setSource] = useState(sources[0]);
  const [customSource, setCustomSource] = useState('');
  const [incomeType, setIncomeType] = useState('Regular');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [description, setDescription] = useState('');
  const [editId, setEditId] = useState(null);
  const [formError, setFormError] = useState('');
  const [message, setMessage] = useState('');

  const isEditing = editId !== null;

  // "My Sources": sources already saved in your records that are not in the
  // list for this account type (your own sources, or ones from another account type)
  const mySources = [...new Set(incomes.map((item) => item.source))]
    .filter((name) => name && !sources.includes(name))
    .sort();

  const formatCurrency = (value) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(value);

  const resetForm = () => {
    setSource(sources[0]);
    setCustomSource('');
    setIncomeType('Regular');
    setAmount('');
    setDate(getTodayISO());
    setDescription('');
    setEditId(null);
    setFormError('');
  };

  // Add or update income
  const handleSubmit = () => {
    const numericAmount = Number(amount);

    // Work out the final source name
    let finalSource = source;

    if (source === NEW_SOURCE) {
      const typed = customSource.trim();

      if (!typed) {
        setMessage('');
        setFormError('Please enter a name for your income source.');
        return;
      }

      const formatted = typed.charAt(0).toUpperCase() + typed.slice(1);

      // Reuse an existing source if the same name already exists
      // (e.g. "tuition" and "Tuition" are the same source)
      finalSource =
        [...sources, ...mySources].find(
          (name) => name.toLowerCase() === formatted.toLowerCase()
        ) || formatted;
    }

    if (!numericAmount || numericAmount <= 0) {
      setMessage('');
      setFormError('Please enter a valid amount greater than 0.');
      return;
    }

    if (!parseExpenseDate(date)) {
      setMessage('');
      setFormError('Please select a valid date.');
      return;
    }

    // Ask the user to recheck a future date before saving
    if (
      isFutureDate(date) &&
      !window.confirm(
        `The date ${formatDisplayDate(date)} is in the future. Do you want to save it anyway?`
      )
    ) {
      return;
    }

    const record = {
      source: finalSource,
      type: incomeType,
      amount: numericAmount,
      date,
      description: description.trim(),
    };

    if (isEditing) {
      setIncomes((prev) =>
        prev.map((item) =>
          item.id === editId ? { ...item, ...record } : item
        )
      );
      setMessage('Income updated successfully.');
    } else {
      setIncomes((prev) => [...prev, { id: Date.now(), ...record }]);
      setMessage('Income added successfully.');
    }

    resetForm();
  };

  // Load a record into the form for editing
  const startEdit = (income) => {
    setEditId(income.id);
    setSource(income.source);
    setCustomSource('');
    setIncomeType(income.type);
    setAmount(String(income.amount));
    setDate(income.date);
    setDescription(income.description || '');
    setFormError('');
    setMessage('');

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelEdit = () => {
    resetForm();
    setMessage('');
  };

  const deleteIncome = (id) => {
    const confirmDelete = window.confirm(
      'Are you sure you want to delete this income record?'
    );

    if (!confirmDelete) return;

    setIncomes((prev) => prev.filter((item) => item.id !== id));

    if (editId === id) resetForm();

    setMessage('Income deleted.');
  };

  // Monthly summary (this month only)
  const summary = useMemo(() => {
    const now = new Date();

    const inThisMonth = (date) =>
      date &&
      date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear();

    let regular = 0;
    let additional = 0;

    incomes.forEach((item) => {
      if (!inThisMonth(parseExpenseDate(item.date))) return;

      if (item.type === 'Regular') {
        regular += Number(item.amount || 0);
      } else {
        additional += Number(item.amount || 0);
      }
    });

    const spent = expenses.reduce(
      (total, expense) =>
        inThisMonth(parseExpenseDate(expense.date))
          ? total + Number(expense.amount || 0)
          : total,
      0
    );

    const combined = regular + additional;

    return { regular, additional, combined, left: combined - spent };
  }, [incomes, expenses]);

  // Newest first
  const sortedIncomes = useMemo(
    () =>
      [...incomes].sort(
        (a, b) =>
          (parseExpenseDate(b.date)?.getTime() || 0) -
            (parseExpenseDate(a.date)?.getTime() || 0) || b.id - a.id
      ),
    [incomes]
  );

  return (
    <div className="income-page">
      <div className="income-heading">
        <h2>Income Management</h2>
        <p>Track your regular and additional income.</p>
      </div>

      {isTrackerOnly && (
        <div className="income-notice">
          Income tracking is optional for Expense Tracker accounts. Add income
          only if you want to see your monthly balance.
        </div>
      )}

      {/* Monthly summary */}
      <div className="income-summary-grid">
        <div className="income-card">
          <span>Regular Income</span>
          <h3>{formatCurrency(summary.regular)}</h3>
          <p>This month</p>
        </div>

        <div className="income-card">
          <span>Additional Income</span>
          <h3>{formatCurrency(summary.additional)}</h3>
          <p>This month</p>
        </div>

        <div className="income-card">
          <span>Combined Income</span>
          <h3>{formatCurrency(summary.combined)}</h3>
          <p>Regular + additional</p>
        </div>

        <div
          className={`income-card ${
            summary.left < 0 ? 'income-card-negative' : ''
          }`}
        >
          <span>Balance Left</span>
          <h3>{formatCurrency(summary.left)}</h3>
          <p>Income - expenses this month</p>
        </div>
      </div>

      {/* Add / edit form */}
      <div className="income-form-card">
        <h3>{isEditing ? 'Update Income' : 'Add Income'}</h3>
        <p>Record money you receive.</p>

        <div className="income-form-fields">
          <div className="income-field">
            <label>Income Source</label>

            <select
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              {sources.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}

              {mySources.length > 0 && (
                <optgroup label="My Sources">
                  {mySources.map((name) => (
                    <option key={name} value={name}>
                      🏷️ {name}
                    </option>
                  ))}
                </optgroup>
              )}

              <option value={NEW_SOURCE}>＋ Add your own source</option>
            </select>
          </div>

          {source === NEW_SOURCE && (
            <div className="income-field">
              <label>Your Source Name</label>

              <input
                type="text"
                placeholder="e.g. Tuition, Rent received, Gift"
                value={customSource}
                onChange={(e) => setCustomSource(e.target.value)}
              />
            </div>
          )}

          <div className="income-field">
            <label>Income Type</label>

            <select
              value={incomeType}
              onChange={(e) => setIncomeType(e.target.value)}
            >
              <option value="Regular">Regular Income</option>
              <option value="Additional">Additional Income</option>
            </select>

            <small>
              Regular repeats every month (salary, allowance). Additional is
              one-time (bonus, gift).
            </small>
          </div>

          <div className="income-field">
            <label>Amount (₹)</label>

            <input
              type="number"
              placeholder="Enter amount"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>

          <div className="income-field">
            <label>Date</label>

            <DatePicker value={date} onChange={setDate} warnFuture />
          </div>

          <div className="income-field income-field-full">
            <label>Description (optional)</label>

            <input
              type="text"
              placeholder="e.g. October salary"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        {formError && <p className="income-error">{formError}</p>}
        {message && <p className="income-success">{message}</p>}

        <div className="income-form-actions">
          <button className="income-submit" onClick={handleSubmit}>
            {isEditing ? '✓ Update Income' : '+ Add Income'}
          </button>

          {isEditing && (
            <button className="income-cancel" onClick={cancelEdit}>
              Cancel Editing
            </button>
          )}
        </div>
      </div>

      {/* History */}
      <div className="income-history">
        <div className="income-history-heading">
          <div>
            <h3>Income History</h3>
            <p>All your recorded income.</p>
          </div>

          <span className="income-count">{incomes.length} Records</span>
        </div>

        {sortedIncomes.length === 0 ? (
          <div className="income-empty">
            No income recorded yet. Add your first income above.
          </div>
        ) : (
          <div className="income-list">
            {sortedIncomes.map((income) => (
              <div className="income-item" key={income.id}>
                <div className="income-item-left">
                  <div className="income-item-icon">↗</div>

                  <div>
                    <strong>{income.source}</strong>

                    <div className="income-item-meta">
                      <span
                        className={`income-badge ${
                          income.type === 'Regular'
                            ? 'income-badge-regular'
                            : 'income-badge-additional'
                        }`}
                      >
                        {income.type}
                      </span>
                      <span>•</span>
                      <span>{formatDisplayDate(income.date)}</span>
                    </div>

                    {income.description && (
                      <p className="income-item-desc">{income.description}</p>
                    )}
                  </div>
                </div>

                <div className="income-item-right">
                  <div className="income-amount">
                    + {formatCurrency(Number(income.amount || 0))}
                  </div>

                  <div className="income-actions">
                    <button
                      className="income-edit-btn"
                      onClick={() => startEdit(income)}
                    >
                      Edit
                    </button>

                    <button
                      className="income-delete-btn"
                      onClick={() => deleteIncome(income.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default Income;