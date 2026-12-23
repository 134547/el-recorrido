import { apiPost } from './apiClient.ts';
import { wsClient } from './wsClient.ts';

// Lightweight drop-in Firestore client bridge backed by /api/db/* + WebSocket db_change broadcasts.
// Keeps all existing views and RBAC rules working seamlessly with username/password authentication.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DocumentData = Record<string, any>;

export interface BridgeDb {
  readonly __bridge: true;
}

export interface DocumentReference<T = DocumentData> {
  readonly kind: 'doc';
  readonly path: string;
  readonly id: string;
  readonly _type?: T;
}

export interface CollectionReference<T = DocumentData> {
  readonly kind: 'collection';
  readonly path: string;
  readonly id: string;
  readonly _type?: T;
}

export type WhereFilterOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'array-contains' | 'in';

export type QueryConstraint =
  | { kind: 'where'; field: string; op: WhereFilterOp; value: unknown }
  | { kind: 'orderBy'; field: string; dir: 'asc' | 'desc' }
  | { kind: 'limit'; count: number };

export interface QueryRef<T = DocumentData> {
  readonly kind: 'query';
  readonly path: string;
  readonly filters: Array<{ field: string; op: WhereFilterOp; value: unknown }>;
  readonly orders: Array<{ field: string; dir: 'asc' | 'desc' }>;
  readonly limitCount?: number;
  readonly _type?: T;
}

export interface DocumentSnapshot<T = DocumentData> {
  readonly id: string;
  readonly ref: DocumentReference<T>;
  exists: () => boolean;
  data: () => T | undefined;
}

export interface QueryDocumentSnapshot<T = DocumentData> {
  readonly id: string;
  readonly ref: DocumentReference<T>;
  exists: () => true;
  data: () => T;
}

export interface QuerySnapshot<T = DocumentData> {
  readonly docs: Array<QueryDocumentSnapshot<T>>;
  readonly size: number;
  readonly empty: boolean;
  forEach: (cb: (doc: QueryDocumentSnapshot<T>) => void) => void;
}

function randomId(len = 20): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(len);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < len; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < len; i += 1) out += chars[bytes[i] % chars.length];
  return out;
}

function joinSegments(base: string, rest: string[]): string {
  const parts = [base, ...rest]
    .flatMap((s) => String(s || '').split('/'))
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.join('/');
}

function parentCollectionOf(docPath: string): string {
  const parts = docPath.split('/').filter(Boolean);
  return parts.length >= 2 ? parts.slice(0, -1).join('/') : docPath;
}

function isBridgeDb(val: unknown): val is BridgeDb {
  return Boolean(val && typeof val === 'object' && (val as { __bridge?: boolean }).__bridge === true);
}

// Local pub/sub so writes in the current tab immediately refresh subscribed onSnapshot listeners
type ChangeHandler = (paths: string[], collections: string[]) => void;
const localListeners = new Set<ChangeHandler>();

function emitLocalChange(paths: string[]): void {
  const collections = Array.from(new Set(paths.map(parentCollectionOf)));
  localListeners.forEach((cb) => cb(paths, collections));
}

wsClient.subscribe((ev) => {
  if (ev.type === 'db_change') {
    localListeners.forEach((cb) => cb(ev.paths || [], ev.collections || []));
  }
});

// Trigger listener re-sync helper (used after auth change)
export function notifyAllDbListeners(): void {
  localListeners.forEach((cb) => cb(['*'], ['*']));
}

export function doc(
  parent: BridgeDb | CollectionReference,
  ...pathSegments: string[]
): DocumentReference {
  let fullPath = '';
  if (isBridgeDb(parent)) {
    fullPath = joinSegments('', pathSegments);
  } else if (parent && parent.kind === 'collection') {
    if (pathSegments.length === 0) {
      fullPath = joinSegments(parent.path, [randomId()]);
    } else {
      fullPath = joinSegments(parent.path, pathSegments);
    }
  } else {
    fullPath = joinSegments('', pathSegments);
  }
  const parts = fullPath.split('/');
  return {
    kind: 'doc',
    path: fullPath,
    id: parts[parts.length - 1] || randomId(),
  };
}

