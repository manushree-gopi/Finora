import React, { useEffect, useMemo, useRef, useState } from 'react';
import DatePicker from './DatePicker';
import { formatCurrency } from '../utils/financeUtils';
import {
  REMINDER_CATEGORIES,
  REMINDER_REPEATS,
  TRASH_DAYS,
  activeReminders,
  formatDate,
  getStatus,
  nextDueDate,
  todayISO,
  whenText,
} from '../utils/reminderUtils';

const makeEmptyForm = () => ({
  title: '',
  amount: '',
  dueDate: todayISO(),
  category: 'Bill',
  repeat: 'once',
  notes: '',
});

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'completed', label: 'Done' },
];

const STATUS_LABEL = {
  upcoming: 'Upcoming',
  'due-soon': 'Due soon',
  overdue: 'Overdue',
  completed: 'Done',
};

const CATEGORY_ICON = { Bill: '🧾', EMI: '🏦', Subscription: '🔁', Custom: '🔔' };

const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

function Reminders({ reminders = [], setReminders = () => {} }) {
  const [form, setForm] = useState(makeEmptyForm);
  const [editingId, setEditingId] = useState(null);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [showTrash, setShowTrash] = useState(false);
  const [undo, setUndo] = useState(null); // { id, title, before, repeat }
  const undoTimer = useRef(null);

  // Clear the timer when the page closes
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const active = useMemo(() => activeReminders(reminders), [reminders]);

  const trash = useMemo(() => {
    const limit = Date.now() - TRASH_DAYS * 86400000;
    return reminders
      .filter((item) => item.deletedAt && item.deletedAt > limit)
      .sort((a, b) => b.deletedAt - a.deletedAt);
  }, [reminders]);

  const rows = useMemo(
    () => active.map((item) => ({ ...item, status: getStatus(item) })),
    [active]
  );

  const summary = useMemo(() => {
    const open = rows.filter((item) => item.status.key !== 'completed');
    const count = (key) => rows.filter((item) => item.status.key === key).length;
    const amountDue = open
      .filter((item) => item.status.key === 'overdue' || item.status.key === 'due-soon')
      .reduce((sum, item) => sum + Number(item.amount || 0), 0);

    return {
      open: open.length,
      overdue: count('overdue'),
      dueSoon: count('due-soon'),
      amountDue,
    };
  }, [rows]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();

    return rows
      .filter((item) => {
        if (tab === 'upcoming' && !['upcoming', 'due-soon'].includes(item.status.key)) return false;
        if (tab === 'overdue' && item.status.key !== 'overdue') return false;
        if (tab === 'completed' && item.status.key !== 'completed') return false;
        if (!query) return true;
        return `${item.title} ${item.category} ${item.notes || ''}`.toLowerCase().includes(query);
      })
      .sort((a, b) => {
        // Done last, then soonest due first
        if ((a.status.key === 'completed') !== (b.status.key === 'completed')) {
          return a.status.key === 'completed' ? 1 : -1;
        }
        return a.dueDate.localeCompare(b.dueDate);
      });
  }, [rows, tab, search]);

  const updateField = (field) => (event) =>
    setForm((prev) => ({ ...prev, [field]: event.target.value }));

  const resetForm = () => {
    setForm(makeEmptyForm());
    setEditingId(null);
  };

  const handleSubmit = (event) => {
    event.preventDefault();

    const title = form.title.trim();
    const amount = form.amount === '' ? 0 : Number(form.amount);

    if (!title) return setMessage({ type: 'error', text: 'Enter a title for the reminder.' });
    if (!form.dueDate) return setMessage({ type: 'error', text: 'Choose a due date.' });
    if (Number.isNaN(amount) || amount < 0) {
      return setMessage({ type: 'error', text: 'Amount must be zero or more.' });
    }

    const data = {
      title,
      amount,
      dueDate: form.dueDate,
      category: form.category,
      repeat: form.repeat,
      notes: form.notes.trim(),
    };

    if (editingId) {
      setReminders((prev) =>
        prev.map((item) => (item.id === editingId ? { ...item, ...data } : item))
      );
      setMessage({ type: 'success', text: 'Reminder updated.' });
    } else {
      setReminders((prev) => [
        ...prev,
        { id: newId(), done: false, createdAt: Date.now(), ...data },
      ]);
      setMessage({ type: 'success', text: 'Reminder added.' });
    }

    resetForm();
  };

  const startEdit = (item) => {
    setEditingId(item.id);
    setForm({
      title: item.title,
      amount: item.amount ? String(item.amount) : '',
      dueDate: item.dueDate,
      category: item.category,
      repeat: item.repeat,
      notes: item.notes || '',
    });
    setMessage({ type: '', text: '' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // One-time reminders become Done; repeating ones move to the next date.
    const markDone = (item) => {
    // Remember how it was, so Undo can bring it back
    const before = {
      done: Boolean(item.done),
      doneAt: item.doneAt || null,
      dueDate: item.dueDate,
      lastDone: item.lastDone || null,
    };

    setReminders((prev) =>
      prev.map((entry) =>
        entry.id !== item.id
          ? entry
          : entry.repeat === 'once'
          ? { ...entry, done: true, doneAt: Date.now() }
          : {
              ...entry,
              prevDueDate: entry.dueDate,
              prevLastDone: entry.lastDone || null,
              dueDate: nextDueDate(entry.dueDate, entry.repeat),
              lastDone: todayISO(),
            }
      )
    );

    setUndo({ id: item.id, title: item.title, before, repeat: item.repeat });

    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), 12000);
  };

  const undoMarkDone = () => {
    if (!undo) return;

    setReminders((prev) =>
      prev.map((entry) =>
                entry.id === undo.id
          ? { ...entry, ...undo.before, prevDueDate: null, prevLastDone: null }
          : entry
      )
    );

    clearTimeout(undoTimer.current);
    setUndo(null);
  };

  // Brings a repeating reminder back to the date before the last "Mark paid"
  const undoPayment = (item) =>
    setReminders((prev) =>
      prev.map((entry) =>
        entry.id === item.id
          ? {
              ...entry,
              dueDate: entry.prevDueDate,
              lastDone: entry.prevLastDone || null,
              prevDueDate: null,
              prevLastDone: null,
            }
          : entry
      )
    );

  const reopen = (item) =>    setReminders((prev) =>
      prev.map((entry) => (entry.id === item.id ? { ...entry, done: false, doneAt: null } : entry))
    );

  const moveToTrash = (item) => {
    setReminders((prev) =>
      prev.map((entry) => (entry.id === item.id ? { ...entry, deletedAt: Date.now() } : entry))
    );
    if (editingId === item.id) resetForm();
  };

  const restore = (item) =>
    setReminders((prev) =>
      prev.map((entry) => (entry.id === item.id ? { ...entry, deletedAt: null } : entry))
    );

  const deleteForever = (item) => {
    if (!window.confirm(`Delete "${item.title}" permanently?`)) return;
    setReminders((prev) => prev.filter((entry) => entry.id !== item.id));
  };

  return (
    <div className="rem-page">
      <div className="rem-heading">
        <h2>Reminders</h2>
        <p>Never miss a bill, EMI or subscription.</p>
      </div>

      <div className="rem-summary-grid">
        <div className="rem-card" role="group" aria-label="Open reminders">
          <span>Open</span>
          <h3>{summary.open}</h3>
          <p>Not done yet</p>
        </div>
        <div className={`rem-card ${summary.overdue ? 'rem-card-negative' : ''}`} role="group" aria-label="Overdue reminders">
          <span>Overdue</span>
          <h3>{summary.overdue}</h3>
          <p>Past the due date</p>
        </div>
        <div className="rem-card" role="group" aria-label="Due soon reminders">
          <span>Due Soon</span>
          <h3>{summary.dueSoon}</h3>
          <p>Within 7 days</p>
        </div>
        <div className="rem-card" role="group" aria-label="Amount due">
          <span>Amount Due</span>
          <h3>{formatCurrency(summary.amountDue)}</h3>
          <p>Overdue + due soon</p>
        </div>
      </div>

      {undo && (
        <div className="rem-undo" role="status">
          <span>
            {undo.repeat === 'once'
              ? `"${undo.title}" marked as done.`
              : `"${undo.title}" marked as paid. Moved to the next date.`}
          </span>
          <button type="button" onClick={undoMarkDone}>
            Undo
          </button>
        </div>
      )}

      {/* Form */}
      <form className="rem-section" onSubmit={handleSubmit}>
        <h3>{editingId ? 'Edit reminder' : 'Add a reminder'}</h3>
        <p>Set a due date and how often it repeats.</p>

        <div className="rem-form-fields">
          <div className="rem-field rem-field-full">
            <label htmlFor="rem-title">Title</label>
            <input
              id="rem-title"
              type="text"
              placeholder="e.g. Electricity bill"
              value={form.title}
              onChange={updateField('title')}
            />
          </div>

          <div className="rem-field">
            <label htmlFor="rem-amount">Amount (optional)</label>
            <input
              id="rem-amount"
              type="number"
              min="0"
              step="0.01"
              placeholder="0"
              value={form.amount}
              onChange={updateField('amount')}
            />
          </div>

          <div className="rem-field">
            <label>Due date</label>
            <DatePicker
              value={form.dueDate}
              onChange={(value) => setForm((prev) => ({ ...prev, dueDate: value }))}
            />
          </div>

          <div className="rem-field">
            <label htmlFor="rem-category">Category</label>
            <select id="rem-category" value={form.category} onChange={updateField('category')}>
              {REMINDER_CATEGORIES.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </div>

          <div className="rem-field">
            <label htmlFor="rem-repeat">Repeat</label>
            <select id="rem-repeat" value={form.repeat} onChange={updateField('repeat')}>
              {REMINDER_REPEATS.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </div>

          <div className="rem-field rem-field-full">
            <label htmlFor="rem-notes">Notes (optional)</label>
            <input
              id="rem-notes"
              type="text"
              placeholder="Account number, plan name..."
              value={form.notes}
              onChange={updateField('notes')}
            />
          </div>
        </div>

        {message.text && (
          <p className={`rem-feedback ${message.type === 'error' ? 'rem-error' : 'rem-success'}`} role="status">
            {message.text}
          </p>
        )}

        <div className="rem-form-actions">
          <button type="submit" className="rem-submit">
            {editingId ? 'Save changes' : 'Add reminder'}
          </button>
          {editingId && (
            <button type="button" className="rem-secondary" onClick={resetForm}>
              Cancel
            </button>
          )}
        </div>
      </form>

      {/* Filters */}
      <div className="rem-filters">
        <div className="rem-tabs" role="tablist" aria-label="Filter reminders">
          {TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              className={tab === item.key ? 'rem-tab-active' : ''}
              onClick={() => setTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <input
          className="rem-search"
          type="search"
          placeholder="Search reminders"
          aria-label="Search reminders"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      {/* List */}
      {visible.length === 0 ? (
        <div className="rem-empty">
          {rows.length === 0
            ? 'No reminders yet. Add your first bill or EMI above.'
            : 'No reminders match this filter.'}
        </div>
      ) : (
        <div className="rem-list">
          {visible.map((item) => (
            <div className={`rem-item ${item.status.key === 'completed' ? 'rem-item-done' : ''}`} key={item.id}>
              <div className="rem-item-top">
                <div className="rem-item-left">
                  <div className="rem-item-icon" aria-hidden="true">
                    {CATEGORY_ICON[item.category] || '🔔'}
                  </div>
                  <div>
                    <strong>{item.title}</strong>
                    <div className="rem-item-meta">
                      <span>{item.category}</span>
                      <span>•</span>
                      <span>{formatDate(item.dueDate)}</span>
                      {item.repeat !== 'once' && (
                        <span className="rem-repeat">↻ {item.repeat}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="rem-item-right">
                  {Number(item.amount) > 0 && (
                    <span className="rem-amount">{formatCurrency(item.amount)}</span>
                  )}
                  <span className={`rem-status rem-status-${item.status.key}`}>
                    {STATUS_LABEL[item.status.key]}
                  </span>
                </div>
              </div>

              {item.status.key !== 'completed' && (
                <p className="rem-when">{whenText(item.status.days)}</p>
              )}
              {item.notes && <p className="rem-notes">{item.notes}</p>}
              {item.lastDone && item.repeat !== 'once' && (
                <p className="rem-notes">Last marked done on {formatDate(item.lastDone)}</p>
              )}

              <div className="rem-item-actions">
                {item.status.key === 'completed' ? (
                  <button className="rem-action" onClick={() => reopen(item)}>Reopen</button>
                ) : (
                  <button className="rem-action-primary" onClick={() => markDone(item)}>
                    {item.repeat === 'once' ? 'Mark done' : 'Mark paid, next due'}
                  </button>
                )}
                {item.prevDueDate && item.repeat !== 'once' && (
                  <button className="rem-action" onClick={() => undoPayment(item)}>
                    ↩ Undo last
                  </button>
                )}
                <button className="rem-action" onClick={() => startEdit(item)}>Edit</button>
                <button className="rem-action-danger" onClick={() => moveToTrash(item)}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Recently deleted */}
      {trash.length > 0 && (
        <div className="rem-section">
          <button
            type="button"
            className="rem-secondary"
            onClick={() => setShowTrash((prev) => !prev)}
            aria-expanded={showTrash}
          >
            {showTrash ? 'Hide' : 'Show'} recently deleted ({trash.length})
          </button>

          {showTrash && (
            <div className="rem-trash">
              <p className="rem-hint">Deleted reminders are kept for {TRASH_DAYS} days.</p>
              {trash.map((item) => (
                <div className="rem-trash-item" key={item.id}>
                  <div>
                    <strong>{item.title}</strong>
                    <small>Deleted {new Date(item.deletedAt).toLocaleDateString('en-IN')}</small>
                  </div>
                  <div className="rem-trash-actions">
                    <button className="rem-action-primary" onClick={() => restore(item)}>Restore</button>
                    <button className="rem-action-danger" onClick={() => deleteForever(item)}>Delete forever</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default Reminders;