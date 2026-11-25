import React, { useMemo } from 'react';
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
import { reminderAlerts } from '../utils/reminderUtils';
import { alertsEnabled } from '../utils/accountTypes';

// Same rules as the Budget and Borrow & Lend pages
const WARNING_AT = 80;
const DUE_SOON_DAYS = 7;

// Cards shown when no `cards` prop is given
const DEFAULT_CARDS = [
  'income',
  'expenses',
  'balance',
  'savings',
  'loans',
  'budgetAlerts',
  'chart',
  'recent',
];

const formatCurrency = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const compact = (value) =>
  new Intl.NumberFormat('en-IN', { notation: 'compact' }).format(Number(value) || 0);

const round2 = (value) => Math.round(value * 100) / 100;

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

const asList = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);

const inMonth = (date, now) =>
  Boolean(date) &&
  date.getMonth() === now.getMonth() &&
  date.getFullYear() === now.getFullYear();

const monthKeyOf = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

const startOfToday = () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
};

const daysBetween = (from, to) =>
  Math.round((to.getTime() - from.getTime()) / 86400000);

// Remaining balance of a loan (principal + simple interest - repaid).
const loanRemaining = (record) => {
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

  const repaid = asList(record.repayments).reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0
  );

  return Math.max(round2(principal + interest - repaid), 0);
};

// Saved amount of a goal = contributions - withdrawals
const goalSaved = (goal) =>
  asList(goal.transactions).reduce(
    (sum, item) =>
      item.type === 'contribution'
        ? sum + Number(item.amount || 0)
        : item.type === 'withdrawal'
        ? sum - Number(item.amount || 0)
        : sum,
    0
  );

// The budget period that contains today (same rule as Budget.jsx)
const getPeriodRange = (periodMonths, startKey) => {
  const now = new Date();
  const match = /^(\d{4})-(\d{2})$/.exec(startKey || '');
  const startYear = match ? Number(match[1]) : now.getFullYear();
  const startMonth = match ? Number(match[2]) - 1 : now.getMonth();

  const startIndex = startYear * 12 + startMonth;
  const nowIndex = now.getFullYear() * 12 + now.getMonth();

  const periodsPassed =
    nowIndex >= startIndex
      ? Math.floor((nowIndex - startIndex) / periodMonths)
      : 0;

  const windowIndex = startIndex + periodsPassed * periodMonths;
  const endIndex = windowIndex + periodMonths;

  return {
    start: new Date(Math.floor(windowIndex / 12), windowIndex % 12, 1).getTime(),
    end: new Date(Math.floor(endIndex / 12), endIndex % 12, 1).getTime(),
  };
};

const budgetStatus = (spent, limit) => {
  if (spent > limit) return 'exceeded';
  if (limit > 0 && (spent / limit) * 100 >= WARNING_AT) return 'warning';
  return 'safe';
};

const dayWord = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

