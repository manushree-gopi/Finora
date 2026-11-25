import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { parseExpenseDate, formatDisplayDate } from '../utils/dateUtils';
import ExpenseReport from './ExpenseReport';
import BorrowLendReport from './BorrowLendReport';
import SavingsReport from './SavingsReport';

const COLORS = [
  '#8b5cf6',
  '#38bdf8',
  '#34d399',
  '#fbbf24',
  '#f87171',
  '#f472b6',
  '#a3e635',
  '#fb923c',
];

const tooltipStyle = {
  background: '#111827',
  border: '1px solid rgba(255,255,255,0.15)',
  borderRadius: 10,
  color: '#fff',
};

const compact = (value) =>
  new Intl.NumberFormat('en-IN', { notation: 'compact' }).format(Number(value) || 0);

function Analytics({
  expenses: expensesProp = [],
  borrowLend = [],
  savingsGoals = [],
  documents = [],
  showLoanSavings = false, // false for Expense Tracker accounts (view only)
}) {
  const [period, setPeriod] = useState('month');
  const [spendSearch, setSpendSearch] = useState('');

  // Safe array: bad data never crashes the page
  const expenses = useMemo(
    () => (Array.isArray(expensesProp) ? expensesProp.filter(Boolean) : []),
    [expensesProp]
  );

  const today = new Date();

  const formatCurrency = (value) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(Number(value) || 0);

  const sumAmounts = (list) =>
    list.reduce((total, expense) => total + Number(expense.amount || 0), 0);

  // ---------- Selected period (dropdown) ----------
  const periodExpenses = useMemo(() => {
    return expenses.filter((expense) => {
      const expenseDate = parseExpenseDate(expense.date);

      if (!expenseDate) return false;

      if (period === 'week') {
        const startDate = new Date();
        startDate.setDate(today.getDate() - 6);
        startDate.setHours(0, 0, 0, 0);

        return expenseDate >= startDate && expenseDate <= today;
      }

      if (period === 'month') {
        return (
          expenseDate.getMonth() === today.getMonth() &&
          expenseDate.getFullYear() === today.getFullYear()
        );
      }

      if (period === 'year') {
        return expenseDate.getFullYear() === today.getFullYear();
      }

      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenses, period]);

  const categoryTotals = useMemo(() => {
    return periodExpenses.reduce((result, expense) => {
      const category = expense.category || 'Other';
      result[category] =
        (result[category] || 0) + Number(expense.amount || 0);

      return result;
    }, {});
  }, [periodExpenses]);

  const totalSpent = sumAmounts(periodExpenses);

  const categories = Object.entries(categoryTotals).sort(
    (a, b) => b[1] - a[1]
  );

  const highestCategory = categories.length > 0 ? categories[0] : null;

  const pieData = categories.map(([name, value]) => ({ name, value }));

  // ---------- Spending trend for the bar chart ----------
  // week: per day, month: per day of this month, year: per month
  const trendData = useMemo(() => {
    const now = new Date();
    const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const monthKey = (d) => `${d.getFullYear()}-${d.getMonth()}`;
    const sums = {};

    periodExpenses.forEach((expense) => {
      const date = parseExpenseDate(expense.date);

      if (!date) return;

      const key = period === 'year' ? monthKey(date) : dayKey(date);

      sums[key] = (sums[key] || 0) + Number(expense.amount || 0);
    });

    const rows = [];

    if (period === 'week') {
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);

        rows.push({
          label: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }),
          Expenses: sums[dayKey(d)] || 0,
        });
      }
    } else if (period === 'month') {
      for (let day = 1; day <= now.getDate(); day++) {
        const d = new Date(now.getFullYear(), now.getMonth(), day);

        rows.push({ label: String(day), Expenses: sums[dayKey(d)] || 0 });
      }
    } else {
      for (let m = 0; m < 12; m++) {
        const d = new Date(now.getFullYear(), m, 1);

        rows.push({
          label: d.toLocaleDateString('en-IN', { month: 'short' }),
          Expenses: sums[monthKey(d)] || 0,
        });
      }
    }

    return rows;
  }, [periodExpenses, period]);

  // ---------- Searchable spending (all saved expenses) ----------
  const searchResults = useMemo(() => {
    const term = spendSearch.trim().toLowerCase();

    if (!term) return null;

    // Match on category OR description
    const matches = expenses.filter(
      (expense) =>
        (expense.category || '').toLowerCase().includes(term) ||
        (expense.description || '').toLowerCase().includes(term)
    );

    const now = new Date();

    const weekStart = new Date();
    weekStart.setDate(now.getDate() - 6);
    weekStart.setHours(0, 0, 0, 0);

    const withDates = matches.map((expense) => ({
      expense,
      date: parseExpenseDate(expense.date),
    }));

    const weekList = withDates.filter(
      (item) => item.date && item.date >= weekStart && item.date <= now
    );

    const monthList = withDates.filter(
      (item) =>
        item.date &&
        item.date.getMonth() === now.getMonth() &&
        item.date.getFullYear() === now.getFullYear()
    );

    const yearList = withDates.filter(
      (item) => item.date && item.date.getFullYear() === now.getFullYear()
    );

    const sorted = [...withDates].sort(
      (a, b) => (b.date?.getTime() || 0) - (a.date?.getTime() || 0)
    );

    return {
      count: matches.length,
      allTotal: sumAmounts(matches),
      weekTotal: sumAmounts(weekList.map((item) => item.expense)),
      monthTotal: sumAmounts(monthList.map((item) => item.expense)),
      yearTotal: sumAmounts(yearList.map((item) => item.expense)),
      list: sorted.map((item) => item.expense),
    };
  }, [expenses, spendSearch]);

  const periodLabel = {
    week: 'Last 7 Days',
    month: 'This Month',
    year: 'This Year',
  };

  return (
    <div className="analytics-page">
      <div className="analytics-heading">
        <div>
          <h2>Spending Analytics</h2>
          <p>Understand where your money goes.</p>
        </div>

        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          className="analytics-period-select"
        >
          <option value="week">Last 7 Days</option>
          <option value="month">This Month</option>
          <option value="year">This Year</option>
        </select>
      </div>

      <div className="analytics-summary-grid">
        <div className="analytics-card">
          <span>Total Spent</span>
          <h3>{formatCurrency(totalSpent)}</h3>
          <p>{periodLabel[period]}</p>
        </div>

        <div className="analytics-card">
          <span>Total Transactions</span>
          <h3>{periodExpenses.length}</h3>
          <p>Recorded expenses</p>
        </div>

        <div className="analytics-card">
          <span>Categories Used</span>
          <h3>{categories.length}</h3>
          <p>Spending categories</p>
        </div>

        <div className="analytics-card">
          <span>Highest Spending</span>
          <h3>{highestCategory ? highestCategory[0] : 'No data'}</h3>
          <p>
            {highestCategory
              ? formatCurrency(highestCategory[1])
              : 'No expenses yet'}
          </p>
        </div>
      </div>

      {/* ---------- Charts ---------- */}
      <div className="dash-chart-row">
        <div className="dash-panel">
          <h4>{period === 'year' ? 'Monthly Spending' : 'Daily Spending'}</h4>
          <p className="dash-panel-sub">{periodLabel[period]}</p>

          {periodExpenses.length > 0 ? (
            <div className="dash-chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={trendData}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(255,255,255,0.08)"
                  />
                  <XAxis
                    dataKey="label"
                    stroke="#9ca3af"
                    tick={{ fill: '#9ca3af', fontSize: 12 }}
                  />
                  <YAxis
                    stroke="#9ca3af"
                    tick={{ fill: '#9ca3af', fontSize: 12 }}
                    tickFormatter={compact}
                    width={48}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                    formatter={(value) => formatCurrency(value)}
                  />
                  <Bar dataKey="Expenses" fill="#f87171" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="dash-chart-empty">
              No expenses recorded for this period.
            </div>
          )}
        </div>

        <div className="dash-panel">
          <h4>Spending by Category</h4>
          <p className="dash-panel-sub">{periodLabel[period]}</p>

          {pieData.length > 0 ? (
            <>
              <div className="dash-chart-box dash-chart-box-small">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={55}
                      outerRadius={90}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {pieData.map((item, index) => (
                        <Cell
                          key={item.name}
                          fill={COLORS[index % COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={tooltipStyle}
                      itemStyle={{ color: '#fff' }}
                      formatter={(value) => formatCurrency(value)}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="dash-cat-list">
                {pieData.map((item, index) => (
                  <div className="dash-cat-row" key={item.name}>
                    <span>
                      <i style={{ background: COLORS[index % COLORS.length] }} />
                      {item.name}
                    </span>

                    <strong>
                      {totalSpent > 0
                        ? Math.round((item.value / totalSpent) * 100)
                        : 0}
                      %
                    </strong>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="dash-chart-empty">
              No expenses recorded for this period.
            </div>
          )}
        </div>
      </div>

      {/* ---------- Download reports ---------- */}
      <ExpenseReport expenses={expenses} documents={documents} />

      {/* Borrow & Lend and Savings reports (hidden for Expense Tracker accounts) */}
      {showLoanSavings && <BorrowLendReport records={borrowLend} documents={documents} />}
      {showLoanSavings && <SavingsReport goals={savingsGoals} />}

      {/* ---------- Search Spending ---------- */}
      <div className="analytics-search-section">
        <div className="analytics-section-heading">
          <div>
            <h3>Search Spending</h3>
            <p>
              Type a category or a word (e.g. Food, Shopping, Rent) to see
              how much you spent.
            </p>
          </div>
        </div>

        <input
          type="text"
          className="analytics-search"
          placeholder="Search spending (e.g. Food)"
          value={spendSearch}
          onChange={(e) => setSpendSearch(e.target.value)}
        />

        {!searchResults ? (
          <div className="analytics-empty">
            Search above to see weekly, monthly and yearly spending.
          </div>
        ) : searchResults.count === 0 ? (
          <div className="analytics-empty">
            No expenses found for "{spendSearch.trim()}".
          </div>
        ) : (
          <>
            <div className="analytics-summary-grid">
              <div className="analytics-card">
                <span>Last 7 Days</span>
                <h3>{formatCurrency(searchResults.weekTotal)}</h3>
                <p>Weekly spending</p>
              </div>

              <div className="analytics-card">
                <span>This Month</span>
                <h3>{formatCurrency(searchResults.monthTotal)}</h3>
                <p>Monthly spending</p>
              </div>

              <div className="analytics-card">
                <span>This Year</span>
                <h3>{formatCurrency(searchResults.yearTotal)}</h3>
                <p>Yearly spending</p>
              </div>

              <div className="analytics-card">
                <span>All Time</span>
                <h3>{formatCurrency(searchResults.allTotal)}</h3>
                <p>{searchResults.count} matching transactions</p>
              </div>
            </div>

            <h4 className="analytics-search-subheading">
              Matching Transactions ({searchResults.count})
            </h4>

            {searchResults.list.map((expense) => (
              <div className="analytics-transaction-item" key={expense.id}>
                <div>
                  <strong>{expense.description}</strong>
                  <span>
                    {expense.category} • {formatDisplayDate(expense.date)}
                  </span>
                </div>

                <strong>
                  - {formatCurrency(Number(expense.amount || 0))}
                </strong>
              </div>
            ))}
          </>
        )}
      </div>

      {/* ---------- Category Breakdown ---------- */}
      <div className="analytics-category-section">
        <div className="analytics-section-heading">
          <div>
            <h3>Category Breakdown</h3>
            <p>
              See how much you spend in each category ({periodLabel[period]}).
            </p>
          </div>
        </div>

        {categories.length === 0 ? (
          <div className="analytics-empty">
            No expenses recorded for this period.
          </div>
        ) : (
          <div className="analytics-category-list">
            {categories.map(([category, amount]) => {
              const percentage =
                totalSpent > 0 ? (amount / totalSpent) * 100 : 0;

              return (
                <div className="analytics-category-item" key={category}>
                  <div className="analytics-category-info">
                    <strong>{category}</strong>
                    <span>{formatCurrency(amount)}</span>
                  </div>

                  <div className="analytics-progress-track">
                    <div
                      className="analytics-progress-fill"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>

                  <small>{percentage.toFixed(1)}% of total spending</small>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ---------- Transactions in selected period ---------- */}
      <div className="analytics-transactions">
        <h3>Transactions in This Period</h3>
        <p>{periodLabel[period]}</p>

        {periodExpenses.length === 0 ? (
          <div className="analytics-empty">
            No expenses recorded for this period.
          </div>
        ) : (
          [...periodExpenses]
            .sort(
              (a, b) =>
                (parseExpenseDate(b.date)?.getTime() || 0) -
                (parseExpenseDate(a.date)?.getTime() || 0)
            )
            .map((expense) => (
              <div className="analytics-transaction-item" key={expense.id}>
                <div>
                  <strong>{expense.description}</strong>
                  <span>
                    {expense.category} • {formatDisplayDate(expense.date)}
                  </span>
                </div>

                <strong>
                  - {formatCurrency(Number(expense.amount || 0))}
                </strong>
              </div>
            ))
        )}
      </div>
    </div>
  );
}

export default Analytics;