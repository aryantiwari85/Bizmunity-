import React, { useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Megaphone, Tag, Calendar, Users, AlertCircle, MessageSquare, Percent, MapPin, Type } from 'lucide-react';
import { PostType, Community, PostVisibility } from '../../types/bizmunity';
import { newPostId } from '../../firebase/firestoreService';
import { enqueuePost } from '../../uploads/postUploadQueue';
import { useAuth } from '../../context/AuthContext';
import { PostEditorScreen, editorStateFromFiles, MAX_EDITOR_PHOTOS, type EditorState } from '../editor/PostEditorScreen';
import type { ExportedPhoto } from '../editor/exportPost';
import { validateImageFile, MAX_POST_PHOTO_BYTES } from '../../utils/imageCompressor';
import { ratioValue } from '../media/postRatio';
import { ImagePlus, Pencil, Loader2, X as XIcon } from 'lucide-react';
import { isPrivateCommunity } from '../../firebase/communityService';
import { isBusinessAccount } from '../../firebase/socialService';
import { Avatar, Button, Input, ScreenHeader, SegmentedControl, EASE } from '../ds';
import { Select, DateField, Switch } from '../ds/FormControls';

interface CreatePostScreenProps {
  communities: Community[];
  initialCommunityId?: string;
  onSuccess: () => void;
  onGoBack: () => void;
}

const TYPE_OPTIONS: { value: PostType; label: React.ReactNode }[] = [
  { value: 'text', label: <span className="flex items-center gap-1"><MessageSquare className="h-3.5 w-3.5" />Post</span> },
  { value: 'announcement', label: <span className="flex items-center gap-1"><Megaphone className="h-3.5 w-3.5" />Notice</span> },
  { value: 'offer', label: <span className="flex items-center gap-1"><Tag className="h-3.5 w-3.5" />Offer</span> },
  { value: 'event', label: <span className="flex items-center gap-1"><Calendar className="h-3.5 w-3.5" />Event</span> },
];

const CAPTION_MAX = 2200;

const panel = {
  initial: { opacity: 0, y: -8 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.24, ease: EASE } },
  exit: { opacity: 0, y: -6, transition: { duration: 0.15 } },
};

