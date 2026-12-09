import { PostAuthorAvatar } from '../components/CommunityAvatar';
import { CaptionBlock } from '../ds/Linkified';
import { refreshPostLogos } from '../community/refreshPostLogos';
import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Users,
  Shield,
  Settings,
  Trash2,
  Tag,
  Calendar,
  QrCode,
  Share2,
  Download,
  Bookmark,
  Check,
  X,
  Award,
  Sparkles,
  Flame,
  Plus,
  RefreshCw,
  Info,
  CheckCircle2,
  Scan,
  Camera,
  Globe,
  Phone,
  MapPin,
  Store,
  Loader2,
  Coins,
} from 'lucide-react';
import { Community, Post, Offer, Reward, EventItem, CheckInMilestone, CheckInSettings, CommunityType, CommunityMember, VipPerk, StreakType, EngagementPoints } from '../../types/bizmunity';
import { validateThresholds } from '../../utils/medals';
import { CommunityTypeSelector } from '../components/CommunityTypeSelector';
import { MembersSheet } from '../components/MembersSheet';
import { ShareToChatSheet } from '../components/ShareToChatSheet';
import { LockBadge, ConfirmDialog, ErrorBanner, MedalBadge } from '../components/ui';
import { PostMedia } from '../components/PostMedia';
import { m } from 'motion/react';
import { ScreenHeader, Avatar, Button, Tabs, SegmentedControl, BottomSheet, EmptyState, StaggerItem, Skeleton, CountUp, ProgressBar, MedalIcon, VerifiedTick, RichText, toast, timeAgo, EASE } from '../ds';
import { medalProgress, thresholdsOf } from '../../utils/medals';
import { ChevronRight } from 'lucide-react';
import {
  subscribeMyMember,
  subscribeMyJoinRequest,
  requestToJoin,
  cancelJoinRequest,
  isPrivateCommunity,
  isCurrentMember,
  memberEffectiveStatus,
  moderatorDeletePost,
} from '../../firebase/communityService';
import { subscribeCommunityPosts } from '../../firebase/firestoreService';
import { Lock as LockIcon, KeyRound, Send as SendIcon, Award as AwardIcon } from 'lucide-react';
const CommunityAdminPanel = React.lazy(() => import('../components/CommunityAdminPanel'));
import { useAuth } from '../../context/AuthContext';
import { compressImage } from '../../utils/imageCompressor';
import {
  joinCommunity,
  leaveCommunity,
  deleteCommunity,
  updateCommunity,
  updateCommunityCheckInSettings,
  regenerateCommunityCheckInCode,
} from '../../firebase/firestoreService';
import { confirmDialog } from '../ds/ConfirmDialog';
import { Select, Switch } from '../ds/FormControls';
import { SubCommunitiesSection } from './subcommunities/SubCommunitiesSection';
import { deleteAllSubCommunitiesOf } from '../../firebase/subCommunityService';

const SETTINGS_CATEGORIES = [
  'Food & Beverages',
  'Tech & Startups',
  'Creators & Media',
  'Retail & E-commerce',
  'Local Business',
  'Health & Fitness',
  'Finance & Crypto',
  'Music & Entertainment',
  'Education & Learning',
  'Gaming & Esports',
];

interface CommunityDetailsScreenProps {
  community: Community;
  posts: Post[];
  offers?: Offer[];
  rewards?: Reward[];
  events?: EventItem[];
  isJoined: boolean;
  onGoBack: () => void;
  onOpenCreatePost: () => void;
  onOpenScanner?: () => void;
  onOpenAuth: () => void;
  onOpenInviteCode?: () => void;
  onOpenProfile?: (uid: string) => void;
  onOpenChat?: (chatId: string) => void;
  onOpenRewards?: () => void;
  /** v3.4.0: tap a post -> full-screen viewer over this community's posts */
  onOpenPost?: (post: Post, list: Post[], rect?: DOMRect) => void;
}

