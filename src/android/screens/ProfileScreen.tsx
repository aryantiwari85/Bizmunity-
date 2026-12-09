import React, { useState } from 'react';
import { m } from 'motion/react';
import { Settings, Pencil, CalendarDays, Flame, QrCode, ChevronRight, Lock, ImageIcon, Bookmark, Users, Gift, Heart, MessageCircle } from 'lucide-react';
import { Post, Community, RewardHistory, Membership } from '../../types/bizmunity';
import { postImagesOf, MultiImageIcon, GridTile } from '../components/PostMedia';
import { MedalBadge } from '../components/ui';
import { useAuth } from '../../context/AuthContext';
import { BizmunityLogo } from '../../components/BizmunityLogo';
import { Avatar, Button, IconButton, Tabs, EmptyState, CountUp, StaggerItem, VerifiedTick } from '../ds';

interface ProfileScreenProps {
  userPosts: Post[];
  savedPosts: Post[];
  communities: Community[];
  joinedCommunityIds: string[];
  rewardHistory: RewardHistory[];
  onOpenEditProfile: () => void;
  onOpenSettings: () => void;
  onOpenQR?: () => void;
  onCommunityClick: (communityId: string) => void;
  onOpenAuth: () => void;
  memberships?: Membership[];
  followRequestCount?: number;
  onOpenUserList?: (mode: 'followers' | 'following') => void;
  /** v3.4.0: tap a grid tile -> full-screen viewer over this list */
  onOpenPost?: (post: Post, tab: 'posts' | 'saved', list: Post[], rect?: DOMRect) => void;
}

type ProfileTab = 'posts' | 'saved' | 'communities' | 'vouchers';

