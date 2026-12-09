/**
 * v3.1 accounts: login with email OR username + password, the 3-step create-account flow,
 * username reservation, Google -> password linking, onboarding resume and old-account completion.
 *
 * The existing Google sign-in (signInWithGoogle in authService.ts) is reused as-is.
 *
 * Data model
 *   usernames/{username}          { uid, email, createdAt }   public get (login lookup), no list
 *   users/{uid}                   public profile + username, email, onboardingComplete, createdAt
 *   users/{uid}/private/account   { dob, gender, updatedAt }  owner-only (DOB/gender never public)
 */
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  linkWithCredential,
  unlink,
  EmailAuthProvider,
  updateProfile,
  User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { auth, db } from './config';
import { normalizeUsername, looksLikeEmail, isValidEmail, validateNewUsername } from '../utils/authValidation';

export class AccountError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface OnboardingDraft {
  dob?: string;
  gender?: string;
}

const usernameRef = (u: string) => doc(db, 'usernames', u);
const userRef = (uid: string) => doc(db, 'users', uid);
const privateRef = (uid: string) => doc(db, 'users', uid, 'private', 'account');

// ---------------------------------------------------------------- login

/** Resolves "Email or username" to an email. Usernames are looked up in usernames/{username}. */
export async function resolveLoginEmail(identifier: string): Promise<{ email: string; via: 'email' | 'username' }> {
  const raw = (identifier || '').trim();
  if (looksLikeEmail(raw)) {
    if (!isValidEmail(raw)) throw new AccountError('auth/invalid-email', 'Invalid email');
    return { email: raw, via: 'email' };
  }
  const uname = normalizeUsername(raw);
  if (!uname || !/^[a-z0-9._]{1,30}$/.test(uname)) {
    throw new AccountError('username/not-found', 'No account found with this username');
  }
  const snap = await getDoc(usernameRef(uname));
  if (!snap.exists()) throw new AccountError('username/not-found', 'No account found with this username');
  const email = snap.data()?.email as string | undefined;
  if (!email) {
    // Username reserved by an older app version (no email stored yet). The owner fixes this by
    // logging in once with email or Google and finishing account setup.
    throw new AccountError(
      'username/no-email',
      'This username can’t be used to log in yet. Log in with your email or Google once, then finish setting up your account.'
    );
  }
  return { email, via: 'username' };
}

export async function loginWithIdentifier(identifier: string, password: string): Promise<{ user: FirebaseUser; via: 'email' | 'username' }> {
  const { email, via } = await resolveLoginEmail(identifier);
  try {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    return { user: cred.user, via };
  } catch (err: any) {
    (err as any).via = via;
    throw err;
  }
}

/** Sends the reset email to the typed email, or to the email found for a username. */
export async function sendResetForIdentifier(identifier: string): Promise<{ email: string; via: 'email' | 'username' }> {
  const { email, via } = await resolveLoginEmail(identifier);
  await sendPasswordResetEmail(auth, email);
  return { email, via };
}

// ---------------------------------------------------------------- username availability

export async function isUsernameAvailable(raw: string): Promise<{ available: boolean; clean: string; error?: string; ownedByMe?: boolean }> {
  const v = validateNewUsername(raw);
  if (!v.ok) return { available: false, clean: v.clean, error: v.error };
  const snap = await getDoc(usernameRef(v.clean));
  if (!snap.exists()) return { available: true, clean: v.clean };
  const mine = !!auth.currentUser && snap.data()?.uid === auth.currentUser.uid;
  return { available: mine, clean: v.clean, ownedByMe: mine };
}

// ---------------------------------------------------------------- account state

export type AccountState = 'complete' | 'legacy' | 'incomplete';

/**
 * complete   = onboardingComplete == true -> home
 * legacy     = account made by an older version: has a username but no onboardingComplete flag
 *              -> home (keeps working) + a one-time "finish your account" prompt
 * incomplete = signed in but no profile / no username (e.g. app closed mid-onboarding) -> onboarding
 */
