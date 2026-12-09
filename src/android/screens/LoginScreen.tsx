import React, { useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Lock, Loader2, AlertCircle, CheckCircle2, User as UserIcon } from 'lucide-react';
import { Button, Input, StaggerItem, EASE } from '../ds';
import { signInWithGoogle } from '../../firebase/authService';
import { loginWithIdentifier, sendResetForIdentifier } from '../../firebase/accountService';
import { friendlyAuthError, maskEmail } from '../../utils/authValidation';
import { useAuth } from '../../context/AuthContext';
import { BizmunityLogo } from '../../components/BizmunityLogo';

interface LoginScreenProps {
  onSuccess: (isNewUser?: boolean) => void;
  onGoToRegister: () => void;
  onGoToPhone?: () => void;
  onExploreGuest?: () => void;
}


/** Google "G" mark (brand colours, unchanged artwork). */
export const GoogleIcon: React.FC<{ className?: string }> = ({ className = 'h-5 w-5' }) => (
  <svg className={`${className} shrink-0`} viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
  </svg>
);

/** Error / info banner for the auth screens (slides in, keeps role + testid). */
export const AuthNotice: React.FC<{ kind: 'error' | 'info'; testId: string; children: React.ReactNode }> = ({ kind, testId, children }) => (
  <m.div
    role={kind === 'error' ? 'alert' : 'status'}
    data-testid={testId}
    initial={{ opacity: 0, y: -6 }}
    animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, transition: { duration: 0.12 } }}
    transition={{ duration: 0.2, ease: EASE }}
    className={`mb-4 flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13px] font-medium leading-snug ${kind === 'error' ? 'bg-[#fdecec] text-error' : 'bg-[#e9f7ef] text-success'}`}
  >
    {kind === 'error' ? <AlertCircle className="mt-px h-[18px] w-[18px] shrink-0" /> : <CheckCircle2 className="mt-px h-[18px] w-[18px] shrink-0" />}
    <span>{children}</span>
  </m.div>
);

/** "or" divider between the email form and Google. */
export const OrDivider: React.FC<{ label?: string }> = ({ label = 'or' }) => (
  <div className="flex items-center gap-3 py-5" aria-hidden="true">
    <span className="h-px flex-1 bg-divider" />
    <span className="text-xs font-medium text-subtle">{label}</span>
    <span className="h-px flex-1 bg-divider" />
  </div>
);

/** Outlined Google button used on Login and Create account. */
export const GoogleButton: React.FC<{ onClick: () => void; disabled?: boolean; loading?: boolean }> = ({ onClick, disabled, loading }) => (
  <Button variant="outline" size="lg" full onClick={onClick} disabled={disabled} loading={loading} icon={<GoogleIcon />} className="!gap-3 !text-[15px]">
    <span>Continue with Google</span>
  </Button>
);

/** The ds Input draws its own focus ring; drop the global focus-visible outline inside it. */
export const NO_RING: React.CSSProperties = { outline: 'none' };

