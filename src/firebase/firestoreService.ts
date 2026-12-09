import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  increment,
  serverTimestamp,
  runTransaction,
  Unsubscribe,
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from './config';
import {
  Community,
  Post,
  Comment,
  NotificationItem,
  Offer,
  Reward,
  RewardHistory,
  EventItem,
  CheckInSettings,
  CheckInMilestone,
  CheckInRecord,
  UserProfile,
} from '../types/bizmunity';
import { calculateCheckInStreak } from '../utils/bizmunityLogic';
import { joinCommunityCall, leaveCommunityCall, checkInCall, redeemRewardCall } from './communityService';
import { PostImage, PostVisibility } from '../types/bizmunity';

// ==========================================
// NOTIFICATIONS
// ==========================================

export async function sendNotification(
  userId: string,
  type: NotificationItem['type'],
  title: string,
  message: string,
  targetId?: string
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid === userId) return; // Don't notify self

  const notifRef = collection(db, 'notifications');
  try {
    await addDoc(notifRef, {
      userId,
      actorId: auth.currentUser.uid,
      actorName: auth.currentUser.displayName || 'A Bizmunity User',
      actorUsername: auth.currentUser.displayName?.toLowerCase().replace(/\s+/g, '_') || 'user',
      actorAvatar: auth.currentUser.photoURL || '',
      type,
      title,
      message,
      targetId: targetId || '',
      read: false,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('Failed to send notification:', err);
  }
}

export function subscribeUserNotifications(
  userId: string,
  callback: (notifications: NotificationItem[]) => void
): Unsubscribe {
  if (!userId) {
    callback([]);
    return () => {};
  }

  const q = query(
    collection(db, 'notifications'),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(40)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as NotificationItem));
      callback(items);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'notifications');
    }
  );
}

export async function markNotificationAsRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsAsRead(notifications: NotificationItem[]): Promise<void> {
  try {
    const unread = notifications.filter((n) => !n.read);
    await Promise.all(unread.map((n) => updateDoc(doc(db, 'notifications', n.id), { read: true })));
  } catch (err) {
    console.error('Error marking all as read:', err);
  }
}

// ==========================================
// COMMUNITIES
// ==========================================

export async function checkCommunityHandleAvailable(handle: string): Promise<boolean> {
  const cleanHandle = handle.trim().replace(/^@/, '').toLowerCase();
  if (!cleanHandle || cleanHandle.length < 2) return false;
  try {
    const q = query(collection(db, 'communities'), where('handle', '==', cleanHandle), limit(1));
    const snap = await getDocs(q);
    return snap.empty;
  } catch (err) {
    console.error('Error checking handle availability:', err);
    return true;
  }
}

export async function createCommunity(
  name: string,
  handle: string,
  description: string,
  category: string,
  logoUrl?: string,
  coverUrl?: string,
  rules?: string,
  customCheckInSettings?: Partial<CheckInSettings>,
  extraDetails?: {
    location?: string;
    website?: string;
    phone?: string;
    maxDailyCheckIns?: number;
    checkInRewardDays?: number;
    checkInRewardDesc?: string;
  },
  privacy?: {
    type?: 'public' | 'private';
    isHidden?: boolean;
    requireApproval?: boolean;
  }
): Promise<Community> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to create a community.');

  const cleanHandle = handle.trim().replace(/^@/, '').toLowerCase();
  const commRef = doc(collection(db, 'communities'));

  const defaultMilestones = [
    { day: 3, reward: '30 Bonus Points', bonusPoints: 30 },
    { day: 5, reward: 'Free Coffee' },
    { day: 10, reward: '100 Bonus Points', bonusPoints: 100 },
    { day: 15, reward: '20% Discount' },
    { day: 30, reward: 'Premium Reward', bonusPoints: 200 },
  ];

  const newComm: Community = {
    id: commRef.id,
    name,
    handle: cleanHandle,
    description,
    category,
    logoUrl: logoUrl || '',
    coverUrl: coverUrl || '',
    ownerId: user.uid,
    ownerName: user.displayName || 'Community Founder',
    ownerAvatar: user.photoURL || '',
    memberCount: 1,
    followerCount: 0,
    postsCount: 0,
    offersCount: 0,
    rewardsCount: 0,
    viewsCount: 0,
    location: extraDetails?.location || '',
    website: extraDetails?.website || '',
    phone: extraDetails?.phone || '',
    maxDailyCheckIns: extraDetails?.maxDailyCheckIns ?? 1,
    checkInRewardDays: extraDetails?.checkInRewardDays,
    checkInRewardDesc: extraDetails?.checkInRewardDesc,
    rules: rules || 'Be respectful, support fellow members, and keep content business-focused.',
    checkInSettings: {
      enabled: customCheckInSettings?.enabled !== undefined ? customCheckInSettings.enabled : true,
      pointsPerCheckIn: customCheckInSettings?.pointsPerCheckIn ?? 10,
      maxDailyCheckIns: extraDetails?.maxDailyCheckIns ?? 1,
      checkInRewardDays: extraDetails?.checkInRewardDays,
      checkInRewardDesc: extraDetails?.checkInRewardDesc,
      streakProtection: customCheckInSettings?.streakProtection ?? false,
      checkInCode:
        customCheckInSettings?.checkInCode ||
        `CHK_${commRef.id.substring(0, 6).toUpperCase()}_${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
      milestones: customCheckInSettings?.milestones || defaultMilestones,
      streakType: customCheckInSettings?.streakType || 'daily',
    },
    // v3: privacy + medals (defaults: public, Silver 10,000 / Gold 25,000)
    type: privacy?.type === 'private' ? 'private' : 'public',
    isHidden: privacy?.type === 'private' ? !!privacy?.isHidden : false,
    requireApproval: privacy?.type === 'private' ? !!privacy?.requireApproval : false,
    managerIds: [],
    silverThreshold: 10000,
    goldThreshold: 25000,
    vipPerks: [],
    engagementPoints: { post: 20, comment: 5, join: 15 },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  try {
    // The owner's member record, counts and business-account flag are created by the
    // onCommunityCreated Cloud Function (members can't be written from the app).
    await setDoc(commRef, newComm);

    // Initialize Community Analytics document
    await setDoc(doc(db, 'communityAnalytics', newComm.id), {
      communityId: newComm.id,
      totalViews: 0,
      totalFollowers: 0,
      totalPosts: 0,
      totalCheckins: 0,
      totalOffers: 0,
      totalRewards: 0,
      totalPointsAwarded: 0,
      totalRedemptions: 0,
      weeklyGrowth: 0,
      updatedAt: new Date().toISOString(),
    });

    return newComm;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'communities');
  }
}

export async function updateCommunity(
  communityId: string,
  updates: Partial<Community>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'communities', communityId), {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communities/${communityId}`);
  }
}

