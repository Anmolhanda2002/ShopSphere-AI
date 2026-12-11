/** Public runtime configuration. Never put secrets here — everything is shipped to the browser. */
export const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');
export const API_BASE = `${API_ORIGIN}/api/v1`;

/** Sort keys understood by the backend (constants SORT_OPTIONS). */
export const SORT_OPTIONS = [
  { value: 'popularity', label: 'Popularity' },
  { value: 'newest', label: 'Newest first' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'rating', label: 'Customer rating' },
  { value: 'discount', label: 'Biggest discount' },
  { value: 'bestselling', label: 'Best selling' },
];

export const RATING_OPTIONS = [4, 3, 2];
export const DISCOUNT_OPTIONS = [10, 20, 30, 40, 50];

export const ORDER_STATUS_LABELS = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  processing: 'Processing',
  packed: 'Packed',
  shipped: 'Shipped',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  return_requested: 'Return requested',
  returned: 'Returned',
  refund_initiated: 'Refund initiated',
  refunded: 'Refunded',
  payment_failed: 'Payment failed',
};

export const ORDER_STATUS_TONE = {
  pending: 'amber', confirmed: 'blue', processing: 'blue', packed: 'blue', shipped: 'indigo', out_for_delivery: 'indigo',
  delivered: 'green', cancelled: 'slate', return_requested: 'amber', returned: 'slate', refund_initiated: 'amber', refunded: 'green', payment_failed: 'red',
};

/** Mirrors backend CUSTOMER_CANCELLABLE (the backend re-validates every request). */
export const CUSTOMER_CANCELLABLE = ['pending', 'confirmed', 'processing', 'payment_failed'];

export const RETURN_REASONS = [
  { value: 'damaged', label: 'Item arrived damaged' },
  { value: 'wrong_item', label: 'Wrong item delivered' },
  { value: 'size_issue', label: 'Size or fit issue' },
  { value: 'quality', label: 'Quality not as expected' },
  { value: 'not_as_described', label: 'Not as described' },
  { value: 'changed_mind', label: 'Changed my mind' },
  { value: 'other', label: 'Other' },
];

/** Product-listing URL params that map 1:1 to backend filter params. Arrays are comma-joined. */
export const LIST_FILTER_KEYS = ['q', 'category', 'subcategory', 'brand', 'color', 'size', 'material', 'gender', 'minPrice', 'maxPrice', 'minRating', 'minDiscount', 'inStock', 'sort', 'tag'];
export const ARRAY_FILTER_KEYS = ['brand', 'color', 'size', 'material'];
export const ATTR_PREFIX = 'attr_';
export const PAGE_SIZE = 24;
