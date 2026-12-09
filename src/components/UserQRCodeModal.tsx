import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import { X, Share2, Download, Bookmark, ScanLine, Check, QrCode, ChevronDown, Plus, RefreshCw, Flame } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BizmunityLogo } from './BizmunityLogo';
import { Community } from '../types/bizmunity';
import { regenerateCommunityCheckInCode } from '../firebase/firestoreService';
import { AnimatePresence, m } from 'motion/react';
import { Avatar, Button, IconButton, SegmentedControl, toast, SPRING_SHEET, EASE } from '../android/ds';
import { confirmDialog } from '../android/ds/ConfirmDialog';

interface UserQRCodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenScanner: () => void;
  onOpenAuth?: () => void;
  onCreateNewCommunity?: () => void;
  userCommunities?: Community[];
}

export const UserQRCodeModal: React.FC<UserQRCodeModalProps> = ({
  isOpen,
  onClose,
  onOpenScanner,
  onOpenAuth,
  onCreateNewCommunity,
  userCommunities = [],
}) => {
  const { currentUser, userProfile } = useAuth();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'profile' | 'community' | 'checkin'>('profile');
  const [selectedCommunityId, setSelectedCommunityId] = useState<string>('');
  const [showCommunityPicker, setShowCommunityPicker] = useState<boolean>(false);
  const [copied, setCopied] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [localCheckInCode, setLocalCheckInCode] = useState<string>('');

  const hasCommunities = userCommunities.length > 0;

  // Set default community when communities are available
  useEffect(() => {
    if (userCommunities.length > 0) {
      if (!selectedCommunityId || !userCommunities.some((c) => c.id === selectedCommunityId)) {
        setSelectedCommunityId(userCommunities[0].id);
      }
    } else {
      setSelectedCommunityId('');
      if (activeTab !== 'profile') {
        setActiveTab('profile');
      }
    }
  }, [userCommunities, selectedCommunityId, activeTab]);

  const selectedCommunity = userCommunities.find((c) => c.id === selectedCommunityId) || userCommunities[0] || null;

  // Keep local check-in code in sync with selected community
  useEffect(() => {
    if (selectedCommunity) {
      setLocalCheckInCode(
        selectedCommunity.checkInSettings?.checkInCode ||
          `CHK_${selectedCommunity.id.substring(0, 6).toUpperCase()}_01`
      );
    }
  }, [selectedCommunity]);

  // Generate QR Code based on active tab and settings
  useEffect(() => {
    if (!isOpen || !currentUser) return;

    const generate = async () => {
      try {
        let payload = '';

        if (activeTab === 'profile') {
          // 1. MY PROFILE QR
          payload = JSON.stringify({
            type: 'user',
            userId: currentUser.uid,
            username: userProfile?.username || 'member',
            name: userProfile?.name || currentUser.displayName || 'Bizmunity Member',
            profileRef: `bizmunity://user/${currentUser.uid}`,
            timestamp: Date.now(),
          });
        } else if (activeTab === 'community' && selectedCommunity) {
          // 2. MY COMMUNITY QR
          payload = JSON.stringify({
            type: 'community',
            communityId: selectedCommunity.id,
            name: selectedCommunity.name,
            handle: selectedCommunity.handle,
            url: `bizmunity://community/${selectedCommunity.id}`,
            timestamp: Date.now(),
          });
        } else if (activeTab === 'checkin' && selectedCommunity) {
          // 3. CHECK-IN QR
          const code =
            localCheckInCode ||
            selectedCommunity.checkInSettings?.checkInCode ||
            `CHK_${selectedCommunity.id.substring(0, 6).toUpperCase()}_01`;

          payload = JSON.stringify({
            type: 'checkin',
            communityId: selectedCommunity.id,
            name: selectedCommunity.name,
            checkInCode: code,
            pointsPerCheckIn: selectedCommunity.checkInSettings?.pointsPerCheckIn || 10,
            timestamp: Date.now(),
          });
        }

        if (!payload) return;

        const url = await QRCode.toDataURL(payload, {
          width: 600,
          margin: 2,
          color: {
            dark: '#0A1C3E', // Bizmunity navy
            light: '#FFFFFF',
          },
          errorCorrectionLevel: 'H',
        });
        setQrDataUrl(url);
      } catch (err) {
        console.error('Failed to generate QR code:', err);
      }
    };

    generate();
  }, [isOpen, currentUser, userProfile, activeTab, selectedCommunity, localCheckInCode]);

  if (!isOpen) return null;

  const backdrop = (children: React.ReactNode, label: string) => (
    <m.div
      className="fixed inset-0 z-50 flex select-none items-end justify-center bg-[#0b1b3f]/45"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <m.div
        className="flex max-h-[94vh] w-full max-w-[520px] flex-col overflow-hidden rounded-t-[28px] bg-white shadow-float"
        style={{ paddingBottom: 'var(--sab, env(safe-area-inset-bottom))' }}
        initial={{ y: '100%' }}
        animate={{ y: 0, transition: SPRING_SHEET }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 justify-center pt-2.5">
          <span className="h-1.5 w-10 rounded-full bg-divider" />
        </div>
        {children}
      </m.div>
    </m.div>
  );

  if (!currentUser) {
    return backdrop(
      <div className="space-y-5 px-6 pb-6 pt-6 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-accent-soft text-accent">
          <QrCode className="h-7 w-7" />
        </div>
        <div>
          <h3 className="text-title font-bold text-ink">Your personal QR</h3>
          <p className="mx-auto mt-1 max-w-[280px] text-sm text-muted">Sign in to view, share, download and scan profile, community and check-in QR codes.</p>
        </div>
        <div className="space-y-2">
          <Button
            full
            size="lg"
            arrow
            onClick={() => {
              onClose();
              onOpenAuth?.();
            }}
          >
            Sign in to view QR
          </Button>
          <Button full variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>,
      'Your QR'
    );
  }

  // Actions
  const handleShare = async () => {
    let text = '';
    if (activeTab === 'profile') {
      text = `Connect with @${userProfile?.username || 'member'} on Bizmunity! Scan my QR or visit: bizmunity://user/${currentUser.uid}`;
    } else if (activeTab === 'community' && selectedCommunity) {
      text = `Join ${selectedCommunity.name} (@${selectedCommunity.handle}) on Bizmunity! Scan or open: bizmunity://community/${selectedCommunity.id}`;
    } else if (activeTab === 'checkin' && selectedCommunity) {
      text = `Check in at ${selectedCommunity.name} to earn daily streak rewards and bonus points! Scan QR code in Bizmunity.`;
    }

    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Bizmunity QR',
          text,
          url: window.location.href,
        });
      } catch (err) {
        console.warn(err);
      }
    } else {
      navigator.clipboard.writeText(text);
      setCopied(true);
      toast('Copied to clipboard', 'success');
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownload = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    let fileName = `bizmunity_${userProfile?.username || 'user'}_profile_qr.png`;
    if (activeTab === 'community' && selectedCommunity) {
      fileName = `bizmunity_${selectedCommunity.handle}_community_qr.png`;
    } else if (activeTab === 'checkin' && selectedCommunity) {
      fileName = `bizmunity_${selectedCommunity.handle}_checkin_qr.png`;
    }
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleSave = () => {
    setSavedSuccess(true);
    toast('QR saved', 'success');
    setTimeout(() => setSavedSuccess(false), 2000);
  };

  const handleRegenerateCheckIn = async () => {
    if (!selectedCommunity) return;
    const ok = await confirmDialog({
      title: 'Regenerate check-in QR?',
      description: `Any QR code you already printed for "${selectedCommunity.name}" will stop working.`,
      confirmLabel: 'Regenerate',
      variant: 'default',
    });
    if (ok) {
      setRegenerating(true);
      try {
        const newCode = await regenerateCommunityCheckInCode(selectedCommunity.id);
        setLocalCheckInCode(newCode);
        toast('New check-in QR is live', 'success');
      } catch (err: any) {
        toast(err.message || 'Failed to regenerate code', 'error');
      } finally {
        setRegenerating(false);
      }
    }
  };

  const tabOptions: { value: 'profile' | 'community' | 'checkin'; label: React.ReactNode }[] = [
    { value: 'profile', label: 'Profile' },
    { value: 'community', label: 'Community' },
    { value: 'checkin', label: 'Check-in' },
  ];
  const title = activeTab === 'profile' ? 'My Profile QR' : activeTab === 'community' ? 'Community QR' : 'Check-in QR';
  const targetName =
    activeTab === 'profile' ? userProfile?.name || currentUser.displayName || 'Bizmunity Member' : selectedCommunity?.name || 'Community';
  const targetHandle = activeTab === 'profile' ? userProfile?.username || 'member' : selectedCommunity?.handle || 'circle';
  const commLogo = (c: Community, size: number) => <Avatar src={c.logoUrl} name={c.name} size={size} rounded="tile" />;
  const actionBtn = 'flex flex-col items-center gap-1.5 text-xs font-medium text-ink';
  const actionIcon = 'flex h-14 w-14 items-center justify-center rounded-full bg-surface text-ink [&>svg]:h-[22px] [&>svg]:w-[22px]';

  return backdrop(
    <>
      {/* Header */}
      <div className="flex shrink-0 items-center gap-3 px-4 pb-3 pt-2">
        <BizmunityLogo size="sm" showText={false} tone="light" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-title font-bold text-ink">{title}</h2>
          <p className="truncate text-xs text-muted">
            {activeTab === 'profile' ? 'Your permanent profile QR' : activeTab === 'community' ? 'Opens your community page' : 'Customers scan to check in'}
          </p>
        </div>
        <IconButton label="Close" tone="surface" onClick={onClose}>
          <X className="h-5 w-5" />
        </IconButton>
      </div>

      {hasCommunities && (
        <div className="shrink-0 px-4 pb-3">
          <SegmentedControl
            id="qr-tabs"
            options={tabOptions}
            value={activeTab}
            onChange={(v) => {
              setActiveTab(v);
              setShowCommunityPicker(false);
            }}
          />
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-4">
        {/* Community selector for the Community and Check-in QRs */}
        {(activeTab === 'community' || activeTab === 'checkin') && selectedCommunity && (
          <div className="relative">
            <button
              type="button"
              onClick={() => userCommunities.length > 1 && setShowCommunityPicker(!showCommunityPicker)}
              aria-expanded={showCommunityPicker}
              className={`flex w-full items-center gap-3 rounded-input bg-surface p-3 text-left ${userCommunities.length > 1 ? 'press-soft' : 'cursor-default'}`}
            >
              {commLogo(selectedCommunity, 40)}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{selectedCommunity.name}</p>
                <p className="truncate text-xs text-muted">@{selectedCommunity.handle}</p>
              </div>
              {userCommunities.length > 1 && (
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-ink">
                  Change
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${showCommunityPicker ? 'rotate-180' : ''}`} />
                </span>
              )}
            </button>

            <AnimatePresence>
              {showCommunityPicker && userCommunities.length > 1 && (
                <m.div
                  initial={{ opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.98 }}
                  transition={{ duration: 0.18, ease: EASE }}
                  style={{ transformOrigin: 'top center' }}
                  className="absolute left-0 right-0 top-full z-30 mt-2 max-h-72 overflow-y-auto rounded-card border border-divider bg-white p-2 shadow-float"
                  role="listbox"
                >
                  {userCommunities.map((comm) => {
                    const isSelected = comm.id === selectedCommunity.id;
                    return (
                      <button
                        key={comm.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          setSelectedCommunityId(comm.id);
                          setShowCommunityPicker(false);
                        }}
                        className={`press-soft flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-2.5 text-left ${isSelected ? 'bg-surface' : ''}`}
                      >
                        {commLogo(comm, 32)}
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{comm.name}</span>
                        {isSelected && <Check className="h-4 w-4 shrink-0 text-accent" strokeWidth={3} />}
                      </button>
                    );
                  })}
                  {onCreateNewCommunity && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCommunityPicker(false);
                        onClose();
                        onCreateNewCommunity();
                      }}
                      className="press-soft mt-1 flex min-h-[48px] w-full items-center gap-3 rounded-2xl border-t border-divider px-2.5 text-sm font-semibold text-ink"
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent">
                        <Plus className="h-4 w-4" />
                      </span>
                      Create new community
                    </button>
                  )}
                </m.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* QR card */}
        <AnimatePresence mode="wait" initial={false}>
          <m.div
            key={`${activeTab}-${selectedCommunity?.id || ''}`}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1, transition: { duration: 0.26, ease: EASE } }}
            exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }}
            className="flex flex-col items-center rounded-card border border-divider bg-white px-4 pb-5 pt-4 text-center shadow-float"
            data-testid="qr-card"
          >
            <span className="mb-3 inline-flex items-center gap-1 rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
              {activeTab === 'checkin' && <Flame className="h-3.5 w-3.5 fill-accent" />}
              {activeTab === 'profile' ? 'Personal profile' : activeTab === 'community' ? 'Community profile' : 'Daily check-in'}
            </span>
            <div className="relative">
              {qrDataUrl ? (
                <m.img
                  key={qrDataUrl}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.2 }}
                  src={qrDataUrl}
                  alt="QR Code"
                  className="h-56 w-56 object-contain"
                />
              ) : (
                <div className="flex h-56 w-56 items-center justify-center rounded-2xl bg-surface text-sm text-muted">Generating QR...</div>
              )}
              {/* centre logo */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-2xl bg-white p-1 shadow-[0_2px_8px_rgb(11_27_63/0.15)]">
                  {activeTab === 'profile' ? (
                    userProfile?.avatar ? (
                      <img src={userProfile.avatar} alt="Avatar" className="h-full w-full rounded-xl object-cover" />
                    ) : (
                      <BizmunityLogo size="sm" showText={false} tone="light" />
                    )
                  ) : selectedCommunity?.logoUrl ? (
                    <img src={selectedCommunity.logoUrl} alt={selectedCommunity.name} className="h-full w-full rounded-xl object-cover" />
                  ) : (
                    <BizmunityLogo size="sm" showText={false} tone="light" />
                  )}
                </div>
              </div>
            </div>
            <h3 className="mt-3 max-w-full truncate text-lg font-bold text-ink">{targetName}</h3>
            <p className="max-w-full truncate text-sm font-semibold text-navy">@{targetHandle}</p>
          </m.div>
        </AnimatePresence>

        {/* What scanning does */}
        <div className="rounded-card bg-surface p-4 text-sm">
          {activeTab === 'profile' && (
            <>
              <p className="font-semibold text-ink">Scanning this opens your profile</p>
              <p className="mt-1 text-muted">Profile and stats, follow and message, your communities and public posts.</p>
            </>
          )}
          {activeTab === 'community' && (
            <>
              <p className="font-semibold text-ink">Scanning this opens your community</p>
              <p className="mt-1 text-muted">Community profile, join, posts, offers, events and the rewards catalog.</p>
            </>
          )}
          {activeTab === 'checkin' && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-ink">
                  <Flame className="h-4 w-4 fill-accent text-accent" /> Customer daily check-in
                </span>
                <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-ink">
                  +{selectedCommunity?.checkInSettings?.pointsPerCheckIn || 10} pts/day
                </span>
              </div>
              <p className="mt-1.5 leading-relaxed text-muted">
                Print or display this at your counter. Customers scan to check in, build streaks and unlock your rewards. It never changes unless you regenerate it.
              </p>
            </>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="shrink-0 space-y-3 border-t border-divider px-4 pb-4 pt-4">
        <div className="grid grid-cols-4 gap-2">
          <button type="button" onClick={handleShare} className={actionBtn}>
            <span className={actionIcon}>{copied ? <Check className="text-success" /> : <Share2 />}</span>
            {copied ? 'Copied' : 'Share'}
          </button>
          <button type="button" onClick={handleDownload} className={actionBtn}>
            <span className={actionIcon}>
              <Download />
            </span>
            Download
          </button>
          <button type="button" onClick={handleSave} className={actionBtn}>
            <span className={actionIcon}>{savedSuccess ? <Check className="text-success" /> : <Bookmark />}</span>
            {savedSuccess ? 'Saved' : 'Save'}
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenScanner();
            }}
            className={actionBtn}
          >
            <span className={`${actionIcon} !bg-accent !text-white`}>
              <ScanLine />
            </span>
            Scan
          </button>
        </div>
        {activeTab === 'checkin' && selectedCommunity && (
          <Button
            full
            variant="outline"
            onClick={handleRegenerateCheckIn}
            loading={regenerating}
            disabled={regenerating}
            icon={<RefreshCw className="h-4 w-4" />}
          >
            Regenerate check-in QR
          </Button>
        )}
      </div>
    </>,
    title
  );
};
