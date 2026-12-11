'use strict';
/** CMS seed: static pages (also indexed into the RAG knowledge base), home sections, banners, settings. */

const PAGES = [
  ['about', 'About ShopSphere', `# About ShopSphere

ShopSphere is an online store for fashion, footwear, electronics, home, beauty, sports, books and accessories, serving customers across India.

## What we stand for

We combine a curated catalog of more than a thousand products with an AI shopping assistant and voice shopping so you can find the right product quickly. Every order is packed at our Bengaluru fulfilment centre.`],
  ['shipping-policy', 'Shipping Policy', `# Shipping Policy

## Delivery charges

Standard delivery is free on orders of ₹499 or more after discounts. Orders below ₹499 have a standard delivery fee of ₹49. Express delivery costs ₹99 on every order.

## Delivery time

Standard delivery takes 4 to 7 business days for most PIN codes. Express delivery takes 1 to 3 business days. Deliveries to the North-East, Jammu & Kashmir and island territories may take 2 to 3 extra days.

## Order tracking

You can track every order from My Orders. Once shipped, you will see the courier name and tracking number and receive a notification at each step: confirmed, shipped, out for delivery and delivered.

## Serviceable areas

We deliver to all valid 6-digit Indian PIN codes. Cash on Delivery is available for orders up to ₹50,000.`],
  ['return-policy', 'Return Policy', `# Return Policy

## Return window

Most products can be returned within 7 days of delivery. Furniture can be returned within 10 days. The exact return window is shown on each product page.

## Non-returnable items

For hygiene reasons, opened skincare, haircare, makeup, fragrances, personal care and cleaning products cannot be returned unless they arrive damaged or defective. Innerwear is non-returnable once the seal is removed.

## Eligibility

Items must be unused, with original tags and packaging. Products that are damaged, defective, the wrong item or not as described are always eligible within the return window.

## How to return

Open My Orders, select the delivered order and choose Request Return. Pick the items and a reason such as damaged, wrong item, size issue, quality or changed mind. Our team reviews the request within 48 hours. Once approved, a pickup is scheduled.

## Exchanges

For size issues we recommend returning the item and placing a new order for the correct size so you are not affected by stock changes.`],
  ['refund-policy', 'Refund Policy', `# Refund Policy

## When refunds are issued

Refunds are initiated after a return is approved and the item passes quality check, or immediately when a prepaid order is cancelled before shipping.

## Refund method and timing

Prepaid orders are refunded to the original payment method (UPI, card or netbanking) within 5 to 7 business days after the refund is initiated. Cash on Delivery orders are refunded by bank transfer to the account you provide, within 7 business days.

## Partial refunds

If you return only some items from an order, the refund covers the amount paid for those items after any coupon discount. Shipping charges are refunded only when the full order is returned.

## Refund status

You can see the status of every refund under My Account > Refunds.`],
  ['cancellation-policy', 'Cancellation Policy', `# Cancellation Policy

You can cancel an order from My Orders while it is pending, confirmed or processing. Once an order is packed or shipped it can no longer be cancelled, but you can return it after delivery.

If the order was prepaid, the full amount is refunded automatically to the original payment method. Unpaid online orders are cancelled automatically after 30 minutes and the stock is released.`],
  ['payment-policy', 'Payments', `# Payments

## Accepted payment methods

We accept UPI, credit cards, debit cards, netbanking and wallets through our secure payment partner, plus Cash on Delivery for orders up to ₹50,000.

## Security

ShopSphere never stores your card number or CVV. Payments are processed by a PCI-DSS compliant payment gateway, and an order is confirmed only after the payment is verified by our servers.

## Failed payments

If a payment fails, any amount debited is reversed by your bank automatically within 5 to 7 days. You can retry payment from My Orders within 30 minutes.

## Coupons

Only one coupon can be applied per order. Coupon rules such as minimum order value, maximum discount, first-order-only and expiry are validated at checkout.`],
  ['warranty', 'Warranty Information', `# Warranty Information

Electronics carry the manufacturer warranty listed on the product page — typically 1 year for phones, tablets, audio and wearables, 1 year onsite for laptops, and 2 years for cameras. Kitchen appliances have a 2 year warranty. Furniture and lighting carry a 1 year warranty against manufacturing defects.

To claim warranty, keep your invoice (available in My Orders) and contact our support team with the order number and a description or photo of the issue. Warranty does not cover physical damage, liquid damage or unauthorised repairs.`],
  ['size-guide', 'Size Guide', `# Size Guide

## Men's and women's tops (chest, inches)

XS: 34-36. S: 36-38. M: 38-40. L: 40-42. XL: 42-44. XXL: 44-46. If you are between sizes, choose the larger size for a relaxed fit.

## Jeans and trousers (waist, inches)

Sizes 28 to 38 correspond to your waist measurement in inches.

## Kids

Kids sizes are by age: 2-3Y, 4-5Y, 6-7Y, 8-9Y and 10-11Y.

## Footwear (UK sizes)

Men's footwear is available in UK 6 to 11 and women's in UK 3 to 8. Measure your foot length in the evening; UK 7 is about 25.4 cm and UK 9 is about 27.1 cm. Running shoes may run half a size small, so consider sizing up.`],
  ['faq', 'Frequently Asked Questions', `# Frequently Asked Questions

## Do you offer Cash on Delivery?

Yes. Cash on Delivery is available on orders up to ₹50,000 when enabled at checkout.

## How do I track my order?

Go to My Orders and open the order to see the tracking timeline, courier and tracking number. You can also ask the AI assistant "Where is my order?" when you are signed in.

## Can I change my delivery address after ordering?

Addresses cannot be changed after an order is placed. Cancel the order while it is still processing and place a new one with the correct address.

## What is the difference between cotton and polyester?

Cotton is a natural fibre that is soft, breathable and absorbs sweat, making it ideal for everyday wear and hot weather, but it can shrink and wrinkle. Polyester is a synthetic fibre that is durable, quick-drying, wrinkle-resistant and holds colour well, which is why it is used for activewear; it is less breathable than cotton. Cotton blends combine the comfort of cotton with the durability of polyester.

## How do I care for cotton clothing?

Machine wash cold with similar colours, avoid bleach and tumble dry low or line dry to prevent shrinkage.

## Do you ship internationally?

No, we currently deliver only within India.

## How can I contact support?

Use the Support page to chat with our team, or ask the AI assistant to connect you with a human agent. Support is available 9 AM to 9 PM IST, every day.`],
  ['privacy-policy', 'Privacy Policy', `# Privacy Policy

We collect the information needed to process your orders: name, email, phone number and delivery addresses. Payment details are handled by our payment gateway and are never stored on our servers.

We use your browsing and purchase history to show personalised recommendations only if personalisation is enabled in your account settings; you can turn it off at any time. We do not sell your personal data.

You can request a copy or deletion of your data by contacting support.`],
  ['terms', 'Terms and Conditions', `# Terms and Conditions

By using ShopSphere you agree to these terms. Prices are in Indian Rupees and include GST. We may cancel orders affected by pricing errors or stock unavailability, with a full refund. Product images are illustrative. Use of the AI assistant is subject to fair use; it can make mistakes, so please verify important details on the product page.`],
  ['contact', 'Contact Us', `# Contact Us

Email: support@shopsphere.local
Phone: 1800-123-4567 (toll free, 9 AM to 9 PM IST)
Address: ShopSphere Retail Pvt. Ltd., 42 Residency Road, Bengaluru 560025, Karnataka, India.`],
];

