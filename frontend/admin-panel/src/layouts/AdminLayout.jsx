import { useEffect, useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, LogOut, Menu, Sparkles, X } from 'lucide-react';
import { useApiQuery } from '../hooks/useApi';
import Sidebar from '../components/Sidebar';
import { useAuthStore } from '../store/authStore';
import { logout } from '../services/api';
import { getSocket } from '../services/socket';
import { toast } from '../store/toastStore';
import { humanize } from '../utils/format';

export default function AdminLayout() {
  const user = useAuthStore((s) => s.user);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const unread = useApiQuery('notifications-unread', '/notifications', { limit: 1 }, { refetchInterval: 120000 });
  const unreadCount = unread.data?.meta?.unreadCount || 0;
  const canInventory = user?.permissions?.includes('inventory:read');
  const canSupport = user?.permissions?.includes('support:read');

  // Global real-time staff alerts (Socket.IO). The backend only emits to rooms the user may join.
  useEffect(() => {
    const s = getSocket();
    if (!s) return undefined;
    const onLow = (p) => { if (canInventory) toast.info(`Inventory alert: ${p.count} variant(s) low or out of stock`); };
    const onNotification = (n) => {
      toast.info(n.title || 'New notification');
      qc.invalidateQueries({ queryKey: ['notifications-unread'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    const onConversation = (e) => {
      if (e?.type === 'created' && canSupport && !window.location.pathname.startsWith('/support')) toast.info(`New support conversation: ${e.subject || ''}`);
    };
    s.on('inventory:low-stock', onLow);
    s.on('notification:new', onNotification);
    s.on('support:conversation', onConversation);
    return () => { s.off('inventory:low-stock', onLow); s.off('notification:new', onNotification); s.off('support:conversation', onConversation); };
  }, [qc, canInventory, canSupport]);

  const doLogout = async () => { await logout(); navigate('/login'); };

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">Skip to content</a>
      <aside className={`fixed inset-y-0 left-0 z-40 w-60 transform border-r border-slate-200 bg-white transition lg:static lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-14 items-center justify-between border-b border-slate-100 px-4">
          <span className="flex items-center gap-2 font-semibold text-slate-900"><Sparkles className="h-5 w-5 text-brand-600" aria-hidden="true" />ShopSphere Admin</span>
          <button type="button" className="btn-ghost p-1 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X className="h-4 w-4" /></button>
        </div>
        <div className="h-[calc(100vh-3.5rem)] overflow-y-auto"><Sidebar user={user} onNavigate={() => setOpen(false)} /></div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur">
          <button type="button" className="btn-ghost p-1.5 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <div className="ml-auto flex items-center gap-3">
            <Link to="/notifications" className="btn-ghost relative p-2" aria-label={`Notifications${unreadCount ? ` (${unreadCount} unread)` : ''}`}>
              <Bell className="h-5 w-5" aria-hidden="true" />
              {unreadCount > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10px] font-semibold leading-[18px] text-white">{unreadCount > 99 ? '99+' : unreadCount}</span>}
            </Link>
            <div className="text-right leading-tight">
              <p className="text-sm font-medium text-slate-800">{user?.name}</p>
              <p className="text-xs text-slate-500">{humanize(user?.role)}</p>
            </div>
            <button type="button" className="btn-secondary" onClick={doLogout}><LogOut className="h-4 w-4" aria-hidden="true" />Sign out</button>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6"><Outlet /></main>
      </div>
    </div>
  );
}
