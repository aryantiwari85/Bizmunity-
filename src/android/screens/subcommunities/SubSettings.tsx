import React, { useEffect, useState } from 'react';
import { ImagePlus, X, Globe2, Lock, LogOut, Trash2, Bell } from 'lucide-react';
import type { Community } from '../../../types/bizmunity';
import type { SubCommunity, SubMember } from '../../../types/subCommunity';
import {
  updateSubDetails, setSubType, setMyNotificationsMuted, leaveSub, deleteSubCommunity, imageToDataUrl, Me, SUB_DESC_MAX, SUB_NAME_MAX,
} from '../../../firebase/subCommunityService';
import { Avatar, Button, Input, Switch, toast, confirmDialog, promptDialog } from '../../ds';
import { errText } from './SubBits';

export const SubSettings: React.FC<{
  sub: SubCommunity;
  parent: Community;
  me: Me;
  myMember: SubMember | null;
  isAdmin: boolean;
  isOwner: boolean;
  onLeft: () => void;
  onDeleted: () => void;
}> = ({ sub, parent, me, myMember, isAdmin, isOwner, onLeft, onDeleted }) => {
  const [name, setName] = useState(sub.name);
  const [desc, setDesc] = useState(sub.description || '');
  const [logo, setLogo] = useState<string | null>(sub.logoUrl || null);
  const [saving, setSaving] = useState(false);
  const [typeBusy, setTypeBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    setName(sub.name);
    setDesc(sub.description || '');
    setLogo(sub.logoUrl || null);
  }, [sub.id, sub.name, sub.description, sub.logoUrl]);
  const dirty = name !== sub.name || desc !== (sub.description || '') || (logo || null) !== (sub.logoUrl || null);
  const muted = !!myMember?.notificationsMuted;
  const isMember = myMember?.status === 'active';

  const save = async () => {
    setSaving(true);
    try {
      await updateSubDetails(sub, { name, description: desc, logoUrl: logo });
      toast('Saved', 'success');
    } catch (e) {
      toast(errText(e, "Couldn't save."), 'error');
    } finally {
      setSaving(false);
    }
  };

  const switchType = async () => {
    const to = sub.type === 'public' ? 'private' : 'public';
    const ok = await confirmDialog(
      to === 'private'
        ? { title: 'Make it private?', description: `${sub.name} disappears for everyone who isn't a member. New people can only join with an invite or your approval. Current members stay.`, confirmLabel: 'Make private', variant: 'default' }
        : { title: 'Make it public?', description: `Every member of ${parent.name} will see ${sub.name} and can join with one tap.`, confirmLabel: 'Make public', variant: 'default' },
    );
    if (!ok) return;
    setTypeBusy(true);
    try {
      await setSubType(sub, to, me);
      toast(to === 'private' ? 'Now private (invite-only)' : 'Now public', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setTypeBusy(false);
    }
  };

  const leave = async () => {
    const ok = await confirmDialog({
      title: `Leave ${sub.name}?`,
      description: sub.type === 'private' ? `You'll need a new invite to come back. You stay a member of ${parent.name}.` : `You can join again any time. You stay a member of ${parent.name}.`,
      confirmLabel: 'Leave',
      variant: 'danger',
      icon: <LogOut className="h-6 w-6" />,
    });
    if (!ok || !myMember) return;
    try {
      await leaveSub(sub, me.uid);
      toast(`You left ${sub.name}`, 'success');
      onLeft();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const del = async () => {
    const typed = await promptDialog({
      title: `Delete ${sub.name}?`,
      description: `This permanently deletes its chat, announcements, offers and members list for everyone. It can't be undone. Type the name "${sub.name}" to confirm.`,
      placeholder: sub.name,
      confirmLabel: 'Delete forever',
      variant: 'danger',
    });
    if (typed === null) return;
    if (typed.trim() !== sub.name.trim()) {
      toast("The name didn't match, nothing was deleted.", 'error');
      return;
    }
    setDeleting(true);
    try {
      await deleteSubCommunity(sub, me.uid);
      toast(`${sub.name} was deleted`, 'success');
      onDeleted();
    } catch (e) {
      toast(errText(e, "Couldn't delete it."), 'error');
      setDeleting(false);
    }
  };

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 pb-10 pt-3" data-testid="sub-settings">
      {isAdmin && (
        <section className="space-y-3 rounded-card bg-surface p-4">
          <h3 className="text-sm font-bold text-ink">Details</h3>
          <div className="flex items-center gap-3">
            <div className="relative">
              <Avatar src={logo || parent.logoUrl} name={name} size={64} rounded="tile" />
              {logo && (
                <button type="button" aria-label="Remove logo" onClick={() => setLogo(null)} className="absolute -right-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full border border-divider bg-white shadow-float">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-ink">
              <ImagePlus className="h-4 w-4" /> {logo ? 'Change logo' : 'Add logo'}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  try {
                    setLogo(await imageToDataUrl(f, 320, 120_000));
                  } catch (err) {
                    toast(errText(err), 'error');
                  }
                }}
              />
            </label>
          </div>
          <Input label="Name" value={name} maxLength={SUB_NAME_MAX} onChange={(e) => setName(e.target.value)} containerClassName="!bg-white" data-testid="sub-settings-name" />
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-ink">Description</label>
            <div className="ds-field rounded-input bg-white px-4 py-3">
              <textarea value={desc} rows={3} maxLength={SUB_DESC_MAX} onChange={(e) => setDesc(e.target.value)} className="w-full resize-none bg-transparent text-base text-ink focus:outline-none" />
            </div>
          </div>
          <Button full loading={saving} disabled={!dirty || saving || name.trim().length < 2} onClick={() => void save()} data-testid="sub-settings-save">
            Save changes
          </Button>
        </section>
      )}

      {isOwner && (
        <section className="flex items-center gap-3 rounded-card bg-surface p-4" data-testid="sub-settings-type">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-ink">{sub.type === 'private' ? <Lock className="h-5 w-5" /> : <Globe2 className="h-5 w-5" />}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-ink">Private (invite-only)</p>
            <p className="text-xs text-muted">{sub.type === 'private' ? 'Hidden from non-members. Join by invite or approval.' : `Visible to all members of ${parent.name}.`}</p>
          </div>
          <Switch checked={sub.type === 'private'} disabled={typeBusy} onChange={() => void switchType()} label="Private" testId="sub-type-switch" />
        </section>
      )}

      {isMember && (
        <section className="flex items-center gap-3 rounded-card bg-surface p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-ink"><Bell className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-ink">Mute notifications</p>
            <p className="text-xs text-muted">No alerts for chat, announcements or offers from {sub.name}.</p>
          </div>
          <Switch
            checked={muted}
            label="Mute notifications"
            testId="sub-mute-switch"
            onChange={(v) =>
              setMyNotificationsMuted(sub.id, me.uid, v)
                .then(() => toast(v ? 'Notifications muted' : 'Notifications on', 'success'))
                .catch((e) => toast(errText(e), 'error'))
            }
          />
        </section>
      )}

      <section className="space-y-2">
        {isMember && myMember?.role !== 'owner' && (
          <Button full variant="outline" icon={<LogOut className="h-4 w-4" />} onClick={() => void leave()} data-testid="sub-leave">
            Leave {sub.name}
          </Button>
        )}
        {myMember?.role === 'owner' && !isOwner ? null : null}
        {isOwner && (
          <Button full variant="danger" loading={deleting} disabled={deleting} icon={<Trash2 className="h-4 w-4" />} onClick={() => void del()} data-testid="sub-delete">
            Delete sub-community
          </Button>
        )}
        {myMember?.role === 'owner' && <p className="px-1 text-center text-xs text-muted">As the owner you can't leave. Delete it instead, or make someone a manager.</p>}
      </section>
    </div>
  );
};