const HOME_SECTIONS = [
  ['hero', 'hero', 'Hero', {}],
  ['featured-categories', 'featured_categories', 'Shop by category', {}],
  ['trending', 'product_rail', 'Trending now', { source: 'trending', limit: 12, viewAllLink: '/products?sort=popularity' }],
  ['promo', 'promo_banners', 'Offers for you', {}],
  ['bestsellers', 'product_rail', 'Best sellers', { source: 'bestseller', limit: 12, viewAllLink: '/products?sort=bestselling' }],
  ['new-arrivals', 'product_rail', 'New arrivals', { source: 'new', limit: 12, viewAllLink: '/products?sort=newest' }],
  ['recommended', 'recommended', 'Recommended for you', {}],
  ['seasonal', 'seasonal', 'The festive edit', { categorySlugs: ['ethnic-wear', 'sarees', 'kurtas', 'jewellery', 'home-decor', 'fragrances'] }],
  ['offers', 'offers', 'Special offers', { limit: 8 }],
  ['brands', 'brands', 'Top brands', {}],
  ['recently-viewed', 'recently_viewed', 'Recently viewed', {}],
  ['testimonials', 'testimonials', 'What our customers say', { items: [
    { name: 'Ananya, Bengaluru', rating: 5, text: 'The voice search is genuinely useful — I said "black kurtas under 1500" and it filtered everything instantly.' },
    { name: 'Rohan, Pune', rating: 5, text: 'Fast delivery and the return pickup was hassle-free.' },
    { name: 'Meera, Kochi', rating: 4, text: 'The AI assistant compared two headphones for me using the actual specs. Very handy.' },
  ] }],
  ['newsletter', 'newsletter', 'Stay in the loop', { subtitle: 'Get new arrivals and exclusive offers in your inbox. No spam.' }],
];

