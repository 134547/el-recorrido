import React, { useRef, useState, useEffect } from 'react';
import {
  Images,
  Smartphone,
  Monitor,
  X,
  Upload,
  Check,
  Search,
  RotateCcw,
  Trash2,
  Send,
  AlertCircle,
  Loader2,
  ArrowLeft,
} from 'lucide-react';
import { collection, getDocs, query, where, limit } from '../lib/firestoreBridge.ts';
import { db } from '../lib/firebase.ts';
import {
  ALLOWED_ACCEPT_ATTR,
  classifyFileKind,
  formatBytes,
} from '../lib/files.ts';
import { uploadFileWithProgress, validateFileForUpload, type UploadHandle } from '../lib/uploadClient.ts';
import { FileKindIcon, SafeMediaImage } from './BrandMark.tsx';
import type { MediaItem, MessageAttachment } from '../types/index.ts';

interface StagedItem {
  id: string;
  file?: File;
  galleryMedia?: MediaItem;
  name: string;
  sizeBytes: number;
  mimeType: string;
  previewUrl?: string;
  progress: number;
  status: 'ready' | 'uploading' | 'done' | 'error' | 'cancelled';
  error?: string;
  uploaded?: MessageAttachment;
  handle?: UploadHandle;
}

interface UploadSourceModalProps {
  open: boolean;
  onClose: () => void;
  maxUploadSizeMb: number;
  driveContext?: 'group_chat' | 'personal_chat' | 'gallery' | 'auto';
  conversationId?: string;
  groupId?: string;
  onSendAttachments: (attachments: MessageAttachment[], caption: string) => Promise<void>;
}

