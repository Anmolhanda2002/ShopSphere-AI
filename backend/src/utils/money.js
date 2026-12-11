'use strict';
/**
 * All money is stored as integer minor units (paise). Never use floats for money math.
 */
const toPaise = (rupees) => Math.round(Number(rupees) * 100);
const toRupees = (paise) => paise / 100;
const formatINR = (paise) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
/** Integer percentage of an integer amount (percent may have up to 2 decimals). Floors to favour the customer-neutral side. */
const percentOf = (amount, percent) => Math.floor((amount * Math.round(percent * 100)) / 10000);
/** Tax included in a tax-inclusive price (Indian MRP convention). rateBp = 1800 for 18%. */
const includedTax = (amount, rateBp) => Math.round((amount * rateBp) / (10000 + rateBp));
const discountPercent = (price, compareAt) => (compareAt && compareAt > price ? Math.round(((compareAt - price) * 100) / compareAt) : 0);
module.exports = { toPaise, toRupees, formatINR, percentOf, includedTax, discountPercent };
