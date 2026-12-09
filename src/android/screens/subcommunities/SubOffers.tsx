import React, { useEffect, useState } from 'react';
import { Tag, Plus, ImagePlus, X, Trash2, Copy, Clock } from 'lucide-react';
import type { SubCommunity, SubOffer } from '../../../types/subCommunity';
import { subscribeOffers, postOffer, deleteOffer, imageToDataUrl, expiresLabel, tsMillis, Me } from '../../../firebase/subCommunityService';
import { BottomSheet, Button, DateField, EmptyState, Input, Skeleton, toast, confirmDialog, StaggerItem } from '../../ds';
import { errText, PhotoOverlay } from './SubBits';

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Owner/managers post offers; members see live ones with an "Expires in X days" badge. Expired ones are hidden. */
export const SubOffers: React.FC<{ sub: SubCommunity; me: Me; isAdmin: boolean }> = ({ sub, me, isAdmin }) => {
  const [list, setList] = useState<SubOffer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [viewer, setViewer] = useState<string | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    setList(null);
    return subscribeOffers(sub.id, setList, (e) => {
      setError(errText(e, "Couldn't load offers."));
      setList([]);
    });
  }, [sub.id]);
  // re-evaluate expiry every minute so an offer disappears when it runs out
  useEffect(() => {
    const t = window.setInterval(() => tick((x) => x + 1), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const live = (list || []).filter((o) => tsMillis(o.validTill) > Date.now());

  return (
    <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-8 pt-3" data-testid="sub-offers">
      {isAdmin && (
        <Button full variant="accent" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)} data-testid="sub-offer-new">
          New offer
        </Button>
      )}
      {list === null ? (
        [0, 1].map((i) => <Skeleton key={i} className="h-36 w-full rounded-card" />)
      ) : error ? (
        <EmptyState icon={<Tag />} title="Couldn't load" text={error} />
      ) : live.length === 0 ? (
        <EmptyState icon={<Tag />} title="No offers right now" text={isAdmin ? 'Share a members-only deal. It hides itself when it expires.' : 'Members-only deals will show up here.'} />
      ) : (
        live.map((o, i) => {
          const label = expiresLabel(o.validTill);
          const soon = tsMillis(o.validTill) - Date.now() < 2 * 86400000;
          return (
            <StaggerItem key={o.id} index={i}>
              <article className="overflow-hidden rounded-card border border-divider bg-white" data-testid="sub-offer">
                {o.imageUrl && <img src={o.imageUrl} alt="" onClick={() => setViewer(o.imageUrl!)} className="h-40 w-full object-cover" />}
                <div className="p-4">
                  <div className="flex items-start gap-2">
                    <h3 className="min-w-0 flex-1 text-base font-bold leading-snug text-ink">{o.title}</h3>
                    <span
                      className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold ${soon ? 'bg-[#fdecec] text-error' : 'bg-accent-soft text-accent-dark'}`}
                      data-testid="sub-offer-badge"
                    >
                      <Clock className="h-3 w-3" /> {label}
                    </span>
                  </div>
                  {o.description && <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-muted">{o.description}</p>}
                  <div className="mt-3 flex items-center gap-2">
                    {o.code && (
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(o.code!).then(() => toast('Code copied', 'success')).catch(() => {})}
                        className="flex h-9 items-center gap-1.5 rounded-full border-2 border-dashed border-accent px-3 font-mono text-sm font-bold text-accent-dark"
                        data-testid="sub-offer-code"
                      >
                        {o.code} <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <span className="flex-1 text-right text-[11px] text-subtle">
                      Valid till {new Date(tsMillis(o.validTill)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        aria-label="Delete offer"
                        className="flex h-9 w-9 items-center justify-center rounded-full text-muted"
                        onClick={async () => {
                          if (await confirmDialog({ title: 'Delete this offer?', confirmLabel: 'Delete', variant: 'danger' })) deleteOffer(sub.id, o.id).catch((e) => toast(errText(e), 'error'));
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            </StaggerItem>
          );
        })
      )}
      {isAdmin && <OfferSheet open={open} onClose={() => setOpen(false)} sub={sub} me={me} />}
      <PhotoOverlay src={viewer} onClose={() => setViewer(null)} />
    </div>
  );
};

const OfferSheet: React.FC<{ open: boolean; onClose: () => void; sub: SubCommunity; me: Me }> = ({ open, onClose, sub, me }) => {
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [code, setCode] = useState('');
  const [till, setTill] = useState(isoDay(new Date(Date.now() + 7 * 86400000)));
  const [img, setImg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setTitle('');
      setDesc('');
      setCode('');
      setImg(null);
      setTill(isoDay(new Date(Date.now() + 7 * 86400000)));
    }
  }, [open]);
  const save = async () => {
    setBusy(true);
    try {
      const [y, mo, d] = till.split('-').map(Number);
      await postOffer(sub, me, { title, description: desc, code, imageUrl: img || undefined, validTill: new Date(y, mo - 1, d, 23, 59, 59) });
      toast('Offer posted', 'success');
      onClose();
    } catch (e) {
      toast(errText(e, "Couldn't post the offer."), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <BottomSheet
      open={open}
      onClose={() => !busy && onClose()}
      title="New offer"
      testId="sub-offer-sheet"
      footer={
        <div className="p-4 pb-safe">
          <Button full size="lg" variant="accent" loading={busy} disabled={title.trim().length < 2 || busy} onClick={() => void save()} data-testid="sub-offer-save">
            Post offer
          </Button>
        </div>
      }
    >
      <div className="space-y-3 px-4 pb-4">
        <Input label="Title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. 20% off cold brew" data-testid="sub-offer-title" />
        <div>
          <label className="mb-1.5 block text-sm font-semibold text-ink">Description</label>
          <div className="ds-field rounded-input bg-surface px-4 py-3">
            <textarea value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={1000} rows={3} placeholder="Details, timings, conditions" className="w-full resize-none bg-transparent text-base text-ink placeholder:text-subtle focus:outline-none" data-testid="sub-offer-desc" />
          </div>
        </div>
        <DateField label="Valid till" value={till} onChange={setTill} mode="date" min={isoDay(new Date())} />
        <Input label="Offer code (optional)" value={code} maxLength={30} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="BREW20" data-testid="sub-offer-code-input" />
        <div className="flex items-center gap-3">
          {img ? (
            <div className="relative">
              <img src={img} alt="" className="h-20 w-20 rounded-2xl object-cover" />
              <button type="button" aria-label="Remove photo" onClick={() => setImg(null)} className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white shadow-float">
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : null}
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-surface px-4 text-sm font-semibold text-ink">
            <ImagePlus className="h-4 w-4" /> {img ? 'Change image' : 'Add image'}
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
        </div>
      </div>
    </BottomSheet>
  );
};