export function UploadSourceModal({
  open,
  onClose,
  maxUploadSizeMb,
  driveContext = 'auto',
  conversationId,
  groupId,
  onSendAttachments,
}: UploadSourceModalProps) {
  const [step, setStep] = useState<'source' | 'gallery' | 'staging'>('source');
  const [staged, setStaged] = useState<StagedItem[]>([]);
  const [caption, setCaption] = useState('');
  const [sending, setSending] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  // Gallery picker state
  const [galleryItems, setGalleryItems] = useState<MediaItem[]>([]);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [gallerySearch, setGallerySearch] = useState('');
  const [selectedGalleryIds, setSelectedGalleryIds] = useState<Set<string>>(new Set());

  const phoneInputRef = useRef<HTMLInputElement>(null);
  const computerInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      // Clean up previews on close
      staged.forEach((s) => {
        s.handle?.cancel();
        if (s.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(s.previewUrl);
      });
      setStep('source');
      setStaged([]);
      setCaption('');
      setGlobalError(null);
      setSelectedGalleryIds(new Set());
      setGallerySearch('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const loadGallery = async () => {
    setStep('gallery');
    setGalleryLoading(true);
    try {
      const q = query(collection(db, 'media'), where('isDeleted', '==', false), limit(60));
      const snap = await getDocs(q);
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<MediaItem, 'id'>) }))
        .sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
      setGalleryItems(list);
    } catch {
      setGlobalError('Unable to load shared gallery media right now.');
    } finally {
      setGalleryLoading(false);
    }
  };

  const addLocalFiles = (files: FileList | File[]) => {
    setGlobalError(null);
    const arr = Array.from(files);
    if (arr.length === 0) return;

    const newItems: StagedItem[] = [];
    const errors: string[] = [];

    for (const file of arr) {
      const err = validateFileForUpload(file, maxUploadSizeMb);
      const kind = classifyFileKind(file.name, file.type);
      const previewUrl =
        kind === 'photo' || kind === 'video' ? URL.createObjectURL(file) : undefined;
      if (err) {
        errors.push(err);
        newItems.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          file,
          name: file.name,
          sizeBytes: file.size,
          mimeType: file.type || 'application/octet-stream',
          previewUrl,
          progress: 0,
          status: 'error',
          error: err,
        });
      } else {
        newItems.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          file,
          name: file.name,
          sizeBytes: file.size,
          mimeType: file.type || 'application/octet-stream',
          previewUrl,
          progress: 0,
          status: 'ready',
        });
      }
    }

    if (errors.length > 0) {
      setGlobalError(errors[0]);
    }
    setStaged((prev) => [...prev, ...newItems].slice(0, 10));
    setStep('staging');
  };

  const startUploadForItem = (itemId: string) => {
    const item = staged.find((s) => s.id === itemId);
    if (!item || !item.file) return;

    const handle = uploadFileWithProgress(item.file, {
      isPublic: false,
      maxSizeMb: maxUploadSizeMb,
      driveContext,
      conversationId,
      groupId,
      onProgress: (pct) => {
        setStaged((prev) =>
          prev.map((x) => (x.id === itemId ? { ...x, progress: pct, status: 'uploading' } : x)),
        );
      },
    });

    setStaged((prev) =>
      prev.map((x) =>
        x.id === itemId ? { ...x, status: 'uploading', progress: 5, error: undefined, handle } : x,
      ),
    );

    handle.promise
      .then((res) => {
        const attachment: MessageAttachment = {
          id: res.fileId,
          fileId: res.fileId,
          name: res.originalName,
          url: res.url,
          mimeType: res.mimeType,
          sizeBytes: res.sizeBytes,
          kind: classifyFileKind(res.originalName, res.mimeType),
        };
        setStaged((prev) =>
          prev.map((x) =>
            x.id === itemId ? { ...x, status: 'done', progress: 100, uploaded: attachment } : x,
          ),
        );
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Upload failed.';
        const cancelled = msg.toLowerCase().includes('cancel');
        setStaged((prev) =>
          prev.map((x) =>
            x.id === itemId
              ? { ...x, status: cancelled ? 'cancelled' : 'error', error: msg }
              : x,
          ),
        );
      });
  };

  const confirmGallerySelection = () => {
    const picked = galleryItems.filter((g) => selectedGalleryIds.has(g.id));
    const additions: StagedItem[] = picked.map((g) => ({
      id: `gal-${g.id}`,
      galleryMedia: g,
      name: g.title || g.originalName || 'Gallery Media',
      sizeBytes: g.sizeBytes || 0,
      mimeType: g.mimeType || (g.mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
      previewUrl: g.url,
      progress: 100,
      status: 'done',
      uploaded: {
        id: g.id,
        galleryMediaId: g.id,
        fileId: g.fileId,
        name: g.title || g.originalName || 'Gallery Media',
        url: g.url,
        hdUrl: g.hdUrl,
        mimeType: g.mimeType || (g.mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
        sizeBytes: g.sizeBytes || 0,
        kind: g.mediaType === 'video' ? 'video' : 'gallery_ref',
      },
    }));
    setStaged((prev) => {
      const existingIds = new Set(prev.map((p) => p.id));
      return [...prev, ...additions.filter((a) => !existingIds.has(a.id))].slice(0, 10);
    });
    setStep('staging');
  };

  const handleRemove = (itemId: string) => {
    setStaged((prev) => {
      const found = prev.find((x) => x.id === itemId);
      found?.handle?.cancel();
      if (found?.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(found.previewUrl);
      return prev.filter((x) => x.id !== itemId);
    });
  };

  const handleSendAll = async () => {
    setGlobalError(null);
    setSending(true);

    try {
      const results: (MessageAttachment | null)[] = new Array(staged.length).fill(null);
      const pendingIndices: number[] = [];

      staged.forEach((item, idx) => {
        if (item.uploaded) {
          results[idx] = item.uploaded;
        } else if (item.file && (item.status === 'ready' || item.status === 'cancelled')) {
          pendingIndices.push(idx);
        }
      });

      const CONCURRENCY = 3;
      let cursor = 0;

      const worker = async () => {
        while (cursor < pendingIndices.length) {
          const currentPos = cursor++;
          const idx = pendingIndices[currentPos];
          const item = staged[idx];
          if (!item.file) continue;

          const handle = uploadFileWithProgress(item.file, {
            isPublic: false,
            maxSizeMb: maxUploadSizeMb,
            driveContext,
            conversationId,
            groupId,
            onProgress: (pct) => {
              setStaged((prev) =>
                prev.map((x) =>
                  x.id === item.id ? { ...x, status: 'uploading', progress: pct } : x,
                ),
              );
            },
          });
          setStaged((prev) =>
            prev.map((x) =>
              x.id === item.id ? { ...x, status: 'uploading', progress: 5, handle } : x,
            ),
          );
          try {
            const res = await handle.promise;
            const att: MessageAttachment = {
              id: res.fileId,
              fileId: res.fileId,
              name: res.originalName,
              url: res.url,
              mimeType: res.mimeType,
              sizeBytes: res.sizeBytes,
              kind: classifyFileKind(res.originalName, res.mimeType),
            };
            setStaged((prev) =>
              prev.map((x) =>
                x.id === item.id ? { ...x, status: 'done', progress: 100, uploaded: att } : x,
              ),
            );
            results[idx] = att;
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'Upload failed.';
            setStaged((prev) =>
              prev.map((x) =>
                x.id === item.id ? { ...x, status: 'error', error: msg } : x,
              ),
            );
          }
        }
      };

      const workerCount = Math.min(CONCURRENCY, pendingIndices.length);
      if (workerCount > 0) {
        await Promise.all(Array.from({ length: workerCount }, () => worker()));
      }

      const completedAttachments = results.filter((a): a is MessageAttachment => a !== null);

      if (completedAttachments.length === 0) {
        setGlobalError('No files were uploaded successfully. Fix or retry failed files.');
        setSending(false);
        return;
      }

      await onSendAttachments(completedAttachments, caption.trim());
      onClose();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Could not send attachments.');
    } finally {
      setSending(false);
    }
  };

  const filteredGallery = galleryItems.filter((g) => {
    const q = gallerySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (g.title || '').toLowerCase().includes(q) ||
      (g.caption || '').toLowerCase().includes(q) ||
      (g.locationName || '').toLowerCase().includes(q) ||
      (g.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      {/* Hidden universal native file inputs */}
      <input
        ref={phoneInputRef}
        type="file"
        multiple
        accept={ALLOWED_ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) addLocalFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={computerInputRef}
        type="file"
        multiple
        accept={ALLOWED_ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) addLocalFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div
        className="w-full sm:max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (e.dataTransfer.files?.length) addLocalFiles(e.dataTransfer.files);
        }}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {step !== 'source' && (
              <button
                type="button"
                onClick={() => setStep('source')}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                aria-label="Back to upload sources"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                {step === 'source'
                  ? 'Choose Upload Source'
                  : step === 'gallery'
                    ? 'Select from App Gallery'
                    : `Preview & Send (${staged.length})`}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Images, videos, PDF, Office, audio &amp; archives · Max {maxUploadSizeMb} MB each
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {globalError && (
          <div className="mx-5 mt-3 p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="flex-1">{globalError}</span>
          </div>
        )}

        {/* Step 1: Source picker */}
        {step === 'source' && (
          <div className="p-5 space-y-5 overflow-y-auto">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={loadGallery}
                className="group p-5 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-emerald-500 dark:hover:border-emerald-500 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/30 text-left sm:text-center flex sm:flex-col items-center gap-3.5 transition-colors"
              >
                <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <Images className="w-6 h-6" />
                </div>
                <div>
                  <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">App Gallery</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Share tour photos without duplicating storage
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => phoneInputRef.current?.click()}
                className="group p-5 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-blue-50/60 dark:hover:bg-blue-950/30 text-left sm:text-center flex sm:flex-col items-center gap-3.5 transition-colors"
              >
                <div className="w-12 h-12 rounded-2xl bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
                  <Smartphone className="w-6 h-6" />
                </div>
                <div>
                  <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">Phone / Device</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Camera roll, videos, PDFs &amp; local files
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => computerInputRef.current?.click()}
                className="group p-5 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-indigo-500 dark:hover:border-indigo-500 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-indigo-50/60 dark:hover:bg-indigo-950/30 text-left sm:text-center flex sm:flex-col items-center gap-3.5 transition-colors"
              >
                <div className="w-12 h-12 rounded-2xl bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
                  <Monitor className="w-6 h-6" />
                </div>
                <div>
                  <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">Computer</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Browse folders or drag &amp; drop files
                  </p>
                </div>
              </button>
            </div>

            {/* Drag and Drop zone */}
            <div
              onClick={() => computerInputRef.current?.click()}
              className={`cursor-pointer border-2 border-dashed rounded-2xl p-6 text-center transition-colors ${
                dragActive
                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                  : 'border-slate-300 dark:border-slate-700 hover:border-emerald-500/70 bg-slate-50/50 dark:bg-slate-800/30'
              }`}
            >
              <Upload className="w-7 h-7 mx-auto text-emerald-600 dark:text-emerald-400 mb-2" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Drag and drop files here, or click to browse
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                JPG · PNG · WEBP · GIF · HEIC · SVG · MP4 · MOV · PDF · DOCX · XLSX · PPTX · MP3 · ZIP · 7Z
              </p>
            </div>
          </div>
        )}

        {/* Step 2: App Gallery picker */}
        {step === 'gallery' && (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={gallerySearch}
                  onChange={(e) => setGallerySearch(e.target.value)}
                  placeholder="Search gallery by title, location, or tag..."
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {galleryLoading ? (
                <div className="py-12 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading shared gallery...
                </div>
              ) : filteredGallery.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  No gallery media found matching your search.
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2.5">
                  {filteredGallery.map((item) => {
                    const checked = selectedGalleryIds.has(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSelectedGalleryIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(item.id)) next.delete(item.id);
                            else next.add(item.id);
                            return next;
                          });
                        }}
                        className={`relative aspect-square rounded-xl overflow-hidden border-2 transition-colors ${
                          checked
                            ? 'border-emerald-500 ring-2 ring-emerald-500/30'
                            : 'border-transparent hover:border-slate-300 dark:hover:border-slate-600'
                        }`}
                      >
                        <SafeMediaImage src={item.url} alt={item.title || 'Media'} className="w-full h-full object-cover" />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-1.5 text-left">
                          <p className="text-[11px] font-medium text-white truncate">{item.title || 'Photo'}</p>
                        </div>
                        {checked && (
                          <div className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
                            <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {selectedGalleryIds.size} selected
              </span>
              <button
                type="button"
                disabled={selectedGalleryIds.size === 0}
                onClick={confirmGallerySelection}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-sm font-medium transition-colors"
              >
                Use Selected
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Staging & Progress */}
        {step === 'staging' && (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {staged.length === 0 ? (
                <div className="text-center py-8">
                  <p className="text-sm text-slate-500 mb-3">No files selected yet.</p>
                  <button
                    type="button"
                    onClick={() => setStep('source')}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-medium"
                  >
                    Add Files
                  </button>
                </div>
              ) : (
                staged.map((item) => {
                  const kind = classifyFileKind(item.name, item.mimeType);
                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex items-center gap-3"
                    >
                      <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-700 flex items-center justify-center shrink-0">
                        {item.previewUrl && kind === 'photo' ? (
                          <img src={item.previewUrl} alt={item.name} className="w-full h-full object-cover" />
                        ) : (
                          <FileKindIcon kind={kind} className="w-6 h-6" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {item.galleryMedia
                            ? 'Gallery reference · zero duplicate storage'
                            : formatBytes(item.sizeBytes)}
                          {item.status === 'done' && ' · Ready'}
                          {item.status === 'uploading' && ` · ${item.progress}%`}
                          {item.status === 'cancelled' && ' · Cancelled'}
                        </p>
                        {item.status === 'uploading' && (
                          <div className="mt-1.5 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                            <div
                              className="h-full bg-emerald-500 transition-all duration-150"
                              style={{ width: `${item.progress}%` }}
                            />
                          </div>
                        )}
                        {item.status === 'error' && item.error && (
                          <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">{item.error}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.status === 'uploading' && (
                          <button
                            type="button"
                            onClick={() => item.handle?.cancel()}
                            className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                            title="Cancel upload"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                        {(item.status === 'error' || item.status === 'cancelled') && item.file && (
                          <button
                            type="button"
                            onClick={() => startUploadForItem(item.id)}
                            className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-blue-600 dark:text-blue-400"
                            title="Retry upload"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemove(item.id)}
                          className="p-1.5 rounded-lg hover:bg-red-100 dark:hover:bg-red-950/60 text-slate-500 hover:text-red-600"
                          title="Remove file"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}

              <button
                type="button"
                onClick={() => setStep('source')}
                className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                + Add more files from Gallery, Phone, or Computer
              </button>
            </div>

            <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Add a caption (optional)..."
                className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sending || staged.length === 0}
                  onClick={handleSendAll}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium transition-colors"
                >
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Send {staged.length > 0 ? `(${staged.length})` : ''}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
