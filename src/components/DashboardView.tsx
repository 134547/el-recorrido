import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  Images,
  MessageCircle,
  Camera,
  MapPin,
  Users,
  CalendarDays,
  ChevronRight,
  ChevronLeft,
  Megaphone,
  Wallet,
  Loader2,
  ArrowRight,
  Play,
  Pause,
  Upload,
  Check,
  X,
  Star,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  updateDoc,
  limit,
  orderBy,
  query,
  where,
} from '../lib/firestoreBridge.ts';
import { db } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DEFAULT_TOUR_ID, initializeWayanadTourData, logActivity } from '../lib/tourService.ts';
import { WAYANAD_ASSETS, formatRelativeTime } from '../lib/files.ts';
import { uploadFileWithProgress } from '../lib/uploadClient.ts';
import { SafeMediaImage, UserAvatar } from './BrandMark.tsx';
import { PhotoZoomModal, type ZoomPhotoItem } from './PhotoZoomModal.tsx';
import type {
  Tour,
  ItineraryItem,
  Announcement,
  MediaItem,
  ActivityLog,
  TourExpense,
  NavTab,
  Group,
} from '../types/index.ts';

interface DashboardViewProps {
  onNavigate: (tab: NavTab) => void;
}

const HOME_SPOTLIGHT_TAG = 'home-spotlight';
const SLIDE_INTERVAL_MS = 3000;

interface SpotlightSlide {
  id: string;
  url: string;
  title: string;
  caption?: string;
  locationName?: string;
  uploaderName?: string;
  uploaderPhoto?: string;
  isPinned: boolean;
}

