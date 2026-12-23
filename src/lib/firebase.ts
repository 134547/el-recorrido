import { getAuthBearerHeaders as getTokenHeaders } from './apiClient.ts';
import type { BridgeDb } from './firestoreBridge.ts';

export const db: BridgeDb = { __bridge: true };

export const INITIAL_ADMIN_EMAIL = 'arzaildc@gmail.com';
export const ADMIN_USERNAME = 'dilshad1345';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
  };
  console.error('TourMate Data Error:', JSON.stringify(errInfo));
  throw new Error(errInfo.error);
}

export async function getAuthBearerHeaders(): Promise<Record<string, string>> {
  return getTokenHeaders();
}
