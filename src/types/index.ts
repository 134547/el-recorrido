export type UserRole = 'super_admin' | 'member' | 'guest';

export type NavTab =
  | 'dashboard'
  | 'gallery'
  | 'camera'
  | 'chat'
  | 'groups'
  | 'members'
  | 'tour'
  | 'profile'
  | 'admin'
  | 'notifications';

export interface UserProfile {
  uid: string;
  displayName: string;
  username: string;
  role: UserRole;
  status: 'active' | 'inactive';
  bio?: string;
  photoURL?: string;
  locationSharingEnabled: boolean;
  faceConsent: boolean;
  joinedAt: string;
  updatedAt: string;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phone?: string;
  birthday?: string;
  emergencyContact?: string;
  updatedAt: string;
}

export interface Tour {
  id: string;
  title: string;
  location: string;
  coverImage?: string;
  startDate: string;
  endDate: string;
  progress: number;
  description?: string;
  hotelInfo?: string;
  meetingPoint?: string;
  travelDetails?: string;
  emergencyInfo?: string;
  tourRules?: string;
  totalBudget?: number;
  status: 'upcoming' | 'active' | 'completed' | 'archived';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ItineraryItem {
  id: string;
  tourId: string;
  day: number;
  dateLabel: string;
  time: string;
  title: string;
  location?: string;
  notes?: string;
  category: 'departure' | 'attraction' | 'meal' | 'hotel' | 'rest' | 'return';
  completed: boolean;
  order: number;
  updatedAt: string;
}

export interface RouteStop {
  id: string;
  tourId: string;
  name: string;
  address?: string;
  lat: number;
  lng: number;
  category: 'start' | 'attraction' | 'restaurant' | 'hotel' | 'rest' | 'end';
  distanceLabel?: string;
  etaLabel?: string;
  notes?: string;
  order: number;
  updatedAt: string;
}

export interface TourExpense {
  id: string;
  tourId: string;
  title: string;
  category: 'transport' | 'hotel' | 'food' | 'tickets' | 'misc';
  amount: number;
  paidBy: string;
  createdBy: string;
  createdAt: string;
}

export interface Announcement {
  id: string;
  tourId: string;
  title: string;
  body: string;
  priority: 'normal' | 'important' | 'urgent';
  authorId: string;
  authorName: string;
  createdAt: string;
}

export interface ChecklistItem {
  id: string;
  tourId: string;
  label: string;
  category?: string;
  packed: boolean;
  updatedAt: string;
}

export type MediaAttachmentKind =
  | 'photo'
  | 'video'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'audio'
  | 'archive'
  | 'other'
  | 'gallery_ref';

export interface MediaItem {
  id: string;
  tourId: string;
  title?: string;
  url: string;
  hdUrl?: string;
  fileId?: string;
  mediaType: 'photo' | 'video';
  mimeType?: string;
  originalName?: string;
  albumId?: string;
  uploaderId: string;
  uploaderName: string;
  uploaderPhoto?: string;
  sizeBytes?: number;
  caption?: string;
  locationName?: string;
  tags?: string[];
  faceLabels?: string[];
  detectedFacesCount?: number;
  favoriteBy?: string[];
  likesCount: number;
  commentsCount: number;
  isContestEntry?: boolean;
  contestVotes?: number;
  isPublic: boolean;
  isDeleted: boolean;
  uploadedAt: string;
}

export interface MediaComment {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: string;
}

export interface FaceProfile {
  id: string;
  memberId?: string;
  displayName: string;
  photoURL?: string;
  visualDescriptor?: string;
  consented: boolean;
  approvedByAdmin: boolean;
  mediaCount?: number;
  isUnknown: boolean;
  createdAt: string;
}

export interface Album {
  id: string;
  tourId: string;
  name: string;
  description?: string;
  coverUrl?: string;
  albumType: 'common' | 'people' | 'location' | 'contest' | 'highlights';
  isPublic: boolean;
  createdBy: string;
  createdAt: string;
}

export interface MessageAttachment {
  id: string;
  name: string;
  url: string;
  hdUrl?: string;
  mimeType: string;
  sizeBytes: number;
  kind: MediaAttachmentKind;
  galleryMediaId?: string;
  fileId?: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderPhoto?: string;
  text: string;
  mediaUrl?: string;
  mediaType: 'none' | 'photo' | 'video' | 'document' | 'voice' | 'gallery_ref';
  mediaName?: string;
  mediaSize?: number;
  attachments?: MessageAttachment[];
  galleryMediaId?: string;
  replyToId?: string;
  replyToText?: string;
  forwarded?: boolean;
  pinned?: boolean;
  edited?: boolean;
  deleted: boolean;
  reactions?: Record<string, string[]>;
  deliveredTo?: string[];
  readBy?: string[];
  createdAt: string;
  updatedAt?: string;
}

export interface Conversation {
  id: string;
  participantIds: string[];
  lastMessageText?: string;
  lastMessageAt?: string;
  lastSenderId?: string;
  lastSenderName?: string;
  unreadCounts?: Record<string, number>;
  archivedBy?: string[];
  mutedBy?: string[];
  createdAt: string;
}

export interface Group {
  id: string;
  name: string;
  description?: string;
  photoURL?: string;
  isMainGroup: boolean;
  pinnedMessage?: string;
  createdBy: string;
  lastMessageText?: string;
  lastMessageAt?: string;
  lastSenderId?: string;
  lastSenderName?: string;
  unreadCounts?: Record<string, number>;
  memberCount: number;
  createdAt: string;
}

export interface GroupMember {
  uid: string;
  displayName?: string;
  role: 'admin' | 'member';
  muted: boolean;
  joinedAt: string;
}

export interface PollOption {
  id: string;
  text: string;
}

export interface Poll {
  id: string;
  question: string;
  options: PollOption[];
  votes: Record<string, string>; // uid -> optionId
  createdBy: string;
  creatorName?: string;
  closed: boolean;
  createdAt: string;
}

export interface LocationShare {
  uid: string;
  displayName: string;
  photoURL?: string;
  lat: number;
  lng: number;
  heading?: number;
  speedKmh?: number;
  statusNote?: string;
  sharingEnabled: boolean;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  recipientId: string;
  title: string;
  body: string;
  category: 'message' | 'group' | 'photo' | 'announcement' | 'member' | 'schedule' | 'location' | 'reminder';
  read: boolean;
  linkTab?: NavTab;
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  actorId: string;
  actorName: string;
  actorPhoto?: string;
  action: string;
  category: 'photo' | 'chat' | 'member' | 'route' | 'tour' | 'admin' | 'announcement';
  createdAt: string;
}

export interface AppSettings {
  appName: string;
  guestGalleryEnabled: boolean;
  publicDownloadEnabled: boolean;
  originalDownloadEnabled: boolean;
  aiFaceRecognitionEnabled: boolean;
  maxUploadSizeMb: number;
  storageQuotaMb: number;
  activeTourId?: string;
  updatedAt: string;
}

export interface WeatherData {
  temperatureC: number;
  feelsLikeC: number;
  humidity: number;
  windKmh: number;
  condition: string;
  weatherCode: number;
  highC: number;
  lowC: number;
  updatedAt: string;
}
