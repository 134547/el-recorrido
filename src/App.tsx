import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Images,
  Camera,
  MessageCircle,
  Users,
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
import { SnapCameraView } from './components/SnapCameraView.tsx';
import { ChatView } from './components/ChatView.tsx';
import { MembersAndProfileView } from './components/MembersAndProfileView.tsx';
import { TourDetailsView } from './components/TourDetailsView.tsx';
import { NotificationsView } from './components/NotificationsView.tsx';
import { AdminPanelView } from './components/AdminPanelView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import type { NavTab } from './types/index.ts';

const TAB_TITLES: Record<NavTab, string> = {
  dashboard: 'Home',
  gallery: 'Gallery',
  camera: 'Camera',
  chat: 'Direct Chat',
  groups: 'Group Chats',
  members: 'Members',
  tour: 'Tour Plan',
  notifications: 'Alerts',
  profile: 'My Profile',
  admin: 'Admin Panel',
};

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
      <div className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center gap-3 text-slate-500">
        <TourMateLogo className="w-10 h-10" textClass="text-xl text-slate-900 dark:text-white" />
        <Loader2 className="w-5 h-5 animate-spin text-emerald-500" />
      </div>
    );
  }

  // Unauthenticated experience: open directly in View-Only Guest App; show Login screen only when clicked
  if (!firebaseUser) {
    if (loginOpen) {
      return (
        <div className="min-h-screen w-full flex flex-col bg-slate-950">
          <OfflineIndicator />
          <SplashScreen
            onOpenPublicGallery={() => setLoginOpen(false)}
            guestGalleryEnabled={settings.guestGalleryEnabled}
          />
        </div>
      );
    }

    const guestTab: NavTab =
      tab === 'gallery' || tab === 'camera' || tab === 'tour' || tab === 'dashboard'
        ? tab
        : 'dashboard';

    const guestTabs: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
      { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
      ...(settings.guestGalleryEnabled
        ? [{ id: 'gallery' as NavTab, label: 'Gallery', icon: Images }]
        : []),
      { id: 'camera', label: 'Camera', icon: Camera },
      { id: 'tour', label: 'Plan', icon: CalendarDays },
    ];

    return (
      <div className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white flex flex-col relative">
        <OfflineIndicator />
        <header className="sticky top-0 z-30 h-12 lg:h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
          <div className="h-full w-full max-w-[1440px] mx-auto px-3 sm:px-5 lg:px-8 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => handleNavigate('dashboard')}
                className="flex items-center gap-1.5 min-w-0 shrink-0"
              >
                <TourMateLogo className="w-7 h-7 lg:w-8 lg:h-8" textClass="text-sm lg:text-base" />
              </button>
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300 shrink-0">
                <Eye className="w-3 h-3" />
                View only
              </span>
            </div>

            {/* Desktop Guest Navigation Links */}
            <nav className="hidden lg:flex items-center gap-6 text-sm font-medium">
              {guestTabs.map((item) => {
                const active = guestTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                      active
                        ? 'text-emerald-600 dark:text-emerald-400 border-emerald-600 dark:border-emerald-400 font-semibold'
                        : 'text-slate-600 dark:text-slate-300 border-transparent hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <PWAInstallButton variant="compact" />
              <button
                type="button"
                onClick={toggleTheme}
                className="p-1.5 lg:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                title="Toggle theme"
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setLoginOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 lg:px-4 py-1.5 lg:py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                title="Login"
              >
                <LogIn className="w-3.5 h-3.5" />
                Login
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-2.5 sm:px-5 lg:px-8 py-3 lg:py-6 pb-20 lg:pb-10 overflow-x-hidden">
          {guestTab === 'dashboard' && (
            <DashboardView
              isGuestMode
              onRequestLogin={() => setLoginOpen(true)}
              onNavigate={(next) => {
                if (next === 'gallery' || next === 'camera' || next === 'tour' || next === 'dashboard') {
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
          {guestTab === 'camera' && (
            <SnapCameraView
              isGuestMode
              onRequestLogin={() => setLoginOpen(true)}
              onOpenGallery={() =>
                settings.guestGalleryEnabled ? handleNavigate('gallery') : setLoginOpen(true)
              }
            />
          )}
          {guestTab === 'tour' && (
            <TourDetailsView
              isGuestMode
              onRequestLogin={() => setLoginOpen(true)}
              onNavigate={(next) => {
                if (next === 'camera' || next === 'tour' || next === 'dashboard' || next === 'gallery') {
                  handleNavigate(next);
                } else {
                  setLoginOpen(true);
                }
              }}
            />
          )}

          {/* Subtle notice reminding guests what stays private */}
          <div className="mt-4 p-3 lg:px-4 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-2 min-w-0">
              <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">Chats, members, budget &amp; uploads require login.</span>
            </span>
            <button
              type="button"
              onClick={() => setLoginOpen(true)}
              className="text-emerald-600 dark:text-emerald-400 font-bold whitespace-nowrap shrink-0"
            >
              Login
            </button>
          </div>
        </main>

        {/* Mobile Bottom Tab Bar */}
        <nav
          className={`lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 pb-safe bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid ${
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
    );
  }

  const bottomTabs: { id: NavTab | 'more'; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    { id: 'gallery', label: 'Gallery', icon: Images },
    { id: 'camera', label: 'Camera', icon: Camera },
    { id: 'chat', label: 'Chat', icon: MessageCircle },
    { id: 'more', label: 'More', icon: Menu },
  ];

  const sidebarPrimary: {
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    { id: 'gallery', label: 'Gallery', icon: Images },
    { id: 'camera', label: 'Camera', icon: Camera },
    { id: 'chat', label: 'Direct Chat', icon: MessageCircle, badge: dmUnreadTotal },
    { id: 'groups', label: 'Group Chats', icon: Users, badge: groupUnreadTotal },
    { id: 'tour', label: 'Tour Plan', icon: CalendarDays },
    { id: 'members', label: 'Members', icon: Users },
    { id: 'notifications', label: 'Alerts', icon: Bell, badge: unreadCount },
    { id: 'profile', label: 'My Profile', icon: UserIcon },
    ...(isAdmin ? [{ id: 'admin' as NavTab, label: 'Admin Panel', icon: ShieldCheck }] : []),
  ];

  return (
    <div className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white flex relative">
      <OfflineIndicator />

      {/* Desktop Sticky Sidebar Navigation (lg+) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 xl:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
        <div className="h-14 px-4 flex items-center border-b border-slate-200/80 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            className="flex items-center gap-2 min-w-0"
          >
            <TourMateLogo className="w-8 h-8" textClass="text-base" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {sidebarPrimary.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <item.icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shrink-0">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2 shrink-0">
          <PWAInstallButton variant="menu" />
          <div className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60">
            <button
              type="button"
              onClick={() => handleNavigate('profile')}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
            >
              <UserAvatar src={profile?.photoURL} name={profile?.displayName || 'M'} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold truncate">{profile?.displayName || 'Member'}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {isAdmin ? 'Super Admin' : `@${profile?.username || 'member'}`}
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => signOut()}
              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
              title="Sign Out"
              aria-label="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column (Mobile full-width / Desktop beside sidebar) */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Mobile Top Header (< lg) */}
        <header className="lg:hidden sticky top-0 z-30 h-11 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-2.5 flex items-center justify-between gap-2">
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
                className={`px-2 py-1 rounded-lg transition-colors inline-flex items-center gap-1 text-[10px] font-bold ${
                  tab === 'admin'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                }`}
                aria-label="Super Admin"
                title="Super Admin Panel"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Admin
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

        {/* Desktop Compact Top Bar (lg+) */}
        <header className="hidden lg:flex sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-6 xl:px-8 items-center justify-between gap-4 shrink-0">
          <h1 className="font-display font-bold text-lg text-slate-900 dark:text-white tracking-tight whitespace-nowrap truncate">
            {TAB_TITLES[tab]}
          </h1>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Toggle theme"
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('notifications')}
              className="relative p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Notifications"
              title="Alerts"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-blue-600" />
              )}
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('profile')}
              className="flex items-center gap-2 pl-2 pr-1 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Profile"
            >
              <UserAvatar src={profile?.photoURL} name={profile?.displayName || 'M'} size="xs" />
            </button>
          </div>
        </header>

        {/* Active View Content — responsive full-width desktop & compact phone */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-2 sm:px-4 lg:px-6 xl:px-8 py-2.5 lg:py-5 pb-16 lg:pb-8 overflow-x-hidden">
          {tab === 'dashboard' && <DashboardView onNavigate={handleNavigate} />}
          {tab === 'gallery' && <GalleryView initialPhotoId={initialPhotoId} />}
          {tab === 'camera' && <SnapCameraView onOpenGallery={() => handleNavigate('gallery')} />}
          {tab === 'chat' && <ChatView mode="dm" />}
          {tab === 'groups' && <ChatView mode="group" />}
          {tab === 'members' && <MembersAndProfileView mode="members" onNavigate={handleNavigate} />}
          {tab === 'profile' && <MembersAndProfileView mode="profile" onNavigate={handleNavigate} />}
          {tab === 'tour' && <TourDetailsView onNavigate={handleNavigate} />}
          {tab === 'notifications' && <NotificationsView onNavigate={handleNavigate} />}
          {tab === 'admin' && <AdminPanelView />}
        </main>

        {/* Mobile Fixed Bottom Tab Bar (< lg) */}
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 pb-safe bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5">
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

        {/* Mobile "More" Bottom Sheet */}
        {moreMenuOpen && (
          <div className="lg:hidden fixed inset-0 z-40 flex justify-center items-end">
            <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMoreMenuOpen(false)} />
            <div className="relative z-10 w-full max-w-[480px] bg-white dark:bg-slate-900 rounded-t-2xl p-3.5 space-y-1 border-t border-slate-200 dark:border-slate-800 shadow-2xl">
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