export async function deleteCommunity(communityId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'communities', communityId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `communities/${communityId}`);
  }
}

export async function joinCommunity(communityId: string, _communityName?: string): Promise<void> {
  // v3: server-side (Cloud Function) so membership and join points can't be forged.
  await joinCommunityCall({ communityId });
}

export async function leaveCommunity(communityId: string): Promise<void> {
  await leaveCommunityCall({ communityId });
}

export async function followCommunity(communityId: string, communityName?: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to follow this community.');

  const followDocId = `${communityId}_${user.uid}`;
  const followRef = doc(db, 'communityFollowers', followDocId);
  const commRef = doc(db, 'communities', communityId);
  const analyticsRef = doc(db, 'communityAnalytics', communityId);

  try {
    await runTransaction(db, async (txn) => {
      const snap = await txn.get(followRef);
      if (snap.exists()) return;

      txn.set(followRef, {
        id: followDocId,
        communityId,
        userId: user.uid,
        userName: user.displayName || 'Member',
        userAvatar: user.photoURL || '',
        followedAt: new Date().toISOString(),
      });

      txn.update(commRef, {
        followerCount: increment(1),
        updatedAt: new Date().toISOString(),
      });

      const analyticsSnap = await txn.get(analyticsRef);
      if (analyticsSnap.exists()) {
        txn.update(analyticsRef, {
          totalFollowers: increment(1),
          updatedAt: new Date().toISOString(),
        });
      }
    });

    const commSnap = await getDoc(commRef);
    if (commSnap.exists()) {
      sendNotification(
        commSnap.data().ownerId,
        'follow',
        'New Community Follower',
        `${user.displayName || 'A member'} followed ${communityName || 'your community'}!`,
        communityId
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `communityFollowers/${followDocId}`);
  }
}

export async function unfollowCommunity(communityId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;

  const followDocId = `${communityId}_${user.uid}`;
  const followRef = doc(db, 'communityFollowers', followDocId);
  const commRef = doc(db, 'communities', communityId);
  const analyticsRef = doc(db, 'communityAnalytics', communityId);

  try {
    await runTransaction(db, async (txn) => {
      const snap = await txn.get(followRef);
      if (!snap.exists()) return;

      txn.delete(followRef);
      txn.update(commRef, {
        followerCount: increment(-1),
        updatedAt: new Date().toISOString(),
      });

      const analyticsSnap = await txn.get(analyticsRef);
      if (analyticsSnap.exists()) {
        txn.update(analyticsRef, {
          totalFollowers: increment(-1),
          updatedAt: new Date().toISOString(),
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `communityFollowers/${followDocId}`);
  }
}

export function subscribeUserCommunityFollows(
  userId: string,
  callback: (followedIds: Set<string>) => void
): Unsubscribe {
  if (!userId) {
    callback(new Set());
    return () => {};
  }

  const q = query(collection(db, 'communityFollowers'), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const set = new Set<string>();
      snapshot.docs.forEach((d) => {
        const commId = d.data().communityId;
        if (commId) set.add(commId);
      });
      callback(set);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'communityFollowers');
    }
  );
}

export function subscribeCommunityAnalytics(
  communityId: string,
  callback: (analytics: any | null) => void
): Unsubscribe {
  if (!communityId) {
    callback(null);
    return () => {};
  }
  const ref = doc(db, 'communityAnalytics', communityId);
  return onSnapshot(
    ref,
    (snapshot) => {
      if (snapshot.exists()) {
        callback({ id: snapshot.id, ...snapshot.data() });
      } else {
        callback(null);
      }
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, `communityAnalytics/${communityId}`);
    }
  );
}

export async function recordCommunityView(communityId: string): Promise<void> {
  if (!communityId) return;
  try {
    const commRef = doc(db, 'communities', communityId);
    const analyticsRef = doc(db, 'communityAnalytics', communityId);
    await updateDoc(commRef, { viewsCount: increment(1) }).catch(() => {});
    await updateDoc(analyticsRef, { totalViews: increment(1) }).catch(() => {});
  } catch (err) {
    console.warn('Failed to record community view:', err);
  }
}

export function subscribeCommunities(callback: (communities: Community[]) => void): Unsubscribe {
  const q = query(collection(db, 'communities'), orderBy('memberCount', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Community));
      callback(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'communities');
    }
  );
}

