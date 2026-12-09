import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { ArrowLeft, AtSign, Calendar, Check, Loader2, Lock, Mail, X } from 'lucide-react';
import { Button, IconButton, Input, Skeleton, EASE } from '../ds';
import { BizmunityLogo } from '../../components/BizmunityLogo';
import { useAuth } from '../../context/AuthContext';
import { signInWithGoogle, logoutUser } from '../../firebase/authService';
import {
  accountStateOf,
  completeAccountForCurrentUser,
  createEmailAccount,
  hasPasswordProvider,
  isUsernameAvailable,
  loadOnboardingDraft,
  saveOnboardingDraft,
} from '../../firebase/accountService';
import {
  GENDER_OPTIONS,
  PASSWORD_MIN,
  friendlyAuthError,
  isValidEmail,
  passwordStrength,
  todayIso,
  validateDob,
  validateNewUsername,
} from '../../utils/authValidation';
import { keepFieldVisible, AuthNotice, GoogleButton, OrDivider, NO_RING } from './LoginScreen';
import { DateField } from '../ds/FormControls';

interface CreateAccountScreenProps {
  /** 'new' = Create new account (starts at step 1). 'complete' = signed-in user finishing onboarding. */
  mode: 'new' | 'complete';
  onSuccess: () => void;
  /** Leave the flow (back to login). */
  onBack: () => void;
  /** Old accounts only: "Not now" on the one-time completion prompt. */
  onLater?: () => void;
}

type Step = 1 | 2 | 3;
type Avail = { state: 'idle' | 'checking' | 'ok' | 'taken' | 'invalid' | 'error'; message: string };

const STEP_TITLES: Record<Step, string> = {
  1: 'Create your account',
  2: 'About you',
  3: 'Username & password',
};

