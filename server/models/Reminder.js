// server/models/Reminder.js
// One reminder (bill / EMI / subscription) belonging to one user.
// "Deleted" reminders stay in this same collection with a deletedAt time
// (the app keeps them in "Recently deleted" for some days).
// The browser's own id is kept in "clientId"; MongoDB makes its own separate _id.

import mongoose from 'mongoose';

const reminderSchema = new mongoose.Schema(
  {
    // Which user owns this reminder (comes from the login token, never from the browser)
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

    title: { type: String, trim: true, default: '', maxlength: 300 },
    amount: { type: Number, default: 0 },

    // Kept as TEXT on purpose, exactly as the client sends it ('YYYY-MM-DD')
    dueDate: { type: String, trim: true, default: '', maxlength: 30 },

    // 'Bill', 'EMI', 'Subscription', 'Custom'. Text with no enum so nothing gets rejected.
    category: { type: String, trim: true, default: 'Bill', maxlength: 100 },

    // 'once' or a repeat type. Text with no enum.
    repeat: { type: String, trim: true, default: 'once', maxlength: 50 },

    notes: { type: String, trim: true, default: '', maxlength: 1000 },

    done: { type: Boolean, default: false },

    // These time fields are numbers (Date.now()) in the client. Mixed = kept exactly as sent,
    // and null stays null.
    doneAt: { type: mongoose.Schema.Types.Mixed, default: null },
    createdAt: { type: mongoose.Schema.Types.Mixed },
    deletedAt: { type: mongoose.Schema.Types.Mixed, default: null },

    // Date texts ('YYYY-MM-DD') used for repeating reminders and "Undo last"
    lastDone: { type: String, trim: true, default: null, maxlength: 30 },
    prevDueDate: { type: String, trim: true, default: null, maxlength: 30 },
    prevLastDone: { type: String, trim: true, default: null, maxlength: 30 },
  },
  {
    versionKey: false,
    minimize: false,
    strict: false, // extra fields the client may add are saved, not lost
  }
);

// One user cannot have two reminders with the same clientId
reminderSchema.index({ userId: 1, clientId: 1 }, { unique: true });

// Converts a database record back to the exact shape the client uses
reminderSchema.methods.toClientJSON = function toClientJSON() {
  try {
    const obj = this.toObject();
    const { _id, userId, clientId, ...rest } = obj;
    return { id: clientId, ...rest };
  } catch (error) {
    console.error('Reminder toClientJSON failed:', error.message);
    return null;
  }
};

const Reminder = mongoose.models.Reminder || mongoose.model('Reminder', reminderSchema);

export default Reminder;