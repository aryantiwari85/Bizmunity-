import React, { useEffect, useMemo, useState } from 'react';
import { m } from 'motion/react';
import { Flame, Lock, Crown, Gift, History, CalendarDays, ChevronRight, Check, Award } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Community, CommunityMember, PointsHistoryEntry, Reward } from '../../types/bizmunity';
import { subscribeMyMember, getPointsHistory, getCheckInDates } from '../../firebase/communityService';
import { redeemReward } from '../../firebase/firestoreService';
import { medalProgress, thresholdsOf, MEDAL_STYLE } from '../../utils/medals';
import { ErrorBanner, OfflineBanner } from '../components/ui';
import { Button, Card, EmptyState, IconButton, MedalIcon, ProgressBar, ScreenHeader, Skeleton, listItem, toast, EASE } from '../ds';
import { confirmDialog } from '../ds/ConfirmDialog';

const ms = (v: any) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : typeof v === 'string' ? Date.parse(v) : 0);
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Detail for one community: medal, progress, streak calendar, points history, VIP perks, rewards. */
const CommunityRewardsScreen: React.FC<{
  communityId: string;
  community: Community | null;
  rewards: Reward[];
  onGoBack: () => void;
  onOpenCommunity: (cid: string) => void;
}> = ({ communityId, community, rewards, onGoBack, onOpenCommunity }) => {
  const { currentUser } = useAuth();
  const [member, setMember] = useState<CommunityMember | null | undefined>(undefined);
  const [history, setHistory] = useState<PointsHistoryEntry[] | null>(null);
  const [dates, setDates] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [redeeming, setRedeeming] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => subscribeMyMember(communityId, currentUser?.uid || '', setMember), [communityId, currentUser]);
  useEffect(() => {
    if (!currentUser) return;
    getPointsHistory(communityId, currentUser.uid).then(setHistory).catch(() => setHistory([]));
    getCheckInDates(communityId, currentUser.uid).then((d) => setDates(new Set(d))).catch(() => {});
  }, [communityId, currentUser, member?.points]);

  const { silver, gold } = thresholdsOf(community);
  const points = member?.points || 0;
  const prog = medalProgress(points, member?.medal, silver, gold);
  const isGold = member?.medal === 'gold';
  const perks = community?.vipPerks || [];
  const communityRewards = rewards.filter((r) => r.communityId === communityId && r.active !== false);

  // 5-week calendar ending today
  const weeks = useMemo(() => {
    const today = new Date();
    const start = new Date(today);
    start.setDate(today.getDate() - 34 - today.getDay());
    const days: Date[] = [];
    for (let i = 0; i < 35 + today.getDay() + 1 && days.length < 42; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      if (d > today) break;
      days.push(d);
    }
    return days;
  }, []);

  const redeem = async (r: Reward) => {
    if (points < r.pointsCost) {
      setError(`You need ${r.pointsCost.toLocaleString('en-IN')} points here — you have ${points.toLocaleString('en-IN')}.`);
      return;
    }
    const ok = await confirmDialog({
      title: `Redeem "${r.title}"?`,
      description: `This uses ${r.pointsCost.toLocaleString('en-IN')} points from ${community?.name || 'this community'}. Show it at the business to use it.`,
      confirmLabel: 'Redeem',
      variant: 'default',
      icon: <Gift className="h-6 w-6" strokeWidth={2.2} />,
    });
    if (!ok) return;
    setRedeeming(r.id);
    setError(null);
    try {
      await redeemReward(r);
      setNotice(`Redeemed "${r.title}". Show it at ${community?.name || 'the business'}.`);
    } catch (e: any) {
      setError(e?.message || 'Redemption failed.');
    } finally {
      setRedeeming(null);
    }
  };

  const style = member?.medal ? MEDAL_STYLE[member.medal] : null;
  // success feedback as a toast (the notice text is unchanged)
  useEffect(() => {
    if (notice) toast(notice, 'success');
  }, [notice]);
  const todayKey = dayKey(new Date());

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink" data-testid="community-rewards-screen">
      <ScreenHeader
        title={community?.name || 'Community'}
        subtitle="Rewards"
        onBack={onGoBack}
        right={
          <IconButton label="Open community" onClick={() => onOpenCommunity(communityId)}>
            <ChevronRight className="h-5 w-5" />
          </IconButton>
        }
      />
      <OfflineBanner />
      <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pb-safe pt-2">
        <ErrorBanner message={error} onClose={() => setError(null)} />

        {member === undefined ? (
          <div className="space-y-4" aria-busy>
            <Skeleton className="h-52 rounded-card" />
            <Skeleton className="h-28 rounded-card" />
            <Skeleton className="h-56 rounded-card" />
          </div>
        ) : member === null ? (
          <EmptyState icon={<Gift />} title="You're not a member here" text="Join this community to earn points, streaks and medals." action={<Button arrow onClick={() => onOpenCommunity(communityId)}>Open community</Button>} />
        ) : (
          <>
            {/* Summary card (same navy wallet style as the Rewards tab) */}
            <m.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: EASE }}
              className="relative overflow-hidden rounded-card bg-navy p-5 text-white"
            >
              <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-accent/25 blur-3xl" aria-hidden />
              <div className="relative flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  {style && member.medal ? (
                    <m.span
                      data-testid="big-medal"
                      initial={{ scale: 0.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 18, delay: 0.1 }}
                      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/10"
                    >
                      <MedalIcon level={member.medal} size={40} />
                    </m.span>
                  ) : (
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/10">
                      <MedalIcon level="bronze" size={40} dim />
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-white/70">Medal</p>
                    <p className="truncate text-base font-bold">{style ? style.label : 'No medal yet'}</p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="flex items-center justify-end gap-1 text-sm font-bold">
                    <Flame className="h-4 w-4 fill-accent text-accent" /> {member.currentStreak || 0} current
                  </p>
                  <p className="text-[11px] capitalize text-white/70">
                    Longest {member.longestStreak || 0} · {(community?.checkInSettings?.streakType || 'daily').replace('-', ' ')}
                  </p>
                </div>
              </div>
              <div className="relative mt-5">
                <p className="flex items-baseline gap-1.5">
                  <span className="text-[34px] font-bold leading-none tracking-tight" data-testid="community-points">
                    {points.toLocaleString('en-IN')}
                  </span>
                  <span className="text-sm font-semibold text-accent">pts</span>
                </p>
                <p className="mt-1.5 text-xs text-white/70">
                  {member.totalVisits || 0} visits · Silver {silver.toLocaleString('en-IN')} · Gold {gold.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="relative mt-4">
                <div className="mb-1.5 flex justify-between text-xs text-white/80">
                  <span data-testid="medal-progress">{prog.label.replace(/\s*\p{Extended_Pictographic}\uFE0F?/gu, '')}</span>
                  {prog.next && <span className="font-semibold">{prog.pct}%</span>}
                </div>
                <ProgressBar pct={prog.pct} className="h-2 bg-white/15" />
              </div>
            </m.section>

            {/* Gold VIP perks */}
            <m.div variants={listItem} initial="hidden" animate="show" custom={1}>
              <Card data-testid="vip-perks" className="space-y-2.5">
                <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
                  <Crown className="h-4 w-4 text-accent" /> Gold VIP perks
                </h3>
                {perks.length === 0 ? (
                  <p className="text-sm text-muted">This community hasn't added VIP perks yet.</p>
                ) : (
                  perks.map((p, i) => (
                    <div key={i} className={`flex items-start gap-3 rounded-2xl bg-white p-3 ${isGold ? '' : 'opacity-70'}`}>
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${isGold ? 'bg-accent-soft text-accent' : 'bg-surface text-subtle'}`}>
                        {isGold ? <Award className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">{p.title}</p>
                        {p.description && <p className="text-xs text-muted">{p.description}</p>}
                      </div>
                    </div>
                  ))
                )}
                {!isGold && perks.length > 0 && <p className="text-xs text-muted">Reach Gold ({gold.toLocaleString('en-IN')} pts) to unlock.</p>}
              </Card>
            </m.div>

            {/* Streak calendar */}
            <m.div variants={listItem} initial="hidden" animate="show" custom={2}>
              <Card data-testid="streak-calendar" className="space-y-3">
                <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
                  <CalendarDays className="h-4 w-4 text-accent" /> Check-ins <span className="font-normal text-muted">· last 5 weeks</span>
                </h3>
                <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] text-subtle">
                  {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                    <span key={i} className="font-medium">{d}</span>
                  ))}
                  {weeks.map((d, i) => {
                    const on = dates.has(dayKey(d));
                    const isToday = dayKey(d) === todayKey;
                    return (
                      <m.span
                        key={d.toISOString()}
                        title={d.toDateString()}
                        initial={{ opacity: 0, scale: 0.7 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.2, delay: 0.15 + i * 0.008 }}
                        className={`flex h-9 items-center justify-center rounded-xl text-[11px] font-semibold ${
                          on ? 'bg-accent text-white' : 'bg-white text-muted'
                        } ${isToday && !on ? 'ring-2 ring-inset ring-navy text-ink' : ''}`}
                      >
                        {on ? <Check className="h-3.5 w-3.5" strokeWidth={3} aria-label={`Checked in ${d.getDate()}`} /> : d.getDate()}
                      </m.span>
                    );
                  })}
                </div>
              </Card>
            </m.div>

            {/* Rewards of this community */}
            {communityRewards.length > 0 && (
              <m.div variants={listItem} initial="hidden" animate="show" custom={3} className="space-y-2.5">
                <h3 className="flex items-center gap-2 text-base font-bold text-ink">
                  <Gift className="h-4 w-4 text-accent" /> Redeem here
                </h3>
                {communityRewards.map((r) => {
                  const short = points < r.pointsCost;
                  return (
                    <div key={r.id} className="flex items-center gap-3 rounded-card bg-surface p-4">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-accent">
                        <Gift className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">{r.title}</p>
                        <p className="text-xs text-muted">
                          {r.pointsCost.toLocaleString('en-IN')} pts{short ? ` · ${(r.pointsCost - points).toLocaleString('en-IN')} to go` : ''}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="accent"
                        onClick={() => redeem(r)}
                        loading={redeeming === r.id}
                        disabled={redeeming === r.id || short || member.status !== 'active'}
                      >
                        Redeem
                      </Button>
                    </div>
                  );
                })}
              </m.div>
            )}

            {/* Points history */}
            <m.div variants={listItem} initial="hidden" animate="show" custom={4}>
              <section data-testid="points-history">
                <h3 className="mb-1 flex items-center gap-2 text-base font-bold text-ink">
                  <History className="h-4 w-4 text-accent" /> Points history
                </h3>
                {history === null ? (
                  <div className="space-y-3 py-2">
                    {[0, 1, 2].map((i) => (
                      <Skeleton key={i} className="h-10 rounded-2xl" />
                    ))}
                  </div>
                ) : history.length === 0 ? (
                  <p className="py-4 text-sm text-muted">No points yet.</p>
                ) : (
                  <div className="divide-y divide-divider">
                    {history.map((h) => (
                      <div key={h.id} className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-ink">{h.description}</p>
                          <p className="text-xs text-subtle">
                            {ms(h.createdAt) ? new Date(ms(h.createdAt)).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                          </p>
                        </div>
                        <span className={`shrink-0 text-sm font-bold ${h.points >= 0 ? 'text-success' : 'text-error'}`}>
                          {h.points >= 0 ? '+' : ''}
                          {h.points}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </m.div>
            {member.medal && (
              <p className="flex items-center justify-center gap-1.5 pb-6 text-center text-xs text-muted">
                <MedalIcon level={member.medal} size={16} /> Medals never go down. Only a ban resets them.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default CommunityRewardsScreen;