export function subscribeUserJoinedCommunities(
  userId: string,
  callback: (communityIds: string[]) => void
): Unsubscribe {
  if (!userId) {
    callback([]);
    return () => {};
  }
  // v3: users/{uid}/memberships is the server-maintained list of current memberships.
  return onSnapshot(
    collection(db, 'users', userId, 'memberships'),
    (snapshot) => {
      const ids = snapshot.docs
        .filter((d) => ['active', 'suspended'].includes((d.data() as any).status || 'active'))
        .map((d) => d.id);
      callback(ids);
    },
    (err) => {
      console.warn('memberships subscription failed', err);
      callback([]);
    }
  );
}

// ==========================================
// POSTS & FEED
// ==========================================

export function newPostId(): string {
  return doc(collection(db, 'posts')).id;
}

export type PostExtra = {
  eventDetails?: Post['eventDetails'];
  offerDetails?: Post['offerDetails'];
  tag?: string;
};

/**
 * The full Firestore document of a published post (v3.3.0: status "published").
 * Used by createPost (text-only / old path) and by the background upload queue when the
 * last photo is verified.
 */
export function buildPostData(
  user: { uid: string; displayName?: string | null; photoURL?: string | null },
  postId: string,
  content: string,
  type: Post['type'] = 'text',
  images: PostImage[] = [],
  communityId?: string,
  communityName?: string,
  extra?: PostExtra,
  options?: {
    visibility?: PostVisibility;
    authorName?: string;
    authorUsername?: string;
    authorAvatar?: string;
    createdAt?: string;
    /** v3.5.0 Post Editor ratio + export size */
    aspectRatio?: '4:5' | '9:16' | '16:9';
    mediaWidth?: number;
    mediaHeight?: number;
    communityLogoUrl?: string;
  }
): Record<string, any> {
  if (!communityId) {
    throw new Error('A post must belong to a community. Please select or create a community first.');
  }
  if (images.length > 5) throw new Error('You can add up to 5 images');
  const now = new Date().toISOString();
  const postData: Record<string, any> = {
    id: postId,
    authorId: user.uid,
    ownerId: user.uid,
    authorName: options?.authorName || user.displayName || 'Bizmunity Creator',
    authorUsername: options?.authorUsername || user.displayName?.toLowerCase().replace(/\s+/g, '_') || 'creator',
    authorAvatar:
      options?.authorAvatar && options.authorAvatar.length < 2048
        ? options.authorAvatar
        : user.photoURL || `https://api.dicebear.com/7.x/shapes/svg?seed=${user.uid}`,
    communityId,
    communityName: communityName || '',
    content,
    // v3 carousel (1–5). mediaUrls is kept for older app versions that only read it.
    mediaUrls: (() => {
      const remote = images.filter((im) => /^https?:/.test(im.url)).map((im) => im.url);
      if (remote.length > 0 || images.length === 0) return remote;
      // inline (data URL) fallback: give older app versions just the small cover thumbnail
      return [images[0].thumbUrl || images[0].url];
    })(),
    visibility: options?.visibility || 'public',
    // v3.3.0: posts only ever exist as "published"; posts still uploading live in the
    // author-only pendingPosts collection (firestore.rules enforce both).
    status: 'published',
    type,
    likesCount: 0,
    commentsCount: 0,
    savesCount: 0,
    sharesCount: 0,
    pinned: false,
    archived: false,
    tag: extra?.tag || (type === 'announcement' ? 'Announcement' : type === 'offer' ? 'Special Offer' : type === 'event' ? 'Event' : 'Discussion'),
    eventDetails: extra?.eventDetails || null,
    offerDetails: extra?.offerDetails || null,
    timestamp: options?.createdAt ? new Date(options.createdAt).getTime() : Date.now(),
    createdAt: options?.createdAt || now,
    updatedAt: now,
  };
  if (images.length > 0) postData.images = images;
  // v3.5.0: the ratio box the post is shown in (only for posts made with the Post Editor)
  if (images.length > 0 && options?.aspectRatio) {
    postData.aspectRatio = options.aspectRatio;
    postData.width = options.mediaWidth || images[0].width || 0;
    postData.height = options.mediaHeight || images[0].height || 0;
  }
  // v3.5.0 Fix 1: a copy of the community logo for first paint (the community document stays the
  // source of truth; inline data-URL logos are never copied, they would bloat every post)
  if (options?.communityLogoUrl && /^https?:\/\//.test(options.communityLogoUrl) && options.communityLogoUrl.length < 2048) {
    postData.communityLogoUrl = options.communityLogoUrl;
  }
  return postData;
}

