/**
 * v3.5.0 sub-communities (connected to a main community).
 *
 * Firestore layout (all written client-side under security rules; no Cloud Function needed):
 *   subCommunities/{subId}                       SubCommunity
 *   subCommunities/{subId}/subMembers/{uid}      SubMember   (named subMembers, not members, so a
 *                                                 collection-group query never mixes them with
 *                                                 communities/{cid}/members)
 *   subCommunities/{subId}/messages/{id}         SubMessage
 *   subCommunities/{subId}/announcements/{id}    SubAnnouncement
 *   subCommunities/{subId}/offers/{id}           SubOffer
 *   subInviteCodes/{CODE}                        SubInviteCode (get-only for signed-in users)
 *   communities/{cid}.subCommunityCount / .lastSubCommunityId / .subCommunityCreatorIds
 */
export type SubType = 'public' | 'private';
export type SubRole = 'owner' | 'manager' | 'member';
export type SubStatus = 'active' | 'invited' | 'requested' | 'removed' | 'left';

export interface PinnedMessage {
  id: string;
  text: string;
  senderName: string;
}

export interface SubCommunity {
  id: string;
  parentCommunityId: string;
  parentName?: string;
  name: string;
  description: string;
  /** optional; the UI falls back to the parent community's logo */
  logoUrl?: string | null;
  type: SubType;
  createdBy: string;
  createdAt?: any;
  updatedAt?: any;
  memberCount: number;
  memberCountBy?: string;
  pinnedMessage?: PinnedMessage | null;
  /** private sub-communities: the code behind the invite link / QR */
  inviteCode?: string | null;
  /** set while the owner is deleting it */
  deleting?: boolean;
}

export interface SubMember {
  uid: string;
  subId: string;
  parentCommunityId: string;
  role: SubRole;
  status: SubStatus;
  joinedAt?: any;
  invitedBy?: string | null;
  notificationsMuted?: boolean;
  /** members muted by an admin cannot send chat messages until this time */
  chatMutedUntil?: any;
  name?: string;
  username?: string;
  avatar?: string;
  viaCode?: string;
  removedVia?: 'sub' | 'parent';
  removedReason?: string;
  removedBy?: string;
  updatedAt?: any;
}

export interface SubMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  type: 'text' | 'image';
  text: string;
  imageUrl?: string;
  replyTo?: { id: string; text: string; senderName: string } | null;
  createdAt?: any;
}

export interface SubAnnouncement {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  imageUrl?: string;
  reactions: Record<string, string>;
  createdAt?: any;
}

export interface SubOffer {
  id: string;
  title: string;
  description: string;
  imageUrl?: string;
  validTill: any;
  code?: string;
  createdBy: string;
  createdAt?: any;
}

export interface SubInviteCode {
  subId: string;
  parentCommunityId: string;
  subName: string;
  ownerId: string;
  createdBy: string;
  createdAt?: any;
}

export type SubNotificationType = 'sub_invite' | 'sub_join_request' | 'sub_announcement' | 'sub_offer' | 'sub_message' | 'sub_update';
export const SUB_NOTIFICATION_TYPES: SubNotificationType[] = ['sub_invite', 'sub_join_request', 'sub_announcement', 'sub_offer', 'sub_message', 'sub_update'];
