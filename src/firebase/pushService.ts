/**
 * v3 push notifications for new chat messages.
 * - Android (Capacitor): @capacitor-firebase/messaging, token saved to users/{uid}/fcmTokens/{token}
 * - Web: Firebase Messaging + service worker, only when VITE_FIREBASE_VAPID_KEY is set and the browser supports it
 * The Cloud Function onChatMessageCreated sends the push and skips muted chats.
 */
import { Capacitor } from '@capacitor/core';
import { doc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { app, db, USING_EMULATORS } from './config';
import firebaseConfig from '../../firebase-applet-config.json';

let currentToken: string | null = null;
let currentUid: string | null = null;

async function saveToken(uid: string, token: string, platform: 'android' | 'web') {
  if (!token || token.length > 512) return;
  currentToken = token;
  currentUid = uid;
  await setDoc(doc(db, 'users', uid, 'fcmTokens', token), { platform, updatedAt: serverTimestamp() }, { merge: true }).catch((e) =>
    console.warn('Could not save push token', e)
  );
}

export async function initPush(uid: string, onOpenChat?: (chatId: string) => void): Promise<void> {
  if (!uid || USING_EMULATORS) return;
  try {
    if (Capacitor.isNativePlatform()) {
      const { FirebaseMessaging } = await import('@capacitor-firebase/messaging');
      let perm = await FirebaseMessaging.checkPermissions();
      if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await FirebaseMessaging.requestPermissions();
      if (perm.receive !== 'granted') return;
      await FirebaseMessaging.createChannel({ id: 'messages', name: 'Messages', description: 'New chat messages', importance: 4 }).catch(() => {});
      const { token } = await FirebaseMessaging.getToken();
      await saveToken(uid, token, 'android');
      await FirebaseMessaging.removeAllListeners();
      FirebaseMessaging.addListener('tokenReceived', (ev) => saveToken(uid, ev.token, 'android'));
      FirebaseMessaging.addListener('notificationActionPerformed', (ev) => {
        const chatId = (ev.notification?.data as any)?.chatId;
        if (chatId) onOpenChat?.(chatId);
      });
      return;
    }
    const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined;
    if (!vapidKey || !('serviceWorker' in navigator) || !('Notification' in window)) return;
    const { isSupported, getMessaging, getToken } = await import('firebase/messaging');
    if (!(await isSupported())) return;
    if (Notification.permission === 'default') {
      const p = await Notification.requestPermission();
      if (p !== 'granted') return;
    } else if (Notification.permission !== 'granted') return;
    const cfg = firebaseConfig as any;
    const params = new URLSearchParams({
      apiKey: cfg.apiKey || '',
      projectId: cfg.projectId || '',
      messagingSenderId: cfg.messagingSenderId || '',
      appId: cfg.appId || '',
    });
    const reg = await navigator.serviceWorker.register(`/firebase-messaging-sw.js?${params.toString()}`);
    const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: reg });
    if (token) await saveToken(uid, token, 'web');
  } catch (e) {
    console.warn('Push notifications unavailable', e);
  }
}

/** Call before signing out so this device stops getting the previous user's messages. */
export async function removePushToken(): Promise<void> {
  if (!currentToken || !currentUid) return;
  await deleteDoc(doc(db, 'users', currentUid, 'fcmTokens', currentToken)).catch(() => {});
  currentToken = null;
  currentUid = null;
}