export async function createPost(
  content: string,
  type: Post['type'] = 'text',
  images: PostImage[] = [],
  communityId?: string,
  communityName?: string,
  extra?: PostExtra,
  options?: { postId?: string; visibility?: PostVisibility; authorName?: string; authorUsername?: string; authorAvatar?: string }
): Promise<Post> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to publish a post.');

  const newPostDoc = options?.postId ? doc(db, 'posts', options.postId) : doc(collection(db, 'posts'));
  const postData = buildPostData(user, newPostDoc.id, content, type, images, communityId, communityName, extra, options);

  try {
    // Counters and posting points are applied by Cloud Functions (onPostCreated).
    await setDoc(newPostDoc, postData);
    return postData as Post;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'posts');
  }
}

const sortByNewest = (a: Post, b: Post) =>
  new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();

/** Public feed: only posts everyone may read (rules refuse anything else). */
export function subscribeFeedPosts(
  callback: (posts: Post[]) => void,
  communityIdFilter?: string,
  postLimit: number = 30,
  onError?: (err: unknown) => void
): Unsubscribe {
  let q;
  if (communityIdFilter) {
    q = query(
      collection(db, 'posts'),
      where('communityId', '==', communityIdFilter),
      where('visibility', '==', 'public'),
      orderBy('createdAt', 'desc'),
      limit(postLimit)
    );
  } else {
    q = query(collection(db, 'posts'), where('visibility', '==', 'public'), orderBy('createdAt', 'desc'), limit(postLimit));
  }

  return onSnapshot(
    q,
    (snapshot) => {
      const posts = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Post));
      callback(posts);
    },
    (err) => {
      console.warn('feed subscription failed', err);
      // v3.4.0: callers that handle errors keep what they already have (the viewer shows Retry)
      if (onError) onError(err);
      else callback([]);
    }
  );
}

/**
 * Posts the signed-in user may additionally read: followers-only posts of private accounts they follow
 * (and their own), and posts of private communities they belong to.
 */
export function subscribeRestrictedPosts(
  followedAuthorIds: string[],
  privateCommunityIds: string[],
  callback: (posts: Post[]) => void
): Unsubscribe {
  const chunks = <T,>(arr: T[], n = 30) => {
    const out: T[][] = [];
    for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
  };
  const buckets = new Map<string, Post[]>();
  const emit = () => {
    const map = new Map<string, Post>();
    buckets.forEach((list) => list.forEach((p) => map.set(p.id, p)));
    callback([...map.values()].sort(sortByNewest));
  };
  const unsubs: Unsubscribe[] = [];
  chunks([...new Set(followedAuthorIds)].slice(0, 90)).forEach((ids, idx) => {
    const q = query(collection(db, 'posts'), where('authorId', 'in', ids), where('visibility', '==', 'followers'), orderBy('createdAt', 'desc'), limit(30));
    unsubs.push(
      onSnapshot(
        q,
        (s) => {
          buckets.set(`f${idx}`, s.docs.map((d) => ({ id: d.id, ...d.data() } as Post)));
          emit();
        },
        (e) => console.warn('followers posts', e)
      )
    );
  });
  chunks([...new Set(privateCommunityIds)].slice(0, 90)).forEach((ids, idx) => {
    const q = query(collection(db, 'posts'), where('communityId', 'in', ids), where('visibility', '==', 'community'), orderBy('createdAt', 'desc'), limit(30));
    unsubs.push(
      onSnapshot(
        q,
        (s) => {
          buckets.set(`c${idx}`, s.docs.map((d) => ({ id: d.id, ...d.data() } as Post)));
          emit();
        },
        (e) => console.warn('community posts', e)
      )
    );
  });
  if (unsubs.length === 0) callback([]);
  return () => unsubs.forEach((u) => u());
}

