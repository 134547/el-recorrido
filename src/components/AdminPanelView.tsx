import React, { useEffect, useState, useMemo } from 'react';
import {
  LayoutDashboard,
  Users,
  Images,
  CalendarDays,
  Megaphone,
  Sparkles,
  Settings,
  ShieldCheck,
  HardDrive,
  Globe,
  Lock,
  Trash2,
  Plus,
  Check,
  Loader2,
  RefreshCw,
  UserPlus,
  KeyRound,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import {
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  limit,
  where,
} from '../lib/firestoreBridge.ts';
import { db, getAuthBearerHeaders } from '../lib/firebase.ts';
import { apiDelete, apiPost } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  DEFAULT_TOUR_ID,
  initializeWayanadTourData,
  logActivity,
  createNotification,
} from '../lib/tourService.ts';
import { formatBytes, formatRelativeTime } from '../lib/files.ts';
import { UserAvatar, SafeMediaImage } from './BrandMark.tsx';
import { CloudStorageAdminSection } from './CloudStorageAdminSection.tsx';
import { AdminUserCredentialsSection } from './AdminUserCredentialsSection.tsx';
import type {
  UserProfile,
  MediaItem,
  Album,
  FaceProfile,
  Tour,
  ItineraryItem,
  Announcement,
  ActivityLog,
  Group,
  AppSettings,
} from '../types/index.ts';

type AdminSection =
  | 'overview'
  | 'members'
  | 'credentials'
  | 'gallery'
  | 'faces'
  | 'tours'
  | 'announcements'
  | 'storage'
  | 'settings';

