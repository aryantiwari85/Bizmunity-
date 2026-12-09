import React, { useState, useEffect, useRef } from 'react';
import { Phone, ArrowLeft, Loader2, AlertCircle, RefreshCw, CheckCircle } from 'lucide-react';
import { setupRecaptcha, startPhoneAuth } from '../../firebase/authService';
import { ConfirmationResult, RecaptchaVerifier } from 'firebase/auth';
import { BizmunityLogo } from '../../components/BizmunityLogo';
import { Select } from '../ds/FormControls';

interface PhoneOtpScreenProps {
  onSuccess: (isNewUser?: boolean) => void;
  onGoBack: () => void;
}

const COUNTRY_CODES = [
  { code: '+1', country: 'USA / Canada' },
  { code: '+91', country: 'India' },
  { code: '+44', country: 'UK' },
  { code: '+971', country: 'UAE' },
  { code: '+65', country: 'Singapore' },
  { code: '+61', country: 'Australia' },
  { code: '+49', country: 'Germany' },
];

export const PhoneOtpScreen: React.FC<PhoneOtpScreenProps> = ({ onSuccess, onGoBack }) => {
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneRaw, setPhoneRaw] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [otpFocused, setOtpFocused] = useState(false);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [countdown]);

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanPhone = phoneRaw.replace(/\D/g, '');
    if (cleanPhone.length < 7) {
      setErrorMsg('Please enter a valid phone number.');
      return;
    }

    const fullPhoneNumber = `${countryCode}${cleanPhone}`;
    setLoading(true);
    setErrorMsg('');

    try {
      if (!recaptchaVerifierRef.current) {
        recaptchaVerifierRef.current = setupRecaptcha('phone-recaptcha-container');
      }

      const confirmation = await startPhoneAuth(fullPhoneNumber, recaptchaVerifierRef.current);
      setConfirmationResult(confirmation);
      setCountdown(30);
      setSuccessMsg(`OTP sent to ${fullPhoneNumber}`);
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err.message || 'Failed to send OTP. Check phone format.');
      if (recaptchaVerifierRef.current) {
        recaptchaVerifierRef.current.clear();
        recaptchaVerifierRef.current = null;
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmationResult) return;
    if (otpCode.length !== 6) {
      setErrorMsg('Please enter the full 6-digit code.');
      return;
    }

    setLoading(true);
    setErrorMsg('');
    try {
      await confirmationResult.confirm(otpCode);
      onSuccess();
    } catch (err: any) {
      if (err.code === 'auth/invalid-verification-code') {
        setErrorMsg('Invalid OTP. Please check the code.');
      } else if (err.code === 'auth/code-expired') {
        setErrorMsg('OTP has expired. Please request a new code.');
      } else {
        setErrorMsg(err.message || 'OTP Verification failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col justify-between overflow-y-auto bg-white px-6 pb-8 pt-4 text-ink">
      <div id="phone-recaptcha-container"></div>

      <div>
        {/* Top Header */}
        <div className="mb-8 flex items-center justify-between">
          <button onClick={onGoBack} aria-label="Back" className="-ml-1 flex h-11 w-11 items-center justify-center rounded-full border border-divider bg-white text-ink">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <BizmunityLogo size="sm" tone="light" />
          <span className="w-11" />
        </div>

        <div className="mb-6">
          <h2 className="text-display font-bold leading-tight tracking-tight text-navy">
            {!confirmationResult ? 'Login with Phone Number' : 'Verify 6-Digit Code'}
          </h2>
          <p className="mt-1.5 text-[15px] leading-snug text-muted">
            {!confirmationResult
              ? 'Receive a secure one-time password on your mobile device.'
              : `Enter the code sent to ${countryCode} ${phoneRaw}`}
          </p>
        </div>

        {errorMsg && (
          <div role="alert" className="mb-4 flex items-start gap-2.5 rounded-2xl bg-[#fdecec] px-4 py-3 text-[13px] font-medium text-error">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div role="status" className="mb-4 flex items-center gap-2.5 rounded-2xl bg-[#e9f7ef] px-4 py-3 text-[13px] font-medium text-success">
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {!confirmationResult ? (
          <form onSubmit={handleSendOtp} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-ink">
                Country & Phone Number
              </label>
              <div className="flex gap-2">
                <div className="w-28 shrink-0">
                  <Select
                    id="otp-country"
                    value={countryCode}
                    onChange={setCountryCode}
                    sheetTitle="Country code"
                    options={COUNTRY_CODES.map((c) => ({ value: c.code, label: c.code, hint: c.country }))}
                    className="px-3 text-[15px]"
                  />
                </div>
                <div className="relative flex-1">
                  <Phone className="pointer-events-none absolute left-4 top-[18px] h-5 w-5 text-subtle" />
                  <input
                    type="tel"
                    required
                    autoFocus
                    value={phoneRaw}
                    onChange={(e) => setPhoneRaw(e.target.value)}
                    placeholder="9876543210"
                    style={{ outline: 'none' }}
                    className="h-14 w-full rounded-input border border-transparent bg-surface pl-12 pr-3 text-base tracking-wide text-ink focus:border-accent"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-navy px-6 text-[15px] font-semibold text-white transition disabled:bg-[#c9cdd6]"
            >
              {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Send Verification OTP'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-5">
            <div>
              <div className="flex justify-between items-center mb-2">
                <span className="text-sm font-medium text-ink">Verification code</span>
                {countdown > 0 ? (
                  <span className="text-[13px] tabular-nums text-subtle">Resend in {countdown}s</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSendOtp()}
                    className="flex min-h-10 items-center gap-1 text-[13px] font-semibold text-accent"
                  >
                    <RefreshCw className="w-3 h-3" /> Resend
                  </button>
                )}
              </div>

              {/* six OTP boxes over one real input (same state + handler; inputMode numeric, SMS autofill) */}
              <label className="relative block">
                <span className="sr-only">One-time code</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  autoFocus
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                  onFocus={() => setOtpFocused(true)}
                  onBlur={() => setOtpFocused(false)}
                  className="peer absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
                  style={{ outline: 'none' }}
                />
                <span className="grid grid-cols-6 gap-2" aria-hidden="true">
                  {Array.from({ length: 6 }).map((_, i) => {
                    const active = otpFocused && (i === Math.min(otpCode.length, 5));
                    return (
                      <span
                        key={i}
                        className={`flex h-14 items-center justify-center rounded-input bg-surface text-2xl font-bold text-ink transition-shadow duration-150 ${active ? 'shadow-[0_0_0_2px_var(--color-accent)]' : otpCode[i] ? 'shadow-[0_0_0_1.5px_var(--color-navy)]' : ''}`}
                      >
                        {otpCode[i] || ''}
                      </span>
                    );
                  })}
                </span>
              </label>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmationResult(null)}
                className="h-12 w-1/3 rounded-full border border-divider text-sm font-semibold text-ink"
              >
                Change
              </button>
              <button
                type="submit"
                disabled={loading || otpCode.length !== 6}
                className="flex h-12 flex-1 items-center justify-center rounded-full bg-navy text-sm font-semibold text-white transition disabled:bg-[#c9cdd6]"
              >
                {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Confirm & Login'}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="pt-6 border-t border-divider text-center text-xs">
        <button onClick={onGoBack} className="text-muted hover:text-ink font-medium">
          Cancel and return to Email login
        </button>
      </div>
    </div>
  );
};
