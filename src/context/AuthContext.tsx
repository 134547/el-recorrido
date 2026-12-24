import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { doc, getDoc, setDoc, updateDoc, notifyAllDbListeners } from '../lib/firestoreBridge.ts';
import { apiGet, apiPost, setSessionToken } from '../lib/apiClient.ts';
import { db, ADMIN_USERNAME } from '../lib/firebase.ts';
import { wsClient } from '../lib/wsClient.ts';
import { DEFAULT_TOUR_ID } from '../lib/tourService.ts';
import type { UserProfile, UserPrivateInfo, AppSettings } from '../types/index.ts';

const DEFAULT_SETTINGS: AppSettings = {
  appName: 'TourMate',
  guestGalleryEnabled: true,
  publicDownloadEnabled: true,
  originalDownloadEnabled: true,
  aiFaceRecognitionEnabled: true,
  maxUploadSizeMb: 25,
  storageQuotaMb: 2000,
  activeTourId: DEFAULT_TOUR_ID,
  updatedAt: new Date().toISOString(),
};

export interface SessionUserCompat {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  username: string;
  emailVerified: boolean;
}

export interface DatabaseStatusInfo {
  provider: string;
  supabaseConfigured?: boolean;
  supabaseReady?: boolean;
  hasSupabaseUrl?: boolean;
  hasSupabaseServiceKey?: boolean;
  supabaseMissingTables?: string[];
  supabaseError?: string;
  tursoConfigured: boolean;
  tursoReady?: boolean;
  hasTursoUrl: boolean;
  hasTursoToken: boolean;
}

export interface StorageStatusInfo {
  configured: boolean;
  hasPublicKey: boolean;
  hasPrivateKey: boolean;
  hasUrlEndpoint: boolean;
}

interface AuthStatusResponse {
  adminUsername: string;
  adminClaimed: boolean;
  envAdminConfigured: boolean;
  database?: DatabaseStatusInfo;
  storage?: StorageStatusInfo;
  authenticated: boolean;
  profile?: UserProfile | null;
  privateInfo?: UserPrivateInfo | null;
}

interface AuthSessionResponse {
  token: string;
  profile: UserProfile;
  privateInfo: UserPrivateInfo;
}

