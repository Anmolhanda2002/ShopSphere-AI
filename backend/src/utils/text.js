'use strict';
const slugifyLib = require('slugify');

const slugify = (s) => slugifyLib(String(s).replace(/'/g, ''), { lower: true, strict: true, trim: true });
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Closest vocabulary word within an edit-distance budget that scales with word length (typo tolerance). */
function closestWord(word, vocabulary) {
  const w = word.toLowerCase();
  if (w.length < 4) return null;
  const budget = w.length >= 8 ? 2 : 1;
  let best = null;
  let bestDist = Infinity;
  for (const v of vocabulary) {
    if (Math.abs(v.length - w.length) > budget) continue;
    const d = levenshtein(w, v);
    if (d < bestDist && d <= budget) { best = v; bestDist = d; }
  }
  return best;
}

/** Strip HTML tags and control chars from user-provided free text. */
function sanitizeText(s, max = 5000) {
  return String(s ?? '')
    .replace(/<[^>]*>/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, max)
    .trim();
}

module.exports = { slugify, escapeRegex, levenshtein, closestWord, sanitizeText };
