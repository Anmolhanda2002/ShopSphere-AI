import { useEffect } from 'react';
import ChatPanel from '../components/chatbot/ChatPanel';

export default function AssistantPage() {
  useEffect(() => { document.title = 'AI shopping assistant — ShopSphere'; }, []);
  return (
    <div className="container-page py-6">
      <div className="mx-auto h-[calc(100vh-12rem)] min-h-[520px] max-w-3xl">
        <ChatPanel fullPage />
      </div>
    </div>
  );
}
