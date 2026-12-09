import React, { useEffect, useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { FollowEdge, UserProfile } from '../../types/bizmunity';
import { subscribeFollowRequests, acceptFollowRequest, removeFollower, getProfilesByIds } from '../../firebase/socialService';
import { ErrorBanner, OfflineBanner } from '../components/ui';
import { Avatar, Button, IconButton, EmptyState, RowSkeleton, ScreenHeader, StaggerItem, plural } from '../ds';

export const FollowRequestsScreen: React.FC<{ onGoBack: () => void; onOpenProfile: (uid: string) => void }> = ({ onGoBack, onOpenProfile }) => {
  const { currentUser } = useAuth();
  const [requests, setRequests] = useState<FollowEdge[] | null>(null);
  const [profiles, setProfiles] = useState<Record<string, UserProfile>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => subscribeFollowRequests(currentUser?.uid || '', setRequests), [currentUser]);
  useEffect(() => {
    const missing = (requests || []).map((r) => r.followerId).filter((id) => !profiles[id]);
    if (missing.length === 0) return;
    getProfilesByIds(missing).then((list) => setProfiles((p) => ({ ...p, ...Object.fromEntries(list.map((u) => [u.uid || u.id, u])) })));
  }, [requests]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (uid: string, accept: boolean) => {
    setBusy(uid);
    setError(null);
    try {
      if (accept) await acceptFollowRequest(uid);
      else await removeFollower(uid);
    } catch (e: any) {
      setError(e?.message || 'Something went wrong.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink" data-testid="follow-requests-screen">
      <ScreenHeader title="Follow requests" subtitle={requests && requests.length > 0 ? plural(requests.length, 'request') : undefined} onBack={onGoBack} />
      <OfflineBanner />
      <div className="flex-1 overflow-y-auto pb-safe">
        <div className="px-4 empty:hidden">
          <ErrorBanner message={error} onClose={() => setError(null)} />
        </div>
        {requests === null ? (
          <RowSkeleton />
        ) : requests.length === 0 ? (
          <EmptyState icon={<UserPlus />} title="No follow requests" text="When someone asks to follow your private account, you'll see it here." />
        ) : (
          <div className="divide-y divide-divider px-4">
            {requests.map((r, i) => {
              const p = profiles[r.followerId];
              return (
                <StaggerItem key={r.id} index={i}>
                  <div data-testid="follow-request-row" className="flex items-center gap-3 py-3">
                    <button onClick={() => onOpenProfile(r.followerId)} className="press-soft flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left">
                      <Avatar src={p?.avatar} name={p?.name} size={48} />
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-semibold text-ink">{p?.name || 'Loading…'}</p>
                        <p className="truncate text-[13px] text-muted">@{p?.username || ''}</p>
                      </div>
                    </button>
                    <Button
                      size="sm"
                      onClick={() => act(r.followerId, true)}
                      loading={busy === r.followerId}
                      disabled={!!busy && busy !== r.followerId}
                      data-testid="accept-follow"
                      className="!h-10"
                    >
                      Accept
                    </Button>
                    <IconButton
                      label="Decline"
                      tone="surface"
                      onClick={() => act(r.followerId, false)}
                      disabled={busy === r.followerId}
                      data-testid="decline-follow"
                      className="disabled:opacity-50"
                    >
                      <X className="h-5 w-5" />
                    </IconButton>
                  </div>
                </StaggerItem>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
