import React, { useEffect, useState, useMemo } from 'react';
import {
  MapPin,
  Calendar,
  Clock,
  CheckCircle2,
  Circle,
  Hotel,
  Bus,
  ShieldAlert,
  BookOpen,
  Wallet,
  Plus,
  Trash2,
  CheckSquare,
  Square,
  Loader2,
  Navigation,
} from 'lucide-react';
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
} from '../lib/firestoreBridge.ts';
import { db } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DEFAULT_TOUR_ID, logActivity } from '../lib/tourService.ts';
import { WAYANAD_ASSETS } from '../lib/files.ts';
import { SafeMediaImage } from './BrandMark.tsx';
import { RoadmapUploadCard } from './RoadmapUploadCard.tsx';
import type {
  Tour,
  ItineraryItem,
  RouteStop,
  TourExpense,
  ChecklistItem,
  NavTab,
} from '../types/index.ts';

interface TourDetailsViewProps {
  onNavigate: (tab: NavTab) => void;
  isGuestMode?: boolean;
  onRequestLogin?: () => void;
}

type DetailTab = 'itinerary' | 'places' | 'info' | 'expenses' | 'checklist';

export function TourDetailsView({ onNavigate, isGuestMode = false }: TourDetailsViewProps) {
  const { firebaseUser, profile, isAdmin, settings } = useAuth();
  const tourId = settings.activeTourId || DEFAULT_TOUR_ID;
  const guestView = isGuestMode || !firebaseUser;

  const [tab, setTab] = useState<DetailTab>('itinerary');
  const [tour, setTour] = useState<Tour | null>(null);
  const [itinerary, setItinerary] = useState<ItineraryItem[]>([]);
  const [stops, setStops] = useState<RouteStop[]>([]);
  const [expenses, setExpenses] = useState<TourExpense[]>([]);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Add Expense form
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCategory, setExpCategory] = useState<TourExpense['category']>('food');
  const [addingExp, setAddingExp] = useState(false);

  // Add Checklist item form
  const [chkLabel, setChkLabel] = useState('');
  const [chkCategory, setChkCategory] = useState('Essentials');
  const [addingChk, setAddingChk] = useState(false);

  useEffect(() => {
    const unsubTour = onSnapshot(doc(db, 'tours', tourId), (snap) => {
      if (snap.exists()) setTour({ ...(snap.data() as Tour), id: snap.id });
      setLoading(false);
    });
    const unsubItin = onSnapshot(
      query(collection(db, 'tours', tourId, 'itinerary'), where('tourId', '==', tourId)),
      (snap) => {
        setItinerary(
          snap.docs
            .map((d) => ({ ...(d.data() as ItineraryItem), id: d.id }))
            .sort((a, b) => a.order - b.order),
        );
      },
    );
    const unsubRoutes = onSnapshot(
      query(collection(db, 'tours', tourId, 'routes'), where('tourId', '==', tourId)),
      (snap) => {
        setStops(
          snap.docs
            .map((d) => ({ ...(d.data() as RouteStop), id: d.id }))
            .sort((a, b) => a.order - b.order),
        );
      },
    );
    const unsubExp = guestView
      ? () => {}
      : onSnapshot(
          query(collection(db, 'tours', tourId, 'expenses'), where('tourId', '==', tourId)),
          (snap) => {
            setExpenses(
              snap.docs
                .map((d) => ({ ...(d.data() as TourExpense), id: d.id }))
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
            );
          },
        );
    const unsubChk = guestView
      ? () => {}
      : onSnapshot(
          query(collection(db, 'tours', tourId, 'checklist'), where('tourId', '==', tourId)),
          (snap) => {
            setChecklist(snap.docs.map((d) => ({ ...(d.data() as ChecklistItem), id: d.id })));
          },
        );

    return () => {
      unsubTour();
      unsubItin();
      unsubRoutes();
      unsubExp();
      unsubChk();
    };
  }, [tourId, guestView]);

  const groupedByDay = useMemo(() => {
    const map = new Map<number, { label: string; items: ItineraryItem[] }>();
    for (const item of itinerary) {
      const existing = map.get(item.day);
      if (existing) existing.items.push(item);
      else map.set(item.day, { label: item.dateLabel, items: [item] });
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [itinerary]);

  const totalSpent = useMemo(() => expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0), [expenses]);
  const totalBudget = tour?.totalBudget || 84000;
  const budgetPct = Math.min(100, Math.round((totalSpent / Math.max(1, totalBudget)) * 100));

  const packedCount = useMemo(() => checklist.filter((c) => c.packed).length, [checklist]);

  const handleToggleItineraryDone = async (item: ItineraryItem) => {
    if (!isAdmin) return;
    await updateDoc(doc(db, 'tours', tourId, 'itinerary', item.id), {
      completed: !item.completed,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(expAmount);
    if (!firebaseUser || !expTitle.trim() || !Number.isFinite(num) || num <= 0) return;
    setAddingExp(true);
    try {
      await addDoc(collection(db, 'tours', tourId, 'expenses'), {
        tourId,
        title: expTitle.trim().slice(0, 120),
        category: expCategory,
        amount: num,
        paidBy: (profile?.displayName || 'Member').slice(0, 80),
        createdBy: firebaseUser.uid,
        createdAt: new Date().toISOString(),
      });
      await logActivity(
        firebaseUser.uid,
        profile?.displayName || 'Member',
        `Logged expense "${expTitle.trim()}" (₹${num.toLocaleString('en-IN')})`,
        'tour',
        profile?.photoURL,
      );
      setExpTitle('');
      setExpAmount('');
    } finally {
      setAddingExp(false);
    }
  };

  const handleDeleteExpense = async (exp: TourExpense) => {
    if (!isAdmin && exp.createdBy !== firebaseUser?.uid) return;
    await deleteDoc(doc(db, 'tours', tourId, 'expenses', exp.id));
  };

  const handleToggleChecklist = async (item: ChecklistItem) => {
    await updateDoc(doc(db, 'tours', tourId, 'checklist', item.id), {
      packed: !item.packed,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAddChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chkLabel.trim()) return;
    setAddingChk(true);
    try {
      await addDoc(collection(db, 'tours', tourId, 'checklist'), {
        tourId,
        label: chkLabel.trim().slice(0, 120),
        category: chkCategory.trim().slice(0, 60) || 'Essentials',
        packed: false,
        updatedAt: new Date().toISOString(),
      });
      setChkLabel('');
    } finally {
      setAddingChk(false);
    }
  };

  const handleDeleteChecklist = async (id: string) => {
    if (!isAdmin) return;
    await deleteDoc(doc(db, 'tours', tourId, 'checklist', id));
  };

  if (loading) {
    return (
      <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-2">
        <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
        <span className="text-sm">Loading tour details...</span>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-4">
      {/* Compact Hero Banner */}
      <div className="relative rounded-xl overflow-hidden shadow-sm min-h-[136px] flex flex-col justify-end">
        <SafeMediaImage
          src={tour?.coverImage || WAYANAD_ASSETS.heroSplash}
          alt={tour?.title || 'Wayanad Friends Trip'}
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/15" />
        <div className="relative z-10 p-3.5 flex items-end justify-between gap-2">
          <div className="text-white space-y-0.5 min-w-0">
            <p className="text-[10px] font-semibold text-emerald-300 flex items-center gap-1 truncate">
              <MapPin className="w-3 h-3 shrink-0" />
              {tour?.location || 'Wayanad, Kerala, India'}
            </p>
            <h1 className="font-display text-lg font-bold tracking-tight leading-tight truncate">
              {tour?.title || 'Wayanad Friends Trip'}
            </h1>
            <p className="text-[10px] text-slate-200 flex items-center gap-1 font-mono tabular-nums">
              <Calendar className="w-3 h-3" />
              {tour?.startDate || '2026-12-22'} → {tour?.endDate || '2026-12-23'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-semibold shadow shrink-0"
          >
            <Navigation className="w-3 h-3" />
            Map
          </button>
        </div>
      </div>

      {/* Compact Tabs */}
      <div className="flex items-center gap-0.5 overflow-x-auto pb-0.5 border-b border-slate-200 dark:border-slate-800">
        {(
          (guestView
            ? [
                { id: 'itinerary', label: 'Itinerary' },
                { id: 'places', label: `Places (${stops.length})` },
                { id: 'info', label: 'Info' },
              ]
            : [
                { id: 'itinerary', label: 'Itinerary' },
                { id: 'places', label: `Places (${stops.length})` },
                { id: 'info', label: 'Info' },
                { id: 'expenses', label: 'Expenses' },
                { id: 'checklist', label: `Bag (${packedCount}/${checklist.length})` },
              ]) as { id: DetailTab; label: string }[]
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap border-b-2 transition-colors ${
              tab === t.id
                ? 'border-blue-600 text-blue-600 dark:text-blue-400 dark:border-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ITINERARY TAB */}
      {tab === 'itinerary' && (
        <div className="space-y-3">
          {isAdmin && <RoadmapUploadCard />}
          {isAdmin && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const fd = new FormData(form);
                const day = Math.max(1, Math.min(30, Number(fd.get('day')) || 1));
                const time = String(fd.get('time') || '').trim().slice(0, 30) || '09:00 AM';
                const title = String(fd.get('title') || '').trim().slice(0, 120);
                const location = String(fd.get('location') || '').trim().slice(0, 160);
                const notes = String(fd.get('notes') || '').trim().slice(0, 600);
                const category = String(fd.get('category') || 'attraction') as ItineraryItem['category'];
                if (!title) return;
                await addDoc(collection(db, 'tours', tourId, 'itinerary'), {
                  tourId,
                  day,
                  dateLabel: `Day ${day}`,
                  time,
                  title,
                  location,
                  notes,
                  category,
                  completed: false,
                  order: itinerary.length + 1,
                  updatedAt: new Date().toISOString(),
                });
                form.reset();
              }}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200 dark:border-emerald-800/70 p-5 shadow-xs space-y-3"
            >
              <p className="font-display font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-emerald-600" />
                Add Stop to Your Roadmap
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                <input name="day" type="number" min={1} max={30} defaultValue={1} placeholder="Day" className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white" />
                <input name="time" type="text" defaultValue="09:00 AM" placeholder="09:00 AM" className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white" />
                <input name="title" type="text" required placeholder="Plan / Activity title" className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white" />
                <input name="location" type="text" placeholder="Place / Location" className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white" />
                <select name="category" defaultValue="attraction" className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white">
                  <option value="departure">Departure</option>
                  <option value="attraction">Attraction</option>
                  <option value="meal">Meal</option>
                  <option value="hotel">Hotel</option>
                  <option value="rest">Rest</option>
                  <option value="return">Return</option>
                </select>
                <input name="notes" type="text" placeholder="Notes (optional)" className="sm:col-span-5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white" />
                <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">
                  <Plus className="w-4 h-4" />
                  Add
                </button>
              </div>
            </form>
          )}

          {groupedByDay.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No itinerary items scheduled yet. {isAdmin ? 'Use the form above to add your custom Day 1, Day 2 roadmap!' : 'The organizer will publish the trip schedule here.'}
            </div>
          ) : (
            groupedByDay.map(([day, group]) => (
              <div
                key={day}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs"
              >
                <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white mb-5">
                  {group.label || `Day ${day}`}
                </h2>
                <div className="relative space-y-5 before:content-[''] before:absolute before:left-[92px] sm:before:left-[104px] before:top-2 before:bottom-2 before:w-px before:bg-slate-200 dark:before:bg-slate-800">
                  {group.items.map((item) => (
                    <div key={item.id} className="flex items-start gap-4 relative">
                      <span className="w-[74px] sm:w-[86px] shrink-0 text-right font-mono text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums pt-0.5">
                        {item.time}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleToggleItineraryDone(item)}
                        disabled={!isAdmin}
                        title={isAdmin ? 'Toggle completed' : undefined}
                        className={`relative z-10 shrink-0 mt-0.5 rounded-full bg-white dark:bg-slate-900 ${
                          isAdmin ? 'cursor-pointer' : 'cursor-default'
                        }`}
                      >
                        {item.completed ? (
                          <CheckCircle2 className="w-4.5 h-4.5 text-emerald-500" />
                        ) : (
                          <Circle className="w-4.5 h-4.5 text-blue-500" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 pb-1">
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className={`font-semibold text-sm ${
                              item.completed
                                ? 'text-slate-400 line-through'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {item.title}
                          </p>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => deleteDoc(doc(db, 'tours', tourId, 'itinerary', item.id))}
                              className="p-1 rounded-lg text-slate-400 hover:text-red-500 shrink-0"
                              title="Delete item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {item.location && (
                          <p className="text-xs text-blue-600 dark:text-blue-400 mt-0.5 flex items-center gap-1">
                            <MapPin className="w-3 h-3 shrink-0" />
                            {item.location}
                          </p>
                        )}
                        {item.notes && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                            {item.notes}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* PLACES TAB */}
      {tab === 'places' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {stops.length === 0 ? (
            <div className="sm:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
              No route stops added yet.
            </div>
          ) : (
            stops.map((s, idx) => (
              <div
                key={s.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs flex flex-col justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-semibold text-sm text-slate-900 dark:text-white">{s.name}</h3>
                    {s.address && <p className="text-xs text-slate-500 dark:text-slate-400">{s.address}</p>}
                    {s.notes && <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5">{s.notes}</p>}
                  </div>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-emerald-500" />
                    {s.distanceLabel || '—'} · {s.etaLabel || '—'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('map')}
                    className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Open Map
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* INFO TAB */}
      {tab === 'info' && (
        <div className="grid grid-cols-1 gap-3">
          {[
            { icon: BookOpen, title: 'Overview', body: tour?.description || 'Details will be shared by the organizer.' },
            { icon: Hotel, title: 'Hotel & Stay', body: tour?.hotelInfo || 'Not specified yet.' },
            { icon: MapPin, title: 'Meeting Point', body: tour?.meetingPoint || 'Not specified yet.' },
            { icon: Bus, title: 'Travel Details', body: tour?.travelDetails || 'Not specified yet.' },
            { icon: ShieldAlert, title: 'Emergency Contacts', body: tour?.emergencyInfo || 'Kerala Police: 112 · Ambulance: 108' },
            { icon: CheckCircle2, title: 'Tour Guidelines & Rules', body: tour?.tourRules || 'Travel safe and respect local nature.' },
          ].map((card) => (
            <div
              key={card.title}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-2"
            >
              <div className="flex items-center gap-2 text-slate-900 dark:text-white font-display font-semibold text-sm">
                <card.icon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                {card.title}
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                {card.body}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* EXPENSES TAB */}
      {tab === 'expenses' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Logged Expenses</p>
                <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  ₹{totalSpent.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Estimated Budget</p>
                <p className="font-mono text-base font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                  ₹{totalBudget.toLocaleString('en-IN')} ({budgetPct}%)
                </p>
              </div>
            </div>
            <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  budgetPct > 90 ? 'bg-red-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${budgetPct}%` }}
              />
            </div>
          </div>

          {/* Add Expense Form */}
          <form
            onSubmit={handleAddExpense}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs grid grid-cols-1 sm:grid-cols-12 gap-3"
          >
            <input
              type="text"
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
              placeholder="Expense item (e.g., Tea stop, parking)"
              maxLength={120}
              required
              className="sm:col-span-5 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            <input
              type="number"
              min="1"
              step="1"
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
              placeholder="Amount (₹)"
              required
              className="sm:col-span-3 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            <select
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value as TourExpense['category'])}
              className="sm:col-span-2 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="food">Food</option>
              <option value="transport">Transport</option>
              <option value="hotel">Hotel</option>
              <option value="tickets">Tickets</option>
              <option value="misc">Misc</option>
            </select>
            <button
              type="submit"
              disabled={addingExp}
              className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {addingExp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Add
            </button>
          </form>

          {/* Expenses Table */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 shadow-xs">
            {expenses.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                <Wallet className="w-7 h-7 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                No expenses recorded yet.
              </div>
            ) : (
              expenses.map((exp) => (
                <div key={exp.id} className="p-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-medium text-sm text-slate-900 dark:text-white truncate">{exp.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                      {exp.category} · Paid by {exp.paidBy}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono font-semibold text-sm text-slate-900 dark:text-white tabular-nums">
                      ₹{Number(exp.amount).toLocaleString('en-IN')}
                    </span>
                    {(isAdmin || exp.createdBy === firebaseUser?.uid) && (
                      <button
                        type="button"
                        onClick={() => handleDeleteExpense(exp)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                        title="Delete expense"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* CHECKLIST TAB */}
      {tab === 'checklist' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddChecklist}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row gap-3 shadow-xs"
          >
            <input
              type="text"
              value={chkLabel}
              onChange={(e) => setChkLabel(e.target.value)}
              placeholder="Add packing item..."
              maxLength={120}
              required
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            <input
              type="text"
              value={chkCategory}
              onChange={(e) => setChkCategory(e.target.value)}
              placeholder="Category"
              maxLength={60}
              className="sm:w-40 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={addingChk}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              Add Item
            </button>
          </form>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 shadow-xs">
            {checklist.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">Packing checklist is empty.</p>
            ) : (
              checklist.map((item) => (
                <div key={item.id} className="p-4 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => handleToggleChecklist(item)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    {item.packed ? (
                      <CheckSquare className="w-5 h-5 text-emerald-500 shrink-0" />
                    ) : (
                      <Square className="w-5 h-5 text-slate-300 dark:text-slate-600 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          item.packed
                            ? 'text-slate-400 line-through'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {item.label}
                      </p>
                      {item.category && (
                        <p className="text-[11px] text-slate-400">{item.category}</p>
                      )}
                    </div>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleDeleteChecklist(item.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 transition-colors"
                      title="Delete item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
