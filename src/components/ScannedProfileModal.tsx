import React, { useState, useEffect } from 'react';
import { X, UserPlus, UserCheck, MessageSquare, Users, Sparkles, ChevronRight } from 'lucide-react';
import { Lock, MoreVertical, Ban, Flag, UserMinus, Clock, Briefcase } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { Avatar, Button, IconButton, Skeleton, listItem, plural, toast, SPRING_SHEET, EASE } from '../android/ds';
import { UserProfile, Post, Community } from '../types/bizmunity';
import { useAuth } from '../context/AuthContext';
import {
  getUserProfile,
  getUserPosts,
  getUserCommunities,
} from '../firebase/firestoreService';
import {
  FollowState,
  subscribeFollowState,
  followUser,
  unfollowUser,
  isLockedFor,
  isBusinessAccount,
  blockUser,
  unblockUser,
  removeFollower,
  subscribeBlocked,
  presenceLabel,
} from '../firebase/socialService';
import { getOrCreateDirectChat, reportUser } from '../firebase/chatService';
import { ConfirmDialog } from '../android/components/ui';
import { PostMedia, postImagesOf } from '../android/components/PostMedia';
import { promptDialog } from '../android/ds/InputDialog';

interface ScannedProfileModalProps {
  userId: string;
  onClose: () => void;
  onOpenCommunity?: (communityId: string) => void;
  onOpenChat?: (chatId: string) => void;
  onOpenUserList?: (uid: string, mode: 'followers' | 'following') => void;
}