export function DashboardView({
  onNavigate,
  isGuestMode = false,
  onRequestLogin,
}: DashboardViewProps & { isGuestMode?: boolean; onRequestLogin?: () => void }) {
  const { firebaseUser, profile, isAdmin, settings } = useAuth();
  const tourId = settings.activeTourId || DEFAULT_TOUR_ID;
  const guestView = isGuestMode || !firebaseUser;

  const [tour, setTour] = useState<Tour | null>(null);
  const [itinerary, setItinerary] = useState<ItineraryItem[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [recentMedia, setRecentMedia] = useState<MediaItem[]>([]);
  const [activities, setActivities] = useState<ActivityLog[]>([]);
  const [expenses, setExpenses] = useState<TourExpense[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [memberCount, setMemberCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [initializing, setInitializing] = useState(false);

  // 3-second automatic home photo spotlight state
  const [slideIdx, setSlideIdx] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);
  const [manageSlidesOpen, setManageSlidesOpen] = useState(false);
  const [uploadingSlide, setUploadingSlide] = useState(false);
  const [slideError, setSlideError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const slideInputRef = useRef<HTMLInputElement>(null);
  const [zoomViewer, setZoomViewer] = useState<{ items: ZoomPhotoItem[]; index: number } | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const [
        tourSnap,
        itinSnap,
        annSnap,
        medSnap,
        actSnap,
        expSnap,
        usrSnap,
        grpSnap,
      ] = await Promise.all([
        getDoc(doc(db, 'tours', tourId)),
        getDocs(query(collection(db, 'tours', tourId, 'itinerary'), where('tourId', '==', tourId), limit(15))),
        getDocs(query(collection(db, 'tours', tourId, 'announcements'), where('tourId', '==', tourId), limit(5))),
        guestView
          ? settings.guestGalleryEnabled
            ? getDocs(query(collection(db, 'media'), where('isPublic', '==', true), where('isDeleted', '==', false), limit(30)))
            : Promise.resolve({ docs: [] as Array<{ id: string; data: () => unknown }> })
          : getDocs(query(collection(db, 'media'), where('isDeleted', '==', false), limit(30))),
        guestView
          ? Promise.resolve({ docs: [] as Array<{ id: string; data: () => unknown }> })
          : getDocs(query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(6))),
        guestView
          ? Promise.resolve({ docs: [] as Array<{ id: string; data: () => unknown }> })
          : getDocs(query(collection(db, 'tours', tourId, 'expenses'), where('tourId', '==', tourId), limit(20))),
        guestView
          ? Promise.resolve({ size: 0, docs: [] as Array<{ id: string; data: () => unknown }> })
          : getDocs(query(collection(db, 'users'), where('status', 'in', ['active', 'inactive']), limit(100))),
        guestView
          ? Promise.resolve({ docs: [] as Array<{ id: string; data: () => unknown }> })
          : getDocs(query(collection(db, 'groups'), where('memberCount', '>=', 0), limit(20))),
      ]);

      setTour(tourSnap.exists() ? ({ id: tourSnap.id, ...(tourSnap.data() as Omit<Tour, 'id'>) }) : null);
      setItinerary(
        itinSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ItineraryItem, 'id'>) }))
          .sort((a, b) => a.order - b.order),
      );
      setAnnouncements(
        annSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      );
      setRecentMedia(
        medSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<MediaItem, 'id'>) }))
          .sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || '')),
      );
      setActivities(actSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLog, 'id'>) })));
      setExpenses(expSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TourExpense, 'id'>) })));
      setMemberCount(usrSnap.size);
      setGroups(grpSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Group, 'id'>) })));
    } catch (err) {
      console.error('Dashboard fetch error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourId]);

  const photoMediaOnly = useMemo(
    () => recentMedia.filter((m) => m.mediaType === 'photo' && !m.isDeleted),
    [recentMedia],
  );

  // Build Home 3-second Spotlight slides:
  // Prioritizes photos pinned by Super Admin with 'home-spotlight' tag; otherwise falls back to gallery photos or bundled Wayanad shots
  const spotlightSlides = useMemo<SpotlightSlide[]>(() => {
    const pinned = photoMediaOnly.filter((m) => (m.tags || []).includes(HOME_SPOTLIGHT_TAG));
    if (pinned.length > 0) {
      return pinned.map((m) => ({
        id: m.id,
        url: m.url,
        title: m.title || 'Our Featured Moment',
        caption: m.caption,
        locationName: m.locationName,
        uploaderName: m.uploaderName,
        uploaderPhoto: m.uploaderPhoto,
        isPinned: true,
      }));
    }
    if (photoMediaOnly.length > 0) {
      return photoMediaOnly.slice(0, 10).map((m) => ({
        id: m.id,
        url: m.url,
        title: m.title || 'Wayanad Crew Moment',
        caption: m.caption,
        locationName: m.locationName,
        uploaderName: m.uploaderName,
        uploaderPhoto: m.uploaderPhoto,
        isPinned: false,
      }));
    }
    return [
      { id: 'def-1', url: WAYANAD_ASSETS.friendsGroup, title: 'Squad at the Falls', caption: 'Together in the misty hills of Wayanad.', locationName: 'Meenmutty Trail', isPinned: false },
      { id: 'def-2', url: WAYANAD_ASSETS.heroSplash, title: 'Wayanad Misty Sunrise', caption: 'Golden morning light over tea gardens.', locationName: 'Lakkidi Viewpoint', isPinned: false },
      { id: 'def-3', url: WAYANAD_ASSETS.soochiparaFalls, title: 'Soochipara Waterfalls', caption: 'Three-tiered emerald rainforest falls.', locationName: 'Vellarimala', isPinned: false },
      { id: 'def-4', url: WAYANAD_ASSETS.banasuraDam, title: 'Banasura Sagar Dam', caption: 'Evening reflections across the reservoir.', locationName: 'Padinjarathara', isPinned: false },
      { id: 'def-5', url: WAYANAD_ASSETS.chembraPeak, title: 'Chembra Heart Lake', caption: 'The iconic heart-shaped lake in the clouds.', locationName: 'Chembra Peak', isPinned: false },
      { id: 'def-6', url: WAYANAD_ASSETS.edakkalCaves, title: 'Edakkal Ridge Overlook', caption: 'Panoramic valley views from the ridge.', locationName: 'Ambukuthi Hills', isPinned: false },
    ];
  }, [photoMediaOnly]);

  useEffect(() => {
    if (slideIdx >= spotlightSlides.length) setSlideIdx(0);
  }, [spotlightSlides.length, slideIdx]);

  // Automatic 3-second photo rotation
  useEffect(() => {
    if (!autoPlay || manageSlidesOpen || spotlightSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % spotlightSlides.length);
    }, SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [autoPlay, manageSlidesOpen, spotlightSlides.length]);


  const handleTogglePinToHome = async (m: MediaItem) => {
    if (!isAdmin) return;
    setTogglingId(m.id);
    setSlideError(null);
    try {
      const existingTags = Array.isArray(m.tags) ? m.tags : [];
      const hasTag = existingTags.includes(HOME_SPOTLIGHT_TAG);
      const nextTags = hasTag
        ? existingTags.filter((t) => t !== HOME_SPOTLIGHT_TAG)
        : [...existingTags.slice(0, 19), HOME_SPOTLIGHT_TAG];
      await updateDoc(doc(db, 'media', m.id), { tags: nextTags });
      setRecentMedia((prev) =>
        prev.map((item) => (item.id === m.id ? { ...item, tags: nextTags } : item)),
      );
      setSlideIdx(0);
    } catch (err) {
      setSlideError(err instanceof Error ? err.message : 'Could not update spotlight selection.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleUploadSpotlightPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0 || !firebaseUser || !profile) return;
    setUploadingSlide(true);
    setSlideError(null);
    try {
      const added: MediaItem[] = [];
      for (const file of files) {
        const uploaded = await uploadFileWithProgress(file, {
          isPublic: true,
          maxSizeMb: settings.maxUploadSizeMb || 25,
          driveContext: 'gallery',
        }).promise;
        const cleanTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 120);
        const now = new Date().toISOString();
        const docData: Omit<MediaItem, 'id'> = {
          tourId,
          title: cleanTitle || 'Home Spotlight Photo',
          url: uploaded.url,
          hdUrl: uploaded.url,
          fileId: uploaded.fileId,
          mediaType: 'photo',
          mimeType: uploaded.mimeType,
          originalName: uploaded.originalName,
          uploaderId: firebaseUser.uid,
          uploaderName: profile.displayName,
          uploaderPhoto: profile.photoURL || '',
          sizeBytes: uploaded.sizeBytes,
          caption: 'Featured on Home Spotlight',
          locationName: tour?.location || 'Wayanad, Kerala',
          tags: [HOME_SPOTLIGHT_TAG],
          faceLabels: [],
          detectedFacesCount: 0,
          favoriteBy: [],
          likesCount: 0,
          commentsCount: 0,
          isContestEntry: false,
          contestVotes: 0,
          isPublic: true,
          isDeleted: false,
          uploadedAt: now,
        };
        const ref = await addDoc(collection(db, 'media'), docData);
        added.push({ id: ref.id, ...docData });
      }
      setRecentMedia((prev) => [...added, ...prev]);
      setSlideIdx(0);
      await logActivity(
        firebaseUser.uid,
        profile.displayName,
        `Added ${added.length} photo${added.length > 1 ? 's' : ''} to the Home 3s Spotlight.`,
        'photo',
        profile.photoURL,
      );
    } catch (err) {
      setSlideError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingSlide(false);
      if (slideInputRef.current) slideInputRef.current.value = '';
    }
  };

  const handleBootstrap = async () => {
    if (!firebaseUser || !profile) return;
    setInitializing(true);
    try {
      await initializeWayanadTourData(firebaseUser.uid, profile.displayName, profile.photoURL);
      await loadDashboard();
    } finally {
      setInitializing(false);
    }
  };

  const totalSpent = useMemo(() => expenses.reduce((sum, e) => sum + (e.amount || 0), 0), [expenses]);
  const latestGroup = groups[0];
  const pinnedCount = useMemo(
    () => photoMediaOnly.filter((m) => (m.tags || []).includes(HOME_SPOTLIGHT_TAG)).length,
    [photoMediaOnly],
  );

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-56 rounded-3xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
        <div className="grid grid-cols-2 gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Admin first-run bootstrap banner */}
      {!tour && isAdmin && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <h2 className="font-display font-bold text-xs text-emerald-950 dark:text-emerald-200 truncate">
              Set up Wayanad Trip
            </h2>
            <p className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80 truncate">
              Load starter plan, GPS stops &amp; albums.
            </p>
          </div>
          <button
            type="button"
            disabled={initializing}
            onClick={handleBootstrap}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold shrink-0 disabled:opacity-60"
          >
            {initializing ? <Loader2 className="w-3 h-3 animate-spin" /> : <ArrowRight className="w-3 h-3" />}
            Start
          </button>
        </div>
      )}

      {/* Hero + 3-Second Photo Spotlight (stacked on mobile, side-by-side on desktop) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-stretch">
        {/* Hero Cover Card */}
        <div className="lg:col-span-5 relative rounded-2xl overflow-hidden bg-slate-900 min-h-[126px] lg:min-h-[300px] flex flex-col justify-end p-3.5 lg:p-6">
          <SafeMediaImage
            src={tour?.coverImage || WAYANAD_ASSETS.heroSplash}
            alt={tour?.title || 'Wayanad Trip'}
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent" />
          <div className="relative z-10 flex items-end justify-between gap-2">
            <div className="min-w-0 space-y-0.5 lg:space-y-1">
              <p className="text-[10px] lg:text-xs font-semibold text-emerald-300 flex items-center gap-1 truncate">
                <MapPin className="w-3 h-3 lg:w-3.5 lg:h-3.5 shrink-0" />
                {tour?.location || 'Wayanad, Kerala'}
              </p>
              <h1 className="font-display font-extrabold text-lg lg:text-3xl text-white leading-tight truncate">
                {tour?.title || 'Wayanad Friends Trip'}
              </h1>
            </div>
          </div>
        </div>

        {/* Dedicated Special Home Photo Spotlight — Auto-changes every 3 seconds */}
        <section
          aria-label="Featured Home Photo Slideshow"
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs flex flex-col"
        >
          <div className="relative aspect-[16/10] lg:aspect-auto lg:flex-1 lg:min-h-[300px] bg-slate-900 overflow-hidden">
          {spotlightSlides.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() =>
                setZoomViewer({
                  items: spotlightSlides.map((sl) => ({
                    id: sl.id,
                    url: sl.url,
                    title: sl.title,
                    subtitle: sl.locationName,
                    filename: `${sl.title}.jpg`,
                  })),
                  index: idx,
                })
              }
              aria-label="Click to zoom photo"
              title="Click to zoom HD"
              className={`absolute inset-0 transition-opacity duration-700 cursor-zoom-in focus:outline-none ${
                idx === slideIdx ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
              }`}
            >
              <SafeMediaImage src={s.url} alt={s.title} className="w-full h-full object-cover" />
            </button>
          ))}
          <div className="absolute inset-0 z-10 bg-gradient-to-t from-slate-950/80 via-transparent to-slate-950/30 pointer-events-none" />

          <div className="absolute top-2 left-2 right-2 z-20 flex items-center justify-between">
            <span className="px-2 py-0.5 rounded-md bg-slate-950/60 backdrop-blur-md text-white text-[10px] font-semibold inline-flex items-center gap-1">
              <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400" />
              Special · 3s Auto
            </span>
            <div className="flex items-center gap-1">
              <span className="px-1.5 py-0.5 rounded-md bg-slate-950/60 text-white font-mono text-[10px] tabular-nums">
                {slideIdx + 1}/{spotlightSlides.length}
              </span>
              <button
                type="button"
                onClick={() => setAutoPlay((p) => !p)}
                title={autoPlay ? 'Pause' : 'Play'}
                className="w-6 h-6 rounded-md bg-slate-950/60 text-white flex items-center justify-center"
              >
                {autoPlay ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              </button>
            </div>
          </div>

          {spotlightSlides.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => setSlideIdx((prev) => (prev - 1 + spotlightSlides.length) % spotlightSlides.length)}
                aria-label="Previous"
                className="absolute left-1.5 top-1/2 -translate-y-1/2 z-20 w-6 h-6 rounded-full bg-slate-950/50 text-white flex items-center justify-center"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSlideIdx((prev) => (prev + 1) % spotlightSlides.length)}
                aria-label="Next"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 z-20 w-6 h-6 rounded-full bg-slate-950/50 text-white flex items-center justify-center"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          <div className="absolute bottom-2 left-2.5 right-2.5 z-20 flex items-end justify-between gap-2">
            <div className="min-w-0 text-white">
              <div className="flex items-center gap-1">
                {spotlightSlides.slice(0, 10).map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-label={`Slide ${idx + 1}`}
                    onClick={() => setSlideIdx(idx)}
                    className={`h-1 rounded-full transition-all ${
                      idx === slideIdx ? 'w-4 bg-emerald-400' : 'w-1 bg-white/55'
                    }`}
                  />
                ))}
              </div>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setSlideError(null);
                  setManageSlidesOpen(true);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600/95 text-white text-[10px] font-semibold shrink-0"
              >
                <Upload className="w-2.5 h-2.5" />
                Edit
              </button>
            )}
          </div>
        </div>
      </section>
      </div>

      {/* KPIs + Quick Access (stacked on mobile, side-by-side on desktop) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-stretch">
        {/* Mini KPIs (without Progress %) */}
        <div className={`lg:col-span-5 grid gap-1.5 lg:gap-3 ${guestView ? 'grid-cols-2' : 'grid-cols-3'}`}>
          {(guestView
            ? [
                { label: 'Public Pics', val: recentMedia.length, color: 'text-blue-600 dark:text-blue-400' },
                { label: 'Plan Items', val: itinerary.length, color: 'text-emerald-600 dark:text-emerald-400' },
              ]
            : [
                { label: 'Members', val: memberCount, color: 'text-emerald-600 dark:text-emerald-400' },
                { label: 'Photos', val: recentMedia.length, color: 'text-blue-600 dark:text-blue-400' },
                { label: 'Groups', val: groups.length, color: 'text-purple-600 dark:text-purple-400' },
              ]
          ).map((k) => (
            <div key={k.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2 lg:p-4 text-center flex flex-col justify-center">
              <p className={`font-mono font-bold text-sm lg:text-2xl leading-tight tabular-nums ${k.color}`}>{k.val}</p>
              <p className="text-[10px] lg:text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{k.label}</p>
            </div>
          ))}
        </div>

        {/* 4-column Quick Access */}
        <div className="lg:col-span-7 grid grid-cols-4 gap-1.5 lg:gap-3">
          {(guestView
            ? [
                { action: () => onNavigate('gallery'), label: 'Gallery', icon: Images, cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400' },
                { action: () => onNavigate('camera'), label: 'Camera', icon: Camera, cls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400' },
                { action: () => onNavigate('tour'), label: 'Plan', icon: CalendarDays, cls: 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400' },
                { action: () => onRequestLogin?.(), label: 'Chat', icon: MessageCircle, cls: 'bg-slate-100 dark:bg-slate-800 text-slate-400' },
              ]
            : [
                { action: () => onNavigate('gallery'), label: 'Gallery', icon: Images, cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400' },
                { action: () => onNavigate('camera'), label: 'Camera', icon: Camera, cls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400' },
                { action: () => onNavigate('chat'), label: 'Chat', icon: MessageCircle, cls: 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400' },
                { action: () => onNavigate('members'), label: 'Members', icon: Users, cls: 'bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400' },
              ]
          ).map((q) => (
            <button
              key={q.label}
              type="button"
              onClick={q.action}
              className="p-2 lg:p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-1 lg:gap-2 transition-colors hover:border-emerald-500/60"
            >
              <div className={`w-8 h-8 lg:w-10 lg:h-10 rounded-lg lg:rounded-xl flex items-center justify-center ${q.cls}`}>
                <q.icon className="w-4 h-4 lg:w-5 lg:h-5" />
              </div>
              <span className="text-[10px] lg:text-xs font-semibold text-slate-800 dark:text-slate-200">{q.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Main Content Split (stacked on mobile, 7/5 columns on desktop) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-start">
        {/* Recent Photos Strip */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2.5 lg:p-4">
          <div className="flex items-center justify-between mb-2 lg:mb-3 px-0.5">
            <h2 className="font-display font-bold text-xs lg:text-sm">Recent Photos</h2>
            <button
              type="button"
              onClick={() => onNavigate('gallery')}
              className="text-[10px] lg:text-xs font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center"
            >
              All <ChevronRight className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-5 gap-1 lg:gap-2">
            {(() => {
              const recentTiles =
                recentMedia.length > 0
                  ? recentMedia.slice(0, 10).map((m) => ({ id: m.id, url: m.url, title: m.title || 'Photo' }))
                  : [
                      { id: '1', url: WAYANAD_ASSETS.soochiparaFalls, title: 'Soochipara' },
                      { id: '2', url: WAYANAD_ASSETS.banasuraDam, title: 'Banasura' },
                      { id: '3', url: WAYANAD_ASSETS.chembraPeak, title: 'Chembra' },
                      { id: '4', url: WAYANAD_ASSETS.edakkalCaves, title: 'Edakkal' },
                      { id: '5', url: WAYANAD_ASSETS.friendsGroup, title: 'Squad' },
                    ];
              return recentTiles.map((p, pIdx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    setZoomViewer({
                      items: recentTiles.map((rt) => ({
                        id: rt.id,
                        url: rt.url,
                        title: rt.title,
                        filename: `${rt.title}.jpg`,
                      })),
                      index: pIdx,
                    })
                  }
                  title="Click to zoom HD"
                  className="aspect-square rounded-md lg:rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 group cursor-zoom-in"
                >
                  <SafeMediaImage src={p.url} alt={p.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" />
                </button>
              ));
            })()}
          </div>
        </section>

        {/* Right Stack: Expenses, Roadmap, Group, Announcements */}
        <div className="lg:col-span-5 space-y-3">
          {/* Expenses Summary Card (hidden in Guest Mode) */}
          {!guestView && (
            <button
              type="button"
              onClick={() => onNavigate('tour')}
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 lg:p-4 text-left flex items-center justify-between gap-3 hover:border-emerald-500/50 transition-colors"
            >
              <div className="flex items-center gap-2.5 lg:gap-3 min-w-0">
                <div className="w-9 h-9 lg:w-10 lg:h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center shrink-0">
                  <Wallet className="w-4 h-4 lg:w-5 lg:h-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] lg:text-xs font-semibold text-slate-500">Total Expenses</p>
                  <p className="font-mono font-bold text-base lg:text-xl text-slate-900 dark:text-white tabular-nums leading-tight">
                    ₹{totalSpent.toLocaleString('en-IN')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 text-[10px] lg:text-xs text-slate-400 shrink-0 tabular-nums">
                <span>of ₹{(tour?.totalBudget ?? 84000).toLocaleString('en-IN')}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </div>
            </button>
          )}

          {/* Upcoming Roadmap */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 lg:p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-display font-bold text-xs lg:text-sm flex items-center gap-1.5">
                <CalendarDays className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-emerald-600 dark:text-emerald-400" />
                Upcoming Roadmap
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('tour')}
                className="text-[10px] lg:text-xs font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center"
              >
                Full <ChevronRight className="w-3 h-3" />
              </button>
            </div>
            {itinerary.length === 0 ? (
              <p className="text-[11px] text-slate-500 py-2">Add itinerary plans in Tour Details.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {itinerary.slice(0, 4).map((item) => (
                  <div key={item.id} className="py-2 flex items-center gap-2.5">
                    <span className="font-mono text-[10px] lg:text-xs font-medium text-slate-500 w-16 shrink-0 tabular-nums">
                      {item.time}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs lg:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{item.title}</p>
                      <p className="text-[10px] lg:text-xs text-slate-500 truncate">
                        {item.dateLabel}{item.location ? ` · ${item.location}` : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Latest Group Message */}
          {latestGroup && (
            <button
              type="button"
              onClick={() => onNavigate('groups')}
              className="w-full p-2.5 lg:p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2.5 lg:gap-3 text-left hover:border-emerald-500/50 transition-colors"
            >
              <UserAvatar src={latestGroup.photoURL} name={latestGroup.name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] lg:text-xs font-semibold text-blue-600 dark:text-blue-400">{latestGroup.name}</p>
                <p className="text-xs lg:text-sm text-slate-800 dark:text-slate-200 truncate">
                  {latestGroup.lastMessageText || 'Open group chat'}
                </p>
              </div>
              <span className="text-[10px] lg:text-xs text-slate-400 shrink-0">{formatRelativeTime(latestGroup.lastMessageAt)}</span>
            </button>
          )}

          {/* Announcements */}
          {announcements.length > 0 && (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 lg:p-4 space-y-2">
              <h2 className="font-display font-bold text-xs lg:text-sm flex items-center gap-1.5">
                <Megaphone className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-amber-600" />
                Announcements
              </h2>
              {announcements.slice(0, 2).map((a) => (
                <div key={a.id}>
                  <p className="text-xs lg:text-sm font-semibold text-slate-900 dark:text-white">{a.title}</p>
                  <p className="text-[11px] lg:text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{a.body}</p>
                </div>
              ))}
            </section>
          )}
        </div>
      </div>

      {/* Super Admin Modal: Manage Home 3-Second Spotlight Photos */}
      {manageSlidesOpen && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                  Manage Home Photos (Auto 3s)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Upload new photos or select gallery photos to rotate automatically every 3 seconds on Home.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManageSlidesOpen(false)}
                className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {slideError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                  {slideError}
                </div>
              )}

              {/* Direct upload button */}
              <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-dashed border-emerald-300 dark:border-emerald-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                    Upload New Photo to Home Slideshow
                  </p>
                  <p className="text-xs text-emerald-700/80 dark:text-emerald-300/80">
                    Select one or more photos from your phone or computer.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={uploadingSlide}
                  onClick={() => slideInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0 disabled:opacity-60"
                >
                  {uploadingSlide ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  {uploadingSlide ? 'Uploading...' : 'Upload Photo'}
                </button>
                <input
                  ref={slideInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  onChange={handleUploadSpotlightPhotos}
                  className="hidden"
                />
              </div>

              {/* Select from existing gallery */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Select from Gallery ({pinnedCount} selected for Home)
                  </p>
                  {pinnedCount === 0 && (
                    <span className="text-[11px] text-slate-400">Showing recent photos automatically</span>
                  )}
                </div>

                {photoMediaOnly.length === 0 ? (
                  <p className="text-sm text-slate-500 py-8 text-center">
                    No gallery photos yet. Upload photos above to populate your Home slideshow.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {photoMediaOnly.map((m) => {
                      const isPinned = (m.tags || []).includes(HOME_SPOTLIGHT_TAG);
                      const isBusy = togglingId === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTogglePinToHome(m)}
                          className={`relative rounded-xl overflow-hidden aspect-[4/3] border-2 text-left transition-all ${
                            isPinned
                              ? 'border-emerald-500 ring-2 ring-emerald-500/30'
                              : 'border-transparent hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                        >
                          <SafeMediaImage src={m.url} alt={m.title || 'Photo'} className="w-full h-full object-cover" />
                          <span
                            className={`absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center ${
                              isPinned ? 'bg-emerald-500 text-white' : 'bg-slate-900/60 text-white/80'
                            }`}
                          >
                            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isPinned ? <Check className="w-3.5 h-3.5" /> : <Star className="w-3 h-3" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setManageSlidesOpen(false)}
                className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Resolution Photo Zoom Viewer */}
      <PhotoZoomModal
        open={Boolean(zoomViewer)}
        items={zoomViewer?.items || []}
        initialIndex={zoomViewer?.index ?? 0}
        onClose={() => setZoomViewer(null)}
        extraAction={{
          label: 'Gallery',
          onClick: () => {
            setZoomViewer(null);
            onNavigate('gallery');
          },
        }}
      />
    </div>
  );
}
