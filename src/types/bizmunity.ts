export interface UserProfile {
  id: string;
  uid: string;
  username: string;
  name: string;
  email: string;
  phone?: string;
  bio?: string;
  avatar?: string;
  followersCount: number;
  followingCount: number;
  joinedCommunitiesCount: number;
  createdCommunitiesCount: number;
  loyaltyPoints: number;
  badge?: string;
  streakDays?: number;
  lastActiveDate?: string;
  website?: string;
  location?: string;
  /** v3: private account (followers-only content). Missing = public. Business accounts are always public. */
  isPrivate?: boolean;
  /** v3: 'business' once the user owns a community (set by the server). Missing = personal. */
  accountType?: 'personal' | 'business';
  /** v3: points earned before per-community tracking; kept read-only (see migration). */
  legacyPoints?: number;
  lastSeenAt?: any;
  showActivityStatus?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CommunityType = 'public' | 'private';
export type MedalLevel = 'bronze' | 'silver' | 'gold';
export type CommunityRole = 'owner' | 'manager' | 'member';
export type MemberStatus = 'active' | 'suspended' | 'kicked' | 'banned' | 'left';
export type StreakType = 'daily' | 'weekly' | 'per-visit';

export interface VipPerk {
  title: string;
  description: string;
}

export interface EngagementPoints {
  post: number;
  comment: number;
  join: number;
}

export interface CommunityMember {
  uid: string;
  communityId: string;
  role: CommunityRole;
  status: MemberStatus;
  suspendedUntil?: any;
  points: number;
  currentStreak: number;
  longestStreak: number;
  lastScanAt?: any;
  lastScanDate?: string;
  medal?: MedalLevel | null;
  medalHistory?: { medal: MedalLevel; at: string; points: number }[];
  totalVisits: number;
  name?: string;
  username?: string;
  avatar?: string;
  joinedAt?: string;
}

/** Mirror of the member doc under users/{uid}/memberships/{communityId} (server-written). */
export interface Membership extends CommunityMember {
  communityName: string;
  communityHandle?: string;
  communityLogo?: string;
  communityType?: CommunityType;
  silverThreshold?: number;
  goldThreshold?: number;
}

export interface CommunityInvite {
  id: string;
  communityId: string;
  code: string;
  createdBy: string;
  expiresAt?: any;
  maxUses?: number | null;
  usesCount: number;
  revoked: boolean;
  createdAt?: any;
}

export interface JoinRequest {
  id: string;
  uid: string;
  name?: string;
  username?: string;
  avatar?: string;
  status: 'pending' | 'approved' | 'declined';
  createdAt?: any;
}

export interface ModerationLogEntry {
  id: string;
  actorId: string;
  actorName?: string;
  targetId: string;
  targetName?: string;
  action: 'kick' | 'suspend' | 'ban' | 'unsuspend' | 'make_manager' | 'remove_manager' | 'delete_post' | 'delete_comment';
  reason?: string;
  duration?: number | null;
  createdAt?: any;
}

export interface PointsHistoryEntry {
  id: string;
  type: 'scan' | 'streak_bonus' | 'post' | 'comment' | 'join' | 'redeem' | 'migration' | 'ban_reset';
  points: number;
  balance?: number;
  description: string;
  createdAt?: any;
}

export interface Community {
  id: string;
  name: string;
  handle: string;
  description: string;
  category: string;
  logoUrl?: string;
  coverUrl?: string;
  ownerId: string;
  ownerName?: string;
  ownerAvatar?: string;
  memberCount: number;
  followerCount: number;
  rules?: string;
  verified?: boolean;
  location?: string;
  website?: string;
  phone?: string;
  maxDailyCheckIns?: number;
  checkInRewardDays?: number;
  checkInRewardDesc?: string;
  postsCount?: number;
  offersCount?: number;
  rewardsCount?: number;
  viewsCount?: number;
  checkInSettings?: CheckInSettings;
  /** v3 privacy. Missing = 'public'. */
  type?: CommunityType;
  isHidden?: boolean;
  requireApproval?: boolean;
  managerIds?: string[];
  /** v3 medals (defaults 10,000 / 25,000). */
  silverThreshold?: number;
  goldThreshold?: number;
  vipPerks?: VipPerk[];
  engagementPoints?: EngagementPoints;
  createdAt: string;
  updatedAt: string;
}

export interface CheckInMilestone {
  day: number;
  reward: string;
  bonusPoints?: number;
}

export interface CheckInSettings {
  enabled: boolean;
  pointsPerCheckIn: number;
  maxDailyCheckIns?: number;
  checkInRewardDays?: number;
  checkInRewardDesc?: string;
  streakProtection?: boolean;
  milestones: CheckInMilestone[];
  checkInCode: string;
  /** v3: how the streak counts. Missing = 'daily' (the original behaviour). */
  streakType?: StreakType;
}

export interface CommunityAnalytics {
  communityId: string;
  totalViews: number;
  totalFollowers: number;
  totalPosts: number;
  totalCheckins: number;
  totalOffers: number;
  totalRewards: number;
  totalPointsAwarded: number;
  totalRedemptions: number;
  weeklyGrowth: number;
  updatedAt?: string;
}

export interface CheckInRecord {
  id: string;
  userId: string;
  communityId: string;
  communityName: string;
  streak: number;
  pointsEarned: number;
  milestoneReward?: string;
  dateStr: string;
  timestamp: string;
}

export type QRType = 'user' | 'community' | 'checkin' | 'invite';

export interface UserQRPayload {
  type: 'user';
  userId: string;
  username: string;
  name: string;
  profileRef: string;
  timestamp?: number;
}

export interface CommunityQRPayload {
  type: 'community';
  communityId: string;
  name: string;
  handle: string;
  url: string;
  timestamp?: number;
}

export interface CheckInQRPayload {
  type: 'checkin';
  communityId: string;
  name: string;
  checkInCode: string;
  pointsPerCheckIn?: number;
  timestamp?: number;
}

export interface InviteQRPayload {
  type: 'invite';
  communityId: string;
  name: string;
  code: string;
  timestamp?: number;
}

export type BizmunityQRPayload = UserQRPayload | CommunityQRPayload | CheckInQRPayload | InviteQRPayload;

export interface PostImage {
  url: string;
  thumbUrl?: string;
  width?: number;
  height?: number;
  path?: string;
  thumbPath?: string;
}

export type PostVisibility = 'public' | 'followers' | 'community';

export type PostType = 'text' | 'image' | 'video' | 'announcement' | 'offer' | 'event';

export interface Post {
  id: string;
  authorId: string;
  ownerId?: string;
  authorName: string;
  authorUsername: string;
  authorAvatar?: string;
  authorRole?: string;
  communityId?: string;
  communityName?: string;
  content: string;
  mediaUrls?: string[];
  /** v3 carousel: 1–5 images. Older posts use mediaUrls / imageUrl instead. */
  images?: PostImage[];
  imageUrl?: string;
  /** v3.5.0 Post Editor: the post's ratio box and its exported size. Missing on older posts. */
  aspectRatio?: '4:5' | '9:16' | '16:9';
  width?: number;
  height?: number;
  /** v3.5.0: copy of the community logo (first paint only; communities/{id}.logoUrl is the source of truth) */
  communityLogoUrl?: string;
  /** v3: who can read the post (set from the community type / author privacy). Missing = public. */
  visibility?: PostVisibility;
  type: PostType;
  likesCount: number;
  commentsCount: number;
  savesCount: number;
  sharesCount?: number;
  pinned?: boolean;
  archived?: boolean;
  isLiked?: boolean;
  isSaved?: boolean;
  tag?: string;
  timestamp?: number | string;
  eventDetails?: {
    date: string;
    time?: string;
    location: string;
    title: string;
  };
  offerDetails?: {
    code: string;
    discount?: string;
    discountPercent: number;
    expiresAt: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface Comment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar?: string;
  content: string;
  parentCommentId?: string;
  communityId?: string;
  likesCount: number;
  isLiked?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  actorId: string;
  actorName: string;
  actorUsername: string;
  actorAvatar?: string;
  type:
    | 'like'
    | 'comment'
    | 'follow'
    | 'community_update'
    | 'offer'
    | 'reward'
    | 'announcement'
    | 'follow_request'
    | 'follow_accepted'
    | 'community_invite'
    | 'join_request'
    | 'moderation'
    | 'medal'
    | 'message';
  data?: Record<string, any>;
  title: string;
  message: string;
  targetId?: string;
  read: boolean;
  createdAt: string;
}

export interface Offer {
  id: string;
  businessId: string;
  communityId?: string;
  communityName?: string;
  title: string;
  discountPercent: number;
  description: string;
  code: string;
  expiresAt: string;
  active: boolean;
  createdAt: string;
}

export interface Reward {
  id: string;
  businessId: string;
  communityId?: string;
  communityName?: string;
  title: string;
  pointsCost: number;
  description: string;
  badge?: string;
  active: boolean;
  createdAt: string;
}

export interface RewardHistory {
  id: string;
  userId: string;
  rewardId: string;
  rewardTitle: string;
  pointsSpent: number;
  redeemedAt: string;
  status: 'active' | 'used' | 'expired';
}

export interface EventItem {
  id: string;
  communityId: string;
  communityName?: string;
  organizerId: string;
  title: string;
  date: string;
  location: string;
  description: string;
  rsvpCount: number;
  isRsvped?: boolean;
  createdAt: string;
}

// ===================== v3: Direct messages =====================
export type MessageType = 'text' | 'emoji' | 'image' | 'post' | 'community' | 'invite' | 'system';

export interface Chat {
  id: string;
  type: 'direct';
  participants: string[];
  participantInfo?: Record<string, { name: string; username?: string; avatar?: string; isBusiness?: boolean }>;
  lastMessage?: { text: string; senderId: string; type: MessageType; createdAt?: any } | null;
  lastMessageAt?: any;
  unreadCount?: Record<string, number>;
  isRequest: boolean;
  requestStatus: 'none' | 'pending' | 'accepted' | 'declined';
  requestFrom?: string | null;
  mutedBy?: string[];
  deletedFor?: Record<string, any>;
  lastReadAt?: Record<string, any>;
  lastDeliveredAt?: Record<string, any>;
  typing?: Record<string, any>;
  createdBy: string;
  createdAt?: any;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  type: MessageType;
  text?: string;
  mediaUrl?: string;
  mediaWidth?: number;
  mediaHeight?: number;
  sharedPost?: { id: string; content: string; authorName: string; image?: string; imageCount?: number; communityId?: string; communityName?: string } | null;
  sharedCommunity?: { id: string; name: string; handle?: string; logoUrl?: string; type?: CommunityType } | null;
  replyTo?: { id: string; text: string; senderId: string } | null;
  invite?: { communityId: string; code: string } | null;
  reactions?: Record<string, string>;
  seenBy?: string[];
  deletedFor?: string[];
  isUnsent?: boolean;
  createdAt?: any;
}

export interface FollowEdge {
  id: string;
  followerId: string;
  targetId: string;
  targetType: 'user';
  status?: 'pending' | 'accepted';
  createdAt: string;
}