export function accountStateOf(profile: any | null): AccountState {
  if (profile?.onboardingComplete === true) return 'complete';
  if (profile?.username && profile?.onboardingComplete === undefined) return 'legacy';
  return 'incomplete';
}

export async function loadOnboardingDraft(uid: string): Promise<OnboardingDraft> {
  try {
    const snap = await getDoc(privateRef(uid));
    return snap.exists() ? (snap.data() as OnboardingDraft) : {};
  } catch {
    return {};
  }
}

/** Step 2 of the flow for an already-signed-in user (Google / resume): remember DOB + gender. */
export async function saveOnboardingDraft(uid: string, dob: string, gender: string): Promise<void> {
  await setDoc(privateRef(uid), { dob, gender, updatedAt: new Date().toISOString() }, { merge: true });
}

export async function dismissCompletionPrompt(uid: string): Promise<void> {
  await updateDoc(userRef(uid), { accountPromptDismissed: true, updatedAt: new Date().toISOString() });
}

// ---------------------------------------------------------------- reservation transaction

interface ReserveInput {
  user: FirebaseUser;
  username: string; // already validated + normalized
  email: string | null;
  dob: string;
  gender: string;
  /** legacy: keep this already-owned username (backfills email into its usernames doc if missing) */
  keepExistingUsername?: boolean;
}

/**
 * One transaction: usernames/{username} = { uid, email } + users/{uid} (+ private DOB/gender).
 * Fails with 'username/taken' if anyone else already holds the username, so two people can never
 * get the same one (the rules also refuse a create over an existing doc).
 */
export async function reserveUsernameAndProfile(input: ReserveInput): Promise<void> {
  const { user, username, email, dob, gender } = input;
  const now = new Date().toISOString();
  await runTransaction(db, async (tx) => {
    const uSnap = await tx.get(usernameRef(username));
    const pSnap = await tx.get(userRef(user.uid));
    if (uSnap.exists()) {
      const d = uSnap.data();
      if (d.uid !== user.uid) throw new AccountError('username/taken', 'Username already taken');
      // Own legacy reservation without an email: add it once so username login works.
      if (!d.email && email) tx.update(usernameRef(username), { email });
    } else {
      const reservation: Record<string, any> = { uid: user.uid, createdAt: serverTimestamp() };
      if (email) reservation.email = email;
      tx.set(usernameRef(username), reservation);
    }

    if (pSnap.exists()) {
      // Existing profile (old account / partial): only fields the owner may change.
      const existing = pSnap.data();
      const upd: Record<string, any> = {
        username,
        onboardingComplete: true,
        updatedAt: now,
      };
      if (email && !existing.email) upd.email = email;
      if (!existing.name) upd.name = user.displayName || username;
      if (!existing.avatar) upd.avatar = user.photoURL || `https://api.dicebear.com/7.x/shapes/svg?seed=${username}`;
      tx.update(userRef(user.uid), upd);
    } else {
      tx.set(userRef(user.uid), {
        id: user.uid,
        uid: user.uid,
        username,
        name: user.displayName || username,
        email: email || '',
        phone: user.phoneNumber || '',
        bio: 'Founder & Creator on Bizmunity',
        avatar: user.photoURL || `https://api.dicebear.com/7.x/shapes/svg?seed=${username}`,
        followersCount: 0,
        followingCount: 0,
        joinedCommunitiesCount: 0,
        createdCommunitiesCount: 0,
        loyaltyPoints: 100, // welcome points (same as before)
        badge: 'New Member',
        onboardingComplete: true,
        createdAt: now,
        updatedAt: now,
      });
    }
    tx.set(privateRef(user.uid), { dob, gender, updatedAt: now }, { merge: true });
  });
}

// ---------------------------------------------------------------- create account

export interface NewAccountInput {
  email: string;
  password: string;
  dob: string;
  gender: string;
  username: string;
}

