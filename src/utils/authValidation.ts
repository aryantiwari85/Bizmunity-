/**
 * Auth & onboarding validation helpers (v3.1).
 * Pure functions, no Firebase imports, so they are unit-testable.
 */

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const PASSWORD_MIN = 8;
export const MIN_AGE = 13;

export const GENDER_OPTIONS = ['Male', 'Female', 'Other', 'Prefer not to say'] as const;
export type Gender = (typeof GENDER_OPTIONS)[number];

/** Usernames are case-insensitive: always trim, drop a leading "@", and lowercase. */
export function normalizeUsername(raw: string): string {
  return (raw || '').trim().replace(/^@/, '').toLowerCase();
}

/** True when the "Email or username" field holds an email (contains "@" after the first char). */
export function looksLikeEmail(raw: string): boolean {
  const v = (raw || '').trim();
  return v.indexOf('@') > 0;
}

export function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((raw || '').trim());
}

/**
 * Sign-up username rules: 3–20 chars, lowercase letters, numbers, "_" and "." only,
 * cannot start or end with "." or "_", no spaces.
 */
export function validateNewUsername(raw: string): { ok: boolean; clean: string; error?: string } {
  const clean = normalizeUsername(raw);
  if (!clean) return { ok: false, clean, error: 'Choose a username' };
  if (/\s/.test(clean)) return { ok: false, clean, error: 'Username cannot contain spaces' };
  if (clean.length < USERNAME_MIN) return { ok: false, clean, error: `Username must be at least ${USERNAME_MIN} characters` };
  if (clean.length > USERNAME_MAX) return { ok: false, clean, error: `Username can be at most ${USERNAME_MAX} characters` };
  if (!/^[a-z0-9._]+$/.test(clean)) {
    return { ok: false, clean, error: 'Use only lowercase letters, numbers, underscore and dot' };
  }
  if (/^[._]/.test(clean) || /[._]$/.test(clean)) {
    return { ok: false, clean, error: 'Username cannot start or end with a dot or underscore' };
  }
  return { ok: true, clean };
}

/** Age in whole years on `today` for a YYYY-MM-DD date of birth (null if unparseable). */
export function ageOn(dob: string, today: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || '');
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const birth = new Date(Date.UTC(y, mo - 1, d));
  if (birth.getUTCFullYear() !== y || birth.getUTCMonth() !== mo - 1 || birth.getUTCDate() !== d) return null;
  const ty = today.getFullYear(), tm = today.getMonth() + 1, td = today.getDate();
  let age = ty - y;
  if (tm < mo || (tm === mo && td < d)) age -= 1;
  return age;
}

export function validateDob(dob: string, today: Date = new Date()): string | null {
  if (!dob) return 'Please enter your date of birth';
  const age = ageOn(dob, today);
  if (age === null) return 'Please enter a valid date of birth';
  if (age < 0 || age > 120) return 'Please enter a valid date of birth';
  if (age < MIN_AGE) return 'You must be at least 13 to use Bizmunity';
  return null;
}

export function todayIso(today: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}`;
}

export type PasswordStrength = { score: 0 | 1 | 2 | 3; label: 'Too short' | 'Weak' | 'Okay' | 'Strong' };

export function passwordStrength(pw: string): PasswordStrength {
  if (!pw || pw.length < PASSWORD_MIN) return { score: 0, label: 'Too short' };
  let kinds = 0;
  if (/[a-z]/.test(pw)) kinds++;
  if (/[A-Z]/.test(pw)) kinds++;
  if (/[0-9]/.test(pw)) kinds++;
  if (/[^A-Za-z0-9]/.test(pw)) kinds++;
  if (pw.length >= 12 && kinds >= 3) return { score: 3, label: 'Strong' };
  if (kinds >= 3 || (pw.length >= 10 && kinds >= 2)) return { score: 2, label: 'Okay' };
  return { score: 1, label: 'Weak' };
}

/** Masks an email for display, e.g. "aryan@gmail.com" -> "a***n@gmail.com". */
export function maskEmail(email: string): string {
  const [user, domain] = (email || '').split('@');
  if (!domain) return email;
  if (user.length <= 2) return `${user[0] || ''}***@${domain}`;
  return `${user[0]}***${user[user.length - 1]}@${domain}`;
}

export type AuthErrorContext = 'email-login' | 'username-login' | 'google' | 'create' | 'link' | 'reset' | 'generic';

/** Maps Firebase Auth / Firestore error codes to the inline messages shown to the user. */
export function friendlyAuthError(err: any, ctx: AuthErrorContext = 'generic'): string {
  const code: string = err?.code || '';
  const msg: string = err?.message || '';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return "You're offline. Check your internet connection and try again.";
  }
  switch (code) {
    case 'auth/invalid-email':
      return 'Invalid email';
    case 'auth/user-not-found':
      return ctx === 'username-login' ? 'No account found with this username' : 'No account found with this email';
    case 'auth/wrong-password':
      return 'Incorrect password';
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      // With email-enumeration protection Firebase can't say which part was wrong.
      // For a username we already know the account exists, so it's the password.
      return ctx === 'username-login' ? 'Incorrect password' : 'Incorrect email or password';
    case 'auth/too-many-requests':
      return 'Too many attempts, try again later';
    case 'auth/network-request-failed':
    case 'unavailable':
    case 'deadline-exceeded':
      return "Couldn't reach Bizmunity. Check your internet connection and try again.";
    case 'auth/email-already-in-use':
      return ctx === 'link'
        ? 'This email already has a separate password account. Log in with email and password instead.'
        : 'An account with this email already exists. Log in instead.';
    case 'auth/credential-already-in-use':
      return 'This email/password is already used by another account.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 8 characters.';
    case 'auth/requires-recent-login':
      return 'For security, please sign in with Google again and retry.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email. Log in with your email and password.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled yet. Please contact support.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'permission-denied':
      return 'Something went wrong saving your account. Please try again.';
    default:
      break;
  }
  if (/offline|network|Failed to fetch/i.test(msg)) {
    return "Couldn't reach Bizmunity. Check your internet connection and try again.";
  }
  return msg && !msg.startsWith('{') && !msg.startsWith('Firebase:') ? msg : 'Something went wrong. Please try again.';
}