export const ScannedProfileModal: React.FC<ScannedProfileModalProps> = ({
  userId,
  onClose,
  onOpenCommunity,
  onOpenChat,
  onOpenUserList,
}) => {
  const { currentUser, userProfile: myProfile } = useAuth();
  const [followState, setFollowState] = useState<FollowState>('none');
  const [theyFollowMe, setTheyFollowMe] = useState(false);
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  const [unavailable, setUnavailable] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | 'block' | 'unblock' | 'remove' | 'unfollow'>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [chatLoading, setChatLoading] = useState(false);

  useEffect(() => subscribeFollowState(currentUser?.uid || '', userId, setFollowState), [currentUser, userId]);
  useEffect(() => subscribeFollowState(userId, currentUser?.uid || '', (s) => setTheyFollowMe(s === 'following')), [currentUser, userId]);
  useEffect(() => subscribeBlocked(currentUser?.uid || '', setBlockedIds), [currentUser]);
  const iBlocked = blockedIds.has(userId);
  const [targetProfile, setTargetProfile] = useState<UserProfile | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [loading, setLoading] = useState(true);
  const [followLoading, setFollowLoading] = useState(false);

  // Direct Message Modal
  const [showMsgBox, setShowMsgBox] = useState(false);
  const [msgText, setMsgText] = useState('');
  const [msgSending, setMsgSending] = useState(false);
  const [msgSentSuccess, setMsgSentSuccess] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const load = async () => {
      setLoading(true);
      setUnavailable(false);
      try {
        let profile: any = null;
        try {
          profile = await getUserProfile(userId);
        } catch {
          // The rules refuse the profile when this person blocked the viewer.
          if (isMounted) setUnavailable(true);
          return;
        }
        if (isMounted) setTargetProfile(profile);

        const [userPosts, userComms] = await Promise.all([
          getUserPosts(userId),
          getUserCommunities(userId),
        ]);
        if (isMounted) {
          setPosts(userPosts);
          setCommunities(userComms);
        }
      } catch (err) {
        console.error('Failed to load scanned user:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    load();
    return () => {
      isMounted = false;
    };
  }, [userId, followState]);

  const locked = isLockedFor(targetProfile, currentUser?.uid, followState);
  const isFollowing = followState === 'following';

  const handleToggleFollow = async () => {
    if (!currentUser || !targetProfile) return;
    if (followState === 'following') {
      setConfirm('unfollow');
      return;
    }
    setFollowLoading(true);
    try {
      if (followState === 'requested') await unfollowUser(targetProfile.uid || userId);
      else await followUser(targetProfile);
    } catch (err: any) {
      setNotice(err?.message || 'Could not update follow.');
    } finally {
      setFollowLoading(false);
    }
  };

  const openChat = async () => {
    if (!currentUser || !myProfile || !targetProfile) return;
    setChatLoading(true);
    try {
      const chatId = await getOrCreateDirectChat(myProfile, targetProfile);
      onOpenChat?.(chatId);
    } catch (err: any) {
      setNotice(err?.code === 'permission-denied' ? "You can't message this account." : err?.message || 'Could not open chat.');
    } finally {
      setChatLoading(false);
    }
  };

  const runConfirm = async () => {
    const kind = confirm;
    setConfirm(null);
    try {
      if (kind === 'block') {
        await blockUser(userId);
        setNotice('Blocked. They can no longer message, follow or view you.');
      } else if (kind === 'unblock') {
        await unblockUser(userId);
        setNotice('Unblocked.');
      } else if (kind === 'remove') {
        await removeFollower(userId);
        setNotice('Removed from your followers.');
      } else if (kind === 'unfollow') {
        await unfollowUser(userId);
      }
    } catch (err: any) {
      setNotice(err?.message || 'Action failed.');
    }
  };
  // Feedback (block / report / errors) shows as a toast; the notice text itself is unchanged.
  useEffect(() => {
    if (!notice) return;
    toast(notice, /could not|can't|failed/i.test(notice) ? 'error' : 'success');
    setNotice(null);
  }, [notice]);
  void showMsgBox; void setShowMsgBox; void msgText; void setMsgText; void msgSending; void setMsgSending; void msgSentSuccess; void setMsgSentSuccess;

  const isBiz = !!targetProfile && isBusinessAccount(targetProfile);
  const presence = targetProfile
    ? presenceLabel((targetProfile as any).lastSeenAt, (targetProfile as any).showActivityStatus !== false).label
    : '';
  const menuRow = 'press-soft flex min-h-[48px] w-full items-center gap-3 rounded-2xl px-3 text-left text-[15px] font-medium';

  return (
    <m.div
      className="fixed inset-0 z-50 flex select-none items-end justify-center bg-[#0b1b3f]/45"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Profile"
    >
      <m.div
        className="relative flex max-h-[92vh] w-full max-w-[520px] flex-col overflow-hidden rounded-t-[28px] bg-white shadow-float"
        style={{ paddingBottom: 'var(--sab, env(safe-area-inset-bottom))' }}
        initial={{ y: '100%' }}
        animate={{ y: 0, transition: SPRING_SHEET }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 justify-center pt-2.5">
          <span className="h-1.5 w-10 rounded-full bg-divider" />
        </div>
        {/* Header */}
        <div className="flex shrink-0 items-center gap-2 px-4 pb-1 pt-1">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold text-muted">{targetProfile ? `@${targetProfile.username}` : 'Profile'}</p>
          {currentUser && currentUser.uid !== userId && (
            <IconButton label="More" tone="surface" onClick={() => setMenuOpen((v) => !v)} data-testid="profile-menu" aria-expanded={menuOpen}>
              <MoreVertical className="h-5 w-5" />
            </IconButton>
          )}
          <IconButton label="Close" tone="surface" onClick={onClose}>
            <X className="h-5 w-5" />
          </IconButton>
        </div>

        <AnimatePresence>
          {menuOpen && (
            <m.div
              key="menu"
              initial={{ opacity: 0, scale: 0.95, y: -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.16, ease: EASE }}
              style={{ transformOrigin: 'top right' }}
              className="absolute right-4 top-[68px] z-20 w-56 rounded-card border border-divider bg-white p-1.5 shadow-float"
              role="menu"
            >
              {theyFollowMe && (
                <button type="button" role="menuitem" onClick={() => { setConfirm('remove'); setMenuOpen(false); }} className={`${menuRow} text-ink`}>
                  <UserMinus className="h-[18px] w-[18px] text-muted" /> Remove follower
                </button>
              )}
              <button type="button" role="menuitem" onClick={() => { setConfirm(iBlocked ? 'unblock' : 'block'); setMenuOpen(false); }} data-testid="menu-block" className={`${menuRow} text-error`}>
                <Ban className="h-[18px] w-[18px]" /> {iBlocked ? 'Unblock' : 'Block'}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={async () => {
                  setMenuOpen(false);
                  const reason = await promptDialog({
                    title: 'Report this account?',
                    description: 'Tell the Bizmunity team what is wrong. The person will not know who reported them.',
                    placeholder: 'Why are you reporting this account?',
                    confirmLabel: 'Report',
                    variant: 'danger',
                    multiline: true,
                    minLength: 3,
                    maxLength: 500,
                  });
                  if (reason) {
                    await reportUser('user', userId, reason).catch(() => {});
                    setNotice('Thanks — the report was sent to the Bizmunity team.');
                  }
                }}
                className={`${menuRow} text-ink`}
              >
                <Flag className="h-[18px] w-[18px] text-muted" /> Report
              </button>
            </m.div>
          )}
        </AnimatePresence>

        {unavailable ? (
          <div className="flex flex-col items-center px-8 pb-12 pt-8 text-center" data-testid="profile-unavailable">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-surface text-muted">
              <Lock className="h-6 w-6" />
            </div>
            <p className="text-base font-semibold text-ink">This profile isn't available.</p>
          </div>
        ) : loading ? (
          <div className="space-y-4 px-5 pb-8 pt-4" aria-busy="true" aria-label="Loading user profile">
            <div className="flex flex-col items-center gap-3">
              <Skeleton className="h-24 w-24 rounded-full" />
              <Skeleton className="h-5 w-40 rounded-full" />
              <Skeleton className="h-4 w-24 rounded-full" />
            </div>
            <Skeleton className="h-16 rounded-card" />
            <div className="flex gap-2">
              <Skeleton className="h-11 flex-1 rounded-full" />
              <Skeleton className="h-11 flex-1 rounded-full" />
            </div>
          </div>
        ) : !targetProfile ? (
          <div className="px-8 pb-12 pt-8 text-center text-sm text-muted">User profile not found. The user may not have finished setup.</div>
        ) : (
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-6 pt-2">
            {/* Identity */}
            <m.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }} className="flex flex-col items-center text-center">
              <Avatar src={targetProfile.avatar || '/brand/icon-192.png'} name={targetProfile.name} size={96} ring="unseen" />
              <h3 className="mt-3 flex max-w-full items-center gap-1.5 text-title font-bold text-ink">
                <span className="truncate">{targetProfile.name}</span>
                {targetProfile.isPrivate && !isBiz && <Lock className="h-4 w-4 shrink-0 text-muted" aria-label="Private account" />}
              </h3>
              <div className="mt-0.5 flex max-w-full items-center gap-2">
                <p className="truncate text-sm font-semibold text-navy">@{targetProfile.username}</p>
                {isBiz && (
                  <span className="flex shrink-0 items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                    <Briefcase className="h-3 w-3" /> Business
                  </span>
                )}
              </div>
              {presence && <p className="mt-1 text-xs text-muted">{presence}</p>}
            </m.div>

            {/* Stats */}
            <div className="grid grid-cols-3 divide-x divide-divider rounded-card bg-surface py-3 text-center">
              <div>
                <p className="text-lg font-bold text-ink">{locked ? '–' : posts.length}</p>
                <p className="text-xs text-muted">Posts</p>
              </div>
              <button type="button" onClick={() => !locked && onOpenUserList?.(userId, 'followers')} className="min-h-11">
                <p className="text-lg font-bold text-ink">{(targetProfile.followersCount || 0).toLocaleString('en-IN')}</p>
                <p className="text-xs text-muted">Followers</p>
              </button>
              <button type="button" onClick={() => !locked && onOpenUserList?.(userId, 'following')} className="min-h-11">
                <p className="text-lg font-bold text-ink">{(targetProfile.followingCount || 0).toLocaleString('en-IN')}</p>
                <p className="text-xs text-muted">Following</p>
              </button>
            </div>

            {targetProfile.bio && <p className="whitespace-pre-line text-center text-sm leading-relaxed text-ink">{targetProfile.bio}</p>}

            {/* Follow & Message */}
            {currentUser?.uid !== targetProfile.uid && (
              <div className="flex gap-2">
                {iBlocked ? (
                  <Button variant="secondary" className="flex-1" onClick={() => setConfirm('unblock')}>
                    Unblock
                  </Button>
                ) : (
                  <Button
                    variant={followState !== 'none' ? 'secondary' : 'primary'}
                    className="flex-1"
                    onClick={() => {
                      void handleToggleFollow();
                    }}
                    loading={followLoading}
                    disabled={followLoading}
                    haptics
                    data-testid="follow-button"
                    icon={
                      isFollowing ? <UserCheck className="h-4 w-4 text-success" /> : followState === 'requested' ? <Clock className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />
                    }
                  >
                    {isFollowing ? 'Following' : followState === 'requested' ? 'Requested' : theyFollowMe ? 'Follow back' : 'Follow'}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  className="flex-1"
                  onClick={() => {
                    void openChat();
                  }}
                  loading={chatLoading}
                  disabled={chatLoading || iBlocked}
                  data-testid="message-button"
                  icon={<MessageSquare className="h-4 w-4" />}
                >
                  Message
                </Button>
              </div>
            )}

            {/* Private account lock (content also refused by the security rules) */}
            {locked && (
              <div data-testid="private-lock" className="flex flex-col items-center rounded-card bg-surface px-6 py-8 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full border-2 border-navy text-navy">
                  <Lock className="h-6 w-6" />
                </div>
                <p className="text-base font-semibold text-ink">This account is private</p>
                <p className="mt-1 max-w-[240px] text-sm text-muted">
                  {followState === 'requested' ? 'Your follow request is waiting for approval.' : 'Follow this account to see their posts and communities.'}
                </p>
              </div>
            )}

            {!locked && (
              <>
                {/* Communities */}
                <section>
                  <h4 className="mb-2 flex items-center gap-2 text-base font-bold text-ink">
                    <Users className="h-4 w-4 text-accent" /> Communities <span className="font-normal text-muted">{communities.length}</span>
                  </h4>
                  {communities.length === 0 ? (
                    <p className="text-sm text-muted">No public circles yet.</p>
                  ) : (
                    <div className="divide-y divide-divider">
                      {communities.map((c, idx) => (
                        <m.button
                          type="button"
                          key={c.id}
                          variants={listItem}
                          initial="hidden"
                          animate="show"
                          custom={idx}
                          onClick={() => onOpenCommunity?.(c.id)}
                          className="press-soft flex min-h-[60px] w-full items-center gap-3 py-2 text-left"
                        >
                          <Avatar src={c.logoUrl} name={c.name} size={44} rounded="tile" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-ink">{c.name}</p>
                            <p className="truncate text-xs text-muted">
                              @{c.handle} · {plural(c.memberCount || 0, 'member')}
                            </p>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-subtle" />
                        </m.button>
                      ))}
                    </div>
                  )}
                </section>

                {/* Posts */}
                <section>
                  <h4 className="mb-2 flex items-center gap-2 text-base font-bold text-ink">
                    <Sparkles className="h-4 w-4 text-accent" /> Recent posts <span className="font-normal text-muted">{posts.length}</span>
                  </h4>
                  {posts.length === 0 ? (
                    <p className="text-sm text-muted">No posts shared yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {posts.slice(0, 5).map((p, idx) => (
                        <m.div key={p.id} variants={listItem} initial="hidden" animate="show" custom={idx} className="rounded-card bg-surface p-3.5">
                          {p.content && <p className="line-clamp-3 text-sm text-ink">{p.content}</p>}
                          {postImagesOf(p).length > 0 && (
                            <div className="mt-2 overflow-hidden rounded-2xl">
                              <PostMedia post={p} compact />
                            </div>
                          )}
                          <span className="mt-1.5 block text-xs text-subtle">{new Date(p.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                        </m.div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </m.div>
      <ConfirmDialog
        open={!!confirm}
        danger={confirm === 'block'}
        title={
          confirm === 'block' ? `Block ${targetProfile?.name || 'this account'}?` : confirm === 'unblock' ? 'Unblock?' : confirm === 'remove' ? 'Remove follower?' : 'Unfollow?'
        }
        message={
          confirm === 'block'
            ? "They won't be able to message you, follow you or open your profile. Follows between you are removed."
            : confirm === 'unblock'
              ? 'They will be able to find you and message you again.'
              : confirm === 'remove'
                ? "They won't be notified."
                : targetProfile?.isPrivate
                  ? "This account is private — you'd need to request again to see their posts."
                  : 'You can follow again anytime.'
        }
        confirmLabel={confirm === 'block' ? 'Block' : confirm === 'unblock' ? 'Unblock' : confirm === 'remove' ? 'Remove' : 'Unfollow'}
        onCancel={() => setConfirm(null)}
        onConfirm={runConfirm}
      />
    </m.div>
  );
};
