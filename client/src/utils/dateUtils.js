// client/src/utils/dateUtils.js
// Shared date helpers so every page reads expense dates the same way.

const pad = (n) => String(n).padStart(2, '0');

// Today's date as YYYY-MM-DD (local time, not UTC)
export const getTodayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// Build a Date only if day/month/year are a real calendar date
const buildDate = (year, month, day) => {
  const parsed = new Date(year, month - 1, day);

  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }

  return parsed;
};

// Reads both date formats stored in the app:
//   1. New records:  YYYY-MM-DD   (e.g. 2026-11-07)
//   2. Old records:  M/D/YYYY     (e.g. 11/7/2026, saved by toLocaleDateString() in en-US)
export const parseExpenseDate = (dateString) => {
  if (!dateString) return null;

  const text = String(dateString).trim();

  const isoMatch = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    return buildDate(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3])
    );
  }

  const parts = text.split(/[/-]/).map(Number);

  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;

  let [first, second, year] = parts;

  if (year < 100) year += 2000;

  // If the first number is above 12 it can only be the day (D/M/YYYY).
  // Otherwise treat it as M/D/YYYY, the format old records were saved in.
  if (first > 12) return buildDate(year, second, first);

  return buildDate(year, first, second);
};

// Friendly display, e.g. "7 Nov 2026"
export const formatDisplayDate = (dateString) => {
  const parsed = parseExpenseDate(dateString);

  if (!parsed) return dateString || '';

  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};