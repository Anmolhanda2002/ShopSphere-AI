import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCheck, Megaphone } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { post } from '../../services/api';
import { Badge, Card, EmptyState, ErrorState, PageHeader, Pagination, TableSkeleton } from '../../components/ui';
import { formatDate, hasPermission, humanize } from '../../utils/format';
import { useAuthStore } from '../../store/authStore';

/** The signed-in staff member's own notifications (same API the storefront uses), updated live via Socket.IO. */
export default function NotificationsPage() {
  const user = useAuthStore((s) => s.user);
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const q = useApiQuery('notifications', '/notifications', { page, limit: 20, unread: unreadOnly ? 'true' : undefined });
  const inv = ['notifications', 'notifications-unread'];
  const readOne = useApiMutation((id) => post(`/notifications/${id}/read`), { invalidate: inv, success: false });
  const readAll = useApiMutation(() => post('/notifications/read-all'), { invalidate: inv });
  const items = q.data?.data || [];
  const unread = q.data?.meta?.unreadCount || 0;
  return (
    <div>
      <PageHeader title="Notifications" description={`${unread} unread`} actions={(
        <>
          {hasPermission(user, 'coupons:write') && <Link to="/promotions" className="btn-secondary"><Megaphone className="h-4 w-4" />Broadcast an offer</Link>}
          <button type="button" className="btn-secondary" disabled={!unread || readAll.isPending} onClick={() => readAll.mutate()}><CheckCheck className="h-4 w-4" />Mark all read</button>
        </>
      )} />
      <Card bodyClass="p-0" title="Inbox" actions={<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={unreadOnly} onChange={(e) => { setUnreadOnly(e.target.checked); setPage(1); }} />Unread only</label>}>
        {q.isLoading && <TableSkeleton rows={4} cols={1} />}
        {q.isError && <ErrorState error={q.error} onRetry={q.refetch} />}
        {!q.isLoading && !q.isError && !items.length && <EmptyState title="No notifications" description="System alerts and messages addressed to you appear here in real time." />}
        <ul className="divide-y divide-slate-100">
          {items.map((n) => (
            <li key={n._id} className={`flex items-start gap-3 px-4 py-3 ${n.readAt ? '' : 'bg-brand-50/40'}`}>
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-brand-600'}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-800">{n.title}</p>
                {n.body && <p className="text-sm text-slate-600">{n.body}</p>}
                <p className="mt-0.5 text-xs text-slate-400"><Badge tone="slate">{humanize(n.type)}</Badge> · {formatDate(n.createdAt, true)}</p>
              </div>
              {!n.readAt && <button type="button" className="btn-ghost text-xs" onClick={() => readOne.mutate(n._id)}>Mark read</button>}
            </li>
          ))}
        </ul>
        <Pagination pagination={q.data?.pagination} onPage={setPage} />
      </Card>
    </div>
  );
}