const BANNERS = [
  { title: 'The Big Style Sale', subtitle: 'Up to 60% off on fashion & footwear', ctaLabel: 'Shop now', ctaLink: '/products?category=fashion&minDiscount=30', placement: 'hero', colors: ['#1e1b4b', '#7c3aed', '#f472b6'] },
  { title: 'Gadgets that do more', subtitle: 'New smartphones, laptops and audio', ctaLabel: 'Explore electronics', ctaLink: '/products?category=electronics&sort=newest', placement: 'hero', colors: ['#0c4a6e', '#0891b2', '#67e8f9'] },
  { title: 'Run further', subtitle: 'Running shoes from ₹1,199', ctaLabel: 'Find your pair', ctaLink: '/products?category=running-shoes', placement: 'hero', colors: ['#14532d', '#16a34a', '#bef264'] },
  { title: 'Home makeover', subtitle: 'Decor, lighting & bedding', ctaLabel: 'Shop home', ctaLink: '/products?category=home-and-kitchen', placement: 'promo', colors: ['#7c2d12', '#ea580c', '#fde68a'] },
  { title: 'Glow up', subtitle: 'Skincare & makeup essentials', ctaLabel: 'Shop beauty', ctaLink: '/products?category=beauty-and-personal-care', placement: 'promo', colors: ['#831843', '#db2777', '#fbcfe8'] },
  { title: 'Festive edit', subtitle: 'Ethnic wear, jewellery & gifts', ctaLabel: 'Shop festive', ctaLink: '/products?category=ethnic-wear', placement: 'seasonal', colors: ['#78350f', '#b45309', '#fcd34d'] },
  { title: 'Use WELCOME10', subtitle: '10% off your first order', ctaLabel: 'Start shopping', ctaLink: '/products', placement: 'offer', colors: ['#0f172a', '#334155', '#38bdf8'] },
];

const SETTINGS = {
  announcement: { text: 'Free delivery on orders above ₹499 · Use WELCOME10 for 10% off your first order', link: '/products', enabled: true },
  contact: { email: 'support@shopsphere.local', phone: '1800-123-4567', hours: '9 AM – 9 PM IST, all days', address: '42 Residency Road, Bengaluru 560025' },
  footer: {
    columns: [
      { title: 'Shop', links: [{ label: 'Fashion', href: '/products?category=fashion' }, { label: 'Footwear', href: '/products?category=footwear' }, { label: 'Electronics', href: '/products?category=electronics' }, { label: 'Home & Kitchen', href: '/products?category=home-and-kitchen' }] },
      { title: 'Help', links: [{ label: 'Shipping', href: '/pages/shipping-policy' }, { label: 'Returns', href: '/pages/return-policy' }, { label: 'Refunds', href: '/pages/refund-policy' }, { label: 'FAQ', href: '/pages/faq' }, { label: 'Size guide', href: '/pages/size-guide' }] },
      { title: 'Company', links: [{ label: 'About us', href: '/pages/about' }, { label: 'Contact', href: '/pages/contact' }, { label: 'Privacy', href: '/pages/privacy-policy' }, { label: 'Terms', href: '/pages/terms' }] },
    ],
    copyright: '© ShopSphere Retail Pvt. Ltd.',
  },
  store: { name: 'ShopSphere', tagline: 'Shop smarter with AI', currency: 'INR', codEnabled: true, freeShippingThreshold: 49900 },
};

module.exports = { PAGES, HOME_SECTIONS, BANNERS, SETTINGS };
