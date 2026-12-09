import React, { useState, useEffect, useMemo } from 'react';
import { Send, Trash2, CornerDownRight, Loader2, MessageCircle, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { Post, Comment } from '../../types/bizmunity';
import { useAuth } from '../../context/AuthContext';
import { subscribeComments, addComment, deleteComment } from '../../firebase/firestoreService';
import { BottomSheet } from '../ds/BottomSheet';
import { Avatar } from '../ds/Avatar';
import { CommunityLogo, PostAuthorAvatar } from './CommunityAvatar';
import { CaptionBlock } from '../ds/Linkified';
import { EmptyState, RowSkeleton } from '../ds/Card';
import { listItem } from '../ds/motion';
import { timeAgo } from '../ds/Bits';
import { haptic } from '../ds/haptics';
import { toast } from '../ds/Toast';
import { confirmDialog } from '../ds/ConfirmDialog';

interface CommentsBottomSheetProps {
  post: Post | null;
  onClose: () => void;
  onOpenAuth: () => void;
  /** v3.4.0: ~70% over the full-screen viewer (the post stays visible behind it) */
  maxHeight?: string;
  height?: string;
}

export const CommentsBottomSheet: React.FC<CommentsBottomSheetProps> = ({ post, onClose, onOpenAuth, maxHeight = '82%', height }) => {
  const { currentUser, userProfile } = useAuth();
  const [comments, setComments] = useState<Comment[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [newText, setNewText] = useState('');
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [firstLoad, setFirstLoad] = useState(true);

  useEffect(() => {
    if (!post) return;
    setLoaded(false);
    setFirstLoad(true);
    const unsub = subscribeComments(post.id, (list) => {
      setComments(list);
      setLoaded(true);
    });
    const t = window.setTimeout(() => setFirstLoad(false), 900);
    return () => {
      unsub();
      window.clearTimeout(t);
    };
  }, [post]);

  // display order: each comment followed by its replies (replies indented)
  const ordered = useMemo(() => {
    const top = comments.filter((c) => !c.parentCommentId || !comments.some((p) => p.id === c.parentCommentId));
    const out: Comment[] = [];
    const seen = new Set<string>();
    const add = (c: Comment) => {
      if (seen.has(c.id)) return;
      seen.add(c.id);
      out.push(c);
      comments.filter((r) => r.parentCommentId === c.id).forEach(add);
    };
    top.forEach(add);
    comments.forEach(add); // anything left (cycles / odd data) still shows
    return out;
  }, [comments]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!post) return;
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    if (!newText.trim()) return;

    haptic();
    setLoading(true);
    try {
      await addComment(post.id, newText.trim(), post.authorId, replyingId || undefined, post.communityId || undefined);
      setNewText('');
      setReplyingId(null);
    } catch (err) {
      console.error(err);
      toast('Comment not sent. Check your connection.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    if (!post) return;
    const ok = await confirmDialog({
      title: 'Delete this comment?',
      description: "It will be removed from the conversation for everyone. This can't be undone.",
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteComment(commentId, post.id);
      toast('Comment deleted', 'success');
    } catch {
      toast('Could not delete the comment. Try again.', 'error');
    }
  };

  const replyingTo = replyingId ? comments.find((c) => c.id === replyingId) : null;

  return (
    <BottomSheet
      open={!!post}
      onClose={onClose}
      zIndex={130}
      testId="comments-sheet"
      maxHeight={maxHeight}
      height={height}
      title={
        <span data-testid="comments-title">
          Comments <span className="text-muted">({comments.length})</span>
        </span>
      }
      footer={
        <div className="shrink-0 border-t border-divider bg-white px-4 pb-3 pt-2.5">
          <AnimatePresence>
            {replyingTo && (
              <m.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex items-center justify-between px-1 pb-2 text-xs font-medium text-muted">
                <span className="truncate">
                  Replying to <span className="font-semibold text-ink">{replyingTo.authorName}</span>
                </span>
                <button type="button" onClick={() => setReplyingId(null)} aria-label="Cancel reply" className="-mr-2 flex h-8 w-8 items-center justify-center rounded-full">
                  <X className="h-4 w-4" />
                </button>
              </m.div>
            )}
          </AnimatePresence>
          <form onSubmit={handleSend} className="flex items-center gap-2">
            <Avatar src={userProfile?.avatar} name={userProfile?.name} size={36} />
            <div className="ds-field relative flex h-12 flex-1 items-center rounded-full bg-surface pl-4 pr-1.5">
              <input
                type="text"
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                placeholder={replyingTo ? 'Write a reply…' : 'Add a comment…'}
                aria-label="Comment"
                enterKeyHint="send"
                className="min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-subtle focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading || !newText.trim()}
                aria-label="Send comment"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-white disabled:bg-[#ffc999]"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </div>
          </form>
        </div>
      }
    >
      <div className="px-4 pb-4 pt-1">
        {post && (
          <div className="mb-4 flex gap-3 border-b border-divider pb-3.5" data-testid="comments-post-header">
            <PostAuthorAvatar post={post} size={38} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink">{post.communityName || post.authorName}</p>
              {post.content ? <CaptionBlock text={post.content} lines={3} className="mt-0.5" testId="comments-caption" /> : null}
            </div>
          </div>
        )}
        {!loaded ? (
          <RowSkeleton rows={4} />
        ) : ordered.length === 0 ? (
          <EmptyState icon={<MessageCircle />} title="No comments yet" text="Start the conversation." className="py-8" />
        ) : (
          <ul className="space-y-4">
            {ordered.map((c, i) => {
              const isReply = !!c.parentCommentId;
              const isOwner = post && c.authorId === post.authorId;
              return (
                <m.li
                  key={c.id}
                  variants={listItem}
                  initial={firstLoad ? 'hidden' : false}
                  animate="show"
                  custom={i}
                  className={`flex gap-3 ${isReply ? 'ml-11' : ''}`}
                >
                  {isOwner && post?.communityId ? (
                    <CommunityLogo communityId={post.communityId} hint={(post as any).communityLogoUrl} name={post.communityName || c.authorName} size={isReply ? 30 : 38} />
                  ) : (
                    <Avatar src={c.authorAvatar} name={c.authorName} size={isReply ? 30 : 38} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-ink">{c.authorName}</span>
                      {isOwner && <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent">Owner</span>}
                      <span className="shrink-0 text-xs text-subtle">{timeAgo(c.createdAt)}</span>
                    </div>
                    <p className="mt-0.5 break-words text-sm leading-relaxed text-ink">{c.content}</p>
                    <div className="mt-1 flex items-center gap-1">
                      <button type="button" onClick={() => setReplyingId(c.id)} className="-ml-2 flex h-8 items-center gap-1 rounded-full px-2 text-xs font-semibold text-muted">
                        <CornerDownRight className="h-3.5 w-3.5" /> Reply
                      </button>
                      {currentUser?.uid === c.authorId && (
                        <button type="button" onClick={() => handleDelete(c.id)} aria-label="Delete comment" className="flex h-8 w-8 items-center justify-center rounded-full text-subtle">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </m.li>
              );
            })}
          </ul>
        )}
      </div>
    </BottomSheet>
  );
};
