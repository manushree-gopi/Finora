// server/routes/data.js
// Reads (and later writes) the logged-in user's data.
// Every route needs the login token. A user can only see his OWN data,
// because every query uses userId = req.user._id (from the token, never from the browser).
// Every route has try/catch, so a bad request never crashes the server.
// Success answers look like: { ok: true, type, data }

import express from 'express';
import mongoose from 'mongoose';
import { requireAuth } from '../middleware/auth.js';
import Expense from '../models/Expense.js';
import Income from '../models/Income.js';
import Budget from '../models/Budget.js';
import SavingsGoal from '../models/SavingsGoal.js';
import BorrowLend from '../models/BorrowLend.js';
import Reminder from '../models/Reminder.js';
import DocumentModel from '../models/Document.js';
import Trash from '../models/Trash.js';

const router = express.Router();

// Types that are a LIST of items (the type name = the key the client already uses)
const LIST_MODELS = {
  expenses: Expense,
  incomes: Income,
  savingsGoals: SavingsGoal,
  borrowLend: BorrowLend,
  reminders: Reminder,
  documents: DocumentModel,
};

// The two trash lists share one collection, split by "kind"
const TRASH_TYPES = {
  borrowLendTrash: 'record',
  borrowLendRepTrash: 'repayment',
};

// Budget is ONE object per user, not a list
const BUDGET_TYPE = 'budget';

function isKnownType(type) {
  return (
    Object.prototype.hasOwnProperty.call(LIST_MODELS, type) ||
    Object.prototype.hasOwnProperty.call(TRASH_TYPES, type) ||
    type === BUDGET_TYPE
  );
}

// Stops requests from waiting when the database is not ready yet (right after a restart)
function requireDatabase(req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res
      .status(503)
      .json({ error: 'Database is not ready yet. Please try again in a moment.' });
  }

  next();
}

// Rejects type names we do not know
function checkType(req, res, next) {
  const type = String((req.params && req.params.type) || '');

  if (!isKnownType(type)) {
    return res.status(404).json({ error: 'Unknown data type.' });
  }

  next();
}

// Converts database records to the client shape and drops any that failed
function toClientList(records) {
  return records
    .map((record) => record.toClientJSON())
    .filter((item) => item !== null);
}

// GET /api/data/:type   (needs the login token)
// Examples: /api/data/expenses, /api/data/budget, /api/data/borrowLendTrash
router.get('/:type', requireAuth, requireDatabase, checkType, async (req, res) => {
  try {
    const type = String(req.params.type);
    const userId = req.user._id;

    if (type === BUDGET_TYPE) {
      const budget = await Budget.findOne({ userId });
      return res.json({
        ok: true,
        type,
        data: budget ? budget.toClientJSON() : null,
      });
    }

    if (Object.prototype.hasOwnProperty.call(TRASH_TYPES, type)) {
      const entries = await Trash.find({ userId, kind: TRASH_TYPES[type] }).sort({
        deletedAt: -1,
      });
      return res.json({ ok: true, type, data: toClientList(entries) });
    }

    // Normal list: oldest first (the order they were saved)
    const records = await LIST_MODELS[type].find({ userId }).sort({ _id: 1 });
    res.json({ ok: true, type, data: toClientList(records) });
  } catch (error) {
    console.error('Data read failed:', error && error.message);
    res.status(500).json({ error: 'Could not read your data.' });
  }
});

export default router;