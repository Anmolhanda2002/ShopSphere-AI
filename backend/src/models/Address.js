'use strict';
const mongoose = require('mongoose');

const addressFields = {
  fullName: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, required: true, trim: true, maxlength: 15 },
  line1: { type: String, required: true, trim: true, maxlength: 200 },
  line2: { type: String, trim: true, maxlength: 200 },
  landmark: { type: String, trim: true, maxlength: 100 },
  city: { type: String, required: true, trim: true, maxlength: 80 },
  state: { type: String, required: true, trim: true, maxlength: 80 },
  postalCode: { type: String, required: true, trim: true, match: /^\d{6}$/ },
  country: { type: String, default: 'IN' },
};

const addressSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    label: { type: String, default: 'Home', maxlength: 30 },
    ...addressFields,
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true },
);

/** Snapshot schema embedded in orders so later address edits never change historical orders. */
const addressSnapshotSchema = new mongoose.Schema(addressFields, { _id: false });

module.exports = mongoose.model('Address', addressSchema);
module.exports.addressSnapshotSchema = addressSnapshotSchema;
