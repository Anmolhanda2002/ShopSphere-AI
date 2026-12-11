'use strict';
const { SHIPPING_METHODS } = require('../../constants');

/**
 * Shipping rates & delivery estimates. Zone-based estimate from the Indian PIN code's first digit
 * (postal region). A carrier API adapter can replace `estimate` without changing callers.
 */
const ZONE_EXTRA_DAYS = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 0, 6: 0, 7: 2, 8: 2, 9: 3 }; // warehouse in Bengaluru (5xx)

function listMethods() {
  return Object.values(SHIPPING_METHODS);
}

function calculateFee(methodId, subtotalAfterDiscount) {
  const m = SHIPPING_METHODS[methodId];
  if (!m) return null;
  if (m.freeAbove !== null && subtotalAfterDiscount >= m.freeAbove) return 0;
  return m.fee;
}

function estimate(methodId, postalCode, from = new Date()) {
  const m = SHIPPING_METHODS[methodId] || SHIPPING_METHODS.standard;
  const extra = /^\d{6}$/.test(postalCode || '') ? (ZONE_EXTRA_DAYS[postalCode[0]] ?? 2) : 2;
  const minDate = new Date(from.getTime() + (m.minDays + extra) * 86400000);
  const maxDate = new Date(from.getTime() + (m.maxDays + extra) * 86400000);
  return { method: m.id, label: m.label, minDays: m.minDays + extra, maxDays: m.maxDays + extra, minDate, maxDate, serviceable: /^[1-9]\d{5}$/.test(postalCode || '') };
}

const CARRIER_TRACKING_URLS = {
  delhivery: 'https://www.delhivery.com/track/package/',
  bluedart: 'https://www.bluedart.com/tracking?awb=',
  ekart: 'https://ekartlogistics.com/shipmenttrack/',
  dtdc: 'https://www.dtdc.in/tracking.asp?awb=',
};
function trackingUrl(carrier, trackingNumber) {
  const base = CARRIER_TRACKING_URLS[String(carrier || '').toLowerCase()];
  return base ? `${base}${encodeURIComponent(trackingNumber)}` : null;
}

module.exports = { listMethods, calculateFee, estimate, trackingUrl, CARRIERS: Object.keys(CARRIER_TRACKING_URLS) };
