/**
 * Normalises the product shapes returned by different endpoints (catalog list/detail documents and
 * the AI tool "card" shape) into one view model for cards.
 */
export function toCard(p) {
  if (!p) return null;
  const rating = typeof p.rating === 'object' && p.rating !== null ? p.rating : { average: p.rating || 0, count: p.reviewCount || 0 };
  const variants = (p.variants || []).filter((v) => v.isActive !== false);
  const colorSwatches = [];
  const seen = new Set();
  for (const v of variants) {
    if (v.color && !seen.has(v.color)) { seen.add(v.color); colorSwatches.push({ name: v.color, hex: v.colorHex }); }
  }
  return {
    id: String(p._id || p.id),
    name: p.name,
    slug: p.slug,
    brand: p.brandName || (typeof p.brand === 'string' && !/^[a-f0-9]{24}$/.test(p.brand) ? p.brand : p.brand?.name) || '',
    image: p.images?.[0]?.url || p.image,
    imageAlt: p.images?.[0]?.alt || p.name,
    price: p.price,
    compareAtPrice: p.compareAtPrice,
    discountPercent: p.discountPercent || 0,
    rating: rating.average || 0,
    reviewCount: rating.count || 0,
    inStock: p.inStock !== undefined ? p.inStock : (p.totalStock ?? 1) > 0,
    totalStock: p.totalStock,
    colors: colorSwatches.length ? colorSwatches : (p.colors || []).map((c) => ({ name: c })),
    sizes: p.sizes || [],
    variants,
    isNew: Boolean(p.isNewArrival),
    isBestseller: Boolean(p.isBestseller),
    shortDescription: p.shortDescription,
  };
}

/** The single purchasable variant when a product has exactly one in-stock active variant. */
export function soleVariant(card) {
  const active = card.variants || [];
  if (active.length === 1 && active[0].stock > 0) return active[0];
  return null;
}