/** 3-column photo grid like the mockup; text-only posts get a soft text tile. */
const PostGrid: React.FC<{ posts: Post[]; onOpen?: (p: Post, rect?: DOMRect) => void }> = ({ posts, onOpen }) => (
  <div className="grid grid-cols-3 gap-[3px]" data-testid="profile-post-grid">
    {posts.map((p, i) => {
      const imgs = postImagesOf(p);
      return (
        <StaggerItem
          key={p.id}
          index={i}
          className={`relative aspect-[4/5] overflow-hidden rounded-[6px] bg-surface ${onOpen ? 'cursor-pointer press-soft' : ''}`}
          role={onOpen ? 'button' : undefined}
          aria-label={onOpen ? `Open post ${i + 1}` : undefined}
          data-testid="profile-post-tile"
          onClick={onOpen ? (e: React.MouseEvent<HTMLDivElement>) => onOpen(p, e.currentTarget.getBoundingClientRect()) : undefined}
        >
          {imgs.length > 0 ? (
            <>
              <GridTile post={p} alt={p.content?.slice(0, 60) || 'Post'} />
              <MultiImageIcon count={imgs.length} />
            </>
          ) : (
            <div className="flex h-full w-full flex-col justify-between p-2.5">
              <p className="line-clamp-4 text-[11px] font-medium leading-snug text-ink">{p.content}</p>
              <span className="flex items-center gap-2 text-[10px] text-muted">
                <span className="flex items-center gap-0.5"><Heart className="h-3 w-3" />{p.likesCount || 0}</span>
                <span className="flex items-center gap-0.5"><MessageCircle className="h-3 w-3" />{p.commentsCount || 0}</span>
              </span>
            </div>
          )}
        </StaggerItem>
      );
    })}
  </div>
);

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  userPosts,
  savedPosts,
  communities,
  joinedCommunityIds,
  rewardHistory,
  onOpenEditProfile,
  onOpenSettings,
  onOpenQR,
  onCommunityClick,
  onOpenAuth,
  memberships = [],
  followRequestCount = 0,
  onOpenUserList,
  onOpenPost,
}) => {
  const { currentUser, userProfile } = useAuth();
  // v3: points live per community; the pre-v3 total is kept as "legacy" points
  const activeMemberships = memberships.filter((m) => m.status === 'active' || m.status === 'suspended');
  const legacyPoints = (userProfile as any)?.legacyPoints ?? userProfile?.loyaltyPoints ?? 0;
  const totalPoints = activeMemberships.reduce((sum, m) => sum + (m.points || 0), 0) + legacyPoints;
  const bestStreak = Math.max(0, ...activeMemberships.map((m) => m.currentStreak || 0));
  const medalByCommunity = new Map(activeMemberships.map((m) => [m.communityId, m.medal]));
  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');

  if (!currentUser) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-white p-8 pb-nav text-center">
        <BizmunityLogo size="lg" className="mb-5" />
        <h2 className="text-title font-bold text-ink">Your profile & rewards</h2>
        <p className="mb-6 mt-1 max-w-xs text-sm text-muted">Sign in to see your followers, claim your @username, manage circles and track your perks.</p>
        <Button arrow onClick={onOpenAuth} className="w-full max-w-xs">Sign in / Register</Button>
      </div>
    );
  }

  const myJoinedCommunities = communities.filter((c) => joinedCommunityIds.includes(c.id));
  const name = userProfile?.name || currentUser.displayName || 'Bizmunity Member';
  const username = userProfile?.username || 'member';
  const joined = new Date(userProfile?.createdAt || Date.now()).toLocaleDateString([], { month: 'short', year: 'numeric' });
  const streak = bestStreak || userProfile?.streakDays || 0;

  const stats: { label: string; node: React.ReactNode; onClick?: () => void; testid?: string; dot?: boolean }[] = [
    { label: 'Followers', node: <CountUp value={userProfile?.followersCount || 0} />, onClick: () => onOpenUserList?.('followers'), testid: 'profile-followers', dot: followRequestCount > 0 },
    { label: 'Following', node: <CountUp value={userProfile?.followingCount || 0} />, onClick: () => onOpenUserList?.('following') },
    { label: 'Points', node: <CountUp value={totalPoints} className="text-accent" /> },
    { label: 'Day Streak', node: <span className="inline-flex items-center gap-0.5"><Flame className="h-4 w-4 fill-accent text-accent" /><CountUp value={streak} /></span> },
  ];

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white" data-testid="profile-screen">
      <header className="flex h-14 shrink-0 items-center justify-between px-4">
        {onOpenQR ? (
          <IconButton label="My QR code" onClick={onOpenQR}><QrCode className="h-5 w-5" /></IconButton>
        ) : (
          <span className="w-11" />
        )}
        <span className="flex min-w-0 items-center gap-1 truncate text-base font-bold text-ink">
          @{username}
          {userProfile?.isPrivate && <Lock className="h-3.5 w-3.5 text-muted" aria-label="Private account" />}
        </span>
        <IconButton label="Settings" onClick={onOpenSettings}><Settings className="h-5 w-5" /></IconButton>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain pb-nav">
        <m.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="px-5 pt-2">
          <div className="flex items-center gap-4">
            <Avatar src={userProfile?.avatar} name={name} size={84} ring="unseen" />
            <div className="min-w-0 flex-1">
              <h2 className="flex items-center gap-1 truncate text-title font-bold text-ink">
                <span className="truncate">{name}</span>
                {(userProfile as any)?.verified && <VerifiedTick />}
              </h2>
              <p className="truncate text-sm text-muted">@{username}</p>
              {userProfile?.accountType === 'business' && <p className="mt-0.5 text-xs font-semibold text-ink">Business on Bizmunity</p>}
              <p className="mt-1 flex items-center gap-1 text-xs text-subtle"><CalendarDays className="h-3.5 w-3.5" />Joined {joined}</p>
            </div>
            <IconButton label="Edit Profile" onClick={onOpenEditProfile}><Pencil className="h-[18px] w-[18px]" /></IconButton>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-ink">{userProfile?.bio || 'Building connections and growing communities on Bizmunity.'}</p>

          <div className="mt-5 grid grid-cols-4 divide-x divide-divider rounded-card bg-surface py-3">
            {stats.map((s) => {
              const inner = (
                <>
                  <span className="block text-lg font-bold leading-tight text-ink">{s.node}</span>
                  <span className="block whitespace-nowrap text-[11px] font-medium text-muted">{s.label}</span>
                  {s.dot && <span className="absolute right-2 top-0 h-2 w-2 rounded-full bg-accent" aria-label="New follow requests" />}
                </>
              );
              return s.onClick ? (
                <button key={s.label} type="button" onClick={s.onClick} data-testid={s.testid} className="relative px-1 text-center">{inner}</button>
              ) : (
                <div key={s.label} className="relative px-1 text-center">{inner}</div>
              );
            })}
          </div>

          {onOpenQR && (
            <button type="button" onClick={onOpenQR} className="press-soft mt-3 flex h-12 w-full items-center gap-3 rounded-full border border-divider px-4 text-left" data-testid="profile-show-qr">
              <QrCode className="h-5 w-5 text-accent" />
              <span className="flex-1 text-sm font-semibold text-ink">Show my QR</span>
              <span className="text-xs text-muted">Scan to follow or connect</span>
              <ChevronRight className="h-4 w-4 text-subtle" />
            </button>
          )}
        </m.section>

        <div className="sticky top-0 z-10 mt-4 bg-white">
          <Tabs
            id="profile"
            value={activeTab}
            onChange={setActiveTab}
            tabs={[
              { value: 'posts', label: `Posts ${userPosts.length}` },
              { value: 'saved', label: `Saved ${savedPosts.length}` },
              { value: 'communities', label: `Circles ${myJoinedCommunities.length}` },
              { value: 'vouchers', label: `Perks ${rewardHistory.length}` },
            ]}
          />
        </div>

        <m.div key={activeTab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="p-[3px]">
          {activeTab === 'posts' &&
            (userPosts.length === 0 ? (
              <EmptyState icon={<ImageIcon />} title="No posts yet" text="Share your first business update." />
            ) : (
              <PostGrid posts={userPosts} onOpen={onOpenPost ? (p, r) => onOpenPost(p, 'posts', userPosts, r) : undefined} />
            ))}

          {activeTab === 'saved' &&
            (savedPosts.length === 0 ? (
              <EmptyState icon={<Bookmark />} title="Nothing saved yet" text="Tap the bookmark on any post to keep it here." />
            ) : (
              <PostGrid posts={savedPosts} onOpen={onOpenPost ? (p, r) => onOpenPost(p, 'saved', savedPosts, r) : undefined} />
            ))}

          {activeTab === 'communities' && (
            <div className="space-y-2 p-3">
              {myJoinedCommunities.length === 0 ? (
                <EmptyState icon={<Users />} title="No circles yet" text="Join a community from Explore to see it here." />
              ) : (
                myJoinedCommunities.map((c, i) => (
                  <StaggerItem key={c.id} index={i}>
                    <button type="button" onClick={() => onCommunityClick(c.id)} className="press-soft flex w-full items-center gap-3 rounded-card bg-surface p-3 text-left">
                      <Avatar src={c.logoUrl} name={c.name} size={44} rounded="tile" />
                      <div className="min-w-0 flex-1">
                        <h4 className="flex items-center gap-1 text-sm font-semibold text-ink">
                          <span className="truncate">{c.name}</span>
                          {c.verified && <VerifiedTick size={14} />}
                          {c.type === 'private' && <Lock className="h-3 w-3 shrink-0 text-muted" />}
                        </h4>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <span className="truncate text-xs text-muted">@{c.handle}</span>
                          <MedalBadge medal={medalByCommunity.get(c.id)} small />
                        </div>
                      </div>
                      <ChevronRight className="h-5 w-5 shrink-0 text-subtle" />
                    </button>
                  </StaggerItem>
                ))
              )}
            </div>
          )}

          {activeTab === 'vouchers' && (
            <div className="space-y-2 p-3">
              {rewardHistory.length === 0 ? (
                <EmptyState icon={<Gift />} title="No perks redeemed yet" text="Earn points in your circles and redeem perks from Rewards." />
              ) : (
                rewardHistory.map((h, i) => (
                  <StaggerItem key={h.id} index={i} className="flex items-center gap-3 rounded-card bg-surface p-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"><Gift className="h-5 w-5" /></span>
                    <div className="min-w-0 flex-1">
                      <h4 className="truncate text-sm font-semibold text-ink">{h.rewardTitle}</h4>
                      <p className="text-xs text-muted">{new Date(h.redeemedAt).toLocaleDateString()}</p>
                    </div>
                    <span className="rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold text-success">Active</span>
                  </StaggerItem>
                ))
              )}
            </div>
          )}
        </m.div>
      </div>
    </div>
  );
};
