const mongoose = require("mongoose");

const emergencyContactSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true, match: /^\+?[0-9\s-]{7,15}$/ },
    relation: { type: String, trim: true, maxlength: 40 },
  },
  { _id: true }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, match: /^\+?[0-9\s-]{7,15}$/ },
    passwordHash: { type: String, required: true, select: false },
    isVerified: { type: Boolean, default: false },
    otp: {
      type: new mongoose.Schema(
        {
          hash: String,
          purpose: { type: String, enum: ["verify", "reset"] },
          expiresAt: Date,
          attempts: { type: Number, default: 0 },
        },
        { _id: false }
      ),
      select: false,
    },
    refreshTokens: {
      type: [{ hash: String, expiresAt: Date, _id: false }],
      select: false,
      default: [],
    },
    emergencyContacts: { type: [emergencyContactSchema], validate: [(v) => v.length <= 5, "Max 5 contacts"] },
    settings: {
      notifications: { type: Boolean, default: true },
      units: { type: String, enum: ["metric", "imperial"], default: "metric" },
    },
    pushToken: { type: String, select: false },
    lastLoginAt: Date,
  },
  { timestamps: true }
);

userSchema.set("toJSON", {
  transform: (_d, r) => {
    delete r.passwordHash; delete r.otp; delete r.refreshTokens; delete r.pushToken; delete r.__v;
    return r;
  },
});

module.exports = mongoose.model("User", userSchema);
