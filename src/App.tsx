import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Images,
  MessageCircle,
  Users,
  MapPin,
  CalendarDays,
  User as UserIcon,
  Bell,
  ShieldCheck,
  Sun,
  Moon,
  Menu,
  X,
  LogIn,
  LogOut,
  Loader2,
  AlertTriangle,
  Eye,
  Lock,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from './lib/firestoreBridge.ts';
import { db } from './lib/firebase.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ThemeProvider, useTheme } from './context/ThemeContext.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { TourMateLogo, UserAvatar } from './components/BrandMark.tsx';
import { SplashScreen } from './components/SplashScreen.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { GalleryView } from './components/GalleryView.tsx';
import { ChatView } from './components/ChatView.tsx';
import { LiveMapView } from './components/LiveMapView.tsx';
import { MembersAndProfileView } from './components/MembersAndProfileView.tsx';
import { TourDetailsView } from './components/TourDetailsView.tsx';
import { NotificationsView } from './components/NotificationsView.tsx';
import { AdminPanelView } from './components/AdminPanelView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import type { NavTab } from './types/index.ts';

function TourMateShell() {
  const { firebaseUser, profile, settings, authReady, isAdmin, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [tab, setTab] = useState<NavTab>('dashboard');
  const [loginOpen, setLoginOpen] = useState(false);
  const [initialPhotoId, setInitialPhotoId] = useState<string | undefined>(undefined);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [dmUnreadTotal, setDmUnreadTotal] = useState(0);
  const [groupUnreadTotal, setGroupUnreadTotal] = useState(0);
  const [quotaBanner, setQuotaBanner] = useState(false);

  // Google Maps Platform Auto-Provisioned Demo Key quota defense listener
  useEffect(() => {
    const onQuotaExceeded = () => setQuotaBanner(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Handle shareable photo deep-links (?photo=<id>)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const photoId = params.get('photo');
    if (photoId) {
      setInitialPhotoId(photoId);
      setLoginOpen(false);
      setTab('gallery');
    }
  }, []);

  // Close login overlay automatically once authenticated
  useEffect(() => {
    if (firebaseUser && loginOpen) {
      setLoginOpen(false);
    }
  }, [firebaseUser, loginOpen]);

  // Unread notifications badge count
  useEffect(() => {
    if (!firebaseUser) {
      setUnreadCount(0);
      return;
    }
    const unsub = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('recipientId', '==', firebaseUser.uid),
        where('read', '==', false),
      ),
      (snap) => setUnreadCount(snap.size),
      () => {},
    );
    return unsub;
  }, [firebaseUser]);

  // Live unread DM & Group message counts
  useEffect(() => {
    if (!firebaseUser) {
      setDmUnreadTotal(0);
      setGroupUnreadTotal(0);
      return;
    }
    const myUid = firebaseUser.uid;
    const unsubDms = onSnapshot(
      query(collection(db, 'conversations'), where('participantIds', 'array-contains', myUid)),
      (snap) => {
        let total = 0;
        snap.docs.forEach((d) => {
          const data = d.data() as { unreadCounts?: Record<string, number> };
          total += Number(data.unreadCounts?.[myUid] || 0);
        });
        setDmUnreadTotal(total);
      },
      () => {},
    );
    const unsubGroups = onSnapshot(
      query(collection(db, 'groups'), where('memberCount', '>=', 0)),
      (snap) => {
        let total = 0;
        snap.docs.forEach((d) => {
          const data = d.data() as { unreadCounts?: Record<string, number> };
          total += Number(data.unreadCounts?.[myUid] || 0);
        });
        setGroupUnreadTotal(total);
      },
      () => {},
    );
    return () => {
      unsubDms();
      unsubGroups();
    };
  }, [firebaseUser]);

  const handleNavigate = (next: NavTab) => {
    setTab(next);
    setMoreMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-200/70 dark:bg-slate-950 flex justify-center">
        <div className="w-full max-w-[440px] min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center gap-2.5 text-slate-500 shadow-xl">
          <TourMateLogo className="w-9 h-9" textClass="text-lg text-slate-900 dark:text-white" />
          <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
        </div>
      </div>
    );
  }

  // Unauthenticated experience: open directly in View-Only Guest App; show Login screen only when clicked
  if (!firebaseUser) {
    if (loginOpen) {
      return (
        <div className="min-h-screen bg-slate-200/70 dark:bg-slate-950 flex justify-center">
          <div className="w-full max-w-[440px] min-h-screen shadow-2xl overflow-hidden flex flex-col">
            <OfflineIndicator />
            <SplashScreen
              onOpenPublicGallery={() => setLoginOpen(false)}
              guestGalleryEnabled={settings.guestGalleryEnabled}
            />
          </div>
        </div>
      );
    }

    const guestTab: NavTab =
      tab === 'gallery' || tab === 'map' || tab === 'tour' || tab === 'dashboard'
        ? tab
        : 'dashboard';

    const guestTabs: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
      { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
      ...(settings.guestGalleryEnabled
        ? [{ id: 'gallery' as NavTab, label: 'Gallery', icon: Images }]
        : []),
      { id: 'map', label: 'Map', icon: MapPin },
      { id: 'tour', label: 'Plan', icon: CalendarDays },
    ];

    return (
      <div className="min-h-screen bg-slate-200/70 dark:bg-slate-950 flex justify-center">
        <div className="w-full max-w-[440px] min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white flex flex-col relative shadow-2xl border-x border-slate-200/60 dark:border-slate-800/60">
          <OfflineIndicator />
          <header className="sticky top-0 z-30 h-11 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setLoginOpen(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold transition-colors whitespace-nowrap shrink-0"
                title="Login"
              >
                <LogIn className="w-3 h-3" />
                Login
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('dashboard')}
                className="flex items-center gap-1.5 min-w-0"
              >
                <TourMateLogo className="w-6 h-6" textClass="text-sm" />
              </button>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[9px] font-bold shrink-0">
                <Eye className="w-2.5 h-2.5" />
                View
              </span>
              <PWAInstallButton variant="compact" />
              <button
                type="button"
                onClick={toggleTheme}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                title="Toggle theme"
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
            </div>
          </header>

          <main className="flex-1 px-2 py-2.5 pb-16 overflow-x-hidden">
            {guestTab === 'dashboard' && (
              <DashboardView
                isGuestMode
                onRequestLogin={() => setLoginOpen(true)}
                onNavigate={(next) => {
                  if (next === 'gallery' || next === 'map' || next === 'tour' || next === 'dashboard') {
                    if (next === 'gallery' && !settings.guestGalleryEnabled) {
                      setLoginOpen(true);
                      return;
                    }
                    handleNavigate(next);
                  } else {
                    setLoginOpen(true);
                  }
                }}
              />
            )}
            {guestTab === 'gallery' && settings.guestGalleryEnabled && (
              <GalleryView
                isPublicMode
                initialPhotoId={initialPhotoId}
                onRequestLogin={() => setLoginOpen(true)}
              />
            )}
            {guestTab === 'map' && <LiveMapView />}
            {guestTab === 'tour' && (
              <TourDetailsView
                isGuestMode
                onRequestLogin={() => setLoginOpen(true)}
                onNavigate={(next) => {
                  if (next === 'map' || next === 'tour' || next === 'dashboard' || next === 'gallery') {
                    handleNavigate(next);
                  } else {
                    setLoginOpen(true);
                  }
                }}
              />
            )}

            {/* Subtle notice reminding guests what stays private */}
            <div className="mt-3 p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[10px] text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                <span className="truncate">Chats, members, budget &amp; uploads require login.</span>
              </span>
              <button
                type="button"
                onClick={() => setLoginOpen(true)}
                className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0"
              >
                Login
              </button>
            </div>
          </main>

          <nav
            className={`fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[440px] z-30 h-13 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid ${
              guestTabs.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
            }`}
          >
            {guestTabs.map((item) => {
              const active = guestTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                    active
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <item.icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>
    );
  }

  const bottomTabs: { id: NavTab | 'more'; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    { id: 'gallery', label: 'Gallery', icon: Images },
    { id: 'chat', label: 'Chat', icon: MessageCircle },
    { id: 'map', label: 'Map', icon: MapPin },
    { id: 'more', label: 'More', icon: Menu },
  ];

  return (
    <div className="min-h-screen bg-slate-200/70 dark:bg-slate-950 flex justify-center">
      {/* Compact Phone-First App Frame */}
      <div className="w-full max-w-[440px] min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white flex flex-col relative shadow-2xl border-x border-slate-200/60 dark:border-slate-800/60">
        <OfflineIndicator />
        {/* Quota Exceeded Banner (Required Case A defense for Auto-Provisioned GMP Key) */}
        {quotaBanner && (
          <div className="sticky top-0 z-50 bg-amber-500 text-slate-950 px-3 py-2 text-[11px] font-medium flex items-center justify-between gap-2 shadow-sm">
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Maps preview quota reached.{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-semibold"
                >
                  Fix
                </a>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setQuotaBanner(false)}
              className="p-0.5 rounded hover:bg-amber-600/30 shrink-0"
              aria-label="Dismiss quota banner"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Compact Phone Top Header (h-11) */}
        <header className="sticky top-0 z-30 h-11 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            className="flex items-center gap-1.5 min-w-0"
          >
            <TourMateLogo className="w-6 h-6" textClass="text-sm" />
          </button>
          <div className="flex items-center gap-0.5">
            <PWAInstallButton variant="compact" />
            {isAdmin && (
              <button
                type="button"
                onClick={() => handleNavigate('admin')}
                className={`p-1.5 rounded-lg transition-colors ${
                  tab === 'admin'
                    ? 'bg-emerald-600 text-white'
                    : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                }`}
                aria-label="Super Admin Users"
                title="Admin Panel — Users"
              >
                <ShieldCheck className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => handleNavigate('groups')}
              className={`relative p-1.5 rounded-lg transition-colors ${
                tab === 'groups'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              aria-label="Group Chats"
              title="Groups"
            >
              <Users className="w-4 h-4" />
              {groupUnreadTotal > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-emerald-500 text-white text-[8px] font-bold flex items-center justify-center tabular-nums">
                  {groupUnreadTotal > 99 ? '99+' : groupUnreadTotal}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('notifications')}
              className="relative p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-blue-600" />
              )}
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('profile')}
              className="ml-0.5"
              aria-label="Profile"
            >
              <UserAvatar src={profile?.photoURL} name={profile?.displayName || 'M'} size="xs" />
            </button>
          </div>
        </header>

        {/* Active View Content (compact phone padding) */}
        <main className="flex-1 px-2 py-2.5 pb-16 overflow-x-hidden">
          {tab === 'dashboard' && <DashboardView onNavigate={handleNavigate} />}
          {tab === 'gallery' && <GalleryView initialPhotoId={initialPhotoId} />}
          {tab === 'chat' && <ChatView mode="dm" />}
          {tab === 'groups' && <ChatView mode="group" />}
          {tab === 'map' && <LiveMapView />}
          {tab === 'members' && <MembersAndProfileView mode="members" onNavigate={handleNavigate} />}
          {tab === 'profile' && <MembersAndProfileView mode="profile" onNavigate={handleNavigate} />}
          {tab === 'tour' && <TourDetailsView onNavigate={handleNavigate} />}
          {tab === 'notifications' && <NotificationsView onNavigate={handleNavigate} />}
          {tab === 'admin' && <AdminPanelView />}
        </main>

        {/* Compact Phone Fixed Bottom Tab Bar (h-13) */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[440px] z-30 h-13 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5">
          {bottomTabs.map((item) => {
            const isMore = item.id === 'more';
            const active = isMore ? moreMenuOpen : tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => (isMore ? setMoreMenuOpen((v) => !v) : handleNavigate(item.id as NavTab))}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  active
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <span className="relative">
                  <item.icon className="w-4 h-4" />
                  {item.id === 'chat' && (dmUnreadTotal + groupUnreadTotal) > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-emerald-500 text-white text-[8px] font-bold flex items-center justify-center tabular-nums">
                      {(dmUnreadTotal + groupUnreadTotal) > 99 ? '99+' : (dmUnreadTotal + groupUnreadTotal)}
                    </span>
                  )}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Compact "More" Bottom Sheet */}
        {moreMenuOpen && (
          <div className="fixed inset-0 z-40 flex justify-center items-end">
            <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMoreMenuOpen(false)} />
            <div className="relative z-10 w-full max-w-[440px] bg-white dark:bg-slate-900 rounded-t-2xl p-3.5 space-y-1 border-t border-slate-200 dark:border-slate-800 shadow-2xl">
              <div className="flex items-center justify-between px-1 pb-2 mb-1 border-b border-slate-100 dark:border-slate-800">
                <span className="font-display font-bold text-sm">Menu</span>
                <button type="button" onClick={() => setMoreMenuOpen(false)} className="p-1 rounded-lg text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'groups', label: `Group Chats${groupUnreadTotal ? ` (${groupUnreadTotal})` : ''}`, icon: Users },
                    { id: 'members', label: 'Members', icon: Users },
                    { id: 'tour', label: 'Tour Roadmap', icon: CalendarDays },
                    { id: 'notifications', label: `Alerts${unreadCount ? ` (${unreadCount})` : ''}`, icon: Bell },
                    { id: 'profile', label: 'My Profile', icon: UserIcon },
                    ...(isAdmin ? [{ id: 'admin' as NavTab, label: 'Admin Panel', icon: ShieldCheck }] : []),
                  ] as { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                  >
                    <item.icon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </div>
              <PWAInstallButton variant="menu" className="mt-1.5" />
              <button
                type="button"
                onClick={() => signOut()}
                className="w-full mt-1.5 flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-red-600 dark:text-red-400 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/50"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <TourMateShell />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