export function collection(
  parent: BridgeDb | DocumentReference,
  ...pathSegments: string[]
): CollectionReference {
  const base = isBridgeDb(parent) ? '' : parent.path;
  const fullPath = joinSegments(base, pathSegments);
  const parts = fullPath.split('/');
  return {
    kind: 'collection',
    path: fullPath,
    id: parts[parts.length - 1] || '',
  };
}

export function where(field: string, op: WhereFilterOp, value: unknown): QueryConstraint {
  return { kind: 'where', field, op, value };
}

export function orderBy(field: string, dir: 'asc' | 'desc' = 'asc'): QueryConstraint {
  return { kind: 'orderBy', field, dir };
}

export function limit(count: number): QueryConstraint {
  return { kind: 'limit', count };
}

export function query(
  source: CollectionReference | QueryRef,
  ...constraints: QueryConstraint[]
): QueryRef {
  const filters = source.kind === 'query' ? [...source.filters] : [];
  const orders = source.kind === 'query' ? [...source.orders] : [];
  let limitCount = source.kind === 'query' ? source.limitCount : undefined;

  for (const c of constraints) {
    if (c.kind === 'where') filters.push({ field: c.field, op: c.op, value: c.value });
    else if (c.kind === 'orderBy') orders.push({ field: c.field, dir: c.dir });
    else if (c.kind === 'limit') limitCount = c.count;
  }

  return {
    kind: 'query',
    path: source.path,
    filters,
    orders,
    limitCount,
  };
}

export function increment(delta: number): { __op: 'increment'; delta: number } {
  return { __op: 'increment', delta };
}

function makeDocSnapshot<T = DocumentData>(
  ref: DocumentReference<T>,
  exists: boolean,
  data: T | null,
): DocumentSnapshot<T> {
  return {
    id: ref.id,
    ref,
    exists: () => exists,
    data: () => (exists && data !== null ? data : undefined),
  };
}

function makeQuerySnapshot<T = DocumentData>(
  colPath: string,
  rows: Array<{ id: string; data: T }>,
): QuerySnapshot<T> {
  const docs: Array<QueryDocumentSnapshot<T>> = rows.map((row) => ({
    id: row.id,
    ref: { kind: 'doc', path: `${colPath}/${row.id}`, id: row.id },
    exists: () => true,
    data: () => row.data,
  }));
  return {
    docs,
    size: docs.length,
    empty: docs.length === 0,
    forEach: (cb) => docs.forEach(cb),
  };
}

export async function getDoc<T = DocumentData>(
  ref: DocumentReference<T>,
): Promise<DocumentSnapshot<T>> {
  const resp = await apiPost<{ exists: boolean; id: string; data: T | null }>('/api/db/get', {
    path: ref.path,
  });
  return makeDocSnapshot<T>(ref, Boolean(resp.exists), resp.data ?? null);
}

export const getDocFromServer = getDoc;

export async function getDocs<T = DocumentData>(
  target: CollectionReference<T> | QueryRef<T>,
): Promise<QuerySnapshot<T>> {
  const payload =
    target.kind === 'query'
      ? {
          path: target.path,
          filters: target.filters,
          orders: target.orders,
          limitCount: target.limitCount,
        }
      : { path: target.path, filters: [], orders: [] };
  const resp = await apiPost<{ docs: Array<{ id: string; data: T }> }>('/api/db/query', payload);
  return makeQuerySnapshot<T>(target.path, resp.docs || []);
}

export async function addDoc<T extends object = DocumentData>(
  colRef: CollectionReference<T>,
  data: T,
): Promise<DocumentReference<T>> {
  const resp = await apiPost<{ id: string; path: string }>('/api/db/write', {
    op: 'add',
    path: colRef.path,
    data,
  });
  emitLocalChange([resp.path]);
  return { kind: 'doc', path: resp.path, id: resp.id };
}