/**
 * Email path. The Firebase user is only created at the very end (step 3). If reserving the
 * username fails, the just-created auth user is deleted again so no half-created account stays.
 */
export async function createEmailAccount(input: NewAccountInput): Promise<FirebaseUser> {
  const v = validateNewUsername(input.username);
  if (!v.ok) throw new AccountError('username/invalid', v.error || 'Invalid username');
  const pre = await isUsernameAvailable(v.clean);
  if (!pre.available) throw new AccountError('username/taken', 'Username already taken');

  const cred = await createUserWithEmailAndPassword(auth, input.email.trim(), input.password);
  const user = cred.user;
  try {
    await reserveUsernameAndProfile({ user, username: v.clean, email: user.email, dob: input.dob, gender: input.gender });
  } catch (err) {
    await user.delete().catch(async () => {
      // Couldn't roll back (e.g. went offline): sign out. Next login resumes onboarding.
      await auth.signOut().catch(() => undefined);
    });
    throw err;
  }
  updateProfile(user, { displayName: v.clean }).catch(() => undefined);
  sendEmailVerification(user).catch(() => undefined); // same as the old register flow
  return user;
}

export interface CompleteAccountInput {
  dob: string;
  gender: string;
  username: string;
  /** Required when the account has no password yet (Google users). */
  password?: string;
  /** Only when the signed-in account has no email at all. */
  email?: string;
  keepExistingUsername?: boolean;
  /** Called when Firebase asks for a fresh Google sign-in before linking. Must re-sign the same user. */
  reauthenticate?: () => Promise<void>;
}

export function hasPasswordProvider(user: FirebaseUser | null): boolean {
  return !!user?.providerData?.some((p) => p.providerId === 'password');
}

/**
 * Google path / onboarding resume / old-account completion, for the signed-in user.
 * 1. link a password to the SAME account: linkWithCredential(EmailAuthProvider.credential(email, pw))
 * 2. reserve the username + write the profile in one transaction
 * If step 2 fails after step 1 linked a password, the password is unlinked again.
 */
export async function completeAccountForCurrentUser(input: CompleteAccountInput): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new AccountError('auth/no-user', 'Your session expired. Please sign in again.');

  const v = validateNewUsername(input.username);
  const clean = input.keepExistingUsername ? normalizeUsername(input.username) : v.clean;
  if (!input.keepExistingUsername && !v.ok) throw new AccountError('username/invalid', v.error || 'Invalid username');
  if (!input.keepExistingUsername) {
    const pre = await isUsernameAvailable(clean);
    if (!pre.available) throw new AccountError('username/taken', 'Username already taken');
  }

  const email = user.email || (input.email ? input.email.trim() : null);
  let linkedNow = false;
  if (!hasPasswordProvider(user)) {
    if (!input.password) throw new AccountError('auth/missing-password', 'Please choose a password');
    if (!email) throw new AccountError('auth/missing-email', 'Please enter your email');
    const credential = EmailAuthProvider.credential(email, input.password);
    try {
      await linkWithCredential(user, credential);
      linkedNow = true;
    } catch (err: any) {
      if (err?.code === 'auth/provider-already-linked') {
        // already has a password: fine, continue
      } else if (err?.code === 'auth/requires-recent-login' && input.reauthenticate) {
        await input.reauthenticate();
        const fresh = auth.currentUser;
        if (!fresh || fresh.uid !== user.uid) throw new AccountError('auth/user-mismatch', 'Please sign in with the same Google account.');
        await linkWithCredential(fresh, credential);
        linkedNow = true;
      } else {
        throw err;
      }
    }
  }

  const current = auth.currentUser || user;
  try {
    await reserveUsernameAndProfile({
      user: current,
      username: clean,
      email: current.email || email,
      dob: input.dob,
      gender: input.gender,
      keepExistingUsername: input.keepExistingUsername,
    });
  } catch (err) {
    if (linkedNow) await unlink(current, 'password').catch(() => undefined);
    throw err;
  }
}