/** Keeps the focused field visible above the on-screen keyboard (WebView resizes on adjustResize). */
export const keepFieldVisible = (e: React.FocusEvent<HTMLElement>) => {
  const el = e.currentTarget;
  window.setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
};

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onSuccess,
  onGoToRegister,
  onGoToPhone,
  onExploreGuest,
}) => {
  const { setIsNewGoogleUser, setPendingGoogleUser } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'' | 'login' | 'google' | 'reset'>('');
  const busyRef = useRef(false); // blocks double taps before React re-renders
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const run = async (kind: 'login' | 'google' | 'reset', fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(kind);
    setErrorMsg('');
    setInfoMsg('');
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setBusy('');
    }
  };

  // 1. Google Sign In (unchanged sign-in method: native picker in the APK, popup on the web)
  const handleGoogleSignIn = () =>
    run('google', async () => {
      try {
        const { user, profile, isNewUser } = await signInWithGoogle();
        if (isNewUser || !profile?.username) {
          setIsNewGoogleUser(true);
          setPendingGoogleUser(user);
          onSuccess(true); // new user flag
        } else {
          onSuccess(false);
        }
      } catch (err: any) {
        console.error(err);
        setErrorMsg(friendlyAuthError(err, 'google'));
      }
    });

  // 2. Email or username + password
  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) {
      setErrorMsg('Enter your email or username');
      return;
    }
    if (!password) {
      setErrorMsg('Enter your password');
      return;
    }
    return run('login', async () => {
      try {
        await loginWithIdentifier(identifier, password);
        // Routing (home / resume onboarding / old-account prompt) happens in AndroidApp
        // from the profile; onSuccess just leaves the login screen.
        onSuccess(false);
      } catch (err: any) {
        const ctx = err?.via === 'username' || !identifier.includes('@') ? 'username-login' : 'email-login';
        setErrorMsg(err?.code?.startsWith('username/') ? err.message : friendlyAuthError(err, ctx));
      }
    });
  };

  // 3. Forgot password (uses the email found for a username when a username was typed)
  const handleForgot = () => {
    if (!identifier.trim()) {
      setErrorMsg('Enter your email or username above, then tap “Forgot password?”');
      return;
    }
    return run('reset', async () => {
      try {
        const { email, via } = await sendResetForIdentifier(identifier);
        setInfoMsg(`Password reset email sent to ${via === 'username' ? maskEmail(email) : email}. Check your inbox and spam folder.`);
      } catch (err: any) {
        setErrorMsg(err?.code?.startsWith('username/') ? err.message : friendlyAuthError(err, 'reset'));
      }
    });
  };

  const disabled = busy !== '';

  return (
    <div className="flex flex-1 flex-col overflow-y-auto bg-white px-6 pb-8 pt-8 text-ink" data-testid="login-screen" style={{ paddingBottom: 'calc(var(--sab) + 24px)' }}>
      <div>
        {/* Logo + title */}
        <StaggerItem index={0} className="mb-8 flex flex-col items-center text-center">
          <BizmunityLogo size="lg" tone="light" className="mb-6" />
          <h1 className="text-display font-bold leading-tight tracking-tight text-navy">Welcome back</h1>
          <p className="mt-1.5 max-w-[290px] text-[15px] leading-snug text-muted">Log in to connect with founders, creators and communities.</p>
        </StaggerItem>

        <AnimatePresence initial={false}>
          {errorMsg && (
            <AuthNotice key="err" kind="error" testId="login-error">
              {errorMsg}
            </AuthNotice>
          )}
          {infoMsg && (
            <AuthNotice key="info" kind="info" testId="login-info">
              {infoMsg}
            </AuthNotice>
          )}
        </AnimatePresence>

        {/* Email or username + password */}
        <form onSubmit={handleLogin} className="space-y-4" noValidate>
          <StaggerItem index={1}>
            <Input
              style={NO_RING}
              id="login-identifier"
              label="Email or username"
              icon={<UserIcon />}
              name="username"
              type="text"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              onFocus={keepFieldVisible}
              placeholder="name@company.com or username"
              error={!!errorMsg && !identifier.trim()}
            />
          </StaggerItem>

          <StaggerItem index={2}>
            <Input
              style={NO_RING}
              id="login-password"
              label="Password"
              icon={<Lock />}
              reveal
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onFocus={keepFieldVisible}
              placeholder="••••••••"
              error={!!errorMsg && !!identifier.trim() && (!password || /password|credential/i.test(errorMsg))}
            />
            <div className="mt-1 flex justify-end">
              <button
                type="button"
                onClick={handleForgot}
                disabled={disabled}
                className="-mr-2 inline-flex min-h-10 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-accent disabled:opacity-50"
              >
                {busy === 'reset' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Forgot password?
              </button>
            </div>
          </StaggerItem>

          <StaggerItem index={3}>
            <Button type="submit" size="lg" full arrow haptics disabled={disabled && busy !== 'login'} loading={busy === 'login'} className="mt-1 !text-[15px]">
              Log in
            </Button>
          </StaggerItem>
        </form>

        <StaggerItem index={4}>
          <OrDivider />
          {/* Continue with Google (existing behaviour) */}
          <GoogleButton onClick={handleGoogleSignIn} disabled={disabled && busy !== 'google'} loading={busy === 'google'} />
        </StaggerItem>
      </div>

      {/* Bottom: create account & guest mode */}
      <StaggerItem index={5} className="mt-auto space-y-1 pt-8 text-center text-sm">
        <div>
          <span className="text-muted">Don't have an account? </span>
          <button type="button" onClick={onGoToRegister} disabled={disabled} className="min-h-10 font-semibold text-navy">
            Create new account
          </button>
        </div>
        {onExploreGuest && (
          <button type="button" onClick={onExploreGuest} className="min-h-10 px-3 text-[13px] font-medium text-subtle">
            Explore feed as guest →
          </button>
        )}
      </StaggerItem>
    </div>
  );
};