export async function setDoc<T extends object = DocumentData>(
  docRef: DocumentReference<T>,
  data: T,
  options?: { merge?: boolean },
): Promise<void> {
  await apiPost('/api/db/write', {
    op: 'set',
    path: docRef.path,
    data,
    merge: Boolean(options?.merge),
  });
  emitLocalChange([docRef.path]);
}

export async function updateDoc<T = DocumentData>(
  docRef: DocumentReference<T>,
  data: DocumentData,
): Promise<void> {
  await apiPost('/api/db/write', {
    op: 'update',
    path: docRef.path,
    data,
  });
  emitLocalChange([docRef.path]);
}

export async function deleteDoc(docRef: DocumentReference): Promise<void> {
  await apiPost('/api/db/write', {
    op: 'delete',
    path: docRef.path,
  });
  emitLocalChange([docRef.path]);
}

export interface WriteBatch {
  set: (ref: DocumentReference, data: DocumentData, options?: { merge?: boolean }) => WriteBatch;
  update: (ref: DocumentReference, data: DocumentData) => WriteBatch;
  delete: (ref: DocumentReference) => WriteBatch;
  commit: () => Promise<void>;
}

export function writeBatch(_db: BridgeDb): WriteBatch {
  const ops: Array<{ op: 'set' | 'update' | 'delete'; path: string; data?: DocumentData; merge?: boolean }> = [];
  const batch: WriteBatch = {
    set(ref, data, options) {
      ops.push({ op: 'set', path: ref.path, data, merge: Boolean(options?.merge) });
      return batch;
    },
    update(ref, data) {
      ops.push({ op: 'update', path: ref.path, data });
      return batch;
    },
    delete(ref) {
      ops.push({ op: 'delete', path: ref.path });
      return batch;
    },
    async commit() {
      if (ops.length === 0) return;
      await apiPost('/api/db/batch', { ops });
      emitLocalChange(ops.map((o) => o.path));
    },
  };
  return batch;
}

export function onSnapshot<T = DocumentData>(
  target: DocumentReference<T>,
  onNext: (snapshot: DocumentSnapshot<T>) => void,
  onError?: (error: Error) => void,
): () => void;
export function onSnapshot<T = DocumentData>(
  target: CollectionReference<T> | QueryRef<T>,
  onNext: (snapshot: QuerySnapshot<T>) => void,
  onError?: (error: Error) => void,
): () => void;
export function onSnapshot<T = DocumentData>(
  target: DocumentReference<T> | CollectionReference<T> | QueryRef<T>,
  onNext: ((snapshot: DocumentSnapshot<T>) => void) | ((snapshot: QuerySnapshot<T>) => void),
  onError?: (error: Error) => void,
): () => void {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const runFetch = () => {
    if (cancelled) return;
    if (target.kind === 'doc') {
      getDoc<T>(target)
        .then((snap) => {
          if (!cancelled) (onNext as (s: DocumentSnapshot<T>) => void)(snap);
        })
        .catch((err) => {
          if (!cancelled && onError) onError(err instanceof Error ? err : new Error(String(err)));
        });
    } else {
      getDocs<T>(target)
        .then((snap) => {
          if (!cancelled) (onNext as (s: QuerySnapshot<T>) => void)(snap);
        })
        .catch((err) => {
          if (!cancelled && onError) onError(err instanceof Error ? err : new Error(String(err)));
        });
    }
  };

  runFetch();

  const handler: ChangeHandler = (paths, collections) => {
    const hit =
      paths.includes('*') ||
      (target.kind === 'doc'
        ? paths.includes(target.path)
        : collections.includes(target.path) || paths.some((p) => parentCollectionOf(p) === target.path));
    if (!hit) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(runFetch, 40);
  };

  localListeners.add(handler);

  return () => {
    cancelled = true;
    if (timer) clearTimeout(timer);
    localListeners.delete(handler);
  };
}
