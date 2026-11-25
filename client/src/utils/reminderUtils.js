import { DUE_SOON_DAYS } from './financeUtils';

export const REMINDER_CATEGORIES = ['Bill', 'EMI', 'Subscription', 'Custom'];
export const REMINDER_REPEATS = [
  { value: 'once', label: 'Once' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];
export const TRASH_DAYS = 30;

// Dates are stored as YYYY-MM-DD
export const parseISO = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
};

export const toISO = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;

export const todayISO = () => toISO(new Date());

export const formatDate = (value) => {
  const date = parseISO(value);
  return date
    ? date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '-';
};

const daysFromToday = (date) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((date.getTime() - today.getTime()) / 86400000);
};

// Next due date for a repeating reminder (clamps 31st to month end)
export const nextDueDate = (value, repeat) => {
  const date = parseISO(value);
  if (!date) return value;

  if (repeat === 'weekly') {
    date.setDate(date.getDate() + 7);
    return toISO(date);
  }

  const day = date.getDate();
  const monthsToAdd = repeat === 'yearly' ? 12 : 1;
  const target = new Date(date.getFullYear(), date.getMonth() + monthsToAdd, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();

  target.setDate(Math.min(day, lastDay));
  return toISO(target);
};

// status: completed | overdue | due-soon | upcoming
export const getStatus = (reminder) => {
  if (reminder.done) return { key: 'completed', days: null };

  const due = parseISO(reminder.dueDate);
  if (!due) return { key: 'upcoming', days: null };

  const days = daysFromToday(due);
  if (days < 0) return { key: 'overdue', days };
  if (days <= DUE_SOON_DAYS) return { key: 'due-soon', days };
  return { key: 'upcoming', days };
};

export const whenText = (days) =>
  days === null
    ? ''
    : days < 0
    ? `${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'} overdue`
    : days === 0
    ? 'due today'
    : `due in ${days} ${days === 1 ? 'day' : 'days'}`;

export const activeReminders = (list = []) => list.filter((item) => !item.deletedAt);

// For Dashboard: overdue + due soon reminders, as alert objects
export const reminderAlerts = (list = [], formatCurrency = String) =>
  activeReminders(list)
    .map((item) => ({ item, status: getStatus(item) }))
    .filter(({ status }) => status.key === 'overdue' || status.key === 'due-soon')
    .sort((a, b) => a.status.days - b.status.days)
    .map(({ item, status }) => ({
      days: status.days,
      type: status.key === 'overdue' ? 'danger' : 'warn',
      rank: status.key === 'overdue' ? 0.6 : 4.1,
      text: `${status.key === 'overdue' ? '⛔' : '🔔'} ${item.title}${
        Number(item.amount) > 0 ? ` (${formatCurrency(Number(item.amount))})` : ''
      } is ${whenText(status.days)}`,
    }));