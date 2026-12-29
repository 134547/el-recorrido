import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  Search,
  Upload,
  Download,
  Heart,
  Share2,
  Trash2,
  RotateCcw,
  Check,
  X,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  Globe,
  Lock,
  Sparkles,
  MessageCircle,
  ExternalLink,
  Copy,
  Users,
  FolderPlus,
  Trophy,
  Loader2,
  Archive,
  Send,
  Images,
  UserCheck,
  AlertCircle,
  Plus,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
  increment,
} from '../lib/firestoreBridge.ts';
import { db, getAuthBearerHeaders } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  ALLOWED_ACCEPT_ATTR,
  classifyFileKind,
  formatBytes,
  formatRelativeTime,
} from '../lib/files.ts';
import {
  uploadFileWithProgress,
  downloadZipFromServer,
  triggerSingleDownload,
} from '../lib/uploadClient.ts';
import { DEFAULT_TOUR_ID, logActivity } from '../lib/tourService.ts';
import { SafeMediaImage, UserAvatar } from './BrandMark.tsx';
import { ZoomableImage, getFullQualityImageUrl } from './ZoomableImage.tsx';
import type {
  MediaItem,
  Album,
  FaceProfile,
  MediaComment,
  Conversation,
  Group,
  UserProfile,
} from '../types/index.ts';

type GalleryTab = 'all' | 'photos' | 'videos' | 'albums' | 'people' | 'favorites' | 'contest' | 'trash';

interface ShowcaseItem {
  id: string;
  title: string;
  location: string;
  caption: string;
  url: string;
  downloadUrl: string;
  sizeBytes: number;
  tags: string[];
  isPublic: boolean;
}

interface GalleryViewProps {
  isPublicMode?: boolean;
  onRequestLogin?: () => void;
  initialPhotoId?: string | null;
}

