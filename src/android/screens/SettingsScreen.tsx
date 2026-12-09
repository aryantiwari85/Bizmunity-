import React, { useState } from 'react';
import { ShieldCheck, QrCode, LogOut, Lock, UserPlus, Ban, ChevronRight, Briefcase } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { logoutUser } from '../../firebase/authService';
import { Toggle, ConfirmDialog, ErrorBanner } from '../components/ui';
import { isBusinessAccount, setAccountPrivate } from '../../firebase/socialService';
import { Avatar, Button, ScreenHeader, StaggerItem } from '../ds';
import { confirmDialog } from '../ds/ConfirmDialog';
import { toast } from '../ds/Toast';

const RowIcon: React.FC<{ children: React.ReactNode; tone?: 'accent' | 'navy' | 'success' | 'muted' }> = ({ children, tone = 'navy' }) => (
  <span
    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full [&>svg]:h-5 [&>svg]:w-5 ${
      tone === 'accent' ? 'bg-accent-soft text-accent' : tone === 'success' ? 'bg-[#e8f6ee] text-success' : tone === 'muted' ? 'bg-surface-2 text-muted' : 'bg-white text-navy'
    }`}
  >
    {children}
  </span>
);

const GroupLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => <h2 className="px-1 pb-2 text-sm font-semibold text-muted">{children}</h2>;

interface SettingsScreenProps {
  onGoBack: () => void;
  onOpenQR: () => void;
  onLogout: () => void;
  onOpenFollowRequests?: () => void;
  onOpenBlocked?: () => void;
  followRequestCount?: number;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  onGoBack,
  onOpenQR,
  onLogout,
  onOpenFollowRequests,
  onOpenBlocked,
  followRequestCount = 0,
}) => {
  const { currentUser, userProfile } = useAuth();
  const isBusiness = isBusinessAccount(userProfile);
  const isPrivate = !!userProfile?.isPrivate && !isBusiness;
  const [confirmPublic, setConfirmPublic] = useState(false);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [privacyError, setPrivacyError] = useState<string | null>(null);

  const applyPrivacy = async (value: boolean) => {
    setSavingPrivacy(true);
    setPrivacyError(null);
    try {
      await setAccountPrivate(value);
    } catch (e: any) {
      setPrivacyError(e?.message || 'Could not update privacy.');
    } finally {
      setSavingPrivacy(false);
    }
  };

  const handleSignOut = async () => {
    const ok = await confirmDialog({
      title: 'Log out of Bizmunity?',
      description: "You'll need to sign in again to see your communities, points and messages.",
      confirmLabel: 'Log out',
      variant: 'info',
      icon: <LogOut className="h-6 w-6" strokeWidth={2.2} />,
    });
    if (!ok) return;
    try {
      await logoutUser();
      toast('Logged out', 'info');
      onLogout();
    } catch {
      toast('Could not log out. Try again.', 'error');
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink">
      <ScreenHeader title="Settings & privacy" onBack={onGoBack} />

      <div className="flex-1 space-y-6 overflow-y-auto px-4 pb-safe pt-2" style={{ paddingBottom: 'calc(32px + var(--sab, 0px))' }}>
        {/* Account card */}
        <StaggerItem index={0}>
          <div className="flex items-center gap-3 rounded-card bg-navy p-4 text-white">
            <Avatar src={userProfile?.avatar} name={userProfile?.name} size={52} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold">{userProfile?.name}</p>
              <p className="truncate text-sm text-white/70">@{userProfile?.username}</p>
              {currentUser?.email && <p className="mt-0.5 truncate text-xs text-white/50">Signed in as {currentUser.email}</p>}
            </div>
          </div>
        </StaggerItem>

        {/* General */}
        <StaggerItem index={1}>
          <GroupLabel>General</GroupLabel>
          <div className="divide-y divide-divider overflow-hidden rounded-card bg-surface">
            <button type="button" onClick={onOpenQR} className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left">
              <RowIcon tone="accent">
                <QrCode />
              </RowIcon>
              <div className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">My profile QR</span>
                <span className="block truncate text-xs text-muted">View, share, download or scan</span>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-subtle" />
            </button>
            <div className="flex min-h-[64px] items-center gap-3 px-4 py-3">
              <RowIcon tone="success">
                <ShieldCheck />
              </RowIcon>
              <div className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">Security</span>
                <span className="block truncate text-xs font-medium text-success">Protected · security rules active</span>
              </div>
            </div>
          </div>
        </StaggerItem>

        {/* v3: Privacy */}
        <StaggerItem index={2} className="space-y-2">
          <GroupLabel>Privacy</GroupLabel>
          <ErrorBanner message={privacyError} onClose={() => setPrivacyError(null)} />
          <div className="divide-y divide-divider overflow-hidden rounded-card bg-surface">
            {isBusiness ? (
              <div className="flex items-start gap-3 px-4 py-3.5" data-testid="business-always-public">
                <RowIcon tone="accent">
                  <Briefcase />
                </RowIcon>
                <div className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-ink">Business account · always public</span>
                  <span className="block text-xs leading-relaxed text-muted">Accounts that run a community stay public so customers can find them.</span>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3 px-4 py-3.5">
                <RowIcon>
                  <Lock />
                </RowIcon>
                <div className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-ink">Private account</span>
                  <span className="block text-xs leading-relaxed text-muted">Only followers you approve can see your posts and communities.</span>
                </div>
                <Toggle
                  testId="toggle-private-account"
                  label="Private account"
                  checked={isPrivate}
                  disabled={savingPrivacy}
                  onChange={(v) => (v ? applyPrivacy(true) : setConfirmPublic(true))}
                />
              </div>
            )}
            <button
              type="button"
              onClick={onOpenFollowRequests}
              data-testid="open-follow-requests"
              className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left"
            >
              <RowIcon>
                <UserPlus />
              </RowIcon>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">Follow requests</span>
              {followRequestCount > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-bold text-white">
                  {followRequestCount > 9 ? '9+' : followRequestCount}
                </span>
              )}
              <ChevronRight className="h-5 w-5 shrink-0 text-subtle" />
            </button>
            <button type="button" onClick={onOpenBlocked} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left">
              <RowIcon tone="muted">
                <Ban />
              </RowIcon>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">Blocked accounts</span>
              <ChevronRight className="h-5 w-5 shrink-0 text-subtle" />
            </button>
          </div>
        </StaggerItem>

        <ConfirmDialog
          open={confirmPublic}
          title="Switch to public account?"
          message="Anyone will be able to see your posts and communities, and all pending follow requests will be approved automatically."
          confirmLabel="Switch to public"
          onCancel={() => setConfirmPublic(false)}
          onConfirm={() => {
            setConfirmPublic(false);
            applyPrivacy(false);
          }}
        />

        {/* Sign Out Button */}
        <StaggerItem index={3}>
          <Button variant="danger" size="lg" full onClick={handleSignOut} icon={<LogOut className="h-5 w-5" />}>
            Sign out of Bizmunity
          </Button>
          <p className="pt-6 text-center text-xs text-subtle">Bizmunity for Android · v3.5.0</p>
        </StaggerItem>
      </div>
    </div>
  );
};
