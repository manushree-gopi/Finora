import React, { useMemo, useState } from 'react';
import DatePicker, { isFutureDate } from './DatePicker';
import {
  parseExpenseDate,
  formatDisplayDate,
  getTodayISO,
} from '../utils/dateUtils';

const formatCurrency = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value);

const monthKey = (year, monthIndex) =>
  `${year}-${String(monthIndex + 1).padStart(2, '0')}`;

// "2027-03" -> "Mar 2027"
const monthLabelFromKey = (key) => {
  const [year, month] = key.split('-').map(Number);

  return new Date(year, month - 1, 1).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });
};

const newId = () =>
  `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

// ---------- Goal calculations ----------

const sumByType = (transactions, type) =>
  transactions
    .filter((item) => item.type === type)
    .reduce((total, item) => total + Number(item.amount || 0), 0);

// Saved amount = contributions - withdrawals
const getSaved = (goal) => {
  const transactions = goal.transactions || [];

  return (
    sumByType(transactions, 'contribution') -
    sumByType(transactions, 'withdrawal')
  );
};

// Contributions added in the current month
const getMonthContribution = (goal, now) =>
  (goal.transactions || [])
    .filter((item) => {
      const date = parseExpenseDate(item.date);

      return (
        item.type === 'contribution' &&
        date &&
        date.getMonth() === now.getMonth() &&
        date.getFullYear() === now.getFullYear()
      );
    })
    .reduce((total, item) => total + Number(item.amount || 0), 0);

// Friendly suggestions (never creates debt or forces repayment)
const getSuggestions = (goal, now) => {
  const saved = getSaved(goal);
  const remaining = Math.max(Number(goal.target) - saved, 0);
  const plan = Number(goal.monthlyPlan || 0);
  const monthSaved = getMonthContribution(goal, now);
  const list = [];

  if (remaining === 0) {
    return [{ type: 'good', text: '🎉 Goal reached! Congratulations.' }];
  }

  if (goal.targetMonth) {
    const [year, month] = goal.targetMonth.split('-').map(Number);

    // Months left including the current month
    const monthsLeft =
      (year - now.getFullYear()) * 12 + (month - 1 - now.getMonth()) + 1;

    if (monthsLeft < 1) {
      list.push({
        type: 'warn',
        text: `⏰ The target month (${monthLabelFromKey(
          goal.targetMonth
        )}) has passed. Consider moving it to a later month.`,
      });
    } else {
      const needed = Math.ceil(remaining / monthsLeft);
      const planTooLow = plan > 0 && plan < needed;

      list.push({
        type: planTooLow ? 'warn' : 'info',
        text:
          `To reach this goal by ${monthLabelFromKey(goal.targetMonth)}, ` +
          `save about ${formatCurrency(needed)} per month ` +
          `(${monthsLeft} ${monthsLeft === 1 ? 'month' : 'months'} left).` +
          (planTooLow
            ? ` Your plan is ${formatCurrency(plan)}, so consider increasing it.`
            : ''),
      });
    }
  } else if (plan > 0) {
    const monthsNeeded = Math.ceil(remaining / plan);
    const finish = new Date(now.getFullYear(), now.getMonth() + monthsNeeded - 1, 1);

    list.push({
      type: 'info',
      text:
        `At ${formatCurrency(plan)} per month you will reach this goal in ` +
        `about ${monthsNeeded} ${monthsNeeded === 1 ? 'month' : 'months'} ` +
        `(${monthLabelFromKey(monthKey(finish.getFullYear(), finish.getMonth()))}).`,
    });
  }

  if (plan > 0) {
    if (monthSaved < plan) {
      list.push({
        type: 'warn',
        text:
          `So far this month you saved ${formatCurrency(monthSaved)} of ` +
          `${formatCurrency(plan)} planned (${formatCurrency(plan - monthSaved)} to go). ` +
          `If you miss it, there is no penalty. Just consider adding a little ` +
          `extra in the coming months.`,
      });
    } else if (monthSaved > plan) {
      list.push({
        type: 'good',
        text: `Great! You saved ${formatCurrency(
          monthSaved - plan
        )} more than planned this month.`,
      });
    }
  }

  return list;
};

function SavingsGoals({
  goals = [],
  setGoals,
  expenses = [],
  expenseCategories = [],
  onAddExpense,
  onUpdateExpense,
}) {
  const now = new Date();

  // ---------- Goal form states ----------
  const defaultTargetMonth = (() => {
    const date = new Date(now.getFullYear(), now.getMonth() + 6, 1);
    return monthKey(date.getFullYear(), date.getMonth());
  })();

  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [useTargetMonth, setUseTargetMonth] = useState(false);
  const [targetMonth, setTargetMonth] = useState(defaultTargetMonth);
  const [goalPlan, setGoalPlan] = useState('');
  const [goalOpening, setGoalOpening] = useState('');
  const [editGoalId, setEditGoalId] = useState(null);
  const [formError, setFormError] = useState('');
  const [formMessage, setFormMessage] = useState('');

  // ---------- Contribution / withdrawal panel ----------
  const [panel, setPanel] = useState(null); // { goalId, mode }
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(getTodayISO());
  const [txNote, setTxNote] = useState('');
  const [alsoExpense, setAlsoExpense] = useState(false);
  const [expenseCategory, setExpenseCategory] = useState('');
  const [panelError, setPanelError] = useState('');
  const [goalMessage, setGoalMessage] = useState(null); // { goalId, text }

  // ---------- Editing a history entry ----------
  const [editTx, setEditTx] = useState(null); // { goalId, id }
  const [editAmount, setEditAmount] = useState('');
  const [editDate, setEditDate] = useState(getTodayISO());
  const [editNote, setEditNote] = useState('');
  const [editAlsoExpense, setEditAlsoExpense] = useState(false);
  const [editExpenseCategory, setEditExpenseCategory] = useState('');
  const [editError, setEditError] = useState('');

  const isEditing = editGoalId !== null;

  // Target month choices: this month to 5 years ahead
  const targetOptions = useMemo(() => {
    const options = [];
    const base = new Date();

    for (let i = 0; i <= 60; i++) {
      const date = new Date(base.getFullYear(), base.getMonth() + i, 1);
      const key = monthKey(date.getFullYear(), date.getMonth());

      options.push({ value: key, label: monthLabelFromKey(key) });
    }

    // Keep an older saved target month selectable while editing
    if (!options.some((option) => option.value === targetMonth)) {
      options.unshift({
        value: targetMonth,
        label: monthLabelFromKey(targetMonth),
      });
    }

    return options;
  }, [targetMonth]);

  // ---------- Overall summary ----------
  const summary = useMemo(() => {
    const current = new Date();
    let totalTarget = 0;
    let totalSaved = 0;
    let cappedSaved = 0;
    let monthSaved = 0;
    let monthPlanned = 0;

    goals.forEach((goal) => {
      const saved = getSaved(goal);
      const target = Number(goal.target || 0);

      totalTarget += target;
      totalSaved += saved;
      cappedSaved += Math.min(Math.max(saved, 0), target);
      monthSaved += getMonthContribution(goal, current);
      monthPlanned += Number(goal.monthlyPlan || 0);
    });

    return {
      totalTarget,
      totalSaved,
      monthSaved,
      monthPlanned,
      progress: totalTarget > 0 ? (cappedSaved / totalTarget) * 100 : 0,
    };
  }, [goals]);

  // ---------- Goal form ----------
  const resetGoalForm = () => {
    setGoalName('');
    setGoalTarget('');
    setUseTargetMonth(false);
    setTargetMonth(defaultTargetMonth);
    setGoalPlan('');
    setGoalOpening('');
    setEditGoalId(null);
    setFormError('');
  };

  const saveGoal = () => {
    const target = Number(goalTarget);
    const plan = Number(goalPlan || 0);
    const opening = Number(goalOpening || 0);

    setFormMessage('');

    if (!goalName.trim()) {
      setFormError('Please enter a goal name.');
      return;
    }

    if (!target || target <= 0) {
      setFormError('Please enter a target amount greater than 0.');
      return;
    }

    if (Number.isNaN(plan) || plan < 0) {
      setFormError('Monthly plan cannot be negative.');
      return;
    }

    if (Number.isNaN(opening) || opening < 0) {
      setFormError('Already saved amount cannot be negative.');
      return;
    }

    const record = {
      name: goalName.trim(),
      target,
      targetMonth: useTargetMonth ? targetMonth : '',
      monthlyPlan: plan,
    };

    if (isEditing) {
      setGoals((prev) =>
        prev.map((goal) =>
          goal.id === editGoalId ? { ...goal, ...record } : goal
        )
      );
      setFormMessage('Goal updated successfully.');
    } else {
      const transactions =
        opening > 0
          ? [
              {
                id: newId(),
                type: 'contribution',
                amount: opening,
                date: getTodayISO(),
                note: 'Opening balance',
              },
            ]
          : [];

      setGoals((prev) => [
        ...prev,
        { id: Date.now(), ...record, transactions, createdAt: getTodayISO() },
      ]);
      setFormMessage('Goal created successfully.');
    }

    resetGoalForm();
  };

  const startEditGoal = (goal) => {
    setEditGoalId(goal.id);
    setGoalName(goal.name);
    setGoalTarget(String(goal.target));
    setUseTargetMonth(Boolean(goal.targetMonth));
    setTargetMonth(goal.targetMonth || defaultTargetMonth);
    setGoalPlan(goal.monthlyPlan ? String(goal.monthlyPlan) : '');
    setGoalOpening('');
    setFormError('');
    setFormMessage('');

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteGoal = (goal) => {
    const confirmDelete = window.confirm(
      `Delete the goal "${goal.name}"? Its contribution history will also be deleted.`
    );

    if (!confirmDelete) return;

    setGoals((prev) => prev.filter((item) => item.id !== goal.id));

    if (editGoalId === goal.id) resetGoalForm();
    if (panel?.goalId === goal.id) setPanel(null);

    setFormMessage('Goal deleted.');
  };

  // ---------- Contribution / withdrawal ----------
  const openPanel = (goalId, mode) => {
    if (panel?.goalId === goalId && panel.mode === mode) {
      setPanel(null);
      return;
    }

    setPanel({ goalId, mode });
    setEditTx(null);
    setTxAmount('');
    setTxDate(getTodayISO());
    setTxNote('');
    setAlsoExpense(false);
    setExpenseCategory('');
    setPanelError('');
    setGoalMessage(null);
  };

  const addTransaction = (goal) => {
    const type = panel.mode === 'withdraw' ? 'withdrawal' : 'contribution';
    const value = Number(txAmount);
    const saved = getSaved(goal);

    if (!value || value <= 0) {
      setPanelError('Please enter an amount greater than 0.');
      return;
    }

    if (type === 'withdrawal') {
      if (value > saved) {
        setPanelError(
          `You can withdraw at most ${formatCurrency(saved)} (the amount saved).`
        );
        return;
      }

      if (!txNote.trim()) {
        setPanelError('Please enter a reason for the withdrawal.');
        return;
      }
    }

    // Only when the user ticks the box is the withdrawal also an expense
    const recordExpense =
      type === 'withdrawal' && alsoExpense && Boolean(onAddExpense);

    if (recordExpense && !expenseCategory) {
      setPanelError('Please select an expense category.');
      return;
    }

    // The expense and the withdrawal are linked with this id
    const expenseId = Date.now();

    if (
      isFutureDate(txDate) &&
      !window.confirm(
        `The date ${formatDisplayDate(txDate)} is in the future. Do you want to save it anyway?`
      )
    ) {
      return;
    }

    setGoals((prev) =>
      prev.map((item) =>
        item.id === goal.id
          ? {
              ...item,
              transactions: [
                ...(item.transactions || []),
                {
                  id: newId(),
                  type,
                  amount: value,
                  date: txDate,
                  note: txNote.trim(),
                  ...(recordExpense ? { expenseCategory, expenseId } : {}),
                },
              ],
            }
          : item
      )
    );

    if (recordExpense) {
      onAddExpense({
        id: expenseId,
        description: txNote.trim(),
        amount: value,
        category: expenseCategory,
        date: txDate,
      });
    }

    setGoalMessage({
      goalId: goal.id,
      text:
        type === 'withdrawal'
          ? recordExpense
            ? `${formatCurrency(value)} withdrawn and recorded as a ${expenseCategory} expense.`
            : `${formatCurrency(value)} withdrawn. This is not counted as an expense.`
          : `${formatCurrency(value)} added to ${goal.name}.`,
    });

    setPanel(null);
  };

  const deleteTransaction = (goal, transaction) => {
    const remainingTransactions = (goal.transactions || []).filter(
      (item) => item.id !== transaction.id
    );

    const newSaved =
      sumByType(remainingTransactions, 'contribution') -
      sumByType(remainingTransactions, 'withdrawal');

    if (newSaved < 0) {
      setGoalMessage({
        goalId: goal.id,
        text: 'This entry cannot be deleted because the saved amount would become negative. Delete the later withdrawal first.',
      });
      return;
    }

    const confirmText = transaction.expenseCategory
      ? 'Delete this entry from the history? The expense recorded with it will stay in Expenses. Delete it there if you do not need it.'
      : 'Delete this entry from the history?';

    if (!window.confirm(confirmText)) return;

    setGoals((prev) =>
      prev.map((item) =>
        item.id === goal.id
          ? { ...item, transactions: remainingTransactions }
          : item
      )
    );

    setGoalMessage({ goalId: goal.id, text: 'Entry deleted.' });
  };

  // Finds the expense that belongs to a withdrawal.
  // New entries store the expense id. Older entries (made before the link
  // existed) are matched by reason, category and date.
  const resolveExpenseId = (transaction) => {
    if (!onUpdateExpense || transaction.type !== 'withdrawal') return null;

    if (transaction.expenseId) {
      return expenses.some((e) => e.id === transaction.expenseId)
        ? transaction.expenseId
        : null;
    }

    if (!transaction.expenseCategory) return null;

    const timeOf = (value) => parseExpenseDate(value)?.getTime() ?? null;

    let matches = expenses.filter(
      (e) =>
        (e.description || '').trim() === (transaction.note || '').trim() &&
        e.category === transaction.expenseCategory &&
        timeOf(e.date) === timeOf(transaction.date)
    );

    if (matches.length > 1) {
      matches = matches.filter(
        (e) => Number(e.amount) === Number(transaction.amount)
      );
    }

    return matches.length === 1 ? matches[0].id : null;
  };

  // Open the edit form for a history entry
  const startEditTransaction = (goal, transaction) => {
    setEditTx({ goalId: goal.id, id: transaction.id });
    setEditAmount(String(transaction.amount));
    setEditDate(transaction.date || getTodayISO());
    setEditNote(transaction.note || '');
    setEditAlsoExpense(false);
    setEditExpenseCategory(transaction.expenseCategory || '');
    setEditError('');
    setGoalMessage(null);
  };

  const saveTransactionEdit = (goal, transaction) => {
    const value = Number(editAmount);
    const isWithdrawal = transaction.type === 'withdrawal';
    const linkedExpenseId = resolveExpenseId(transaction);
    const isLinked = Boolean(linkedExpenseId);

    // Withdrawal that was never recorded as an expense (user may tick the box now)
    const wantsNewExpense =
      isWithdrawal &&
      !transaction.expenseCategory &&
      editAlsoExpense &&
      Boolean(onAddExpense);

    if (!value || value <= 0) {
      setEditError('Please enter an amount greater than 0.');
      return;
    }

    if (isWithdrawal && !editNote.trim()) {
      setEditError('Please enter a reason for the withdrawal.');
      return;
    }

    // The saved amount must never become negative
    const updated = {
      ...transaction,
      amount: value,
      date: editDate,
      note: editNote.trim(),
    };

    const nextTransactions = (goal.transactions || []).map((item) =>
      item.id === transaction.id ? updated : item
    );

    const newSaved =
      sumByType(nextTransactions, 'contribution') -
      sumByType(nextTransactions, 'withdrawal');

    if (newSaved < 0) {
      setEditError(
        'This change would make the saved amount negative. Please check the amount.'
      );
      return;
    }

    if ((isLinked || wantsNewExpense) && !editExpenseCategory) {
      setEditError('Please select an expense category.');
      return;
    }

    if (
      isFutureDate(editDate) &&
      !window.confirm(
        `The date ${formatDisplayDate(editDate)} is in the future. Do you want to save it anyway?`
      )
    ) {
      return;
    }

    // Keep the linked expense in step with the withdrawal
    if (isLinked && onUpdateExpense) {
      updated.expenseCategory = editExpenseCategory;
      updated.expenseId = linkedExpenseId;

      onUpdateExpense(linkedExpenseId, {
        description: editNote.trim(),
        amount: value,
        category: editExpenseCategory,
        date: editDate,
      });
    }

    if (wantsNewExpense) {
      const expenseId = Date.now();

      updated.expenseCategory = editExpenseCategory;
      updated.expenseId = expenseId;

      onAddExpense({
        id: expenseId,
        description: editNote.trim(),
        amount: value,
        category: editExpenseCategory,
        date: editDate,
      });
    }

    setGoals((prev) =>
      prev.map((item) =>
        item.id === goal.id
          ? {
              ...item,
              transactions: (item.transactions || []).map((entry) =>
                entry.id === transaction.id ? updated : entry
              ),
            }
          : item
      )
    );

    setGoalMessage({
      goalId: goal.id,
      text: isLinked
        ? 'Entry updated. The linked expense was updated too.'
        : wantsNewExpense
        ? `Entry updated and recorded as a ${editExpenseCategory} expense.`
        : 'Entry updated.',
    });

    setEditTx(null);
  };

  // Newest first
  const sortedHistory = (goal) =>
    [...(goal.transactions || [])]
      .map((item, index) => ({ item, index }))
      .sort(
        (a, b) =>
          (parseExpenseDate(b.item.date)?.getTime() || 0) -
            (parseExpenseDate(a.item.date)?.getTime() || 0) ||
          b.index - a.index
      )
      .map((entry) => entry.item);

  return (
    <div className="savings-page">
      <div className="savings-heading">
        <h2>Savings Goals</h2>
        <p>Save for what matters and track your progress.</p>
      </div>

      {/* Summary cards */}
      <div className="savings-summary-grid">
        <div className="savings-card">
          <span>Total Saved</span>
          <h3>{formatCurrency(summary.totalSaved)}</h3>
          <p>
            Across {goals.length} {goals.length === 1 ? 'goal' : 'goals'}
          </p>
        </div>

        <div className="savings-card">
          <span>Total Target</span>
          <h3>{formatCurrency(summary.totalTarget)}</h3>
          <p>All goals together</p>
        </div>

        <div className="savings-card">
          <span>Overall Progress</span>
          <h3>{Math.round(summary.progress)}%</h3>
          <p>Saved vs target</p>
        </div>

        <div className="savings-card">
          <span>Saved This Month</span>
          <h3>{formatCurrency(summary.monthSaved)}</h3>
          <p>
            {summary.monthPlanned > 0
              ? `Planned ${formatCurrency(summary.monthPlanned)}`
              : 'No monthly plan set'}
          </p>
        </div>
      </div>

      {/* Create / edit goal */}
      <div className="savings-section">
        <h3>{isEditing ? 'Update Goal' : 'Create a Goal'}</h3>
        <p>
          {isEditing
            ? 'Change the details of this goal. Your saved amount stays the same.'
            : 'Example: Laptop, Education, Emergency Fund, Travel.'}
        </p>

        <div className="savings-form-fields">
          <div className="savings-field">
            <label>Goal Name</label>

            <input
              type="text"
              placeholder="e.g. Laptop"
              value={goalName}
              onChange={(e) => setGoalName(e.target.value)}
            />
          </div>

          <div className="savings-field">
            <label>Target Amount (₹)</label>

            <input
              type="number"
              min="1"
              placeholder="e.g. 60000"
              value={goalTarget}
              onChange={(e) => setGoalTarget(e.target.value)}
            />
          </div>

          <div className="savings-field">
            <label>Monthly Plan (₹, optional)</label>

            <input
              type="number"
              min="0"
              placeholder="e.g. 5000"
              value={goalPlan}
              onChange={(e) => setGoalPlan(e.target.value)}
            />
          </div>

          {!isEditing && (
            <div className="savings-field">
              <label>Already Saved (₹, optional)</label>

              <input
                type="number"
                min="0"
                placeholder="e.g. 2000"
                value={goalOpening}
                onChange={(e) => setGoalOpening(e.target.value)}
              />
            </div>
          )}

          <div className="savings-field savings-field-full">
            <label className="savings-check">
              <input
                type="checkbox"
                checked={useTargetMonth}
                onChange={(e) => setUseTargetMonth(e.target.checked)}
              />
              Set a target month (optional)
            </label>

            {useTargetMonth && (
              <select
                value={targetMonth}
                onChange={(e) => setTargetMonth(e.target.value)}
              >
                {targetOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {formError && <p className="savings-feedback savings-error">{formError}</p>}
        {formMessage && (
          <p className="savings-feedback savings-success">{formMessage}</p>
        )}

        <div className="savings-form-actions">
          <button className="savings-submit" onClick={saveGoal}>
            {isEditing ? '✓ Update Goal' : '+ Create Goal'}
          </button>

          {isEditing && (
            <button
              className="savings-secondary"
              onClick={() => {
                resetGoalForm();
                setFormMessage('');
              }}
            >
              Cancel Editing
            </button>
          )}
        </div>
      </div>

      {/* Goals list */}
      {goals.length === 0 ? (
        <div className="savings-empty">
          No savings goals yet. Create your first goal above.
        </div>
      ) : (
        <div className="savings-list">
          {goals.map((goal) => {
            const saved = getSaved(goal);
            const target = Number(goal.target || 0);
            const remaining = Math.max(target - saved, 0);
            const percent =
              target > 0 ? Math.min(Math.max((saved / target) * 100, 0), 100) : 0;
            const complete = remaining === 0;
            const plan = Number(goal.monthlyPlan || 0);
            const monthSaved = getMonthContribution(goal, now);
            const suggestions = getSuggestions(goal, now);
            const isPanelOpen = panel?.goalId === goal.id;

            return (
              <div className="savings-goal" key={goal.id}>
                <div className="savings-goal-top">
                  <div>
                    <strong className="savings-goal-name">{goal.name}</strong>

                    <div className="savings-goal-meta">
                      {goal.targetMonth && (
                        <span>🎯 Target: {monthLabelFromKey(goal.targetMonth)}</span>
                      )}
                      {plan > 0 && (
                        <span>📅 Plan: {formatCurrency(plan)} / month</span>
                      )}
                    </div>
                  </div>

                  <span
                    className={`savings-badge ${
                      complete ? 'savings-badge-done' : ''
                    }`}
                  >
                    {complete ? 'Completed' : `${Math.round(percent)}%`}
                  </span>
                </div>

                <div className="savings-numbers">
                  <span>Saved {formatCurrency(saved)}</span>
                  <span>Target {formatCurrency(target)}</span>
                  <span>Remaining {formatCurrency(remaining)}</span>
                </div>

                <div className="savings-track">
                  <div
                    className={`savings-fill ${
                      complete ? 'savings-fill-done' : ''
                    }`}
                    style={{ width: `${percent}%` }}
                  />
                </div>

                {plan > 0 && (
                  <div className="savings-month-row">
                    <span>
                      This month: {formatCurrency(monthSaved)} of{' '}
                      {formatCurrency(plan)} planned
                    </span>

                    <span
                      className={`savings-chip ${
                        monthSaved >= plan ? 'savings-chip-good' : 'savings-chip-warn'
                      }`}
                    >
                      {monthSaved > plan
                        ? `${formatCurrency(monthSaved - plan)} extra`
                        : monthSaved === plan
                        ? 'Plan met'
                        : `${formatCurrency(plan - monthSaved)} to go`}
                    </span>
                  </div>
                )}

                {suggestions.map((item, index) => (
                  <p
                    className={`savings-tip savings-tip-${item.type}`}
                    key={index}
                  >
                    {item.text}
                  </p>
                ))}

                {goalMessage?.goalId === goal.id && (
                  <p className="savings-feedback savings-success">
                    {goalMessage.text}
                  </p>
                )}

                <div className="savings-goal-actions">
                  <button
                    className="savings-action-primary"
                    onClick={() => openPanel(goal.id, 'contribute')}
                  >
                    + Add Money
                  </button>

                  <button
                    className="savings-action"
                    onClick={() => openPanel(goal.id, 'withdraw')}
                  >
                    Withdraw
                  </button>

                  <button
                    className="savings-action"
                    onClick={() => openPanel(goal.id, 'history')}
                  >
                    History ({(goal.transactions || []).length})
                  </button>

                  <button
                    className="savings-action"
                    onClick={() => startEditGoal(goal)}
                  >
                    Edit
                  </button>

                  <button
                    className="savings-action-danger"
                    onClick={() => deleteGoal(goal)}
                  >
                    Delete
                  </button>
                </div>

                {/* Add money / withdraw panel */}
                {isPanelOpen && panel.mode !== 'history' && (
                  <div className="savings-panel">
                    <h4>
                      {panel.mode === 'withdraw'
                        ? 'Emergency Withdrawal'
                        : 'Add Money'}
                    </h4>

                    {panel.mode === 'withdraw' && (
                      <p className="savings-panel-hint">
                        Available to withdraw: {formatCurrency(saved)}. A
                        withdrawal is not counted as an expense unless you
                        tick the box below.
                      </p>
                    )}

                    <div className="savings-form-fields">
                      <div className="savings-field">
                        <label>Amount (₹)</label>

                        <input
                          type="number"
                          min="1"
                          placeholder="Enter amount"
                          value={txAmount}
                          onChange={(e) => setTxAmount(e.target.value)}
                        />
                      </div>

                      <div className="savings-field">
                        <label>Date</label>

                        <DatePicker
                          value={txDate}
                          onChange={setTxDate}
                          warnFuture
                        />
                      </div>

                      <div className="savings-field savings-field-full">
                        <label>
                          {panel.mode === 'withdraw'
                            ? 'Reason'
                            : 'Note (optional)'}
                        </label>

                        <input
                          type="text"
                          placeholder={
                            panel.mode === 'withdraw'
                              ? 'e.g. Medical emergency'
                              : 'e.g. October savings'
                          }
                          value={txNote}
                          onChange={(e) => setTxNote(e.target.value)}
                        />
                      </div>

                      {panel.mode === 'withdraw' && onAddExpense && (
                        <div className="savings-field savings-field-full">
                          <label className="savings-check">
                            <input
                              type="checkbox"
                              checked={alsoExpense}
                              onChange={(e) => setAlsoExpense(e.target.checked)}
                            />
                            I spent this money. Also record it as an expense
                          </label>

                          {alsoExpense && (
                            <select
                              value={expenseCategory}
                              onChange={(e) =>
                                setExpenseCategory(e.target.value)
                              }
                            >
                              <option value="">Select expense category</option>

                              {expenseCategories.map((name) => (
                                <option key={name} value={name}>
                                  {name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      )}
                    </div>

                    {panelError && (
                      <p className="savings-feedback savings-error">
                        {panelError}
                      </p>
                    )}

                    <div className="savings-form-actions">
                      <button
                        className="savings-submit"
                        onClick={() => addTransaction(goal)}
                      >
                        {panel.mode === 'withdraw'
                          ? '✓ Withdraw'
                          : '+ Add Money'}
                      </button>

                      <button
                        className="savings-secondary"
                        onClick={() => setPanel(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* History panel */}
                {isPanelOpen && panel.mode === 'history' && (
                  <div className="savings-panel">
                    <h4>Contribution History</h4>

                    {(goal.transactions || []).length === 0 ? (
                      <div className="savings-empty-small">
                        No entries yet. Use "Add Money" to start saving.
                      </div>
                    ) : (
                      <div className="savings-history">
                        {sortedHistory(goal).map((item) =>
                          editTx?.goalId === goal.id &&
                          editTx.id === item.id ? (
                            <div className="savings-history-editing" key={item.id}>
                              <h5>
                                {item.type === 'withdrawal'
                                  ? 'Edit Withdrawal'
                                  : 'Edit Entry'}
                              </h5>

                              <div className="savings-form-fields">
                                <div className="savings-field">
                                  <label>Amount (₹)</label>

                                  <input
                                    type="number"
                                    min="1"
                                    value={editAmount}
                                    onChange={(e) => setEditAmount(e.target.value)}
                                  />
                                </div>

                                <div className="savings-field">
                                  <label>Date</label>

                                  <DatePicker
                                    value={editDate}
                                    onChange={setEditDate}
                                    warnFuture
                                  />
                                </div>

                                <div className="savings-field savings-field-full">
                                  <label>
                                    {item.type === 'withdrawal'
                                      ? 'Reason'
                                      : 'Note (optional)'}
                                  </label>

                                  <input
                                    type="text"
                                    value={editNote}
                                    onChange={(e) => setEditNote(e.target.value)}
                                  />
                                </div>

                                {resolveExpenseId(item) && (
                                  <div className="savings-field savings-field-full">
                                    <p className="savings-panel-hint">
                                      This withdrawal is linked to an expense.
                                      Your changes will update that expense too.
                                    </p>

                                    <label>Expense Category</label>

                                    <select
                                      value={editExpenseCategory}
                                      onChange={(e) =>
                                        setEditExpenseCategory(e.target.value)
                                      }
                                    >
                                      <option value="">Select expense category</option>

                                      {[
                                        ...new Set([
                                          ...expenseCategories,
                                          item.expenseCategory,
                                        ]),
                                      ]
                                        .filter(Boolean)
                                        .map((name) => (
                                          <option key={name} value={name}>
                                            {name}
                                          </option>
                                        ))}
                                    </select>
                                  </div>
                                )}

                                {item.type === 'withdrawal' &&
                                  !resolveExpenseId(item) &&
                                  item.expenseCategory && (
                                    <div className="savings-field savings-field-full">
                                      <p className="savings-panel-hint">
                                        This withdrawal was recorded as an
                                        expense, but the matching expense could
                                        not be found automatically. To change
                                        it, use the Expenses page.
                                      </p>
                                    </div>
                                  )}

                                {item.type === 'withdrawal' &&
                                  !item.expenseCategory &&
                                  onAddExpense && (
                                    <div className="savings-field savings-field-full">
                                      <label className="savings-check">
                                        <input
                                          type="checkbox"
                                          checked={editAlsoExpense}
                                          onChange={(e) =>
                                            setEditAlsoExpense(e.target.checked)
                                          }
                                        />
                                        I spent this money. Also record it as an
                                        expense
                                      </label>

                                      {editAlsoExpense && (
                                        <select
                                          value={editExpenseCategory}
                                          onChange={(e) =>
                                            setEditExpenseCategory(e.target.value)
                                          }
                                        >
                                          <option value="">
                                            Select expense category
                                          </option>

                                          {expenseCategories.map((name) => (
                                            <option key={name} value={name}>
                                              {name}
                                            </option>
                                          ))}
                                        </select>
                                      )}
                                    </div>
                                  )}
                              </div>

                              {editError && (
                                <p className="savings-feedback savings-error">
                                  {editError}
                                </p>
                              )}

                              <div className="savings-form-actions">
                                <button
                                  className="savings-submit"
                                  onClick={() => saveTransactionEdit(goal, item)}
                                >
                                  ✓ Save Changes
                                </button>

                                <button
                                  className="savings-secondary"
                                  onClick={() => setEditTx(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="savings-history-item" key={item.id}>
                              <div>
                                <span
                                  className={`savings-history-badge ${
                                    item.type === 'withdrawal'
                                      ? 'savings-history-out'
                                      : 'savings-history-in'
                                  }`}
                                >
                                  {item.type === 'withdrawal'
                                    ? 'Withdrawn'
                                    : 'Added'}
                                </span>

                                <small>
                                  {formatDisplayDate(item.date)}
                                  {item.note ? ` • ${item.note}` : ''}
                                  {item.expenseCategory
                                    ? ` • Recorded as ${item.expenseCategory} expense`
                                    : ''}
                                </small>
                              </div>

                              <div className="savings-history-right">
                                <strong
                                  className={
                                    item.type === 'withdrawal'
                                      ? 'savings-amount-out'
                                      : 'savings-amount-in'
                                  }
                                >
                                  {item.type === 'withdrawal' ? '- ' : '+ '}
                                  {formatCurrency(Number(item.amount || 0))}
                                </strong>

                                <button
                                  className="savings-history-edit-btn"
                                  onClick={() => startEditTransaction(goal, item)}
                                >
                                  Edit
                                </button>

                                <button
                                  className="savings-history-delete"
                                  onClick={() => deleteTransaction(goal, item)}
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                          )
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default SavingsGoals;