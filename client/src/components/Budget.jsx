import React, { useMemo, useState } from 'react';
import { parseExpenseDate } from '../utils/dateUtils';

// Show a warning when this much of a budget is used
const WARNING_AT = 80;

// Budget period choices (length in months)
const PERIOD_OPTIONS = [
  { months: 1, label: 'Monthly (1 month)', name: 'Monthly' },
  { months: 2, label: '2 Months', name: '2-Month' },
  { months: 3, label: '3 Months', name: '3-Month' },
  { months: 4, label: '4 Months', name: '4-Month' },
  { months: 6, label: '6 Months', name: '6-Month' },
  { months: 9, label: '9 Months', name: '9-Month' },
  { months: 12, label: '1 Year (12 months)', name: 'Yearly' },
];

const monthKey = (year, monthIndex) =>
  `${year}-${String(monthIndex + 1).padStart(2, '0')}`;

const formatDate = (date) =>
  date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

// Finds the budget period that contains today.
// A period of N months starts on the 1st of the "start month" and repeats
// every N months. Example: 3 months from Jan -> Jan-Mar, Apr-Jun, Jul-Sep ...
const getPeriodWindow = (periodMonths, startKey) => {
  const now = new Date();

  const match = /^(\d{4})-(\d{2})$/.exec(startKey || '');
  const startYear = match ? Number(match[1]) : now.getFullYear();
  const startMonth = match ? Number(match[2]) - 1 : now.getMonth();

  const startIndex = startYear * 12 + startMonth;
  const nowIndex = now.getFullYear() * 12 + now.getMonth();

  // How many full periods have passed since the start month
  const periodsPassed =
    nowIndex >= startIndex
      ? Math.floor((nowIndex - startIndex) / periodMonths)
      : 0;

  const windowIndex = startIndex + periodsPassed * periodMonths;
  const endIndex = windowIndex + periodMonths;

  const start = new Date(Math.floor(windowIndex / 12), windowIndex % 12, 1);
  const endExclusive = new Date(Math.floor(endIndex / 12), endIndex % 12, 1);

  // Last day of the period (day 0 = last day of the previous month)
  const lastDay = new Date(
    endExclusive.getFullYear(),
    endExclusive.getMonth(),
    0
  );

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return {
    start,
    endExclusive,
    lastDay,
    notStarted: now < start,
    daysLeft: Math.max(
      0,
      Math.round((endExclusive.getTime() - today.getTime()) / 86400000)
    ),
  };
};

// safe -> under 80%, warning -> 80% or more, exceeded -> above 100%
const getStatus = (spent, limit) => {
  if (spent > limit) return 'exceeded';
  if (limit > 0 && (spent / limit) * 100 >= WARNING_AT) return 'warning';
  return 'safe';
};

const formatCurrency = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value);

