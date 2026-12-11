'use strict';
const Coupon = require('../models/Coupon');
const Category = require('../models/Category');
const Brand = require('../models/Brand');

/** Demo coupons covering every rule type. Idempotent by code; existing coupons are not modified. */
async function seedCoupons() {
  const [fashion, electronics, nike] = await Promise.all([
    Category.findOne({ slug: 'fashion' }).lean(), Category.findOne({ slug: 'electronics' }).lean(), Brand.findOne({ slug: 'nike' }).lean(),
  ]);
  const day = 86400000;
  const coupons = [
    { code: 'WELCOME10', description: '10% off your first order (max ₹300)', type: 'percentage', value: 10, maxDiscount: 30000, firstOrderOnly: true, perUserLimit: 1 },
    { code: 'FLAT200', description: '₹200 off on orders above ₹1,499', type: 'fixed', value: 20000, minOrderAmount: 149900, perUserLimit: 3 },
    { code: 'FASHION15', description: '15% off fashion (max ₹500)', type: 'percentage', value: 15, maxDiscount: 50000, applicableCategories: fashion ? [fashion._id] : [], perUserLimit: 2 },
    { code: 'GADGET5', description: '5% off electronics (max ₹2,000)', type: 'percentage', value: 5, maxDiscount: 200000, minOrderAmount: 500000, applicableCategories: electronics ? [electronics._id] : [], perUserLimit: 2 },
    { code: 'NIKE12', description: '12% off Nike products', type: 'percentage', value: 12, maxDiscount: 100000, applicableBrands: nike ? [nike._id] : [], perUserLimit: 1 },
    { code: 'LIMITED50', description: '₹50 off — first 100 orders', type: 'fixed', value: 5000, usageLimit: 100, perUserLimit: 1 },
    { code: 'EXPIRED20', description: 'Expired test coupon', type: 'percentage', value: 20, startsAt: new Date(Date.now() - 60 * day), expiresAt: new Date(Date.now() - day), isPublic: false },
  ];
  const r = await Coupon.bulkWrite(coupons.map((c) => ({ updateOne: { filter: { code: c.code }, update: { $setOnInsert: { startsAt: new Date(Date.now() - day), isActive: true, isPublic: true, usedCount: 0, ...c } }, upsert: true } })));
  return { coupons: coupons.length, inserted: r.upsertedCount };
}

module.exports = seedCoupons;
require('./seedUtils').cli('coupons', seedCoupons, module);
