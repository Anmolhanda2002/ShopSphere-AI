import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Plus } from 'lucide-react';
import { accountApi } from '../../services/api';
import { toast } from '../../store/uiStore';
import { errorMessage } from '../../utils/format';
import AddressForm from '../../components/checkout/AddressForm';
import { ConfirmDialog, EmptyState, ErrorState, PageLoader, Badge } from '../../components/common/ui';

export default function AddressesPage() {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['account', 'addresses'], queryFn: accountApi.addresses });
  const [editing, setEditing] = useState(null); // 'new' | address
  const [deleting, setDeleting] = useState(null);
  useEffect(() => { document.title = 'Addresses — ShopSphere'; }, []);
  const invalidate = () => qc.invalidateQueries({ queryKey: ['account', 'addresses'] });
  const save = useMutation({
    mutationFn: (a) => (editing === 'new' ? accountApi.createAddress(a) : accountApi.updateAddress(editing._id, a)),
    onSuccess: () => { invalidate(); setEditing(null); toast.success('Address saved'); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const del = useMutation({
    mutationFn: (id) => accountApi.deleteAddress(id),
    onSuccess: () => { invalidate(); setDeleting(null); toast.success('Address deleted'); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const makeDefault = useMutation({ mutationFn: (id) => accountApi.updateAddress(id, { isDefault: true }), onSuccess: invalidate, onError: (e) => toast.error(errorMessage(e)) });

  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState message={errorMessage(error)} onRetry={refetch} />;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold text-slate-900">Saved addresses</h2>{!editing && <button type="button" className="btn-primary" onClick={() => setEditing('new')}><Plus className="h-4 w-4" aria-hidden="true" /> Add address</button>}</div>
      {editing && (
        <div className="card p-5">
          <h3 className="mb-4 font-medium">{editing === 'new' ? 'New address' : 'Edit address'}</h3>
          <AddressForm initial={editing === 'new' ? undefined : editing} busy={save.isPending} onSubmit={(a) => save.mutate(a)} onCancel={() => setEditing(null)} />
        </div>
      )}
      {!data.length && !editing && <EmptyState icon={MapPin} title="No saved addresses" description="Add an address for faster checkout." />}
      <div className="grid gap-4 sm:grid-cols-2">
        {data.map((a) => (
          <div key={a._id} className="card p-4 text-sm">
            <div className="flex items-center justify-between"><p className="font-semibold text-slate-900">{a.fullName}</p><div className="flex gap-1">{a.label && <Badge>{a.label}</Badge>}{a.isDefault && <Badge tone="green">Default</Badge>}</div></div>
            <p className="mt-1 text-slate-600">{[a.line1, a.line2, a.landmark].filter(Boolean).join(', ')}</p>
            <p className="text-slate-600">{a.city}, {a.state} {a.postalCode}</p>
            <p className="text-slate-500">{a.phone}</p>
            <div className="mt-3 flex gap-3 text-sm font-medium">
              <button type="button" className="text-brand-600 hover:underline" onClick={() => setEditing(a)}>Edit</button>
              {!a.isDefault && <button type="button" className="text-slate-600 hover:underline" onClick={() => makeDefault.mutate(a._id)}>Set as default</button>}
              <button type="button" className="text-red-600 hover:underline" onClick={() => setDeleting(a)}>Delete</button>
            </div>
          </div>
        ))}
      </div>
      <ConfirmDialog open={Boolean(deleting)} title="Delete address?" message={deleting ? `${deleting.fullName}, ${deleting.city} will be removed.` : ''} confirmLabel="Delete" danger busy={del.isPending} onCancel={() => setDeleting(null)} onConfirm={() => del.mutate(deleting._id)} />
    </div>
  );
}
