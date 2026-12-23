import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  Search,
  MessageCircle,
  MapPin,
  Sparkles,
  ShieldCheck,
  Camera,
  Check,
  Loader2,
  Mail,
  Phone,
  Calendar,
  AlertCircle,
  Users,
  Edit3,
  X,
  Images,
  Lock,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  deleteDoc,
  onSnapshot,
  query,
  where,
  limit,
} from '../lib/firestoreBridge.ts';
import { db } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { uploadFileWithProgress } from '../lib/uploadClient.ts';
import { formatRelativeTime } from '../lib/files.ts';
import { UserAvatar, SafeMediaImage } from './BrandMark.tsx';
import type { UserProfile, UserPrivateInfo, MediaItem, NavTab } from '../types/index.ts';

interface MembersAndProfileViewProps {
  mode: 'members' | 'profile';
  onNavigate: (tab: NavTab) => void;
}

export function MembersAndProfileView({ mode, onNavigate }: MembersAndProfileViewProps) {
  const { firebaseUser, profile, privateInfo, isAdmin, onlineUids, updateOwnProfile, changeCredentials, settings } = useAuth();

  const [members, setMembers] = useState<UserProfile[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [filterTab, setFilterTab] = useState<'all' | 'online'>('all');
  const [search, setSearch] = useState('');
  const [selectedMember, setSelectedMember] = useState<UserProfile | null>(null);
  const [selectedPrivate, setSelectedPrivate] = useState<UserPrivateInfo | null>(null);
  const [memberPhotos, setMemberPhotos] = useState<MediaItem[]>([]);

  // Own profile editor state
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [username, setUsername] = useState(profile?.username || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [phone, setPhone] = useState(privateInfo?.phone || '');
  const [birthday, setBirthday] = useState(privateInfo?.birthday || '');
  const [emergencyContact, setEmergencyContact] = useState(privateInfo?.emergencyContact || '');
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [myPhotos, setMyPhotos] = useState<MediaItem[]>([]);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  // Change username / password state
  const [curPassword, setCurPassword] = useState('');
  const [nextLoginUsername, setNextLoginUsername] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);
  const [credMsg, setCredMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleChangeCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredMsg(null);
    if (!curPassword) {
      setCredMsg({ type: 'err', text: 'Enter your current password.' });
      return;
    }
    if (!nextLoginUsername.trim() && !nextPassword) {
      setCredMsg({ type: 'err', text: 'Enter a new username or new password.' });
      return;
    }
    if (nextPassword && nextPassword.length < 6) {
      setCredMsg({ type: 'err', text: 'New password must be at least 6 characters.' });
      return;
    }
    setSavingCreds(true);
    try {
      await changeCredentials(curPassword, nextLoginUsername.trim() || undefined, nextPassword || undefined);
      setCurPassword('');
      setNextLoginUsername('');
      setNextPassword('');
      setCredMsg({ type: 'ok', text: 'Login credentials updated.' });
    } catch (err) {
      setCredMsg({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setSavingCreds(false);
    }
  };

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || '');
      setUsername(profile.username || '');
      setBio(profile.bio || '');
    }
  }, [profile]);

  useEffect(() => {
    if (privateInfo) {
      setPhone(privateInfo.phone || '');
      setBirthday(privateInfo.birthday || '');
      setEmergencyContact(privateInfo.emergencyContact || '');
    }
  }, [privateInfo]);

  // Listen to members directory
  useEffect(() => {
    if (!firebaseUser) return;
    const unsub = onSnapshot(
      query(collection(db, 'users'), where('status', 'in', ['active', 'inactive']), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as UserProfile), uid: d.id }))
          .sort((a, b) => a.displayName.localeCompare(b.displayName));
        setMembers(list);
        setLoadingMembers(false);
      },
      () => setLoadingMembers(false),
    );
    return unsub;
  }, [firebaseUser]);

  // Load own uploaded photos in profile mode
  useEffect(() => {
    if (mode !== 'profile' || !firebaseUser) return;
    let active = true;
    (async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'media'), where('uploaderId', '==', firebaseUser.uid), limit(24)),
        );
        if (!active) return;
        const list = snap.docs
          .map((d) => ({ ...(d.data() as MediaItem), id: d.id }))
          .filter((m) => !m.isDeleted)
          .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
        setMyPhotos(list);
      } catch {
        // Ignore gracefully
      }
    })();
    return () => {
      active = false;
    };
  }, [mode, firebaseUser]);

  // Load selected member details (private info ONLY if self or admin)
  useEffect(() => {
    if (!selectedMember || !firebaseUser) {
      setSelectedPrivate(null);
      setMemberPhotos([]);
      return;
    }
    let active = true;
    (async () => {
      if (selectedMember.uid === firebaseUser.uid || isAdmin) {
        try {
          const pSnap = await getDoc(doc(db, 'users', selectedMember.uid, 'private', 'info'));
          if (active && pSnap.exists()) {
            setSelectedPrivate(pSnap.data() as UserPrivateInfo);
          } else if (active) {
            setSelectedPrivate(null);
          }
        } catch {
          if (active) setSelectedPrivate(null);
        }
      } else {
        setSelectedPrivate(null);
      }

      try {
        const mSnap = await getDocs(
          query(collection(db, 'media'), where('uploaderId', '==', selectedMember.uid), limit(12)),
        );
        if (active) {
          setMemberPhotos(
            mSnap.docs
              .map((d) => ({ ...(d.data() as MediaItem), id: d.id }))
              .filter((m) => !m.isDeleted)
              .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)),
          );
        }
      } catch {
        if (active) setMemberPhotos([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedMember, firebaseUser, isAdmin]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (filterTab === 'online' && !onlineUids.has(m.uid) && m.uid !== firebaseUser?.uid) {
        return false;
      }
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.username.toLowerCase().includes(q) ||
        (m.bio || '').toLowerCase().includes(q)
      );
    });
  }, [members, filterTab, search, onlineUids, firebaseUser]);

  const onlineCount = useMemo(
    () => members.filter((m) => onlineUids.has(m.uid) || m.uid === firebaseUser?.uid).length,
    [members, onlineUids, firebaseUser],
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || username.trim().length < 2) {
      setStatusMsg({ type: 'err', text: 'Display name and username (min 2 chars) are required.' });
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    try {
      const safeUsername = username
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_.\-]/g, '')
        .slice(0, 40);
      await updateOwnProfile(
        {
          displayName: displayName.trim().slice(0, 80),
          username: safeUsername.length >= 2 ? safeUsername : profile?.username || 'traveler',
          bio: bio.trim().slice(0, 240),
        },
        {
          phone: phone.trim().slice(0, 32),
          birthday: birthday.trim().slice(0, 32),
          emergencyContact: emergencyContact.trim().slice(0, 160),
        },
      );
      setStatusMsg({ type: 'ok', text: 'Profile and private details saved.' });
    } catch {
      setStatusMsg({ type: 'err', text: 'Could not update profile right now.' });
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    setStatusMsg(null);
    try {
      const uploaded = await uploadFileWithProgress(file, {
        isPublic: true,
        maxSizeMb: Math.min(10, settings.maxUploadSizeMb || 10),
        driveContext: 'profile_photo',
      }).promise;
      await updateOwnProfile({ photoURL: uploaded.url });
      setStatusMsg({ type: 'ok', text: 'Profile photo updated.' });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Avatar upload failed.',
      });
    } finally {
      setUploadingAvatar(false);
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const handleToggleConsent = async (field: 'faceConsent' | 'locationSharingEnabled') => {
    if (!profile || !firebaseUser) return;
    const next = !profile[field];
    try {
      await updateOwnProfile({ [field]: next });
      if (field === 'locationSharingEnabled' && !next) {
        await deleteDoc(doc(db, 'locations', firebaseUser.uid)).catch(() => {});
      }
      setStatusMsg({
        type: 'ok',
        text:
          field === 'faceConsent'
            ? next
              ? 'AI face recognition consent enabled.'
              : 'AI face recognition consent withdrawn.'
            : next
              ? 'Live GPS sharing enabled. Open Live Map to broadcast.'
              : 'Live GPS sharing disabled and pin removed.',
      });
    } catch {
      setStatusMsg({ type: 'err', text: 'Unable to update privacy preference.' });
    }
  };

  if (mode === 'profile') {
    return (
      <div className="max-w-4xl mx-auto space-y-6 pb-8">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              My Profile
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Manage your TourMate profile, private contact info, and consent settings.
            </p>
          </div>
        </div>

        {statusMsg && (
          <div
            className={`px-4 py-3 rounded-xl text-sm flex items-center gap-2 border ${
              statusMsg.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
            }`}
          >
            {statusMsg.type === 'ok' ? <Check className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Profile Identity Card */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div className="relative w-20 h-20 shrink-0">
              <UserAvatar
                src={profile?.photoURL}
                name={profile?.displayName || 'Member'}
                size="xl"
                online
              />
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={uploadingAvatar}
                title="Change profile photo"
                className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shadow-md border-2 border-white dark:border-slate-900 transition-colors"
              >
                {uploadingAvatar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAvatarUpload}
                className="hidden"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white truncate">
                  {profile?.displayName || 'TourMate Member'}
                </h2>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/80">
                  {isAdmin ? 'Super Admin' : 'Member'}
                </span>
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">@{profile?.username}</p>
              <p className="text-sm text-slate-700 dark:text-slate-300 mt-2">{profile?.bio || 'No bio yet.'}</p>
              <p className="text-xs text-slate-400 mt-1.5 font-mono tabular-nums">
                Joined {profile?.joinedAt ? new Date(profile.joinedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Recently'}
              </p>
            </div>
          </div>
        </div>

        {/* Edit Details + Privacy */}
        <div className="space-y-3">
          <form
            onSubmit={handleSaveProfile}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 shadow-xs"
          >
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <Edit3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="font-display font-semibold text-slate-900 dark:text-white">
                Profile &amp; Private Contact Info
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={80}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Username
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  maxLength={40}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Bio
              </label>
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                rows={2}
                maxLength={240}
                placeholder="Share a short line for the Wayanad crew..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40 resize-none"
              />
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-3 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Private Information (visible only to you and Super Admin)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Verified Gmail
                  </label>
                  <input
                    type="email"
                    value={privateInfo?.email || firebaseUser?.email || ''}
                    disabled
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-sm text-slate-500 dark:text-slate-400 cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    maxLength={32}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Birthday
                  </label>
                  <input
                    type="date"
                    value={birthday}
                    onChange={(e) => setBirthday(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Emergency Contact
                  </label>
                  <input
                    type="text"
                    value={emergencyContact}
                    onChange={(e) => setEmergencyContact(e.target.value)}
                    placeholder="Name & phone number"
                    maxLength={160}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Save Changes
              </button>
            </div>
          </form>

          {/* Privacy & Consent Panel */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-xs h-fit">
            <h3 className="font-display font-semibold text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800">
              Privacy &amp; Consent
            </h3>

            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-white">
                    <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    AI Face Recognition
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Allow TourMate to group uploaded tour photos featuring you inside the private gallery.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(profile?.faceConsent)}
                  onClick={() => handleToggleConsent('faceConsent')}
                  className={`relative shrink-0 w-11 h-6 rounded-full transition-colors ${
                    profile?.faceConsent ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      profile?.faceConsent ? 'translate-x-5' : ''
                    }`}
                  />
                </button>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-white">
                    <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Live GPS Sharing
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Strictly opt-in. Share your location with trip members only while the Live Map is active.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(profile?.locationSharingEnabled)}
                  onClick={() => handleToggleConsent('locationSharingEnabled')}
                  className={`relative shrink-0 w-11 h-6 rounded-full transition-colors ${
                    profile?.locationSharingEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      profile?.locationSharingEnabled ? 'translate-x-5' : ''
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>

          {/* Change Login Username / Password */}
          <form
            onSubmit={handleChangeCredentials}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs space-y-2.5"
          >
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Login Username &amp; Password
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Current login username: <strong className="text-slate-800 dark:text-slate-200">@{profile?.username}</strong>
            </p>
            {credMsg && (
              <div
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium ${
                  credMsg.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                }`}
              >
                {credMsg.text}
              </div>
            )}
            <div className="grid grid-cols-1 gap-2">
              <input
                type="password"
                value={curPassword}
                onChange={(e) => setCurPassword(e.target.value)}
                placeholder="Current password"
                autoComplete="current-password"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <input
                type="text"
                value={nextLoginUsername}
                onChange={(e) => setNextLoginUsername(e.target.value)}
                placeholder="New username (optional)"
                autoCapitalize="none"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <input
                type="password"
                value={nextPassword}
                onChange={(e) => setNextPassword(e.target.value)}
                placeholder="New password (min 6 chars, optional)"
                autoComplete="new-password"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={savingCreds}
              className="w-full py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-95 disabled:opacity-60"
            >
              {savingCreds ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              Update Login Details
            </button>
          </form>
        </div>

        {/* My Uploaded Photos */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Images className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              My Uploaded Photos ({myPhotos.length})
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('gallery')}
              className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              Open Gallery
            </button>
          </div>
          {myPhotos.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
              You have not uploaded any photos yet. Head to Gallery to share moments from the trip!
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {myPhotos.slice(0, 8).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onNavigate('gallery')}
                  className="aspect-square rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 group relative"
                >
                  <SafeMediaImage
                    src={m.url}
                    alt={m.title || 'Tour photo'}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // MEMBERS DIRECTORY MODE
  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Members
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">{members.length}</span> registered ·{' '}
            <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-medium">
              {onlineCount} online
            </span>
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search members..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          />
        </div>
      </div>

      {/* All / Online tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setFilterTab('all')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            filterTab === 'all'
              ? 'border-blue-600 text-blue-600 dark:text-blue-400 dark:border-blue-400'
              : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
          }`}
        >
          All Members ({members.length})
        </button>
        <button
          type="button"
          onClick={() => setFilterTab('online')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            filterTab === 'online'
              ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 dark:border-emerald-400'
              : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
          }`}
        >
          Online ({onlineCount})
        </button>
      </div>

      <div className="space-y-3">
        <div>
          {loadingMembers ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
              <span className="text-sm">Loading members...</span>
            </div>
          ) : filteredMembers.length === 0 ? (
            <div className="py-16 text-center bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
              <Users className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
              <p className="text-sm text-slate-500 dark:text-slate-400">No members match your filter.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              {filteredMembers.map((m) => {
                const isOnline = onlineUids.has(m.uid) || m.uid === firebaseUser?.uid;
                const isSelected = selectedMember?.uid === m.uid;
                return (
                  <button
                    key={m.uid}
                    type="button"
                    onClick={() => setSelectedMember(m)}
                    className={`p-4 rounded-2xl bg-white dark:bg-slate-900 border text-center transition-all flex flex-col items-center gap-2.5 shadow-xs hover:shadow-md ${
                      isSelected
                        ? 'border-blue-500 ring-2 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <UserAvatar src={m.photoURL} name={m.displayName} size="lg" online={isOnline} />
                    <div className="min-w-0 w-full">
                      <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {m.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {m.role === 'super_admin' ? 'Admin' : isOnline ? 'Online' : `@${m.username}`}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Member Detail Panel */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs h-fit sticky top-20">
          {selectedMember ? (
            <div className="space-y-5">
              <div className="flex items-start justify-between">
                <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                  Member Profile
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedMember(null)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-col items-center text-center">
                <UserAvatar
                  src={selectedMember.photoURL}
                  name={selectedMember.displayName}
                  size="xl"
                  online={onlineUids.has(selectedMember.uid) || selectedMember.uid === firebaseUser?.uid}
                />
                <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white mt-3">
                  {selectedMember.displayName}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">@{selectedMember.username}</p>
                {selectedMember.role === 'super_admin' && (
                  <span className="mt-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                    Super Admin
                  </span>
                )}
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-3 leading-relaxed">
                  {selectedMember.bio || 'Exploring Wayanad together.'}
                </p>
              </div>

              {/* Opt-in badges */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <MapPin className={`w-3.5 h-3.5 ${selectedMember.locationSharingEnabled ? 'text-blue-500' : 'text-slate-400'}`} />
                  {selectedMember.locationSharingEnabled ? 'GPS Active' : 'GPS Off'}
                </div>
                <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <Sparkles className={`w-3.5 h-3.5 ${selectedMember.faceConsent ? 'text-emerald-500' : 'text-slate-400'}`} />
                  {selectedMember.faceConsent ? 'AI Face OK' : 'AI Opt-out'}
                </div>
              </div>

              {/* Private contact (self / admin only) */}
              {selectedPrivate ? (
                <div className="space-y-2.5 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <p className="font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    Private Details
                  </p>
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{selectedPrivate.email}</span>
                  </div>
                  {selectedPrivate.phone && (
                    <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{selectedPrivate.phone}</span>
                    </div>
                  )}
                  {selectedPrivate.birthday && (
                    <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{selectedPrivate.birthday}</span>
                    </div>
                  )}
                  {selectedPrivate.emergencyContact && (
                    <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span>{selectedPrivate.emergencyContact}</span>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400 text-center pt-2 border-t border-slate-100 dark:border-slate-800">
                  Private email and phone are hidden for member privacy.
                </p>
              )}

              {/* Actions */}
              <div className="flex gap-2">
                {selectedMember.uid === firebaseUser?.uid ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('profile')}
                    className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors"
                  >
                    <Edit3 className="w-4 h-4" />
                    Edit Profile
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate('chat')}
                    className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Message
                  </button>
                )}
              </div>

              {/* Recent Photos */}
              {memberPhotos.length > 0 && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Shared Photos ({memberPhotos.length})
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {memberPhotos.slice(0, 6).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onNavigate('gallery')}
                        className="aspect-square rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800"
                      >
                        <SafeMediaImage src={p.url} alt={p.title || 'Photo'} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-[11px] text-slate-400 text-center">
                Joined {formatRelativeTime(selectedMember.joinedAt) || 'recently'}
              </p>
            </div>
          ) : (
            <div className="py-12 text-center space-y-2">
              <Users className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Select a member</p>
              <p className="text-xs text-slate-400">
                View their role, bio, privacy status, and shared Wayanad photos.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