export function GalleryView({ isPublicMode = false, onRequestLogin, initialPhotoId }: GalleryViewProps) {
  const { firebaseUser, profile, isAdmin, settings } = useAuth();
  const isAuthenticated = Boolean(firebaseUser && profile);
  const canUpload = isAuthenticated && !isPublicMode;
  const canDownload = isAuthenticated || settings.publicDownloadEnabled;
  const canDownloadOriginal = isAuthenticated || settings.originalDownloadEnabled;

  const [tab, setTab] = useState<GalleryTab>('all');
  const [search, setSearch] = useState('');
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [selectedPersonLabel, setSelectedPersonLabel] = useState<string | null>(null);
  const [uploaderFilter, setUploaderFilter] = useState<string>('all');

  const [media, setMedia] = useState<MediaItem[]>([]);
  const [mediaLimit, setMediaLimit] = useState(250);
  const [showcaseFallback, setShowcaseFallback] = useState<ShowcaseItem[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [faceProfiles, setFaceProfiles] = useState<FaceProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Bulk selection
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [zipBusy, setZipBusy] = useState(false);

  // Lightbox viewer
  const [lightboxId, setLightboxId] = useState<string | null>(initialPhotoId || null);
  const [slideshowPlaying, setSlideshowPlaying] = useState(false);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [lightboxExpanded, setLightboxExpanded] = useState(false);
  const [comments, setComments] = useState<MediaComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);

  // Share to Chat modal
  const [shareItem, setShareItem] = useState<MediaItem | null>(null);
  const [shareGroups, setShareGroups] = useState<Group[]>([]);
  const [shareConvs, setShareConvs] = useState<Conversation[]>([]);
  const [shareMembers, setShareMembers] = useState<UserProfile[]>([]);
  const [sharingBusy, setSharingBusy] = useState(false);

  // Batch Upload queue
  const [uploadQueue, setUploadQueue] = useState<
    Array<{ id: string; name: string; progress: number; status: 'uploading' | 'done' | 'error'; error?: string }>
  >([]);
  const [uploadAsPublic, setUploadAsPublic] = useState(true);
  const [uploadAlbumId, setUploadAlbumId] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // AI Face analysis state
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [newFaceName, setNewFaceName] = useState('');
  const [newFaceHint, setNewFaceHint] = useState('');
  const [newAlbumName, setNewAlbumName] = useState('');
  const [showAlbumModal, setShowAlbumModal] = useState(false);
  const [newAlbumPublic, setNewAlbumPublic] = useState(true);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3200);
  };

  // Load bundled Wayanad public showcase fallback (always works even before Firestore seeding)
  useEffect(() => {
    fetch('/api/media/showcase')
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setShowcaseFallback(d.items || []))
      .catch(() => {});
  }, []);

  // Load Firestore media (paginated / expandable for unlimited gallery size)
  useEffect(() => {
    setLoading(true);
    const q = isAuthenticated
      ? query(collection(db, 'media'), limit(mediaLimit))
      : query(collection(db, 'media'), where('isPublic', '==', true), where('isDeleted', '==', false), limit(mediaLimit));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<MediaItem, 'id'>) }))
          .sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
        setMedia(items);
        setLoading(false);
      },
      (err) => {
        console.error('Gallery load error:', err);
        setLoading(false);
      },
    );
    return unsub;
  }, [isAuthenticated, mediaLimit]);

  // Load Albums
  useEffect(() => {
    const q = isAuthenticated
      ? query(collection(db, 'albums'), limit(50))
      : query(collection(db, 'albums'), where('isPublic', '==', true), limit(30));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setAlbums(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Album, 'id'>) })));
      },
      () => {},
    );
    return unsub;
  }, [isAuthenticated]);

  // Load AI Face Profiles (private — only signed-in members)
  useEffect(() => {
    if (!isAuthenticated) {
      setFaceProfiles([]);
      return;
    }
    const q = query(collection(db, 'faceProfiles'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setFaceProfiles(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FaceProfile, 'id'>) })));
      },
      () => {},
    );
    return unsub;
  }, [isAuthenticated]);

  // Merge Firestore media with bundled showcase ONLY if no Firestore items exist yet (for immediate public viewing)
  const effectiveMedia: MediaItem[] = useMemo(() => {
    if (media.length > 0) return media;
    if (!settings.guestGalleryEnabled && !isAuthenticated) return [];
    return showcaseFallback.map((s) => ({
      id: s.id,
      tourId: DEFAULT_TOUR_ID,
      title: s.title,
      url: s.url,
      hdUrl: s.downloadUrl,
      mediaType: 'photo' as const,
      originalName: `${s.title}.jpg`,
      uploaderId: 'showcase',
      uploaderName: 'TourMate Official',
      sizeBytes: s.sizeBytes,
      caption: s.caption,
      locationName: s.location,
      tags: s.tags,
      faceLabels: [],
      detectedFacesCount: s.id === 'friends-waterfall' ? 6 : 0,
      favoriteBy: [],
      likesCount: 0,
      commentsCount: 0,
      isContestEntry: true,
      contestVotes: 0,
      isPublic: true,
      isDeleted: false,
      uploadedAt: new Date().toISOString(),
    }));
  }, [media, showcaseFallback, settings.guestGalleryEnabled, isAuthenticated]);

  const uploaders = useMemo(() => {
    const set = new Set<string>();
    effectiveMedia.forEach((m) => {
      if (m.uploaderName) set.add(m.uploaderName);
    });
    return Array.from(set);
  }, [effectiveMedia]);

  const filteredMedia = useMemo(() => {
    const q = search.trim().toLowerCase();
    return effectiveMedia.filter((item) => {
      if (tab === 'trash') return item.isDeleted;
      if (item.isDeleted) return false;
      if (!isAuthenticated && !item.isPublic) return false;
      if (tab === 'photos' && item.mediaType !== 'photo') return false;
      if (tab === 'videos' && item.mediaType !== 'video') return false;
      if (tab === 'favorites' && (!firebaseUser || !(item.favoriteBy || []).includes(firebaseUser.uid))) return false;
      if (tab === 'contest' && !item.isContestEntry) return false;
      if (selectedAlbumId && item.albumId !== selectedAlbumId) return false;
      if (selectedPersonLabel && !(item.faceLabels || []).includes(selectedPersonLabel)) return false;
      if (uploaderFilter !== 'all' && item.uploaderName !== uploaderFilter) return false;
      if (q) {
        const hay = `${item.title || ''} ${item.caption || ''} ${item.locationName || ''} ${item.uploaderName || ''} ${(item.tags || []).join(' ')} ${(item.faceLabels || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [effectiveMedia, tab, search, selectedAlbumId, selectedPersonLabel, uploaderFilter, isAuthenticated, firebaseUser]);

  const activeLightboxItem = useMemo(
    () => effectiveMedia.find((m) => m.id === lightboxId) || null,
    [effectiveMedia, lightboxId],
  );

  // Slideshow timer (paused automatically while zoomed in)
  useEffect(() => {
    if (!slideshowPlaying || !lightboxId || filteredMedia.length < 2 || lightboxZoom > 1.05) return;
    const t = setInterval(() => {
      const idx = filteredMedia.findIndex((m) => m.id === lightboxId);
      const nextIdx = (idx + 1) % filteredMedia.length;
      setLightboxId(filteredMedia[nextIdx].id);
    }, 3500);
    return () => clearInterval(t);
  }, [slideshowPlaying, lightboxId, filteredMedia, lightboxZoom]);

  // Keyboard navigation in lightbox (arrow switching paused when zoomed in for panning)
  useEffect(() => {
    if (!lightboxId) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'Escape') {
        setLightboxId(null);
        setSlideshowPlaying(false);
        setLightboxExpanded(false);
        setLightboxZoom(1);
      } else if (e.key === 'ArrowRight' && lightboxZoom <= 1.05) {
        const idx = filteredMedia.findIndex((m) => m.id === lightboxId);
        if (idx >= 0) setLightboxId(filteredMedia[(idx + 1) % filteredMedia.length].id);
      } else if (e.key === 'ArrowLeft' && lightboxZoom <= 1.05) {
        const idx = filteredMedia.findIndex((m) => m.id === lightboxId);
        if (idx >= 0) setLightboxId(filteredMedia[(idx - 1 + filteredMedia.length) % filteredMedia.length].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxId, filteredMedia, lightboxZoom]);

  // Comments subscription for active lightbox item
  useEffect(() => {
    if (!isAuthenticated || !lightboxId || showcaseFallback.some((s) => s.id === lightboxId && media.length === 0)) {
      setComments([]);
      return;
    }
    const q = query(collection(db, 'media', lightboxId, 'comments'), orderBy('createdAt', 'asc'), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MediaComment, 'id'>) })));
      },
      () => setComments([]),
    );
    return unsub;
  }, [isAuthenticated, lightboxId, media.length, showcaseFallback]);

  const handleBatchUpload = async (files: FileList | File[]) => {
    if (!firebaseUser || !profile) return;
    setErrorMsg(null);
    const list = Array.from(files).filter((f) => {
      const k = classifyFileKind(f.name, f.type);
      return k === 'photo' || k === 'video';
    });
    if (list.length === 0) {
      setErrorMsg('Please select image or video files for the gallery.');
      return;
    }

    const uploadOne = async (file: File) => {
      const qid = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setUploadQueue((prev) => [...prev, { id: qid, name: file.name, progress: 0, status: 'uploading' }]);

      const handle = uploadFileWithProgress(file, {
        isPublic: uploadAsPublic,
        maxSizeMb: settings.maxUploadSizeMb,
        driveContext: 'gallery',
        onProgress: (pct) => {
          setUploadQueue((prev) => prev.map((x) => (x.id === qid ? { ...x, progress: pct } : x)));
        },
      });

      try {
        const res = await handle.promise;
        const kind = classifyFileKind(res.originalName, res.mimeType);
        await addDoc(collection(db, 'media'), {
          tourId: settings.activeTourId || DEFAULT_TOUR_ID,
          title: res.originalName.replace(/\.[^.]+$/, '').replace(/[_\-]+/g, ' ').slice(0, 120),
          url: res.url,
          fileId: res.fileId,
          mediaType: kind === 'video' ? 'video' : 'photo',
          mimeType: res.mimeType,
          originalName: res.originalName,
          albumId: uploadAlbumId || '',
          uploaderId: firebaseUser.uid,
          uploaderName: profile.displayName,
          uploaderPhoto: profile.photoURL || '',
          sizeBytes: res.sizeBytes,
          caption: '',
          locationName: 'Wayanad, Kerala',
          tags: [],
          faceLabels: [],
          detectedFacesCount: 0,
          favoriteBy: [],
          likesCount: 0,
          commentsCount: 0,
          isContestEntry: false,
          contestVotes: 0,
          isPublic: uploadAsPublic,
          isDeleted: false,
          uploadedAt: new Date().toISOString(),
        });
        void logActivity(firebaseUser.uid, profile.displayName, `Uploaded ${res.originalName} to the gallery`, 'photo', profile.photoURL);
        setUploadQueue((prev) => prev.map((x) => (x.id === qid ? { ...x, progress: 100, status: 'done' } : x)));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upload failed.';
        setUploadQueue((prev) => prev.map((x) => (x.id === qid ? { ...x, status: 'error', error: msg } : x)));
      }
    };

    const concurrency = Math.min(3, list.length);
    let nextIdx = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (nextIdx < list.length) {
        const idx = nextIdx++;
        await uploadOne(list[idx]);
      }
    });
    await Promise.all(workers);

    showToast(`Uploaded ${list.length} item${list.length > 1 ? 's' : ''} to Afnan Friends Gallery`);
    setTimeout(() => setUploadQueue((prev) => prev.filter((x) => x.status !== 'done')), 3500);
  };

  const handleBulkZip = async () => {
    const targets = effectiveMedia.filter((m) => selectedIds.has(m.id));
    if (targets.length === 0) return;
    setZipBusy(true);
    setErrorMsg(null);
    try {
      await downloadZipFromServer(
        targets.map((t) => ({
          name: t.originalName || t.title || `photo_${t.id}`,
          url: t.url,
          fileId: t.fileId,
        })),
        'TourMate_Wayanad_Selection.zip',
      );
      showToast(`Downloaded ${targets.length} item(s) as ZIP`);
      setSelectMode(false);
      setSelectedIds(new Set());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ZIP download failed.');
    } finally {
      setZipBusy(false);
    }
  };

  const handleToggleFavorite = async (item: MediaItem) => {
    if (!firebaseUser || media.length === 0) {
      onRequestLogin?.();
      return;
    }
    const favs = new Set(item.favoriteBy || []);
    const adding = !favs.has(firebaseUser.uid);
    if (adding) favs.add(firebaseUser.uid);
    else favs.delete(firebaseUser.uid);
    await updateDoc(doc(db, 'media', item.id), {
      favoriteBy: Array.from(favs).slice(0, 100),
      likesCount: Math.max(0, (item.likesCount || 0) + (adding ? 1 : -1)),
    });
  };

  const handleTogglePublic = async (item: MediaItem) => {
    if (!isAdmin && item.uploaderId !== firebaseUser?.uid) return;
    const nextPublic = !item.isPublic;
    await updateDoc(doc(db, 'media', item.id), { isPublic: nextPublic });
    if (item.fileId) {
      const headers = await getAuthBearerHeaders();
      fetch(`/api/media/${item.fileId}/visibility`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ isPublic: nextPublic }),
      }).catch(() => {});
    }
    showToast(nextPublic ? 'Marked as Public' : 'Marked as Private');
  };

  const handleSoftDeleteOrRestore = async (item: MediaItem, restore = false) => {
    await updateDoc(doc(db, 'media', item.id), { isDeleted: !restore });
    showToast(restore ? 'Restored to gallery' : 'Moved to Recently Deleted');
    if (!restore && lightboxId === item.id) setLightboxId(null);
  };

  const handlePermanentDelete = async (item: MediaItem) => {
    await deleteDoc(doc(db, 'media', item.id));
    if (item.fileId) {
      const headers = await getAuthBearerHeaders();
      fetch(`/api/media/${item.fileId}`, { method: 'DELETE', headers }).catch(() => {});
    }
    showToast('Deleted permanently');
    if (lightboxId === item.id) setLightboxId(null);
  };

  const handleCopyShareLink = (item: MediaItem) => {
    const url = `${window.location.origin}/?photo=${encodeURIComponent(item.id)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    showToast('Shareable photo link copied!');
  };

  const openShareToChat = async (item: MediaItem) => {
    if (!isAuthenticated || !firebaseUser) {
      onRequestLogin?.();
      return;
    }
    setShareItem(item);
    try {
      const [gSnap, cSnap, uSnap] = await Promise.all([
        getDocs(query(collection(db, 'groups'), limit(20))),
        getDocs(query(collection(db, 'conversations'), where('participantIds', 'array-contains', firebaseUser.uid), limit(20))),
        getDocs(query(collection(db, 'users'), limit(30))),
      ]);
      setShareGroups(gSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Group, 'id'>) })));
      setShareConvs(cSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) })));
      setShareMembers(uSnap.docs.map((d) => d.data() as UserProfile));
    } catch {
      setErrorMsg('Unable to load conversations for sharing.');
    }
  };

  const sendGalleryToChat = async (type: 'group' | 'dm', targetId: string) => {
    if (!shareItem || !firebaseUser || !profile) return;
    setSharingBusy(true);
    try {
      const now = new Date().toISOString();
      const basePath = type === 'group' ? `groups/${targetId}` : `conversations/${targetId}`;
      await addDoc(collection(db, basePath, 'messages'), {
        senderId: firebaseUser.uid,
        senderName: profile.displayName,
        senderPhoto: profile.photoURL || '',
        text: shareItem.title || 'Shared a photo from Gallery',
        mediaUrl: shareItem.url,
        mediaType: 'gallery_ref',
        mediaName: shareItem.title || 'Gallery Photo',
        galleryMediaId: shareItem.id,
        attachments: [
          {
            id: shareItem.id,
            galleryMediaId: shareItem.id,
            fileId: shareItem.fileId,
            name: shareItem.title || 'Gallery Photo',
            url: shareItem.url,
            mimeType: shareItem.mimeType || 'image/jpeg',
            sizeBytes: shareItem.sizeBytes || 0,
            kind: shareItem.mediaType === 'video' ? 'video' : 'gallery_ref',
          },
        ],
        deleted: false,
        reactions: {},
        createdAt: now,
      });
      await updateDoc(doc(db, basePath), {
        lastMessageText: `Shared media: ${shareItem.title || 'Photo'}`,
        lastMessageAt: now,
      });
      showToast('Sent directly to chat (zero duplicate upload!)');
      setShareItem(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send media.');
    } finally {
      setSharingBusy(false);
    }
  };

  const handleAnalyzeFaces = async (item: MediaItem) => {
    if (!firebaseUser) return;
    setAnalyzingId(item.id);
    setErrorMsg(null);
    try {
      const headers = await getAuthBearerHeaders();
      const consented = faceProfiles
        .filter((f) => f.consented && !f.isUnknown)
        .map((f) => ({ name: f.displayName, visualHint: f.visualDescriptor }));

      const resp = await fetch('/api/ai/analyze-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          imageUrl: item.url,
          mimeType: item.mimeType || 'image/jpeg',
          consentedMembers: consented,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'AI analysis failed');

      const mergedLabels = Array.from(
        new Set([...(item.faceLabels || []), ...(data.matchedMembers || [])]),
      ).slice(0, 30);
      const mergedTags = Array.from(new Set([...(item.tags || []), ...(data.tags || [])])).slice(0, 20);

      if (media.length > 0 && !showcaseFallback.some((s) => s.id === item.id && !media.some((m) => m.id === item.id))) {
        await updateDoc(doc(db, 'media', item.id), {
          detectedFacesCount: Number(data.faceCount) || 0,
          faceLabels: mergedLabels,
          tags: mergedTags,
          caption: item.caption || data.caption || '',
          locationName: item.locationName || data.setting || 'Wayanad, Kerala',
        });

        // Register unknown faces strictly in private collection for admin review
        for (const unk of (data.unknownFaces || []).slice(0, 5)) {
          const exists = faceProfiles.some((f) => f.displayName.toLowerCase() === String(unk).toLowerCase());
          if (!exists) {
            await addDoc(collection(db, 'faceProfiles'), {
              displayName: String(unk).slice(0, 80),
              photoURL: item.url,
              visualDescriptor: data.faceDescriptions?.find((fd: { label: string }) => fd.label === unk)?.description || 'Detected in group photo',
              consented: false,
              approvedByAdmin: false,
              isUnknown: true,
              createdAt: new Date().toISOString(),
            });
          }
        }
      }
      showToast(`Detected ${data.faceCount ?? 0} face(s) · Added smart tags & caption!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI Face Recognition failed.');
    } finally {
      setAnalyzingId(null);
    }
  };

  const handleAddFaceProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFaceName.trim() || !firebaseUser) return;
    await addDoc(collection(db, 'faceProfiles'), {
      memberId: firebaseUser.uid,
      displayName: newFaceName.trim().slice(0, 80),
      photoURL: profile?.photoURL || '',
      visualDescriptor: newFaceHint.trim().slice(0, 400),
      consented: true,
      approvedByAdmin: isAdmin,
      isUnknown: false,
      createdAt: new Date().toISOString(),
    });
    setNewFaceName('');
    setNewFaceHint('');
    showToast('Consented face profile enrolled for AI grouping');
  };

  const handleCreateAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAlbumName.trim() || !firebaseUser) return;
    await addDoc(collection(db, 'albums'), {
      tourId: settings.activeTourId || DEFAULT_TOUR_ID,
      name: newAlbumName.trim().slice(0, 80),
      description: 'TourMate album',
      coverUrl: effectiveMedia[0]?.url || '',
      albumType: 'common',
      isPublic: newAlbumPublic,
      createdBy: firebaseUser.uid,
      createdAt: new Date().toISOString(),
    });
    setNewAlbumName('');
    setShowAlbumModal(false);
    showToast('Album created');
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim() || !activeLightboxItem || !firebaseUser || !profile) return;
    await addDoc(collection(db, 'media', activeLightboxItem.id, 'comments'), {
      authorId: firebaseUser.uid,
      authorName: profile.displayName,
      text: newComment.trim().slice(0, 600),
      createdAt: new Date().toISOString(),
    });
    await updateDoc(doc(db, 'media', activeLightboxItem.id), { commentsCount: increment(1) });
    setNewComment('');
  };

  // Block public gallery view if disabled by admin
  if (!isAuthenticated && !settings.guestGalleryEnabled) {
    return (
      <div className="max-w-lg mx-auto my-16 p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-center">
        <Lock className="w-10 h-10 mx-auto text-slate-400 mb-3" />
        <h2 className="font-display font-bold text-xl mb-2">Gallery is Private</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-5">
          The Super Admin has disabled public guest gallery viewing. Please sign in as a registered member to access photos and albums.
        </p>
        <button
          type="button"
          onClick={onRequestLogin}
          className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium"
        >
          Sign In with Google
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {/* Hidden batch file picker (unlimited selection) */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleBatchUpload(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Toast & Error */}
      {toast && (
        <div className="fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-medium shadow-lg flex items-center gap-1.5 whitespace-nowrap">
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          {toast}
        </div>
      )}
      {errorMsg && (
        <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-[11px] text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-[10px] underline shrink-0">
            Close
          </button>
        </div>
      )}

      {/* Compact Phone Header bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="font-display font-bold text-base leading-tight text-slate-900 dark:text-slate-100 truncate">
              {isPublicMode && !isAuthenticated ? 'Public Gallery' : 'Gallery'}
            </h1>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {filteredMedia.length} photos · Unlimited upload · 5-col
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {selectMode ? (
              <>
                <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                  {selectedIds.size}
                </span>
                {canDownload && (
                  <button
                    type="button"
                    disabled={selectedIds.size === 0 || zipBusy}
                    onClick={handleBulkZip}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-[10px] font-semibold"
                  >
                    {zipBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Archive className="w-3 h-3" />}
                    ZIP
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectMode(false);
                    setSelectedIds(new Set());
                  }}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[10px] font-medium"
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                {canDownload && (
                  <button
                    type="button"
                    onClick={() => setSelectMode(true)}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-semibold"
                  >
                    <Download className="w-3 h-3" />
                    ZIP
                  </button>
                )}
                {canUpload && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold shadow-sm"
                  >
                    <Upload className="w-3 h-3" />
                    Upload
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Compact upload destination & visibility row */}
        {canUpload && !selectMode && (
          <div className="flex items-center gap-1.5">
            <select
              value={uploadAlbumId}
              onChange={(e) => setUploadAlbumId(e.target.value)}
              className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-medium"
              aria-label="Target album"
            >
              <option value="">Common Gallery</option>
              {albums.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setUploadAsPublic((p) => !p)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-medium shrink-0"
              title="Toggle visibility for new uploads"
            >
              {uploadAsPublic ? <Globe className="w-3 h-3 text-emerald-600" /> : <Lock className="w-3 h-3 text-amber-600" />}
              {uploadAsPublic ? 'Public' : 'Private'}
            </button>
          </div>
        )}
      </div>

      {/* Compact Upload progress summary */}
      {uploadQueue.length > 0 && (() => {
        const doneCount = uploadQueue.filter((u) => u.status === 'done').length;
        const errCount = uploadQueue.filter((u) => u.status === 'error').length;
        const avgPct = Math.round(
          uploadQueue.reduce((acc, u) => acc + (u.status === 'done' ? 100 : u.progress), 0) / uploadQueue.length,
        );
        return (
          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-semibold">
              <span className="text-slate-800 dark:text-slate-200 tabular-nums">
                Uploading {doneCount}/{uploadQueue.length} ({avgPct}%)
                {errCount > 0 ? ` · ${errCount} failed` : ''}
              </span>
              <span className="text-emerald-600">Unlimited batch</span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${avgPct}%` }} />
            </div>
            {uploadQueue.slice(-3).map((u) => (
              <div key={u.id} className="flex items-center justify-between text-[10px] text-slate-500">
                <span className="truncate pr-2">{u.name}</span>
                <span className="tabular-nums shrink-0">
                  {u.status === 'done' ? 'Done' : u.status === 'error' ? 'Error' : `${u.progress}%`}
                </span>
              </div>
            ))}
          </div>
        );
      })()}

      {/* Compact Navigation tabs + search & uploader filter */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800/80 rounded-lg overflow-x-auto max-w-full">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'photos', label: 'Photos' },
              { id: 'videos', label: 'Videos' },
              { id: 'albums', label: 'Albums' },
              ...(isAuthenticated
                ? [
                    { id: 'people', label: 'People' },
                    { id: 'favorites', label: 'Saved' },
                    { id: 'contest', label: 'Contest' },
                    { id: 'trash', label: 'Trash' },
                  ]
                : []),
            ] as Array<{ id: GalleryTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                if (t.id !== 'albums') setSelectedAlbumId(null);
                if (t.id !== 'people') setSelectedPersonLabel(null);
              }}
              className={`px-2 py-1 text-[10px] font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors ${
                tab === t.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search..."
              className="w-full pl-7 pr-2 py-1 text-[11px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>
          <select
            value={uploaderFilter}
            onChange={(e) => setUploaderFilter(e.target.value)}
            className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[10px] font-medium max-w-[110px]"
            aria-label="Filter by uploader"
          >
            <option value="all">All</option>
            {uploaders.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Active filter chip */}
      {(selectedAlbumId || selectedPersonLabel) && (
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span>
            Filtering by:{' '}
            <strong>
              {selectedPersonLabel || albums.find((a) => a.id === selectedAlbumId)?.name}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedAlbumId(null);
              setSelectedPersonLabel(null);
            }}
            className="text-emerald-600 dark:text-emerald-400 hover:underline font-medium"
          >
            Clear
          </button>
        </div>
      )}

      {/* Albums view */}
      {tab === 'albums' && !selectedAlbumId ? (
        <div className="space-y-4">
          {canUpload && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowAlbumModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                New Album
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {albums.map((alb) => {
              const count = effectiveMedia.filter((m) => m.albumId === alb.id && !m.isDeleted).length;
              return (
                <button
                  key={alb.id}
                  type="button"
                  onClick={() => setSelectedAlbumId(alb.id)}
                  className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden hover:border-emerald-500/60 transition-colors"
                >
                  <div className="aspect-[16/10] overflow-hidden bg-slate-100 dark:bg-slate-800 relative">
                    <SafeMediaImage src={alb.coverUrl || effectiveMedia[0]?.url} alt={alb.name} className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300" />
                    <div className="absolute top-2.5 right-2.5 px-2 py-1 rounded-lg bg-slate-950/65 text-white text-[11px] font-medium flex items-center gap-1 backdrop-blur-sm">
                      {alb.isPublic ? <Globe className="w-3 h-3 text-emerald-400" /> : <Lock className="w-3 h-3 text-amber-400" />}
                      {alb.isPublic ? 'Public' : 'Private'}
                    </div>
                  </div>
                  <div className="p-4">
                    <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">{alb.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {count} item{count !== 1 ? 's' : ''} · {alb.albumType}
                    </p>
                  </div>
                </button>
              );
            })}
            {albums.length === 0 && (
              <div className="col-span-full py-12 text-center text-sm text-slate-500 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
                No albums created yet. Members can organize photos into public or private albums.
              </div>
            )}
          </div>
        </div>
      ) : tab === 'people' && !selectedPersonLabel ? (
        <div className="space-y-5">
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-display font-bold text-base flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  AI Face Recognition &amp; People Albums
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Private &amp; consent-first. Only enrolled members with consent are matched. Face data is never exposed publicly.
                </p>
              </div>
            </div>

            <form onSubmit={handleAddFaceProfile} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <input
                type="text"
                value={newFaceName}
                onChange={(e) => setNewFaceName(e.target.value)}
                placeholder="Member name (e.g. Rahul)"
                className="px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
              <input
                type="text"
                value={newFaceHint}
                onChange={(e) => setNewFaceHint(e.target.value)}
                placeholder="Visual cue (e.g. orange jacket, glasses)"
                className="px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                <UserCheck className="w-3.5 h-3.5" />
                Enroll Consented Profile
              </button>
            </form>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {faceProfiles.map((fp) => {
              const count = effectiveMedia.filter((m) => (m.faceLabels || []).includes(fp.displayName)).length;
              return (
                <div
                  key={fp.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col items-center text-center"
                >
                  <UserAvatar src={fp.photoURL} name={fp.displayName} size="lg" />
                  <h3 className="font-semibold text-sm mt-3">{fp.displayName}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {fp.isUnknown ? 'Unknown · Review' : fp.consented ? 'Consented' : 'Pending consent'} · {count} photos
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedPersonLabel(fp.displayName)}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium"
                    >
                      View Photos
                    </button>
                    {isAdmin && fp.isUnknown && (
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDoc(doc(db, 'faceProfiles', fp.id), { isUnknown: false, approvedByAdmin: true, consented: true });
                          showToast(`Approved identity for ${fp.displayName}`);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium"
                      >
                        Approve
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {faceProfiles.length === 0 && (
              <div className="col-span-full py-10 text-center text-sm text-slate-500 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
                Enroll a consented member above, then open any photo and tap &quot;Scan Faces (AI)&quot; to auto-group people.
              </div>
            )}
          </div>
        </div>
      ) : loading ? (
        <div className="grid grid-cols-5 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8 gap-1 sm:gap-1.5 lg:gap-2">
          {Array.from({ length: 24 }).map((_, i) => (
            <div key={i} className="aspect-square rounded-md lg:rounded-lg bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
          ))}
        </div>
      ) : filteredMedia.length === 0 ? (
        <div className="py-10 px-4 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <Images className="w-7 h-7 mx-auto text-slate-400 mb-2" />
          <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
            No media in this view
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 mb-3">
            {canUpload ? 'Upload unlimited photos or videos from your phone.' : 'Try adjusting your search or filter.'}
          </p>
          {canUpload && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Photos
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-5 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8 gap-1 sm:gap-1.5 lg:gap-2">
            {filteredMedia.map((item) => {
              const selected = selectedIds.has(item.id);
              return (
                <div
                  key={item.id}
                  className={`group relative aspect-square rounded-md lg:rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 border transition-colors ${
                    selected
                      ? 'border-emerald-500 ring-2 ring-emerald-500/60'
                      : 'border-slate-200/50 dark:border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (selectMode) {
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(item.id)) next.delete(item.id);
                          else next.add(item.id);
                          return next;
                        });
                      } else {
                        setLightboxId(item.id);
                        setDownloadMenuOpen(false);
                      }
                    }}
                    className="w-full h-full block"
                    title={item.title || 'Tour photo'}
                  >
                    {item.mediaType === 'video' ? (
                      <video src={item.url} className="w-full h-full object-cover" muted />
                    ) : (
                      <SafeMediaImage
                        src={item.url}
                        alt={item.title || 'Tour photo'}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    )}
                  </button>

                  {/* Tiny corner badge for select mode / video / private */}
                  <div className="absolute top-1 left-1 flex items-center gap-0.5 pointer-events-none">
                    {selectMode ? (
                      <div className={`w-4 h-4 rounded-full flex items-center justify-center shadow ${selected ? 'bg-emerald-500 text-white' : 'bg-white/90 text-transparent border border-slate-300'}`}>
                        <Check className="w-2.5 h-2.5" strokeWidth={3} />
                      </div>
                    ) : (
                      <>
                        {item.mediaType === 'video' && (
                          <span className="w-4 h-4 rounded-full bg-slate-950/70 text-white flex items-center justify-center">
                            <Play className="w-2.5 h-2.5 fill-white" />
                          </span>
                        )}
                        {!item.isPublic && (
                          <span className="w-4 h-4 rounded-full bg-amber-500/90 text-white flex items-center justify-center">
                            <Lock className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {media.length >= mediaLimit && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setMediaLimit((n) => n + 250)}
                className="px-3.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500"
              >
                Load More Photos (+250)
              </button>
            </div>
          )}
        </div>
      )}

      {/* Full-Screen Lightbox Viewer */}
      {activeLightboxItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex flex-col lg:flex-row">
          {/* Image Stage */}
          <div className="flex-1 relative flex items-center justify-center p-2 sm:p-3 lg:p-5 min-h-0 overflow-hidden">
            <div className="absolute top-3 inset-x-3 sm:top-4 sm:inset-x-4 flex items-center justify-between z-30 pointer-events-none">
              <div className="pointer-events-auto px-2.5 py-1 rounded-full bg-slate-950/65 backdrop-blur-md text-white/90 text-xs font-medium tabular-nums">
                {filteredMedia.findIndex((m) => m.id === activeLightboxItem.id) + 1} / {filteredMedia.length}
                {activeLightboxItem.locationName ? ` · ${activeLightboxItem.locationName}` : ''}
              </div>
              <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
                {activeLightboxItem.mediaType !== 'video' && (
                  <button
                    type="button"
                    onClick={() => setLightboxExpanded((e) => !e)}
                    className="p-2 rounded-xl bg-slate-950/65 hover:bg-white/20 backdrop-blur-md text-white transition-colors"
                    title={lightboxExpanded ? 'Show details' : 'Full-screen view'}
                    aria-label={lightboxExpanded ? 'Show details' : 'Full-screen view'}
                  >
                    {lightboxExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSlideshowPlaying((p) => !p)}
                  className="p-2 rounded-xl bg-slate-950/65 hover:bg-white/20 backdrop-blur-md text-white transition-colors"
                  title={slideshowPlaying ? 'Pause slideshow' : 'Play slideshow'}
                >
                  {slideshowPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
                <a
                  href={getFullQualityImageUrl(activeLightboxItem.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2 rounded-xl bg-slate-950/65 hover:bg-white/20 backdrop-blur-md text-white transition-colors"
                  title="Open original full quality"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setLightboxId(null);
                    setSlideshowPlaying(false);
                    setLightboxExpanded(false);
                    setLightboxZoom(1);
                  }}
                  className="p-2 rounded-xl bg-slate-950/65 hover:bg-white/20 backdrop-blur-md text-white transition-colors"
                  aria-label="Close viewer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {filteredMedia.length > 1 && lightboxZoom <= 1.05 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const idx = filteredMedia.findIndex((m) => m.id === activeLightboxItem.id);
                    setLightboxId(filteredMedia[(idx - 1 + filteredMedia.length) % filteredMedia.length].id);
                  }}
                  className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-slate-950/60 hover:bg-white/25 text-white z-20 transition-colors"
                  aria-label="Previous"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const idx = filteredMedia.findIndex((m) => m.id === activeLightboxItem.id);
                    setLightboxId(filteredMedia[(idx + 1) % filteredMedia.length].id);
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-slate-950/60 hover:bg-white/25 text-white z-20 transition-colors"
                  aria-label="Next"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            {activeLightboxItem.mediaType === 'video' ? (
              <video
                src={activeLightboxItem.url}
                controls
                autoPlay
                className="max-h-[58vh] lg:max-h-[88vh] max-w-full rounded-xl shadow-2xl"
              />
            ) : (
              <div className="w-full h-full pt-10">
                <ZoomableImage
                  src={activeLightboxItem.url}
                  alt={activeLightboxItem.title || 'Photo'}
                  resetKey={activeLightboxItem.id}
                  onZoomChange={(z) => {
                    setLightboxZoom(z);
                    if (z > 1.05) setSlideshowPlaying(false);
                  }}
                />
              </div>
            )}
          </div>

          {/* Info, Download & Actions Drawer (bottom on mobile, side panel on desktop; hidden when expanded) */}
          {!lightboxExpanded && (
          <aside className="w-full lg:w-96 lg:shrink-0 bg-white dark:bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 flex flex-col max-h-[42vh] lg:max-h-full lg:h-full">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
              <UserAvatar src={activeLightboxItem.uploaderPhoto} name={activeLightboxItem.uploaderName} size="md" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                  {activeLightboxItem.title || 'Tour Photo'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {activeLightboxItem.uploaderName} · {formatRelativeTime(activeLightboxItem.uploadedAt)}
                </p>
              </div>
              <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                {activeLightboxItem.sizeBytes ? formatBytes(activeLightboxItem.sizeBytes) : ''}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {activeLightboxItem.caption && (
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {activeLightboxItem.caption}
                </p>
              )}

              {/* Tags & Faces */}
              {(activeLightboxItem.tags?.length || activeLightboxItem.faceLabels?.length || (activeLightboxItem.detectedFacesCount ?? 0) > 0) && (
                <div className="space-y-2 text-xs">
                  {activeLightboxItem.faceLabels && activeLightboxItem.faceLabels.length > 0 && (
                    <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <Users className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>People: {activeLightboxItem.faceLabels.join(', ')}</span>
                    </div>
                  )}
                  {activeLightboxItem.tags && activeLightboxItem.tags.length > 0 && (
                    <p className="text-slate-500 dark:text-slate-400">
                      Tags: {activeLightboxItem.tags.join(' · ')}
                    </p>
                  )}
                </div>
              )}

              {/* Primary Action Controls */}
              <div className="grid grid-cols-2 gap-2">
                {canDownload && (
                  <div className="relative col-span-2">
                    <button
                      type="button"
                      onClick={() => setDownloadMenuOpen((o) => !o)}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                    >
                      <Download className="w-4 h-4" />
                      Download Image / Video
                    </button>
                    {downloadMenuOpen && (
                      <div className="absolute inset-x-0 mt-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg overflow-hidden z-20">
                        <button
                          type="button"
                          onClick={() => {
                            triggerSingleDownload(activeLightboxItem.hdUrl || activeLightboxItem.url, `${activeLightboxItem.title || 'tourmate'}_HD.jpg`, 'hd');
                            setDownloadMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center justify-between"
                        >
                          <span>Download HD</span>
                          <span className="text-slate-400">Fast</span>
                        </button>
                        {canDownloadOriginal && (
                          <button
                            type="button"
                            onClick={() => {
                              triggerSingleDownload(getFullQualityImageUrl(activeLightboxItem.url), `${activeLightboxItem.originalName || activeLightboxItem.title || 'tourmate'}.jpg`, 'original');
                              setDownloadMenuOpen(false);
                            }}
                            className="w-full px-4 py-2.5 text-left text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center justify-between border-t border-slate-100 dark:border-slate-700"
                          >
                            <span>Download Original</span>
                            <span className="text-emerald-600">Full quality</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => handleCopyShareLink(activeLightboxItem)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Link
                </button>

                <button
                  type="button"
                  onClick={() => openShareToChat(activeLightboxItem)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Share to Chat
                </button>

                {isAuthenticated && activeLightboxItem.mediaType === 'photo' && (
                  <button
                    type="button"
                    disabled={analyzingId === activeLightboxItem.id}
                    onClick={() => handleAnalyzeFaces(activeLightboxItem)}
                    className="col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/60 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-900/60 disabled:opacity-50"
                  >
                    {analyzingId === activeLightboxItem.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    {analyzingId === activeLightboxItem.id ? 'Scanning faces & tags...' : 'Scan Faces & Smart Tags (AI)'}
                  </button>
                )}

                {isAuthenticated && media.some((m) => m.id === activeLightboxItem.id) && (isAdmin || activeLightboxItem.uploaderId === firebaseUser?.uid) && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleTogglePublic(activeLightboxItem)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
                    >
                      {activeLightboxItem.isPublic ? <Lock className="w-3.5 h-3.5" /> : <Globe className="w-3.5 h-3.5" />}
                      {activeLightboxItem.isPublic ? 'Make Private' : 'Make Public'}
                    </button>
                    {activeLightboxItem.isDeleted ? (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleSoftDeleteOrRestore(activeLightboxItem, true)}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-2 rounded-xl bg-emerald-600 text-white text-xs font-medium"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePermanentDelete(activeLightboxItem)}
                          className="px-2.5 py-2 rounded-xl bg-red-600 text-white text-xs font-medium"
                          title="Delete permanently"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSoftDeleteOrRestore(activeLightboxItem, false)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 text-xs font-medium"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    )}
                  </>
                )}
              </div>

              {/* Contest Vote */}
              {isAuthenticated && activeLightboxItem.isContestEntry && media.some((m) => m.id === activeLightboxItem.id) && (
                <button
                  type="button"
                  onClick={async () => {
                    await updateDoc(doc(db, 'media', activeLightboxItem.id), { contestVotes: increment(1) });
                    showToast('Vote counted for Best Photo Contest!');
                  }}
                  className="w-full inline-flex items-center justify-between px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 text-amber-800 dark:text-amber-300 text-xs font-semibold"
                >
                  <span className="flex items-center gap-1.5">
                    <Trophy className="w-4 h-4" />
                    Vote Best Photo
                  </span>
                  <span className="tabular-nums">{activeLightboxItem.contestVotes || 0} votes</span>
                </button>
              )}

              {/* Comments section */}
              {isAuthenticated && media.some((m) => m.id === activeLightboxItem.id) && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Comments ({comments.length})
                  </p>
                  <div className="space-y-2.5 max-h-40 overflow-y-auto">
                    {comments.map((c) => (
                      <div key={c.id} className="text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{c.authorName}: </span>
                        <span className="text-slate-600 dark:text-slate-300">{c.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {isAuthenticated && media.some((m) => m.id === activeLightboxItem.id) && (
              <form onSubmit={handlePostComment} className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
                <input
                  type="text"
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Write a comment..."
                  className="flex-1 px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="submit"
                  disabled={!newComment.trim()}
                  className="p-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            )}
          </aside>
          )}
        </div>
      )}

      {/* Share to Chat Modal */}
      {shareItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShareItem(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Share Media to Chat</h3>
              <button type="button" onClick={() => setShareItem(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <SafeMediaImage src={shareItem.url} alt={shareItem.title || 'Media'} className="w-14 h-12 rounded-lg object-cover shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{shareItem.title || 'Gallery Photo'}</p>
                <p className="text-xs text-slate-500">Sent via reference — no duplicate storage</p>
              </div>
            </div>
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              <p className="text-[11px] font-semibold text-slate-500 px-1">Groups</p>
              {shareGroups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  disabled={sharingBusy}
                  onClick={() => sendGalleryToChat('group', g.id)}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between text-left"
                >
                  <span className="text-sm font-medium">{g.name}</span>
                  <Send className="w-4 h-4 text-emerald-600" />
                </button>
              ))}
              {shareConvs.length > 0 && (
                <>
                  <p className="text-[11px] font-semibold text-slate-500 px-1 pt-2">Personal Chats</p>
                  {shareConvs.map((c) => {
                    const otherId = c.participantIds.find((id) => id !== firebaseUser?.uid);
                    const other = shareMembers.find((m) => m.uid === otherId);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={sharingBusy}
                        onClick={() => sendGalleryToChat('dm', c.id)}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between text-left"
                      >
                        <span className="text-sm font-medium">{other?.displayName || 'Member Chat'}</span>
                        <Send className="w-4 h-4 text-emerald-600" />
                      </button>
                    );
                  })}
                </>
              )}
              {shareGroups.length === 0 && shareConvs.length === 0 && (
                <p className="text-xs text-slate-500 p-3 text-center">Start a personal or group chat first to share photos there.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* New Album Modal */}
      {showAlbumModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowAlbumModal(false)}
        >
          <form
            onSubmit={handleCreateAlbum}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
          >
            <h3 className="font-display font-bold text-base">Create Album</h3>
            <input
              type="text"
              value={newAlbumName}
              onChange={(e) => setNewAlbumName(e.target.value)}
              placeholder="Album title (e.g. Day 2 Waterfalls)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              required
            />
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={newAlbumPublic}
                onChange={(e) => setNewAlbumPublic(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
              Allow public visitors to view this album
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAlbumModal(false)} className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium">
                Cancel
              </button>
              <button type="submit" className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">
                <Plus className="w-3.5 h-3.5" />
                Create
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
