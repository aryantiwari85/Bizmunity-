import React, { useState } from 'react';
import { m } from 'motion/react';
import { Flame, Gift, Tag, Copy, Check, Plus, QrCode, ScanLine, Ticket, Lock } from 'lucide-react';
import { Offer, Reward, RewardHistory, Community, Membership } from '../../types/bizmunity';
import { CommunityPointsCard } from '../components/CommunityPointsCard';
import { EmptyState } from '../ds/Card';
import { Button, IconButton } from '../ds/Button';
import { Tabs } from '../ds/Chip';
import { Input } from '../ds/Input';
import { BottomSheet } from '../ds/BottomSheet';
import { CountUp, MedalIcon, SectionTitle } from '../ds/Bits';
import { toast } from '../ds/Toast';
import { listItem } from '../ds/motion';
import { useAuth } from '../../context/AuthContext';
import { createOffer, createReward, redeemReward } from '../../firebase/firestoreService';
import { confirmDialog } from '../ds/ConfirmDialog';
import { Select } from '../ds/FormControls';

interface LoyaltyScreenProps {
  offers: Offer[];
  rewards: Reward[];
  rewardHistory: RewardHistory[];
  communities: Community[];
  onOpenQR?: () => void;
  onOpenScanner?: () => void;
  onOpenAuth: () => void;
  memberships?: Membership[];
  onOpenCommunityRewards?: (communityId: string) => void;
}

