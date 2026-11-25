// server/models/Expense.js
// One expense belonging to one user.
// The browser's own id is kept in "clientId" (a number like Date.now()).
// MongoDB makes its own separate _id.

import mongoose from 'mongoose';

const expenseSchema = new mongoose.Schema(
  {
    // Which user owns this expense (comes from the login token, never from the browser)
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    // The id the client app uses. Mixed = keeps it as a number or text,
    // exactly like the client sent it (expenses use numbers).
    clientId: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },

    description: { type: String, trim: true, default: '', maxlength: 500 },
    amount: { type: Number, default: 0 },
    category: { type: String, trim: true, default: '', maxlength: 100 },

    // Kept as TEXT on purpose: new records are 'YYYY-MM-DD',
    // but old records can be 'M/D/YYYY'. We must not change them.
    date: { type: String, trim: true, default: '', maxlength: 30 },
  },
  {
    versionKey: false,
    timestamps: true,
    strict: false, // extra fields the client may add are saved, not lost
  }
);

// One user cannot have two expenses with the same clientId
expenseSchema.index({ userId: 1, clientId: 1 }, { unique: true });

// Converts a database record back to the exact shape the client uses
expenseSchema.methods.toClientJSON = function toClientJSON() {
  try {
    const obj = this.toObject();
    const { _id, userId, clientId, createdAt, updatedAt, ...rest } = obj;
    return { id: clientId, ...rest };
  } catch (error) {
    console.error('Expense toClientJSON failed:', error.message);
    return null;
  }
};

const Expense = mongoose.models.Expense || mongoose.model('Expense', expenseSchema);

export default Expense;