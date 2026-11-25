// server/models/Income.js
// One income record belonging to one user.
// The browser's own id is kept in "clientId" (a number like Date.now()).
// MongoDB makes its own separate _id.

import mongoose from 'mongoose';

const incomeSchema = new mongoose.Schema(
  {
    // Which user owns this income (comes from the login token, never from the browser)
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    // The id the client app uses (Income uses numbers like Date.now()).
    // Mixed = kept exactly as the client sent it.
    clientId: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },

    // Example: Salary, Pocket Money, or any source the user typed
    source: { type: String, trim: true, default: '', maxlength: 200 },

    // 'Regular' or 'Additional' (kept as text, no enum, so nothing gets rejected)
    type: { type: String, trim: true, default: 'Regular', maxlength: 50 },

    amount: { type: Number, default: 0 },

    // Kept as TEXT on purpose, same as Expense (old records may be 'M/D/YYYY')
    date: { type: String, trim: true, default: '', maxlength: 30 },

    description: { type: String, trim: true, default: '', maxlength: 500 },
  },
  {
    versionKey: false,
    timestamps: true,
    strict: false, // extra fields the client may add are saved, not lost
  }
);

// One user cannot have two incomes with the same clientId
incomeSchema.index({ userId: 1, clientId: 1 }, { unique: true });

// Converts a database record back to the exact shape the client uses
incomeSchema.methods.toClientJSON = function toClientJSON() {
  try {
    const obj = this.toObject();
    const { _id, userId, clientId, createdAt, updatedAt, ...rest } = obj;
    return { id: clientId, ...rest };
  } catch (error) {
    console.error('Income toClientJSON failed:', error.message);
    return null;
  }
};

const Income = mongoose.models.Income || mongoose.model('Income', incomeSchema);

export default Income;