export const LoyaltyScreen: React.FC<LoyaltyScreenProps> = ({
  offers,
  rewards,
  rewardHistory,
  communities,
  onOpenQR,
  onOpenScanner,
  onOpenAuth,
  memberships = [],
  onOpenCommunityRewards,
}) => {
  const { currentUser, userProfile } = useAuth();
  const [tab, setTab] = useState<'rewards' | 'offers' | 'history'>('rewards');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [redeemingId, setRedeemingId] = useState<string | null>(null);

  // Business creator modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createMode, setCreateMode] = useState<'reward' | 'offer'>('reward');
  const [itemTitle, setItemTitle] = useState('');
  const [itemPoints, setItemPoints] = useState(100);
  const [itemDesc, setItemDesc] = useState('');
  const [itemBadge, setItemBadge] = useState('Gold');
  const [offerCode, setOfferCode] = useState('');
  const [offerDiscount, setOfferDiscount] = useState(20);
  const [selectedCommId, setSelectedCommId] = useState('');
  const [creating, setCreating] = useState(false);

  // v3: points, streaks and medals are per community. The pre-v3 global balance is kept as "earlier points".
  const myCommunities = memberships
    .filter((m) => m.status === 'active' || m.status === 'suspended')
    .sort((a, b) => (b.points || 0) - (a.points || 0));
  const legacyPoints = (userProfile as any)?.legacyPoints ?? userProfile?.loyaltyPoints ?? 0;
  const communityPointsTotal = myCommunities.reduce((s, m) => s + (m.points || 0), 0);
  const currentPoints = communityPointsTotal + legacyPoints;
  const streakDays = Math.max(0, ...myCommunities.map((m) => m.currentStreak || 0));
  const medalCounts = {
    gold: myCommunities.filter((m) => m.medal === 'gold').length,
    silver: myCommunities.filter((m) => m.medal === 'silver').length,
    bronze: myCommunities.filter((m) => m.medal === 'bronze').length,
  };
  const pointsFor = (communityId?: string | null) =>
    communityId ? myCommunities.find((m) => m.communityId === communityId)?.points || 0 : legacyPoints;

  const handleCopy = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const handleRedeem = async (reward: Reward) => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }

    const available = pointsFor(reward.communityId);
    if (available < reward.pointsCost) {
      toast(
        reward.communityId
          ? `You need ${reward.pointsCost} points in ${reward.communityName || 'this community'}, but have ${available}.`
          : `You need ${reward.pointsCost} points, but have ${available}.`,
        'error',
        3600
      );
      return;
    }

    const ok = await confirmDialog({
      title: `Redeem "${reward.title}"?`,
      description: `This uses ${reward.pointsCost} points${reward.communityName ? ` from ${reward.communityName}` : ''}. Show the reward at the business to use it.`,
      confirmLabel: 'Redeem',
      variant: 'default',
      icon: <Gift className="h-6 w-6" strokeWidth={2.2} />,
    });
    if (ok) {
      setRedeemingId(reward.id);
      try {
        await redeemReward(reward);
        toast(`Unlocked: ${reward.title}`, 'success');
        setTab('history');
      } catch (err: any) {
        toast(err.message || 'Redemption failed.', 'error');
      } finally {
        setRedeemingId(null);
      }
    }
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setCreating(true);
    try {
      const comm = communities.find((c) => c.id === selectedCommId);
      if (createMode === 'reward') {
        await createReward(
          itemTitle,
          Number(itemPoints),
          itemDesc,
          itemBadge,
          selectedCommId || undefined,
          comm?.name || undefined
        );
      } else {
        await createOffer(
          itemTitle,
          offerCode,
          Number(offerDiscount),
          itemDesc,
          new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
          selectedCommId || undefined,
          comm?.name || undefined
        );
      }
      setShowCreateModal(false);
      setItemTitle('');
      setItemDesc('');
      setOfferCode('');
      toast('Published', 'success');
    } catch (err: any) {
      toast(err.message || 'Could not publish', 'error');
    } finally {
      setCreating(false);
    }
  };

  const TABS = [
    { value: 'rewards' as const, label: 'Catalog' },
    { value: 'offers' as const, label: 'Deals' },
    { value: 'history' as const, label: 'Unlocked' },
  ];

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink" data-testid="rewards-screen">
      <header className="flex shrink-0 items-center justify-between px-4 pb-2 pt-3">
        <h1 className="text-display font-bold tracking-tight">Rewards</h1>
        <div className="flex items-center gap-2">
          <IconButton
            label="Publish a perk"
            onClick={() => {
              if (!currentUser) onOpenAuth();
              else setShowCreateModal(true);
            }}
          >
            <Plus className="h-5 w-5" />
          </IconButton>
        </div>
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 pb-nav pt-2">
        {/* navy points card */}
        <m.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="relative overflow-hidden rounded-card bg-navy p-5 text-white"
        >
          <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-accent/25 blur-3xl" aria-hidden />
          <div className="relative flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-white/70">Your points</p>
              <p className="mt-1 text-[34px] font-bold leading-none tracking-tight">
                <CountUp value={currentPoints} className="" />
                <span data-testid="total-points" className="sr-only">
                  {currentPoints.toLocaleString('en-IN')}
                </span>
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm font-medium text-white/70">Best streak</p>
              <p className="mt-1 flex items-center justify-end gap-1 text-xl font-bold">
                <Flame className="h-5 w-5 fill-accent text-accent" /> {streakDays} {streakDays === 1 ? 'day' : 'days'}
              </p>
            </div>
          </div>
          <div className="relative mt-5 grid grid-cols-3 gap-2" data-testid="medal-summary">
            {(['bronze', 'silver', 'gold'] as const).map((lvl, i) => (
              <m.div
                key={lvl}
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: 'spring', stiffness: 500, damping: 22, delay: 0.15 + i * 0.07 }}
                className="flex items-center gap-2 rounded-2xl bg-white/10 px-3 py-2.5"
              >
                <MedalIcon level={lvl} size={30} dim={medalCounts[lvl] === 0} />
                <div className="leading-tight">
                  <p className="text-lg font-bold">{medalCounts[lvl]}</p>
                  <p className="text-[11px] capitalize text-white/70">{lvl}</p>
                </div>
              </m.div>
            ))}
          </div>
          <div className="relative mt-4 grid grid-cols-2 gap-2.5">
            <button type="button" onClick={onOpenQR} className="flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-white/12 text-sm font-semibold text-white ring-1 ring-white/25">
              <QrCode className="h-[18px] w-[18px]" /> My Profile QR
            </button>
            <button type="button" onClick={onOpenScanner} className="flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-accent text-sm font-semibold text-white">
              <ScanLine className="h-[18px] w-[18px]" /> Scan Check-In
            </button>
          </div>
        </m.section>

        {/* your communities */}
        <section>
          <SectionTitle title="Your communities" className="!px-0" />
          <div className="mt-2 space-y-2" data-testid="community-points-list">
            {!currentUser ? (
              <EmptyState icon={<Gift />} title="Sign in to collect points" text="Check in at your favourite places to earn points, streaks and medals." action={<Button onClick={onOpenAuth} arrow>Sign in</Button>} className="py-6" />
            ) : myCommunities.length === 0 ? (
              <EmptyState icon={<Gift />} title="No points yet" text="Join a community and scan its check-in QR to start earning." className="py-6" />
            ) : (
              myCommunities.map((mm, i) => (
                <m.div key={mm.communityId} variants={listItem} initial="hidden" animate="show" custom={i}>
                  <CommunityPointsCard m={mm} onOpen={() => onOpenCommunityRewards?.(mm.communityId)} />
                </m.div>
              ))
            )}
          </div>
        </section>

        {/* catalog / deals / unlocked */}
        <section>
          <Tabs id="rewards" tabs={TABS} value={tab} onChange={setTab} />
          <div className="mt-4">
            {tab === 'rewards' && (
              <div className="grid grid-cols-2 gap-3">
                {rewards.length === 0 ? (
                  <div className="col-span-2">
                    <EmptyState icon={<Gift />} title="No rewards yet" text="Businesses haven't published perks yet." className="py-6" />
                  </div>
                ) : (
                  rewards.map((r, i) => {
                    const have = pointsFor(r.communityId);
                    const locked = have < r.pointsCost;
                    return (
                      <m.div key={r.id} variants={listItem} initial="hidden" animate="show" custom={i} className="flex flex-col rounded-card bg-surface p-4">
                        <div className="flex items-start justify-between">
                          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-accent">
                            <Gift className="h-5 w-5" />
                          </span>
                          {locked && <Lock className="h-4 w-4 text-subtle" aria-label="Not enough points yet" />}
                        </div>
                        <p className="mt-3 line-clamp-2 text-sm font-semibold leading-snug text-ink">{r.title}</p>
                        <p className="mt-0.5 truncate text-xs text-muted">{r.communityName || r.badge || 'Bizmunity'}</p>
                        <p className="mt-2 text-sm font-bold text-accent">{r.pointsCost.toLocaleString('en-IN')} pts</p>
                        <Button
                          size="sm"
                          variant={locked ? 'secondary' : 'primary'}
                          className="mt-3 w-full"
                          loading={redeemingId === r.id}
                          onClick={() => handleRedeem(r)}
                        >
                          Redeem
                        </Button>
                      </m.div>
                    );
                  })
                )}
              </div>
            )}

            {tab === 'offers' && (
              <div className="space-y-3">
                {offers.length === 0 ? (
                  <EmptyState icon={<Tag />} title="No deals right now" text="Promo codes from your communities will appear here." className="py-6" />
                ) : (
                  offers.map((o, i) => (
                    <m.div key={o.id} variants={listItem} initial="hidden" animate="show" custom={i} className="flex items-center gap-3 rounded-card bg-surface p-4">
                      <span className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-accent-soft text-accent">
                        <span className="text-base font-bold leading-none">{o.discountPercent}%</span>
                        <span className="text-[10px] font-semibold">OFF</span>
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">{o.title}</p>
                        <p className="truncate text-xs text-muted">{o.communityName || 'Bizmunity'}</p>
                        <p className="mt-0.5 text-xs font-semibold tracking-wide text-ink">Code {o.code}</p>
                      </div>
                      <Button size="sm" variant={copiedCode === o.code ? 'secondary' : 'accent'} icon={copiedCode === o.code ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} onClick={() => handleCopy(o.code)}>
                        {copiedCode === o.code ? 'Copied' : 'Copy'}
                      </Button>
                    </m.div>
                  ))
                )}
              </div>
            )}

            {tab === 'history' && (
              <div className="space-y-3">
                {rewardHistory.length === 0 ? (
                  <EmptyState icon={<Ticket />} title="Nothing unlocked yet" text="Redeem rewards with your points and your vouchers will show here." className="py-6" />
                ) : (
                  rewardHistory.map((h, i) => (
                    <m.div key={h.id} variants={listItem} initial="hidden" animate="show" custom={i} className="flex items-center gap-3 rounded-card bg-surface p-4">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-success">
                        <Ticket className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">{h.rewardTitle}</p>
                        <p className="text-xs text-muted">Redeemed {new Date(h.redeemedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p>
                      </div>
                      <span className="rounded-full bg-[#e8f6ee] px-2.5 py-1 text-[11px] font-semibold text-success">Active</span>
                    </m.div>
                  ))
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* publish perk / deal */}
      <BottomSheet open={showCreateModal} onClose={() => setShowCreateModal(false)} title={createMode === 'reward' ? 'Publish a reward' : 'Publish a deal'}>
        <form onSubmit={handleCreateItem} className="space-y-4 px-5 pb-6 pt-1">
          <Input label="Title" required value={itemTitle} onChange={(e) => setItemTitle(e.target.value)} placeholder="e.g. Free 1-on-1 strategy session" />
          {createMode === 'reward' ? (
            <div className="grid grid-cols-2 gap-3">
              <Input label="Points cost" type="number" min={10} value={itemPoints} onChange={(e) => setItemPoints(Number(e.target.value))} />
              <div>
                <label className="mb-1.5 block text-sm font-medium text-ink">Badge</label>
                <Select id="reward-badge" value={itemBadge} onChange={setItemBadge} sheetTitle="Badge" options={['Bronze', 'Silver', 'Gold', 'VIP'].map((b) => ({ value: b, label: b }))} />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Input label="Discount %" type="number" min={1} max={100} value={offerDiscount} onChange={(e) => setOfferDiscount(Number(e.target.value))} />
              <Input label="Coupon code" required value={offerCode} onChange={(e) => setOfferCode(e.target.value.toUpperCase())} placeholder="BIZ20" />
            </div>
          )}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-ink">Description & terms</label>
            <textarea
              rows={3}
              required
              value={itemDesc}
              onChange={(e) => setItemDesc(e.target.value)}
              placeholder="Terms of redemption…"
              className="w-full resize-none rounded-input bg-surface p-4 text-base text-ink placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-accent/40"
            />
          </div>
          <div className="flex gap-2 pt-1">
            <Button variant="secondary" className="flex-1" onClick={() => setShowCreateModal(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="flex-1" loading={creating} arrow>
              Publish
            </Button>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
};
