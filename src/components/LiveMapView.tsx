import React, { useEffect, useState, useRef, useMemo } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  MapPin,
  Navigation,
  ShieldCheck,
  Clock,
  Route as RouteIcon,
  LocateFixed,
  AlertCircle,
  Users,
  Plus,
  Edit3,
  Trash2,
  ArrowUp,
  ArrowDown,
  X,
  Check,
  Crosshair,
  Loader2,
} from 'lucide-react';
import {
  collection,
  doc,
  addDoc,
  setDoc,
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
import { wsClient } from '../lib/wsClient.ts';
import { DEFAULT_TOUR_ID, logActivity } from '../lib/tourService.ts';
import { haversineKm, formatRelativeTime } from '../lib/files.ts';
import { UserAvatar } from './BrandMark.tsx';
import { RoadmapUploadCard } from './RoadmapUploadCard.tsx';
import { KeralaRoad3DView } from './KeralaRoad3DView.tsx';
import { LiveDriveHUD } from './LiveDriveHUD.tsx';
import type { RouteStop, LocationShare } from '../types/index.ts';

const WAYANAD_DEFAULT_CENTER = { lat: 11.5854, lng: 76.092 };
const KERALA_BOUNDS = { north: 12.85, south: 8.15, west: 74.75, east: 77.48 };
const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

const FALLBACK_STOPS: RouteStop[] = [
  { id: 's1', tourId: DEFAULT_TOUR_ID, name: 'Lakkidi Viewpoint (Start)', lat: 11.5125, lng: 76.0209, category: 'start', distanceLabel: '0 km', etaLabel: 'Start', order: 1, updatedAt: '' },
  { id: 's2', tourId: DEFAULT_TOUR_ID, name: 'Chembra Peak Base', lat: 11.5162, lng: 76.0897, category: 'attraction', distanceLabel: '14 km', etaLabel: '28 min', order: 2, updatedAt: '' },
  { id: 's3', tourId: DEFAULT_TOUR_ID, name: 'Banasura Sagar Dam', lat: 11.6701, lng: 75.9577, category: 'attraction', distanceLabel: '44 km', etaLabel: '1 hr 10 min', order: 3, updatedAt: '' },
  { id: 's4', tourId: DEFAULT_TOUR_ID, name: 'Soochipara Waterfalls', lat: 11.5117, lng: 76.1636, category: 'attraction', distanceLabel: '62 km', etaLabel: '1 hr 35 min', order: 4, updatedAt: '' },
  { id: 's5', tourId: DEFAULT_TOUR_ID, name: 'Edakkal Caves', lat: 11.6267, lng: 76.2345, category: 'end', distanceLabel: '78 km', etaLabel: '2 hr 05 min', order: 5, updatedAt: '' },
];

const QUICK_PRESETS: Array<{
  name: string;
  address: string;
  lat: number;
  lng: number;
  category: RouteStop['category'];
}> = [
  { name: 'Kozhikode Railway Station', address: 'Kozhikode, Kerala', lat: 11.2468, lng: 75.7811, category: 'start' },
  { name: 'Lakkidi Viewpoint', address: 'Thamarassery Churam', lat: 11.5125, lng: 76.0209, category: 'attraction' },
  { name: 'Pookode Lake', address: 'Vythiri, Wayanad', lat: 11.5426, lng: 76.0273, category: 'attraction' },
  { name: 'Chembra Peak Base', address: 'Meppadi, Wayanad', lat: 11.5162, lng: 76.0897, category: 'attraction' },
  { name: 'Soochipara Waterfalls', address: 'Vellarimala, Wayanad', lat: 11.5117, lng: 76.1636, category: 'attraction' },
  { name: 'Banasura Sagar Dam', address: 'Padinjarathara', lat: 11.6701, lng: 75.9577, category: 'attraction' },
  { name: 'Edakkal Caves', address: 'Ambukuthi Hills', lat: 11.6267, lng: 76.2345, category: 'end' },
  { name: 'Kuruva Island', address: 'Mananthavady', lat: 11.8213, lng: 76.0921, category: 'attraction' },
  { name: 'Kalpetta Town (Lunch)', address: 'Kalpetta, Wayanad', lat: 11.6103, lng: 76.0831, category: 'restaurant' },
  { name: 'Meenmutty Waterfalls', address: 'Vaduvanchal, Wayanad', lat: 11.5141, lng: 76.2244, category: 'attraction' },
];

interface RouteSummary {
  distanceMeters: number;
  durationMillis: number;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function WayanadRouteLayer({
  stops,
  onSummary,
}: {
  stops: RouteStop[];
  onSummary: (s: RouteSummary | null) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const onSummaryRef = useRef(onSummary);
  onSummaryRef.current = onSummary;

  const origin = stops[0];
  const destination = stops[stops.length - 1];
  const intermediates = stops.slice(1, -1);

  const originKey = origin ? `${origin.lat},${origin.lng}` : '';
  const destKey = destination ? `${destination.lat},${destination.lng}` : '';
  const interKey = intermediates.map((s) => `${s.lat},${s.lng}`).join('|');

  useEffect(() => {
    if (!map || !routesLib) return;
    if (!originKey || !destKey || originKey === destKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      onSummaryRef.current(null);
      return;
    }

    const requestKey = `${originKey}->${interKey}->${destKey}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    let activePromise: ComputeRoutesPromise;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];

      const [oLat, oLng] = originKey.split(',').map(Number);
      const [dLat, dLng] = destKey.split(',').map(Number);
      const wpList = interKey
        ? interKey.split('|').map((pair) => {
            const [lat, lng] = pair.split(',').map(Number);
            return { location: { lat, lng } };
          })
        : [];

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: oLat, lng: oLng },
        destination: { lat: dLat, lng: dLng },
        ...(wpList.length > 0 ? { intermediates: wpList } : {}),
        travelMode: 'DRIVING' as google.maps.TravelModeString,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastFetchedKeyRef.current = requestKey;
        const primary = routes?.[0];
        if (!primary) return;

        const lines = primary.createPolylines();
        lines.forEach((line: google.maps.Polyline) => {
          line.setOptions({ strokeColor: '#2563EB', strokeWeight: 5, strokeOpacity: 0.92 });
          line.setMap(map);
        });
        polylinesRef.current = lines;

        if (primary.viewport) {
          map.fitBounds(primary.viewport, 48);
        }

        onSummaryRef.current({
          distanceMeters: primary.distanceMeters ?? 0,
          durationMillis: primary.durationMillis ?? 0,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastFetchedKeyRef.current = requestKey;
        const msg = String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onSummaryRef.current(null);
      });

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, originKey, destKey, interKey]);

  return null;
}

export function LiveMapView() {
  const { firebaseUser, profile, isAdmin, settings, updateOwnProfile } = useAuth();
  const tourId = settings.activeTourId || DEFAULT_TOUR_ID;

  const [dbStops, setDbStops] = useState<RouteStop[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [liveShares, setLiveShares] = useState<LocationShare[]>([]);
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [mapMode, setMapMode] = useState<'kerala3d' | 'network3d' | 'livedrive'>('kerala3d');
  const [mapTypeId, setMapTypeId] = useState<'roadmap' | 'hybrid'>('hybrid');
  const [gpsEnabled, setGpsEnabled] = useState<boolean>(Boolean(profile?.locationSharingEnabled));
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [myCoords, setMyCoords] = useState<{ lat: number; lng: number } | null>(null);
  const watchIdRef = useRef<number | null>(null);

  // Custom Roadmap Builder state (Super Admin only)
  const [builderOpen, setBuilderOpen] = useState(false);
  const [pickOnMap, setPickOnMap] = useState(false);
  const [editingStopId, setEditingStopId] = useState<string | null>(null);
  const [stopName, setStopName] = useState('');
  const [stopAddress, setStopAddress] = useState('');
  const [stopLat, setStopLat] = useState('11.5854');
  const [stopLng, setStopLng] = useState('76.0920');
  const [stopCategory, setStopCategory] = useState<RouteStop['category']>('attraction');
  const [stopDist, setStopDist] = useState('');
  const [stopEta, setStopEta] = useState('');
  const [stopNotes, setStopNotes] = useState('');
  const [savingStop, setSavingStop] = useState(false);
  const [roadmapMsg, setRoadmapMsg] = useState<string | null>(null);

  const usingFallback = hasLoaded && dbStops.length === 0;
  const stops = usingFallback ? FALLBACK_STOPS : dbStops;

  // Load official admin-managed route stops
  useEffect(() => {
    const q = query(collection(db, 'tours', tourId, 'routes'), where('tourId', '==', tourId), limit(40));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<RouteStop, 'id'>) }))
          .sort((a, b) => a.order - b.order);
        setDbStops(list);
        setHasLoaded(true);
      },
      () => {
        setDbStops([]);
        setHasLoaded(true);
      },
    );
  }, [tourId]);

  // Subscribe to opt-in live member GPS shares
  useEffect(() => {
    if (!firebaseUser) return;
    const q = query(collection(db, 'locations'), where('sharingEnabled', '==', true), limit(50));
    return onSnapshot(
      q,
      (snap) => {
        setLiveShares(snap.docs.map((d) => d.data() as LocationShare));
      },
      () => {},
    );
  }, [firebaseUser]);

  // Sync opt-in GPS tracking strictly when enabled by user
  useEffect(() => {
    if (!gpsEnabled || !firebaseUser || !profile) {
      if (watchIdRef.current !== null) {
        navigator.geolocation?.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }

    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported by this browser.');
      setGpsEnabled(false);
      return;
    }

    setGpsError(null);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setMyCoords({ lat, lng });
        setDoc(doc(db, 'locations', firebaseUser.uid), {
          uid: firebaseUser.uid,
          displayName: profile.displayName,
          photoURL: profile.photoURL || '',
          lat,
          lng,
          heading: pos.coords.heading ?? 0,
          speedKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0,
          statusNote: 'On the way...',
          sharingEnabled: true,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
        wsClient.send({ type: 'location_ping', lat, lng, sharingEnabled: true });
      },
      (err) => {
        setGpsError(err.message || 'Location permission denied. Your location is not being shared.');
        setGpsEnabled(false);
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 },
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation?.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [gpsEnabled, firebaseUser, profile]);

  const handleToggleSharing = async () => {
    const next = !gpsEnabled;
    setGpsEnabled(next);
    await updateOwnProfile({ locationSharingEnabled: next });
    if (!next && firebaseUser) {
      deleteDoc(doc(db, 'locations', firebaseUser.uid)).catch(() => {});
      wsClient.send({ type: 'location_ping', lat: 0, lng: 0, sharingEnabled: false });
    }
  };

  const resetStopForm = () => {
    setEditingStopId(null);
    setStopName('');
    setStopAddress('');
    setStopLat('11.5854');
    setStopLng('76.0920');
    setStopCategory('attraction');
    setStopDist('');
    setStopEta('');
    setStopNotes('');
  };

  const startEditStop = (s: RouteStop) => {
    if (usingFallback) return;
    setBuilderOpen(true);
    setEditingStopId(s.id);
    setStopName(s.name);
    setStopAddress(s.address || '');
    setStopLat(String(s.lat));
    setStopLng(String(s.lng));
    setStopCategory(s.category);
    setStopDist(s.distanceLabel || '');
    setStopEta(s.etaLabel || '');
    setStopNotes(s.notes || '');
  };

  const handleMapClick = (e: { detail?: { latLng?: { lat: number; lng: number } | null } }) => {
    if (!isAdmin || !builderOpen || !pickOnMap) return;
    const ll = e.detail?.latLng;
    if (!ll) return;
    setStopLat(ll.lat.toFixed(6));
    setStopLng(ll.lng.toFixed(6));
    setRoadmapMsg('Coordinates picked from map! Enter a name and save the stop.');
  };

  const handleSaveStop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !firebaseUser) return;
    const lat = Number(stopLat);
    const lng = Number(stopLng);
    if (!stopName.trim() || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setRoadmapMsg('Please enter a valid stop name and coordinates.');
      return;
    }

    setSavingStop(true);
    setRoadmapMsg(null);
    try {
      const now = new Date().toISOString();
      const payload = {
        tourId,
        name: stopName.trim().slice(0, 120),
        address: stopAddress.trim().slice(0, 240) || undefined,
        lat,
        lng,
        category: stopCategory,
        distanceLabel: stopDist.trim().slice(0, 40) || undefined,
        etaLabel: stopEta.trim().slice(0, 40) || undefined,
        notes: stopNotes.trim().slice(0, 500) || undefined,
        updatedAt: now,
      };
      // Strip undefined fields for Firestore
      const cleanPayload = Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== undefined));

      if (editingStopId) {
        await updateDoc(doc(db, 'tours', tourId, 'routes', editingStopId), cleanPayload);
        setRoadmapMsg('Stop updated! Route recalculated.');
      } else {
        await addDoc(collection(db, 'tours', tourId, 'routes'), {
          ...cleanPayload,
          order: dbStops.length + 1,
        });
        await logActivity(
          firebaseUser.uid,
          profile?.displayName || 'Admin',
          `Added roadmap stop "${stopName.trim()}".`,
          'route',
          profile?.photoURL,
        );
        setRoadmapMsg('Custom stop added to your roadmap!');
      }
      resetStopForm();
      setPickOnMap(false);
    } catch (err) {
      setRoadmapMsg(err instanceof Error ? err.message : 'Failed to save stop.');
    } finally {
      setSavingStop(false);
    }
  };

  const handleLoadStarterStops = async () => {
    if (!isAdmin) return;
    setSavingStop(true);
    try {
      const batch = writeBatch(db);
      const now = new Date().toISOString();
      FALLBACK_STOPS.forEach((s, i) => {
        const ref = doc(collection(db, 'tours', tourId, 'routes'));
        batch.set(ref, {
          tourId,
          name: s.name,
          lat: s.lat,
          lng: s.lng,
          category: s.category,
          distanceLabel: s.distanceLabel,
          etaLabel: s.etaLabel,
          order: i + 1,
          updatedAt: now,
        });
      });
      await batch.commit();
      setRoadmapMsg('Starter stops saved — now edit, reorder, or add your own!');
    } finally {
      setSavingStop(false);
    }
  };

  const handleMoveStop = async (idx: number, dir: -1 | 1) => {
    if (!isAdmin || usingFallback) return;
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= dbStops.length) return;
    const a = dbStops[idx];
    const b = dbStops[targetIdx];
    await Promise.all([
      updateDoc(doc(db, 'tours', tourId, 'routes', a.id), { order: b.order, updatedAt: new Date().toISOString() }),
      updateDoc(doc(db, 'tours', tourId, 'routes', b.id), { order: a.order, updatedAt: new Date().toISOString() }),
    ]);
  };

  const handleDeleteStop = async (id: string) => {
    if (!isAdmin || usingFallback) return;
    await deleteDoc(doc(db, 'tours', tourId, 'routes', id));
    if (editingStopId === id) resetStopForm();
  };

  const distanceToNext = useMemo(() => {
    const target = stops.find((s) => s.id === selectedStopId) || stops[1] || stops[0];
    if (!target || !myCoords) return null;
    return haversineKm(myCoords.lat, myCoords.lng, target.lat, target.lng);
  }, [myCoords, stops, selectedStopId]);

  const draftLatNum = Number(stopLat);
  const draftLngNum = Number(stopLng);
  const validDraftPin =
    builderOpen &&
    pickOnMap &&
    Number.isFinite(draftLatNum) &&
    Number.isFinite(draftLngNum);

  const totalDistKm = routeSummary ? (routeSummary.distanceMeters / 1000).toFixed(1) : stops.length >= 2 ? '—' : '0.0';
  const totalEtaMin = routeSummary ? Math.round(routeSummary.durationMillis / 60000) : null;
  const formattedEta =
    totalEtaMin === null
      ? '—'
      : totalEtaMin >= 60
        ? `${Math.floor(totalEtaMin / 60)}h ${totalEtaMin % 60}m`
        : `${totalEtaMin} min`;

  return (
    <div className="space-y-2.5">
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="font-display font-bold text-base leading-tight">Kerala 3D Map &amp; Live Road</h1>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Kerala-only 3D route with place names &amp; live turn-by-turn drive.
            </p>
          </div>
          {firebaseUser && (
            <button
              type="button"
              onClick={handleToggleSharing}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold shrink-0 transition-colors ${
                gpsEnabled
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              <LocateFixed className="w-3 h-3" />
              {gpsEnabled ? 'GPS Live' : 'Share GPS'}
            </button>
          )}
        </div>

        {/* 3 crisp map view mode tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80">
          {[
            { id: 'kerala3d' as const, label: 'Kerala 3D' },
            { id: 'network3d' as const, label: '3D Road' },
            { id: 'livedrive' as const, label: 'Live Drive' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setMapMode(t.id)}
              className={`py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                mapMode === t.id
                  ? t.id === 'livedrive'
                    ? 'bg-teal-700 text-white shadow-sm'
                    : t.id === 'network3d'
                      ? 'bg-slate-900 text-amber-300 shadow-sm'
                      : 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {isAdmin && mapMode !== 'livedrive' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setBuilderOpen((v) => !v);
                setRoadmapMsg(null);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold transition-colors ${
                builderOpen
                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                  : 'bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
              }`}
            >
              {builderOpen ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
              {builderOpen ? 'Close Editor' : 'Add Stop'}
            </button>
            {mapMode === 'kerala3d' && (
              <button
                type="button"
                onClick={() => setMapTypeId((m) => (m === 'hybrid' ? 'roadmap' : 'hybrid'))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              >
                {mapTypeId === 'hybrid' ? '3D Satellite' : 'Street Map'}
              </button>
            )}
          </div>
        )}
      </div>

      {isAdmin && mapMode !== 'livedrive' && (
        <RoadmapUploadCard
          onApplied={() => setRoadmapMsg('Roadmap uploaded & applied automatically! Map and Itinerary updated.')}
        />
      )}

      {gpsError && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{gpsError}</span>
        </div>
      )}

      {/* Super Admin Custom Roadmap Builder */}
      {isAdmin && builderOpen && (
        <div className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800/70 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
                {editingStopId ? 'Edit Roadmap Stop' : 'Add Your Custom Roadmap Stop'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pick a popular Wayanad place, tap anywhere on the map below, or enter custom details. The live route updates automatically!
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPickOnMap((p) => !p)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                pickOnMap
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              {pickOnMap ? 'Tap on Map Active' : 'Pick Location on Map'}
            </button>
          </div>

          {/* Quick Place Presets */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
              Quick Place Presets
            </p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => {
                    setStopName(p.name);
                    setStopAddress(p.address);
                    setStopLat(String(p.lat));
                    setStopLng(String(p.lng));
                    setStopCategory(p.category);
                    setRoadmapMsg(`Filled "${p.name}". Click Save Stop to add it to your route.`);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-700 dark:hover:text-blue-300 text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors"
                >
                  + {p.name}
                </button>
              ))}
            </div>
          </div>

          {roadmapMsg && (
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
              {roadmapMsg}
            </div>
          )}

          <form onSubmit={handleSaveStop} className="grid grid-cols-1 sm:grid-cols-6 gap-3">
            <input
              type="text"
              value={stopName}
              onChange={(e) => setStopName(e.target.value)}
              placeholder="Stop name (e.g. Resort / Falls)"
              required
              maxLength={120}
              className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={stopAddress}
              onChange={(e) => setStopAddress(e.target.value)}
              placeholder="Area / Address (optional)"
              maxLength={240}
              className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
            <select
              value={stopCategory}
              onChange={(e) => setStopCategory(e.target.value as RouteStop['category'])}
              className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="start">Start Point</option>
              <option value="attraction">Attraction / Spot</option>
              <option value="restaurant">Food / Lunch</option>
              <option value="hotel">Hotel / Stay</option>
              <option value="rest">Rest / Tea Stop</option>
              <option value="end">End Point</option>
            </select>

            <input
              type="number"
              step="any"
              value={stopLat}
              onChange={(e) => setStopLat(e.target.value)}
              placeholder="Latitude"
              required
              className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white"
            />
            <input
              type="number"
              step="any"
              value={stopLng}
              onChange={(e) => setStopLng(e.target.value)}
              placeholder="Longitude"
              required
              className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={stopDist}
              onChange={(e) => setStopDist(e.target.value)}
              placeholder="Distance (optional)"
              className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={stopEta}
              onChange={(e) => setStopEta(e.target.value)}
              placeholder="ETA (optional)"
              className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={stopNotes}
              onChange={(e) => setStopNotes(e.target.value)}
              placeholder="Notes for crew (e.g. carry trekking shoes, ticket counter closes 2 PM)"
              maxLength={500}
              className="sm:col-span-4 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
            <div className="sm:col-span-2 flex items-center gap-2">
              <button
                type="submit"
                disabled={savingStop}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60"
              >
                {savingStop ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                {editingStopId ? 'Update Stop' : 'Save Stop'}
              </button>
              {editingStopId && (
                <button
                  type="button"
                  onClick={resetStopForm}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          {usingFallback && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span>Currently previewing the default Wayanad route. Add your own stop above or save the starter route to customize it:</span>
              <button
                type="button"
                disabled={savingStop}
                onClick={handleLoadStarterStops}
                className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold"
              >
                Save Starter Route
              </button>
            </div>
          )}
        </div>
      )}

      <div className="space-y-2.5">
        {/* Map Canvas: Kerala 3D / Dark 3D Road Network / Live Drive HUD */}
        {mapMode === 'livedrive' ? (
          <LiveDriveHUD
            stops={stops}
            initialStopIdx={Math.max(0, stops.findIndex((s) => s.id === selectedStopId))}
            onExit={() => setMapMode('kerala3d')}
          />
        ) : mapMode === 'network3d' ? (
          <KeralaRoad3DView
            stops={stops}
            selectedStopId={selectedStopId}
            onSelectStop={(id) => setSelectedStopId(id)}
            liveShares={liveShares}
            userPos={myCoords ? { lat: myCoords.lat, lng: myCoords.lng } : null}
          />
        ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden relative h-[330px]">
          {GOOGLE_MAPS_API_KEY ? (
            <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language="en" region="IN">
              <GoogleMap
                defaultCenter={WAYANAD_DEFAULT_CENTER}
                defaultZoom={11}
                defaultTilt={50}
                mapTypeId={mapTypeId}
                restriction={{ latLngBounds: KERALA_BOUNDS, strictBounds: true }}
                minZoom={10}
                maxZoom={19}
                mapId="DEMO_MAP_ID"
                gestureHandling="greedy"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                onClick={handleMapClick}
                className="w-full h-full"
              >
                <WayanadRouteLayer stops={stops} onSummary={setRouteSummary} />

                {stops.map((stop, idx) => (
                  <AdvancedMarker
                    key={stop.id}
                    position={{ lat: stop.lat, lng: stop.lng }}
                    title={stop.name}
                    onClick={() => setSelectedStopId(stop.id)}
                  >
                    <div className="flex flex-col items-center">
                      <span className="mb-0.5 px-1.5 py-0.5 rounded bg-slate-900/90 text-white text-[9px] font-semibold shadow-sm whitespace-nowrap max-w-[120px] truncate border border-white/25">
                        {stop.name}
                      </span>
                      <div
                        className={`w-6 h-6 rounded-full text-[10px] font-bold shadow-md border-2 border-white flex items-center justify-center ${
                          stop.category === 'start'
                            ? 'bg-emerald-600 text-white'
                            : stop.category === 'end'
                              ? 'bg-rose-600 text-white'
                              : 'bg-blue-600 text-white'
                        }`}
                      >
                        {idx + 1}
                      </div>
                    </div>
                  </AdvancedMarker>
                ))}

                {validDraftPin && (
                  <AdvancedMarker position={{ lat: draftLatNum, lng: draftLngNum }} title="New stop location">
                    <div className="w-6 h-6 rounded-full bg-amber-400 border-2 border-slate-950 shadow-lg flex items-center justify-center">
                      <Plus className="w-3.5 h-3.5 text-slate-950" />
                    </div>
                  </AdvancedMarker>
                )}

                {liveShares.map((loc) => (
                  <AdvancedMarker
                    key={loc.uid}
                    position={{ lat: loc.lat, lng: loc.lng }}
                    title={`${loc.displayName} (Live)`}
                  >
                    <div className="p-0.5 rounded-full bg-white shadow-lg ring-2 ring-emerald-500">
                      <UserAvatar src={loc.photoURL} name={loc.displayName} size="sm" />
                    </div>
                  </AdvancedMarker>
                ))}
              </GoogleMap>
            </APIProvider>
          ) : (
            <KeralaRoad3DView
              stops={stops}
              selectedStopId={selectedStopId}
              onSelectStop={(id) => setSelectedStopId(id)}
              liveShares={liveShares}
              userPos={myCoords ? { lat: myCoords.lat, lng: myCoords.lng } : null}
            />
          )}

          {/* Floating route summary card */}
          <div className="absolute top-2.5 left-2.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 shadow-md flex items-center gap-3 text-[10px]">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              <RouteIcon className="w-3 h-3 text-blue-600" />
              {totalDistKm === '—' ? '—' : `${totalDistKm} km`}
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              <Clock className="w-3 h-3 text-emerald-600" />
              {formattedEta}
            </span>
          </div>

          {!isAdmin && (
            <button
              type="button"
              onClick={() => setMapTypeId((m) => (m === 'hybrid' ? 'roadmap' : 'hybrid'))}
              className="absolute top-2.5 right-2.5 px-2 py-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-[9px] font-bold shadow-md text-slate-800 dark:text-white"
            >
              {mapTypeId === 'hybrid' ? '3D Sat' : 'Road'}
            </button>
          )}

          {isAdmin && builderOpen && pickOnMap && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-amber-500 text-slate-950 px-3 py-1 rounded-full text-[10px] font-semibold shadow-md whitespace-nowrap">
              Tap map to pick stop coordinates
            </div>
          )}
        </div>
        )}

        {/* Route Stops & Live Members */}
        <div className="space-y-2.5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-xs">
                {usingFallback ? 'Preview Route Stops' : 'Your Custom Roadmap'}
              </h2>
              <span className="text-[10px] text-slate-500 tabular-nums">{stops.length} stops</span>
            </div>
            <div className="space-y-1.5 max-h-[260px] overflow-y-auto">
              {stops.map((s, idx) => (
                <div
                  key={s.id}
                  className={`p-2.5 rounded-xl border flex items-center gap-2.5 transition-colors ${
                    selectedStopId === s.id
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                      : 'border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedStopId(s.id)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    <span className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 text-white ${
                      s.category === 'start' ? 'bg-emerald-600' : s.category === 'end' ? 'bg-rose-600' : 'bg-blue-600'
                    }`}>
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold truncate">{s.name}</p>
                      <p className="text-[11px] text-slate-500 truncate">{s.distanceLabel || s.category}{s.etaLabel ? ` · ${s.etaLabel}` : ''}</p>
                    </div>
                  </button>

                  {isAdmin && !usingFallback && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleMoveStop(idx, -1)}
                        disabled={idx === 0}
                        title="Move earlier"
                        className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-25"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveStop(idx, 1)}
                        disabled={idx === stops.length - 1}
                        title="Move later"
                        className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-25"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditStop(s)}
                        title="Edit stop"
                        className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-blue-600 dark:text-blue-400"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteStop(s.id)}
                        title="Delete stop"
                        className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {distanceToNext !== null && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <Navigation className="w-3.5 h-3.5 text-emerald-600" />
                <span className="tabular-nums">Your distance to stop: <strong>{distanceToNext.toFixed(1)} km</strong></span>
              </div>
            )}
          </div>

          {firebaseUser ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
              <h2 className="font-display font-bold text-sm flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-600" />
                Sharing Live Location ({liveShares.length})
              </h2>
              {liveShares.length === 0 ? (
                <p className="text-xs text-slate-500 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>No one is currently sharing GPS. Location tracking is strictly opt-in and never enabled without member consent.</span>
                </p>
              ) : (
                <div className="space-y-2">
                  {liveShares.map((loc) => (
                    <div key={loc.uid} className="flex items-center gap-2.5 text-xs">
                      <UserAvatar src={loc.photoURL} name={loc.displayName} size="sm" online />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold truncate">{loc.displayName}</p>
                        <p className="text-[11px] text-slate-500">{loc.statusNote || 'Sharing GPS'} · {formatRelativeTime(loc.updatedAt)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-[11px] text-slate-500 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Kerala 3D route is public to view. Live crew locations are hidden until login.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
