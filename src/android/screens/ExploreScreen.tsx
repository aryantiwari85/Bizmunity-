import React, { useMemo, useState } from 'react';
import { m } from 'motion/react';
import { Search, X, SlidersHorizontal, Users, FileText, Lock, Compass, Check, ArrowRight } from 'lucide-react';
import { Community, Post, UserProfile } from '../../types/bizmunity';
import { matchesQuery } from '../../utils/bizmunityLogic';
import { useAuth } from '../../context/AuthContext';
import { joinCommunityCall } from '../../firebase/communityService';
import { followUser, unfollowUser } from '../../firebase/socialService';
import { postImagesOf, MultiImageIcon, GridTile } from '../components/PostMedia';
import { Chip, ChipRail } from '../ds/Chip';
import { Avatar } from '../ds/Avatar';
import { EmptyState } from '../ds/Card';
import { BottomSheet } from '../ds/BottomSheet';
import { SectionTitle, VerifiedTick, plural } from '../ds/Bits';
import { toast } from '../ds/Toast';
import { haptic } from '../ds/haptics';
import { listItem } from '../ds/motion';

interface ExploreScreenProps {
  communities: Community[];
  posts: Post[];
  creators?: UserProfile[];
  onCommunityClick: (communityId: string) => void;
  onPostClick: (post: Post) => void;
  onCreatorClick?: (userId: string) => void;
  onOpenAuth: () => void;
  /** v3.2: "See all" communities (the full Communities list, incl. create community) */
  onOpenCommunities?: () => void;
  joinedCommunityIds?: string[];
  followingIds?: Set<string>;
}

const FALLBACK_TOPICS = ['#Food', '#Fitness', '#Coffee', '#Offers', '#Events', '#LocalBusiness', '#Startups'];
type Filter = 'all' | 'communities' | 'posts' | 'creators';