/** Members-only posts of one private community (the rules check membership). */
export function subscribeCommunityPosts(
  communityId: string,
  callback: (posts: Post[]) => void,
  limitCount: number = 50,
  visibility: PostVisibility = 'community'
): Unsubscribe {
  if (!communityId) {
    callback([]);
    return () => {};
  }
  const q = query(
    collection(db, 'posts'),
    where('communityId', '==', communityId),
    where('visibility', '==', visibility),
    orderBy('createdAt', 'desc'),
    limit(limitCount)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const posts = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Post));
      callback(posts);
    },
    (err) => {
      console.warn('community posts subscription failed', err);
      callback([]);
    }
  );
}

export async function deletePost(postId: string, communityId?: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to delete this post.');

  const postRef = doc(db, 'posts', postId);
  const commPostRef = doc(db, 'communityPosts', postId);

  try {
    const snap = await getDoc(postRef);
    let resolvedCommId = communityId;
    if (snap.exists()) {
      const data = snap.data();
      if (data.authorId !== user.uid && data.ownerId !== user.uid) {
        throw new Error('Only the author or owner can delete this post.');
      }
      resolvedCommId = resolvedCommId || data.communityId;
    }

    // Counters, the old communityPosts copy and every Storage image are removed by onPostDeleted.
    void resolvedCommId;
    void commPostRef;
    const inlinePhotoIds: string[] = snap.exists()
      ? ((snap.data().images || []) as PostImage[])
          .map((im) => im?.path || '')
          .filter((p) => p.startsWith('postPhotos/'))
          .map((p) => p.slice('postPhotos/'.length))
      : [];
    await deleteDoc(postRef);
    // v3.3.0: photos stored without Firebase Storage live in postPhotos/{id}; remove them too.
    await Promise.all(inlinePhotoIds.map((id) => deleteDoc(doc(db, 'postPhotos', id)).catch(() => {})));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `posts/${postId}`);
  }
}