export const CreatePostScreen: React.FC<CreatePostScreenProps> = ({
  communities,
  initialCommunityId,
  onSuccess,
  onGoBack,
}) => {
  const { userProfile, currentUser } = useAuth();
  const [content, setContent] = useState('');
  const [postType, setPostType] = useState<PostType>('text');
  const defaultCommId = initialCommunityId || (communities.length > 0 ? communities[0].id : '');
  const [selectedCommId, setSelectedCommId] = useState(defaultCommId);
  // v3: 1–5 images (carousel). Video is not supported.
  // v3.3.0: photos are NOT uploaded here. Publish saves the post at once and the background
  // upload queue does the uploading after this screen has closed.
  const [postId] = useState(() => newPostId());
  // v3.5.0: picked photos go through the Post Editor; `images` are the flattened exports that get uploaded
  const [images, setImages] = useState<ExportedPhoto[]>([]);
  const [editorState, setEditorState] = useState<EditorState | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [opening, setOpening] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const pickPhotos = async (files: File[]) => {
    const bad = files.map((f) => validateImageFile(f, MAX_POST_PHOTO_BYTES)).filter(Boolean);
    const ok = files.filter((f) => !validateImageFile(f, MAX_POST_PHOTO_BYTES)).slice(0, MAX_EDITOR_PHOTOS);
    if (bad.length) setErrorMsg(String(bad[0]));
    else if (files.length > MAX_EDITOR_PHOTOS) setErrorMsg(`You can add up to ${MAX_EDITOR_PHOTOS} images.`);
    if (!ok.length) return;
    setOpening(true);
    try {
      setEditorState(await editorStateFromFiles(ok, null));
      setEditorOpen(true);
    } catch (e) {
      setErrorMsg("Couldn't open those photos. Try different ones.");
    } finally {
      setOpening(false);
    }
  };
  const submitted = useRef(false); // double-tap guard (state updates are async; a ref is not)
  const handedOver = useRef(false); // previews stay alive for the feed's "Posting…" card

  // Offer fields
  const [offerCode, setOfferCode] = useState('');
  const [offerDiscount, setOfferDiscount] = useState(15);
  const [offerExpiresAt, setOfferExpiresAt] = useState('');

  // Event fields
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventLocation, setEventLocation] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const canPublish = !!selectedCommId && (content.trim().length > 0 || images.length > 0 || postType !== 'text');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitted.current) return;
    if (!content.trim() && images.length === 0 && postType === 'text') {
      setErrorMsg('Please write some content or attach an image.');
      return;
    }
    if (!selectedCommId) {
      setErrorMsg('Posts must belong to a community. Please select a community.');
      return;
    }
    if (!currentUser) {
      setErrorMsg('Please sign in to publish a post.');
      return;
    }

    submitted.current = true;
    setLoading(true);
    setErrorMsg('');

    try {
      const selectedComm = communities.find((c) => c.id === selectedCommId);
      const visibility: PostVisibility = isPrivateCommunity(selectedComm)
        ? 'community'
        : userProfile?.isPrivate && !isBusinessAccount(userProfile)
          ? 'followers'
          : 'public';

      const extra: any = {};
      if (postType === 'offer') {
        extra.offerDetails = {
          code: offerCode.toUpperCase() || 'BIZDEAL',
          discountPercent: Number(offerDiscount) || 10,
          expiresAt: offerExpiresAt || new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
        };
      } else if (postType === 'event') {
        extra.eventDetails = {
          title: eventTitle || 'Community Event',
          date: eventDate || new Date().toISOString().split('T')[0],
          location: eventLocation || 'Online Meetup',
        };
      }

      // Saved on this phone right away (survives an app kill); uploads + publish run in the background.
      await enqueuePost({
        uid: currentUser.uid,
        postId,
        files: images.map((i) => i.file),
        draft: {
          ...(images.length && editorState ? { aspectRatio: editorState.ratio, mediaWidth: images[0].width, mediaHeight: images[0].height } : {}),
          ...(selectedComm?.logoUrl && /^https?:\/\//.test(selectedComm.logoUrl) && selectedComm.logoUrl.length < 2048 ? { communityLogoUrl: selectedComm.logoUrl } : {}),
          content,
          type: postType,
          communityId: selectedCommId,
          communityName: selectedComm?.name || '',
          visibility,
          extra,
          authorName: userProfile?.name,
          authorUsername: userProfile?.username,
          authorAvatar: userProfile?.avatar,
        },
      });
      handedOver.current = true;
      onSuccess();
    } catch (err: any) {
      console.error('[create-post] could not save the post on this phone', err);
      submitted.current = false;
      setLoading(false);
      setErrorMsg(String(err?.message || '') || 'Could not save the post. Please try again.');
    }
  };

  const selectedComm = communities.find((c) => c.id === selectedCommId);

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink">
      <ScreenHeader
        title="Create post"
        onBack={onGoBack}
        className="border-b border-divider"
        right={
          <Button
            size="sm"
            arrow
            onClick={(e) => {
              void handleSubmit(e as unknown as React.FormEvent);
            }}
            loading={loading}
            disabled={loading || !canPublish}
            data-testid="publish-post"
          >
            Publish
          </Button>
        }
      />

      <div className="flex-1 space-y-5 overflow-y-auto px-4 pb-safe pt-4">
        <AnimatePresence initial={false}>
          {errorMsg && (
            <m.div
              key="err"
              {...panel}
              role="alert"
              className="flex items-start gap-2.5 rounded-input bg-[#fdecec] px-4 py-3 text-sm font-medium text-error"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </m.div>
          )}
        </AnimatePresence>

        {/* Post type */}
        <SegmentedControl id="post-type" options={TYPE_OPTIONS} value={postType} onChange={setPostType} />

        {/* Community */}
        <div>
          <label htmlFor="post-community" className="mb-1.5 block text-sm font-medium text-ink">
            Community <span className="text-accent">*</span>
          </label>
          <div className="ds-field group relative flex h-14 items-center gap-3 rounded-input bg-surface px-4">
            <Users className="h-5 w-5 shrink-0 text-subtle transition-colors group-focus-within:text-accent" />
            <Select
              id="post-community"
              bare
              required
              value={selectedCommId}
              onChange={setSelectedCommId}
              sheetTitle="Post to community"
              placeholder={communities.length === 0 ? 'No communities available' : 'Choose a community'}
              options={communities.map((c) => ({ value: c.id, label: `${c.name} (@${c.handle})` }))}
            />
          </div>
          {selectedComm && isPrivateCommunity(selectedComm) && (
            <p className="mt-1.5 px-1 text-xs text-muted">Private community: only members will see this post.</p>
          )}
        </div>

        {/* Caption (v3.5.0: a real multi-line text area above the photos, 2200 characters) */}
        <div className="rounded-card bg-surface p-4">
          <div className="mb-2 flex items-center gap-2.5">
            <Avatar src={selectedComm?.logoUrl || userProfile?.avatar} name={selectedComm?.name || userProfile?.name} size={32} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{selectedComm?.name || userProfile?.name || 'You'}</p>
              <p className="truncate text-xs text-muted">{userProfile?.username ? `@${userProfile.username}` : 'Posting as you'}</p>
            </div>
          </div>
          <textarea
            rows={6}
            maxLength={CAPTION_MAX}
            value={content}
            onChange={(e) => setContent(e.target.value.slice(0, CAPTION_MAX))}
            aria-label="Caption"
            placeholder="Write something for your community..."
            className="min-h-[132px] w-full resize-y bg-transparent text-[16px] leading-[1.5] text-ink placeholder:text-subtle focus:outline-none"
            data-testid="caption-input"
          />
          <p className={`text-right text-xs tabular-nums ${content.length >= CAPTION_MAX ? 'font-semibold text-error' : content.length > CAPTION_MAX - 200 ? 'text-accent' : 'text-subtle'}`} data-testid="caption-counter">
            {content.length} / {CAPTION_MAX}
          </p>
        </div>

        {/* Photos (1-5): picked photos open the Post Editor; the edited, flattened photos are shown here */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-medium text-ink">
              Photos <span className="font-normal text-muted">(up to {MAX_EDITOR_PHOTOS})</span>
            </p>
            {images.length > 0 && (
              <button type="button" onClick={() => setEditorOpen(true)} className="flex h-8 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-xs font-semibold text-accent" data-testid="edit-photos">
                <Pencil className="h-3.5 w-3.5" /> Edit · {editorState?.ratio}
              </button>
            )}
          </div>
          {images.length === 0 ? (
            <button
              type="button"
              disabled={loading || opening}
              onClick={() => photoInput.current?.click()}
              className="flex h-28 w-full flex-col items-center justify-center gap-1.5 rounded-card border-[1.5px] border-dashed border-accent/50 bg-accent-soft/60 text-accent"
              data-testid="add-photos"
            >
              {opening ? <Loader2 className="h-6 w-6 animate-spin" /> : <ImagePlus className="h-6 w-6" />}
              <span className="text-sm font-semibold">{opening ? 'Opening editor…' : 'Add photos'}</span>
              <span className="text-[11px] text-muted">4:5 · 9:16 · 16:9 — nothing gets cut</span>
            </button>
          ) : (
            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4" data-testid="edited-photos">
              {images.map((im, i) => (
                <div key={im.preview} className="relative h-44 shrink-0 overflow-hidden rounded-2xl bg-surface-2" style={{ aspectRatio: String(ratioValue(editorState?.ratio || '4:5')) }}>
                  <img src={im.preview} alt={`Photo ${i + 1}`} className="h-full w-full object-contain" data-testid="edited-photo" data-w={im.width} data-h={im.height} />
                  <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/55 px-1.5 text-[10px] font-bold text-white">{i + 1}</span>
                </div>
              ))}
              <button
                type="button"
                onClick={() => {
                  setImages([]);
                  setEditorState(null);
                }}
                className="flex h-44 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-2xl bg-surface text-muted"
                aria-label="Remove all photos"
                data-testid="clear-photos"
              >
                <XIcon className="h-5 w-5" />
                <span className="text-[11px]">Clear</span>
              </button>
            </div>
          )}
          <input
            ref={photoInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            data-testid="photo-input"
            onChange={(e) => {
              const fs = Array.from(e.target.files || []);
              e.target.value = '';
              void pickPhotos(fs);
            }}
          />
        </div>

        <AnimatePresence initial={false} mode="popLayout">
          {postType === 'offer' && (
            <m.div key="offer" {...panel} className="space-y-3 rounded-card border border-divider bg-white p-4">
              <h4 className="flex items-center gap-2 text-sm font-bold text-ink">
                <Tag className="h-4 w-4 text-accent" /> Offer details
              </h4>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Coupon code"
                  required
                  value={offerCode}
                  onChange={(e) => setOfferCode(e.target.value.toUpperCase())}
                  placeholder="PROMO20"
                  className="font-semibold uppercase tracking-wider"
                />
                <Input
                  label="Discount %"
                  type="number"
                  min={1}
                  max={100}
                  icon={<Percent />}
                  value={offerDiscount}
                  onChange={(e) => setOfferDiscount(Number(e.target.value))}
                />
              </div>
            </m.div>
          )}

          {postType === 'event' && (
            <m.div key="event" {...panel} className="space-y-3 rounded-card border border-divider bg-white p-4">
              <h4 className="flex items-center gap-2 text-sm font-bold text-ink">
                <Calendar className="h-4 w-4 text-accent" /> Event details
              </h4>
              <Input
                label="Title"
                required
                icon={<Type />}
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                placeholder="Product Launch & Demo Session"
              />
              <DateField
                id="event-date"
                label="Date & time"
                mode="datetime"
                value={eventDate}
                onChange={setEventDate}
                min={new Date().toISOString().slice(0, 10)}
                defaultPick={new Date(Date.now() + 86400000)}
              />
              <Input
                label="Location"
                icon={<MapPin />}
                value={eventLocation}
                onChange={(e) => setEventLocation(e.target.value)}
                placeholder="Online (Google Meet)"
              />
            </m.div>
          )}
        </AnimatePresence>

        <div className="h-6" />
      </div>
      {editorOpen && editorState && (
        <PostEditorScreen
          initial={editorState}
          onCancel={() => {
            setEditorOpen(false);
            if (images.length === 0) setEditorState(null);
          }}
          onDone={(st, photos) => {
            images.forEach((im) => URL.revokeObjectURL(im.preview));
            setEditorState(st);
            setImages(photos);
            setEditorOpen(false);
          }}
        />
      )}
    </div>
  );
};
