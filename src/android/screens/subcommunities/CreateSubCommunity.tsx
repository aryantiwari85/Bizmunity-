import React, { useState } from 'react';
import { Globe2, Lock, ImagePlus, X } from 'lucide-react';
import { Community } from '../../../types/bizmunity';
import { useAuth } from '../../../context/AuthContext';
import { createSubCommunity, imageToDataUrl, meFrom, SUB_DESC_MAX, SUB_NAME_MAX } from '../../../firebase/subCommunityService';
import type { SubCommunity, SubType } from '../../../types/subCommunity';
import { Button, Input, ScreenHeader, toast, Avatar } from '../../ds';
import { ErrorBanner } from '../../components/ui';
import { errText } from './SubBits';

const TYPES: { value: SubType; title: string; hint: string; icon: React.ReactNode }[] = [
  { value: 'public', title: 'Public', hint: 'Every member of the community can see it and join with one tap.', icon: <Globe2 className="h-5 w-5" /> },
  { value: 'private', title: 'Private (invite-only)', hint: "Hidden. Only people you invite (or approve) can see it.", icon: <Lock className="h-5 w-5" /> },
];

export const CreateSubCommunity: React.FC<{ parent: Community; onBack: () => void; onCreated: (s: SubCommunity) => void }> = ({ parent, onBack, onCreated }) => {
  const { currentUser, userProfile } = useAuth();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [logo, setLogo] = useState<string | null>(null);
  const [type, setType] = useState<SubType>('public');
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameOk = name.trim().length >= 2;

  const pickLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setLogoBusy(true);
    try {
      setLogo(await imageToDataUrl(f, 320, 120_000));
    } catch (err) {
      toast(errText(err, "Couldn't use that image."), 'error');
    } finally {
      setLogoBusy(false);
    }
  };

  const submit = async () => {
    const me = meFrom(currentUser, userProfile);
    if (!me || !nameOk) return;
    setBusy(true);
    setError(null);
    try {
      const sub = await createSubCommunity(parent, me, { name, description: desc, logoUrl: logo, type });
      toast(`${sub.name} created`, 'success');
      onCreated(sub);
    } catch (e) {
      setError(errText(e, "Couldn't create the sub-community."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white" data-testid="sub-create-screen">
      <ScreenHeader title="New sub-community" subtitle={`in ${parent.name}`} onBack={onBack} />
      <div className="flex-1 space-y-5 overflow-y-auto px-4 pb-6 pt-2">
        <ErrorBanner message={error} onClose={() => setError(null)} />
        <div className="flex items-center gap-4">
          <div className="relative">
            <Avatar src={logo || parent.logoUrl} name={name || parent.name} size={76} rounded="tile" />
            {logo && (
              <button type="button" onClick={() => setLogo(null)} aria-label="Remove logo" className="absolute -right-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full border border-divider bg-white text-ink shadow-float">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <label className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-surface px-4 text-sm font-semibold text-ink ${logoBusy ? 'opacity-60' : ''}`} data-testid="sub-logo-pick">
              <ImagePlus className="h-4 w-4" /> {logo ? 'Change logo' : 'Add logo'}
              <input type="file" accept="image/*" className="hidden" onChange={pickLogo} disabled={logoBusy} />
            </label>
            <p className="mt-1.5 text-xs text-muted">Optional. Without one we use {parent.name}'s logo.</p>
          </div>
        </div>

        <Input label="Name" id="sub-name" value={name} maxLength={SUB_NAME_MAX} placeholder={`e.g. ${parent.name} Regulars Club`} onChange={(e) => setName(e.target.value)} data-testid="sub-name" />
        <div>
          <label htmlFor="sub-desc" className="mb-1.5 block text-sm font-semibold text-ink">Description</label>
          <div className="ds-field rounded-input bg-surface px-4 py-3">
            <textarea
              id="sub-desc"
              value={desc}
              rows={3}
              maxLength={SUB_DESC_MAX}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="What is this group for?"
              className="w-full resize-none bg-transparent text-base text-ink placeholder:text-subtle focus:outline-none"
              data-testid="sub-desc"
            />
            <p className="text-right text-[11px] text-subtle">{desc.length}/{SUB_DESC_MAX}</p>
          </div>
        </div>

        <div role="radiogroup" aria-label="Type" className="space-y-2.5">
          <p className="text-sm font-semibold text-ink">Who can join?</p>
          {TYPES.map((t) => {
            const on = type === t.value;
            return (
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setType(t.value)}
                data-testid={`sub-type-${t.value}`}
                className={`press-soft flex w-full items-start gap-3 rounded-card border-2 p-3.5 text-left transition-colors ${on ? 'border-accent bg-accent-soft' : 'border-divider bg-white'}`}
              >
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${on ? 'bg-accent text-white' : 'bg-surface text-ink'}`}>{t.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-ink">{t.title}</span>
                  <span className="block text-xs leading-snug text-muted">{t.hint}</span>
                </span>
                <span className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-accent' : 'border-divider'}`}>
                  {on && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="shrink-0 border-t border-divider bg-white p-4 pb-safe">
        <Button full size="lg" arrow loading={busy} disabled={!nameOk || busy || logoBusy} onClick={() => void submit()} data-testid="sub-create-submit">
          {type === 'private' ? 'Create & invite members' : 'Create sub-community'}
        </Button>
      </div>
    </div>
  );
};