export async function editPost(postId: string, newContent: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to edit this post.');

  const postRef = doc(db, 'posts', postId);
  const commPostRef = doc(db, 'communityPosts', postId);

  const updates = { content: newContent, updatedAt: new Date().toISOString() };
  void commPostRef;
  try {
    await updateDoc(postRef, updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function pinPost(postId: string, pinned: boolean): Promise<void> {
  const postRef = doc(db, 'posts', postId);
  const commPostRef = doc(db, 'communityPosts', postId);
  const updates = { pinned, updatedAt: new Date().toISOString() };
  void commPostRef;
  try {
    await updateDoc(postRef, updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function archivePost(postId: string, archived: boolean): Promise<void> {
  const postRef = doc(db, 'posts', postId);
  const commPostRef = doc(db, 'communityPosts', postId);
  const updates = { archived, updatedAt: new Date().toISOString() };
  void commPostRef;
  try {
    await updateDoc(postRef, updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function toggleLikePost(post: Post, isCurrentlyLiked: boolean): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to like posts.');

  const likeDocId = `${user.uid}_${post.id}`;
  const likeRef = doc(db, 'likes', likeDocId);
  const postRef = doc(db, 'posts', post.id);

  try {
    if (isCurrentlyLiked) {
      void postRef;
      await deleteDoc(likeRef); // likesCount is updated by Cloud Functions
      return false;
    } else {
      await setDoc(likeRef, {
        userId: user.uid,
        targetId: post.id,
        targetType: 'post',
        createdAt: new Date().toISOString(),
      });

      // Send notification to author
      sendNotification(
        post.authorId,
        'like',
        'Liked Your Post',
        `${user.displayName || 'Someone'} liked your post "${post.content.slice(0, 30)}..."`,
        post.id
      );

      return true;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `likes/${likeDocId}`);
  }
}

export async function toggleSavePost(postId: string, isCurrentlySaved: boolean): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to save posts.');

  const saveDocId = `${user.uid}_${postId}`;
  const saveRef = doc(db, 'savedPosts', saveDocId);
  const postRef = doc(db, 'posts', postId);

  try {
    if (isCurrentlySaved) {
      void postRef;
      await deleteDoc(saveRef); // savesCount is updated by Cloud Functions
      return false;
    } else {
      await setDoc(saveRef, {
        userId: user.uid,
        postId,
        createdAt: new Date().toISOString(),
      });
      return true;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `savedPosts/${saveDocId}`);
  }
}

export function subscribeUserLikes(userId: string, callback: (likedPostIds: Set<string>) => void): Unsubscribe {
  if (!userId) {
    callback(new Set());
    return () => {};
  }
  const q = query(collection(db, 'likes'), where('userId', '==', userId), where('targetType', '==', 'post'));
  return onSnapshot(
    q,
    (snapshot) => {
      const set = new Set<string>();
      snapshot.docs.forEach((d) => set.add(d.data().targetId));
      callback(set);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'likes');
    }
  );
}

export function subscribeUserSavedPosts(userId: string, callback: (savedPostIds: Set<string>) => void): Unsubscribe {
  if (!userId) {
    callback(new Set());
    return () => {};
  }
  const q = query(collection(db, 'savedPosts'), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const set = new Set<string>();
      snapshot.docs.forEach((d) => set.add(d.data().postId));
      callback(set);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'savedPosts');
    }
  );
}

// ==========================================
// COMMENTS
// ==========================================

export async function addComment(
  postId: string,
  content: string,
  postAuthorId?: string,
  parentCommentId?: string,
  communityId?: string
): Promise<Comment> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to comment.');

  const commentsRef = collection(db, 'comments');
  const postRef = doc(db, 'posts', postId);

  const commentData = {
    postId,
    authorId: user.uid,
    authorName: user.displayName || 'Bizmunity Member',
    authorUsername: user.displayName?.toLowerCase().replace(/\s+/g, '_') || 'user',
    authorAvatar: user.photoURL || `https://api.dicebear.com/7.x/shapes/svg?seed=${user.uid}`,
    content,
    parentCommentId: parentCommentId || null,
    // v3: lets the rules block suspended/banned members from commenting in this community
    communityId: communityId || null,
    likesCount: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  try {
    void postRef;
    const docRef = await addDoc(commentsRef, commentData);
    // commentsCount and comment points are applied by Cloud Functions (onCommentCreated).

    if (postAuthorId) {
      sendNotification(
        postAuthorId,
        'comment',
        'New Comment on Post',
        `${user.displayName || 'Someone'} commented: "${content.slice(0, 30)}..."`,
        postId
      );
    }

    return { id: docRef.id, ...commentData } as Comment;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'comments');
  }
}

export function subscribeComments(postId: string, callback: (comments: Comment[]) => void): Unsubscribe {
  const q = query(collection(db, 'comments'), where('postId', '==', postId), orderBy('createdAt', 'asc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Comment));
      callback(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'comments');
    }
  );
}

export async function deleteComment(commentId: string, postId: string): Promise<void> {
  try {
    void postId;
    await deleteDoc(doc(db, 'comments', commentId)); // commentsCount updated by Cloud Functions
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `comments/${commentId}`);
  }
}

// ==========================================
// FOLLOW SYSTEM
// ==========================================

/**
 * Kept for older call sites. v3 follows live in socialService (requests for private accounts);
 * counts and notifications are maintained by Cloud Functions.
 */
export async function toggleFollowUser(
  firstArg: string,
  secondArg: string,
  thirdArg?: boolean
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to follow.');
  const targetUserId = typeof thirdArg === 'boolean' ? firstArg : secondArg;
  const followRef = doc(db, 'followers', `${user.uid}_${targetUserId}`);
  const snap = await getDoc(followRef);
  if (snap.exists()) {
    await deleteDoc(followRef);
    return false;
  }
  const target = await getDoc(doc(db, 'users', targetUserId));
  const t = (target.data() || {}) as UserProfile;
  const needsApproval = !!t.isPrivate && t.accountType !== 'business' && !(t.createdCommunitiesCount > 0);
  await setDoc(followRef, {
    id: `${user.uid}_${targetUserId}`,
    followerId: user.uid,
    targetId: targetUserId,
    targetType: 'user',
    status: needsApproval ? 'pending' : 'accepted',
    createdAt: new Date().toISOString(),
  });
  return !needsApproval;
}

export function subscribeUserFollowing(userId: string, callback: (followingIds: Set<string>) => void): Unsubscribe {
  if (!userId) {
    callback(new Set());
    return () => {};
  }
  // accepted follows only (pending requests don't count as following)
  const q = query(collection(db, 'followers'), where('followerId', '==', userId), limit(500));
  return onSnapshot(
    q,
    (snapshot) => {
      const set = new Set<string>();
      snapshot.docs.forEach((d) => {
        const data = d.data();
        if ((data.status || 'accepted') === 'accepted') set.add(data.targetId);
      });
      callback(set);
    },
    (err) => {
      console.warn('following subscription failed', err);
      callback(new Set());
    }
  );
}

// ==========================================
// LOYALTY & REWARDS
// ==========================================

export async function createOffer(
  title: string,
  code: string,
  discountPercent: number,
  description: string,
  expiresAt: string,
  communityId?: string,
  communityName?: string
): Promise<Offer> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to create offers.');

  const offersRef = collection(db, 'offers');
  const offerData = {
    businessId: user.uid,
    communityId: communityId || '',
    communityName: communityName || '',
    title,
    code: code.toUpperCase(),
    discountPercent,
    description,
    expiresAt,
    active: true,
    createdAt: new Date().toISOString(),
  };

  try {
    const docRef = await addDoc(offersRef, offerData);
    const result = { id: docRef.id, ...offerData };

    if (communityId) {
      await setDoc(doc(db, 'communityOffers', docRef.id), result).catch(() => {});
      await updateDoc(doc(db, 'communities', communityId), {
        offersCount: increment(1),
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
      await updateDoc(doc(db, 'communityAnalytics', communityId), {
        totalOffers: increment(1),
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
    }

    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'offers');
  }
}

export function subscribeOffers(callback: (offers: Offer[]) => void): Unsubscribe {
  const q = query(collection(db, 'offers'), where('active', '==', true), orderBy('createdAt', 'desc'), limit(30));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Offer));
      callback(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'offers');
    }
  );
}

