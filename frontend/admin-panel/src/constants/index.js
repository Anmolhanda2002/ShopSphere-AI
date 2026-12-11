export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');
export const SOCKET_URL = (import.meta.env.VITE_SOCKET_URL || API_URL).replace(/\/$/, '');

/** Mirrors backend/src/constants ORDER_TRANSITIONS (backend re-validates every transition). */
export const ORDER_TRANSITIONS = {
  pending: ['confirmed', 'cancelled', 'payment_failed'],
  confirmed: ['processing', 'cancelled'],
  processing: ['packed', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['out_for_delivery', 'delivered'],
  out_for_delivery: ['delivered'],
  delivered: ['return_requested'],
  return_requested: ['returned', 'delivered'],
  returned: ['refund_initiated'],
  refund_initiated: ['refunded'],
  payment_failed: ['pending', 'cancelled'],
  cancelled: ['refund_initiated'],
  refunded: [],
};

export const ORDER_STATUSES = Object.keys(ORDER_TRANSITIONS);
export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'partially_refunded', 'cod_pending'];
export const CARRIERS = ['Delhivery', 'BlueDart', 'Ekart', 'DTDC'];
export const AI_PROVIDERS = ['none', 'openai-compatible', 'groq', 'openrouter', 'gemini', 'ollama'];
export const RAG_COLLECTIONS = ['policy', 'faq', 'size_guide', 'warranty', 'article', 'upload_pdf', 'upload_text', 'category', 'brand', 'support_doc'];
export const STAFF_ROLES = ['super_admin', 'admin', 'product_manager', 'order_manager', 'inventory_manager', 'customer_support', 'marketing_manager', 'content_manager', 'analyst'];
export const SECTION_TYPES = ['hero', 'promo_banners', 'featured_categories', 'product_rail', 'seasonal', 'offers', 'brands', 'recently_viewed', 'testimonials', 'newsletter', 'recommended'];
export const FILTER_KEY_PRESETS = ['brand', 'price', 'rating', 'discount', 'availability', 'size', 'color', 'gender', 'material'];

export const STATUS_TONE = {
  pending: 'amber', confirmed: 'blue', processing: 'blue', packed: 'indigo', shipped: 'indigo', out_for_delivery: 'violet', delivered: 'green',
  cancelled: 'red', return_requested: 'amber', returned: 'slate', refund_initiated: 'amber', refunded: 'slate', payment_failed: 'red',
  paid: 'green', failed: 'red', cod_pending: 'amber', partially_refunded: 'amber', active: 'green', inactive: 'slate', draft: 'slate', scheduled: 'blue',
  blocked: 'red', open: 'blue', closed: 'slate', indexed: 'green', processing_doc: 'blue', approved: 'green', rejected: 'red', requested: 'amber',
  ended: 'slate', received: 'blue', in_progress: 'blue', resolved: 'green', initiated: 'amber', processed: 'green', public: 'green', internal: 'violet', low: 'slate', normal: 'blue', high: 'amber', urgent: 'red',
};

/** Navigation with the permission required to see each module (backend enforces the same permissions). */
export const NAV = [
  { to: '/', label: 'Dashboard', icon: 'LayoutDashboard', perm: 'dashboard:read', end: true },
  { to: '/products', label: 'Products', icon: 'Package', perm: 'products:read' },
  { to: '/categories', label: 'Categories', icon: 'FolderTree', perm: 'products:read' },
  { to: '/brands', label: 'Brands', icon: 'BadgeCheck', perm: 'products:read' },
  { to: '/orders', label: 'Orders', icon: 'ShoppingCart', perm: 'orders:read' },
  { to: '/returns', label: 'Returns', icon: 'Undo2', perm: 'orders:read' },
  { to: '/inventory', label: 'Inventory', icon: 'Warehouse', perm: 'inventory:read' },
  { to: '/customers', label: 'Customers', icon: 'Users', perm: 'customers:read' },
  { to: '/coupons', label: 'Coupons', icon: 'Ticket', perm: 'coupons:write' },
  { to: '/promotions', label: 'Promotions', icon: 'Megaphone', perm: 'coupons:write' },
  { to: '/content', label: 'Content', icon: 'LayoutTemplate', perm: 'content:write' },
  { to: '/reviews', label: 'Reviews', icon: 'Star', perm: 'reviews:moderate' },
  { to: '/support', label: 'Support inbox', icon: 'MessagesSquare', perm: 'support:read' },
  { to: '/ai', label: 'AI assistant', icon: 'Bot', perm: 'ai:manage' },
  { to: '/voice', label: 'Voice commands', icon: 'Mic', perm: 'ai:manage' },
  { to: '/knowledge', label: 'Knowledge base', icon: 'BookOpen', perm: 'knowledge:manage' },
  { to: '/staff', label: 'Roles & staff', icon: 'ShieldCheck', perm: 'roles:manage' },
  { to: '/audit-logs', label: 'Audit logs', icon: 'ScrollText', perm: 'audit:read' },
  { to: '/notifications', label: 'Notifications', icon: 'Bell' },
  { to: '/settings', label: 'Settings', icon: 'Settings' },
];
