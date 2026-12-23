import React, { useRef, useState } from 'react';
import {
  Upload,
  Sparkles,
  Loader2,
  MapPin,
  CalendarDays,
  Check,
  X,
  FileText,
  AlertCircle,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  updateDoc,
  writeBatch,
  query,
  where,
} from '../lib/firestoreBridge.ts';
import { db, getAuthBearerHeaders } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DEFAULT_TOUR_ID, logActivity } from '../lib/tourService.ts';
import type { ItineraryItem, RouteStop } from '../types/index.ts';

interface ParsedRoadmap {
  tourTitle: string;
  location: string;
  startDate: string;
  endDate: string;
  summary: string;
  itinerary: Array<{
    day: number;
    dateLabel: string;
    time: string;
    title: string;
    location: string;
    notes: string;
    category: ItineraryItem['category'];
  }>;
  stops: Array<{
    name: string;
    address: string;
    lat: number;
    lng: number;
    category: RouteStop['category'];
    distanceLabel: string;
    etaLabel: string;
    notes: string;
  }>;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export function RoadmapUploadCard({ onApplied }: { onApplied?: () => void }) {
  const { firebaseUser, profile, isAdmin, settings } = useAuth();
  const tourId = settings.activeTourId || DEFAULT_TOUR_ID;
  const inputRef = useRef<HTMLInputElement>(null);

  const [textInput, setTextInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [replaceMode, setReplaceMode] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [preview, setPreview] = useState<ParsedRoadmap | null>(null);

  if (!isAdmin) return null;

  const handleAnalyze = async () => {
    if (!selectedFile && !textInput.trim()) {
      setError('Upload a roadmap image/PDF/text file or paste your trip plan below.');
      return;
    }
    setParsing(true);
    setError(null);
    setSuccess(null);
    try {
      const headers = await getAuthBearerHeaders();
      let base64Data: string | undefined;
      let mimeType: string | undefined;
      let originalName: string | undefined;

      if (selectedFile) {
        if (selectedFile.size > 12 * 1024 * 1024) {
          throw new Error('Roadmap file must be 12 MB or smaller.');
        }
        base64Data = await readFileAsDataUrl(selectedFile);
        mimeType = selectedFile.type || 'application/octet-stream';
        originalName = selectedFile.name;
      }

      const resp = await fetch('/api/ai/parse-roadmap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          ...(base64Data ? { base64Data, mimeType, originalName } : {}),
          text: textInput.trim(),
          defaultLocation: 'Wayanad, Kerala, India',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not analyze roadmap.');
      setPreview(data as ParsedRoadmap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Roadmap analysis failed.');
    } finally {
      setParsing(false);
    }
  };

  const handleApply = async () => {
    if (!preview || !firebaseUser) return;
    setApplying(true);
    setError(null);
    try {
      const now = new Date().toISOString();
      const batch = writeBatch(db);

      let startStopOrder = 1;
      let startItinOrder = 1;

      if (replaceMode) {
        const [oldStops, oldItin] = await Promise.all([
          getDocs(query(collection(db, 'tours', tourId, 'routes'), where('tourId', '==', tourId))),
          getDocs(query(collection(db, 'tours', tourId, 'itinerary'), where('tourId', '==', tourId))),
        ]);
        oldStops.docs.forEach((d) => batch.delete(d.ref));
        oldItin.docs.forEach((d) => batch.delete(d.ref));
      } else {
        const [oldStops, oldItin] = await Promise.all([
          getDocs(query(collection(db, 'tours', tourId, 'routes'), where('tourId', '==', tourId))),
          getDocs(query(collection(db, 'tours', tourId, 'itinerary'), where('tourId', '==', tourId))),
        ]);
        startStopOrder = oldStops.size + 1;
        startItinOrder = oldItin.size + 1;
      }

      preview.stops.forEach((s, i) => {
        const ref = doc(collection(db, 'tours', tourId, 'routes'));
        batch.set(ref, {
          tourId,
          name: s.name.slice(0, 120),
          ...(s.address ? { address: s.address.slice(0, 240) } : {}),
          lat: s.lat,
          lng: s.lng,
          category: s.category,
          ...(s.distanceLabel ? { distanceLabel: s.distanceLabel.slice(0, 40) } : {}),
          ...(s.etaLabel ? { etaLabel: s.etaLabel.slice(0, 40) } : {}),
          ...(s.notes ? { notes: s.notes.slice(0, 500) } : {}),
          order: startStopOrder + i,
          updatedAt: now,
        });
      });

      preview.itinerary.forEach((item, i) => {
        const ref = doc(collection(db, 'tours', tourId, 'itinerary'));
        batch.set(ref, {
          tourId,
          day: item.day,
          dateLabel: item.dateLabel.slice(0, 40),
          time: item.time.slice(0, 30),
          title: item.title.slice(0, 120),
          ...(item.location ? { location: item.location.slice(0, 160) } : {}),
          ...(item.notes ? { notes: item.notes.slice(0, 600) } : {}),
          category: item.category,
          completed: false,
          order: startItinOrder + i,
          updatedAt: now,
        });
      });

      await batch.commit();

      // Update tour header info if extracted
      if (preview.tourTitle || preview.location || preview.summary) {
        const tourPatch: Record<string, string> = { updatedAt: now };
        if (preview.tourTitle) tourPatch.title = preview.tourTitle.slice(0, 120);
        if (preview.location) tourPatch.location = preview.location.slice(0, 120);
        if (preview.summary) tourPatch.description = preview.summary.slice(0, 2000);
        if (preview.startDate) tourPatch.startDate = preview.startDate.slice(0, 40);
        if (preview.endDate) tourPatch.endDate = preview.endDate.slice(0, 40);
        await updateDoc(doc(db, 'tours', tourId), tourPatch).catch(() => {});
      }

      await logActivity(
        firebaseUser.uid,
        profile?.displayName || 'Admin',
        `Uploaded roadmap automatically (${preview.stops.length} map stops, ${preview.itinerary.length} schedule items).`,
        'route',
        profile?.photoURL,
      );

      setSuccess(`Done! ${preview.stops.length} map stops & ${preview.itinerary.length} schedule items are now live.`);
      setPreview(null);
      setSelectedFile(null);
      setTextInput('');
      if (inputRef.current) inputRef.current.value = '';
      onApplied?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save roadmap.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 rounded-2xl p-3 space-y-2.5 shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-display font-bold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Upload Roadmap (Auto AI)
          </h3>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
            Upload photo/screenshot, PDF, or text plan — AI auto-sets your Map route, stops, times &amp; schedule.
          </p>
        </div>
      </div>

      {error && (
        <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-[11px] text-red-700 dark:text-red-300 flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-700 dark:text-emerald-300 flex items-start gap-1.5">
          <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      {!preview ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border border-dashed border-emerald-400 dark:border-emerald-700 bg-emerald-50/60 dark:bg-emerald-950/30 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/70 transition-colors truncate"
            >
              {selectedFile ? <FileText className="w-3.5 h-3.5 shrink-0" /> : <Upload className="w-3.5 h-3.5 shrink-0" />}
              <span className="truncate">{selectedFile ? selectedFile.name : 'Choose Image / PDF / TXT'}</span>
            </button>
            {selectedFile && (
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  if (inputRef.current) inputRef.current.value = '';
                }}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="image/*,.pdf,.txt,.csv,.json"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="hidden"
            />
          </div>

          <textarea
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            rows={2}
            placeholder="Or paste your trip plan here (e.g. Day 1: 7 AM Kozhikode → 10 AM Lakkidi → 12 PM Chembra Peak → 4 PM Banasura Dam)..."
            className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-900 dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
          />

          <button
            type="button"
            onClick={handleAnalyze}
            disabled={parsing || (!selectedFile && !textInput.trim())}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
          >
            {parsing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {parsing ? 'Reading roadmap automatically...' : 'Read Roadmap Automatically'}
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold text-slate-900 dark:text-white truncate">{preview.tourTitle || 'Extracted Roadmap'}</p>
              <button type="button" onClick={() => setPreview(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <MapPin className="w-3 h-3 text-blue-500" />
              {preview.stops.length} Map Stops · <CalendarDays className="w-3 h-3 text-emerald-500 ml-1" /> {preview.itinerary.length} Schedule Items
            </p>
            <div className="max-h-32 overflow-y-auto space-y-1 pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
              {preview.stops.map((s, i) => (
                <div key={i} className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                    {i + 1}. {s.name}
                  </span>
                  <span className="font-mono text-slate-400 shrink-0">
                    {s.lat.toFixed(2)},{s.lng.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" checked={replaceMode} onChange={() => setReplaceMode(true)} className="accent-emerald-600" />
              Replace old route
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" checked={!replaceMode} onChange={() => setReplaceMode(false)} className="accent-emerald-600" />
              Add to existing
            </label>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleApply}
              disabled={applying}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-60"
            >
              {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              {applying ? 'Saving...' : 'Apply Automatically'}
            </button>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
