import { collection, getDocs, query, where, writeBatch, deleteField } from 'firebase/firestore';
import { auth, db } from '../../firebase/config';

/**
 * v3.5.0 Fix 1: after the owner changes the community logo, refresh the logo copy (communityLogoUrl) on
 * the posts they wrote in it. Every screen already reads the live logo from the community document; this
 * only keeps the copy honest. Posts by other authors are refreshed by the onCommunityUpdated function.
 */
export async function refreshPostLogos(communityId: string, logoUrl: string) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  try {
    const snap = await getDocs(query(collection(db, 'posts'), where('communityId', '==', communityId), where('authorId', '==', me)));
    const logo = /^https?:\/\//.test(logoUrl || '') && logoUrl.length < 2048 ? logoUrl : null;
    let b = writeBatch(db);
    let n = 0;
    for (const d of snap.docs) {
      b.update(d.ref, { communityLogoUrl: logo ?? deleteField() });
      if (++n % 400 === 0) {
        await b.commit();
        b = writeBatch(db);
      }
    }
    if (n % 400) await b.commit();
  } catch (e) {
    console.warn('[logo] could not refresh the logo copy on posts', e);
  }
}
