import React from 'react';

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const pad = (n) => String(n).padStart(2, '0');

// True when the date text (YYYY-MM-DD) is after today
export const isFutureDate = (value) => {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value || '');

  if (!match) return false;

  const picked = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  );

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return picked.getTime() > today.getTime();
};

// Number of days in a month (month is 1-12)
const daysInMonth = (year, month) => new Date(year, month, 0).getDate();

// Day / Month / Year dropdowns.
// value      -> date text like "2026-11-07"
// onChange   -> called with the new date text, e.g. "2026-12-25"
// warnFuture -> show a "please recheck" message when the date is in the future
function DatePicker({ value, onChange, warnFuture = false }) {
  const now = new Date();
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value || '');

  const year = match ? Number(match[1]) : now.getFullYear();
  const month = match ? Number(match[2]) : now.getMonth() + 1;
  const day = match ? Number(match[3]) : now.getDate();

  const maxDay = daysInMonth(year, month);
  const safeDay = Math.min(day, maxDay);

  // Years: next year back to 10 years ago (plus the current value if outside)
  const years = [];
  for (let y = now.getFullYear() + 1; y >= now.getFullYear() - 10; y--) {
    years.push(y);
  }
  if (!years.includes(year)) {
    years.push(year);
    years.sort((a, b) => b - a);
  }

  const days = Array.from({ length: maxDay }, (_, i) => i + 1);

  // Build the new date. If the day does not exist in the new month
  // (e.g. 31 Feb), move it to the last day of that month.
  const update = (nextYear, nextMonth, nextDay) => {
    const fixedDay = Math.min(nextDay, daysInMonth(nextYear, nextMonth));
    onChange(`${nextYear}-${pad(nextMonth)}-${pad(fixedDay)}`);
  };

  return (
    <div className="date-picker-wrapper">
      <div className="date-picker">
        <select
          className="date-picker-select"
          aria-label="Day"
          value={safeDay}
          onChange={(e) => update(year, month, Number(e.target.value))}
        >
          {days.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        <select
          className="date-picker-select"
          aria-label="Month"
          value={month}
          onChange={(e) => update(year, Number(e.target.value), safeDay)}
        >
          {MONTHS.map((name, index) => (
            <option key={name} value={index + 1}>
              {name}
            </option>
          ))}
        </select>

        <select
          className="date-picker-select"
          aria-label="Year"
          value={year}
          onChange={(e) => update(Number(e.target.value), month, safeDay)}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>

      {warnFuture && isFutureDate(value) && (
        <p className="date-picker-warning">
          ⚠ This date is in the future. Please recheck.
        </p>
      )}
    </div>
  );
}

export default DatePicker;