export const ExploreScreen: React.FC<ExploreScreenProps> = ({
  communities,
  posts,
  creators = [],
  onCommunityClick,
  onPostClick,
  onCreatorClick,
  onOpenAuth,
  onOpenCommunities,
  joinedCommunityIds = [],
  followingIds,
}) => {
  const { currentUser } = useAuth();
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<Filter>('all');
  const [sheet, setSheet] = useState(false);
  const [sort, setSort] = useState<'popular' | 'newest'>('popular');

  const matchedCommunities = useMemo(() => {
    const list = !search.trim() ? communities : communities.filter((c) => matchesQuery(search, c.name, c.handle, c.description, c.category, c.location));
    return [...list].sort((a, b) => (sort === 'newest' ? new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime() : (b.memberCount || 0) - (a.memberCount || 0)));
  }, [communities, search, sort]);

  const matchedPosts = useMemo(() => {
    const list = !search.trim() ? posts : posts.filter((p) => matchesQuery(search, p.content, p.authorName, p.authorUsername, p.communityName, p.type));
    return list.filter((p) => postImagesOf(p).length > 0);
  }, [posts, search]);

  const matchedCreators = useMemo(() => {
    const list = !search.trim() ? creators.slice(0, 12) : creators.filter((c) => matchesQuery(search, c.name, c.username, c.bio, c.badge, c.location));
    return list.filter((c) => (c.uid || c.id) !== currentUser?.uid);
  }, [creators, search, currentUser?.uid]);

  // trending topics = the hashtags people actually use, most used first
  const topics = useMemo(() => {
    const count = new Map<string, number>();
    posts.forEach((p) => (p.content.match(/#[\p{L}\p{N}_]+/gu) || []).forEach((t) => count.set(t, (count.get(t) || 0) + 1)));
    const real = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
    return (real.length >= 4 ? real : [...real, ...FALLBACK_TOPICS.filter((t) => !real.includes(t))]).slice(0, 10);
  }, [posts]);

  const show = (f: Filter) => activeFilter === 'all' || activeFilter === f;

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white" data-testid="explore-screen">
      <header className="shrink-0 space-y-3 bg-white px-4 pb-3 pt-3">
        <h1 className="text-display font-bold tracking-tight text-ink">Explore</h1>
        <div className="flex items-center gap-2">
          <div className="ds-field relative flex h-12 flex-1 items-center gap-2.5 rounded-full bg-surface px-4">
            <Search className="h-5 w-5 shrink-0 text-subtle" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search businesses, posts, people…"
              aria-label="Search"
              className="min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-subtle focus:outline-none"
            />
            {search && (
              <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="-mr-2 flex h-9 w-9 items-center justify-center rounded-full text-subtle">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <button type="button" onClick={() => setSheet(true)} aria-label="Filters" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface text-ink">
            <SlidersHorizontal className="h-5 w-5" />
          </button>
        </div>
        <ChipRail>
          {(['all', 'communities', 'posts', 'creators'] as Filter[]).map((f) => (
            <Chip key={f} active={activeFilter === f} onClick={() => setActiveFilter(f)} className={activeFilter === f ? '!bg-navy' : ''}>
              {f === 'all' ? 'All' : f[0].toUpperCase() + f.slice(1)}
            </Chip>
          ))}
        </ChipRail>
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain pb-nav pt-1">
        {activeFilter === 'all' && !search && (
          <section>
            <SectionTitle title="Trending topics" />
            <ChipRail className="mt-2.5 px-4">
              {topics.map((t) => (
                <Chip key={t} tone="outline" onClick={() => setSearch(t.replace('#', ''))}>
                  {t}
                </Chip>
              ))}
            </ChipRail>
          </section>
        )}

        {show('communities') && (
          <section>
            <SectionTitle title={search ? 'Communities' : 'Popular communities'} action={onOpenCommunities ? 'See all' : undefined} onAction={onOpenCommunities} />
            <div className="mt-2 space-y-2.5 px-4">
              {matchedCommunities.length === 0 ? (
                <p className="py-3 text-sm text-muted">No communities match “{search}”.</p>
              ) : (
                matchedCommunities.slice(0, activeFilter === 'communities' ? 50 : 3).map((c, i) => (
                  <CommunityRow
                    key={c.id}
                    c={c}
                    index={i}
                    joined={joinedCommunityIds.includes(c.id) || c.ownerId === currentUser?.uid}
                    signedIn={!!currentUser}
                    onOpen={() => onCommunityClick(c.id)}
                    onAuth={onOpenAuth}
                  />
                ))
              )}
            </div>
          </section>
        )}

        {show('creators') && matchedCreators.length > 0 && (
          <section>
            <SectionTitle title="Top creators" />
            <div className="no-scrollbar mt-2.5 flex gap-3 overflow-x-auto px-4 pb-1">
              {matchedCreators.map((cr, i) => (
                <CreatorCard
                  key={cr.uid || cr.id}
                  creator={cr}
                  index={i}
                  following={!!followingIds?.has(cr.uid || cr.id)}
                  signedIn={!!currentUser}
                  onOpen={() => onCreatorClick?.(cr.uid || cr.id)}
                  onAuth={onOpenAuth}
                />
              ))}
              <span className="w-1 shrink-0" />
            </div>
          </section>
        )}

        {show('posts') && (
          <section>
            <SectionTitle title={search ? 'Posts' : 'Popular posts'} />
            {matchedPosts.length === 0 ? (
              <EmptyState icon={<FileText />} title="No posts found" text={search ? 'Try another word or hashtag.' : 'Posts with photos will show up here.'} className="py-8" />
            ) : (
              <div className="mt-2.5 grid grid-cols-3 gap-1 px-4">
                {matchedPosts.slice(0, 30).map((p, i) => {
                  const imgs = postImagesOf(p);
                  return (
                    <m.button
                      key={p.id}
                      type="button"
                      variants={listItem}
                      initial="hidden"
                      animate="show"
                      custom={i}
                      onClick={() => onPostClick(p)}
                      aria-label={`Open post by ${p.communityName || p.authorName}`}
                      className={`relative aspect-[4/5] overflow-hidden bg-surface-2 ${i === 0 ? 'rounded-tl-2xl' : ''} ${i === 2 ? 'rounded-tr-2xl' : ''}`}
                    >
                      <GridTile post={p} />
                      <MultiImageIcon count={imgs.length} />
                    </m.button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {search && matchedCommunities.length === 0 && matchedPosts.length === 0 && matchedCreators.length === 0 && (
          <EmptyState icon={<Compass />} title="Nothing found" text={`We couldn't find anything for “${search}”.`} />
        )}
      </div>

      <BottomSheet open={sheet} onClose={() => setSheet(false)} title="Filters" maxHeight="60%">
        <div className="space-y-5 px-5 pb-6 pt-2">
          <div>
            <p className="mb-2 text-sm font-semibold text-ink">Show</p>
            <div className="flex flex-wrap gap-2">
              {(['all', 'communities', 'posts', 'creators'] as Filter[]).map((f) => (
                <Chip key={f} tone="soft" active={activeFilter === f} onClick={() => setActiveFilter(f)}>
                  {f === 'all' ? 'Everything' : f[0].toUpperCase() + f.slice(1)}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-semibold text-ink">Sort communities</p>
            <div className="flex gap-2">
              <Chip tone="soft" active={sort === 'popular'} onClick={() => setSort('popular')}>
                Most members
              </Chip>
              <Chip tone="soft" active={sort === 'newest'} onClick={() => setSort('newest')}>
                Newest
              </Chip>
            </div>
          </div>
          <button type="button" onClick={() => setSheet(false)} className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-navy text-sm font-semibold text-white">
            Show results <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </BottomSheet>
    </div>
  );
};

/** Popular community row with an optimistic Join → Joined morph (private ones open the page). */
const CommunityRow: React.FC<{ c: Community; index: number; joined: boolean; signedIn: boolean; onOpen: () => void; onAuth: () => void }> = ({ c, index, joined, signedIn, onOpen, onAuth }) => {
  const [local, setLocal] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const isJoined = local ?? joined;
  const isPrivate = c.type === 'private';
  const join = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!signedIn) return onAuth();
    if (isJoined || isPrivate) return onOpen();
    haptic();
    setLocal(true); // optimistic
    setBusy(true);
    try {
      await joinCommunityCall({ communityId: c.id });
      toast(`Joined ${c.name}`, 'success');
    } catch (err: any) {
      setLocal(null); // roll back
      toast(err?.message || 'Could not join. Try again.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <m.div variants={listItem} initial="hidden" animate="show" custom={index} onClick={onOpen} role="button" tabIndex={0} className="press-soft flex cursor-pointer items-center gap-3 rounded-card bg-surface p-3">
      <span className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-navy">
        {c.logoUrl ? <img src={c.logoUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="flex h-full w-full items-center justify-center text-xl font-bold text-white">{c.name.charAt(0)}</span>}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1 text-[15px] font-semibold text-ink">
          <span className="truncate">{c.name}</span>
          {c.verified && <VerifiedTick size={15} />}
          {isPrivate && <Lock className="h-3.5 w-3.5 shrink-0 text-muted" aria-label="Private" />}
        </p>
        <p className="truncate text-xs text-muted">{c.category}</p>
        <p className="truncate text-xs text-muted">
          {plural(c.memberCount || 1, 'member')} · {plural(c.postsCount || 0, 'post')}
        </p>
      </div>
      <button
        type="button"
        onClick={join}
        disabled={busy}
        aria-pressed={isJoined}
        className={`relative h-9 shrink-0 overflow-hidden rounded-full px-3.5 text-[13px] font-semibold transition-colors duration-200 ${isJoined ? 'bg-white text-ink border border-divider' : 'bg-navy text-white'}`}
      >
        <m.span key={isJoined ? 'j' : isPrivate ? 'v' : 'n'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="flex items-center gap-1">
          {isJoined ? (
            <>
              <Check className="h-4 w-4" /> Joined
            </>
          ) : isPrivate ? (
            'View'
          ) : (
            'Join'
          )}
        </m.span>
      </button>
    </m.div>
  );
};

/** Creator card with an optimistic Follow → Following morph (uses the app's existing follow logic). */
const CreatorCard: React.FC<{ creator: UserProfile; index: number; following: boolean; signedIn: boolean; onOpen: () => void; onAuth: () => void }> = ({ creator, index, following, signedIn, onOpen, onAuth }) => {
  const [local, setLocal] = useState<'following' | 'requested' | 'none' | null>(null);
  const state = local ?? (following ? 'following' : 'none');
  const uid = creator.uid || creator.id;
  const toggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!signedIn) return onAuth();
    haptic();
    const prev = local;
    try {
      if (state === 'none') {
        setLocal(creator.isPrivate ? 'requested' : 'following');
        const res = await followUser(creator);
        setLocal(res === 'requested' ? 'requested' : 'following');
      } else {
        setLocal('none');
        await unfollowUser(uid);
      }
    } catch {
      setLocal(prev);
      toast('Could not update follow. Try again.', 'error');
    }
  };
  return (
    <m.div variants={listItem} initial="hidden" animate="show" custom={index} className="flex w-[108px] shrink-0 flex-col items-center text-center">
      <button type="button" onClick={onOpen} className="flex flex-col items-center" aria-label={`Open ${creator.name}`}>
        <Avatar src={creator.avatar} name={creator.name} size={64} />
        <span className="mt-2 w-full truncate text-sm font-semibold text-ink">{creator.name}</span>
        <span className="w-full truncate text-xs text-muted">@{creator.username}</span>
      </button>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={state !== 'none'}
        className={`mt-2 h-9 w-full rounded-full text-sm font-semibold transition-colors duration-200 ${state === 'none' ? 'bg-navy text-white' : 'bg-white text-ink border border-divider'}`}
      >
        <m.span key={state} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="inline-block">
          {state === 'none' ? 'Follow' : state === 'requested' ? 'Requested' : 'Following'}
        </m.span>
      </button>
    </m.div>
  );
};

export default ExploreScreen;
