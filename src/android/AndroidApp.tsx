import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { useAuth } from '../context/AuthContext';
import { AndroidShell } from './AndroidShell';
import { AndroidBottomNav, AndroidTab } from './AndroidBottomNav';
import { SplashScreen } from './screens/SplashScreen';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { LoginScreen } from './screens/LoginScreen';
import { CreateAccountScreen } from './screens/CreateAccountScreen';
import { AccountCompletionPrompt } from './components/AccountCompletionPrompt';
import { accountStateOf, dismissCompletionPrompt } from '../firebase/accountService';
import { FeedScreen } from './screens/FeedScreen';
import { ExploreScreen } from './screens/ExploreScreen';
import { CommunitiesScreen } from './screens/CommunitiesScreen';
import { CommunityDetailsScreen } from './screens/CommunityDetailsScreen';
import { CreateCommunityScreen } from './screens/CreateCommunityScreen';
import { CreatePostScreen } from './screens/CreatePostScreen';
import { postUploadQueue, startPostUploads } from '../uploads/postUploadQueue';
import { toast } from './ds/Toast';
import { LoyaltyScreen } from './screens/LoyaltyScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { EditProfileScreen } from './screens/EditProfileScreen';
import { NotificationsScreen } from './screens/NotificationsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { CommentsBottomSheet } from './components/CommentsBottomSheet';
import { UserQRCodeModal } from '../components/UserQRCodeModal';
import { QRScannerModal } from '../components/QRScannerModal';
import { ScannedProfileModal } from '../components/ScannedProfileModal';
import { MyCommunitiesModal } from '../components/MyCommunitiesModal';
import {
  subscribeFeedPosts,
  subscribeCommunities,
  subscribeOffers,
  subscribeRewards,
  subscribeEvents,
  subscribeCreators,
  subscribeUserNotifications,
  subscribeUserLikes,
  subscribeUserSavedPosts,
  subscribeUserJoinedCommunities,
  subscribeUserRewardHistory,
} from '../firebase/firestoreService';
import { subscribeMyChats, countUnread, markDelivered, getOrCreateDirectChat } from '../firebase/chatService';
import { subscribeRestrictedPosts, subscribeUserFollowing } from '../firebase/firestoreService';
import { subscribeFollowRequests, subscribeBlocked, touchPresence } from '../firebase/socialService';
import { subscribeMyMemberships, isPrivateCommunity } from '../firebase/communityService';
import { FollowRequestsScreen } from './screens/FollowRequestsScreen';
import { initPush } from '../firebase/pushService';
import { UserListScreen, UserListMode } from './screens/UserListScreen';
import { InviteCodeSheet } from './components/InviteCodeSheet';
import { MedalCelebration } from './components/MedalCelebration';
import { Membership } from '../types/bizmunity';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { screenVariants } from './ds/motion';
import { PostViewerScreen } from './viewer/PostViewerScreen';
import { buildViewerHash, parseViewerHash, filterFeedPosts, communityPostList, type ViewerContext } from './viewer/viewerLists';
import { popBack } from './ds/backStack';
import { RowSkeleton } from './ds/Card';
import { onSubNav, openSub, parseSubInvite, type SubNav } from './screens/subcommunities/subNav';
const InboxScreen = React.lazy(() => import('./screens/InboxScreen'));
const ChatScreen = React.lazy(() => import('./screens/ChatScreen'));
const NewMessageScreen = React.lazy(() => import('./screens/NewMessageScreen'));
const CommunityRewardsScreen = React.lazy(() => import('./screens/CommunityRewardsScreen'));
// v3.5.0 sub-communities
const SubCommunityHost = React.lazy(() => import('./screens/subcommunities/SubCommunityHost'));
const LazyFallback = () => (
  <div className="flex-1 bg-white pt-4">
    <RowSkeleton rows={7} />
  </div>
);

// v3.2 screen transitions: deeper screens slide in from the right, going back slides out to the right.
const SCREEN_DEPTH: Record<string, number> = {
  splash: 0, onboarding: 0, login: 1, main: 1, register: 2, 'username-setup': 2, phone: 2,
  'community-details': 2, 'edit-profile': 2, notifications: 2, settings: 2, messages: 2,
  'create-community': 3, 'create-post': 3, 'follow-requests': 3, 'user-list': 3, 'new-message': 3, chat: 3, 'community-rewards': 3,
  'sub-community': 3,
};
function screenDirection(from: string, to: string): number {
  const fade = ['splash', 'onboarding'];
  if (fade.includes(from) || fade.includes(to)) return 0;
  if ((from === 'login' && to === 'main') || (from === 'main' && to === 'login')) return 0;
  const a = SCREEN_DEPTH[from] ?? 1;
  const b = SCREEN_DEPTH[to] ?? 1;
  return b > a ? 1 : b < a ? -1 : 1;
}
import {
  Post,
  Community,
  Offer,
  Reward,
  EventItem,
  NotificationItem,
  RewardHistory,
  UserProfile,
  Chat,
} from '../types/bizmunity';

