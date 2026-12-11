'use strict';
const multer = require('multer');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const DOC_TYPES = ['application/pdf', 'text/plain', 'text/markdown'];
const CSV_TYPES = ['text/csv', 'application/vnd.ms-excel', 'text/plain'];
const AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/m4a', 'audio/x-m4a', 'audio/aac'];
const ATTACHMENT_TYPES = [...IMAGE_TYPES, 'application/pdf'];

/** Magic-number check so a renamed executable cannot pass as an image/PDF. */
function sniff(buffer, mimetype) {
  if (!buffer || buffer.length < 4) return false;
  const hex = buffer.subarray(0, 12).toString('hex');
  if (mimetype === 'image/jpeg') return hex.startsWith('ffd8ff');
  if (mimetype === 'image/png') return hex.startsWith('89504e47');
  if (mimetype === 'image/gif') return hex.startsWith('47494638');
  if (mimetype === 'image/webp') return hex.startsWith('52494646') && buffer.subarray(8, 12).toString() === 'WEBP';
  if (mimetype === 'application/pdf') return buffer.subarray(0, 5).toString() === '%PDF-';
  return true; // text/audio types are validated by consumers
}

function make(allowed, maxMb = env.UPLOAD_MAX_MB, maxFiles = 10) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxMb * 1024 * 1024, files: maxFiles },
    fileFilter: (_req, file, cb) => {
      const okType = allowed.includes(file.mimetype)
        || (allowed === DOC_TYPES && /\.(md|txt)$/i.test(file.originalname))
        || (allowed === CSV_TYPES && /\.csv$/i.test(file.originalname));
      if (!okType) return cb(ApiError.badRequest(`Unsupported file type: ${file.mimetype}`));
      return cb(null, true);
    },
  });
}

/** Post-multer magic-number validation. */
function verifyFileSignatures(req, _res, next) {
  const files = req.files ? (Array.isArray(req.files) ? req.files : Object.values(req.files).flat()) : (req.file ? [req.file] : []);
  for (const f of files) {
    if (!sniff(f.buffer, f.mimetype)) return next(ApiError.badRequest(`File content does not match its type: ${f.originalname}`));
  }
  return next();
}

module.exports = {
  imageUpload: make(IMAGE_TYPES, 5),
  documentUpload: make(DOC_TYPES, 20, 1),
  csvUpload: make(CSV_TYPES, 5, 1),
  audioUpload: make(AUDIO_TYPES, 10, 1),
  attachmentUpload: make(ATTACHMENT_TYPES, 5, 3),
  verifyFileSignatures,
};