function Budget({ budget, setBudget, expenses = [], categories = [] }) {
  const overall = Number(budget?.overall || 0);
  const categoryBudgets = budget?.categories || {};

  // Saved budget period (older saved budgets have none, so use monthly)
  const now = new Date();
  const currentMonthKey = monthKey(now.getFullYear(), now.getMonth());

  const periodMonths = Number(budget?.period) || 1;
  const startKey = budget?.startMonth || currentMonthKey;

  const periodOption =
    PERIOD_OPTIONS.find((option) => option.months === periodMonths) ||
    PERIOD_OPTIONS[0];

  const budgetName = periodOption.name.toLowerCase();

  // Form states
  const [periodInput, setPeriodInput] = useState(periodMonths);
  const [startInput, setStartInput] = useState(startKey);
  const [overallInput, setOverallInput] = useState(
    overall ? String(overall) : ''
  );
  const [categoryInput, setCategoryInput] = useState('');
  const [categoryAmount, setCategoryAmount] = useState('');
  const [periodFeedback, setPeriodFeedback] = useState(null);
  const [overallFeedback, setOverallFeedback] = useState(null);
  const [categoryFeedback, setCategoryFeedback] = useState(null);

  // "Starts from" choices: last 11 months to 2 months ahead
  const startOptions = useMemo(() => {
    const options = [];
    const base = new Date();

    for (let i = -11; i <= 2; i++) {
      const date = new Date(base.getFullYear(), base.getMonth() + i, 1);

      options.push({
        value: monthKey(date.getFullYear(), date.getMonth()),
        label: date.toLocaleDateString('en-IN', {
          month: 'short',
          year: 'numeric',
        }),
      });
    }

    // Keep an older saved start month selectable
    if (!options.some((option) => option.value === startInput)) {
      const [year, month] = startInput.split('-').map(Number);

      options.unshift({
        value: startInput,
        label: new Date(year, month - 1, 1).toLocaleDateString('en-IN', {
          month: 'short',
          year: 'numeric',
        }),
      });
    }

    return options;
  }, [startInput]);

  // Categories that can be budgeted
  const allCategories = [
    ...new Set([...categories, ...Object.keys(categoryBudgets)]),
  ];

  // The current budget period
  const period = useMemo(
    () => getPeriodWindow(periodMonths, startKey),
    [periodMonths, startKey]
  );

  // Spending inside the current period (total and per category)
  const periodStart = period.start.getTime();
  const periodEnd = period.endExclusive.getTime();

  const spending = useMemo(() => {
    const byCategory = {};
    let total = 0;

    expenses.forEach((expense) => {
      const date = parseExpenseDate(expense.date);

      if (!date || date.getTime() < periodStart || date.getTime() >= periodEnd) {
        return;
      }

      const amount = Number(expense.amount || 0);
      const name = expense.category || 'Other';

      total += amount;
      byCategory[name] = (byCategory[name] || 0) + amount;
    });

    return { total, byCategory };
  }, [expenses, periodStart, periodEnd]);

  // Overall budget numbers
  const overallPercent = overall > 0 ? (spending.total / overall) * 100 : 0;
  const remaining = overall - spending.total;
  const overallStatus = getStatus(spending.total, overall);

  // Category budget list (most used first)
  const categoryList = Object.entries(categoryBudgets)
    .map(([name, limit]) => {
      const spent = spending.byCategory[name] || 0;
      const limitNumber = Number(limit);

      return {
        name,
        limit: limitNumber,
        spent,
        percent: limitNumber > 0 ? (spent / limitNumber) * 100 : 0,
        status: getStatus(spent, limitNumber),
      };
    })
    .sort((a, b) => b.percent - a.percent);

  // ---------- Budget period ----------
  const savePeriod = () => {
    setBudget((prev) => ({
      overall: 0,
      categories: {},
      ...prev,
      period: Number(periodInput),
      startMonth: startInput,
    }));

    setPeriodFeedback({ type: 'success', text: 'Budget period saved.' });
  };

  // ---------- Overall budget ----------
  const saveOverall = () => {
    const value = Number(overallInput);

    if (!value || value <= 0) {
      setOverallFeedback({
        type: 'error',
        text: 'Please enter a budget amount greater than 0.',
      });
      return;
    }

    setBudget((prev) => ({
      categories: {},
      ...prev,
      overall: value,
    }));

    setOverallFeedback({ type: 'success', text: 'Budget saved.' });
  };

  const clearOverall = () => {
    if (!window.confirm('Remove your overall budget?')) return;

    setBudget((prev) => ({ categories: {}, ...prev, overall: 0 }));
    setOverallInput('');
    setOverallFeedback({ type: 'success', text: 'Budget removed.' });
  };

  // ---------- Category budgets ----------
  const saveCategory = () => {
    const value = Number(categoryAmount);

    if (!categoryInput) {
      setCategoryFeedback({
        type: 'error',
        text: 'Please select a category.',
      });
      return;
    }

    if (!value || value <= 0) {
      setCategoryFeedback({
        type: 'error',
        text: 'Please enter a budget greater than 0.',
      });
      return;
    }

    const isUpdate = categoryInput in categoryBudgets;

    setBudget((prev) => ({
      overall: 0,
      ...prev,
      categories: { ...(prev?.categories || {}), [categoryInput]: value },
    }));

    setCategoryFeedback({
      type: 'success',
      text: isUpdate
        ? `${categoryInput} budget updated.`
        : `${categoryInput} budget saved.`,
    });

    setCategoryInput('');
    setCategoryAmount('');
  };

  const editCategory = (item) => {
    setCategoryInput(item.name);
    setCategoryAmount(String(item.limit));
    setCategoryFeedback(null);

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const removeCategory = (name) => {
    if (!window.confirm(`Remove the ${name} budget?`)) return;

    setBudget((prev) => {
      const updated = { ...(prev?.categories || {}) };
      delete updated[name];

      return { overall: 0, ...prev, categories: updated };
    });

    setCategoryFeedback({ type: 'success', text: `${name} budget removed.` });
  };

  // ---------- Messages ----------
  const statusLabel = (item) => {
    if (item.status === 'exceeded') return 'Over budget';
    if (item.percent >= 100) return 'Limit reached';
    if (item.status === 'warning') return 'Near limit';
    return 'On track';
  };

  const overallMessage = () => {
    const used = Math.round(overallPercent);

    if (overallStatus === 'exceeded') {
      return `⛔ You have exceeded your ${budgetName} budget by ${formatCurrency(
        Math.abs(remaining)
      )}.`;
    }

    if (overallStatus === 'warning') {
      return used >= 100
        ? `⚠ You have used your entire ${budgetName} budget.`
        : `⚠ You have used ${used}% of your ${budgetName} budget. Spend carefully.`;
    }

    return `✓ You are on track. You have used ${used}% of your ${budgetName} budget.`;
  };

  return (
    <div className="budget-page">
      <div className="budget-heading">
        <h2>Budget Management</h2>
        <p>Plan your spending and stay on track.</p>
      </div>

      {/* Summary cards */}
      <div className="budget-summary-grid">
        <div className="budget-card">
          <span>{periodOption.name} Budget</span>
          <h3>{overall > 0 ? formatCurrency(overall) : 'Not set'}</h3>
          <p>Overall limit</p>
        </div>

        <div className="budget-card">
          <span>Spent This Period</span>
          <h3>{formatCurrency(spending.total)}</h3>
          <p>All categories</p>
        </div>

        <div
          className={`budget-card ${
            overall > 0 && remaining < 0 ? 'budget-card-negative' : ''
          }`}
        >
          <span>Remaining</span>
          <h3>{overall > 0 ? formatCurrency(remaining) : '-'}</h3>
          <p>
            {overall === 0
              ? 'Set a budget first'
              : remaining < 0
              ? 'Over budget'
              : 'Left to spend'}
          </p>
        </div>

        <div className="budget-card">
          <span>Budget Used</span>
          <h3>{overall > 0 ? `${Math.round(overallPercent)}%` : '-'}</h3>
          <p>This period</p>
        </div>
      </div>

      {overall > 0 && (
        <div className={`budget-alert budget-alert-${overallStatus}`}>
          {overallMessage()}
        </div>
      )}

      {/* Budget period */}
      <div className="budget-section">
        <h3>Budget Period</h3>
        <p>
          Choose how long one budget lasts. It repeats automatically after each
          period.
        </p>

        <div className="budget-form-row">
          <div className="budget-field">
            <label>Budget Period</label>

            <select
              value={periodInput}
              onChange={(e) => setPeriodInput(Number(e.target.value))}
            >
              {PERIOD_OPTIONS.map((option) => (
                <option key={option.months} value={option.months}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="budget-field">
            <label>Starts From</label>

            <select
              value={startInput}
              onChange={(e) => setStartInput(e.target.value)}
            >
              {startOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="budget-buttons">
            <button className="budget-submit" onClick={savePeriod}>
              ✓ Save Period
            </button>
          </div>
        </div>

        {periodFeedback && (
          <p className={`budget-feedback budget-feedback-${periodFeedback.type}`}>
            {periodFeedback.text}
          </p>
        )}

        <div className="budget-period-info">
          Current period:{' '}
          <strong>
            {formatDate(period.start)} - {formatDate(period.lastDay)}
          </strong>
          {period.notStarted
            ? ' (not started yet)'
            : ` (${period.daysLeft} ${
                period.daysLeft === 1 ? 'day' : 'days'
              } left)`}
          <br />
          Your budget amounts below are for one{' '}
          {periodMonths === 1 ? 'month' : `${periodMonths}-month period`}. If
          you change the period, update the amounts too.
        </div>
      </div>

      {/* Overall budget */}
      <div className="budget-section">
        <h3>Overall Budget</h3>
        <p>The total amount you plan to spend in one budget period.</p>

        <div className="budget-form-row budget-form-row-overall">
          <div className="budget-field">
            <label>{periodOption.name} Budget (₹)</label>

            <input
              type="number"
              min="1"
              placeholder="e.g. 10000"
              value={overallInput}
              onChange={(e) => setOverallInput(e.target.value)}
            />
          </div>

          <div className="budget-buttons">
            <button className="budget-submit" onClick={saveOverall}>
              {overall > 0 ? '✓ Update Budget' : '+ Set Budget'}
            </button>

            {overall > 0 && (
              <button className="budget-secondary" onClick={clearOverall}>
                Remove
              </button>
            )}
          </div>
        </div>

        {overallFeedback && (
          <p className={`budget-feedback budget-feedback-${overallFeedback.type}`}>
            {overallFeedback.text}
          </p>
        )}

        {overall > 0 && (
          <div className="budget-track budget-track-large">
            <div
              className={`budget-fill budget-fill-${overallStatus}`}
              style={{ width: `${Math.min(overallPercent, 100)}%` }}
            />
          </div>
        )}
      </div>

      {/* Category budgets */}
      <div className="budget-section">
        <h3>Category Budgets</h3>
        <p>Set a limit for each category to see where you overspend.</p>

        <div className="budget-form-row">
          <div className="budget-field">
            <label>Category</label>

            <select
              value={categoryInput}
              onChange={(e) => setCategoryInput(e.target.value)}
            >
              <option value="">Select category</option>

              {allCategories.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div className="budget-field">
            <label>{periodOption.name} Limit (₹)</label>

            <input
              type="number"
              min="1"
              placeholder="e.g. 3000"
              value={categoryAmount}
              onChange={(e) => setCategoryAmount(e.target.value)}
            />
          </div>

          <div className="budget-buttons">
            <button className="budget-submit" onClick={saveCategory}>
              {categoryInput in categoryBudgets
                ? '✓ Update Budget'
                : '+ Set Budget'}
            </button>
          </div>
        </div>

        {categoryFeedback && (
          <p
            className={`budget-feedback budget-feedback-${categoryFeedback.type}`}
          >
            {categoryFeedback.text}
          </p>
        )}

        {categoryList.length === 0 ? (
          <div className="budget-empty">
            No category budgets yet. Choose a category above to set one.
          </div>
        ) : (
          <div className="budget-list">
            {categoryList.map((item) => (
              <div className="budget-item" key={item.name}>
                <div className="budget-item-top">
                  <div className="budget-item-title">
                    <strong>{item.name}</strong>

                    <span
                      className={`budget-badge budget-badge-${item.status}`}
                    >
                      {statusLabel(item)}
                    </span>
                  </div>

                  <div className="budget-item-actions">
                    <button
                      className="budget-edit-btn"
                      onClick={() => editCategory(item)}
                    >
                      Edit
                    </button>

                    <button
                      className="budget-remove-btn"
                      onClick={() => removeCategory(item.name)}
                    >
                      Remove
                    </button>
                  </div>
                </div>

                <div className="budget-item-numbers">
                  <span>Spent {formatCurrency(item.spent)}</span>
                  <span>Budget {formatCurrency(item.limit)}</span>
                  <span>
                    {item.spent > item.limit
                      ? `Over by ${formatCurrency(item.spent - item.limit)}`
                      : `Left ${formatCurrency(item.limit - item.spent)}`}
                  </span>
                </div>

                <div className="budget-track">
                  <div
                    className={`budget-fill budget-fill-${item.status}`}
                    style={{ width: `${Math.min(item.percent, 100)}%` }}
                  />
                </div>

                <small>{Math.round(item.percent)}% used this period</small>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default Budget;