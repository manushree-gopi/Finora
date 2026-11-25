// server/models/SavingsGoal.js
// One savings goal belonging to one user.
// The goal's transactions (money added / taken out) are stored INSIDE the goal.
// The browser's own id is kept in "clientId"; MongoDB makes its own separate _id.

import mongoose from 'mongoose';

// One transaction inside a goal.
// _id: false = no extra MongoDB id, the client's own "id" is used.
const transactionSchema = new mongoose.Schema(
  {
    // Client id of the transaction (number or text, kept as sent)
    id: { type: mongoose.Schema.Types.Mixed, required: true },

    // Example: 'deposit' or 'withdraw'. Text with no enum so nothing gets rejected.
    type: { type: String, trim: true, default: '', maxlength: 50 },

    amount: { type: Number, default: 0 },

    // Kept as TEXT on purpose (old records may use another date format)
    date: { type: String, trim: true, default: '', maxlength: 30 },

    note: { type: String, trim: true, default: '', maxlength: 500 },

    // Optional: only when the transaction is linked to an expense
    expenseCategory: { type: String, trim: true, maxlength: 100 },
    expenseId: { type: mongoose.Schema.Types.Mixed },
  },
  {
    _id: false,
    strict: false, // extra fields are saved, not lost
  }
);

const savingsGoalSchema = new mongoose.Schema(
  {
    // Which user owns this goal (comes from the login token, never from the browser)
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    // The id the client app uses. Mixed = kept exactly as sent.
    clientId: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },

    name: { type: String, trim: true, default: '', maxlength: 200 },
    target: { type: Number, default: 0 },

    // Example: '2027-03'. Kept as text, exactly as the client sent it.
    targetMonth: { type: String, trim: true, default: '', maxlength: 30 },

    monthlyPlan: { type: Number, default: 0 },

    transactions: { type: [transactionSchema], default: [] },

    // Kept exactly as the client sends it (number or text)
    createdAt: { type: mongoose.Schema.Types.Mixed },
  },
  {
    versionKey: false,
    minimize: false,
    strict: false, // extra fields the client may add are saved, not lost
  }
);

// One user cannot have two goals with the same clientId
savingsGoalSchema.index({ userId: 1, clientId: 1 }, { unique: true });

// Converts a database record back to the exact shape the client uses
savingsGoalSchema.methods.toClientJSON = function toClientJSON() {
  try {
    const obj = this.toObject();
    const { _id, userId, clientId, ...rest } = obj;
    return { id: clientId, ...rest };
  } catch (error) {
    console.error('SavingsGoal toClientJSON failed:', error.message);
    return null;
  }
};

const SavingsGoal =
  mongoose.models.SavingsGoal || mongoose.model('SavingsGoal', savingsGoalSchema);

export default SavingsGoal;