export async function createReward(
  title: string,
  pointsCost: number,
  description: string,
  badge?: string,
  communityId?: string,
  communityName?: string
): Promise<Reward> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to create rewards.');

  const rewardsRef = collection(db, 'rewards');
  const rewardData = {
    businessId: user.uid,
    communityId: communityId || '',
    communityName: communityName || '',
    title,
    pointsCost,
    description,
    badge: badge || 'Bronze',
    active: true,
    createdAt: new Date().toISOString(),
  };

  try {
    const docRef = await addDoc(rewardsRef, rewardData);
    const result = { id: docRef.id, ...rewardData };

    if (communityId) {
      await setDoc(doc(db, 'communityRewards', docRef.id), result).catch(() => {});
      await updateDoc(doc(db, 'communities', communityId), {
        rewardsCount: increment(1),
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
      await updateDoc(doc(db, 'communityAnalytics', communityId), {
        totalRewards: increment(1),
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
    }

    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'rewards');
  }
}

export function subscribeRewards(callback: (rewards: Reward[]) => void): Unsubscribe {
  const q = query(collection(db, 'rewards'), where('active', '==', true), orderBy('pointsCost', 'asc'), limit(30));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Reward));
      callback(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'rewards');
    }
  );
}

/** v3: redemption runs on the server so points are spent only in the reward's own community. */
export async function redeemReward(reward: Reward): Promise<RewardHistory> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to redeem rewards.');
  return (await redeemRewardCall({ rewardId: reward.id })) as RewardHistory;
}

export function subscribeUserRewardHistory(
  userId: string,
  callback: (history: RewardHistory[]) => void
): Unsubscribe {
  if (!userId) {
    callback([]);
    return () => {};
  }
  const q = query(collection(db, 'rewardHistory'), where('userId', '==', userId), orderBy('redeemedAt', 'desc'), limit(30));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as RewardHistory));
      callback(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'rewardHistory');
    }
  );
}

// ==========================================
// EVENTS
// ==========================================

export async function createEvent(
  title: string,
  date: string,
  location: string,
  description: string,
  communityId: string,
  communityName: string
): Promise<EventItem> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to schedule events.');

  const eventsRef = collection(db, 'events');
  const eventData = {
    communityId,
    communityName,
    organizerId: user.uid,
    title,
    date,
    location,
    description,
    rsvpCount: 1,
    createdAt: new Date().toISOString(),
  };

  try {
    const docRef = await addDoc(eventsRef, eventData);
    return { id: docRef.id, ...eventData };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'events');
  }
}

export function subscribeEvents(callback: (events: EventItem[]) => void): Unsubscribe {
  const q = query(collection(db, 'events'), orderBy('date', 'asc'), limit(30));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as EventItem));
      callback(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'events');
    }
  );
}

// ==========================================
// QR CODES, LOYALTY, COUPONS & SOCIAL
// ==========================================

/**
 * Award loyalty points from scanning a business QR code
 * Enforces duplicate prevention!
 */
/**
 * v3: points can no longer be written by the app. Business QR points now go through the
 * server-side check-in (performCommunityCheckIn -> checkIn Cloud Function).
 */
export async function awardLoyaltyPoints(
  _userId: string,
  _points: number,
  businessId: string,
  _businessName: string,
  qrCode: string
): Promise<{ success: boolean; newTotal: number }> {
  const res = await checkInCall({ communityId: businessId, checkInCode: qrCode });
  if (!res?.success) throw new Error(res?.message || 'Could not claim points.');
  return { success: true, newTotal: res.points || 0 };
}

/**
 * Redeem a single-use coupon from scanning a coupon QR code
 * Enforces duplicate redemption prevention!
 */
