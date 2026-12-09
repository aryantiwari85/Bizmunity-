/**
 * Bizmunity Cloud Functions (v3). Region: asia-south1 (same as Firestore).
 * Everything that changes points, streaks, medals, memberships, roles or counters runs here,
 * so the app can't give itself points or skip the rules.
 */
import { setGlobalOptions } from 'firebase-functions/v2';
setGlobalOptions({ region: 'asia-south1', maxInstances: 10 });

export {
  joinCommunity, leaveCommunity, requestToJoin, cancelJoinRequest, respondJoinRequest,
  createInvite, revokeInvite, redeemInvite, inviteUser, setManager, moderateMember,
  moderatorDeletePost, moderatorDeleteComment,
} from './community';
export { checkIn, redeemReward } from './rewards';
export {
  onLikeCreated, onLikeDeleted, onSaveCreated, onSaveDeleted, onCommentCreated, onCommentDeleted,
  onPostCreated, onPostDeleted, onFollowWritten, onBlockCreated, onUserUpdated, onCommunityCreated,
  onCommunityUpdated, onChatMessageCreated,
} from './triggers';
// v3.5.0 sub-communities (backstop triggers; the app works without them)
export { onSubNotificationWritten, onSubParentMemberWritten, onSubParentCommunityDeleted, onSubCommunityDeleted } from './subCommunities';
