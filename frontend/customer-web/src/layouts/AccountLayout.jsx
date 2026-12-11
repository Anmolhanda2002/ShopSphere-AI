import { NavLink, Outlet } from 'react-router-dom';
import { Bell, Heart, LifeBuoy, MapPin, Package, RotateCcw, User } from 'lucide-react';
import { useAuthStore } from '../store/authStore';

const LINKS = [
  ['/account/profile', 'Profile', User],
  ['/account/orders', 'Orders', Package],
  ['/account/returns', 'Returns & refunds', RotateCcw],
  ['/wishlist', 'Wishlist', Heart],
  ['/account/addresses', 'Addresses', MapPin],
  ['/account/notifications', 'Notifications', Bell],
  ['/support', 'Help & support', LifeBuoy],
];

export default function AccountLayout() {
  const user = useAuthStore((s) => s.user);
  return (
    <div className="container-page py-8">
      <div className="mb-6">
        <p className="text-sm text-slate-500">My account</p>
        <h1 className="text-2xl font-bold text-slate-900">Hi, {user?.name?.split(' ')[0] || 'there'}</h1>
      </div>
      <div className="grid gap-8 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Account" className="scrollbar-none -mx-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0">
          {LINKS.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} className={({ isActive }) => `flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}>
              <Icon className="h-4 w-4" aria-hidden="true" />{label}
            </NavLink>
          ))}
        </nav>
        <section className="min-w-0"><Outlet /></section>
      </div>
    </div>
  );
}