export const CreateAccountScreen: React.FC<CreateAccountScreenProps> = ({ mode, onSuccess, onBack, onLater }) => {
  const { currentUser, userProfile } = useAuth();
  const legacy = mode === 'complete' && accountStateOf(userProfile) === 'legacy';
  const existingUsername = legacy ? (userProfile?.username as string) : '';

  const [step, setStepRaw] = useState<Step>(mode === 'new' ? 1 : 2);
  // direction of the last step change (1 forward, -1 back) for the slide transition
  const [dir, setDir] = useState(1);
  const stepRef = useRef<Step>(step);
  const setStep = (n: Step) => {
    setDir(n >= stepRef.current ? 1 : -1);
    stepRef.current = n;
    setStepRaw(n);
  };
  const [path, setPath] = useState<'email' | 'google' | 'signed-in'>(mode === 'new' ? 'email' : 'signed-in');
  const [preparing, setPreparing] = useState(mode === 'complete');

  const [email, setEmail] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('');
  const [username, setUsername] = useState(existingUsername);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');

  const [unlockUsername, setUnlockUsername] = useState(false);
  const [avail, setAvail] = useState<Avail>({ state: 'idle', message: '' });
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState<'' | 'google' | 'next' | 'create'>('');
  const busyRef = useRef(false);

  const signedIn = path !== 'email';
  const needsPassword = path === 'email' || !hasPasswordProvider(currentUser);
  const needsEmail = signedIn && !currentUser?.email;

  // Resume: signed-in user without a finished profile goes to step 2, or step 3 if step 2 was saved.
  const resumeFor = async (uid: string) => {
    const draft = await loadOnboardingDraft(uid);
    if (draft.dob) setDob(draft.dob);
    if (draft.gender) setGender(draft.gender);
    setStep(draft.dob && draft.gender && !validateDob(draft.dob) ? 3 : 2);
  };

  useEffect(() => {
    if (mode !== 'complete' || !currentUser) return;
    let alive = true;
    resumeFor(currentUser.uid).finally(() => alive && setPreparing(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, currentUser?.uid]);

  // Live username availability (debounced ~500 ms)
  useEffect(() => {
    if (step !== 3) return;
    if (legacy && !unlockUsername && username === existingUsername) {
      setAvail({ state: 'ok', message: 'This is your username' });
      return;
    }
    const v = validateNewUsername(username);
    if (!username.trim()) {
      setAvail({ state: 'idle', message: '' });
      return;
    }
    if (!v.ok) {
      setAvail({ state: 'invalid', message: v.error || 'Invalid username' });
      return;
    }
    setAvail({ state: 'checking', message: 'Checking…' });
    let alive = true;
    const t = window.setTimeout(async () => {
      try {
        const r = await isUsernameAvailable(v.clean);
        if (!alive) return;
        setAvail(r.available ? { state: 'ok', message: 'Username available' } : { state: 'taken', message: 'Username already taken' });
      } catch (err) {
        if (alive) setAvail({ state: 'error', message: friendlyAuthError(err) });
      }
    }, 500);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [username, step, legacy, existingUsername, unlockUsername]);

  const guard = async (kind: 'google' | 'next' | 'create', fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(kind);
    setErrorMsg('');
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setBusy('');
    }
  };

  // ---- step 1
  const handleGoogle = () =>
    guard('google', async () => {
      try {
        const { user, profile } = await signInWithGoogle();
        if (accountStateOf(profile) !== 'incomplete') {
          onSuccess(); // already has an account: just signed in
          return;
        }
        setPath('google');
        await resumeFor(user.uid);
      } catch (err) {
        setErrorMsg(friendlyAuthError(err, 'google'));
      }
    });

  const handleEmailNext = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) {
      setErrorMsg('Invalid email');
      return;
    }
    setErrorMsg('');
    setPath('email');
    setStep(2);
  };

  // ---- step 2
  const dobError = dob ? validateDob(dob) : null;
  const handleStep2 = (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateDob(dob);
    if (err) {
      setErrorMsg(err);
      return;
    }
    if (!gender) {
      setErrorMsg('Please select your gender');
      return;
    }
    return guard('next', async () => {
      if (signedIn && currentUser) {
        // Remember progress so closing the app now resumes at step 3.
        await saveOnboardingDraft(currentUser.uid, dob, gender).catch(() => undefined);
      }
      setStep(3);
    });
  };

  // ---- step 3
  const strength = passwordStrength(password);
  const canCreate =
    avail.state === 'ok' &&
    (!needsPassword || (password.length >= PASSWORD_MIN && password === confirm)) &&
    (!needsEmail || isValidEmail(email));

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (avail.state === 'taken') return setErrorMsg('Username already taken');
    if (avail.state !== 'ok') return setErrorMsg(avail.message || 'Choose an available username');
    if (needsEmail && !isValidEmail(email)) return setErrorMsg('Invalid email');
    if (needsPassword) {
      if (password.length < PASSWORD_MIN) return setErrorMsg(`Password must be at least ${PASSWORD_MIN} characters`);
      if (password !== confirm) return setErrorMsg('Passwords do not match');
    }
    return guard('create', async () => {
      try {
        if (path === 'email') {
          await createEmailAccount({ email, password, dob, gender, username });
        } else {
          await completeAccountForCurrentUser({
            dob,
            gender,
            username,
            password: needsPassword ? password : undefined,
            email: needsEmail ? email : undefined,
            keepExistingUsername: legacy && !unlockUsername && username === existingUsername,
            reauthenticate: async () => {
              await signInWithGoogle();
            },
          });
        }
        onSuccess();
      } catch (err: any) {
        if (err?.code === 'username/taken') {
          if (legacy) setUnlockUsername(true);
          setAvail({ state: 'taken', message: 'Username already taken' });
          setErrorMsg('Username already taken. Please choose another.');
        } else if (err?.code?.startsWith('username/') || err?.code?.startsWith('auth/missing')) {
          setErrorMsg(err.message);
        } else {
          setErrorMsg(friendlyAuthError(err, path === 'email' ? 'create' : 'link'));
        }
      }
    });
  };

  const goBack = async () => {
    setErrorMsg('');
    if (step === 3) return setStep(2);
    if (step === 2 && path === 'email') return setStep(1);
    if (step === 1) return onBack();
    // Step 2 while signed in (Google / resume): leaving means signing out of this half-made account.
    if (legacy && onLater) return onLater();
    await logoutUser().catch(() => undefined);
    onBack();
  };

  const SUBTITLE: Record<Step, string> = {
    1: 'Join founders, creators and communities on Bizmunity.',
    2: 'We use this to keep Bizmunity safe. It isn’t shown on your profile.',
    3: legacy ? 'Add a password so you can also log in with your username.' : 'This is how people will find you.',
  };
  const usernameBad = avail.state === 'taken' || avail.state === 'invalid';
  const strengthColor = strength.score <= 1 ? 'bg-error' : strength.score === 2 ? 'bg-accent' : 'bg-success';

  if (preparing) {
    return (
      <div className="flex flex-1 flex-col bg-white px-6 pt-6">
        <Skeleton className="mb-8 h-11 w-full rounded-full" />
        <Skeleton className="mb-3 h-8 w-2/3 rounded-full" />
        <Skeleton className="mb-8 h-4 w-4/5 rounded-full" />
        <Skeleton className="mb-4 h-14 w-full rounded-input" />
        <Skeleton className="h-14 w-full rounded-input" />
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-y-auto overflow-x-hidden bg-white px-6 pt-4 text-ink" style={{ paddingBottom: 'calc(var(--sab) + 32px)' }} data-testid="create-account" data-step={step}>
      {/* Top bar: back + step indicator */}
      <div className="mb-7 flex items-center gap-4">
        <IconButton label="Back" onClick={goBack} disabled={busy !== ''} className="-ml-1 disabled:opacity-40">
          <ArrowLeft className="h-5 w-5" />
        </IconButton>
        <div className="flex flex-1 gap-1.5" role="progressbar" aria-label={`Step ${step} of 3`} aria-valuemin={1} aria-valuemax={3} aria-valuenow={step}>
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
              <m.div
                className="h-full w-full origin-left rounded-full bg-navy"
                initial={false}
                animate={{ scaleX: n <= step ? 1 : 0 }}
                transition={{ duration: 0.35, ease: EASE, delay: n === step ? 0.05 : 0 }}
              />
            </div>
          ))}
        </div>
        <span className="w-9 text-right text-xs font-semibold text-subtle">{step}/3</span>
      </div>

      <AnimatePresence mode="wait" initial={false} custom={dir}>
        <m.div
          key={step}
          custom={dir}
          variants={{
            enter: (d: number) => ({ opacity: 0, x: d > 0 ? 36 : -36 }),
            center: { opacity: 1, x: 0, transition: { duration: 0.26, ease: EASE } },
            exit: (d: number) => ({ opacity: 0, x: d > 0 ? -28 : 28, transition: { duration: 0.16, ease: EASE } }),
          }}
          initial="enter"
          animate="center"
          exit="exit"
          className="flex flex-col"
        >
          <div className="mb-7">
            <h1 className="text-display font-bold leading-tight tracking-tight text-navy">{legacy && step !== 1 ? 'Finish setting up your account' : STEP_TITLES[step]}</h1>
            <p className="mt-1.5 text-[15px] leading-snug text-muted">{SUBTITLE[step]}</p>
          </div>

          <AnimatePresence initial={false}>
            {errorMsg && (
              <AuthNotice key="err" kind="error" testId="create-error">
                {errorMsg}
              </AuthNotice>
            )}
          </AnimatePresence>

          {/* ---------------- STEP 1 ---------------- */}
          {step === 1 && (
            <div>
              <GoogleButton onClick={handleGoogle} disabled={busy !== '' && busy !== 'google'} loading={busy === 'google'} />
              <OrDivider label="or sign up with email" />
              <form onSubmit={handleEmailNext} noValidate className="space-y-5">
                <Input
                  style={NO_RING}
                  id="ca-email"
                  label="Email address"
                  icon={<Mail />}
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onFocus={keepFieldVisible}
                  placeholder="name@company.com"
                  error={errorMsg === 'Invalid email'}
                />
                <Button type="submit" size="lg" full arrow disabled={busy !== ''} className="!text-[15px]">
                  Next
                </Button>
              </form>
              <p className="mt-6 text-center text-sm">
                <span className="text-muted">Already have an account? </span>
                <button type="button" onClick={onBack} className="min-h-10 font-semibold text-navy">
                  Log in
                </button>
              </p>
            </div>
          )}

          {/* ---------------- STEP 2 ---------------- */}
          {step === 2 && (
            <form onSubmit={handleStep2} noValidate className="space-y-6">
              <div>
                <DateField
                  id="ca-dob"
                  label="Date of birth"
                  icon={<Calendar />}
                  name="bday"
                  autoComplete="bday"
                  max={todayIso()}
                  min="1900-01-01"
                  required
                  value={dob}
                  onChange={setDob}
                  onFocus={keepFieldVisible as any}
                  error={!!dobError}
                  defaultPick={new Date(new Date().getFullYear() - 20, 0, 1)}
                  placeholder="Pick your date of birth"
                />
                {dobError && (
                  <p data-testid="dob-error" className="mt-1.5 px-1 text-xs font-medium text-error">
                    {dobError}
                  </p>
                )}
              </div>

              <div>
                <span className="mb-2 block text-sm font-medium text-ink">Gender</span>
                <div role="radiogroup" aria-label="Gender" className="grid grid-cols-2 gap-2.5">
                  {GENDER_OPTIONS.map((g) => {
                    const on = gender === g;
                    return (
                      <button
                        key={g}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setGender(g)}
                        className={`relative flex min-h-[52px] items-center justify-center rounded-input border px-3 text-center text-[15px] transition-colors duration-150 ${g.length > 8 ? 'col-span-6' : 'col-span-2'} ${
                          on ? 'border-navy bg-navy/[0.05] font-semibold text-navy' : 'border-divider bg-white font-medium text-ink'
                        }`}
                      >
                        <span className="whitespace-nowrap">{g}</span>
                        <AnimatePresence>
                          {on && (
                            <m.span
                              key="c"
                              aria-hidden="true"
                              initial={{ scale: 0 }}
                              animate={{ scale: 1 }}
                              exit={{ scale: 0 }}
                              transition={{ type: 'spring', stiffness: 600, damping: 22 }}
                              className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-navy ring-2 ring-white"
                            >
                              <Check className="h-3 w-3 text-white" strokeWidth={3.5} />
                            </m.span>
                          )}
                        </AnimatePresence>
                      </button>
                    );
                  })}
                </div>
              </div>

              <Button type="submit" size="lg" full arrow loading={busy === 'next'} disabled={busy !== '' && busy !== 'next' ? true : !dob || !!dobError || !gender} className="!text-[15px]">
                Next
              </Button>
              {legacy && onLater && (
                <button type="button" onClick={onLater} className="min-h-11 w-full text-sm font-medium text-muted">
                  Not now
                </button>
              )}
            </form>
          )}

          {/* ---------------- STEP 3 ---------------- */}
          {step === 3 && (
            <form onSubmit={handleCreate} noValidate className="space-y-5">
              {needsEmail && (
                <Input
                  style={NO_RING}
                  id="ca-email3"
                  label="Email address"
                  icon={<Mail />}
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onFocus={keepFieldVisible}
                  placeholder="name@company.com"
                />
              )}

              <div>
                <Input
                  style={NO_RING}
                  id="ca-username"
                  label="Username"
                  icon={<AtSign />}
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={30}
                  value={username}
                  readOnly={legacy && !!existingUsername && !unlockUsername}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ''))}
                  onFocus={keepFieldVisible}
                  placeholder="yourname"
                  error={usernameBad}
                  trailing={
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center">
                      {avail.state === 'checking' && <Loader2 className="h-5 w-5 animate-spin text-subtle" />}
                      {avail.state === 'ok' && (
                        <m.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 20 }} className="flex h-6 w-6 items-center justify-center rounded-full bg-success">
                          <Check data-testid="username-ok" className="h-3.5 w-3.5 text-white" strokeWidth={3.5} />
                        </m.span>
                      )}
                      {usernameBad && (
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-error">
                          <X data-testid="username-bad" className="h-3.5 w-3.5 text-white" strokeWidth={3.5} />
                        </span>
                      )}
                    </span>
                  }
                />
                {avail.message ? (
                  <p
                    data-testid="username-status"
                    className={`mt-1.5 px-1 text-xs font-medium ${avail.state === 'ok' ? 'text-success' : avail.state === 'checking' ? 'text-muted' : 'text-error'}`}
                  >
                    {avail.message}
                  </p>
                ) : (
                  <p className="mt-1.5 px-1 text-xs text-subtle">3–20 characters: a–z, 0–9, underscore and dot.</p>
                )}
              </div>

              {needsPassword ? (
                <>
                  <div>
                    <Input
                      style={NO_RING}
                      id="ca-password"
                      label="Password"
                      icon={<Lock />}
                      reveal
                      name="new-password"
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onFocus={keepFieldVisible}
                      placeholder="At least 8 characters"
                    />
                    {password && (
                      <div className="mt-2.5 px-1" data-testid="pw-strength">
                        <div className="flex gap-1.5">
                          {[1, 2, 3].map((n) => (
                            <div key={n} className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                              <m.div
                                className={`h-full w-full origin-left rounded-full ${strengthColor}`}
                                initial={false}
                                animate={{ scaleX: strength.score >= n ? 1 : 0 }}
                                transition={{ duration: 0.28, ease: EASE }}
                              />
                            </div>
                          ))}
                        </div>
                        <p className="mt-1.5 text-xs text-muted">
                          <span className="font-semibold text-ink">{strength.label}</span>
                          {strength.score < 3 && ' · mix upper & lower case, numbers and symbols for a stronger password'}
                        </p>
                      </div>
                    )}
                  </div>
                  <div>
                    <Input
                      style={NO_RING}
                      id="ca-confirm"
                      label="Confirm password"
                      icon={<Lock />}
                      reveal
                      name="confirm-password"
                      autoComplete="new-password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      onFocus={keepFieldVisible}
                      placeholder="Repeat password"
                      error={!!confirm && confirm !== password && confirm.length >= password.length}
                    />
                    {confirm && confirm !== password && <p className="mt-1.5 px-1 text-xs font-medium text-error">Passwords do not match</p>}
                  </div>
                </>
              ) : (
                <p className="rounded-2xl bg-surface p-4 text-[13px] leading-snug text-muted">Your account already has a password. You can log in with your email or username and that password.</p>
              )}

              <Button type="submit" size="lg" full arrow={!legacy} loading={busy === 'create'} disabled={busy !== '' && busy !== 'create' ? true : !canCreate} className="mt-2 !text-[15px]">
                {legacy ? 'Save' : 'Create account'}
              </Button>
              {legacy && onLater && (
                <button type="button" onClick={onLater} className="min-h-11 w-full text-sm font-medium text-muted">
                  Not now
                </button>
              )}
            </form>
          )}
        </m.div>
      </AnimatePresence>
    </div>
  );
};

export default CreateAccountScreen;
