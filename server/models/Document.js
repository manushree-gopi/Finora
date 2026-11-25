// server/models/Document.js
// The DETAILS (metadata) of one uploaded document belonging to one user.
// The real file content is NOT stored here, it goes to Backblaze B2 later.
// The browser's own id is kept in "clientId"; MongoDB makes its own separate _id.

import mongoose from 'mongoose';

// Link from a document to an expense or a loan (or null when not linked)
const linkSchema = new mongoose.Schema(
  {
    // 'expense' or 'loan'. Text with no enum so nothing gets rejected.
    type: { type: String, trim: true, default: '', maxlength: 50 },

    // Id of the linked expense (number) or loan (text). Kept exactly as sent.
    id: { type: mongoose.Schema.Types.Mixed },

    // Optional: only when the document is linked to one repayment
    repaymentId: { type: mongoose.Schema.Types.Mixed },
  },
  {
    _id: false,
    strict: false, // extra fields are saved, not lost
  }
);

const documentSchema = new mongoose.Schema(
  {
    // Which user owns this document (comes from the login token, never from the browser)
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    // The id the client app uses (text like newId()). Mixed = kept exactly as sent.
    // This is also the id used for the file in B2 (key: userId/clientId).
    clientId: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },

    title: { type: String, trim: true, default: '', maxlength: 300 },
    category: { type: String, trim: true, default: '', maxlength: 100 },

    // Kept as TEXT on purpose (old records may use another date format)
    date: { type: String, trim: true, default: '', maxlength: 30 },

    amount: { type: Number, default: 0 },
    notes: { type: String, trim: true, default: '', maxlength: 2000 },

    // File details
    fileName: { type: String, trim: true, default: '', maxlength: 300 },
    fileType: { type: String, trim: true, default: '', maxlength: 150 },
    fileSize: { type: Number, default: 0 },

    // Kept exactly as the client sends it (number or text)
    uploadedAt: { type: mongoose.Schema.Types.Mixed },

    // Link to an expense / loan, or null
    link: { type: linkSchema, default: null },

    // Fingerprint of the file (used to find duplicates)
    hash: { type: String, trim: true, default: '', maxlength: 200 },

    // Bill details found in the document
    billNumber: { type: String, trim: true, default: '', maxlength: 100 },
    billDate: { type: String, trim: true, default: '', maxlength: 30 },
    billAmount: { type: Number, default: 0 },
    language: { type: String, trim: true, default: '', maxlength: 50 },
    vendor: { type: String, trim: true, default: '', maxlength: 200 },

    // Text read from the document (can be long)
    extractedText: { type: String, default: '', maxlength: 200000 },

    // If this document is a newer version of another one, that document's id
    versionOf: { type: mongoose.Schema.Types.Mixed, default: null },

    // Set by the server after the file is uploaded to B2.
    // false = only details saved so far, true = file content is in B2.
    fileStored: { type: Boolean, default: false },
  },
  {
    versionKey: false,
    minimize: false,
    strict: false, // extra fields the client may add are saved, not lost
  }
);

// One user cannot have two documents with the same clientId
documentSchema.index({ userId: 1, clientId: 1 }, { unique: true });

// Converts a database record back to the exact shape the client uses
documentSchema.methods.toClientJSON = function toClientJSON() {
  try {
    const obj = this.toObject();
    const { _id, userId, clientId, fileStored, ...rest } = obj;
    return { id: clientId, ...rest };
  } catch (error) {
    console.error('Document toClientJSON failed:', error.message);
    return null;
  }
};

const DocumentModel =
  mongoose.models.Document || mongoose.model('Document', documentSchema);

export default DocumentModel;