function Dashboard({
  expenses: expensesProp = [],
  incomes: incomesProp = [],
  savingsGoals: goalsProp = [],
  borrowLend: loansProp = [],
  budget = { overall: 0, categories: {} },
  reminders: remindersProp = [],
  onNavigate = () => {},
  cards = DEFAULT_CARDS, // which cards to show for this account type
  accountType = '', // student / working / tracker
}) {
  // Safe arrays: bad data never crashes the page
  const expenses = useMemo(() => asList(expensesProp), [expensesProp]);
  const incomes = useMemo(() => asList(incomesProp), [incomesProp]);
  const savingsGoals = useMemo(() => asList(goalsProp), [goalsProp]);
  const borrowLend = useMemo(() => asList(loansProp), [loansProp]);
  const reminders = useMemo(() => asList(remindersProp), [remindersProp]);

  // View only: data is always loaded, `cards` only decides what is displayed
  const cardList = Array.isArray(cards) ? cards : DEFAULT_CARDS;
  const show = (id) => cardList.includes(id);
  const showIncome = show('income');

  // Expense Tracker accounts never see budget / loan / reminder alerts
  const showAlerts = alertsEnabled(accountType) && show('budgetAlerts');

  const totals = useMemo(() => {
    const now = new Date();

    const income = incomes.reduce(
      (sum, item) =>
        inMonth(parseExpenseDate(item.date), now)
          ? sum + Number(item.amount || 0)
          : sum,
      0
    );

    const spent = expenses.reduce(
      (sum, item) =>
        inMonth(parseExpenseDate(item.date), now)
          ? sum + Number(item.amount || 0)
          : sum,
      0
    );

    const saved = savingsGoals.reduce((sum, goal) => sum + goalSaved(goal), 0);

    let owe = 0;
    let receive = 0;

    borrowLend.forEach((record) => {
      const left = loanRemaining(record);

      if (left <= 0) return;

      if (record.type === 'borrowed') owe += left;
      else receive += left;
    });

    return {
      monthName: now.toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
      }),
      income,
      spent,
      balance: income - spent,
      dailyAverage: spent / Math.max(now.getDate(), 1),
      savingsRate: income > 0 ? Math.round(((income - spent) / income) * 100) : null,
      saved,
      goalCount: savingsGoals.length,
      owe,
      receive,
    };
  }, [expenses, incomes, savingsGoals, borrowLend]);

  // Last 6 months (including this month): income vs expenses
  const monthlyData = useMemo(() => {
    const now = new Date();
    const months = [];

    for (let i = 5; i >= 0; i--) {
      const date = new Date(now.getFullYear(), now.getMonth() - i, 1);

      months.push({
        key: monthKeyOf(date),
        month: date.toLocaleDateString('en-IN', { month: 'short' }),
        Income: 0,
        Expenses: 0,
      });
    }

    const byKey = Object.fromEntries(months.map((item) => [item.key, item]));

    incomes.forEach((item) => {
      const date = parseExpenseDate(item.date);
      const row = date && byKey[monthKeyOf(date)];

      if (row) row.Income += Number(item.amount || 0);
    });

    expenses.forEach((item) => {
      const date = parseExpenseDate(item.date);
      const row = date && byKey[monthKeyOf(date)];

      if (row) row.Expenses += Number(item.amount || 0);
    });

    return months;
  }, [expenses, incomes]);

  const hasMonthlyData = monthlyData.some(
    (item) => (showIncome && item.Income > 0) || item.Expenses > 0
  );

  // This month's expenses by category
  const categoryData = useMemo(() => {
    const now = new Date();
    const map = {};

    expenses.forEach((item) => {
      if (!inMonth(parseExpenseDate(item.date), now)) return;

      const name = item.category || 'Other';

      map[name] = (map[name] || 0) + Number(item.amount || 0);
    });

    return Object.entries(map)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [expenses]);

  const categoryTotal = categoryData.reduce((sum, item) => sum + item.value, 0);
  const topCategory = categoryData[0] || null;

  // ---------- Quick alerts (budget + loans + reminders) ----------
  const alerts = useMemo(() => {
    // Tracker accounts: no alerts at all
    if (!showAlerts) return [];

    const list = [];

    // Budget: spending inside the current budget period
    const overall = Number(budget?.overall || 0);
    const limits = budget?.categories || {};

    if (overall > 0 || Object.keys(limits).length > 0) {
      const range = getPeriodRange(
        Number(budget?.period) || 1,
        budget?.startMonth
      );

      let total = 0;
      const byCategory = {};

      expenses.forEach((item) => {
        const date = parseExpenseDate(item.date);

        if (!date || date.getTime() < range.start || date.getTime() >= range.end) {
          return;
        }

        const amount = Number(item.amount || 0);
        const name = item.category || 'Other';

        total += amount;
        byCategory[name] = (byCategory[name] || 0) + amount;
      });

      if (overall > 0) {
        const status = budgetStatus(total, overall);
        const used = Math.round((total / overall) * 100);

        if (status === 'exceeded') {
          list.push({
            type: 'danger',
            rank: 0,
            text: `⛔ Overall budget exceeded by ${formatCurrency(total - overall)}.`,
          });
        } else if (status === 'warning') {
          list.push({
            type: 'warn',
            rank: 2,
            text:
              used >= 100
                ? '⚠ You have used your entire overall budget.'
                : `⚠ You have used ${used}% of your overall budget.`,
          });
        }
      }

      Object.entries(limits).forEach(([name, limit]) => {
        const limitNumber = Number(limit);
        const spent = byCategory[name] || 0;
        const status = budgetStatus(spent, limitNumber);
        const used = limitNumber > 0 ? Math.round((spent / limitNumber) * 100) : 0;

        if (status === 'exceeded') {
          list.push({
            type: 'danger',
            rank: 1,
            text: `⛔ ${name} budget exceeded by ${formatCurrency(spent - limitNumber)}.`,
          });
        } else if (status === 'warning') {
          list.push({
            type: 'warn',
            rank: 3,
            text:
              used >= 100
                ? `⚠ ${name} budget limit reached.`
                : `⚠ ${name}: ${used}% of the budget used.`,
          });
        }
      });
    }

    // Loans: overdue and due within DUE_SOON_DAYS
    const today = startOfToday();
    const loanAlerts = [];

    borrowLend.forEach((record) => {
      const left = loanRemaining(record);
      const due = parseExpenseDate(record.dueDate);

      if (left <= 0.005 || !due) return;

      const days = daysBetween(today, due);

      if (days > DUE_SOON_DAYS) return;

      const when =
        days < 0
          ? `${dayWord(Math.abs(days))} overdue`
          : days === 0
          ? 'due today'
          : `due in ${dayWord(days)}`;

      const text =
        record.type === 'borrowed'
          ? `You need to repay ${record.person} ${formatCurrency(left)} (${when}, ${formatDisplayDate(record.dueDate)})`
          : `${record.person} should pay you ${formatCurrency(left)} (${when}, ${formatDisplayDate(record.dueDate)})`;

      loanAlerts.push({
        days,
        type: days < 0 ? 'danger' : 'warn',
        rank: days < 0 ? 0.5 : 4,
        text: `${days < 0 ? '⛔ ' : '⏰ '}${text}`,
      });
    });

    loanAlerts.sort((a, b) => a.days - b.days);

    let reminderList = [];

    try {
      reminderList = asList(reminderAlerts(reminders, formatCurrency));
    } catch (error) {
      reminderList = [];
    }

    return [
      ...list.map((item) => ({ ...item, target: 'Budget' })),
      ...loanAlerts.map((item) => ({ ...item, target: 'Borrow & Lend' })),
      ...reminderList.map((item) => ({ ...item, target: 'Reminders' })),
    ].sort((a, b) => (a.rank || 0) - (b.rank || 0));
  }, [budget, expenses, borrowLend, reminders, showAlerts]);

  // ---------- Last 5 transactions (newest first) ----------
  // Expense Tracker accounts see expenses only (income stays saved, just not shown)
  const recent = useMemo(() => {
    const rows = [
      ...expenses.map((item) => ({
        key: `e-${item.id}`,
        kind: 'expense',
        title: item.description || 'Expense',
        sub: item.category || 'Other',
        amount: Number(item.amount || 0),
        date: item.date,
        order: Number(item.id) || 0,
      })),
      ...(showIncome ? incomes : []).map((item) => ({
        key: `i-${item.id}`,
        kind: 'income',
        title: item.source || 'Income',
        sub: item.type || 'Income',
        amount: Number(item.amount || 0),
        date: item.date,
        order: Number(item.id) || 0,
      })),
    ];

    return rows
      .sort(
        (a, b) =>
          (parseExpenseDate(b.date)?.getTime() || 0) -
            (parseExpenseDate(a.date)?.getTime() || 0) || b.order - a.order
      )
      .slice(0, 5);
  }, [expenses, incomes, showIncome]);

  return (
    <div className="dash-page">
      <div className="dash-heading">
        <h2>{totals.monthName}</h2>
        <p>Your money at a glance this month.</p>
      </div>

      <div className="dash-grid">
        {show('income') && (
          <div className="dash-card">
            <span>Income</span>
            <h3>{formatCurrency(totals.income)}</h3>
            <p>This month</p>
          </div>
        )}

        {show('expenses') && (
          <div className="dash-card">
            <span>Expenses</span>
            <h3>{formatCurrency(totals.spent)}</h3>
            <p>This month</p>
          </div>
        )}

        {show('balance') &&
          (showIncome || totals.income > 0 ? (
            <div
              className={`dash-card ${totals.balance < 0 ? 'dash-card-negative' : ''}`}
            >
              <span>Balance</span>
              <h3>{formatCurrency(totals.balance)}</h3>
              <p>Income - expenses this month</p>
            </div>
          ) : (
            // No income recorded: a balance is not possible,
            // so this card shows the daily average spend instead
            <div className="dash-card">
              <span>Daily Average</span>
              <h3>{formatCurrency(totals.dailyAverage)}</h3>
              <p>Average spend per day this month</p>
            </div>
          ))}

        {show('topCategory') && (
          <div className="dash-card">
            <span>Top Category</span>
            <h3>{topCategory ? topCategory.name : 'No data'}</h3>
            <p>
              {topCategory
                ? `${formatCurrency(topCategory.value)} this month`
                : 'No expenses this month'}
            </p>
          </div>
        )}

        {show('savingsRate') && (
          <div className="dash-card">
            <span>Savings Rate</span>
            <h3>{totals.savingsRate === null ? '-' : `${totals.savingsRate}%`}</h3>
            <p>
              {totals.savingsRate === null
                ? 'Add income to see this'
                : 'Of income kept this month'}
            </p>
          </div>
        )}

        {show('savings') && (
          <div className="dash-card">
            <span>Savings</span>
            <h3>{formatCurrency(totals.saved)}</h3>
            <p>
              Across {totals.goalCount} {totals.goalCount === 1 ? 'goal' : 'goals'}
            </p>
          </div>
        )}

        {show('loans') && (
          <>
            <div className="dash-card">
              <span>You Owe</span>
              <h3>{formatCurrency(totals.owe)}</h3>
              <p>Borrowed, still to repay</p>
            </div>

            <div className="dash-card">
              <span>You Will Receive</span>
              <h3>{formatCurrency(totals.receive)}</h3>
              <p>Lent, still to receive</p>
            </div>
          </>
        )}
      </div>

      {/* Quick alerts (never shown for Expense Tracker accounts) */}
      {showAlerts && (
        <div className="dash-panel">
          <h4>Quick Alerts</h4>
          <p className="dash-panel-sub">Budget, loan and bill reminders</p>
          {alerts.length === 0 ? (
            <div className="dash-alert dash-alert-good">
              ✓ All good. No budget or loan alerts right now.
            </div>
          ) : (
            <div className="dash-alerts">
              {alerts.map((item, index) => (
                <button
                  type="button"
                  className={`dash-alert dash-alert-${item.type} dash-alert-link`}
                  key={index}
                  onClick={() => onNavigate(item.target)}
                  title={`Open ${item.target}`}
                >
                  <span>{item.text}</span>
                  <span className="dash-alert-go">{item.target} →</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Charts */}
      {show('chart') && (
        <div className="dash-chart-row">
          <div className="dash-panel">
            <h4>{showIncome ? 'Income vs Expenses' : 'Monthly Expenses'}</h4>
            <p className="dash-panel-sub">Last 6 months</p>

            {hasMonthlyData ? (
              <div className="dash-chart-box">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={monthlyData}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(255,255,255,0.08)"
                    />
                    <XAxis
                      dataKey="month"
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
                    {showIncome && (
                      <Bar dataKey="Income" fill="#34d399" radius={[6, 6, 0, 0]} />
                    )}
                    <Bar dataKey="Expenses" fill="#f87171" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="dash-chart-empty">
                {showIncome
                  ? 'No income or expenses in the last 6 months.'
                  : 'No expenses in the last 6 months.'}
              </div>
            )}

            <div className="dash-legend">
              {showIncome && (
                <span>
                  <i style={{ background: '#34d399' }} /> Income
                </span>
              )}
              <span>
                <i style={{ background: '#f87171' }} /> Expenses
              </span>
            </div>
          </div>

          <div className="dash-panel">
            <h4>Spending by Category</h4>
            <p className="dash-panel-sub">{totals.monthName}</p>

            {categoryData.length > 0 ? (
              <>
                <div className="dash-chart-box dash-chart-box-small">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={categoryData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={55}
                        outerRadius={90}
                        paddingAngle={2}
                        stroke="none"
                      >
                        {categoryData.map((item, index) => (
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
                  {categoryData.map((item, index) => (
                    <div className="dash-cat-row" key={item.name}>
                      <span>
                        <i style={{ background: COLORS[index % COLORS.length] }} />
                        {item.name}
                      </span>

                      <strong>
                        {categoryTotal > 0
                          ? Math.round((item.value / categoryTotal) * 100)
                          : 0}
                        %
                      </strong>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="dash-chart-empty">
                No expenses recorded this month.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Last 5 transactions */}
      {show('recent') && (
        <div className="dash-panel">
          <div className="dash-recent-head">
            <div>
              <h4>Recent Transactions</h4>
              <p className="dash-panel-sub">
                {showIncome ? 'Latest 5 expenses and income' : 'Latest 5 expenses'}
              </p>
            </div>

            <button className="dash-link-btn" onClick={() => onNavigate('Expenses')}>
              View all →
            </button>
          </div>

          {recent.length === 0 ? (
            <div className="dash-chart-empty">
              {showIncome
                ? 'No transactions yet. Add an expense or income to see it here.'
                : 'No transactions yet. Add an expense to see it here.'}
            </div>
          ) : (
            <div className="dash-recent-list">
              {recent.map((item) => (
                <div className="dash-recent-row" key={item.key}>
                  <div>
                    <strong>{item.title}</strong>

                    <small>
                      {item.sub} • {formatDisplayDate(item.date)}
                    </small>
                  </div>

                  <strong
                    className={
                      item.kind === 'income'
                        ? 'dash-amount-in'
                        : 'dash-amount-out'
                    }
                  >
                    {item.kind === 'income' ? '+ ' : '- '}
                    {formatCurrency(item.amount)}
                  </strong>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default Dashboard;