// server/models/BorrowLend.js
// One borrowed / lent record belonging to one user.
// The repayments are stored INSIDE the record.
// The browser's own id is kept in "clientId"; MongoDB makes its own separate _id.

import mongoose from 'mongoose';

// One repayment inside a record.
// _id: false = no extra MongoDB id, the client's own "id" is used.
const repaymentSchema = new mongoose.Schema(
  {
    // Client id of the repayment (text like newId(), kept as sent)
    id: { type: mongoose.Schema.Types.Mixed, required: true },

    amount: { type: Number, default: 0 },

    // Kept as TEXT on purpose (old records may use another date format)
    date: { type: String, trim: true, default: '', maxlength: 30 },

    note: { type: String, trim: true, default: '', maxlength: 500 },
  },
  {
    _id: false,
    strict: false, // extra fields are saved, not lost
  }
);

const borrowLendSchema = new mongoose.Schema(
  {
    // Which user owns this record (comes from the login token, never from the browser)
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    // The id the client app uses (text like newId()). Mixed = kept exactly as sent.
    clientId: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },

    // 'borrowed' or 'lent'. Text with no enum so nothing gets rejected.
    type: { type: String, trim: true, default: '', maxlength: 50 },

    person: { type: String, trim: true, default: '', maxlength: 200 },
    amount: { type: Number, default: 0 },

    // Kept as TEXT on purpose (old records may use another date format)
    date: { type: String, trim: true, default: '', maxlength: 30 },
    dueDate: { type: String, trim: true, default: '', maxlength: 30 },

    description: { type: String, trim: true, default: '', maxlength: 500 },

    // Interest details. Text/number with no strict values, because I have not
    // seen the exact values the client uses.
    interestType: { type: String, trim: true, default: '', maxlength: 50 },
    rate: { type: Number, default: 0 },
    ratePeriod: { type: String, trim: true, default: '', maxlength: 50 },

    repayments: { type: [repaymentSchema], default: [] },

    // Kept exactly as the client sends it (number or text)
    createdAt: { type: mongoose.Schema.Types.Mixed },
  },
  {
    versionKey: false,
    minimize: false,
    strict: false, // extra fields the client may add are saved, not lost
  }
);

// One user cannot have two records with the same clientId
borrowLendSchema.index({ userId: 1, clientId: 1 }, { unique: true });

// Converts a database record back to the exact shape the client uses
borrowLendSchema.methods.toClientJSON = function toClientJSON() {
  try {
    const obj = this.toObject();
    const { _id, userId, clientId, ...rest } = obj;
    return { id: clientId, ...rest };
  } catch (error) {
    console.error('BorrowLend toClientJSON failed:', error.message);
    return null;
  }
};

const BorrowLend =
  mongoose.models.BorrowLend || mongoose.model('BorrowLend', borrowLendSchema);

export default BorrowLend;