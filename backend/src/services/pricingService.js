'use strict';
const { includedTax } = require('../utils/money');
const shipping = require('../integrations/shipping/shippingService');
const couponService = require('./couponService');

const COD_FEE = 0; // paise; configurable point for COD convenience fee

/**
 * Server-side totals. Prices are tax-inclusive (Indian MRP convention), so tax is the GST component
 * contained in each discounted line. All amounts are integer paise.
 */
async function computeTotals(lines, { couponCode, userId, shippingMethod = 'standard', paymentMethod } = {}) {
  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  let coupon = null;
  let discount = 0;
  let allocations = [];
  if (couponCode && lines.length) {
    const doc = await couponService.findByCode(couponCode);
    const r = await couponService.evaluate(doc, { lines, userId });
    coupon = { code: String(couponCode).toUpperCase(), valid: r.valid, message: r.message, discount: r.discount };
    if (r.valid) { discount = r.discount; allocations = r.allocations; }
  }
  const afterDiscount = subtotal - discount;
  const shippingFee = lines.length ? (shipping.calculateFee(shippingMethod, afterDiscount) ?? shipping.calculateFee('standard', afterDiscount)) : 0;
  const codFee = paymentMethod === 'cod' ? COD_FEE : 0;
  const allocBySku = new Map(allocations.map((a) => [a.variantSku, a.amount]));
  let tax = 0;
  const pricedLines = lines.map((l) => {
    const lineTotal = l.unitPrice * l.quantity;
    const discountShare = allocBySku.get(l.variantSku) || 0;
    const taxAmount = includedTax(lineTotal - discountShare, l.taxRateBp ?? 1800);
    tax += taxAmount;
    return { ...l, lineTotal, discountShare, taxAmount };
  });
  const total = afterDiscount + shippingFee + codFee;
  const freeShippingThreshold = shipping.listMethods().find((m) => m.id === 'standard').freeAbove;
  return {
    lines: pricedLines,
    totals: {
      subtotal, discount, shipping: shippingFee, codFee, tax, total, currency: 'INR',
      itemCount: lines.reduce((s, l) => s + l.quantity, 0),
      freeShippingRemaining: shippingMethod === 'standard' && afterDiscount < freeShippingThreshold ? freeShippingThreshold - afterDiscount : 0,
    },
    coupon,
  };
}

module.exports = { computeTotals, COD_FEE };