export const CommunityDetailsScreen: React.FC<CommunityDetailsScreenProps> = ({
  community,
  posts,
  offers = [],
  rewards = [],
  events = [],
  isJoined,
  onGoBack,
  onOpenCreatePost,
  onOpenScanner,
  onOpenAuth,
  onOpenInviteCode,
  onOpenProfile,
  onOpenChat,
  onOpenRewards,
  onOpenPost,
}) => {
  const { currentUser } = useAuth();
  // v3 membership / privacy
  const [myMember, setMyMember] = useState<CommunityMember | null>(null);
  const [joinRequestStatus, setJoinRequestStatus] = useState<string | null>(null);
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [privatePosts, setPrivatePosts] = useState<Post[]>([]);
  const [editPrivacy, setEditPrivacy] = useState<{ type: CommunityType; isHidden: boolean; requireApproval: boolean }>({
    type: community.type || 'public',
    isHidden: !!community.isHidden,
    requireApproval: !!community.requireApproval,
  });
  const [confirmMakePublic, setConfirmMakePublic] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [modDeletePost, setModDeletePost] = useState<Post | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => subscribeMyMember(community.id, currentUser?.uid || '', setMyMember), [community.id, currentUser]);
  useEffect(() => subscribeMyJoinRequest(community.id, currentUser?.uid || '', setJoinRequestStatus), [community.id, currentUser]);
  const isPrivateComm = isPrivateCommunity(community);
  const memberStatus = memberEffectiveStatus(myMember);
  const isMember = currentUser?.uid === community.ownerId || isCurrentMember(myMember) || (isJoined && !myMember);
  const isBanned = memberStatus === 'banned';
  const isSuspended = memberStatus === 'suspended';
  const isManager = !!currentUser && (community.managerIds || []).includes(currentUser.uid);
  const lockedForMe = isPrivateComm && !isMember;
  useEffect(() => {
    if (!isPrivateComm || !isMember) {
      setPrivatePosts([]);
      return;
    }
    return subscribeCommunityPosts(community.id, setPrivatePosts, 50, 'community');
  }, [community.id, isPrivateComm, isMember]);
  const [tab, setTab] = useState<'posts' | 'deals' | 'rewards' | 'events' | 'about'>('posts');
  const [isEditing, setIsEditing] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'general' | 'rewards' | 'members' | 'more'>('general');
  const [editName, setEditName] = useState(community.name);
  const [editDesc, setEditDesc] = useState(community.description);
  const [editRules, setEditRules] = useState(community.rules || '');
  const [editLogo, setEditLogo] = useState(community.logoUrl || '');
  const [editCover, setEditCover] = useState(community.coverUrl || '');
  const [editCategory, setEditCategory] = useState(community.category || 'Food & Beverages');
  const [editLocation, setEditLocation] = useState(community.location || '');
  const [editWebsite, setEditWebsite] = useState(community.website || '');
  const [editPhone, setEditPhone] = useState(community.phone || '');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  // v3 medals & points system (owner only; validated again by the security rules)
  const [silverInput, setSilverInput] = useState(String(community.silverThreshold ?? 10000));
  const [goldInput, setGoldInput] = useState(String(community.goldThreshold ?? 25000));
  const [vipPerks, setVipPerks] = useState<VipPerk[]>(community.vipPerks || []);
  const [streakType, setStreakType] = useState<StreakType>(community.checkInSettings?.streakType || 'daily');
  const [engagement, setEngagement] = useState<EngagementPoints>(community.engagementPoints || { post: 20, comment: 5, join: 15 });
  const thresholdError = (() => {
    const sv = Number(silverInput);
    const gv = Number(goldInput);
    return validateThresholds(sv, gv);
  })();
  const validateRewardSettings = () => {
    if (thresholdError) return thresholdError;
    if (vipPerks.some((p) => !p.title.trim())) return 'Every Gold VIP perk needs a title.';
    return null;
  };
  const rewardSettingsPatch = () => ({
    silverThreshold: Math.floor(Number(silverInput)),
    goldThreshold: Math.floor(Number(goldInput)),
    vipPerks: vipPerks.map((p) => ({ title: p.title.trim().slice(0, 80), description: p.description.trim().slice(0, 300) })).slice(0, 10),
    engagementPoints: {
      post: Math.max(0, Math.floor(Number(engagement.post) || 0)),
      comment: Math.max(0, Math.floor(Number(engagement.comment) || 0)),
      join: Math.max(0, Math.floor(Number(engagement.join) || 0)),
    },
  });

  const logoInputRef = React.useRef<HTMLInputElement>(null);
  const coverInputRef = React.useRef<HTMLInputElement>(null);

  // Check-In Settings State
  const defaultMilestones: CheckInMilestone[] = community.checkInSettings?.milestones || [
    { day: 3, reward: '30 Bonus Points', bonusPoints: 30 },
    { day: 5, reward: 'Free Coffee' },
    { day: 10, reward: '100 Bonus Points', bonusPoints: 100 },
    { day: 15, reward: '20% Discount' },
    { day: 30, reward: 'Premium Founder Perk', bonusPoints: 200 },
  ];

  const [checkInEnabled, setCheckInEnabled] = useState(community.checkInSettings?.enabled ?? true);
  const [checkInPoints, setCheckInPoints] = useState(community.checkInSettings?.pointsPerCheckIn ?? 10);
  const [streakProtection, setStreakProtection] = useState(community.checkInSettings?.streakProtection ?? false);
  const [milestones, setMilestones] = useState<CheckInMilestone[]>(defaultMilestones);
  const [newMilestoneDay, setNewMilestoneDay] = useState(7);
  const [newMilestoneReward, setNewMilestoneReward] = useState('');
  const [newMilestoneBonus, setNewMilestoneBonus] = useState(0);

  // QR modal
  const [showQRModal, setShowQRModal] = useState(false);
  const [qrType, setQrType] = useState<'community' | 'checkin'>('community');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [localCheckInCode, setLocalCheckInCode] = useState(
    community.checkInSettings?.checkInCode || `CHK_${community.id.substring(0, 6).toUpperCase()}_01`
  );
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  const isOwner = currentUser?.uid === community.ownerId;
  const communityPosts = lockedForMe
    ? []
    : (() => {
        const map = new Map<string, Post>();
        posts.filter((p) => p.communityId === community.id).forEach((p) => map.set(p.id, p));
        privatePosts.forEach((p) => map.set(p.id, p));
        return [...map.values()].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      })();
  const communityOffers = offers.filter(
    (o) => o.communityId === community.id || o.communityName === community.name
  );
  const communityRewards = rewards.filter(
    (r) => r.communityId === community.id || r.communityName === community.name
  );
  const communityEvents = events.filter((e) => e.communityId === community.id);

  // Generate QR Code
  useEffect(() => {
    if (!showQRModal) return;

    const generateQR = async () => {
      try {
        let payload = '';

        if (qrType === 'community') {
          payload = JSON.stringify({
            type: 'community',
            communityId: community.id,
            name: community.name,
            handle: community.handle,
            url: `bizmunity://community/${community.id}`,
            timestamp: Date.now(),
          });
        } else {
          payload = JSON.stringify({
            type: 'checkin',
            communityId: community.id,
            name: community.name,
            checkInCode: localCheckInCode,
            pointsPerCheckIn: checkInPoints,
            timestamp: Date.now(),
          });
        }

        const url = await QRCode.toDataURL(payload, {
          width: 500,
          margin: 2,
          color: {
            dark: '#0A1C3E',
            light: '#FFFFFF',
          },
          errorCorrectionLevel: 'H',
        });
        setQrDataUrl(url);
      } catch (err) {
        console.error('Failed to generate QR:', err);
      }
    };

    generateQR();
  }, [showQRModal, qrType, community, localCheckInCode, checkInPoints]);

  const handleToggleJoin = async () => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    if (isMember) {
      if (isOwner) return;
      setConfirmLeave(true);
      return;
    }
    setJoinBusy(true);
    setJoinError(null);
    try {
      if (isPrivateComm) {
        if (joinRequestStatus === 'pending') await cancelJoinRequest({ communityId: community.id });
        else if (community.requireApproval) await requestToJoin({ communityId: community.id });
        else onOpenInviteCode?.();
      } else {
        await joinCommunity(community.id, community.name);
      }
    } catch (err: any) {
      setJoinError(err?.message || 'Could not join.');
    } finally {
      setJoinBusy(false);
    }
  };

  const doLeave = async () => {
    setConfirmLeave(false);
    setJoinBusy(true);
    try {
      await leaveCommunity(community.id);
    } catch (err: any) {
      setJoinError(err?.message || 'Could not leave.');
    } finally {
      setJoinBusy(false);
    }
  };

  const joinLabel = isOwner
    ? 'Owner'
    : isBanned
      ? 'Banned'
      : isMember
        ? isSuspended
          ? 'Suspended'
          : 'Joined'
        : isPrivateComm
          ? joinRequestStatus === 'pending'
            ? 'Requested'
            : community.requireApproval
              ? 'Request to join'
              : 'Enter invite code'
          : '+ Join Community';

  const handleDelete = async () => {
    const ok = await confirmDialog({
      title: `Delete "${community.name}"?`,
      description: "The community, its posts, its members list and all its sub-communities (with their chats, announcements and offers) will be permanently removed. This can't be undone.",
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      // v3.5.0: its sub-communities go first (they belong to this community)
      if (currentUser) await deleteAllSubCommunitiesOf(community.id, currentUser.uid);
      await deleteCommunity(community.id);
      toast('Community deleted', 'success');
      onGoBack();
    } catch (err: any) {
      toast(err?.message || 'Could not delete the community', 'error');
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file, 400, 400, 0.9);
      setEditLogo(compressed);
    } catch (err) {
      console.error(err);
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file, 1200, 675, 0.85);
      setEditCover(compressed);
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveEdit = async (skipPublicConfirm = false) => {
    // Private -> public needs an explicit confirmation
    if (!skipPublicConfirm && isPrivateCommunity(community) && editPrivacy.type === 'public') {
      setConfirmMakePublic(true);
      return;
    }
    const rewardErr = validateRewardSettings();
    if (rewardErr) {
      setSettingsError(rewardErr);
      setSettingsTab('rewards');
      return;
    }
    setSettingsError(null);
    setSavingSettings(true);
    try {
      const updatedSettings: CheckInSettings = {
        enabled: checkInEnabled,
        pointsPerCheckIn: Number(checkInPoints) || 10,
        streakProtection,
        milestones,
        checkInCode: localCheckInCode,
        streakType,
      };

      await updateCommunity(community.id, {
        name: editName.trim(),
        description: editDesc.trim(),
        rules: editRules.trim(),
        category: editCategory,
        logoUrl: editLogo,
        coverUrl: editCover,
        location: editLocation.trim() || undefined,
        website: editWebsite.trim() || undefined,
        phone: editPhone.trim() || undefined,
        checkInSettings: updatedSettings,
        ...rewardSettingsPatch(),
        type: editPrivacy.type,
        isHidden: editPrivacy.type === 'private' ? editPrivacy.isHidden : false,
        requireApproval: editPrivacy.type === 'private' ? editPrivacy.requireApproval : false,
      });
      community.type = editPrivacy.type;
      community.isHidden = editPrivacy.type === 'private' ? editPrivacy.isHidden : false;
      community.requireApproval = editPrivacy.type === 'private' ? editPrivacy.requireApproval : false;

      // Update in-memory community object
      community.name = editName.trim();
      community.description = editDesc.trim();
      community.rules = editRules.trim();
      community.category = editCategory;
      if (community.logoUrl !== editLogo) void refreshPostLogos(community.id, editLogo);
      community.logoUrl = editLogo;
      community.coverUrl = editCover;
      community.location = editLocation.trim();
      community.website = editWebsite.trim();
      community.phone = editPhone.trim();
      community.checkInSettings = updatedSettings;

      setIsEditing(false);
    } catch (err: any) {
      console.error(err);
      setSettingsError(err.message || 'Failed to update community settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddMilestone = () => {
    if (!newMilestoneReward.trim() || newMilestoneDay <= 0) return;
    const updated = [
      ...milestones.filter((m) => m.day !== newMilestoneDay),
      {
        day: Number(newMilestoneDay),
        reward: newMilestoneReward.trim(),
        bonusPoints: Number(newMilestoneBonus) || undefined,
      },
    ].sort((a, b) => a.day - b.day);

    setMilestones(updated);
    setNewMilestoneReward('');
    setNewMilestoneBonus(0);
    setNewMilestoneDay(Number(newMilestoneDay) + 5);
  };

  const handleRemoveMilestone = (day: number) => {
    setMilestones(milestones.filter((m) => m.day !== day));
  };

  const handleRegenerateCheckIn = async () => {
    const ok = await confirmDialog({
      title: 'Regenerate check-in QR?',
      description: 'Any QR code you already printed will stop working. Customers will need the new one.',
      confirmLabel: 'Regenerate',
      variant: 'default',
    });
    if (!ok) return;
    setRegenerating(true);
    try {
      const code = await regenerateCommunityCheckInCode(community.id);
      setLocalCheckInCode(code);
      toast('New check-in QR is live', 'success');
    } catch (err: any) {
      toast(err?.message || 'Failed to regenerate code', 'error');
    } finally {
      setRegenerating(false);
    }
  };

  const handleShareQR = async () => {
    const text =
      qrType === 'community'
        ? `Join ${community.name} on Bizmunity! Scan or open: bizmunity://community/${community.id}`
        : `Check in at ${community.name} to earn daily streak rewards and bonus points! Scan QR in Bizmunity.`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: community.name,
          text,
          url: window.location.href,
        });
      } catch (err) {
        console.warn(err);
      }
    } else {
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownloadQR = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `bizmunity_${community.handle}_${qrType}_qr.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleSaveQR = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  if (isEditing) {
    return (
      <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink">
        <input
          ref={logoInputRef}
          type="file"
          accept="image/*"
          onChange={handleLogoUpload}
          className="hidden"
        />
        <input
          ref={coverInputRef}
          type="file"
          accept="image/*"
          onChange={handleCoverUpload}
          className="hidden"
        />

        <ScreenHeader title="Community settings" subtitle={community.name} onBack={() => setIsEditing(false)} />
        <div className="px-4 pb-2">
          <SegmentedControl
            id="community-settings"
            value={settingsTab}
            onChange={setSettingsTab}
            options={(isOwner ? (['general', 'rewards', 'members', 'more'] as const) : (['members'] as const)).map((t) => ({ value: t, label: t.charAt(0).toUpperCase() + t.slice(1) }))}
          />
        </div>

        {/* Scrollable Tab Content */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 pb-safe">
          <ErrorBanner message={settingsError} onClose={() => setSettingsError(null)} />
          {settingsTab === 'general' && (
            <div className="space-y-4 animate-fade-in">
              {/* Visual Header with Cover and Logo (Matches frame 8) */}
              <div className="relative rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-800">
                <div className="h-32 w-full relative">
                  <img
                    src={editCover || community.coverUrl || 'https://images.unsplash.com/photo-1554118811-1e0d58224f24?w=1200&h=675&fit=crop'}
                    alt="Banner"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="absolute bottom-2.5 right-2.5 w-7 h-7 rounded-full bg-zinc-900/90 text-white flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition"
                    title="Change Banner"
                  >
                    <Camera className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Logo with Change Logo Button */}
              <div className="flex items-center gap-3 pt-1">
                <div
                  onClick={() => logoInputRef.current?.click()}
                  className="relative w-16 h-16 rounded-full border-2 border-white dark:border-zinc-900 shadow-md overflow-hidden cursor-pointer shrink-0"
                >
                  <img
                    src={editLogo || community.logoUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${community.handle}`}
                    alt="Logo"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-black/20 flex items-center justify-center opacity-0 hover:opacity-100 transition">
                    <Camera className="w-4 h-4 text-white" />
                  </div>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs font-bold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1.5 transition"
                  >
                    <Plus className="w-3.5 h-3.5 text-orange-500" />
                    <span>Change Logo</span>
                  </button>
                  <span className="text-[10px] text-zinc-400 block mt-0.5">Square PNG or JPG recommended</span>
                </div>
              </div>

              {/* Community Name */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  Community Name
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/60 text-xs font-semibold text-zinc-900 dark:text-white"
                />
              </div>

              {/* Username */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  Username
                </label>
                <input
                  type="text"
                  readOnly
                  value={`@${community.handle}`}
                  className="w-full p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900/40 text-xs font-mono text-zinc-500 cursor-not-allowed"
                />
              </div>

              {/* Category */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  Category
                </label>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-orange-500 pointer-events-none">
                    <Store className="w-4 h-4" />
                  </div>
                  <Select
                    id="edit-category"
                    value={editCategory}
                    onChange={setEditCategory}
                    sheetTitle="Category"
                    options={SETTINGS_CATEGORIES.map((c) => ({ value: c, label: c }))}
                    className="!h-auto rounded-xl border border-zinc-200 bg-zinc-50/50 py-3 pl-9 pr-3 text-xs font-semibold"
                  />
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/60 text-xs leading-relaxed text-zinc-900 dark:text-white resize-none"
                />
              </div>

              {/* v3: Community type */}
              <CommunityTypeSelector
                type={editPrivacy.type}
                isHidden={editPrivacy.isHidden}
                requireApproval={editPrivacy.requireApproval}
                onChange={setEditPrivacy}
              />

              {/* Action Buttons: Save Changes & Delete Community (Matches frame 8) */}
              <div className="pt-2 space-y-2">
                <button
                  type="button"
                  onClick={() => handleSaveEdit()}
                  disabled={savingSettings}
                  className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-600 text-white font-bold text-xs shadow-md shadow-orange-500/25 flex items-center justify-center gap-2 active:scale-95 transition disabled:opacity-50"
                >
                  {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>Save Changes</span>
                </button>

                <button
                  type="button"
                  onClick={handleDelete}
                  className="w-full py-3 px-6 rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50/50 dark:bg-red-950/20 text-red-600 dark:text-red-400 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-red-100/50 transition active:scale-95"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Community</span>
                </button>
              </div>
            </div>
          )}

          {settingsTab === 'rewards' && (
            <div className="space-y-4 animate-fade-in">
              <div className="p-4 rounded-2xl bg-zinc-50/80 dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
                    <Flame className="w-4 h-4 text-orange-500 fill-orange-500" />
                    Daily Check-In Rewards
                  </h4>
                  <p className="text-[10px] text-zinc-500">Reward customers for daily store visits</p>
                </div>
                <Switch checked={checkInEnabled} onChange={setCheckInEnabled} label="Daily check-in rewards" testId="checkin-enabled" />
              </div>

              {checkInEnabled && (
                <div className="space-y-3">
                  <div className="p-4 rounded-2xl bg-zinc-50/80 dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 space-y-2">
                    <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200">
                      Points Per Check-In
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={checkInPoints}
                      onChange={(e) => setCheckInPoints(Number(e.target.value))}
                      className="w-full p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-850 font-bold text-xs text-zinc-900 dark:text-white"
                    />
                  </div>

                  <div className="p-4 rounded-2xl bg-zinc-50/80 dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-zinc-900 dark:text-white">Streak Protection</h4>
                      <p className="text-[10px] text-zinc-500">Allow 1 day miss without breaking streak</p>
                    </div>
                    <Switch checked={streakProtection} onChange={setStreakProtection} label="Streak protection" testId="streak-protection" />
                  </div>

                  {/* Milestones list */}
                  <div className="space-y-2">
                    <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block">
                      Milestone Rewards ({milestones.length})
                    </span>
                    {milestones.map((m) => (
                      <div
                        key={m.day}
                        className="flex items-center justify-between p-2.5 bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs"
                      >
                        <span className="font-extrabold text-orange-600">Day {m.day}</span>
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200 truncate max-w-[160px]">
                          {m.reward} {m.bonusPoints ? `(+${m.bonusPoints} pts)` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveMilestone(m.day)}
                          className="text-red-500 hover:text-red-700 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}

                    <div className="flex gap-1.5 items-center pt-1">
                      <input
                        type="number"
                        placeholder="Day"
                        value={newMilestoneDay}
                        onChange={(e) => setNewMilestoneDay(Number(e.target.value))}
                        className="w-16 p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold"
                      />
                      <input
                        type="text"
                        placeholder="Reward title"
                        value={newMilestoneReward}
                        onChange={(e) => setNewMilestoneReward(e.target.value)}
                        className="flex-1 p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold"
                      />
                      <button
                        type="button"
                        onClick={handleAddMilestone}
                        className="px-3 py-2 bg-orange-600 text-white font-bold rounded-xl text-xs flex items-center gap-1 shadow-sm"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* v3: medals & points system */}
              <div className="p-4 rounded-2xl bg-zinc-50/80 dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 space-y-3" data-testid="medal-settings">
                <h4 className="text-xs font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">🏅 Medals & points</h4>
                <p className="text-[10px] text-zinc-500">Members earn points only in this community. Medals go up automatically and never go down (a ban resets them).</p>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] font-bold text-zinc-500">
                    🥈 Silver at
                    <input type="number" min={1} step={1} inputMode="numeric" value={silverInput} onChange={(e) => setSilverInput(e.target.value)} data-testid="silver-threshold" className="mt-1 w-full min-h-10 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs text-zinc-900 dark:text-white" />
                  </label>
                  <label className="text-[10px] font-bold text-zinc-500">
                    🥇 Gold at
                    <input type="number" min={2} step={1} inputMode="numeric" value={goldInput} onChange={(e) => setGoldInput(e.target.value)} data-testid="gold-threshold" className="mt-1 w-full min-h-10 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs text-zinc-900 dark:text-white" />
                  </label>
                </div>
                {thresholdError && <p className="text-[11px] font-semibold text-red-600" data-testid="threshold-error">{thresholdError}</p>}
                <div className="block text-[10px] font-bold text-zinc-500">
                  Streak type
                  <div className="mt-1">
                    <Select
                      id="streak-type"
                      value={streakType}
                      onChange={(v) => setStreakType(v as StreakType)}
                      sheetTitle="Streak type"
                      options={[
                        { value: 'daily', label: 'Daily (visit every day)' },
                        { value: 'weekly', label: 'Weekly (visit every week)' },
                        { value: 'per-visit', label: 'Per visit (counts every visit)' },
                      ]}
                      className="!h-auto min-h-10 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-xs font-normal"
                    />
                  </div>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-zinc-500 mb-1">Engagement points</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['post', 'comment', 'join'] as const).map((k) => (
                      <label key={k} className="text-[10px] text-zinc-500 capitalize">
                        {k}
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={engagement[k]}
                          onChange={(e) => setEngagement({ ...engagement, [k]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                          className="mt-1 w-full min-h-10 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs text-zinc-900 dark:text-white"
                        />
                      </label>
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  <p className="text-[10px] font-bold text-zinc-500">Gold VIP perks ({vipPerks.length}/10)</p>
                  {vipPerks.map((p, i) => (
                    <div key={i} className="p-2 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 space-y-1.5">
                      <div className="flex gap-1.5">
                        <input value={p.title} placeholder="Perk title (e.g. Free dessert)" onChange={(e) => setVipPerks(vipPerks.map((x, j) => (j === i ? { ...x, title: e.target.value.slice(0, 80) } : x)))} className="flex-1 min-h-9 px-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 text-xs" />
                        <button type="button" onClick={() => setVipPerks(vipPerks.filter((_, j) => j !== i))} className="w-9 h-9 rounded-lg text-red-500 flex items-center justify-center" aria-label="Remove perk">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input value={p.description} placeholder="Description (optional)" onChange={(e) => setVipPerks(vipPerks.map((x, j) => (j === i ? { ...x, description: e.target.value.slice(0, 300) } : x)))} className="w-full min-h-9 px-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 text-[11px]" />
                    </div>
                  ))}
                  {vipPerks.length < 10 && (
                    <button type="button" onClick={() => setVipPerks([...vipPerks, { title: '', description: '' }])} data-testid="add-vip-perk" className="w-full min-h-10 rounded-xl border border-dashed border-orange-400 text-orange-600 text-xs font-bold">
                      + Add VIP perk
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleSaveEdit()}
                disabled={savingSettings}
                className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-600 text-white font-bold text-xs shadow-md shadow-orange-500/25 flex items-center justify-center gap-2 active:scale-95 transition"
              >
                {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                <span>Save Changes</span>
              </button>
            </div>
          )}

          {settingsTab === 'members' && (
            <React.Suspense fallback={<div className="p-6 text-center text-xs text-zinc-400">Loading…</div>}>
              <CommunityAdminPanel community={community} onOpenProfile={onOpenProfile} />
            </React.Suspense>
          )}

          {settingsTab === 'more' && (
            <div className="space-y-4 animate-fade-in">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  Community Rules & Guidelines
                </label>
                <textarea
                  rows={3}
                  value={editRules}
                  onChange={(e) => setEditRules(e.target.value)}
                  placeholder="• Be respectful&#10;• No spam&#10;• Business only"
                  className="w-full p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/60 text-xs leading-relaxed text-zinc-900 dark:text-white resize-none"
                />
              </div>

              <div className="space-y-2">
                <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block">Contact & Location</span>
                <div className="relative flex items-center">
                  <MapPin className="w-4 h-4 text-zinc-400 absolute left-3" />
                  <input
                    type="text"
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    placeholder="Location / Address"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/60 text-xs"
                  />
                </div>
                <div className="relative flex items-center">
                  <Globe className="w-4 h-4 text-zinc-400 absolute left-3" />
                  <input
                    type="url"
                    value={editWebsite}
                    onChange={(e) => setEditWebsite(e.target.value)}
                    placeholder="Website URL"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/60 text-xs"
                  />
                </div>
                <div className="relative flex items-center">
                  <Phone className="w-4 h-4 text-zinc-400 absolute left-3" />
                  <input
                    type="tel"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="Phone number"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/60 text-xs"
                  />
                </div>
              </div>

              {/* QR settings */}
              <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200">Check-In QR Code</span>
                  <button
                    type="button"
                    onClick={handleRegenerateCheckIn}
                    disabled={regenerating}
                    className="text-[11px] font-bold text-orange-600 hover:underline flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${regenerating ? 'animate-spin' : ''}`} />
                    <span>Regenerate Code</span>
                  </button>
                </div>
                <p className="text-[10px] text-zinc-400">Current code: <code className="font-mono text-zinc-600 dark:text-zinc-300">{localCheckInCode}</code></p>
              </div>

              <button
                type="button"
                onClick={() => handleSaveEdit()}
                disabled={savingSettings}
                className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-600 text-white font-bold text-xs shadow-md shadow-orange-500/25 flex items-center justify-center gap-2 active:scale-95 transition"
              >
                {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                <span>Save Changes</span>
              </button>
            </div>
          )}
        </div>
        <ConfirmDialog
          open={confirmMakePublic}
          title="Make this community public?"
          message="Everyone will be able to find it, join with one tap and see all of its posts and members."
          confirmLabel="Make public"
          onCancel={() => setConfirmMakePublic(false)}
          onConfirm={() => {
            setConfirmMakePublic(false);
            handleSaveEdit(true);
          }}
        />
      </div>
    );
  }

  const th = thresholdsOf(community);
  const progress = myMember ? medalProgress(myMember.points || 0, myMember.medal, th.silver, th.gold) : null;
  const joinPrimary = !(isMember || isBanned || joinRequestStatus === 'pending');
  const fmtDate = (d: any) => {
    try { return timeAgo(d); } catch { return ''; }
  };

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden bg-white" data-testid="community-screen">
      {/* Floating top bar over the cover */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex h-[60px] items-center justify-between gap-2 px-4">
        <div aria-hidden className={`absolute inset-0 border-b border-divider bg-white transition-opacity duration-200 ${scrolled ? 'opacity-100' : 'opacity-0'}`} />
        <button type="button" onClick={onGoBack} aria-label="Back" className="pointer-events-auto relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/90 text-ink shadow-float backdrop-blur">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <span className={`relative min-w-0 flex-1 truncate text-base font-bold text-ink transition-[opacity,transform] duration-200 ${scrolled ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'}`}>{community.name}</span>
        <div className="pointer-events-auto relative flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setQrType('community');
              setShowQRModal(true);
            }}
            aria-label="Community QR Codes"
            title="Community QR Codes"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-ink shadow-float backdrop-blur"
          >
            <QrCode className="h-5 w-5" />
          </button>
          {currentUser && !lockedForMe && (
            <button type="button" onClick={() => setShareOpen(true)} data-testid="share-community" aria-label="Share community" className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-ink shadow-float backdrop-blur">
              <SendIcon className="h-5 w-5" />
            </button>
          )}
          {!isOwner && isManager && (
            <button
              type="button"
              onClick={() => {
                setIsEditing(true);
                setSettingsTab('members');
              }}
              aria-label="Manage members"
              title="Manage members"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-ink shadow-float backdrop-blur"
            >
              <Settings className="h-5 w-5" />
            </button>
          )}
          {isOwner && (
            <>
              <button type="button" onClick={() => setIsEditing(true)} aria-label="Community Settings" title="Community Settings" className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-ink shadow-float backdrop-blur">
                <Settings className="h-5 w-5" />
              </button>
              <button type="button" onClick={handleDelete} aria-label="Delete community" className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-error shadow-float backdrop-blur">
                <Trash2 className="h-5 w-5" />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain pb-safe" onScroll={(e) => { const v = e.currentTarget.scrollTop > 150; if (v !== scrolled) setScrolled(v); }}>
        {/* Cover */}
        <div className="relative h-52 w-full overflow-hidden bg-navy">
          {community.coverUrl ? (
            <m.img initial={{ scale: 1.08, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.5, ease: EASE }} src={community.coverUrl} alt="Cover" className="h-full w-full object-cover" />
          ) : (
            <div className="h-full w-full bg-[radial-gradient(circle_at_30%_20%,rgba(255,122,0,0.35),transparent_60%)]" />
          )}
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/25 to-transparent" />
        </div>

        {/* Identity card overlapping the cover */}
        <m.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, ease: EASE, delay: 0.05 }} className="relative -mt-8 rounded-t-[28px] bg-white px-5 pt-4">
          <div className="flex items-start gap-3">
            <div className="-mt-10 shrink-0 rounded-[26px] bg-white p-1 shadow-float">
              <Avatar src={community.logoUrl} name={community.name} size={76} rounded="tile" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="flex items-center gap-1.5 text-title font-bold text-ink">
                <span className="truncate">{community.name}</span>
                {community.verified && <VerifiedTick size={18} />}
              </h1>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                {isPrivateComm ? <LockIcon className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
                <span>{isPrivateComm ? 'Private community' : 'Public community'}</span>
                <span aria-hidden>·</span>
                <span className="truncate">{community.category || 'Business'}</span>
              </p>
              {isMember && myMember?.medal && <div className="mt-1"><MedalBadge medal={myMember.medal} small /></div>}
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-1 text-sm text-muted">
              <button type="button" onClick={() => setMembersOpen(true)} data-testid="open-members" className="min-h-9 whitespace-nowrap">
                <strong className="font-semibold text-ink">{(community.memberCount || 1).toLocaleString('en-IN')}</strong> {community.memberCount === 1 ? 'member' : 'members'}
              </button>
              <span aria-hidden>·</span>
              <span className="whitespace-nowrap"><strong className="font-semibold text-ink">{communityPosts.length}</strong> {communityPosts.length === 1 ? 'post' : 'posts'}</span>
            </div>
            <Button
              size="md"
              variant={joinPrimary ? 'primary' : 'secondary'}
              onClick={handleToggleJoin}
              disabled={joinBusy || isBanned || isOwner}
              loading={joinBusy}
              data-testid="join-button"
              className="shrink-0"
            >
              {joinLabel === '+ Join Community' ? 'Join' : joinLabel}
            </Button>
          </div>

          {community.description && <p className="mt-3 text-sm leading-relaxed text-ink">{community.description}</p>}

          {isMember && myMember && progress && (
            <button
              type="button"
              onClick={onOpenRewards}
              disabled={!onOpenRewards}
              data-testid="my-community-rewards"
              className="press-soft mt-4 block w-full rounded-card bg-surface p-4 text-left"
            >
              <div className="flex items-center justify-between">
                <span className="truncate text-sm font-bold text-ink">My progress in {community.name}</span>
                {onOpenRewards && <span className="flex items-center text-xs font-semibold text-accent">Rewards<ChevronRight className="h-4 w-4" /></span>}
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="rounded-input bg-white px-3 py-2">
                  <span className="block text-lg font-bold leading-tight text-ink"><CountUp value={myMember.points || 0} /></span>
                  <span className="text-[11px] text-muted">Points</span>
                </div>
                <div className="rounded-input bg-white px-3 py-2">
                  <span className="flex items-center gap-1 text-lg font-bold leading-tight text-ink"><Flame className="h-4 w-4 fill-accent text-accent" />{myMember.currentStreak || 0}</span>
                  <span className="text-[11px] text-muted">Day streak</span>
                </div>
                <div className="flex items-center gap-1.5 rounded-input bg-white px-2.5 py-2">
                  <MedalIcon level={progress.next || 'gold'} size={24} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold capitalize leading-tight text-ink">{progress.next || 'Gold'}</span>
                    <span className="block truncate text-[10px] text-muted">{progress.next ? `${(progress.next === 'gold' ? th.gold : th.silver).toLocaleString('en-IN')} pts` : 'Top medal'}</span>
                  </span>
                </div>
              </div>
              {/* Bronze / Silver / Gold track, using this community's own thresholds */}
              <div className="relative mx-3 mt-5">
                <ProgressBar pct={Math.min(100, ((myMember.points || 0) / th.gold) * 100)} className="h-1.5" />
                {(['bronze', 'silver', 'gold'] as const).map((lvl) => {
                  const at = lvl === 'bronze' ? 0 : lvl === 'silver' ? (th.silver / th.gold) * 100 : 100;
                  const reached = (myMember.points || 0) >= (lvl === 'bronze' ? 1 : lvl === 'silver' ? th.silver : th.gold);
                  return (
                    <span key={lvl} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white p-0.5" style={{ left: `${at}%` }}>
                      <MedalIcon level={lvl} size={22} dim={!reached} />
                    </span>
                  );
                })}
              </div>
              <div className="mt-3 flex justify-between text-[10px] leading-tight text-muted">
                <span><b className="block font-semibold text-ink">Bronze</b>0 pts</span>
                <span className="text-center"><b className="block font-semibold text-ink">Silver</b>{th.silver.toLocaleString('en-IN')} pts</span>
                <span className="text-right"><b className="block font-semibold text-ink">Gold</b>{th.gold.toLocaleString('en-IN')} pts</span>
              </div>
            </button>
          )}
        </m.section>

        {(joinError || isSuspended) && (
          <div className="space-y-2 px-4 pt-3">
            <ErrorBanner message={joinError} onClose={() => setJoinError(null)} />
            {isSuspended && (
              <div className="rounded-input bg-accent-soft p-3 text-xs font-medium text-ink" data-testid="suspended-banner">
                Your membership is suspended
                {myMember?.suspendedUntil?.toDate ? ` until ${myMember.suspendedUntil.toDate().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}. You can't post or comment here
                until then — your points and medal are safe.
              </div>
            )}
          </div>
        )}

        {/* v3: private community — non-members only see the name, logo, description and lock */}
        {lockedForMe && (
          <div className="p-4" data-testid="community-locked">
            <m.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3 rounded-card bg-surface p-6 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-white text-ink shadow-float">
                <LockIcon className="h-6 w-6" />
              </div>
              <p className="text-base font-bold text-ink">This community is private</p>
              <p className="mx-auto max-w-xs text-sm text-muted">
                {isBanned
                  ? 'You were banned from this community.'
                  : 'Posts and members are visible to members only. Join with an invite link or code from an admin.'}
              </p>
              {!isBanned && (
                <div className="flex flex-col gap-2 pt-1">
                  <Button full arrow icon={<KeyRound className="h-4 w-4" />} onClick={() => (currentUser ? onOpenInviteCode?.() : onOpenAuth())} data-testid="enter-invite-code">
                    I have an invite code
                  </Button>
                  {community.requireApproval && (
                    <Button full variant="outline" onClick={handleToggleJoin} disabled={joinBusy} loading={joinBusy} data-testid="request-to-join">
                      {joinRequestStatus === 'pending' ? 'Requested · tap to cancel' : 'Request to join'}
                    </Button>
                  )}
                </div>
              )}
            </m.div>
          </div>
        )}

        {/* v3.5.0 sub-communities (members of the main community only) */}
        {!lockedForMe && !isBanned && currentUser && isMember && <SubCommunitiesSection community={community} />}

        {!lockedForMe && (<>
        <div className="sticky top-[60px] z-10 mt-3 bg-white">
          <Tabs
            id="community"
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'posts', label: 'Posts' },
              { value: 'deals', label: 'Offers' },
              { value: 'rewards', label: 'Rewards' },
              { value: 'events', label: 'Events' },
              { value: 'about', label: 'About' },
            ]}
          />
        </div>

        <m.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, ease: EASE }}>
        {/* Tab 1: Posts */}
        {tab === 'posts' && (
          <div className="space-y-3 p-4">
            <button type="button" onClick={currentUser ? onOpenCreatePost : onOpenAuth} className="press-soft flex w-full items-center gap-3 rounded-full bg-surface p-1.5 pl-4 text-left">
              <span className="flex-1 truncate text-sm text-muted">Share an announcement in this circle</span>
              <span className="flex h-9 items-center gap-1 rounded-full bg-navy px-4 text-sm font-semibold text-white"><Plus className="h-4 w-4" />Post</span>
            </button>

            {communityPosts.length === 0 ? (
              <EmptyState icon={<Sparkles />} title="No posts yet" text="Be the first to share an announcement here." />
            ) : (
              communityPosts.map((post, i) => (
                <StaggerItem key={post.id} index={i} className="overflow-hidden rounded-card bg-surface" data-community-post={post.id}>
                  <div className="flex items-center gap-3 px-4 pt-3.5">
                    <PostAuthorAvatar post={post} size={38} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">
                        {community.name}
                        {post.authorId === community.ownerId && <span className="ml-1.5 rounded-full bg-accent px-1.5 py-[1px] align-middle text-[10px] font-bold uppercase tracking-wide text-white">Owner</span>}
                      </p>
                      <p className="truncate text-xs text-muted">{post.authorUsername ? `@${post.authorUsername} · ` : ''}{fmtDate((post as any).createdAt ?? post.timestamp)}</p>
                    </div>
                    {(isOwner || isManager) && post.authorId !== currentUser?.uid && (
                      <button type="button" onClick={() => setModDeletePost(post)} data-testid="mod-delete-post" aria-label="Remove post" className="flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-error">
                        <Trash2 className="h-3.5 w-3.5" /> Remove post
                      </button>
                    )}
                  </div>
                  {post.content && (
                    <div
                      className="cursor-pointer no-press"
                      data-testid="community-post-open"
                      onClick={(e) => onOpenPost?.(post, communityPosts, (e.currentTarget.closest('[data-community-post]') as HTMLElement | null)?.getBoundingClientRect())}
                    >
                      <CaptionBlock text={post.content} className="px-4 pt-2" />
                    </div>
                  )}
                  <div className="px-3 pb-3 pt-2.5">
                    <PostMedia post={post} dots onOpen={onOpenPost ? () => onOpenPost(post, communityPosts) : undefined} />
                  </div>
                </StaggerItem>
              ))
            )}
          </div>
        )}

        {/* Tab 2: Deals & Offers */}
        {tab === 'deals' && (
          <div className="space-y-3 p-4">
            {communityOffers.length === 0 ? (
              <EmptyState icon={<Tag />} title="No offers right now" text="Check back soon for deals from this circle." />
            ) : (
              communityOffers.map((deal, i) => (
                <StaggerItem key={deal.id} index={i} className="space-y-2 rounded-card bg-surface p-4">
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-accent px-2.5 py-1 text-xs font-bold text-white">{deal.discountPercent}% OFF</span>
                    <span className="text-xs text-muted">Expires {deal.expiresAt}</span>
                  </div>
                  <h3 className="text-base font-semibold text-ink">{deal.title}</h3>
                  <p className="text-sm text-muted">{deal.description}</p>
                  <div className="flex items-center justify-between border-t border-divider pt-3">
                    <span className="rounded-lg border border-dashed border-accent px-2.5 py-1 text-sm font-bold tracking-wider text-ink">{deal.code}</span>
                    <Button
                      size="sm"
                      onClick={() => {
                        navigator.clipboard.writeText(deal.code);
                        toast(`Copied discount code ${deal.code}`, 'success');
                      }}
                    >
                      Use offer
                    </Button>
                  </div>
                </StaggerItem>
              ))
            )}
          </div>
        )}

        {/* Tab 3: Rewards */}
        {tab === 'rewards' && (
          <div className="space-y-3 p-4">
            {communityRewards.length === 0 ? (
              <EmptyState icon={<Award />} title="No rewards yet" text="This business hasn't set up its rewards catalog yet." />
            ) : (
              communityRewards.map((reward, i) => (
                <StaggerItem key={reward.id} index={i} className="flex items-center gap-3 rounded-card bg-surface p-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"><Award className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold text-ink">{reward.title}</h3>
                    <p className="line-clamp-2 text-xs text-muted">{reward.description}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="block text-sm font-bold text-ink">{reward.pointsCost.toLocaleString('en-IN')}</span>
                    <span className="text-[10px] font-semibold uppercase text-muted">{reward.badge || 'pts'}</span>
                  </div>
                </StaggerItem>
              ))
            )}
          </div>
        )}

        {/* Tab 4: Events */}
        {tab === 'events' && (
          <div className="space-y-3 p-4">
            {communityEvents.length === 0 ? (
              <EmptyState icon={<Calendar />} title="No upcoming events" text="Events from this circle will show up here." />
            ) : (
              communityEvents.map((event, i) => (
                <StaggerItem key={event.id} index={i} className="space-y-1.5 rounded-card bg-surface p-4">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-accent">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>{event.date}</span>
                  </div>
                  <h3 className="text-base font-semibold text-ink">{event.title}</h3>
                  <p className="text-sm text-muted">{event.description}</p>
                  {event.location && <p className="flex items-center gap-1 text-xs text-muted"><MapPin className="h-3.5 w-3.5" />{event.location}</p>}
                </StaggerItem>
              ))
            )}
          </div>
        )}

        {/* Tab 5: About & Check-In Rewards Info */}
        {tab === 'about' && (
          <div className="space-y-3 p-4">
            <div className="space-y-2 rounded-card bg-surface p-4">
              <h4 className="text-base font-semibold text-ink">About {community.name}</h4>
              <p className="text-sm leading-relaxed text-muted">{community.description || 'Welcome to our circle!'}</p>
              <div className="space-y-1.5 border-t border-divider pt-3 text-sm text-ink">
                {community.location && <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-muted" />{community.location}</p>}
                {community.website && <p className="flex items-center gap-2 truncate"><Globe className="h-4 w-4 text-muted" />{community.website}</p>}
                {community.phone && <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-muted" />{community.phone}</p>}
                <p className="text-xs text-muted"><strong className="font-semibold text-ink">Rules:</strong> {community.rules || 'Be supportive and respectful.'}</p>
              </div>
            </div>

            <div className="space-y-3 rounded-card bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-base font-semibold text-ink">
                  <Flame className="h-4 w-4 fill-accent text-accent" />
                  Visit streak rewards
                </h4>
                <span className="whitespace-nowrap text-xs font-semibold text-accent">+{community.checkInSettings?.pointsPerCheckIn || 10} pts / visit</span>
              </div>
              <p className="text-xs text-muted">Visit this business, scan their Check-In QR, and earn streak points and milestone gifts.</p>
              <div className="divide-y divide-divider rounded-input bg-white">
                {(community.checkInSettings?.milestones || defaultMilestones).map((ms) => (
                  <div key={ms.day} className="flex items-center justify-between px-3 py-2.5 text-sm">
                    <span className="font-semibold text-ink">Day {ms.day}</span>
                    <span className="truncate pl-3 text-muted">{ms.reward}</span>
                  </div>
                ))}
              </div>
              {isOwner && (
                <Button full variant="outline" onClick={() => setIsEditing(true)}>Customize Check-In Rewards</Button>
              )}
            </div>
          </div>
        )}
        </m.div>
        </>)}
      </div>

      <MembersSheet community={community} open={membersOpen} canView={!!currentUser && (!isPrivateComm || isMember)} onClose={() => setMembersOpen(false)} onOpenProfile={onOpenProfile} />
      <ShareToChatSheet payload={shareOpen ? { kind: 'community', community } : null} onClose={() => setShareOpen(false)} />
      <ConfirmDialog
        open={!!modDeletePost}
        title="Remove this post?"
        message="It will be deleted for everyone and recorded in the moderation log."
        confirmLabel="Remove"
        danger
        onCancel={() => setModDeletePost(null)}
        onConfirm={async () => {
          const p = modDeletePost;
          setModDeletePost(null);
          if (!p) return;
          try {
            await moderatorDeletePost({ postId: p.id });
            setPrivatePosts((list) => list.filter((x) => x.id !== p.id));
          } catch (err: any) {
            setJoinError(err?.message || 'Could not remove the post.');
          }
        }}
      />
      <ConfirmDialog
        open={confirmLeave}
        title={`Leave ${community.name}?`}
        message={isPrivateComm ? 'This community is invite-only — you would need a new invite to come back. Your points are kept.' : 'You can join again anytime. Your points are kept.'}
        confirmLabel="Leave"
        danger
        onCancel={() => setConfirmLeave(false)}
        onConfirm={doLeave}
      />
      {/* Community QR & Check-In QR sheet */}
      <BottomSheet open={showQRModal} onClose={() => setShowQRModal(false)} title={qrType === 'community' ? 'Community QR' : 'Check-In QR'}>
        <div className="space-y-4 px-5 pb-5">
          <p className="-mt-1 text-center text-sm text-muted">{community.name}</p>
          {isOwner && (
            <SegmentedControl
              id="community-qr"
              value={qrType}
              onChange={setQrType}
              options={[
                { value: 'community', label: 'Community QR' },
                { value: 'checkin', label: 'Check-In QR' },
              ]}
            />
          )}
          <div className="flex flex-col items-center rounded-card border border-divider bg-white p-4">
            {qrDataUrl ? (
              <m.img key={qrDataUrl} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} src={qrDataUrl} alt="QR Code" className="h-56 w-56 object-contain" />
            ) : (
              <Skeleton className="h-56 w-56 rounded-tile" />
            )}
            <span className="mt-2 text-sm font-semibold text-ink">{qrType === 'community' ? `@${community.handle}` : 'Store Check-In'}</span>
            <span className="text-[11px] text-subtle">{qrType === 'community' ? `bizmunity://community/${community.id}` : `bizmunity://checkin/${community.id}`}</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {[
              { label: copied ? 'Copied' : 'Share', icon: copied ? <Check className="h-5 w-5 text-success" /> : <Share2 className="h-5 w-5" />, onClick: handleShareQR },
              { label: 'Download', icon: <Download className="h-5 w-5" />, onClick: handleDownloadQR },
              { label: saved ? 'Saved' : 'Save', icon: saved ? <Check className="h-5 w-5 text-success" /> : <Bookmark className="h-5 w-5" />, onClick: handleSaveQR },
            ].map((a) => (
              <button key={a.label} type="button" onClick={a.onClick} className="flex h-16 flex-col items-center justify-center gap-1 rounded-input bg-surface text-xs font-semibold text-ink">
                {a.icon}
                <span>{a.label}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setShowQRModal(false);
                onOpenScanner?.();
              }}
              className="flex h-16 flex-col items-center justify-center gap-1 rounded-input bg-accent text-xs font-semibold text-white"
            >
              <Scan className="h-5 w-5" />
              <span>Scan</span>
            </button>
          </div>
          {isOwner && qrType === 'checkin' && (
            <Button full variant="ghost" onClick={handleRegenerateCheckIn} disabled={regenerating} icon={<RefreshCw className={`h-4 w-4 ${regenerating ? 'animate-spin' : ''}`} />}>
              Regenerate Check-In QR
            </Button>
          )}
        </div>
      </BottomSheet>
    </div>
  );
};
