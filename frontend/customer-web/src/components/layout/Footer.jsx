import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Phone } from 'lucide-react';
import { useSettings } from '../../hooks/useCatalog';
import { contentApi } from '../../services/api';
import { toast } from '../../store/uiStore';
import { errorMessage } from '../../utils/format';
import { Logo } from './Header';

export function NewsletterForm({ dark = false }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await contentApi.subscribe(email);
      toast.success(r.message || 'Subscribed');
      setEmail('');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="flex w-full max-w-md gap-2">
      <label htmlFor={`nl-${dark ? 'd' : 'l'}`} className="sr-only">Email address</label>
      <input id={`nl-${dark ? 'd' : 'l'}`} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={`input flex-1 ${dark ? 'border-slate-600 bg-slate-800 text-white placeholder:text-slate-400' : ''}`} />
      <button type="submit" className="btn-accent" disabled={busy}>{busy ? 'Subscribing…' : 'Subscribe'}</button>
    </form>
  );
}

export default function Footer() {
  const { data } = useSettings();
  const footer = data?.footer;
  const contact = data?.contact;
  return (
    <footer className="mt-16 bg-slate-900 text-slate-300">
      <div className="container-page grid gap-10 py-12 md:grid-cols-2 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-2">
          <div className="[&_span]:text-white"><Logo name={data?.store?.name || 'ShopSphere'} /></div>
          {data?.store?.tagline && <p className="text-sm text-slate-400">{data.store.tagline}</p>}
          <div>
            <p className="mb-2 text-sm font-semibold text-white">Get offers in your inbox</p>
            <NewsletterForm dark />
          </div>
          {contact && (
            <ul className="space-y-1 text-sm text-slate-400">
              {contact.phone && <li className="flex items-center gap-2"><Phone className="h-4 w-4" aria-hidden="true" /><a href={`tel:${contact.phone}`} className="hover:text-white">{contact.phone}</a> {contact.hours && <span>· {contact.hours}</span>}</li>}
              {contact.email && <li className="flex items-center gap-2"><Mail className="h-4 w-4" aria-hidden="true" /><a href={`mailto:${contact.email}`} className="hover:text-white">{contact.email}</a></li>}
              {contact.address && <li>{contact.address}</li>}
            </ul>
          )}
        </div>
        {(footer?.columns || []).map((col) => (
          <div key={col.title}>
            <h3 className="mb-3 text-sm font-semibold text-white">{col.title}</h3>
            <ul className="space-y-2 text-sm">
              {col.links.map((l) => (
                <li key={l.href + l.label}>
                  {l.href.startsWith('/') ? <Link to={l.href} className="hover:text-white">{l.label}</Link> : <a href={l.href} target="_blank" rel="noopener noreferrer" className="hover:text-white">{l.label}</a>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-800">
        <div className="container-page flex flex-col items-center justify-between gap-2 py-5 text-xs text-slate-500 sm:flex-row">
          <p>{footer?.copyright || '© ShopSphere'}</p>
          <p className="flex gap-4"><Link to="/support" className="hover:text-white">Help & support</Link><Link to="/categories" className="hover:text-white">All categories</Link></p>
        </div>
      </div>
    </footer>
  );
}
