import React, { useEffect, useState, useMemo } from 'react';
import {
  Bell,
  CheckCheck,
  Trash2,
  MessageCircle,
  Users,
  Images,
  Megaphone,
  Calendar,
  MapPin,
  Clock,
  Loader2,
} from 'lucide-react';
import {
  collection,
  doc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  limit,
  writeBatch,
} from '../lib/firestoreBridge.ts';
import { db } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { formatRelativeTime } from '../lib/files.ts';
import type { AppNotification, NavTab } from '../types/index.ts';

interface NotificationsViewProps {
  onNavigate: (tab: NavTab) => void;
}

function CategoryIcon({ category }: { category: AppNotification['category'] }) {
  switch (category) {
    case 'message':
      return <MessageCircle className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
    case 'group':
      return <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
    case 'photo':
      return <Images className="w-4 h-4 text-purple-600 dark:text-purple-400" />;
    case 'announcement':
      return <Megaphone className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
    case 'schedule':
      return <Calendar className="w-4 h-4 text-teal-600 dark:text-teal-400" />;
    case 'location':
      return <MapPin className="w-4 h-4 text-rose-600 dark:text-rose-400" />;
    default:
      return <Clock className="w-4 h-4 text-slate-600 dark:text-slate-400" />;
  }
}

export function NotificationsView({ onNavigate }: NotificationsViewProps) {
  const { firebaseUser } = useAuth();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  useEffect(() => {
    if (!firebaseUser) return;
    const unsub = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('recipientId', '==', firebaseUser.uid),
        limit(80),
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as AppNotification), id: d.id }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setItems(list);
        setLoading(false);
      },
      () => setLoading(false),
    );
    return unsub;
  }, [firebaseUser]);

  const unreadCount = useMemo(() => items.filter((n) => !n.read).length, [items]);
  const visible = useMemo(
    () => (filter === 'unread' ? items.filter((n) => !n.read) : items),
    [items, filter],
  );

  const handleMarkRead = async (n: AppNotification) => {
    if (!n.read) {
      await updateDoc(doc(db, 'notifications', n.id), { read: true }).catch(() => {});
    }
    if (n.linkTab) onNavigate(n.linkTab);
  };

  const handleMarkAllRead = async () => {
    const unread = items.filter((n) => !n.read);
    if (unread.length === 0) return;
    const batch = writeBatch(db);
    for (const n of unread) {
      batch.update(doc(db, 'notifications', n.id), { read: true });
    }
    await batch.commit().catch(() => {});
  };

  const handleClearAll = async () => {
    if (items.length === 0) return;
    const batch = writeBatch(db);
    for (const n of items) {
      batch.delete(doc(db, 'notifications', n.id));
    }
    await batch.commit().catch(() => {});
  };

  const handleDeleteOne = async (id: string) => {
    await deleteDoc(doc(db, 'notifications', id)).catch(() => {});
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Notifications
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">{unreadCount}</span> unread updates
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleMarkAllRead}
            disabled={unreadCount === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <CheckCheck className="w-3.5 h-3.5 text-emerald-600" />
            Mark All Read
          </button>
          <button
            type="button"
            onClick={handleClearAll}
            disabled={items.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear All
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800">
        {(['all', 'unread'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors capitalize ${
              filter === f
                ? 'border-blue-600 text-blue-600 dark:text-blue-400 dark:border-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            {f === 'all' ? `All (${items.length})` : `Unread (${unreadCount})`}
          </button>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 shadow-xs">
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
            <span className="text-sm">Loading notifications...</span>
          </div>
        ) : visible.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <Bell className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">All caught up</p>
            <p className="text-xs text-slate-400">
              {filter === 'unread' ? 'No unread notifications right now.' : 'You have no notifications yet.'}
            </p>
          </div>
        ) : (
          visible.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex items-start gap-3.5 transition-colors ${
                n.read ? '' : 'bg-blue-50/40 dark:bg-blue-950/20'
              }`}
            >
              <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                <CategoryIcon category={n.category} />
              </div>
              <button
                type="button"
                onClick={() => handleMarkRead(n)}
                className="min-w-0 flex-1 text-left"
              >
                <div className="flex items-center gap-2">
                  <p className={`text-sm ${n.read ? 'font-medium text-slate-800 dark:text-slate-200' : 'font-semibold text-slate-900 dark:text-white'}`}>
                    {n.title}
                  </p>
                  {!n.read && <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  {n.body}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">{formatRelativeTime(n.createdAt)}</p>
              </button>
              <button
                type="button"
                onClick={() => handleDeleteOne(n.id)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 shrink-0"
                title="Remove notification"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
