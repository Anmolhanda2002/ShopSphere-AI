import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Flag, ImagePlus, Star, ThumbsUp } from 'lucide-react';
import { catalogApi, reviewApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/uiStore';
import { errorMessage, formatDate, imageUrl } from '../../utils/format';
import { EmptyState, Modal, Pagination, Spinner, Stars } from '../common/ui';

function ReviewForm({ productId, onDone }) {
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [images, setImages] = useState([]);
  const [uploading, setUploading] = useState(false);
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: () => reviewApi.create({ productId, rating, title: title || undefined, body, images: images.length ? images : undefined }),
    onSuccess: (r) => { toast.success(r.message || 'Review submitted for moderation'); qc.invalidateQueries({ queryKey: ['reviews', productId] }); onDone(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const upload = async (files) => {
    const list = [...files].slice(0, 5 - images.length);
    if (!list.length) return;
    setUploading(true);
    try {
      const r = await reviewApi.uploadImages(list);
      setImages((x) => [...x, ...r.map((u) => u.url)].slice(0, 5));
    } catch (e) { toast.error(errorMessage(e)); } finally { setUploading(false); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!rating) { toast.error('Please choose a star rating'); return; } create.mutate(); }} className="space-y-4 p-5">
      <fieldset>
        <legend className="label">Your rating</legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((i) => (
            <button key={i} type="button" onClick={() => setRating(i)} aria-label={`${i} star${i > 1 ? 's' : ''}`} aria-pressed={rating === i}>
              <Star className={`h-7 w-7 ${i <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
            </button>
          ))}
        </div>
      </fieldset>
      <div><label htmlFor="rv-title" className="label">Title (optional)</label><input id="rv-title" className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div><label htmlFor="rv-body" className="label">Your review</label><textarea id="rv-body" className="input min-h-[120px]" minLength={5} maxLength={3000} required value={body} onChange={(e) => setBody(e.target.value)} /></div>
      <div>
        <span className="label">Photos (optional, up to 5)</span>
        <div className="flex flex-wrap items-center gap-2">
          {images.map((u) => <img key={u} src={imageUrl(u)} alt="" className="h-16 w-16 rounded-lg object-cover" />)}
          {images.length < 5 && (
            <label className="flex h-16 w-16 cursor-pointer items-center justify-center rounded-lg border border-dashed border-slate-300 text-slate-400 hover:border-brand-400">
              {uploading ? <Spinner /> : <ImagePlus className="h-5 w-5" />}<span className="sr-only">Add photos</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(e) => upload(e.target.files)} />
            </label>
          )}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onDone}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={create.isPending}>{create.isPending ? 'Submitting…' : 'Submit review'}</button>
      </div>
      <p className="text-xs text-slate-500">Reviews are moderated before they appear. Only customers who bought this product get the “Verified purchase” label.</p>
    </form>
  );
}

export default function Reviews({ productId }) {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('recent');
  const [rating, setRating] = useState('');
  const [writing, setWriting] = useState(false);
  const [reporting, setReporting] = useState(null);
  const [reason, setReason] = useState('');
  const authed = useAuthStore((s) => s.status === 'authenticated');
  const location = useLocation();
  const params = { page, limit: 5, sort, ...(rating ? { rating } : {}) };
  const { data, isLoading } = useQuery({ queryKey: ['reviews', productId, params], queryFn: () => catalogApi.reviews(productId, params), placeholderData: (p) => p });
  const items = data?.data?.items || [];
  const summary = data?.data?.summary;

  const helpful = useMutation({ mutationFn: (id) => reviewApi.helpful(id), onSuccess: (r) => toast.success(r.message || 'Thanks!'), onError: (e) => toast.error(errorMessage(e)) });
  const report = useMutation({
    mutationFn: () => reviewApi.report(reporting, reason),
    onSuccess: (r) => { toast.success(r.message || 'Reported'); setReporting(null); setReason(''); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const total = summary?.count || 0;
  return (
    <section id="reviews" className="py-10" aria-labelledby="reviews-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="reviews-title" className="text-xl font-bold text-slate-900">Ratings & reviews</h2>
        {authed
          ? <button type="button" className="btn-secondary" onClick={() => setWriting(true)}>Write a review</button>
          : <Link to="/login" state={{ from: location.pathname }} className="btn-secondary">Sign in to review</Link>}
      </div>
      <div className="mt-6 grid gap-8 md:grid-cols-[260px_1fr]">
        <div>
          <div className="flex items-end gap-2"><span className="text-4xl font-bold text-slate-900">{total ? summary.average.toFixed(1) : '—'}</span><span className="pb-1 text-sm text-slate-500">out of 5</span></div>
          <Stars value={summary?.average || 0} className="mt-1" />
          <p className="mt-1 text-sm text-slate-500">{total} rating{total === 1 ? '' : 's'}</p>
          <div className="mt-4 space-y-1.5">
            {[5, 4, 3, 2, 1].map((r) => {
              const n = summary?.distribution?.[r] || 0;
              const pct = total ? Math.round((n / total) * 100) : 0;
              return (
                <button key={r} type="button" onClick={() => { setRating(rating === String(r) ? '' : String(r)); setPage(1); }} aria-pressed={rating === String(r)} className={`flex w-full items-center gap-2 rounded px-1 text-xs ${rating === String(r) ? 'bg-brand-50' : ''}`}>
                  <span className="w-6 text-slate-600">{r}★</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-amber-400" style={{ width: `${pct}%` }} /></span>
                  <span className="w-8 text-right text-slate-500">{n}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <div className="mb-4 flex items-center gap-2">
            <label htmlFor="rv-sort" className="text-sm text-slate-600">Sort</label>
            <select id="rv-sort" className="input w-auto py-1.5" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
              <option value="recent">Most recent</option><option value="helpful">Most helpful</option><option value="highest">Highest rated</option><option value="lowest">Lowest rated</option>
            </select>
            {rating && <button type="button" className="chip chip-active" onClick={() => setRating('')}>{rating}★ only ✕</button>}
          </div>
          {isLoading && <Spinner />}
          {!isLoading && items.length === 0 && <EmptyState title="No reviews yet" description="Be the first to share your experience." />}
          <ul className="divide-y divide-slate-100">
            {items.map((r) => (
              <li key={r._id} className="py-5">
                <div className="flex items-center gap-2">
                  <Stars value={r.rating} size="h-3.5 w-3.5" />
                  {r.title && <span className="font-semibold text-slate-900">{r.title}</span>}
                </div>
                <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{r.body}</p>
                {r.images?.length > 0 && <div className="mt-2 flex gap-2">{r.images.map((u) => <img key={u} src={imageUrl(u)} alt="Customer photo" className="h-16 w-16 rounded-lg object-cover" loading="lazy" />)}</div>}
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                  <span>{r.userName || 'Customer'}</span><span>{formatDate(r.createdAt)}</span>
                  {r.isVerifiedPurchase && <span className="inline-flex items-center gap-1 text-emerald-700"><BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified purchase</span>}
                  {authed && (
                    <>
                      <button type="button" className="inline-flex items-center gap-1 hover:text-slate-800" onClick={() => helpful.mutate(r._id)}><ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" /> Helpful ({r.helpfulCount || 0})</button>
                      <button type="button" className="inline-flex items-center gap-1 hover:text-slate-800" onClick={() => setReporting(r._id)}><Flag className="h-3.5 w-3.5" aria-hidden="true" /> Report</button>
                    </>
                  )}
                  {!authed && r.helpfulCount > 0 && <span>{r.helpfulCount} found this helpful</span>}
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={page} totalPages={data?.pagination?.totalPages} onChange={setPage} />
        </div>
      </div>
      <Modal open={writing} onClose={() => setWriting(false)} title="Write a review">{writing && <ReviewForm productId={productId} onDone={() => setWriting(false)} />}</Modal>
      <Modal open={Boolean(reporting)} onClose={() => setReporting(null)} title="Report review" size="max-w-md">
        <form className="space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); report.mutate(); }}>
          <label htmlFor="rep-reason" className="label">Why is this review inappropriate?</label>
          <textarea id="rep-reason" className="input min-h-[90px]" minLength={3} maxLength={300} required value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setReporting(null)}>Cancel</button><button type="submit" className="btn-danger" disabled={report.isPending}>Report</button></div>
        </form>
      </Modal>
    </section>
  );
}
