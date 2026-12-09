import React from 'react';
import { Globe, Lock, EyeOff, UserCheck } from 'lucide-react';
import { CommunityType } from '../../types/bizmunity';
import { Toggle } from './ui';

interface Props {
  type: CommunityType;
  isHidden: boolean;
  requireApproval: boolean;
  onChange: (v: { type: CommunityType; isHidden: boolean; requireApproval: boolean }) => void;
}

/** "Community type" selector used by Create Community and Community Settings. */
export const CommunityTypeSelector: React.FC<Props> = ({ type, isHidden, requireApproval, onChange }) => {
  const opt = (t: CommunityType, icon: React.ReactNode, title: string, text: string) => (
    <button
      type="button"
      data-testid={`community-type-${t}`}
      onClick={() => onChange({ type: t, isHidden: t === 'private' ? isHidden : false, requireApproval: t === 'private' ? requireApproval : false })}
      className={`flex-1 p-3 rounded-2xl border text-left transition active:scale-[0.98] ${
        type === t
          ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/30 ring-2 ring-orange-500/20'
          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900'
      }`}
    >
      <div className={`flex items-center gap-1.5 font-bold text-xs ${type === t ? 'text-orange-600 dark:text-orange-400' : 'text-zinc-800 dark:text-zinc-200'}`}>
        {icon}
        {title}
      </div>
      <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-1 leading-snug">{text}</p>
    </button>
  );
  return (
    <div className="space-y-2.5">
      <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">Community type</label>
      <div className="flex gap-2">
        {opt('public', <Globe className="w-4 h-4" />, 'Public', 'Shows in Explore & search. Anyone joins with one tap.')}
        {opt('private', <Lock className="w-4 h-4" />, 'Private', 'Invite only. Posts & members visible to members only.')}
      </div>
      {type === 'private' && (
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/80 divide-y divide-zinc-200/70 dark:divide-zinc-800">
          <div className="p-3 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <EyeOff className="w-4 h-4 text-zinc-500 mt-0.5" />
              <div>
                <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 block">Hidden</span>
                <span className="text-[10px] text-zinc-500">Remove from search and Explore</span>
              </div>
            </div>
            <Toggle testId="toggle-hidden" label="Hidden" checked={isHidden} onChange={(v) => onChange({ type, isHidden: v, requireApproval })} />
          </div>
          <div className="p-3 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <UserCheck className="w-4 h-4 text-zinc-500 mt-0.5" />
              <div>
                <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 block">Allow "Request to join"</span>
                <span className="text-[10px] text-zinc-500">Admins approve each request (off = invite only)</span>
              </div>
            </div>
            <Toggle testId="toggle-approval" label="Request to join" checked={requireApproval} onChange={(v) => onChange({ type, isHidden, requireApproval: v })} />
          </div>
        </div>
      )}
    </div>
  );
};
