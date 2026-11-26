// server/models/Trash.js
// Recently deleted Borrow/Lend items, kept so they can be restored.
// kind = 'record'    -> a deleted borrow/lend record (borrowLendTrash in the client)
// kind = 'repayment' -> a deleted repayment of a record (borrowLendRepTrash in the client)
// The app removes entries older than 30 days.

import mongoose from 'mongoose';

const TRASH_KINDS = ['record', 'repayment'];

const trashSchema = new mongoose.Schema(
  {
    // Which user owns this trash entry (comes from the login token, never from the browser)
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    // 'record' or 'repayment'
    kind: {
      type: String,
      enum: TRASH_KINDS,
      required: true,
    },

    // The id of the deleted item, kept as the client sent it:
    // kind 'record'    -> record.id
    // kind 'repayment' -> repayment.id
    // Used so the same item is not stored twice.
    itemId: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },

    // kind 'repayment' only: id of the record this payment belonged to
    recordId: { type: mongoose.Schema.Types.Mixed, default: null },

    // The deleted record (kind 'record'), kept exactly as the client sent it
    record: { type: mongoose.Schema.Types.Mixed, default: null },

    // The deleted payment (kind 'repayment'), kept exactly as the client sent it
    repayment: { type: mongoose.Schema.Types.Mixed, default: null },

    // kind 'record' only: [{ docId, repaymentId }] proofs that were linked
    proofLinks: { type: mongoose.Schema.Types.Mixed, default: null },

    // kind 'repayment' only: [docId, ...] proofs that were linked
    proofIds: { type: mongoose.Schema.Types.Mixed, default: null },

    // Number (Date.now()) exactly like the client uses
    deletedAt: { type: Number, required: true },
  },
  {
    versionKey: false,
    minimize: false,
    strict: false, // extra fields the client may add are saved, not lost
  }
);

// Same item cannot be in the trash twice for one user
trashSchema.index({ userId: 1, kind: 1, itemId: 1 }, { unique: true });

// Converts a database entry back to the exact shape the client uses
trashSchema.methods.toClientJSON = function toClientJSON() {
  try {
    const obj = this.toObject();

    if (obj.kind === 'repayment') {
      return {
        recordId: obj.recordId,
        repayment: obj.repayment,
        proofIds: obj.proofIds || [],
        deletedAt: obj.deletedAt,
      };
    }

    return {
      record: obj.record,
      proofLinks: obj.proofLinks || [],
      deletedAt: obj.deletedAt,
    };
  } catch (error) {
    console.error('Trash toClientJSON failed:', error.message);
    return null;
  }
};

const Trash = mongoose.models.Trash || mongoose.model('Trash', trashSchema);

export { TRASH_KINDS };
export default Trash;