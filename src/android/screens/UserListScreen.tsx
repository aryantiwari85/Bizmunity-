import React, { useEffect, useState } from 'react';
import { Users, Lock, MoreHorizontal, Ban, UserMinus, ShieldOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { UserProfile } from '../../types/bizmunity';
import { getConnections, getProfilesByIds, removeFollower, blockUser, unblockUser, subscribeBlocked } from '../../firebase/socialService';
import { ErrorBanner, ConfirmDialog, OfflineBanner } from '../components/ui';
import { Avatar, Button, IconButton, EmptyState, RowSkeleton, ScreenHeader, StaggerItem, BottomSheet, plural } from '../ds';

export type UserListMode = 'followers' | 'following' | 'blocked';

/** Followers / Following (privacy-aware) and the Blocked accounts list. */
export const UserListScreen: React.FC<{
  uid: string;
  mode: UserListMode;
  onGoBack: () => void;
  onOpenProfile: (uid: string) => void;
}> = ({ uid, mode, onGoBack, onOpenProfile }) => {
  const { currentUser } = useAuth();
  const isMine = currentUser?.uid === uid;
  const [people, setPeople] = useState<UserProfile[] | null>(null);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<UserProfile | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'remove' | 'block' | 'unblock'; user: UserProfile } | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setPeople(null);
    setLocked(false);
    if (mode === 'blocked') {
      return subscribeBlocked(currentUser?.uid || '', async (ids) => {
        const list = await getProfilesByIds([...ids]);
        if (alive) setPeople(list);
      });
    }
    getConnections(uid, mode)
      .then((edges) => getProfilesByIds(edges.map((e) => (mode === 'followers' ? e.followerId : e.targetId))))
      .then((list) => alive && setPeople(list))
      .catch((e) => {
        if (!alive) return;
        if (e?.message === 'PRIVATE') setLocked(true);
        else setError(e?.message || 'Could not load the list.');
        setPeople([]);
      });
    return () => {
      alive = false;
    };
  }, [uid, mode, reload, currentUser]);

  const run = async () => {
    if (!confirm) return;
    const target = confirm.user.uid || confirm.user.id;
    setConfirm(null);
    try {
      if (confirm.kind === 'remove') await removeFollower(target);
      if (confirm.kind === 'block') await blockUser(target);
      if (confirm.kind === 'unblock') await unblockUser(target);
      setReload((n) => n + 1);
    } catch (e: any) {
      setError(e?.message || 'Action failed.');
    }
  };

  const title = mode === 'followers' ? 'Followers' : mode === 'following' ? 'Following' : 'Blocked accounts';

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink" data-testid={`user-list-${mode}`}>
      <ScreenHeader title={title} subtitle={people && people.length > 0 && !locked ? plural(people.length, mode === 'blocked' ? 'account' : 'person', mode === 'blocked' ? 'accounts' : 'people') : undefined} onBack={onGoBack} />
      <OfflineBanner />
      <div className="flex-1 overflow-y-auto pb-safe">
        <div className="px-4 empty:hidden">
          <ErrorBanner message={error} onClose={() => setError(null)} />
        </div>
        {people === null ? (
          <RowSkeleton />
        ) : locked ? (
          <EmptyState icon={<Lock />} title="This account is private" text="Follow this account to see their followers and who they follow." />
        ) : people.length === 0 ? (
          <EmptyState
            icon={mode === 'blocked' ? <ShieldOff /> : <Users />}
            title={mode === 'blocked' ? 'No blocked accounts' : `No ${title.toLowerCase()} yet`}
            text={mode === 'blocked' ? "Accounts you block won't be able to message or follow you." : undefined}
          />
        ) : (
          <div className="divide-y divide-divider px-4">
            {people.map((p, i) => (
              <StaggerItem key={p.uid || p.id} index={i}>
                <div className="flex items-center gap-3 py-3">
                  <button onClick={() => mode !== 'blocked' && onOpenProfile(p.uid || p.id)} className="press-soft flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left">
                    <Avatar src={p.avatar} name={p.name} size={48} />
                    <div className="min-w-0">
                      <p className="flex items-center gap-1 truncate text-[15px] font-semibold text-ink">
                        <span className="truncate">{p.name}</span> {p.isPrivate && <Lock className="h-3.5 w-3.5 shrink-0 text-subtle" />}
                      </p>
                      <p className="truncate text-[13px] text-muted">@{p.username}</p>
                    </div>
                  </button>
                  {mode === 'blocked' ? (
                    <Button variant="secondary" size="sm" onClick={() => setConfirm({ kind: 'unblock', user: p })} className="!h-10">
                      Unblock
                    </Button>
                  ) : isMine && p.uid !== currentUser?.uid ? (
                    <IconButton label="More" tone="surface" onClick={() => setMenuFor(p)} className="!bg-transparent text-muted">
                      <MoreHorizontal className="h-5 w-5" />
                    </IconButton>
                  ) : null}
                </div>
              </StaggerItem>
            ))}
          </div>
        )}
      </div>

      <BottomSheet open={!!menuFor} onClose={() => setMenuFor(null)} title={menuFor?.name}>
        {menuFor && (
          <div className="space-y-0.5 pb-2">
            {mode === 'followers' && (
              <button onClick={() => { setConfirm({ kind: 'remove', user: menuFor }); setMenuFor(null); }} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 text-[15px] font-medium text-ink hover:bg-surface">
                <UserMinus className="h-5 w-5" /> Remove follower
              </button>
            )}
            <button onClick={() => { setConfirm({ kind: 'block', user: menuFor }); setMenuFor(null); }} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 text-[15px] font-medium text-error hover:bg-[#fdecec]">
              <Ban className="h-5 w-5" /> Block
            </button>
          </div>
        )}
      </BottomSheet>

      <ConfirmDialog
        open={!!confirm}
        danger={confirm?.kind === 'block'}
        title={confirm?.kind === 'remove' ? 'Remove follower?' : confirm?.kind === 'block' ? `Block ${confirm?.user.name}?` : `Unblock ${confirm?.user.name}?`}
        message={
          confirm?.kind === 'remove'
            ? "They won't be told. They'll need to follow you again (and you'd approve it if you're private)."
            : confirm?.kind === 'block'
              ? "They won't be able to message you, follow you or open your profile. Existing follows between you are removed."
              : 'They will be able to find you and message you again.'
        }
        confirmLabel={confirm?.kind === 'remove' ? 'Remove' : confirm?.kind === 'block' ? 'Block' : 'Unblock'}
        onCancel={() => setConfirm(null)}
        onConfirm={run}
      />
    </div>
  );
};
