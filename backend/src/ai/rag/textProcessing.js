'use strict';

/** Extracts text from an uploaded knowledge file. Only PDF and plain text / markdown are accepted. */
async function extractText(buffer, mimeType, originalName = '') {
  if (mimeType === 'application/pdf' || /\.pdf$/i.test(originalName)) {
    if (buffer.subarray(0, 5).toString() !== '%PDF-') throw new Error('File is not a valid PDF');
    const pdfParse = require('pdf-parse/lib/pdf-parse.js');
    const data = await pdfParse(buffer);
    return data.text;
  }
  const text = buffer.toString('utf8');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008]/.test(text.slice(0, 2000))) throw new Error('File does not look like text');
  return text;
}

/**
 * Normalises text and neutralises markup. Retrieved content is later wrapped as untrusted data;
 * here we also strip HTML/script, zero-width characters and collapse whitespace.
 */
function normalizeText(text) {
  return String(text)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[​-‍﻿]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Splits into semantically meaningful chunks: paragraphs/sections are kept together and packed up
 * to ~maxChars, with a small overlap. The nearest markdown heading is prefixed to each chunk so a
 * chunk is self-describing ("Return Policy > Eligibility: ...").
 */
function chunkText(text, { maxChars = 900, overlap = 150, title = '' } = {}) {
  const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const chunks = [];
  let heading = '';
  let current = '';
  const flush = () => {
    const body = current.trim();
    if (body.length > 20) chunks.push(`${[title, heading].filter(Boolean).join(' > ')}${title || heading ? ': ' : ''}${body}`);
    current = body.length > overlap ? body.slice(-overlap).replace(/^\S*\s/, '') : '';
  };
  for (const block of blocks) {
    const h = /^#{1,6}\s+(.+)$/.exec(block.split('\n')[0]);
    if (h) { if (current.trim().length > overlap) flush(); current = ''; heading = h[1].trim(); const rest = block.split('\n').slice(1).join('\n'); if (rest.trim()) current += `${rest}\n\n`; continue; }
    if ((current + block).length > maxChars && current.trim()) flush();
    if (block.length > maxChars) {
      // split very long paragraphs by sentences
      const sentences = block.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [block];
      for (const s of sentences) {
        if ((current + s).length > maxChars && current.trim()) flush();
        current += s;
      }
      current += '\n\n';
    } else {
      current += `${block}\n\n`;
    }
  }
  if (current.trim().length > 20) {
    const body = current.trim();
    const last = chunks[chunks.length - 1];
    if (!last || !last.endsWith(body)) chunks.push(`${[title, heading].filter(Boolean).join(' > ')}${title || heading ? ': ' : ''}${body}`);
  }
  return chunks;
}

module.exports = { extractText, normalizeText, chunkText };
