import React, { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { AlertCircle, CheckCircle2, RotateCcw, Trash2, CloudUpload, WifiOff } from 'lucide-react';
import type { UploadJob } from '../../uploads/uploadQueueCore';
import { postUploadQueue, useJobPreviews } from '../../uploads/postUploadQueue';
import { Avatar } from '../ds/Avatar';
import { haptic } from '../ds/haptics';

/** Circular progress ring drawn over a photo (0–100). */
const ProgressRing: React.FC<{ pct: number; size?: number }> = ({ pct, size = 36 }) => {
  const r = (size - 5) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="rgba(11,27,63,0.55)" stroke="rgba(255,255,255,0.35)" strokeWidth={3} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="#FF7A00"
        strokeWidth={3}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0.02, pct / 100))}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dashoffset 200ms ease-out' }}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size * 0.27} fontWeight={700} fill="#fff">
        {pct}%
      </text>
    </svg>
  );
};

/**
 * The author's own post while it uploads (feed, author view only): local photo previews,
 * a ring per photo, "Posting… 2/4 photos", then "Posted" (briefly) or a failed state with
 * Retry / Delete. Nobody else can see the post until it is published (firestore.rules).
 */
function useOnline() {
  const [on, setOn] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return on;
}

export const PendingPostCard: React.FC<{ job: UploadJob; authorAvatar?: string; authorName?: string }> = ({ job, authorAvatar, authorName }) => {
  const previews = useJobPreviews(job);
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const total = job.photos.length;
  const done = job.photos.filter((p) => p.state === 'done').length;
  const failed = job.status === 'failed';
  const published = job.status === 'published';
  const waitingNet = !failed && !published && (!online || job.photos.some((p) => p.error === 'Waiting for connection…'));
  const overall = total ? Math.round(job.photos.reduce((s, p) => s + (p.state === 'done' ? 100 : p.progress), 0) / total) : published ? 100 : 50;

  const label = published
    ? 'Posted'
    : failed
      ? 'Upload failed – Tap to retry'
      : total === 0
        ? 'Posting…'
        : job.status === 'publishing'
          ? `Posting… ${total}/${total} photos`
          : `Posting… ${done}/${total} photos`;

  const retry = async () => {
    if (busy) return;
    haptic('light');
    setBusy(true);
    try {
      await postUploadQueue.retry(job.postId);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (busy) return;
    haptic('light');
    setBusy(true);
    try {
      await postUploadQueue.remove(job.postId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <m.article
      layout
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, marginBottom: 0 }}
      className={`overflow-hidden rounded-card border ${failed ? 'border-error/40 bg-[#fff6f6]' : 'border-divider bg-surface'}`}
      data-testid="pending-post"
      data-post-id={job.postId}
      data-status={job.status}
    >
      <div className="flex items-center gap-2.5 px-4 pt-3.5">
        <Avatar src={authorAvatar} name={authorName} size={36} />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-semibold text-ink">{job.draft.communityName || authorName || 'You'}</p>
          <p className="truncate text-[11px] text-muted">Only you can see this until it's posted</p>
        </div>
      </div>

      {job.draft.content && <p className="line-clamp-3 px-4 pt-2.5 text-[15px] leading-snug text-ink">{job.draft.content}</p>}

      {total > 0 && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-3" style={{ scrollbarWidth: 'none' }}>
          {job.photos.map((p, i) => (
            <div key={p.id} className="relative h-[104px] w-[104px] shrink-0 overflow-hidden rounded-[18px] bg-surface-2" data-testid="pending-photo" data-state={p.state} data-progress={p.progress}>
              {previews[i] && <img src={previews[i]!} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" draggable={false} />}
              {i === 0 && <span className="absolute bottom-1.5 left-1.5 rounded-full bg-navy px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide text-white">Cover</span>}
              {p.state !== 'done' && p.state !== 'failed' && !published && !failed && (
                <div className="absolute inset-0 flex items-center justify-center bg-[#0b1b3f]/25">
                  <ProgressRing pct={p.state === 'uploading' ? p.progress : 0} />
                </div>
              )}
              {p.state === 'done' && !published && (
                <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-white text-[#16a34a]">
                  <CheckCircle2 className="h-4 w-4" />
                </span>
              )}
              {p.state === 'failed' && (
                <div className="absolute inset-0 flex items-center justify-center bg-error/55 text-white" title={p.error}>
                  <AlertCircle className="h-6 w-6" />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="px-4 pb-3.5 pt-3">
        <AnimatePresence mode="wait" initial={false}>
          {published ? (
            <m.div key="ok" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-2 text-sm font-semibold text-[#16a34a]" data-testid="pending-label">
              <CheckCircle2 className="h-4 w-4" /> {label}
            </m.div>
          ) : failed ? (
            <m.div key="fail" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="space-y-2.5">
              <button type="button" onClick={retry} className="flex w-full items-start gap-2 text-left text-sm font-semibold text-error" data-testid="pending-label">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {label}
                  {job.error && <span className="mt-0.5 block text-xs font-normal text-error/80">{job.error}</span>}
                </span>
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={retry} disabled={busy} className="press flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-navy text-sm font-semibold text-white disabled:opacity-60" data-testid="pending-retry">
                  <RotateCcw className="h-4 w-4" /> Retry
                </button>
                <button type="button" onClick={remove} disabled={busy} className="press flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-divider bg-white text-sm font-semibold text-error disabled:opacity-60" data-testid="pending-delete">
                  <Trash2 className="h-4 w-4" /> Delete
                </button>
              </div>
            </m.div>
          ) : (
            <m.div key="up" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink" data-testid="pending-label">
                {waitingNet ? <WifiOff className="h-4 w-4 text-muted" /> : <CloudUpload className="h-4 w-4 text-accent" />}
                <span>{label}</span>
                {waitingNet && <span className="text-xs font-normal text-muted">· waiting for connection</span>}
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full w-full origin-left rounded-full bg-accent transition-transform duration-300" style={{ transform: `scaleX(${overall / 100})` }} />
              </div>
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </m.article>
  );
};
