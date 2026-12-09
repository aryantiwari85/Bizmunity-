import React, { useEffect, useState } from 'react';
import { Megaphone, ImagePlus, X, Trash2 } from 'lucide-react';
import type { SubAnnouncement, SubCommunity } from '../../../types/subCommunity';
import { subscribeAnnouncements, postAnnouncement, reactToAnnouncement, deleteAnnouncement, imageToDataUrl, Me } from '../../../firebase/subCommunityService';
import { Button, EmptyState, Skeleton, timeAgo, toast, confirmDialog, StaggerItem } from '../../ds';
import { errText, PhotoOverlay } from './SubBits';

const EMOJI = ['👍', '❤️', '🔥', '🎉', '😮'];

/** Only owner/managers post; everyone reads and reacts. New posts notify members (unless muted). */
export const SubAnnouncements: React.FC<{ sub: SubCommunity; me: Me; isAdmin: boolean }> = ({ sub, me, isAdmin }) => {
  const [list, setList] = useState<SubAnnouncement[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [img, setImg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<string | null>(null);

  useEffect(() => {
    setList(null);
    return subscribeAnnouncements(sub.id, setList, (e) => {
      setError(errText(e, "Couldn't load announcements."));
      setList([]);
    });
  }, [sub.id]);

  const post = async () => {
    setBusy(true);
    try {
      await postAnnouncement(sub, me, text, img || undefined);
      setText('');
      setImg(null);
      toast('Announcement posted', 'success');
    } catch (e) {
      toast(errText(e, "Couldn't post it."), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-8 pt-3" data-testid="sub-announcements">
      {isAdmin ? (
        <div className="rounded-card bg-surface p-3" data-testid="sub-ann-composer">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={2000}
            rows={3}
            placeholder={`Announce something to ${sub.name}…`}
            aria-label="Announcement"
            className="w-full resize-none bg-transparent text-[15px] text-ink placeholder:text-subtle focus:outline-none"
            data-testid="sub-ann-input"
          />
          {img && (
            <div className="relative mt-2 w-28">
              <img src={img} alt="" className="h-28 w-28 rounded-2xl object-cover" />
              <button type="button" aria-label="Remove photo" onClick={() => setImg(null)} className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white shadow-float">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          <div className="mt-2 flex items-center justify-between">
            <label className="flex h-10 cursor-pointer items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-muted">
              <ImagePlus className="h-4 w-4" /> Photo
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  try {
                    setImg(await imageToDataUrl(f, 1080, 300_000));
                  } catch (err) {
                    toast(errText(err), 'error');
                  }
                }}
              />
            </label>
            <Button size="sm" variant="accent" loading={busy} disabled={!text.trim() || busy} onClick={() => void post()} icon={<Megaphone className="h-4 w-4" />} data-testid="sub-ann-post">
              Post
            </Button>
          </div>
        </div>
      ) : (
        <p className="px-1 text-xs text-muted" data-testid="sub-ann-readonly">Only the owner and managers can post announcements. You can react.</p>
      )}

      {list === null ? (
        [0, 1].map((i) => <Skeleton key={i} className="h-28 w-full rounded-card" />)
      ) : error ? (
        <EmptyState icon={<Megaphone />} title="Couldn't load" text={error} />
      ) : list.length === 0 ? (
        <EmptyState icon={<Megaphone />} title="No announcements yet" text={isAdmin ? 'Post news, timings or reminders for everyone here.' : 'Updates from the admins will show up here.'} />
      ) : (
        list.map((a, i) => {
          const counts: Record<string, number> = {};
          Object.values(a.reactions || {}).forEach((e) => (counts[e] = (counts[e] || 0) + 1));
          const mine = a.reactions?.[me.uid];
          return (
            <StaggerItem key={a.id} index={i}>
              <article className="rounded-card border border-divider bg-white p-4" data-testid="sub-ann">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-soft text-accent">
                    <Megaphone className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{a.authorName}</p>
                    <p className="text-[11px] text-subtle">{timeAgo(a.createdAt)}</p>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      aria-label="Delete announcement"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-muted"
                      onClick={async () => {
                        if (await confirmDialog({ title: 'Delete this announcement?', confirmLabel: 'Delete', variant: 'danger' })) {
                          deleteAnnouncement(sub.id, a.id).catch((e) => toast(errText(e), 'error'));
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <p className="mt-2.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">{a.text}</p>
                {a.imageUrl && <img src={a.imageUrl} alt="" onClick={() => setViewer(a.imageUrl!)} className="mt-3 max-h-72 w-full rounded-2xl object-cover" />}
                <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Reactions">
                  {EMOJI.map((e) => (
                    <button
                      key={e}
                      type="button"
                      aria-pressed={mine === e}
                      onClick={() => reactToAnnouncement(sub.id, a, me.uid, mine === e ? null : e).catch((er) => toast(errText(er), 'error'))}
                      className={`flex h-8 items-center gap-1 rounded-full border px-2.5 text-sm transition-colors ${mine === e ? 'border-accent bg-accent-soft' : 'border-divider bg-white'}`}
                      data-testid="sub-ann-react"
                    >
                      <span>{e}</span>
                      {counts[e] ? <span className="text-xs font-semibold text-ink">{counts[e]}</span> : null}
                    </button>
                  ))}
                </div>
              </article>
            </StaggerItem>
          );
        })
      )}
      <PhotoOverlay src={viewer} onClose={() => setViewer(null)} />
    </div>
  );
};
