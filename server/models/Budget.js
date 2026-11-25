// server/models/Budget.js
// The budget of one user. ONE budget per user (not a list).
// Shape the client uses: { overall, categories: {}, period, startMonth }

import mongoose from 'mongoose';

const budgetSchema = new mongoose.Schema(
  {
    // Which user owns this budget (comes from the login token, never from the browser).
    // unique = one user can have only one budget record.
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },

    // Overall budget amount
    overall: { type: Number, default: 0 },

    // Per-category amounts, example: { Food: 3000, Travel: 1000 }
    // Mixed = kept exactly as the client sent it (category names can be anything).
    categories: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    // Example: 'monthly'. Kept as text with no enum so nothing gets rejected.
    period: { type: String, trim: true, default: '', maxlength: 50 },

    // Example: '2026-11'. Kept as text, exactly as the client sent it.
    startMonth: { type: String, trim: true, default: '', maxlength: 30 },
  },
  {
    versionKey: false,
    timestamps: true,
    minimize: false, // an empty categories {} is saved, not removed
    strict: false, // extra fields the client may add are saved, not lost
  }
);

// Converts a database record back to the exact shape the client uses
budgetSchema.methods.toClientJSON = function toClientJSON() {
  try {
    const obj = this.toObject();
    const { _id, userId, createdAt, updatedAt, ...rest } = obj;
    return { ...rest };
  } catch (error) {
    console.error('Budget toClientJSON failed:', error.message);
    return null;
  }
};

const Budget = mongoose.models.Budget || mongoose.model('Budget', budgetSchema);

export default Budget;