
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, collection, query, where, getDocs } from 'firebase/firestore';
const variants = {
  directFull: `allow list: if resource.data.visibility == 'public' || (request.auth != null && resource.data.authorId == request.auth.uid) || (resource.data.visibility == 'followers' && exists(/databases/$(database)/documents/followers/$(request.auth.uid + '_' + resource.data.authorId)));`,
  plain: `allow list: if resource.data.visibility == 'public';`,
  withget: `allow list: if resource.data.get('visibility','public') == 'public';`,
  ored: `allow list: if resource.data.get('visibility','public') == 'public' || (request.auth != null && resource.data.authorId == request.auth.uid);`,
  ex: `allow list: if resource.data.get('visibility','public') == 'public' || (resource.data.get('visibility','public') == 'followers' && exists(/databases/$(database)/documents/followers/$(request.auth.uid + '_' + resource.data.authorId)));`,
};
let i = 0;
for (const [name, rule] of Object.entries(variants).slice(0,1)) {
  const rules = `rules_version='2'; service cloud.firestore { match /databases/{database}/documents { match /posts/{id} { ${rule} } } }`;
  const env = await initializeTestEnvironment({ projectId: 'demo-v' + i++, firestore: { rules, host: process.env.EMU_HOST || '127.0.0.1', port: 8080 } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), 'posts/pf'), { authorId: 'priv', visibility: 'followers' });
    await setDoc(doc(c.firestore(), 'posts/pp'), { authorId: 'priv', visibility: 'public' });
    await setDoc(doc(c.firestore(), 'followers/bob_priv'), { status: 'accepted' });
  });
  for (const who of ['alice', 'bob', 'priv']) {
  const db = env.authenticatedContext(who).firestore();
  const out = [];
  for (const [qn, q] of [['all', query(collection(db, 'posts'))], ['author', query(collection(db, 'posts'), where('authorId', '==', 'priv'))], ['vis', query(collection(db, 'posts'), where('visibility', '==', 'public'))], ['authfol', query(collection(db, 'posts'), where('authorId', '==', 'priv'), where('visibility', '==', 'followers'))], ['authIn', query(collection(db, 'posts'), where('authorId', '==', 'priv'), where('visibility', 'in', ['public','followers']))]]) {
    try { const s = await getDocs(q); out.push(qn + ':OK[' + s.docs.map((d) => d.id) + ']'); } catch (e) { out.push(qn + ':DENIED'); }
  }
  console.log(name, who, out.join(' '));
  }
  await env.cleanup();
}
