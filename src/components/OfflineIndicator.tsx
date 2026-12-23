import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function OfflineIndicator() {
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  if (online) return null;

  return (
    <div className="sticky top-0 z-50 w-full bg-amber-500 text-slate-950 px-3 py-1.5 text-[11px] font-semibold flex items-center justify-center gap-1.5 shadow-sm">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline mode — showing cached app shell</span>
    </div>
  );
}
