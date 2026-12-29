import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  KeyRound,
  Copy,
  Check,
  Eye,
  EyeOff,
  RefreshCw,
  Search,
  ShieldCheck,
  Loader2,
  Shuffle,
  Lock,
  X,
} from 'lucide-react';
import { apiGet, apiPost } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { formatRelativeTime } from '../lib/files.ts';

interface AdminCredentialRow {
  uid: string;
  username: string;
  displayName: string;
  role: 'super_admin' | 'member' | 'guest';
  status: 'active' | 'inactive';
  phone?: string;
  passwordSet: boolean;
  passwordSource: 'env' | 'hashed';
  createdAt?: string;
  updatedAt?: string;
  lastLoginAt?: string;
}

interface CredentialsResponse {
  source: 'supabase' | 'cache';
  users: AdminCredentialRow[];
}

function generateReadablePassword(length = 10): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

interface AdminUserCredentialsSectionProps {
  sessionPasswords?: Record<string, string>;
  onSessionPasswordSaved?: (uid: string, password: string) => void;
}

export function AdminUserCredentialsSection({
  sessionPasswords: externalSessionPasswords,
  onSessionPasswordSaved,
}: AdminUserCredentialsSectionProps = {}) {
  const { isAdmin, firebaseUser } = useAuth();
  const [users, setUsers] = useState<AdminCredentialRow[]>([]);
  const [source, setSource] = useState<'supabase' | 'cache'>('supabase');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Inline password set/reset editor state
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showInputPassword, setShowInputPassword] = useState(true);
  const [savingUid, setSavingUid] = useState<string | null>(null);

  // Newly created/changed passwords kept strictly in JS memory for this Super Admin session only
  // (never persisted to database, localStorage, or logs)
  const [localSessionPasswords, setLocalSessionPasswords] = useState<Record<string, string>>({});
  const sessionPasswords = externalSessionPasswords ?? localSessionPasswords;
  const [revealedUids, setRevealedUids] = useState<Record<string, boolean>>({});

  const loadCredentials = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiGet<CredentialsResponse>('/api/admin/users/credentials');
      setSource(data.source === 'supabase' ? 'supabase' : 'cache');
      setUsers(Array.isArray(data.users) ? data.users : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load user credentials.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadCredentials();
  }, [loadCredentials]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      setError('Clipboard copy blocked on this browser.');
    }
  };

  const handleSavePassword = async (row: AdminCredentialRow) => {
    const trimmed = newPassword.trim();
    if (trimmed.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setSavingUid(row.uid);
    setError(null);
    try {
      await apiPost(`/api/admin/users/${encodeURIComponent(row.uid)}/reset-password`, {
        password: trimmed,
      });
      if (onSessionPasswordSaved) {
        onSessionPasswordSaved(row.uid, trimmed);
      } else {
        setLocalSessionPasswords((prev) => ({ ...prev, [row.uid]: trimmed }));
      }
      setRevealedUids((prev) => ({ ...prev, [row.uid]: true }));
      setEditingUid(null);
      setNewPassword('');
      await loadCredentials();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setSavingUid(null);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q),
    );
  }, [users, search]);

  if (!isAdmin) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
        <Lock className="w-6 h-6 mx-auto text-red-500" />
        <p className="text-sm font-semibold text-slate-900 dark:text-white">Super Admin Only</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Only the Super Admin can open the User credentials section.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Header & Honest Security Notice */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h2 className="font-display font-bold text-sm lg:text-base text-slate-900 dark:text-white">
                User Credentials ({users.length})
              </h2>
            </div>
            <p className="text-[11px] lg:text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Visible exclusively to Super Admin. Previously saved passwords use one-way encryption and cannot be decrypted — click <span className="font-semibold text-slate-700 dark:text-slate-200">Change Password</span> to set or generate a new one, then view &amp; copy it right here during this session.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              {source === 'supabase' ? 'Supabase' : 'Cache'}
            </span>
            <button
              type="button"
              onClick={loadCredentials}
              disabled={loading}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-60"
              title="Refresh user list"
              aria-label="Refresh user list"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or @username..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        {error && (
          <div className="px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="shrink-0">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* List / Responsive Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
            Loading users...
          </div>
        ) : filteredUsers.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-500">No matching users found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="hidden lg:table-header-group bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-4">Member</th>
                  <th className="py-2.5 px-4">Username</th>
                  <th className="py-2.5 px-4">Role / Status</th>
                  <th className="py-2.5 px-4">Password</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredUsers.map((row) => {
                  const sessionPass = sessionPasswords[row.uid];
                  const isRevealed = Boolean(revealedUids[row.uid]);
                  const isSelf = row.uid === firebaseUser?.uid;
                  const isEnvAdmin = row.passwordSource === 'env';
                  const isEditing = editingUid === row.uid;

                  return (
                    <React.Fragment key={row.uid}>
                      <tr className="flex flex-col lg:table-row p-3.5 lg:p-0 gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                        {/* Member */}
                        <td className="lg:py-3 lg:px-4">
                          <div className="flex items-center justify-between lg:block gap-2">
                            <div className="min-w-0">
                              <p className="text-xs lg:text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {row.displayName}
                              </p>
                              <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {row.lastLoginAt
                                  ? `Last login ${formatRelativeTime(row.lastLoginAt)}`
                                  : row.phone || 'No login recorded yet'}
                              </p>
                            </div>
                            <span className="lg:hidden text-[10px] text-slate-500 shrink-0">
                              {row.role === 'super_admin' ? 'Admin' : 'Member'} · {row.status}
                            </span>
                          </div>
                        </td>

                        {/* Username */}
                        <td className="lg:py-3 lg:px-4">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs text-slate-800 dark:text-slate-200 select-all">
                              {row.username}
                            </span>
                            <button
                              type="button"
                              onClick={() => copyText(`u:${row.uid}`, row.username)}
                              className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                              title="Copy username"
                              aria-label={`Copy username ${row.username}`}
                            >
                              {copiedKey === `u:${row.uid}` ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </td>

                        {/* Role / Status (desktop column) */}
                        <td className="hidden lg:table-cell py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            {row.role === 'super_admin' && (
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            )}
                            {row.role === 'super_admin' ? 'Super Admin' : 'Member'}
                          </span>
                          <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                          <span className={row.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}>
                            {row.status}
                          </span>
                        </td>

                        {/* Password status or newly set session password */}
                        <td className="lg:py-3 lg:px-4">
                          {sessionPass ? (
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                                {isRevealed ? sessionPass : '••••••••'}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedUids((prev) => ({ ...prev, [row.uid]: !isRevealed }))
                                }
                                className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500"
                                title={isRevealed ? 'Hide password' : 'Show password'}
                                aria-label="Toggle password visibility"
                              >
                                {isRevealed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  copyText(
                                    `c:${row.uid}`,
                                    `Username: ${row.username}\nPassword: ${sessionPass}`,
                                  )
                                }
                                className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold inline-flex items-center gap-1"
                                title="Copy username & password"
                              >
                                {copiedKey === `c:${row.uid}` ? (
                                  <>
                                    <Check className="w-3 h-3" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    Copy Login
                                  </>
                                )}
                              </button>
                            </div>
                          ) : isEnvAdmin ? (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              Managed in server secrets
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {row.passwordSet ? 'Encrypted (reset to view)' : 'Not set'}
                            </span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="lg:py-3 lg:px-4 lg:text-right">
                          {isEnvAdmin ? (
                            <span className="text-[10px] text-slate-400">Protected</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingUid(null);
                                  setNewPassword('');
                                } else {
                                  setEditingUid(row.uid);
                                  setNewPassword(generateReadablePassword(10));
                                  setShowInputPassword(true);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:border-emerald-400 text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                            >
                              <KeyRound className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                              {isEditing ? 'Cancel' : 'Change Password'}
                            </button>
                          )}
                        </td>
                      </tr>

                      {/* Inline Password Editor Row */}
                      {isEditing && !isEnvAdmin && (
                        <tr className="bg-amber-50/40 dark:bg-amber-950/20">
                          <td colSpan={5} className="p-3 lg:px-4">
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                              <div className="relative flex-1">
                                <input
                                  type={showInputPassword ? 'text' : 'password'}
                                  value={newPassword}
                                  onChange={(e) => setNewPassword(e.target.value)}
                                  placeholder="New password (min 6 characters)"
                                  autoComplete="new-password"
                                  className="w-full pl-3 pr-16 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                />
                                <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => setNewPassword(generateReadablePassword(10))}
                                    className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                                    title="Generate random password"
                                    aria-label="Generate random password"
                                  >
                                    <Shuffle className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setShowInputPassword((v) => !v)}
                                    className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                                    title={showInputPassword ? 'Hide' : 'Show'}
                                    aria-label="Toggle input visibility"
                                  >
                                    {showInputPassword ? (
                                      <EyeOff className="w-3.5 h-3.5" />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={savingUid === row.uid}
                                onClick={() => handleSavePassword(row)}
                                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                              >
                                {savingUid === row.uid ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                                Save &amp; View
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
