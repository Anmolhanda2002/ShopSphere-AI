import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, ChevronDown, Heart, LogOut, Menu, Mic, Package, Search, ShoppingBag, Sparkles, User, X } from 'lucide-react';
import SearchBar from './SearchBar';
import { useCategories, useSettings } from '../../hooks/useCatalog';
import { useCartCount } from '../../hooks/useCart';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { useAuthActions } from '../../hooks/useAuthActions';
import { accountApi } from '../../services/api';

export function Logo({ name = 'ShopSphere' }) {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2" aria-label={`${name} home`}>
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600" aria-hidden="true">
        <span className="h-4 w-4 rounded-full border-[3px] border-white" />
      </span>
      <span className="text-lg font-extrabold tracking-tight text-slate-900">{name}<span className="text-accent-500"> AI</span></span>
    </Link>
  );
}

function AnnouncementBar() {
  const { data } = useSettings();
  const a = data?.announcement;
  if (!a?.enabled || !a.text) return null;
  return (
    <div className="bg-slate-900 px-4 py-2 text-center text-xs font-medium text-white">
      {a.link ? <Link to={a.link} className="hover:underline">{a.text}</Link> : a.text}
    </div>
  );
}

function CategoryNav() {
  const { data: tree } = useCategories();
  const [openSlug, setOpenSlug] = useState(null);
  if (!tree?.length) return <div className="h-11 border-t border-slate-100" />;
  return (
    <nav className="hidden border-t border-slate-100 lg:block" aria-label="Product categories" onMouseLeave={() => setOpenSlug(null)}>
      <ul className="container-page flex items-center gap-1">
        {tree.map((c) => (
          <li key={c._id} className="relative" onMouseEnter={() => setOpenSlug(c.slug)}>
            <div className="flex items-center">
              <NavLink to={`/products?category=${c.slug}`} className="block px-3 py-3 text-sm font-medium text-slate-700 hover:text-brand-700">{c.name}</NavLink>
              {c.children?.length > 0 && (
                <button type="button" className="-ml-2 p-1 text-slate-400 hover:text-slate-700" aria-expanded={openSlug === c.slug} aria-label={`Show ${c.name} subcategories`} onClick={() => setOpenSlug(openSlug === c.slug ? null : c.slug)}>
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {openSlug === c.slug && c.children?.length > 0 && (
              <div className="absolute left-0 top-full z-40 w-[34rem] rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
                <div className="grid grid-cols-3 gap-x-6 gap-y-4">
                  {c.children.map((s) => (
                    <div key={s._id}>
                      <Link to={`/products?category=${s.slug}`} onClick={() => setOpenSlug(null)} className="text-sm font-semibold text-slate-900 hover:text-brand-700">{s.name}</Link>
                      {s.children?.length > 0 && (
                        <ul className="mt-1.5 space-y-1">
                          {s.children.slice(0, 8).map((g) => (
                            <li key={g._id}><Link to={`/products?category=${g.slug}`} onClick={() => setOpenSlug(null)} className="text-sm text-slate-600 hover:text-brand-700">{g.name}</Link></li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
                <Link to={`/products?category=${c.slug}`} onClick={() => setOpenSlug(null)} className="mt-4 inline-block text-sm font-semibold text-brand-600 hover:underline">Shop all {c.name}</Link>
              </div>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

function AccountMenu() {
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  const { logout } = useAuthActions();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { data: notif } = useQuery({ queryKey: ['account', 'notifications', 'count'], queryFn: () => accountApi.notifications({ limit: 1 }), enabled: status === 'authenticated', refetchInterval: 60_000 });
  const unread = notif?.meta?.unreadCount || 0;

  if (status !== 'authenticated') {
    return (
      <Link to="/login" className="flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100" aria-label="Sign in">
        <User className="h-5 w-5" aria-hidden="true" /><span className="hidden xl:inline">Sign in</span>
      </Link>
    );
  }
  const close = () => setOpen(false);
  return (
    <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) close(); }}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className="relative flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
        <User className="h-5 w-5" aria-hidden="true" /><span className="hidden max-w-[7rem] truncate xl:inline">{user?.name?.split(' ')[0]}</span>
        {unread > 0 && <span className="absolute right-0.5 top-1 h-2 w-2 rounded-full bg-accent-500" aria-label={`${unread} unread notifications`} />}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-slate-200 bg-white py-2 shadow-xl">
          <p className="truncate px-4 pb-2 text-xs text-slate-500">{user?.email}</p>
          {[
            ['/account/profile', 'My profile', User],
            ['/account/orders', 'My orders', Package],
            ['/wishlist', 'Wishlist', Heart],
            ['/account/notifications', `Notifications${unread ? ` (${unread})` : ''}`, Bell],
          ].map(([to, label, Icon]) => (
            <Link key={to} to={to} role="menuitem" onClick={close} className="flex items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"><Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />{label}</Link>
          ))}
          <button type="button" role="menuitem" onClick={async () => { close(); await logout(); navigate('/'); }} className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50">
            <LogOut className="h-4 w-4 text-slate-400" aria-hidden="true" />Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function MobileMenu() {
  const open = useUiStore((s) => s.mobileMenuOpen);
  const setOpen = useUiStore((s) => s.setMobileMenuOpen);
  const { data: tree } = useCategories();
  const [expanded, setExpanded] = useState(null);
  if (!open) return null;
  const close = () => setOpen(false);
  return (
    <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="absolute inset-0 bg-slate-900/40" onClick={close} />
      <div className="absolute inset-y-0 left-0 flex w-[85%] max-w-sm flex-col overflow-y-auto bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 p-4">
          <Logo />
          <button type="button" onClick={close} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close menu"><X className="h-5 w-5" /></button>
        </div>
        <nav className="flex-1 p-2" aria-label="Mobile navigation">
          {(tree || []).map((c) => (
            <div key={c._id} className="border-b border-slate-100">
              <div className="flex items-center">
                <Link to={`/products?category=${c.slug}`} onClick={close} className="flex-1 px-3 py-3 font-medium text-slate-800">{c.name}</Link>
                {c.children?.length > 0 && (
                  <button type="button" className="p-3 text-slate-500" aria-expanded={expanded === c.slug} aria-label={`Expand ${c.name}`} onClick={() => setExpanded(expanded === c.slug ? null : c.slug)}>
                    <ChevronDown className={`h-4 w-4 transition ${expanded === c.slug ? 'rotate-180' : ''}`} />
                  </button>
                )}
              </div>
              {expanded === c.slug && (
                <ul className="pb-2 pl-5">
                  {c.children.map((s) => <li key={s._id}><Link to={`/products?category=${s.slug}`} onClick={close} className="block py-2 text-sm text-slate-600">{s.name}</Link></li>)}
                </ul>
              )}
            </div>
          ))}
          <div className="mt-3 space-y-1 px-1">
            {[['/categories', 'All categories'], ['/account/orders', 'My orders'], ['/wishlist', 'Wishlist'], ['/support', 'Help & support'], ['/assistant', 'AI shopping assistant']].map(([to, label]) => (
              <Link key={to} to={to} onClick={close} className="block rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">{label}</Link>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}

export default function Header() {
  const count = useCartCount();
  const setChatOpen = useUiStore((s) => s.setChatOpen);
  const setVoiceOpen = useUiStore((s) => s.setVoiceOpen);
  const setMenu = useUiStore((s) => s.setMobileMenuOpen);
  const { data: settings } = useSettings();
  const [mobileSearch, setMobileSearch] = useState(false);
  const iconBtn = 'relative rounded-lg p-2 text-slate-700 hover:bg-slate-100';

  return (
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur">
      <AnnouncementBar />
      <div className="container-page flex h-16 items-center gap-3">
        <button type="button" className={`${iconBtn} lg:hidden`} onClick={() => setMenu(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
        <Logo name={settings?.store?.name || 'ShopSphere'} />
        <div className="mx-4 hidden max-w-2xl flex-1 md:block"><SearchBar /></div>
        <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
          <button type="button" className={`${iconBtn} md:hidden`} onClick={() => setMobileSearch((s) => !s)} aria-label="Search" aria-expanded={mobileSearch}><Search className="h-5 w-5" /></button>
          <button type="button" className={iconBtn} onClick={() => setVoiceOpen(true)} aria-label="Voice shopping assistant" title="Voice shopping"><Mic className="h-5 w-5" /></button>
          <button type="button" className={`${iconBtn} hidden sm:inline-flex`} onClick={() => setChatOpen(true)} aria-label="Open AI shopping assistant" title="AI assistant"><Sparkles className="h-5 w-5 text-brand-600" /></button>
          <AccountMenu />
          <Link to="/wishlist" className={`${iconBtn} hidden sm:inline-flex`} aria-label="Wishlist"><Heart className="h-5 w-5" /></Link>
          <Link to="/cart" className={iconBtn} aria-label={`Cart, ${count} item${count === 1 ? '' : 's'}`}>
            <ShoppingBag className="h-5 w-5" />
            {count > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-500 px-1 text-[11px] font-bold text-white" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
          </Link>
        </div>
      </div>
      {mobileSearch && <div className="container-page pb-3 md:hidden"><SearchBar autoFocus onDone={() => setMobileSearch(false)} /></div>}
      <CategoryNav />
      <MobileMenu />
    </header>
  );
}