export const AndroidApp: React.FC = () => {
  const { currentUser, userProfile, isNewGoogleUser, loading, authReady, profileLoaded } = useAuth();
  const [splashFinished, setSplashFinished] = useState(false);

  // Navigation State
  const [screen, setScreen] = useState<
    | 'splash'
    | 'onboarding'
    | 'main'
    | 'login'
    | 'register'
    | 'phone'
    | 'username-setup'
    | 'community-details'
    | 'create-community'
    | 'create-post'
    | 'edit-profile'
    | 'notifications'
    | 'settings'
    | 'messages'
    | 'chat'
    | 'follow-requests'
    | 'community-rewards'
    | 'user-list'
    | 'new-message'
    | 'sub-community'
  >('splash');
  // v3 navigation params
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [chatReturn, setChatReturn] = useState<'main' | 'messages' | 'community-details'>('messages');
  const [userList, setUserList] = useState<{ uid: string; mode: UserListMode; from: 'main' | 'settings' } | null>(null);
  const [rewardsCommunityId, setRewardsCommunityId] = useState<string | null>(null);
  const [inviteSheet, setInviteSheet] = useState<{ open: boolean; code: string }>({ open: false, code: '' });
  // v3.5.0 sub-communities: a small stack of sub-community views (page / create / invite / code)
  const [subStack, setSubStack] = useState<SubNav[]>([]);
  const [subReturn, setSubReturn] = useState<string>('main');
  const [pendingSubInvite, setPendingSubInvite] = useState<string | null>(() => {
    try {
      return parseSubInvite(window.location.search);
    } catch {
      return null;
    }
  });
  const [pendingInvite, setPendingInvite] = useState<string | null>(() => {
    try {
      const m = window.location.search.match(/[?&]invite=([A-Za-z0-9]{6,12})/);
      return m ? m[1].toUpperCase() : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    const m = window.location.search.match(/[?&]chat=([A-Za-z0-9_\-]+)/);
    if (m && currentUser && screen === 'main') {
      setActiveChatId(m[1]);
      setChatReturn('main');
      setScreen('chat');
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('chat');
        window.history.replaceState(null, '', url.toString());
      } catch {
        /* ignore */
      }
    }
  }, [currentUser, screen]);
  const [restrictedPosts, setRestrictedPosts] = useState<Post[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [followRequestCount, setFollowRequestCount] = useState(0);
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());

  const [currentTab, setCurrentTab] = useState<AndroidTab>('feed');
  const [selectedCommunity, setSelectedCommunity] = useState<Community | null>(null);
  const [activeCommentPost, setActiveCommentPost] = useState<Post | null>(null);
  const [userQrModalOpen, setUserQrModalOpen] = useState(false);
  const [scannerModalOpen, setScannerModalOpen] = useState(false);
  const [scannedUserId, setScannedUserId] = useState<string | null>(null);
  const [myCommunitiesModalOpen, setMyCommunitiesModalOpen] = useState(false);
  // v3.4.0: Reels-style full-screen post viewer (#/post-viewer/:postId?context=feed|community|profile)
  type ViewerState = {
    context: ViewerContext;
    startId: string;
    filter?: string;
    communityId?: string;
    profileTab?: 'posts' | 'saved';
    snapshot: Post[];
    single?: boolean;
    rect?: DOMRect | null;
    /** v3.5.0: open a carousel post on the photo the Home card was showing */
    startSlide?: number;
    title?: string;
  };
  const [viewer, setViewer] = useState<ViewerState | null>(null);
  const viewerPostId = viewer ? viewer.startId : null;
  const viewerPushed = useRef(false);
  const openPostViewer = (v: ViewerState) => {
    setViewer(v);
    try {
      const extra: Record<string, string> = {};
      if (v.filter) extra.filter = v.filter;
      if (v.communityId) extra.id = v.communityId;
      if (v.profileTab) extra.tab = v.profileTab;
      window.history.pushState({ bzViewer: true }, '', buildViewerHash(v.startId, v.context, extra));
      viewerPushed.current = true;
    } catch {
      viewerPushed.current = false;
    }
  };
  const closePostViewer = () => {
    setViewer(null);
    if (viewerPushed.current) {
      viewerPushed.current = false;
      try {
        if (window.history.state?.bzViewer) window.history.back();
        else window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch {
        /* ignore */
      }
    }
  };
  // older call sites (chat share cards, explore): open just that post, or the feed list when it is in it
  const openViewer = (post: Post, rect?: DOMRect | null) => {
    const inFeed = posts.some((p) => p.id === post.id);
    openPostViewer({ context: 'feed', startId: post.id, filter: 'all', snapshot: [post], single: !inFeed, rect });
  };
  // browser back / back gesture in the web build: the hash leaving closes the viewer
  useEffect(() => {
    const onPop = () => {
      if (!parseViewerHash(window.location.hash)) {
        viewerPushed.current = false;
        setViewer(null);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Real-time Firestore state
  const [posts, setPosts] = useState<Post[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [creators, setCreators] = useState<UserProfile[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [rewardHistory, setRewardHistory] = useState<RewardHistory[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);

  // User engagement sets
  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());
  const [savedPostIds, setSavedPostIds] = useState<Set<string>>(new Set());
  const [joinedCommunityIds, setJoinedCommunityIds] = useState<string[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);

  // deep link: the app opened (or reloaded) on #/post-viewer/:postId -> open it once the feed is in
  const deepLinkDone = useRef(false);
  useEffect(() => {
    if (deepLinkDone.current || viewer || screen !== 'main' || posts.length === 0) return;
    const route = parseViewerHash(window.location.hash);
    deepLinkDone.current = true;
    if (!route) return;
    const post = posts.find((p) => p.id === route.postId);
    if (!post) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      return;
    }
    viewerPushed.current = false;
    setViewer({
      context: route.context,
      startId: post.id,
      filter: route.params.filter || 'all',
      communityId: route.context === 'community' ? route.params.id || post.communityId : undefined,
      profileTab: route.params.tab === 'saved' ? 'saved' : route.context === 'profile' ? 'posts' : undefined,
      snapshot: [post],
    });
  }, [posts, screen, viewer]); // eslint-disable-line react-hooks/exhaustive-deps
  // v3.4.0: the feed listener grows its page size when the viewer nears the end (infinite list)
  const FEED_PAGE = 30;
  const [feedLimit, setFeedLimit] = useState(FEED_PAGE);
  const [feedRetry, setFeedRetry] = useState(0);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  useEffect(() => {
    const unsubFeed = subscribeFeedPosts(
      (list) => {
        setPosts(list);
        setLoadingPosts(false);
        setLoadingMorePosts(false);
        setFeedError(null);
      },
      undefined,
      feedLimit,
      () => {
        setLoadingPosts(false);
        setLoadingMorePosts(false);
        setFeedError('Check your connection and try again.');
      }
    );
    return () => unsubFeed();
  }, [feedLimit, feedRetry]);
  const loadMorePosts = () => {
    if (loadingMorePosts || posts.length < feedLimit) return;
    setLoadingMorePosts(true);
    setFeedLimit((l) => l + 20);
  };

  // Global Firestore Subscriptions
  useEffect(() => {

    const unsubComm = subscribeCommunities((list) => {
      setCommunities(list);
    });

    const unsubOffers = subscribeOffers((list) => {
      setOffers(list);
    });

    const unsubRewards = subscribeRewards((list) => {
      setRewards(list);
    });

    const unsubEvents = subscribeEvents((list) => {
      setEvents(list);
    });

    const unsubCreators = subscribeCreators((list) => {
      setCreators(list);
    });

    return () => {
      unsubComm();
      unsubOffers();
      unsubRewards();
      unsubEvents();
      unsubCreators();
    };
  }, []);

  // Merged creators list combining registered profiles, community owners, and post authors
  const allCreators = useMemo(() => {
    const map = new Map<string, UserProfile>();
    // 1. From users collection
    creators.forEach((u) => {
      const id = u.uid || u.id;
      if (id) map.set(id, u);
    });
    // 2. From community owners
    communities.forEach((c) => {
      if (c.ownerId && !map.has(c.ownerId)) {
        map.set(c.ownerId, {
          id: c.ownerId,
          uid: c.ownerId,
          name: c.ownerName || 'Community Founder',
          username: c.handle || 'founder',
          email: '',
          avatar: c.ownerAvatar,
          bio: `Founder of ${c.name} · ${c.category}`,
          followersCount: c.followerCount || 0,
          followingCount: 0,
          joinedCommunitiesCount: 1,
          createdCommunitiesCount: 1,
          loyaltyPoints: 100,
          badge: 'Founder',
          createdAt: c.createdAt || new Date().toISOString(),
          updatedAt: c.updatedAt || new Date().toISOString(),
        });
      }
    });
    // 3. From post authors
    posts.forEach((p) => {
      if (p.authorId && !map.has(p.authorId)) {
        map.set(p.authorId, {
          id: p.authorId,
          uid: p.authorId,
          name: p.authorName || 'Creator',
          username: p.authorUsername || 'creator',
          email: '',
          avatar: p.authorAvatar,
          bio: `Active Member in ${p.communityName || 'Bizmunity'}`,
          followersCount: 12,
          followingCount: 6,
          joinedCommunitiesCount: 1,
          createdCommunitiesCount: 0,
          loyaltyPoints: 50,
          badge: p.authorRole || 'Creator',
          createdAt: p.createdAt || new Date().toISOString(),
          updatedAt: p.createdAt || new Date().toISOString(),
        });
      }
    });
    return Array.from(map.values());
  }, [creators, communities, posts]);

  // User-specific Firestore Subscriptions
  // v3.3.0: background post uploads — resume this user's queue (app start / sign-in) and tell them when a post lands
  useEffect(() => {
    startPostUploads(currentUser?.uid || null);
  }, [currentUser?.uid]);
  useEffect(
    () =>
      postUploadQueue.onEvent((e) => {
        if (e.type === 'published') toast('Post published', 'success');
        else if (e.type === 'failed')
          toast('Upload failed', 'error', 6000, { label: 'Retry', onClick: () => void postUploadQueue.retry(e.job.postId) });
      }),
    []
  );

  useEffect(() => {
    if (!currentUser) {
      setNotifications([]);
      setLikedPostIds(new Set());
      setSavedPostIds(new Set());
      setJoinedCommunityIds([]);
      setRewardHistory([]);
      return;
    }

    const unsubNotifs = subscribeUserNotifications(currentUser.uid, (list) => {
      setNotifications(list);
    });

    const unsubLikes = subscribeUserLikes(currentUser.uid, (set) => {
      setLikedPostIds(set);
    });

    const unsubSaved = subscribeUserSavedPosts(currentUser.uid, (set) => {
      setSavedPostIds(set);
    });

    const unsubJoined = subscribeUserJoinedCommunities(currentUser.uid, (ids) => {
      setJoinedCommunityIds(ids);
    });

    const unsubHistory = subscribeUserRewardHistory(currentUser.uid, (list) => {
      setRewardHistory(list);
    });

    // v3: chats for the DM badge / inbox (one listener for the whole app)
    const unsubChats = subscribeMyChats(currentUser.uid, (list) => {
      setChats(list);
      markDelivered(list, currentUser.uid);
    });

    const unsubFollowing = subscribeUserFollowing(currentUser.uid, setFollowingIds);
    const unsubMemberships = subscribeMyMemberships(currentUser.uid, setMemberships);
    const unsubRequests = subscribeFollowRequests(currentUser.uid, (list) => setFollowRequestCount(list.length));
    const unsubBlocked = subscribeBlocked(currentUser.uid, setBlockedIds);
    touchPresence(true);
    initPush(currentUser.uid, (chatId) => {
      setActiveChatId(chatId);
      setChatReturn('main');
      setScreen('chat');
    });
    const presenceTimer = window.setInterval(() => document.visibilityState === 'visible' && touchPresence(), 60000);

    return () => {
      unsubNotifs();
      unsubLikes();
      unsubSaved();
      unsubJoined();
      unsubHistory();
      unsubChats();
      unsubFollowing();
      unsubMemberships();
      unsubRequests();
      unsubBlocked();
      window.clearInterval(presenceTimer);
    };
  }, [currentUser]);

  // v3: followers-only posts of people I follow + posts of private communities I'm in
  const privateCommunityIdsKey = useMemo(
    () =>
      memberships
        .filter((m) => m.status === 'active' || m.status === 'suspended')
        .map((m) => m.communityId)
        .filter((cid) => {
          const c = communities.find((x) => x.id === cid);
          return c ? isPrivateCommunity(c) : false;
        })
        .sort()
        .join(','),
    [memberships, communities]
  );
  const followingKey = useMemo(() => [...followingIds].sort().join(','), [followingIds]);
  useEffect(() => {
    if (!currentUser) {
      setRestrictedPosts([]);
      return;
    }
    const authors = [...new Set([currentUser.uid, ...(followingKey ? followingKey.split(',') : [])])];
    return subscribeRestrictedPosts(authors, privateCommunityIdsKey ? privateCommunityIdsKey.split(',') : [], setRestrictedPosts);
  }, [currentUser, followingKey, privateCommunityIdsKey]);

  // Merge public + restricted posts, drop blocked authors
  const visiblePosts = useMemo(() => {
    const map = new Map<string, Post>();
    posts.forEach((p) => map.set(p.id, p));
    restrictedPosts.forEach((p) => map.set(p.id, p));
    return [...map.values()]
      .filter((p) => !blockedIds.has(p.authorId))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }, [posts, restrictedPosts, blockedIds]);

  // Hidden private communities only show up for their members / owner
  const visibleCommunities = useMemo(() => {
    const mine = new Set(memberships.filter((m) => m.status === 'active' || m.status === 'suspended').map((m) => m.communityId));
    return communities.filter((c) => !c.isHidden || c.ownerId === currentUser?.uid || mine.has(c.id));
  }, [communities, memberships, currentUser]);

  // Invite links: ?invite=CODE on the web, bizmunity://invite/CODE or https://…?invite=CODE on Android
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const l = CapacitorApp.addListener('appUrlOpen', (ev) => {
      const m = ev.url.match(/[?&]invite=([A-Za-z0-9]{6,12})/) || ev.url.match(/invite\/([A-Za-z0-9]{6,12})/i);
      if (m) setPendingInvite(m[1].toUpperCase());
    });
    return () => {
      l.then((x) => x.remove());
    };
  }, []);
  useEffect(() => {
    if (!pendingInvite || screen === 'splash' || screen === 'onboarding') return;
    if (!currentUser) {
      if (screen === 'main') setScreen('login');
      return;
    }
    if (screen === 'main' || screen === 'community-details') {
      setInviteSheet({ open: true, code: pendingInvite });
      setPendingInvite(null);
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('invite');
        window.history.replaceState(null, '', url.toString());
      } catch {
        /* ignore */
      }
    }
  }, [pendingInvite, currentUser, screen]);

  const openCommunityById = (commId: string) => {
    const comm = communities.find((c) => c.id === commId);
    if (comm) {
      setSelectedCommunity(comm);
      setScreen('community-details');
    }
  };
  const openChat = (chatId: string, from: 'main' | 'messages' | 'community-details' = 'messages') => {
    setActiveChatId(chatId);
    setChatReturn(from);
    setScannedUserId(null);
    setScreen('chat');
  };

  const unreadMessages = useMemo(() => (currentUser ? countUnread(chats, currentUser.uid) : 0), [chats, currentUser]);

  // Derived user lists
  const userPosts = visiblePosts.filter((p) => p.authorId === currentUser?.uid);
  const savedPostsList = visiblePosts.filter((p) => savedPostIds.has(p.id));

  // Splash screen completion / auth routing (v3.1):
  //   not signed in                               -> login
  //   signed in, onboardingComplete == true       -> home
  //   signed in, old account (username, no flag)  -> home (+ one-time "finish your account" prompt)
  //   signed in, no profile / no username         -> resume onboarding (step 2, or 3 if step 2 was saved)
  // Depends on the uid and the derived account state only, not the whole profile object: the
  // profile doc changes during normal use (presence every minute, counters).
  const authUid = currentUser?.uid || null;
  const accountState = profileLoaded ? accountStateOf(userProfile) : null;
  const screenRef = useRef(screen);
  screenRef.current = screen;

  // v3.5.0 sub-communities: any screen can open a sub-community view (community page, lists, notifications)
  useEffect(
    () =>
      onSubNav((n) => {
        const inSub = screenRef.current === 'sub-community';
        setSubStack((st) => (inSub ? [...st, n] : [n]));
        if (!inSub) setSubReturn(screenRef.current);
        setScannedUserId(null);
        setScreen('sub-community');
      }),
    []
  );
  const subBack = () => {
    if (subStack.length > 1) setSubStack((st) => st.slice(0, -1));
    else setScreen((subReturn as any) === 'sub-community' ? 'main' : (subReturn as any));
  };
  // invite link / QR for a private sub-community: ?subinvite=CODE (web) or the app link (Android)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const l = CapacitorApp.addListener('appUrlOpen', (ev) => {
      const c = parseSubInvite(ev.url);
      if (c) setPendingSubInvite(c);
    });
    return () => {
      l.then((x) => x.remove());
    };
  }, []);
  useEffect(() => {
    if (!pendingSubInvite || screen === 'splash' || screen === 'onboarding') return;
    if (!currentUser) {
      if (screen === 'main') setScreen('login');
      return;
    }
    if (screen !== 'main' && screen !== 'community-details') return;
    openSub({ view: 'code', code: pendingSubInvite });
    setPendingSubInvite(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('subinvite');
      window.history.replaceState(null, '', url.toString());
    } catch {
      /* ignore */
    }
  }, [pendingSubInvite, currentUser, screen]);
  useEffect(() => {
    if (!splashFinished) return;
    if (loading) return; // Wait until Firebase Auth restores session if present

    if (authUid) {
      if (!accountState) return; // wait for users/{uid} to be read once
      if (accountState === 'incomplete') {
        // Stay on the create-account flow while it is running (it signs the user in midway).
        if (screenRef.current !== 'register') setScreen('username-setup');
      } else if (['splash', 'onboarding', 'login', 'register', 'username-setup'].includes(screenRef.current)) {
        setScreen('main');
      }
    } else if (screenRef.current !== 'register') {
      // (the email sign-up rolls back by deleting the just-created user; it stays on its screen)
      setScreen('login');
    }
  }, [splashFinished, loading, authUid, accountState]);

  // Old accounts: offer once to add DOB, gender and a password (dismissal is saved on the profile).
  const [completionPromptClosed, setCompletionPromptClosed] = useState(false);
  const showCompletionPrompt =
    screen === 'main' &&
    accountState === 'legacy' &&
    !completionPromptClosed &&
    !(userProfile as any)?.accountPromptDismissed;
  const closeCompletionPrompt = () => {
    setCompletionPromptClosed(true);
    if (authUid) dismissCompletionPrompt(authUid).catch(() => undefined);
  };

  const handleSplashDone = () => {
    setSplashFinished(true);
  };

  const handleOnboardingDone = () => {
    setScreen('login');
  };

  // Workflow for "+" Floating Action Button:
  // Case 1: User has NO community -> Open Create Community flow
  // Case 2: User ALREADY has community -> Open My Communities modal (or create new community / select community)
  const handlePlusButtonWorkflow = () => {
    if (!currentUser) {
      setScreen('login');
      return;
    }

    const owned = communities.filter((c) => c.ownerId === currentUser.uid);
    if (owned.length === 0) {
      // Case 1: No community -> Open Create Community screen directly
      setScreen('create-community');
    } else {
      // Case 2: Already has community -> Open My Communities bottom sheet
      setMyCommunitiesModalOpen(true);
    }
  };

  // Android hardware/gesture back button (installed app only; the web is unchanged).
  // Closes the top-most sheet/modal first, then goes back the same way each screen's
  // own back arrow does; on a root screen the app is sent to the background.
  const handleNativeBackRef = useRef<() => boolean>(() => false);
  handleNativeBackRef.current = () => {
    // v3.4.0: dialogs, sheets and the post viewer close first (top-most first)
    if (popBack()) return true;
    if (scannedUserId) { setScannedUserId(null); return true; }
    if (scannerModalOpen) { setScannerModalOpen(false); return true; }
    if (userQrModalOpen) { setUserQrModalOpen(false); return true; }
    if (myCommunitiesModalOpen) { setMyCommunitiesModalOpen(false); return true; }
    if (activeCommentPost) { setActiveCommentPost(null); return true; }
    if (viewerPostId) { closePostViewer(); return true; }
    if (inviteSheet.open) { setInviteSheet({ open: false, code: '' }); return true; }
    switch (screen) {
      case 'sub-community':
        subBack();
        return true;
      case 'chat':
        setScreen(chatReturn);
        return true;
      case 'new-message':
        setScreen('messages');
        return true;
      case 'follow-requests':
        setScreen('settings');
        return true;
      case 'user-list':
        setScreen(userList?.from || 'main');
        return true;
      case 'messages':
      case 'community-rewards':
        setScreen('main');
        return true;
      case 'register':
      case 'phone':
        setScreen('login');
        return true;
      case 'username-setup':
        // finishing an old account is optional; a half-made new account must finish or sign out
        if (accountState === 'legacy') { closeCompletionPrompt(); setScreen('main'); return true; }
        return false;
      case 'community-details':
      case 'create-community':
      case 'create-post':
      case 'edit-profile':
      case 'notifications':
      case 'settings':
        setScreen('main');
        return true;
      case 'main':
        if (currentTab !== 'feed') { setCurrentTab('feed'); return true; }
        return false;
      default:
        return false;
    }
  };

  // v3.2 test hook (emulator builds only, never in the release APK): lets the UI tests press "Android back".
  useEffect(() => {
    if (import.meta.env.VITE_USE_EMULATORS !== 'true') return;
    (window as any).__bizmunityBack = () => handleNativeBackRef.current();
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = CapacitorApp.addListener('backButton', () => {
      if (!handleNativeBackRef.current()) {
        CapacitorApp.minimizeApp();
      }
    });
    return () => {
      listener.then((l) => l.remove());
    };
  }, []);

  // v3.2: direction of the current screen change (computed once per change)
  const prevScreenRef = useRef(screen);
  const screenDirRef = useRef(0);
  if (prevScreenRef.current !== screen) {
    screenDirRef.current = screenDirection(prevScreenRef.current, screen);
    prevScreenRef.current = screen;
  }
  // reduced motion: screens only crossfade (no slide)
  const reduceMotion = useReducedMotion();
  const screenDir = reduceMotion ? 0 : screenDirRef.current;
  // the list the viewer walks: the same list (and order) as the screen it was opened from
  const viewerList = useMemo<Post[]>(() => {
    if (!viewer) return [];
    const live = new Map<string, Post>();
    [...visiblePosts, ...userPosts, ...savedPostsList].forEach((p) => live.set(p.id, p));
    const fresh = (p: Post) => live.get(p.id) || p;
    if (viewer.single) return viewer.snapshot.map(fresh);
    if (viewer.context === 'feed') return filterFeedPosts(visiblePosts, viewer.filter || 'all');
    if (viewer.context === 'community' && viewer.communityId) return communityPostList(visiblePosts, viewer.communityId, viewer.snapshot);
    const src = viewer.profileTab === 'saved' ? savedPostsList : userPosts;
    return src.length ? src : viewer.snapshot.map(fresh);
  }, [viewer, visiblePosts, userPosts, savedPostsList]);
  const viewerHasMore = !!viewer && !viewer.single && viewer.context !== 'profile' && posts.length >= feedLimit;

  return (
    <AndroidShell>
      <div className="relative flex-1 overflow-hidden">
      <AnimatePresence initial={false} custom={screenDir}>
      <m.div
        key={screen}
        custom={screenDir}
        variants={screenVariants}
        initial="enter"
        animate="center"
        exit="exit"
        className="absolute inset-0 flex flex-col overflow-hidden bg-white"
        style={{ willChange: 'transform' }}
      >
      {/* 1. Splash Screen */}
      {screen === 'splash' && <SplashScreen onComplete={handleSplashDone} />}

      {/* 2. Onboarding Screen */}
      {screen === 'onboarding' && <OnboardingScreen onComplete={handleOnboardingDone} />}

      {/* 3. Authentication Screens */}
      {screen === 'login' && (
        <LoginScreen
          onSuccess={() => {
            // v3.1: the routing effect above sends the user home / to onboarding / shows the
            // old-account prompt as soon as their profile has been read.
          }}
          onGoToRegister={() => setScreen('register')}
          onExploreGuest={() => setScreen('main')}
        />
      )}

      {/* v3.1: 3-step create-account flow (email or Google -> DOB & gender -> username & password) */}
      {screen === 'register' && (
        <CreateAccountScreen
          mode="new"
          onSuccess={() => setScreen('main')}
          onBack={() => setScreen('login')}
        />
      )}

      {/* v3.1: resume / finish onboarding for a signed-in user (Google mid-signup, or an old account) */}
      {screen === 'username-setup' && (
        <CreateAccountScreen
          mode="complete"
          onSuccess={() => setScreen('main')}
          onBack={() => setScreen('login')}
          onLater={
            accountState === 'legacy'
              ? () => {
                  closeCompletionPrompt();
                  setScreen('main');
                }
              : undefined
          }
        />
      )}

      {showCompletionPrompt && (
        <AccountCompletionPrompt
          onComplete={() => {
            setCompletionPromptClosed(true);
            setScreen('username-setup');
          }}
          onLater={closeCompletionPrompt}
        />
      )}

      {/* 4. Overlay & Sub-screens */}
      {screen === 'community-details' && selectedCommunity && (
        <CommunityDetailsScreen
          community={selectedCommunity}
          posts={posts}
          offers={offers}
          rewards={rewards}
          events={events}
          isJoined={joinedCommunityIds.includes(selectedCommunity.id)}
          onGoBack={() => setScreen('main')}
          onOpenCreatePost={() => setScreen('create-post')}
          onOpenScanner={() => setScannerModalOpen(true)}
          onOpenAuth={() => setScreen('login')}
          onOpenInviteCode={() => setInviteSheet({ open: true, code: '' })}
          onOpenProfile={(uid) => setScannedUserId(uid)}
          onOpenChat={(chatId) => openChat(chatId, 'community-details')}
          onOpenRewards={() => {
            setRewardsCommunityId(selectedCommunity.id);
            setScreen('community-rewards');
          }}
          onOpenPost={(post, list, rect) =>
            openPostViewer({ context: 'community', startId: post.id, communityId: selectedCommunity.id, snapshot: list, rect, title: selectedCommunity.name })
          }
        />
      )}

      {screen === 'create-community' && (
        <CreateCommunityScreen
          onSuccess={(commId) => {
            if (commId) {
              const comm = communities.find((c) => c.id === commId);
              if (comm) {
                setSelectedCommunity(comm);
                setScreen('community-details');
                return;
              }
            }
            setScreen('main');
          }}
          onGoBack={() => setScreen('main')}
        />
      )}

      {screen === 'create-post' && (
        <CreatePostScreen
          communities={visibleCommunities.filter(
            (c) => !isPrivateCommunity(c) || c.ownerId === currentUser?.uid || memberships.some((m) => m.communityId === c.id && m.status === 'active')
          )}
          initialCommunityId={selectedCommunity?.id}
          onSuccess={() => {
            // v3.3.0: the post is saved; go to the feed, where it shows as "Posting…" while photos upload
            setCurrentTab('feed');
            setScreen('main');
          }}
          onGoBack={() => setScreen('main')}
        />
      )}

      {screen === 'edit-profile' && (
        <EditProfileScreen
          onSuccess={() => setScreen('main')}
          onGoBack={() => setScreen('main')}
        />
      )}

      {screen === 'notifications' && (
        <NotificationsScreen
          notifications={notifications}
          onGoBack={() => setScreen('main')}
        />
      )}

      {screen === 'settings' && (
        <SettingsScreen
          onGoBack={() => setScreen('main')}
          onOpenQR={() => setUserQrModalOpen(true)}
          onLogout={() => setScreen('login')}
          onOpenFollowRequests={() => setScreen('follow-requests')}
          onOpenBlocked={() => {
            setUserList({ uid: currentUser?.uid || '', mode: 'blocked', from: 'settings' });
            setScreen('user-list');
          }}
          followRequestCount={followRequestCount}
        />
      )}

      {screen === 'follow-requests' && (
        <FollowRequestsScreen onGoBack={() => setScreen('settings')} onOpenProfile={(uid) => setScannedUserId(uid)} />
      )}

      {screen === 'user-list' && userList && (
        <UserListScreen
          uid={userList.uid}
          mode={userList.mode}
          onGoBack={() => setScreen(userList.from)}
          onOpenProfile={(uid) => setScannedUserId(uid)}
        />
      )}

      {screen === 'messages' && (
        <React.Suspense fallback={<LazyFallback />}>
          <InboxScreen
            chats={chats}
            onGoBack={() => setScreen('main')}
            onOpenChat={(id) => openChat(id, 'messages')}
            onNewMessage={() => setScreen('new-message')}
          />
        </React.Suspense>
      )}

      {screen === 'new-message' && (
        <React.Suspense fallback={<LazyFallback />}>
          <NewMessageScreen
            onGoBack={() => setScreen('messages')}
            onPick={async (profile) => {
              if (!userProfile) return;
              const id = await getOrCreateDirectChat(userProfile, profile);
              openChat(id, 'messages');
            }}
          />
        </React.Suspense>
      )}

      {screen === 'chat' && activeChatId && (
        <React.Suspense fallback={<LazyFallback />}>
          <ChatScreen
            chatId={activeChatId}
            onGoBack={() => setScreen(chatReturn)}
            onOpenProfile={(uid) => setScannedUserId(uid)}
            onOpenCommunity={(cid) => openCommunityById(cid)}
            onOpenInvite={(code) => setInviteSheet({ open: true, code })}
            onOpenPost={(post) => openViewer(post)}
          />
        </React.Suspense>
      )}

      {screen === 'community-rewards' && rewardsCommunityId && (
        <React.Suspense fallback={<LazyFallback />}>
          <CommunityRewardsScreen
            communityId={rewardsCommunityId}
            community={communities.find((c) => c.id === rewardsCommunityId) || null}
            rewards={rewards}
            onGoBack={() => setScreen('main')}
            onOpenCommunity={(cid) => openCommunityById(cid)}
          />
        </React.Suspense>
      )}

      {screen === 'sub-community' && subStack.length > 0 && (
        <React.Suspense fallback={<LazyFallback />}>
          <SubCommunityHost
            nav={subStack[subStack.length - 1]}
            communities={communities}
            onBack={subBack}
            onReplace={(n) => setSubStack((st) => [...st.slice(0, -1), n])}
            onOpenCommunity={(c) => {
              setSelectedCommunity(c);
              setSubStack([]);
              setScreen('community-details');
            }}
            onOpenProfile={(uid) => setScannedUserId(uid)}
          />
        </React.Suspense>
      )}

      {/* 5. Main Tab Destinations with Bottom Navigation */}
      {screen === 'main' && (
        <div className="relative flex-1 flex flex-col overflow-hidden">
          <AnimatePresence initial={false}>
          <m.div
            key={currentTab}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.15 } }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            className="absolute inset-0 flex flex-col overflow-hidden"
          >
            {currentTab === 'feed' && (
              <FeedScreen
                posts={visiblePosts}
                communities={visibleCommunities}
                creators={allCreators}
                notifications={notifications}
                likedPostIds={likedPostIds}
                savedPostIds={savedPostIds}
                loading={loadingPosts}
                onRefresh={() => {
                  setLoadingPosts(true);
                  setTimeout(() => setLoadingPosts(false), 500);
                }}
                onOpenCreatePost={handlePlusButtonWorkflow}
                onOpenNotifications={() => setScreen('notifications')}
                onOpenQR={() => setUserQrModalOpen(true)}
                onCommunityClick={(commId) => {
                  const comm = communities.find((c) => c.id === commId);
                  if (comm) {
                    setSelectedCommunity(comm);
                    setScreen('community-details');
                  }
                }}
                onPostClick={(post, ctx) =>
                  openPostViewer({ context: 'feed', startId: post.id, filter: ctx?.filter || 'all', snapshot: ctx?.list || [post], rect: ctx?.rect, startSlide: ctx?.slide })
                }
                onCreatorClick={(uid) => setScannedUserId(uid)}
                onOpenComments={(post) => setActiveCommentPost(post)}
                onOpenAuth={() => setScreen('login')}
                onOpenMessages={() => setScreen('messages')}
                unreadMessages={unreadMessages}
              />
            )}

            {currentTab === 'explore' && (
              <ExploreScreen
                communities={visibleCommunities}
                posts={posts.filter((p) => !blockedIds.has(p.authorId))}
                creators={allCreators}
                onCommunityClick={(commId) => {
                  const comm = communities.find((c) => c.id === commId);
                  if (comm) {
                    setSelectedCommunity(comm);
                    setScreen('community-details');
                  }
                }}
                onPostClick={(post) => openViewer(post)}
                onCreatorClick={(uid) => setScannedUserId(uid)}
                onOpenAuth={() => setScreen('login')}
                onOpenCommunities={() => setCurrentTab('communities')}
                joinedCommunityIds={joinedCommunityIds}
                followingIds={followingIds}
              />
            )}

            {currentTab === 'communities' && (
              <CommunitiesScreen
                communities={visibleCommunities}
                joinedCommunityIds={joinedCommunityIds}
                onSelectCommunity={(comm) => {
                  setSelectedCommunity(comm);
                  setScreen('community-details');
                }}
                onOpenCreateCommunity={() =>
                  currentUser ? setScreen('create-community') : setScreen('login')
                }
                onOpenAuth={() => setScreen('login')}
              />
            )}

            {currentTab === 'loyalty' && (
              <LoyaltyScreen
                offers={offers}
                rewards={rewards}
                rewardHistory={rewardHistory}
                communities={communities}
                onOpenQR={() => setUserQrModalOpen(true)}
                onOpenScanner={() => setScannerModalOpen(true)}
                onOpenAuth={() => setScreen('login')}
                memberships={memberships}
                onOpenCommunityRewards={(cid) => {
                  setRewardsCommunityId(cid);
                  setScreen('community-rewards');
                }}
              />
            )}

            {currentTab === 'profile' && (
              <ProfileScreen
                userPosts={userPosts}
                savedPosts={savedPostsList}
                communities={communities}
                joinedCommunityIds={joinedCommunityIds}
                rewardHistory={rewardHistory}
                onOpenEditProfile={() => setScreen('edit-profile')}
                onOpenSettings={() => setScreen('settings')}
                memberships={memberships}
                followRequestCount={followRequestCount}
                onOpenUserList={(mode) => {
                  setUserList({ uid: currentUser?.uid || '', mode, from: 'main' });
                  setScreen('user-list');
                }}
                onOpenQR={() => setUserQrModalOpen(true)}
                onCommunityClick={(commId) => {
                  const comm = communities.find((c) => c.id === commId);
                  if (comm) {
                    setSelectedCommunity(comm);
                    setScreen('community-details');
                  }
                }}
                onOpenAuth={() => setScreen('login')}
                onOpenPost={(post, tab, list, rect) =>
                  openPostViewer({ context: 'profile', startId: post.id, profileTab: tab, snapshot: list, rect, title: tab === 'saved' ? 'Saved' : 'My posts' })
                }
              />
            )}
          </m.div>
          </AnimatePresence>

          {/* v3.2 floating pill navigation */}
          <AndroidBottomNav
            currentTab={currentTab}
            onSelectTab={setCurrentTab}
            onOpenScanner={() => setScannerModalOpen(true)}
            unreadCount={notifications.filter((n) => !n.read).length}
          />
        </div>
      )}
      </m.div>
      </AnimatePresence>
      </div>

      {/* v3.4.0 Reels-style full-screen post viewer (over the screens; the feed below keeps its scroll) */}
      <AnimatePresence>
        {viewer && (
          <PostViewerScreen
            key="post-viewer"
            context={viewer.context}
            title={viewer.title}
            startId={viewer.startId}
            list={viewerList}
            communities={communities}
            likedPostIds={likedPostIds}
            savedPostIds={savedPostIds}
            hasMore={viewerHasMore}
            loadingMore={loadingMorePosts}
            error={feedError}
            originRect={viewer.rect}
            startSlide={viewer.startSlide}
            onLoadMore={loadMorePosts}
            onRetry={() => {
              setFeedError(null);
              setFeedRetry((n) => n + 1);
            }}
            onClose={closePostViewer}
            onOpenComments={(p) => setActiveCommentPost(p)}
            onOpenAuth={() => {
              closePostViewer();
              setScreen('login');
            }}
            onOpenProfile={(uid) => setScannedUserId(uid)}
            onOpenCommunity={(cid) => {
              closePostViewer();
              openCommunityById(cid);
            }}
          />
        )}
      </AnimatePresence>

      {/* Comments Slide-up Bottom Sheet */}
      <CommentsBottomSheet
        maxHeight={viewer ? '72%' : undefined}
        height={viewer ? '70%' : undefined}
        post={activeCommentPost}
        onClose={() => setActiveCommentPost(null)}
        onOpenAuth={() => setScreen('login')}
      />

      {/* 1. Permanent Personal & Business QR Code Modal */}
      <UserQRCodeModal
        isOpen={userQrModalOpen}
        onClose={() => setUserQrModalOpen(false)}
        onOpenScanner={() => {
          setUserQrModalOpen(false);
          setScannerModalOpen(true);
        }}
        onOpenAuth={() => setScreen('login')}
        onCreateNewCommunity={() => {
          setUserQrModalOpen(false);
          setScreen('create-community');
        }}
        userCommunities={communities.filter((c) => c.ownerId === currentUser?.uid)}
      />

      {/* 2. Interactive Camera / Photo QR Scanner */}
      <QRScannerModal
        isOpen={scannerModalOpen}
        onClose={() => setScannerModalOpen(false)}
        onScannedUser={(uid) => {
          setScannerModalOpen(false);
          setScannedUserId(uid);
        }}
        onScannedInvite={(code) => {
          setScannerModalOpen(false);
          setInviteSheet({ open: true, code });
        }}
        onScannedBusiness={(commId) => {
          setScannerModalOpen(false);
          const comm = communities.find((c) => c.id === commId);
          if (comm) {
            setSelectedCommunity(comm);
            setScreen('community-details');
          }
        }}
      />

      {/* 3. Scanned User Profile Modal */}
      {scannedUserId && (
        <ScannedProfileModal
          userId={scannedUserId}
          onClose={() => setScannedUserId(null)}
          onOpenChat={(chatId) => openChat(chatId, screen === 'community-details' ? 'community-details' : screen === 'messages' ? 'messages' : 'main')}
          onOpenUserList={(uid, mode) => {
            setScannedUserId(null);
            setUserList({ uid, mode, from: 'main' });
            setScreen('user-list');
          }}
          onOpenCommunity={(commId) => {
            setScannedUserId(null);
            const comm = communities.find((c) => c.id === commId);
            if (comm) {
              setSelectedCommunity(comm);
              setScreen('community-details');
            }
          }}
        />
      )}
      <MedalCelebration
        uid={currentUser?.uid}
        memberships={memberships}
        onOpen={(cid) => {
          setRewardsCommunityId(cid);
          setScreen('community-rewards');
        }}
      />
      {/* v3: join a private community with an invite code / link / QR */}
      <InviteCodeSheet
        open={inviteSheet.open}
        initialCode={inviteSheet.code}
        onClose={() => setInviteSheet({ open: false, code: '' })}
        onJoined={(cid) => {
          setInviteSheet({ open: false, code: '' });
          openCommunityById(cid);
        }}
      />
      {/* 4. My Communities Selection Modal (Triggered by '+' button when user owns communities) */}
      <MyCommunitiesModal
        isOpen={myCommunitiesModalOpen}
        onClose={() => setMyCommunitiesModalOpen(false)}
        ownedCommunities={communities.filter((c) => c.ownerId === currentUser?.uid)}
        onSelectCommunity={(comm) => {
          setSelectedCommunity(comm);
          setScreen('community-details');
        }}
        onCreateNewCommunity={() => {
          setScreen('create-community');
        }}
      />
    </AndroidShell>
  );
};
