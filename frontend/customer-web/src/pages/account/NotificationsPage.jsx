import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { accountApi } from '../../services/api';
import { errorMessage, timeAgo } from '../../utils/format';
import { isSafeInternalRoute } from '../../utils/filters';
import { EmptyState, ErrorState, PageLoader, Pagination } from '../../components/common/ui';

export default function NotificationsPage() {
  const [page, setPage] = useState(1);
  const [unread, setUnread] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const params = { page, limit: 20, ...(unread ? { unread: true } : {}) };
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['account', 'notifications', params], queryFn: () => accountApi.notifications(params) });
  useEffect(() => { document.title = 'Notifications — ShopSphere'; }, []);
  const invalidate = () => qc.invalidateQueries({ queryKey: ['account', 'notifications'] });
  const readOne = useMutation({ mutationFn: accountApi.readNotification, onSuccess: invalidate });
  const readAll = useMutation({ mutationFn: accountApi.readAllNotifications, onSuccess: invalidate });
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState message={errorMessage(error)} onRetry={refetch} />;
  const items = data.data || [];
  const unreadCount = data.meta?.unreadCount || 0;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">Notifications {unreadCount > 0 && <span className="text-sm font-normal text-slate-500">({unreadCount} unread)</span>}</h2>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={unread} onChange={(e) => { setUnread(e.target.checked); setPage(1); }} />Unread only</label>
          <button type="button" className="btn-secondary py-1.5" disabled={!unreadCount || readAll.isPending} onClick={() => readAll.mutate()}>Mark all read</button>
        </div>
      </div>
      {!items.length && <EmptyState icon={Bell} title="No notifications" description="Order updates, price drops and offers will show up here." />}
      <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
        {items.map((n) => (
          <li key={n._id}>
            <button type="button" className={`flex w-full gap-3 p-4 text-left hover:bg-slate-50 ${n.readAt ? '' : 'bg-brand-50/50'}`}
              onClick={() => { if (!n.readAt) readOne.mutate(n._id); if (n.link && isSafeInternalRoute(n.link)) navigate(n.link); }}>
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-brand-600'}`} aria-hidden="true" />
              <span className="flex-1">
                <span className="block text-sm font-semibold text-slate-900">{n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</span>
                <span className="block text-sm text-slate-600">{n.body}</span>
                <span className="text-xs text-slate-400">{timeAgo(n.createdAt)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Pagination page={page} totalPages={data.pagination?.totalPages} onChange={setPage} />
    </div>
  );
}
