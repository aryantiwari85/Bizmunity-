import React, { useState, useEffect, useRef } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { X, Camera, Upload, AlertCircle, Sparkles, Building2, User, Flame, Keyboard, ImageUp } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { Button, IconButton, SegmentedControl, SPRING_SHEET, EASE } from '../android/ds';
import { useAuth } from '../context/AuthContext';
import { performCommunityCheckIn } from '../firebase/firestoreService';
import { parseQRPayload } from '../utils/bizmunityLogic';

interface QRScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScannedUser: (userId: string) => void;
  onScannedBusiness: (communityId: string) => void;
  onScannedInvite?: (code: string) => void;
}

export const QRScannerModal: React.FC<QRScannerModalProps> = ({
  isOpen,
  onClose,
  onScannedUser,
  onScannedBusiness,
  onScannedInvite,
}) => {
  const { currentUser } = useAuth();
  const [activeMode, setActiveMode] = useState<'camera' | 'upload' | 'manual'>('camera');
  const [scannerStarted, setScannerStarted] = useState(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [manualInput, setManualInput] = useState('');
  const [processing, setProcessing] = useState(false);
  const [scanResult, setScanResult] = useState<{
    type: 'user' | 'community' | 'checkin' | 'unknown';
    title: string;
    description: string;
    data?: any;
    isCheckIn?: boolean;
    streak?: number;
    pointsEarned?: number;
    milestoneReward?: string;
    alreadyCheckedIn?: boolean;
    communityName?: string;
  } | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);

  // Initialize and clean up camera scanner
  useEffect(() => {
    if (!isOpen || activeMode !== 'camera') {
      if (scannerRef.current && scannerStarted) {
        scannerRef.current
          .stop()
          .catch((err) => console.warn('Error stopping scanner:', err))
          .finally(() => {
            scannerRef.current = null;
            setScannerStarted(false);
          });
      }
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const scannerId = 'qr-reader-viewport';
        const element = document.getElementById(scannerId);
        if (!element) return;

        const html5Qr = new Html5Qrcode(scannerId);
        scannerRef.current = html5Qr;

        const cameras = await Html5Qrcode.getCameras();
        if (!cameras || cameras.length === 0) {
          setCameraError('No camera found on this device. Please use Image Upload.');
          setActiveMode('upload');
          return;
        }

        const cameraId = cameras[cameras.length - 1].id; // Prefer back camera

        await html5Qr.start(
          cameraId,
          {
            fps: 10,
            qrbox: { width: 250, height: 250 },
            aspectRatio: 1.0,
          },
          (decodedText) => {
            handleDecodedText(decodedText);
          },
          () => {
            // Frame parse error, ignore
          }
        );

        setScannerStarted(true);
        setCameraError('');
      } catch (err: any) {
        console.warn('Camera start failed:', err);
        setCameraError('Camera access unavailable or blocked in this environment. Use image upload.');
        setActiveMode('upload');
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      if (scannerRef.current && scannerStarted) {
        scannerRef.current
          .stop()
          .catch(() => {})
          .finally(() => {
            scannerRef.current = null;
            setScannerStarted(false);
          });
      }
    };
  }, [isOpen, activeMode]);

  if (!isOpen) return null;

  // Process decoded QR text
  const handleDecodedText = async (rawText: string) => {
    if (processing) return;
    setProcessing(true);

    // Stop camera if running
    if (scannerRef.current && scannerStarted) {
      try {
        await scannerRef.current.stop();
        setScannerStarted(false);
      } catch (e) {}
    }

    try {
      const parsed = parseQRPayload(rawText);

      // 1. CHECK-IN QR
      if (parsed.type === 'checkin' && parsed.communityId) {
        if (!currentUser) {
          setScanResult({
            type: 'checkin',
            title: 'Sign In Required',
            description: 'Please sign in to Bizmunity to check in and earn streak rewards!',
          });
          setProcessing(false);
          return;
        }

        const res = await performCommunityCheckIn(
          currentUser.uid,
          parsed.communityId,
          parsed.checkInCode || ''
        );

        if (res.alreadyCheckedIn) {
          setScanResult({
            type: 'checkin',
            title: 'Already Checked In Today!',
            description: res.message || 'You have already checked in today! Come back tomorrow to continue your streak.',
            isCheckIn: true,
            alreadyCheckedIn: true,
            streak: res.streak || 1,
            communityName: res.communityName,
          });
        } else if (res.success) {
          setScanResult({
            type: 'checkin',
            title: `🔥 Day ${res.streak} Streak!`,
            description: `Checked in successfully at ${res.communityName || 'the community'}!`,
            isCheckIn: true,
            alreadyCheckedIn: false,
            streak: res.streak,
            pointsEarned: res.pointsEarned,
            milestoneReward: res.milestoneReward,
            communityName: res.communityName,
          });
        } else {
          setScanResult({
            type: 'checkin',
            title: 'Check-In Notice',
            description: res.message || 'Could not verify check-in QR code.',
          });
        }
      }
      // 2. USER PROFILE QR
      else if (parsed.type === 'user' && parsed.userId) {
        setScanResult({
          type: 'user',
          title: `User Profile: @${parsed.username || 'member'}`,
          description: 'Opening member profile, communities, and posts...',
          data: parsed,
        });
        setTimeout(() => {
          onClose();
          onScannedUser(parsed.userId!);
        }, 1200);
      }
      // 3. COMMUNITY PROFILE QR
      else if (parsed.type === 'invite' && parsed.inviteCode) {
        setScanResult({
          type: 'community',
          title: `Invite${parsed.name ? `: ${parsed.name}` : ''}`,
          description: 'Opening the invite…',
          data: parsed,
        });
        setTimeout(() => {
          onClose();
          onScannedInvite?.(parsed.inviteCode!);
        }, 900);
      }
      else if (parsed.type === 'community' && parsed.communityId) {
        setScanResult({
          type: 'community',
          title: `Community: ${parsed.name || 'Verified Community'}`,
          description: 'Opening community profile, deals, events, and posts...',
          data: parsed,
        });
        setTimeout(() => {
          onClose();
          onScannedBusiness(parsed.communityId!);
        }, 1200);
      } else {
        setScanResult({
          type: 'unknown',
          title: 'Unrecognized QR Code',
          description: 'This QR code is not recognized as a Bizmunity Profile, Community, or Check-In QR.',
        });
      }
    } catch (err: any) {
      console.error('Scan handling failed:', err);
      setScanResult({
        type: 'unknown',
        title: 'Scan Error',
        description: err.message || 'Could not verify QR code. Please try again.',
      });
    } finally {
      setProcessing(false);
    }
  };

  // Image Upload Scan
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setProcessing(true);
    setCameraError('');

    try {
      const html5Qr = new Html5Qrcode('qr-upload-sandbox');
      const text = await html5Qr.scanFile(file, true);
      handleDecodedText(text);
    } catch (err: any) {
      console.error('Failed to parse uploaded QR image:', err);
      setCameraError('No QR code detected in this image. Please choose a clearer image.');
      setProcessing(false);
    }
  };

  // Manual submission
  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    handleDecodedText(manualInput.trim());
  };

  const modeOptions: { value: 'camera' | 'upload' | 'manual'; label: React.ReactNode }[] = [
    { value: 'camera', label: <span className="flex items-center gap-1.5"><Camera className="h-4 w-4" />Camera</span> },
    { value: 'upload', label: <span className="flex items-center gap-1.5"><Upload className="h-4 w-4" />Upload</span> },
    { value: 'manual', label: <span className="flex items-center gap-1.5"><Keyboard className="h-4 w-4" />Code</span> },
  ];
  const corner = 'pointer-events-none absolute h-9 w-9 border-accent';
  const resultIcon = !scanResult
    ? null
    : scanResult.type === 'user'
      ? <User className="h-7 w-7" />
      : scanResult.type === 'community'
        ? <Building2 className="h-7 w-7" />
        : scanResult.type === 'checkin'
          ? <Flame className="h-7 w-7" />
          : <AlertCircle className="h-7 w-7" />;

  return (
    <m.div
      className="fixed inset-0 z-50 flex select-none items-end justify-center bg-[#0b1b3f]/45"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      role="dialog"
      aria-modal="true"
      aria-label="Scan QR"
      data-testid="qr-scanner"
    >
      <m.div
        className="flex max-h-[94vh] w-full max-w-[520px] flex-col overflow-hidden rounded-t-[28px] bg-white shadow-float"
        style={{ paddingBottom: 'var(--sab, env(safe-area-inset-bottom))' }}
        initial={{ y: '100%' }}
        animate={{ y: 0, transition: SPRING_SHEET }}
      >
        <div className="flex shrink-0 justify-center pt-2.5">
          <span className="h-1.5 w-10 rounded-full bg-divider" />
        </div>
        {/* Header */}
        <div className="flex shrink-0 items-center gap-3 px-4 pb-3 pt-2">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-title font-bold text-ink">Scan QR</h3>
            <p className="flex items-center gap-1.5 truncate text-xs text-muted">
              <span className={`h-2 w-2 shrink-0 rounded-full ${scannerStarted ? 'bg-success' : 'bg-subtle'}`} />
              Profiles, communities, invites and check-ins
            </p>
          </div>
          <IconButton label="Close" tone="surface" onClick={onClose}>
            <X className="h-5 w-5" />
          </IconButton>
        </div>

        {/* Mode selector */}
        <div className="shrink-0 px-4 pb-3">
          <SegmentedControl
            id="scan-mode"
            options={modeOptions}
            value={activeMode}
            onChange={(v) => {
              setActiveMode(v);
              setScanResult(null);
            }}
          />
        </div>

        {/* Viewport & scan area */}
        <div className="flex min-h-[400px] flex-1 flex-col items-center overflow-y-auto overscroll-contain px-4 pb-5 pt-1 text-center">
          <AnimatePresence initial={false}>
            {cameraError && activeMode !== 'manual' && !scanResult && (
              <m.div
                key="camerr"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                role="alert"
                className="mb-3 flex w-full items-start gap-2.5 rounded-input bg-accent-soft px-4 py-3 text-left text-sm text-ink"
                data-testid="camera-error"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                <span className="min-w-0">{cameraError}</span>
              </m.div>
            )}
          </AnimatePresence>

          {scanResult ? (
            <m.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.28, ease: EASE }}
              className="w-full space-y-4 py-2"
              data-testid="scan-result"
            >
              {scanResult.isCheckIn ? (
                <div className="space-y-4">
                  <m.div
                    initial={{ scale: 0.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 520, damping: 16, delay: 0.05 }}
                    className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-accent text-white shadow-[0_10px_30px_rgb(255_122_0/0.35)]"
                  >
                    <Flame className="h-10 w-10 fill-white" />
                  </m.div>
                  <div className="space-y-1">
                    <span className="inline-block rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
                      {scanResult.alreadyCheckedIn ? 'Already checked in' : 'Check-in verified'}
                    </span>
                    <h4 className="pt-1 text-display font-bold leading-tight text-ink">Day {scanResult.streak} streak</h4>
                    {!scanResult.alreadyCheckedIn && (
                      <m.p
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.2, duration: 0.3, ease: EASE }}
                        className="text-lg font-bold text-accent"
                      >
                        +{scanResult.pointsEarned || 10} points
                      </m.p>
                    )}
                    {scanResult.communityName && <p className="text-sm text-muted">{scanResult.communityName}</p>}
                  </div>

                  {!scanResult.alreadyCheckedIn ? (
                    <div className="space-y-2.5 rounded-card bg-surface p-4 text-left">
                      {scanResult.milestoneReward && (
                        <div className="flex items-center gap-2 rounded-2xl bg-white px-3 py-2.5 text-sm font-semibold text-ink">
                          <Sparkles className="h-4 w-4 shrink-0 text-accent" />
                          <span className="min-w-0">Milestone unlocked: {scanResult.milestoneReward}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="text-muted">Tomorrow</span>
                        <span className="flex items-center gap-1.5 font-semibold text-ink">
                          <Flame className="h-4 w-4 text-accent" /> Day {(scanResult.streak || 1) + 1} · +{scanResult.pointsEarned || 10} pts
                        </span>
                      </div>
                      <p className="text-center text-xs text-muted">Check in every day to keep the streak going.</p>
                    </div>
                  ) : (
                    <div className="space-y-1 rounded-card bg-surface p-4 text-sm">
                      <p className="font-semibold text-ink">You've already checked in today</p>
                      <p className="text-muted">
                        Come back tomorrow to reach Day {(scanResult.streak || 1) + 1}.
                      </p>
                    </div>
                  )}

                  <Button full size="lg" onClick={onClose}>
                    Done
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <m.div
                    initial={{ scale: 0.5, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 520, damping: 18 }}
                    className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full ${
                      scanResult.type === 'unknown' ? 'bg-[#fdecec] text-error' : 'bg-accent-soft text-accent'
                    }`}
                  >
                    {resultIcon}
                  </m.div>
                  <div>
                    <h4 className="text-lg font-bold text-ink">{scanResult.title.replace(/^\p{Extended_Pictographic}\s*/u, '')}</h4>
                    <p className="mx-auto mt-1 max-w-[300px] text-sm text-muted">{scanResult.description}</p>
                  </div>
                  <Button
                    full
                    variant="secondary"
                    onClick={() => {
                      setScanResult(null);
                      setActiveMode('camera');
                    }}
                  >
                    Scan another code
                  </Button>
                </div>
              )}
            </m.div>
          ) : (
            <>
              {activeMode === 'camera' && (
                <div className="flex w-full flex-col items-center py-2">
                  <div className="relative h-[264px] w-[264px]">
                    <div className="absolute inset-[6px] overflow-hidden rounded-[22px] bg-navy">
                      <div id="qr-reader-viewport" className="h-full w-full"></div>
                      {!scannerStarted && (
                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/70">
                          <Camera className="h-8 w-8" />
                          <span className="text-xs font-medium">Starting camera…</span>
                        </div>
                      )}
                      {/* scan line: transform only */}
                      <m.div
                        aria-hidden
                        className="pointer-events-none absolute inset-x-4 top-3 h-0.5 rounded-full bg-accent shadow-[0_0_12px_2px_rgb(255_122_0/0.6)]"
                        animate={{ y: [0, 222, 0] }}
                        transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
                      />
                    </div>
                    {/* corner brackets */}
                    <span className={`${corner} left-0 top-0 rounded-tl-[26px] border-l-4 border-t-4`} />
                    <span className={`${corner} right-0 top-0 rounded-tr-[26px] border-r-4 border-t-4`} />
                    <span className={`${corner} bottom-0 left-0 rounded-bl-[26px] border-b-4 border-l-4`} />
                    <span className={`${corner} bottom-0 right-0 rounded-br-[26px] border-b-4 border-r-4`} />
                  </div>
                  <p className="mt-4 max-w-[260px] text-sm text-muted">Point your camera at a Bizmunity QR. It scans automatically.</p>
                </div>
              )}

              {activeMode === 'upload' && (
                <m.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, ease: EASE }} className="flex w-full flex-col items-center py-2">
                  <label className="press-soft flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed border-divider bg-surface px-6 py-10">
                    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-accent">
                      <ImageUp className="h-6 w-6" />
                    </span>
                    <span className="text-sm font-semibold text-ink">Choose a QR image</span>
                    <span className="text-xs text-muted">From your gallery or a screenshot (PNG, JPG)</span>
                    <input type="file" accept="image/*" onChange={handleFileUpload} className="hidden" />
                  </label>
                  {processing && <p className="mt-3 text-sm text-muted">Reading the QR…</p>}
                  <div id="qr-upload-sandbox" className="hidden"></div>
                </m.div>
              )}

              {activeMode === 'manual' && (
                <m.form
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, ease: EASE }}
                  onSubmit={handleManualSubmit}
                  className="w-full space-y-3 py-2 text-left"
                >
                  <label htmlFor="qr-manual" className="block text-sm font-medium text-ink">
                    Paste or type the QR code
                  </label>
                  <div className="ds-field relative rounded-input bg-surface p-4">
                    <textarea
                      id="qr-manual"
                      rows={4}
                      value={manualInput}
                      onChange={(e) => setManualInput(e.target.value)}
                      placeholder='e.g. {"type":"checkin", "communityId":"...", "checkInCode":"..."}'
                      className="w-full resize-none bg-transparent text-sm text-ink placeholder:text-subtle focus:outline-none"
                    />
                  </div>
                  <Button type="submit" full size="lg" arrow loading={processing} disabled={processing || !manualInput.trim()}>
                    Submit code
                  </Button>
                </m.form>
              )}
            </>
          )}
        </div>
      </m.div>
    </m.div>
  );
};
