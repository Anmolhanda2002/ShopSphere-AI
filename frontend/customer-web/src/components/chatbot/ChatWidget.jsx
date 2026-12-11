import { useLocation } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import ChatPanel from './ChatPanel';
import { useUiStore } from '../../store/uiStore';

/** Floating launcher + panel. Hidden on the dedicated /assistant page. */
export default function ChatWidget() {
  const open = useUiStore((s) => s.chatOpen);
  const setOpen = useUiStore((s) => s.setChatOpen);
  const { pathname } = useLocation();
  if (pathname === '/assistant') return null;
  return (
    <>
      {open && (
        <div className="fixed inset-0 z-[65] sm:inset-auto sm:bottom-24 sm:right-5 sm:h-[min(640px,calc(100vh-8rem))] sm:w-[400px] sm:overflow-hidden sm:rounded-2xl sm:border sm:border-slate-200 sm:shadow-2xl" role="dialog" aria-label="AI shopping assistant">
          <ChatPanel onClose={() => setOpen(false)} />
        </div>
      )}
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className={`fixed bottom-5 right-5 z-[66] flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg transition hover:bg-brand-700 ${open ? 'hidden sm:flex' : ''}`}
        aria-label={open ? 'Close AI assistant' : 'Open AI shopping assistant'}>
        <MessageCircle className="h-6 w-6" />
      </button>
    </>
  );
}
