// server/models/User.js
// Shape of a user stored in MongoDB.
// The real password is NEVER stored, only a bcrypt hash (passwordHash).

import mongoose from 'mongoose';

const ACCOUNT_TYPES = ['student', 'working', 'tracker'];

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required.'],
      trim: true,
      maxlength: 100,
    },
    email: {
      type: String,
      required: [true, 'Email is required.'],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 200,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false, // not returned in queries unless asked for
    },
    resetTokenHash: {
      type: String,
      select: false,
    },
    resetTokenExpires: {
      type: Date,
      select: false,
    },
    accountType: {
      type: String,
      enum: ACCOUNT_TYPES,
      default: 'student',
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { versionKey: false }
);

// Safe version of the user to send to the browser (no passwordHash)
userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: String(this._id),
    name: this.name,
    email: this.email,
    accountType: this.accountType,
    createdAt: this.createdAt,
  };
};

const User = mongoose.models.User || mongoose.model('User', userSchema);

export { ACCOUNT_TYPES };
export default User;