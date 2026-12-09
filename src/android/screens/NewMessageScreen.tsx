import React, { useEffect, useState } from 'react';
import { Search, Loader2, Lock, ChevronRight, Users } from 'lucide-react';
import { collection, endAt, getDocs, limit, orderBy, query, startAt } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { useAuth } from '../../context/AuthContext';
import { UserProfile } from '../../types/bizmunity';
import { getConnections, getProfilesByIds, subscribeBlocked } from '../../firebase/socialService';
import { ErrorBanner } from '../components/ui';
import { Avatar, Input, ScreenHeader, EmptyState, RowSkeleton, StaggerItem } from '../ds';

/** Pick a person to message: suggestions from who I follow, or search by @username. */
const NewMessageScreen: React.FC<{ onGoBack: () => void; onPick: (p: UserProfile) => Promise<void> }> = ({ onGoBack, onPick }) => {
  const { currentUser } = useAuth();
  const [q, setQ] = useState('');
  const [suggested, setSuggested] = useState<UserProfile[] | null>(null);
  const [results, setResults] = useState<UserProfile[]>([]);
  const [blocked, setBlocked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => subscribeBlocked(currentUser?.uid || '', setBlocked), [currentUser]);
  useEffect(() => {
    if (!currentUser) return;
    getConnections(currentUser.uid, 'following')
      .then((edges) => getProfilesByIds(edges.map((e) => e.targetId).slice(0, 30)))
      .then(setSuggested)
      .catch(() => setSuggested([]));
  }, [currentUser]);

  useEffect(() => {
    const term = q.trim().toLowerCase().replace(/^@/, '');
    if (term.length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const snap = await getDocs(query(collection(db, 'users'), orderBy('username'), startAt(term), endAt(term + '\uf8ff'), limit(15)));
        setResults(snap.docs.map((d) => ({ id: d.id, uid: d.id, ...(d.data() as any) })).filter((u) => u.uid !== currentUser?.uid));
      } catch {
        setResults([]);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, currentUser]);

  const pick = async (p: UserProfile) => {
    setBusy(p.uid);
    setError(null);
    try {
      await onPick(p);
    } catch (e: any) {
      setError(e?.code === 'permission-denied' ? "You can't message this account." : e?.message || 'Could not start the chat.');
    } finally {
      setBusy(null);
    }
  };

  const searching = q.trim().length >= 2;
  const list = (searching ? results : suggested || []).filter((p) => !blocked.has(p.uid));

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink" data-testid="new-message-screen">
      <ScreenHeader title="New message" onBack={onGoBack} />
      <div className="flex-1 overflow-y-auto pb-safe">
        <div className="px-4 pb-2 pt-1">
          <Input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search @username"
            data-testid="new-message-search"
            icon={<Search />}
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
          />
        </div>
        <div className="px-4">
          <ErrorBanner message={error} onClose={() => setError(null)} />
        </div>
        <p className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-subtle">{searching ? 'Results' : 'Following'}</p>
        {!searching && suggested === null ? (
          <RowSkeleton rows={5} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={searching ? <Search /> : <Users />}
            title={searching ? 'No one found' : 'Start a conversation'}
            text={searching ? 'Check the spelling of the @username.' : 'Search for someone by @username to message them.'}
          />
        ) : (
          <div className="px-2">
            {list.map((p, i) => (
              <StaggerItem key={p.uid} index={i}>
                <button
                  onClick={() => pick(p)}
                  disabled={!!busy}
                  data-testid="pick-user"
                  className="press-soft flex min-h-[64px] w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-surface disabled:opacity-60"
                >
                  <Avatar src={p.avatar} name={p.name} size={48} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1 truncate text-[15px] font-semibold text-ink">
                      <span className="truncate">{p.name}</span> {p.isPrivate && <Lock className="h-3.5 w-3.5 shrink-0 text-subtle" />}
                    </p>
                    <p className="truncate text-[13px] text-muted">@{p.username}</p>
                  </div>
                  {busy === p.uid ? <Loader2 className="h-5 w-5 animate-spin text-accent" /> : <ChevronRight className="h-5 w-5 text-subtle" />}
                </button>
              </StaggerItem>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default NewMessageScreen;