export function AdminPanelView() {
  const { firebaseUser, profile, isAdmin, settings, onlineUids, adminUsername, databaseStatus, storageStatus } = useAuth();
  const [section, setSection] = useState<AdminSection>('members');

  const [members, setMembers] = useState<UserProfile[]>([]);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [faces, setFaces] = useState<FaceProfile[]>([]);
  const [tours, setTours] = useState<Tour[]>([]);
  const [itinerary, setItinerary] = useState<ItineraryItem[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [activities, setActivities] = useState<ActivityLog[]>([]);
  const [storageStats, setStorageStats] = useState<{ totalBytes: number; fileCount: number } | null>(null);
  const [loginLogs, setLoginLogs] = useState<Array<{
    id?: string;
    username: string;
    display_name: string;
    role: string;
    status: 'success' | 'failed' | 'blocked';
    reason?: string;
    logged_in_at: string;
  }>>([]);
  const [loginLogsSource, setLoginLogsSource] = useState<'supabase' | 'local'>('local');
  const [sbCheckMsg, setSbCheckMsg] = useState<string | null>(null);
  const [sbChecking, setSbChecking] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Add User (Username + Password) form — Super Admin only
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberUser, setNewMemberUser] = useState('');
  const [newMemberPhone, setNewMemberPhone] = useState('');
  const [newMemberPass, setNewMemberPass] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<'member' | 'super_admin'>('member');
  const [resetUid, setResetUid] = useState<string | null>(null);
  const [resetPass, setResetPass] = useState('');
  const [showResetPass, setShowResetPass] = useState(true);
  // Newly created/changed passwords kept strictly in JS memory for this Super Admin session only
  const [sessionPasswords, setSessionPasswords] = useState<Record<string, string>>({});

  const activeTourId = settings.activeTourId || DEFAULT_TOUR_ID;

  // Editable settings state
  const [draftSettings, setDraftSettings] = useState<AppSettings>(settings);
  useEffect(() => {
    setDraftSettings(settings);
  }, [settings]);

  // Add Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPriority, setAnnPriority] = useState<Announcement['priority']>('normal');
  const [notifyMembers, setNotifyMembers] = useState(true);

  // Add Itinerary form
  const [itinDay, setItinDay] = useState(1);
  const [itinTime, setItinTime] = useState('09:00 AM');
  const [itinTitle, setItinTitle] = useState('');
  const [itinLocation, setItinLocation] = useState('');
  const [itinCategory, setItinCategory] = useState<ItineraryItem['category']>('attraction');

  // Active tour edit
  const activeTour = useMemo(() => tours.find((t) => t.id === activeTourId) || tours[0] || null, [tours, activeTourId]);
  const [tourTitle, setTourTitle] = useState('');
  const [tourProgress, setTourProgress] = useState(0);
  const [tourStatus, setTourStatus] = useState<Tour['status']>('upcoming');
  const [tourBudget, setTourBudget] = useState(84000);
  useEffect(() => {
    if (activeTour) {
      setTourTitle(activeTour.title);
      setTourProgress(activeTour.progress);
      setTourStatus(activeTour.status);
      setTourBudget(activeTour.totalBudget || 84000);
    }
  }, [activeTour]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  };

  useEffect(() => {
    if (!isAdmin) return;
    const unsubs = [
      onSnapshot(query(collection(db, 'users'), where('status', 'in', ['active', 'inactive']), limit(100)), (s) =>
        setMembers(s.docs.map((d) => ({ ...(d.data() as UserProfile), uid: d.id }))),
      ),
      onSnapshot(query(collection(db, 'media'), limit(120)), (s) =>
        setMedia(s.docs.map((d) => ({ ...(d.data() as MediaItem), id: d.id })).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))),
      ),
      onSnapshot(query(collection(db, 'albums'), limit(50)), (s) =>
        setAlbums(s.docs.map((d) => ({ ...(d.data() as Album), id: d.id }))),
      ),
      onSnapshot(query(collection(db, 'groups'), limit(50)), (s) =>
        setGroups(s.docs.map((d) => ({ ...(d.data() as Group), id: d.id }))),
      ),
      onSnapshot(query(collection(db, 'faceProfiles'), limit(100)), (s) =>
        setFaces(s.docs.map((d) => ({ ...(d.data() as FaceProfile), id: d.id }))),
      ),
      onSnapshot(query(collection(db, 'tours'), limit(30)), (s) =>
        setTours(s.docs.map((d) => ({ ...(d.data() as Tour), id: d.id }))),
      ),
      onSnapshot(query(collection(db, 'tours', activeTourId, 'itinerary'), where('tourId', '==', activeTourId)), (s) =>
        setItinerary(s.docs.map((d) => ({ ...(d.data() as ItineraryItem), id: d.id })).sort((a, b) => a.order - b.order)),
      ),
      onSnapshot(query(collection(db, 'tours', activeTourId, 'announcements'), where('tourId', '==', activeTourId)), (s) =>
        setAnnouncements(s.docs.map((d) => ({ ...(d.data() as Announcement), id: d.id })).sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
      ),
      onSnapshot(query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(25)), (s) =>
        setActivities(s.docs.map((d) => ({ ...(d.data() as ActivityLog), id: d.id }))),
      ),
    ];

    const fetchLoginLogs = async () => {
      try {
        const headers = await getAuthBearerHeaders();
        const res = await fetch('/api/admin/login-logs', { headers });
        if (res.ok) {
          const data = (await res.json()) as { source?: 'supabase' | 'local'; logs?: typeof loginLogs };
          setLoginLogsSource(data.source === 'supabase' ? 'supabase' : 'local');
          setLoginLogs(Array.isArray(data.logs) ? data.logs : []);
        }
      } catch {
        // Optional logs
      }
    };

    (async () => {
      try {
        const headers = await getAuthBearerHeaders();
        const res = await fetch('/api/storage/stats', { headers });
        if (res.ok) setStorageStats(await res.json());
      } catch {
        // Optional stats
      }
      await fetchLoginLogs();
    })();

    return () => unsubs.forEach((u) => u());
  }, [isAdmin, activeTourId]);

  const activityChartData = useMemo(() => {
    const buckets: Record<string, number> = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      const key = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      buckets[key] = 0;
    }
    for (const a of activities) {
      const key = new Date(a.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      if (key in buckets) buckets[key] += 1;
    }
    for (const m of media) {
      const key = new Date(m.uploadedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      if (key in buckets) buckets[key] += 1;
    }
    return Object.entries(buckets).map(([day, count]) => ({ day, count }));
  }, [activities, media]);

  const storageQuotaBytes = (settings.storageQuotaMb || 2048) * 1024 * 1024;
  const usedBytes = storageStats?.totalBytes || 0;
  const storagePct = Math.min(100, Math.round((usedBytes / Math.max(1, storageQuotaBytes)) * 100));
  const activeMembersPct = members.length > 0 ? Math.round((members.filter((m) => m.status === 'active').length / members.length) * 100) : 100;

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto py-20 text-center space-y-3">
        <ShieldCheck className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600" />
        <h2 className="font-display font-bold text-xl text-slate-900 dark:text-white">
          Super Admin Access Only
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          This console is restricted to authorized TourMate organizers.
        </p>
      </div>
    );
  }

  const saveSettings = async (patch: Partial<AppSettings>) => {
    setBusy(true);
    try {
      const next: AppSettings = {
        ...draftSettings,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'settings', 'global'), next);
      setDraftSettings(next);
      showToast('Global settings saved.');
    } finally {
      setBusy(false);
    }
  };

  const toggleMemberStatus = async (m: UserProfile) => {
    if (m.uid === firebaseUser?.uid) return;
    await updateDoc(doc(db, 'users', m.uid), {
      status: m.status === 'active' ? 'inactive' : 'active',
      updatedAt: new Date().toISOString(),
    });
    showToast(`Updated status for ${m.displayName}.`);
  };

  const toggleMemberRole = async (m: UserProfile) => {
    if (m.uid === firebaseUser?.uid) return;
    const nextRole = m.role === 'super_admin' ? 'member' : 'super_admin';
    await updateDoc(doc(db, 'users', m.uid), {
      role: nextRole,
      updatedAt: new Date().toISOString(),
    });
    if (nextRole === 'super_admin') {
      await setDoc(doc(db, 'admins', m.uid), {
        uid: m.uid,
        email: '',
        grantedAt: new Date().toISOString(),
      });
    } else {
      await deleteDoc(doc(db, 'admins', m.uid)).catch(() => {});
    }
    showToast(`${m.displayName} is now ${nextRole === 'super_admin' ? 'Super Admin' : 'Member'}.`);
  };

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newMemberName.trim().length < 2 || newMemberUser.trim().length < 3 || newMemberPass.length < 6) {
      showToast('Fill name, username (3+ chars), and password (6+ chars).');
      return;
    }
    setBusy(true);
    try {
      const created = await apiPost<{ profile?: { uid?: string } }>('/api/admin/users', {
        displayName: newMemberName.trim(),
        username: newMemberUser.trim(),
        phone: newMemberPhone.trim(),
        password: newMemberPass,
        role: newMemberRole,
      });
      if (created?.profile?.uid) {
        const savedPass = newMemberPass;
        const savedUid = created.profile.uid;
        setSessionPasswords((prev) => ({ ...prev, [savedUid]: savedPass }));
      }
      setNewMemberName('');
      setNewMemberUser('');
      setNewMemberPhone('');
      setNewMemberPass('');
      setNewMemberRole('member');
      showToast('User account created! View it in the User tab.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create user.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (uid: string) => {
    if (resetPass.length < 6) {
      showToast('New password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      const nextPass = resetPass;
      await apiPost(`/api/admin/users/${encodeURIComponent(uid)}/reset-password`, { password: nextPass });
      setSessionPasswords((prev) => ({ ...prev, [uid]: nextPass }));
      setResetUid(null);
      setResetPass('');
      showToast('Password updated! View & copy it in the User tab.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUser = async (m: UserProfile) => {
    if (m.uid === firebaseUser?.uid) return;
    setBusy(true);
    try {
      await apiDelete(`/api/admin/users/${encodeURIComponent(m.uid)}`);
      showToast(`Deleted user @${m.username}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete user.');
    } finally {
      setBusy(false);
    }
  };

  const toggleMediaVisibility = async (m: MediaItem) => {
    await updateDoc(doc(db, 'media', m.id), { isPublic: !m.isPublic });
    if (m.fileId) {
      const headers = await getAuthBearerHeaders();
      fetch(`/api/media/${encodeURIComponent(m.fileId)}/visibility`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ isPublic: !m.isPublic }),
      }).catch(() => {});
    }
    showToast(`Media marked ${!m.isPublic ? 'Public' : 'Private'}.`);
  };

  const deleteMediaForever = async (m: MediaItem) => {
    await deleteDoc(doc(db, 'media', m.id));
    if (m.fileId) {
      const headers = await getAuthBearerHeaders();
      fetch(`/api/media/${encodeURIComponent(m.fileId)}`, { method: 'DELETE', headers }).catch(() => {});
    }
    showToast('Media permanently removed.');
  };

  const toggleAlbumVisibility = async (a: Album) => {
    await updateDoc(doc(db, 'albums', a.id), { isPublic: !a.isPublic });
    showToast(`Album "${a.name}" marked ${!a.isPublic ? 'Public' : 'Private'}.`);
  };

  const approveFace = async (f: FaceProfile) => {
    await updateDoc(doc(db, 'faceProfiles', f.id), { approvedByAdmin: true, isUnknown: false });
    showToast(`Approved face profile for ${f.displayName}.`);
  };

  const deleteFace = async (id: string) => {
    await deleteDoc(doc(db, 'faceProfiles', id));
    showToast('Face profile deleted.');
  };

  const handleSaveTour = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTour) return;
    await updateDoc(doc(db, 'tours', activeTour.id), {
      title: tourTitle.trim().slice(0, 120),
      status: tourStatus,
      totalBudget: Math.max(0, Number(tourBudget) || 0),
      updatedAt: new Date().toISOString(),
    });
    showToast('Active tour updated.');
  };

  const handleAddItinerary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itinTitle.trim()) return;
    await addDoc(collection(db, 'tours', activeTourId, 'itinerary'), {
      tourId: activeTourId,
      day: Math.max(1, Math.min(30, Number(itinDay) || 1)),
      dateLabel: `Day ${itinDay}`,
      time: itinTime.trim().slice(0, 30) || '09:00 AM',
      title: itinTitle.trim().slice(0, 120),
      location: itinLocation.trim().slice(0, 160),
      category: itinCategory,
      completed: false,
      order: itinerary.length + 1,
      updatedAt: new Date().toISOString(),
    });
    setItinTitle('');
    setItinLocation('');
    showToast('Itinerary item added.');
  };

  const handlePostAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !annTitle.trim() || !annBody.trim()) return;
    await addDoc(collection(db, 'tours', activeTourId, 'announcements'), {
      tourId: activeTourId,
      title: annTitle.trim().slice(0, 140),
      body: annBody.trim().slice(0, 2000),
      priority: annPriority,
      authorId: firebaseUser.uid,
      authorName: profile?.displayName || 'Admin',
      createdAt: new Date().toISOString(),
    });
    await logActivity(firebaseUser.uid, profile?.displayName || 'Admin', `Posted announcement: "${annTitle.trim()}"`, 'announcement', profile?.photoURL);
    if (notifyMembers) {
      await Promise.all(
        members
          .filter((m) => m.status === 'active')
          .map((m) =>
            createNotification(m.uid, annTitle.trim(), annBody.trim(), 'announcement', 'dashboard'),
          ),
      );
    }
    setAnnTitle('');
    setAnnBody('');
    showToast('Announcement published.');
  };

  const handleBootstrapTrip = async () => {
    if (!firebaseUser) return;
    setBusy(true);
    try {
      await initializeWayanadTourData(
        firebaseUser.uid,
        profile?.displayName || 'Admin',
        profile?.photoURL,
      );
      showToast('Wayanad trip data initialized!');
    } finally {
      setBusy(false);
    }
  };

  const handleTestSupabase = async () => {
    setSbChecking(true);
    setSbCheckMsg(null);
    try {
      const headers = await getAuthBearerHeaders();
      const res = await fetch('/api/admin/database-status', { headers });
      if (!res.ok) {
        setSbCheckMsg('Could not check status.');
        return;
      }
      const data = (await res.json()) as {
        supabaseConfigured?: boolean;
        supabaseCheck?: { ready: boolean; missingTables: string[]; error?: string } | null;
      };
      if (!data.supabaseConfigured) {
        setSbCheckMsg('Add SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY in Settings -> Secrets.');
      } else if (data.supabaseCheck?.ready) {
        setSbCheckMsg('All 4 tables ready (app_users, app_documents, login_logs, user_sessions).');
      } else if (data.supabaseCheck?.missingTables?.length) {
        setSbCheckMsg(`Missing tables: ${data.supabaseCheck.missingTables.join(', ')}. Run supabase/schema.sql.`);
      } else {
        setSbCheckMsg(data.supabaseCheck?.error || 'Supabase not reachable.');
      }
    } catch {
      setSbCheckMsg('Network error checking Supabase.');
    } finally {
      setSbChecking(false);
    }
  };

  const navItems: { id: AdminSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'members', label: 'Users', icon: Users },
    { id: 'credentials', label: 'User', icon: KeyRound },
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'gallery', label: 'Gallery', icon: Images },
    { id: 'faces', label: 'AI Faces', icon: Sparkles },
    { id: 'tours', label: 'Tours & Plan', icon: CalendarDays },
    { id: 'announcements', label: 'Announcements', icon: Megaphone },
    { id: 'storage', label: 'Storage', icon: HardDrive },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="space-y-3 pb-6">
      {toast && (
        <div className="fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-medium shadow-lg flex items-center gap-1.5 whitespace-nowrap">
          <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-white" />
          {toast}
        </div>
      )}

      {/* Compact Dark Admin Top Bar & Horizontal Scroll Tabs */}
      <div className="bg-slate-900 text-white rounded-xl p-2.5 shadow-sm space-y-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-md bg-emerald-500 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-3.5 h-3.5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="font-display font-bold text-xs leading-tight">Super Admin</p>
              <p className="text-[9px] text-slate-400 truncate">Afnan Friends Control</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSection('members')}
            className="px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold inline-flex items-center gap-1 shrink-0"
          >
            <UserPlus className="w-3 h-3" />
            + User
          </button>
        </div>

        <nav className="flex gap-1 overflow-x-auto pb-0.5">
          {navItems.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-semibold whitespace-nowrap transition-colors shrink-0 ${
                  active
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-300 bg-slate-800/70 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <item.icon className="w-3 h-3 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Main Panel Content */}
      <div className="space-y-3">
        {/* OVERVIEW */}
        {section === 'overview' && (
          <>
            <button
              type="button"
              onClick={() => setSection('members')}
              className="w-full p-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-between gap-2 shadow-sm transition-colors"
            >
              <div className="flex items-center gap-2.5 text-left">
                <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold leading-tight">Create User (Username &amp; Password)</p>
                  <p className="text-[10px] text-emerald-100 leading-tight">Manage &amp; add members directly from Users section</p>
                </div>
              </div>
              <Plus className="w-4 h-4 shrink-0" />
            </button>

            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Members', value: members.length, icon: Users, color: 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60' },
                { label: 'Photos', value: media.filter((m) => !m.isDeleted).length, icon: Images, color: 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60' },
                { label: 'Groups', value: groups.length, icon: Megaphone, color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60' },
                { label: 'Active', value: `${activeMembersPct}%`, icon: ShieldCheck, color: 'text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/60' },
              ].map((k) => (
                <div key={k.label} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 shadow-xs flex items-center gap-2.5">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${k.color}`}>
                    <k.icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums leading-none">{k.value}</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{k.label}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Storage Usage */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3 shadow-xs space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-blue-600" />
                  Storage Usage
                </span>
                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatBytes(usedBytes)} / {settings.storageQuotaMb || 2048} MB ({storagePct}%)
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${Math.max(2, storagePct)}%` }} />
              </div>
            </div>

            {/* Tour Activity Chart */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3 shadow-xs space-y-2">
              <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-white">Tour Activity (Last 7 Days)</h3>
              <div className="h-40 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={activityChartData}>
                    <defs>
                      <linearGradient id="tmActivity" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} width={22} />
                    <Tooltip />
                    <Area type="monotone" dataKey="count" stroke="#10B981" strokeWidth={2} fill="url(#tmActivity)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Recent Activity */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3 shadow-xs space-y-2">
              <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-white">Recent Activity</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {activities.slice(0, 6).map((a) => (
                  <div key={a.id} className="py-1.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <UserAvatar src={a.actorPhoto} name={a.actorName} size="xs" />
                      <p className="text-[11px] text-slate-700 dark:text-slate-300 truncate">
                        <span className="font-semibold text-slate-900 dark:text-white">{a.actorName}</span> {a.action}
                      </p>
                    </div>
                    <span className="text-[9px] text-slate-400 shrink-0">{formatRelativeTime(a.createdAt)}</span>
                  </div>
                ))}
                {activities.length === 0 && (
                  <p className="text-[11px] text-slate-400 py-3 text-center">No recorded activity yet.</p>
                )}
              </div>
            </div>
          </>
        )}

          {/* USERS (Super Admin Creates Accounts Only) */}
          {section === 'members' && (
            <div className="space-y-3">
              {/* Create User Account */}
              <form
                onSubmit={handleCreateMember}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 shadow-xs space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <UserPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                      Create User Account
                    </h3>
                  </div>
                  <span className="text-[10px] font-medium text-slate-400">Admin Only</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Public sign-up is turned off. Create usernames &amp; passwords here for your tour crew.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newMemberName}
                    onChange={(e) => setNewMemberName(e.target.value)}
                    placeholder="Full name"
                    required
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                  />
                  <input
                    type="text"
                    value={newMemberUser}
                    onChange={(e) => setNewMemberUser(e.target.value)}
                    placeholder="Username (min 3)"
                    autoCapitalize="none"
                    required
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                  />
                  <input
                    type="password"
                    value={newMemberPass}
                    onChange={(e) => setNewMemberPass(e.target.value)}
                    placeholder="Password (min 6)"
                    autoComplete="new-password"
                    required
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                  />
                  <input
                    type="tel"
                    value={newMemberPhone}
                    onChange={(e) => setNewMemberPhone(e.target.value)}
                    placeholder="Phone (optional)"
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                  />
                  <select
                    value={newMemberRole}
                    onChange={(e) => setNewMemberRole(e.target.value as 'member' | 'super_admin')}
                    className="col-span-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                  >
                    <option value="member">Role: Member</option>
                    <option value="super_admin">Role: Super Admin</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create User
                </button>
              </form>

              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
                <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                      All Users ({members.length})
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Reset passwords, change role, pause, or remove users.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('credentials')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 shrink-0"
                  >
                    <KeyRound className="w-3 h-3" />
                    User Passwords
                  </button>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {members.map((m) => (
                    <div key={m.uid} className="p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <UserAvatar src={m.photoURL} name={m.displayName} size="sm" online={onlineUids.has(m.uid)} />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{m.displayName}</p>
                            <p className="text-[10px] text-slate-400 truncate">
                              @{m.username} · {m.role === 'super_admin' ? 'Admin' : 'Member'} ·{' '}
                              <span className={m.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}>
                                {m.status}
                              </span>
                            </p>
                          </div>
                        </div>
                        {m.uid !== firebaseUser?.uid && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setResetUid(resetUid === m.uid ? null : m.uid);
                                setResetPass('');
                              }}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                              title="Reset Password"
                            >
                              <KeyRound className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleMemberRole(m)}
                              className="text-[10px] font-semibold px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              {m.role === 'super_admin' ? 'Demote' : 'Admin'}
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleMemberStatus(m)}
                              className="text-[10px] font-semibold px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              {m.status === 'active' ? 'Pause' : 'Enable'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(m)}
                              disabled={busy}
                              className="p-1.5 rounded-lg border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/40"
                              title="Delete User"
                            >
                              <Trash2 className="w-3 h-3 text-red-500" />
                            </button>
                          </div>
                        )}
                      </div>
                      {resetUid === m.uid && (
                        <div className="flex items-center gap-1.5 pt-1">
                          <div className="relative flex-1">
                            <input
                              type={showResetPass ? 'text' : 'password'}
                              value={resetPass}
                              onChange={(e) => setResetPass(e.target.value)}
                              placeholder="New password (6+ chars)"
                              autoComplete="new-password"
                              className="w-full pl-2.5 pr-8 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => setShowResetPass((v) => !v)}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                              title={showResetPass ? 'Hide password' : 'Show password'}
                              aria-label="Toggle password visibility"
                            >
                              {showResetPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleResetPassword(m.uid)}
                            className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-bold"
                          >
                            Save
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent Login Activity (Supabase / Local fallback) */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 shadow-xs space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                    <h3 className="font-display font-bold text-xs text-slate-900 dark:text-white truncate">
                      Login Activity ({loginLogs.length})
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full ${
                      loginLogsSource === 'supabase'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                    }`}>
                      {loginLogsSource === 'supabase' ? 'Supabase' : 'Local'}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const headers = await getAuthBearerHeaders();
                          const res = await fetch('/api/admin/login-logs', { headers });
                          if (res.ok) {
                            const data = (await res.json()) as { source?: 'supabase' | 'local'; logs?: typeof loginLogs };
                            setLoginLogsSource(data.source === 'supabase' ? 'supabase' : 'local');
                            setLoginLogs(Array.isArray(data.logs) ? data.logs : []);
                          }
                        } catch {
                          // ignore
                        }
                      }}
                      className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                      title="Refresh login logs"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {loginLogs.length === 0 ? (
                  <p className="text-[11px] text-slate-400 py-2 text-center">No logins recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
                    {loginLogs.slice(0, 20).map((log, idx) => (
                      <div key={log.id || `${log.username}-${log.logged_in_at}-${idx}`} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${
                            log.status === 'success'
                              ? 'bg-emerald-500'
                              : log.status === 'blocked'
                                ? 'bg-amber-500'
                                : 'bg-red-500'
                          }`} />
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">
                              {log.display_name || log.username}{' '}
                              <span className="font-normal text-slate-400">@{log.username}</span>
                            </p>
                            <p className="text-[9px] text-slate-500 truncate">
                              {log.role === 'super_admin' ? 'Super Admin' : log.role} · {log.status}
                              {log.reason ? ` (${log.reason})` : ''}
                            </p>
                          </div>
                        </div>
                        <span className="text-[9px] text-slate-400 shrink-0 tabular-nums">
                          {formatRelativeTime(log.logged_in_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* GALLERY & DOWNLOADS */}
          {section === 'gallery' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4">
                <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                  Public Gallery &amp; Download Permissions
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {(
                    [
                      { key: 'guestGalleryEnabled', label: 'Public Guest Gallery Viewing', desc: 'Allow anyone to browse public media without login.' },
                      { key: 'publicDownloadEnabled', label: 'Public Downloads & ZIP', desc: 'Allow visitors to download individual & bulk ZIP files.' },
                      { key: 'originalDownloadEnabled', label: 'Original-Quality Downloads', desc: 'Expose Download Original option alongside HD.' },
                      { key: 'aiFaceRecognitionEnabled', label: 'AI Face Recognition', desc: 'Enable server-side face analysis for consented members.' },
                    ] as const
                  ).map((item) => (
                    <div key={item.key} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{item.label}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{item.desc}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(draftSettings[item.key])}
                        onClick={() => saveSettings({ [item.key]: !draftSettings[item.key] })}
                        className={`relative shrink-0 w-10 h-6 rounded-full transition-colors ${draftSettings[item.key] ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'}`}
                      >
                        <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${draftSettings[item.key] ? 'translate-x-4' : ''}`} />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Max Upload Size (MB, 1–50)
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={draftSettings.maxUploadSizeMb}
                      onChange={(e) => setDraftSettings({ ...draftSettings, maxUploadSizeMb: Math.max(1, Math.min(50, Number(e.target.value) || 25)) })}
                      className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Storage Quota (MB)
                    <input
                      type="number"
                      min={100}
                      value={draftSettings.storageQuotaMb}
                      onChange={(e) => setDraftSettings({ ...draftSettings, storageQuotaMb: Math.max(100, Number(e.target.value) || 2048) })}
                      className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => saveSettings({ maxUploadSizeMb: draftSettings.maxUploadSizeMb, storageQuotaMb: draftSettings.storageQuotaMb })}
                  disabled={busy}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                >
                  <Check className="w-4 h-4" />
                  Save Upload Limits
                </button>
              </div>

              {/* Albums Visibility */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-3">
                <h3 className="font-display font-semibold text-slate-900 dark:text-white">Albums Visibility</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {albums.map((a) => (
                    <div key={a.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{a.name}</p>
                        <p className="text-xs text-slate-400 capitalize">{a.albumType}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleAlbumVisibility(a)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                          a.isPublic
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {a.isPublic ? <Globe className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                        {a.isPublic ? 'Public' : 'Private'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Individual Media Visibility */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-3">
                <h3 className="font-display font-semibold text-slate-900 dark:text-white">Media Items ({media.length})</h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {media.slice(0, 30).map((m) => (
                    <div key={m.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-lg overflow-hidden shrink-0 bg-slate-100 dark:bg-slate-800">
                          <SafeMediaImage src={m.url} alt={m.title || 'Media'} className="w-full h-full object-cover" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{m.title || m.originalName || 'Untitled'}</p>
                          <p className="text-xs text-slate-400">by {m.uploaderName} {m.isDeleted ? '· Trash' : ''}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleMediaVisibility(m)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                            m.isPublic
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {m.isPublic ? <Globe className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                          {m.isPublic ? 'Public' : 'Private'}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteMediaForever(m)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-500"
                          title="Delete permanently"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* AI FACES */}
          {section === 'faces' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4">
              <div>
                <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">AI Face Profiles</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Approve unknown detections or delete private face records.</p>
              </div>
              {faces.length === 0 ? (
                <p className="text-sm text-slate-400 py-8 text-center">No face profiles enrolled or queued yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {faces.map((f) => (
                    <div key={f.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar src={f.photoURL} name={f.displayName} size="md" />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{f.displayName}</p>
                          <p className="text-xs text-slate-400">
                            {f.isUnknown ? 'Unknown detection' : 'Enrolled'} · {f.approvedByAdmin ? 'Approved' : 'Pending approval'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {!f.approvedByAdmin && (
                          <button
                            type="button"
                            onClick={() => approveFace(f)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                          >
                            Approve
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => deleteFace(f.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-500"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TOURS & ITINERARY */}
          {section === 'tours' && (
            <div className="space-y-6">
              {activeTour && (
                <form onSubmit={handleSaveTour} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4">
                  <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">Active Tour Details</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="text-xs font-medium text-slate-500">
                      Tour Title
                      <input type="text" value={tourTitle} onChange={(e) => setTourTitle(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white" />
                    </label>
                    <label className="text-xs font-medium text-slate-500">
                      Status
                      <select value={tourStatus} onChange={(e) => setTourStatus(e.target.value as Tour['status'])} className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white">
                        <option value="upcoming">Upcoming</option>
                        <option value="active">Active</option>
                        <option value="completed">Completed</option>
                        <option value="archived">Archived</option>
                      </select>
                    </label>
                    <label className="text-xs font-medium text-slate-500 sm:col-span-2">
                      Total Budget (₹)
                      <input type="number" min={0} value={tourBudget} onChange={(e) => setTourBudget(Number(e.target.value))} className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white" />
                    </label>
                  </div>
                  <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">
                    <Check className="w-4 h-4" />
                    Save Tour
                  </button>
                </form>
              )}

              <form onSubmit={handleAddItinerary} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-3">
                <h3 className="font-display font-semibold text-slate-900 dark:text-white">Add Itinerary Stop</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input type="number" min={1} max={30} value={itinDay} onChange={(e) => setItinDay(Number(e.target.value))} placeholder="Day" className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white" />
                  <input type="text" value={itinTime} onChange={(e) => setItinTime(e.target.value)} placeholder="09:00 AM" className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white" />
                  <select value={itinCategory} onChange={(e) => setItinCategory(e.target.value as ItineraryItem['category'])} className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white">
                    <option value="attraction">Attraction</option>
                    <option value="departure">Departure</option>
                    <option value="meal">Meal</option>
                    <option value="hotel">Hotel</option>
                    <option value="rest">Rest</option>
                    <option value="return">Return</option>
                  </select>
                  <input type="text" value={itinTitle} onChange={(e) => setItinTitle(e.target.value)} placeholder="Activity title" required className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white" />
                  <input type="text" value={itinLocation} onChange={(e) => setItinLocation(e.target.value)} placeholder="Location" className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white" />
                </div>
                <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold">
                  <Plus className="w-4 h-4" />
                  Add Schedule Item
                </button>
              </form>
            </div>
          )}

          {/* ANNOUNCEMENTS */}
          {section === 'announcements' && (
            <div className="space-y-5">
              <form onSubmit={handlePostAnnouncement} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-3">
                <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">Post Announcement</h2>
                <input type="text" value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} placeholder="Announcement title" required className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white" />
                <textarea value={annBody} onChange={(e) => setAnnBody(e.target.value)} placeholder="Write the update for all members..." rows={3} required className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white resize-none" />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <select value={annPriority} onChange={(e) => setAnnPriority(e.target.value as Announcement['priority'])} className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white">
                      <option value="normal">Normal</option>
                      <option value="important">Important</option>
                      <option value="urgent">Urgent</option>
                    </select>
                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                      <input type="checkbox" checked={notifyMembers} onChange={(e) => setNotifyMembers(e.target.checked)} className="accent-emerald-600" />
                      Notify all active members
                    </label>
                  </div>
                  <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">
                    <Megaphone className="w-4 h-4" />
                    Publish
                  </button>
                </div>
              </form>

              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 shadow-xs">
                {announcements.map((a) => (
                  <div key={a.id} className="p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{a.title}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{a.body}</p>
                      <p className="text-[11px] text-slate-400 mt-1 capitalize">{a.priority} · {formatRelativeTime(a.createdAt)}</p>
                    </div>
                    <button type="button" onClick={() => deleteDoc(doc(db, 'tours', activeTourId, 'announcements', a.id))} className="p-1.5 rounded-lg text-slate-400 hover:text-red-500">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SETTINGS */}
          {section === 'settings' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs flex flex-col gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white">Primary Super Admin</h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Only Super Admin can create, reset, or delete user accounts.
                    </p>
                    <p className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300 mt-1">
                      @{adminUsername}
                    </p>
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs space-y-2.5">
                <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                  Database &amp; Image Storage
                </h2>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1.5 text-xs border border-emerald-500/20">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">Supabase (Primary Cloud DB)</span>
                    <span
                      className={`text-[11px] font-semibold ${
                        databaseStatus?.supabaseReady
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : databaseStatus?.supabaseConfigured
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {databaseStatus?.supabaseReady
                        ? 'Connected'
                        : databaseStatus?.supabaseConfigured
                          ? 'Run SQL Schema'
                          : 'Pending Secrets'}
                    </span>
                  </div>
                  {!databaseStatus?.supabaseConfigured && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      Add <code className="font-mono">SUPABASE_URL</code> and <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> in Settings → Secrets to store all users, logins, chats, tours &amp; settings in Supabase.
                    </p>
                  )}
                  {databaseStatus?.supabaseConfigured && !databaseStatus?.supabaseReady && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 leading-snug">
                      {databaseStatus?.supabaseError || 'Run supabase/schema.sql in Supabase SQL Editor and restart server.'}
                    </p>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={handleTestSupabase}
                      disabled={sbChecking}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3 h-3 ${sbChecking ? 'animate-spin' : ''}`} />
                      Test Supabase
                    </button>
                    {sbCheckMsg && (
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 text-right leading-tight">{sbCheckMsg}</span>
                    )}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">Turso Cloud (Images &amp; Fallback)</span>
                    <span className={`text-[11px] font-semibold ${databaseStatus?.tursoConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                      {databaseStatus?.tursoConfigured ? 'Connected' : 'Pending Secrets'}
                    </span>
                  </div>
                  {!databaseStatus?.tursoConfigured && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      Add <code className="font-mono">TURSO_DATABASE_URL</code> and <code className="font-mono">TURSO_AUTH_TOKEN</code> in Settings → Secrets.
                    </p>
                  )}
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">ImageKit Media CDN</span>
                    <span className={`text-[11px] font-semibold ${storageStatus?.configured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                      {storageStatus?.configured ? 'Connected' : 'Pending Secrets'}
                    </span>
                  </div>
                  {!storageStatus?.configured && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      Add <code className="font-mono">IMAGEKIT_PUBLIC_KEY</code>, <code className="font-mono">IMAGEKIT_PRIVATE_KEY</code>, and <code className="font-mono">IMAGEKIT_URL_ENDPOINT</code> in Settings → Secrets.
                    </p>
                  )}
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs space-y-3">
                <div>
                  <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white">Trip Initialization</h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Reset or bootstrap the starter Wayanad itinerary, route stops, and main trip group.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleBootstrapTrip}
                  disabled={busy}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors disabled:opacity-60"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  Initialize Wayanad Trip Data
                </button>
              </div>
            </div>
          )}

          {section === 'credentials' && (
            <AdminUserCredentialsSection
              sessionPasswords={sessionPasswords}
              onSessionPasswordSaved={(uid, password) =>
                setSessionPasswords((prev) => ({ ...prev, [uid]: password }))
              }
            />
          )}

          {section === 'storage' && <CloudStorageAdminSection />}
        </div>
    </div>
  );
}
