import {
  addDoc,
  collection,
  doc,
  getDoc,
  setDoc,
  writeBatch,
} from './firestoreBridge.ts';
import { db } from './firebase.ts';
import { WAYANAD_ASSETS } from './files.ts';

export const DEFAULT_TOUR_ID = 'wayanad-2025';
export const MAIN_GROUP_ID = 'wayanad-main-group';

export async function initializeWayanadTourData(
  adminUid: string,
  adminName: string,
  adminPhoto = '',
): Promise<void> {
  const now = new Date().toISOString();
  const tourRef = doc(db, 'tours', DEFAULT_TOUR_ID);
  const existingTour = await getDoc(tourRef);
  if (existingTour.exists()) return;

  const batch = writeBatch(db);

  batch.set(tourRef, {
    title: 'Wayanad Friends Trip',
    location: 'Wayanad, Kerala, India',
    coverImage: WAYANAD_ASSETS.heroSplash,
    startDate: '2026-12-22',
    endDate: '2026-12-23',
    progress: 35,
    description:
      'A 2-day private friends tour through the misty tea estates, waterfalls, and mountain peaks of Wayanad.',
    hotelInfo: 'Green Mist Resort, Kalpetta — Check-in 01:00 PM',
    meetingPoint: 'Kozhikode Railway Station (Main Gate) at 06:30 AM',
    travelDetails: 'Private Tempo Traveller (AC, 26-seater) with luggage carrier',
    emergencyInfo: 'Kerala Police: 112 · Ambulance: 108 · Tour Lead: Super Admin',
    tourRules: 'Keep time at stops, stay together on trails, no littering, keep live GPS opt-in.',
    totalBudget: 84000,
    status: 'upcoming',
    createdBy: adminUid,
    createdAt: now,
    updatedAt: now,
  });

  const starterItinerary = [
    { day: 1, dateLabel: 'Day 1', time: '06:30 AM', title: 'Departure from Kozhikode', location: 'Kozhikode Railway Station', category: 'departure', notes: 'Boarding & quick coffee stop.' },
    { day: 1, dateLabel: 'Day 1', time: '09:00 AM', title: 'Lakkidi Viewpoint', location: 'Thamarassery Churam', category: 'attraction', notes: 'Group photo at the misty ghat viewpoint.' },
    { day: 1, dateLabel: 'Day 1', time: '11:00 AM', title: 'Chembra Peak Base', location: 'Meppadi', category: 'attraction', notes: 'Wear trekking shoes and carry water.' },
    { day: 1, dateLabel: 'Day 1', time: '01:30 PM', title: 'Lunch & Resort Check-in', location: 'Kalpetta', category: 'meal', notes: 'Freshen up before afternoon sightseeing.' },
    { day: 1, dateLabel: 'Day 1', time: '04:00 PM', title: 'Banasura Sagar Dam', location: 'Padinjarathara', category: 'attraction', notes: 'Sunset reflections & boating.' },
    { day: 2, dateLabel: 'Day 2', time: '08:30 AM', title: 'Edakkal Caves', location: 'Ambukuthi Hills', category: 'attraction', notes: 'Morning climb before heat builds.' },
    { day: 2, dateLabel: 'Day 2', time: '12:00 PM', title: 'Soochipara Waterfalls', location: 'Vellarimala', category: 'attraction', notes: 'Carry extra clothes and waterproof pouch.' },
    { day: 2, dateLabel: 'Day 2', time: '04:30 PM', title: 'Return Journey', location: 'Wayanad → Kozhikode', category: 'return', notes: 'Tea stop en route.' },
  ];

  starterItinerary.forEach((item, idx) => {
    batch.set(doc(collection(db, 'tours', DEFAULT_TOUR_ID, 'itinerary')), {
      tourId: DEFAULT_TOUR_ID,
      ...item,
      completed: false,
      order: idx + 1,
      updatedAt: now,
    });
  });

  const starterStops = [
    { name: 'Lakkidi Viewpoint (Start)', lat: 11.5125, lng: 76.0209, category: 'start', distanceLabel: '0 km', etaLabel: 'Start' },
    { name: 'Chembra Peak Base', lat: 11.5162, lng: 76.0897, category: 'attraction', distanceLabel: '14 km', etaLabel: '28 min' },
    { name: 'Banasura Sagar Dam', lat: 11.6701, lng: 75.9577, category: 'attraction', distanceLabel: '44 km', etaLabel: '1h 10m' },
    { name: 'Soochipara Waterfalls', lat: 11.5117, lng: 76.1636, category: 'attraction', distanceLabel: '62 km', etaLabel: '1h 35m' },
    { name: 'Edakkal Caves', lat: 11.6267, lng: 76.2345, category: 'end', distanceLabel: '78 km', etaLabel: '2h 05m' },
  ];

  starterStops.forEach((s, idx) => {
    batch.set(doc(collection(db, 'tours', DEFAULT_TOUR_ID, 'routes')), {
      tourId: DEFAULT_TOUR_ID,
      ...s,
      order: idx + 1,
      updatedAt: now,
    });
  });

  batch.set(doc(collection(db, 'tours', DEFAULT_TOUR_ID, 'announcements')), {
    tourId: DEFAULT_TOUR_ID,
    title: 'Welcome to TourMate — Wayanad Trip!',
    body: 'Upload your trip photos in the 5-column Gallery, share files in Group Chat, and check the Live Map for our updated roadmap.',
    priority: 'important',
    authorId: adminUid,
    authorName: adminName,
    createdAt: now,
  });

  const starterChecklist = [
    { label: 'Trekking shoes', category: 'Footwear' },
    { label: 'Extra pair of clothes', category: 'Clothing' },
    { label: 'Power bank & charger', category: 'Electronics' },
    { label: 'Raincoat / light jacket', category: 'Clothing' },
    { label: 'Govt ID card', category: 'Essentials' },
  ];
  starterChecklist.forEach((c) => {
    batch.set(doc(collection(db, 'tours', DEFAULT_TOUR_ID, 'checklist')), {
      tourId: DEFAULT_TOUR_ID,
      label: c.label,
      category: c.category,
      packed: false,
      updatedAt: now,
    });
  });

  batch.set(doc(db, 'groups', MAIN_GROUP_ID), {
    name: 'Afnan Friends',
    description: 'Official Afnan Friends group chat for announcements, polls, photos & trip updates.',
    photoURL: '/afnan-logo.png',
    isMainGroup: true,
    createdBy: adminUid,
    memberCount: 1,
    pinnedMessage: 'Welcome to Afnan Friends! Check Live Map for our Kerala roadmap.',
    lastMessageText: 'Afnan Friends group ready — say hi!',
    lastMessageAt: now,
    createdAt: now,
  });

  batch.set(doc(db, 'settings', 'global'), {
    appName: 'TourMate',
    guestGalleryEnabled: true,
    publicDownloadEnabled: true,
    originalDownloadEnabled: true,
    aiFaceRecognitionEnabled: true,
    maxUploadSizeMb: 25,
    storageQuotaMb: 2000,
    activeTourId: DEFAULT_TOUR_ID,
    updatedAt: now,
  });

  await batch.commit();

  await setDoc(doc(db, 'groups', MAIN_GROUP_ID, 'members', adminUid), {
    uid: adminUid,
    displayName: adminName,
    role: 'admin',
    muted: false,
    joinedAt: now,
  }).catch(() => {});

  await logActivity(adminUid, adminName, 'Initialized Wayanad tour dashboard & roadmap', 'tour', adminPhoto);
}

export async function logActivity(
  actorId: string,
  actorName: string,
  action: string,
  category: 'photo' | 'chat' | 'member' | 'route' | 'tour' | 'admin' | 'announcement',
  actorPhoto = '',
): Promise<void> {
  try {
    await addDoc(collection(db, 'activityLogs'), {
      actorId,
      actorName: (actorName || 'Member').slice(0, 80),
      actorPhoto: actorPhoto || '',
      action: action.slice(0, 200),
      category,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Non-fatal
  }
}

export async function createNotification(
  recipientId: string,
  title: string,
  body: string,
  category: 'message' | 'group' | 'photo' | 'announcement' | 'member' | 'schedule' | 'location' | 'reminder',
  linkTab?: string,
): Promise<void> {
  try {
    await addDoc(collection(db, 'notifications'), {
      recipientId,
      title: title.slice(0, 120),
      body: body.slice(0, 400),
      category,
      read: false,
      ...(linkTab ? { linkTab: linkTab.slice(0, 40) } : {}),
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Non-fatal
  }
}
