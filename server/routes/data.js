// server/routes/data.js
// Reads, saves and deletes the logged-in user's data.
// Every route needs the login token. A user can only touch his OWN data,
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

// Fields the browser is never allowed to set (the server decides these)
const BLOCKED_FIELDS = ['_id', 'id', 'userId', 'clientId', 'fileStored', '__v'];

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

// The client's id can be a number (expenses) or a text (most others)
function isValidId(value) {
  if (typeof value === 'number') return Number.isFinite(value);
  return typeof value === 'string' && value.trim() !== '';
}

// Makes a safe copy of the body: must be a plain object,
// without the blocked fields and without keys starting with "$"
function cleanFields(body, extraBlocked = []) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return null;
  }

  const copy = {};

  Object.keys(body).forEach((key) => {
    if (key.startsWith('$')) return;
    if (BLOCKED_FIELDS.includes(key)) return;
    if (extraBlocked.includes(key)) return;
    copy[key] = body[key];
  });

  return copy;
}

// The id in the web address is always text ("111"). Expenses and incomes use
// number ids, so a numeric-looking text is turned back into a number.
// Returns an array of possible ids to match (the text AND the number).
function idCandidates(rawId) {
  const text = String(rawId || '').trim();

  if (!text || text.length > 200) return [];

  const candidates = [text];

  if (/^-?\d+(\.\d+)?$/.test(text)) {
    const asNumber = Number(text);
    if (Number.isFinite(asNumber)) candidates.push(asNumber);
  }

  return candidates;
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

// POST /api/data/:type   (needs the login token)
// Saves ONE item. If the same item (same id) is already saved, it is updated
// instead of being added twice, so sending it again is always safe.
//   list types:  body = one item, example { id: 123, description: 'Tea', amount: 20 }
//   budget:      body = the budget object { overall, categories, period, startMonth }
//   trash types: body = one trash entry, example { record, proofLinks, deletedAt }
router.post('/:type', requireAuth, requireDatabase, checkType, async (req, res) => {
  try {
    const type = String(req.params.type);
    const userId = req.user._id;
    const body = req.body;

    // ----- Budget: one per user -----
    if (type === BUDGET_TYPE) {
      const fields = cleanFields(body, ['createdAt', 'updatedAt']);

      if (!fields) {
        return res.status(400).json({ error: 'Please send the budget as an object.' });
      }

      const saved = await Budget.findOneAndUpdate(
        { userId },
        { $set: fields },
        { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true }
      );

      return res.json({ ok: true, type, data: saved.toClientJSON() });
    }

    // ----- Trash lists -----
    if (Object.prototype.hasOwnProperty.call(TRASH_TYPES, type)) {
      const kind = TRASH_TYPES[type];
      const fields = cleanFields(body);

      if (!fields) {
        return res.status(400).json({ error: 'Please send one trash entry as an object.' });
      }

      const isRecord = kind === 'record';
      const item = isRecord ? fields.record : fields.repayment;

      if (!item || typeof item !== 'object' || !isValidId(item.id)) {
        return res.status(400).json({
          error: isRecord
            ? 'The deleted record needs an id.'
            : 'The deleted repayment needs an id.',
        });
      }

      const deletedAt = Number(fields.deletedAt) || Date.now();

      const update = isRecord
        ? {
            record: item,
            proofLinks: Array.isArray(fields.proofLinks) ? fields.proofLinks : [],
            deletedAt,
          }
        : {
            recordId: fields.recordId === undefined ? null : fields.recordId,
            repayment: item,
            proofIds: Array.isArray(fields.proofIds) ? fields.proofIds : [],
            deletedAt,
          };

      const saved = await Trash.findOneAndUpdate(
        { userId, kind, itemId: item.id },
        { $set: update },
        { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true }
      );

      return res.json({ ok: true, type, data: saved.toClientJSON() });
    }

    // ----- Normal lists -----
    const Model = LIST_MODELS[type];
    const clientId = body && body.id;

    if (!isValidId(clientId)) {
      return res.status(400).json({ error: 'Every item needs an id.' });
    }

    const extraBlocked = [];

    // Models with automatic timestamps set createdAt / updatedAt themselves
    if (Model.schema.options.timestamps) {
      extraBlocked.push('createdAt', 'updatedAt');
    }

    const fields = cleanFields(body, extraBlocked);

    if (!fields) {
      return res.status(400).json({ error: 'Please send one item as an object.' });
    }

    const saved = await Model.findOneAndUpdate(
      { userId, clientId },
      { $set: fields },
      { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true }
    );

    res.json({ ok: true, type, data: saved.toClientJSON() });
  } catch (error) {
    // 11000 = same item saved at the same moment twice
    if (error && error.code === 11000) {
      return res.status(409).json({ error: 'This item was saved at the same time. Try again.' });
    }

    if (error && error.name === 'ValidationError') {
      return res.status(400).json({ error: 'Some values are not valid.' });
    }

    console.error('Data save failed:', error && error.message);
    res.status(500).json({ error: 'Could not save your data.' });
  }
});

// DELETE /api/data/:type/:id   (needs the login token)
// Deletes exactly ONE item of the logged-in user. There is no "delete everything"
// route, and the budget cannot be deleted. If the id is not found, nothing happens.
//   Examples: DELETE /api/data/expenses/111
//             DELETE /api/data/borrowLendTrash/<record id>
router.delete('/:type/:id', requireAuth, requireDatabase, checkType, async (req, res) => {
  try {
    const type = String(req.params.type);
    const userId = req.user._id;

    if (type === BUDGET_TYPE) {
      return res.status(405).json({ error: 'The budget cannot be deleted.' });
    }

    const ids = idCandidates(req.params.id);

    if (ids.length === 0) {
      return res.status(400).json({ error: 'Please give the id of the item to delete.' });
    }

    let result;

    if (Object.prototype.hasOwnProperty.call(TRASH_TYPES, type)) {
      result = await Trash.deleteOne({
        userId,
        kind: TRASH_TYPES[type],
        itemId: { $in: ids },
      });
    } else {
      result = await LIST_MODELS[type].deleteOne({
        userId,
        clientId: { $in: ids },
      });
    }

    const deleted = (result && result.deletedCount) || 0;

    res.json({ ok: true, type, deleted });
  } catch (error) {
    console.error('Data delete failed:', error && error.message);
    res.status(500).json({ error: 'Could not delete the item.' });
  }
});

export default router;