interface AuthContextValue {
  firebaseUser: SessionUserCompat | null;
  profile: UserProfile | null;
  privateInfo: UserPrivateInfo | null;
  settings: AppSettings;
  authReady: boolean;
  authError: string | null;
  isAdmin: boolean;
  onlineUids: Set<string>;
  adminUsername: string;
  adminClaimed: boolean;
  envAdminConfigured: boolean;
  databaseStatus: DatabaseStatusInfo | null;
  storageStatus: StorageStatusInfo | null;
  login: (username: string, password: string) => Promise<void>;
  setupAdmin: (password: string, displayName?: string) => Promise<void>;
  changeCredentials: (currentPassword: string, newUsername?: string, newPassword?: string) => Promise<void>;
  signOut: () => Promise<void>;
  updateOwnProfile: (profilePatch: Partial<UserProfile>, privatePatch?: Partial<UserPrivateInfo>) => Promise<void>;
  refreshSettings: () => Promise<void>;
  refreshAuthStatus: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function toCompatUser(profile: UserProfile, privateInfo?: UserPrivateInfo | null): SessionUserCompat {
  return {
    uid: profile.uid,
    displayName: profile.displayName || profile.username,
    email: privateInfo?.email || `${profile.username}@tourmate.app`,
    photoURL: profile.photoURL || null,
    username: profile.username,
    emailVerified: true,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<SessionUserCompat | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivateInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [onlineUids, setOnlineUids] = useState<Set<string>>(new Set());
  const [adminUsername, setAdminUsername] = useState(ADMIN_USERNAME);
  const [adminClaimed, setAdminClaimed] = useState(true);
  const [envAdminConfigured, setEnvAdminConfigured] = useState(false);
  const [databaseStatus, setDatabaseStatus] = useState<DatabaseStatusInfo | null>(null);
  const [storageStatus, setStorageStatus] = useState<StorageStatusInfo | null>(null);

  const refreshSettings = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'settings', 'global'));
      if (snap.exists()) {
        setSettings({ ...DEFAULT_SETTINGS, ...(snap.data() as Partial<AppSettings>) });
      }
    } catch {
      // Keep public defaults
    }
  }, []);

  const applySession = useCallback(
    async (data: AuthSessionResponse) => {
      setSessionToken(data.token);
      setProfile(data.profile);
      setPrivateInfo(data.privateInfo);
      setFirebaseUser(toCompatUser(data.profile, data.privateInfo));
      setIsAdmin(data.profile.role === 'super_admin');
      setAuthError(null);
      setAdminClaimed(true);
      await refreshSettings();
      wsClient.connect(data.profile.photoURL || '');
      notifyAllDbListeners();
    },
    [refreshSettings],
  );

  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await apiGet<AuthStatusResponse>('/api/auth/status');
      setAdminUsername(status.adminUsername || ADMIN_USERNAME);
      setAdminClaimed(Boolean(status.adminClaimed));
      setEnvAdminConfigured(Boolean(status.envAdminConfigured));
      if (status.database) setDatabaseStatus(status.database);
      if (status.storage) setStorageStatus(status.storage);
      if (status.authenticated && status.profile) {
        setProfile(status.profile);
        setPrivateInfo(status.privateInfo ?? null);
        setFirebaseUser(toCompatUser(status.profile, status.privateInfo));
        setIsAdmin(status.profile.role === 'super_admin');
        wsClient.connect(status.profile.photoURL || '');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('HTTP 404')) {
        setAuthError(msg);
      }
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    refreshAuthStatus();
    refreshSettings();
  }, [refreshAuthStatus, refreshSettings]);

  // Subscribe to WebSocket presence events
  useEffect(() => {
    return wsClient.subscribe((ev) => {
      if (ev.type === 'presence' || ev.type === 'auth_ok') {
        setOnlineUids(new Set(ev.onlineUids || []));
      }
    });
  }, []);

  const login = async (username: string, password: string) => {
    setAuthError(null);
    try {
      const data = await apiPost<AuthSessionResponse>('/api/auth/login', { username, password });
      await applySession(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed.';
      setAuthError(msg);
      throw err;
    }
  };

  const setupAdmin = async (password: string, displayName?: string) => {
    setAuthError(null);
    try {
      const data = await apiPost<AuthSessionResponse>('/api/auth/setup-admin', { password, displayName });
      await applySession(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Admin setup failed.';
      setAuthError(msg);
      throw err;
    }
  };

  const changeCredentials = async (currentPassword: string, newUsername?: string, newPassword?: string) => {
    const resp = await apiPost<{ ok: boolean; username: string }>('/api/auth/change-password', {
      currentPassword,
      ...(newUsername?.trim() ? { newUsername: newUsername.trim() } : {}),
      ...(newPassword ? { newPassword } : {}),
    });
    setProfile((prev) => (prev ? { ...prev, username: resp.username } : prev));
    setFirebaseUser((prev) => (prev ? { ...prev, username: resp.username } : prev));
  };

  const signOut = async () => {
    try {
      await apiPost('/api/auth/logout', {});
    } catch {
      // Ignore network error on logout
    }
    wsClient.disconnect();
    setSessionToken(null);
    setFirebaseUser(null);
    setProfile(null);
    setPrivateInfo(null);
    setIsAdmin(false);
    setOnlineUids(new Set());
    setAuthError(null);
  };

  const updateOwnProfile = async (
    profilePatch: Partial<UserProfile>,
    privatePatch?: Partial<UserPrivateInfo>,
  ) => {
    if (!firebaseUser || !profile) return;
    const now = new Date().toISOString();

    const allowedKeys: Array<keyof UserProfile> = [
      'displayName',
      'username',
      'bio',
      'photoURL',
      'locationSharingEnabled',
      'faceConsent',
    ];
    const cleanPatch: Record<string, unknown> = { updatedAt: now };
    for (const k of allowedKeys) {
      if (profilePatch[k] !== undefined) cleanPatch[k] = profilePatch[k];
    }

    await updateDoc(doc(db, 'users', firebaseUser.uid), cleanPatch);
    setProfile((prev) => {
      if (!prev) return prev;
      const merged = { ...prev, ...cleanPatch } as UserProfile;
      setFirebaseUser(toCompatUser(merged, privateInfo));
      return merged;
    });

    if (privatePatch) {
      const nextPriv: UserPrivateInfo = {
        uid: firebaseUser.uid,
        email: privatePatch.email !== undefined ? privatePatch.email.slice(0, 120) : privateInfo?.email || '',
        phone: privatePatch.phone !== undefined ? privatePatch.phone.slice(0, 32) : privateInfo?.phone || '',
        birthday: privatePatch.birthday !== undefined ? privatePatch.birthday.slice(0, 32) : privateInfo?.birthday || '',
        emergencyContact:
          privatePatch.emergencyContact !== undefined
            ? privatePatch.emergencyContact.slice(0, 160)
            : privateInfo?.emergencyContact || '',
        updatedAt: now,
      };
      await setDoc(doc(db, 'users', firebaseUser.uid, 'private', 'info'), nextPriv);
      setPrivateInfo(nextPriv);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        privateInfo,
        settings,
        authReady,
        authError,
        isAdmin,
        onlineUids,
        adminUsername,
        adminClaimed,
        envAdminConfigured,
        databaseStatus,
        storageStatus,
        login,
        setupAdmin,
        changeCredentials,
        signOut,
        updateOwnProfile,
        refreshSettings,
        refreshAuthStatus,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
