import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Header from '../components/layout/Header';
import Footer from '../components/layout/Footer';
import ChatWidget from '../components/chatbot/ChatWidget';
import VoiceAssistant from '../components/voice-assistant/VoiceAssistant';
import QuickView from '../components/product/QuickView';
import CompareTray from '../components/product/CompareTray';
import { useUiStore } from '../store/uiStore';

function ScrollReset() {
  const { pathname } = useLocation();
  const closeMenu = useUiStore((s) => s.setMobileMenuOpen);
  useEffect(() => {
    window.scrollTo({ top: 0 });
    closeMenu(false);
  }, [pathname, closeMenu]);
  return null;
}

export default function MainLayout() {
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only z-[100] rounded bg-white px-3 py-2 focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
      <ScrollReset />
      <Header />
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <Footer />
      <QuickView />
      <CompareTray />
      <ChatWidget />
      <VoiceAssistant />
    </div>
  );
}
