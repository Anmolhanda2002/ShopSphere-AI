'use strict';
const mongoose = require('mongoose');

const permissionSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    module: { type: String, required: true, index: true },
    action: { type: String, required: true },
    description: String,
  },
  { timestamps: true },
);

module.exports = mongoose.model('Permission', permissionSchema);