export async function redeemCoupon(
  userId: string,
  couponId: string,
  code: string,
  businessId: string,
  title: string
): Promise<{ success: boolean; message: string }> {
  const cleanId = `${couponId}_${userId}`.replace(/[^a-zA-Z0-9_]/g, '_');
  const redemptionRef = doc(db, 'coupon_redemption', cleanId);

  try {
    const existing = await getDoc(redemptionRef);
    if (existing.exists()) {
      throw new Error('This coupon has already been redeemed by your account.');
    }

    await setDoc(redemptionRef, {
      id: cleanId,
      couponId,
      userId,
      code,
      businessId,
      title,
      redeemedAt: new Date().toISOString(),
    });

    return { success: true, message: 'Coupon redeemed successfully!' };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `coupon_redemption/${cleanId}`);
  }
}

// ==========================================
// CHECK-IN SYSTEM
// ==========================================

export async function updateCommunityCheckInSettings(
  communityId: string,
  settings: CheckInSettings
): Promise<void> {
  try {
    await updateDoc(doc(db, 'communities', communityId), {
      checkInSettings: settings,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communities/${communityId}`);
  }
}

export async function regenerateCommunityCheckInCode(communityId: string): Promise<string> {
  const newCode = `CHK_${Date.now().toString(36).toUpperCase()}_${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
  try {
    await updateDoc(doc(db, 'communities', communityId), {
      'checkInSettings.checkInCode': newCode,
      updatedAt: new Date().toISOString(),
    });
    return newCode;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communities/${communityId}`);
    return newCode;
  }
}

export interface CheckInResult {
  success: boolean;
  points?: number;
  medal?: string | null;
  newMedal?: string | null;
  longestStreak?: number;
  bonusPoints?: number;
  joinedNow?: boolean;
  alreadyCheckedIn?: boolean;
  message?: string;
  streak?: number;
  pointsEarned?: number;
  milestoneReward?: string;
  communityName?: string;
  communityId?: string;
}

export async function performCommunityCheckIn(
  _userId: string,
  communityId: string,
  checkInCode: string
): Promise<CheckInResult> {
  // v3: computed by the checkIn Cloud Function (per-community points, streak type, medals).
  try {
    return (await checkInCall({ communityId, checkInCode })) as CheckInResult;
  } catch (err: any) {
    console.error('Check-in error:', err);
    return {
      success: false,
      message: err.message || 'Failed to process check-in. Please try again.',
    };
  }
}

/**
 * Fetch user profile by UID
 */
export async function getUserProfile(userId: string): Promise<any | null> {
  try {
    const snap = await getDoc(doc(db, 'users', userId));
    if (snap.exists()) {
      return { id: snap.id, ...snap.data() };
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${userId}`);
  }
}

/**
 * Fetch posts created by a specific user
 */
export async function getUserPosts(userId: string): Promise<Post[]> {
  try {
    // v3: public posts, plus followers-only posts when the rules allow (owner / approved follower).
    const pub = await getDocs(query(collection(db, 'posts'), where('authorId', '==', userId), where('visibility', '==', 'public'), limit(20)));
    let more: Post[] = [];
    try {
      const f = await getDocs(query(collection(db, 'posts'), where('authorId', '==', userId), where('visibility', '==', 'followers'), limit(20)));
      more = f.docs.map((d) => ({ id: d.id, ...d.data() } as Post));
    } catch {
      more = []; // not an approved follower
    }
    return [...pub.docs.map((d) => ({ id: d.id, ...d.data() } as Post)), ...more].sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'posts');
  }
}

/**
 * Fetch communities owned or joined by user
 */
export async function getUserCommunities(userId: string): Promise<Community[]> {
  try {
    const q = query(collection(db, 'communities'), where('ownerId', '==', userId), limit(15));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Community));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'communities');
  }
}

/**
 * Send direct message
 */
/** @deprecated v3 uses chats/{chatId}/messages (chatService). Kept for compatibility. */
export async function sendDirectMessage(senderId: string, receiverId: string, content: string): Promise<void> {
  try {
    await addDoc(collection(db, 'messages'), {
      senderId,
      receiverId,
      content,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'messages');
  }
}

/**
 * Subscribe to registered creators/users in Firestore
 */
export function subscribeCreators(callback: (creators: UserProfile[]) => void): Unsubscribe {
  try {
    const q = query(collection(db, 'users'), limit(50));
    return onSnapshot(
      q,
      (snapshot) => {
        const users = snapshot.docs.map((d) => ({ id: d.id, uid: d.id, ...d.data() } as UserProfile));
        callback(users);
      },
      (err) => {
        console.warn('Could not subscribe users collection:', err);
        callback([]);
      }
    );
  } catch (err) {
    console.warn('Error setting up creators subscription:', err);
    callback([]);
    return () => {};
  }
}


