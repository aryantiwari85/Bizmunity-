import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { initializeFirestore, doc, getDocFromServer, connectFirestoreEmulator } from 'firebase/firestore';
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import firebaseConfig from '../../firebase-applet-config.json';

// Emulator builds (VITE_USE_EMULATORS=true) talk to a local demo project instead of the real one.
const EMULATOR_PROJECT = (import.meta.env.VITE_EMULATOR_PROJECT as string) || 'demo-bizmunity';
const appConfig =
  import.meta.env.VITE_USE_EMULATORS === 'true'
    ? { ...firebaseConfig, projectId: EMULATOR_PROJECT, storageBucket: `${EMULATOR_PROJECT}.appspot.com` }
    : firebaseConfig;
export const app = initializeApp(appConfig);

/* CRITICAL: Must pass firestoreDatabaseId to getFirestore */
// ignoreUndefinedProperties: optional fields left undefined (e.g. checkInRewardDays when
// creating a community) are skipped instead of making the whole write fail.
export const db = initializeFirestore(app, { ignoreUndefinedProperties: true }, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
// Cloud Functions live next to the Firestore database (Mumbai).
export const FUNCTIONS_REGION = 'asia-south1';
export const functions = getFunctions(app, FUNCTIONS_REGION);

// Local testing against the Firebase Emulator Suite: build/run with VITE_USE_EMULATORS=true
// (optionally VITE_EMULATOR_HOST). Never set in production builds.
export const USING_EMULATORS = import.meta.env.VITE_USE_EMULATORS === 'true';
if (USING_EMULATORS) {
  const host = (import.meta.env.VITE_EMULATOR_HOST as string) || '127.0.0.1';
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectStorageEmulator(storage, host, 9199);
  connectFunctionsEmulator(functions, host, 5001);
}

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
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration or network status.');
      return false;
    }
    // A permission denied error on /test/connection still proves the server is reachable
    return true;
  }
}
