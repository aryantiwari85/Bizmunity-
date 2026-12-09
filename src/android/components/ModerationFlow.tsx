import React, { useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { AlertTriangle, Ban, Clock, ArrowLeft, Check } from 'lucide-react';
import { Community, CommunityMember } from '../../types/bizmunity';
import { moderateMember } from '../../firebase/communityService';
import { ErrorBanner, MedalBadge } from './ui';
import { Avatar, Button, Chip, ProgressBar, SPRING_SHEET, EASE } from '../ds';
import { useBackHandler } from '../ds/backStack';

export type ModAction = 'suspend' | 'ban';

export const MOD_REASONS = [
  'Not following community rules',
  'Spam',
  'Abusive language / harassment',
  'Fake or misleading content',
  'Inappropriate content',
  'Other',
];
const DURATIONS = [
  { days: 1, label: '1 day' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
];

/**
 * Warning -> reason -> (duration) -> confirm. The Cloud Function refuses the action unless the
 * warning was acknowledged and a preset reason (or "Other" + text) is given.
 */
/** v3.5.0: the same warning -> reason -> confirm flow, reused for sub-community remove / mute. */
export interface ModFlowCustom {
  title: string;
  /** red (remove) vs orange (mute) */
  danger: boolean;
  /** show the 1 / 7 / 30 day chips */
  durations: boolean;
  contextLine: string;
  warnings: React.ReactNode[];
  actionLabel: (days: number) => string;
  onSubmit: (r: { preset: string; text: string; days: number }) => Promise<string>;
}

export const ModerationFlow: React.FC<{
  community: Community;
  member: CommunityMember;
  action: ModAction;
  onClose: () => void;
  onDone: (message: string) => void;
  custom?: ModFlowCustom;
}> = ({ community, member, action, onClose, onDone, custom }) => {
  const [step, setStep] = useState<'warning' | 'reason' | 'confirm'>('warning');
  const [ack, setAck] = useState(false);
  const [preset, setPreset] = useState('');
  const [other, setOther] = useState('');
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // v3.4.0: Android back / ESC step back through the flow, then close it
  useBackHandler(true, () => {
    if (busy) return;
    if (step === 'confirm') go('reason');
    else if (step === 'reason') go('warning');
    else onClose();
  });
  const isBan = custom ? custom.danger : action === 'ban';
  const showDurations = custom ? custom.durations : !isBan;
  const flowTitle = custom ? custom.title : isBan ? 'Ban member' : 'Suspend member';
  const reasonOk = preset && (preset !== 'Other' || other.trim().length >= 3);
  const reasonText = preset === 'Other' ? other.trim() : preset;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (custom) {
        onDone(await custom.onSubmit({ preset, text: reasonText, days }));
        return;
      }
      await moderateMember({
        communityId: community.id,
        uid: member.uid,
        action,
        reasonPreset: preset,
        reasonText: preset === 'Other' ? other.trim() : '',
        durationDays: isBan ? undefined : days,
        acknowledgedWarning: ack,
      });
      onDone(isBan ? `${member.name} was banned from ${community.name}.` : `${member.name} is suspended for ${days} day${days > 1 ? 's' : ''}.`);
    } catch (e: any) {
      setError(e?.message || 'The action failed.');
    } finally {
      setBusy(false);
    }
  };

  const accent = isBan ? 'text-error' : 'text-accent';
  const stepIdx = step === 'warning' ? 0 : step === 'reason' ? 1 : 2;
  // remember direction for the step slide (forward from the right, back from the left)
  const [dir, setDir] = useState(1);
  const go = (to: 'warning' | 'reason' | 'confirm') => {
    const toIdx = to === 'warning' ? 0 : to === 'reason' ? 1 : 2;
    setDir(toIdx >= stepIdx ? 1 : -1);
    setStep(to);
  };

  return (
    <m.div
      className="fixed inset-0 z-[75] flex items-end justify-center bg-[#0b1b3f]/45"
      data-testid="moderation-flow"
      data-step={step}
      role="dialog"
      aria-modal="true"
      aria-label={flowTitle}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
    >
      <m.div
        className="flex max-h-[90vh] w-full max-w-[520px] flex-col overflow-hidden rounded-t-[28px] bg-white shadow-float"
        style={{ paddingBottom: 'var(--sab, env(safe-area-inset-bottom))' }}
        initial={{ y: '100%' }}
        animate={{ y: 0, transition: SPRING_SHEET }}
      >
        <div className="flex shrink-0 justify-center pt-2.5">
          <span className="h-1.5 w-10 rounded-full bg-divider" />
        </div>
        <div className="flex shrink-0 items-center gap-3 px-4 pb-2 pt-2">
          <button
            type="button"
            onClick={() => (step === 'warning' ? onClose() : go(step === 'confirm' ? 'reason' : 'warning'))}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-divider bg-white text-ink"
            aria-label="Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className={`truncate text-title font-bold ${isBan ? 'text-error' : 'text-ink'}`}>{flowTitle}</p>
            <p className="text-xs text-muted">Step {stepIdx + 1} of 3 · {step === 'warning' ? 'Warning' : step === 'reason' ? 'Reason' : 'Confirm'}</p>
          </div>
        </div>
        <div className="shrink-0 px-4 pb-3">
          <ProgressBar pct={((stepIdx + 1) / 3) * 100} delay={0} className="h-1.5 bg-surface" barClassName={isBan ? 'bg-error' : 'bg-accent'} />
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-4 pb-4">
          <div className="flex items-center gap-3 rounded-card bg-surface p-3">
            <Avatar src={member.avatar} name={member.name} size={44} />
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-ink">
                <span className="truncate">{member.name}</span> <MedalBadge medal={member.medal} small />
              </p>
              <p className="truncate text-xs text-muted">
                {custom ? custom.contextLine : <>{(member.points || 0).toLocaleString('en-IN')} pts in {community.name}</>}
              </p>
            </div>
          </div>

          <ErrorBanner message={error} onClose={() => setError(null)} />

          <AnimatePresence mode="wait" initial={false} custom={dir}>
            <m.div
              key={step}
              custom={dir}
              initial={{ opacity: 0, x: dir * 40 }}
              animate={{ opacity: 1, x: 0, transition: { duration: 0.24, ease: EASE } }}
              exit={{ opacity: 0, x: dir * -30, transition: { duration: 0.15 } }}
              className="space-y-4"
            >
              {step === 'warning' && (
                <>
                  <div className={`rounded-card p-4 ${isBan ? 'bg-[#fdecec]' : 'bg-accent-soft'}`} data-testid="mod-warning">
                    <div className={`flex items-center gap-2 text-sm font-bold ${accent}`}>
                      {isBan ? <Ban className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />} Warning
                    </div>
                    <ul className="mt-2.5 space-y-2 text-sm leading-snug text-ink">
                      {(custom
                        ? custom.warnings
                        : isBan
                        ? [
                            <>{member.name} is removed from {community.name} permanently and can't rejoin, not even with an invite.</>,
                            <>Their <strong>{(member.points || 0).toLocaleString('en-IN')} points</strong> and medal in this community are reset to zero. This can't be undone.</>,
                            <>Points they have in other communities are not affected.</>,
                          ]
                        : [
                            <>{member.name} can't post, comment or check in here until the suspension ends.</>,
                            <>They stay a member and keep their points and medal.</>,
                            <>You can lift the suspension early at any time.</>,
                          ]
                      )
                        .concat(custom ? [] : [<>They will get a notification with the reason, and the action is recorded in the moderation log.</>])
                        .map((li, i) => (
                          <li key={i} className="flex gap-2">
                            <span className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${isBan ? 'bg-error' : 'bg-accent'}`} />
                            <span className="min-w-0">{li}</span>
                          </li>
                        ))}
                    </ul>
                  </div>
                  {community.rules && (
                    <div className="rounded-card border border-divider p-4 text-sm text-muted" data-testid="mod-rules">
                      <p className="mb-1 font-semibold text-ink">Community rules</p>
                      <p className="line-clamp-6 whitespace-pre-line">{community.rules}</p>
                    </div>
                  )}
                </>
              )}

              {step === 'reason' && (
                <div className="space-y-3">
                  <p className="text-sm font-semibold text-ink">Reason</p>
                  <div className="overflow-hidden rounded-card border border-divider" role="radiogroup">
                    {MOD_REASONS.map((r, i) => (
                      <button
                        key={r}
                        type="button"
                        role="radio"
                        aria-checked={preset === r}
                        onClick={() => setPreset(r)}
                        data-testid="mod-reason"
                        className={`press-soft flex min-h-[52px] w-full items-center justify-between gap-3 px-4 text-left text-sm font-medium ${i > 0 ? 'border-t border-divider' : ''} ${
                          preset === r ? 'bg-accent-soft text-ink' : 'bg-white text-ink'
                        }`}
                      >
                        <span className="min-w-0">{r}</span>
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                            preset === r ? 'border-accent bg-accent text-white' : 'border-divider'
                          }`}
                        >
                          {preset === r && <Check className="h-3 w-3" strokeWidth={3.5} />}
                        </span>
                      </button>
                    ))}
                  </div>
                  <AnimatePresence initial={false}>
                    {preset === 'Other' && (
                      <m.div key="other" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                        <div className="ds-field relative rounded-input bg-surface p-4">
                          <textarea
                            value={other}
                            onChange={(e) => setOther(e.target.value.slice(0, 300))}
                            placeholder="Write the reason (shown to the member)"
                            data-testid="mod-other-text"
                            aria-label="Reason"
                            rows={3}
                            className="w-full resize-none bg-transparent text-base text-ink placeholder:text-subtle focus:outline-none"
                          />
                          <p className="text-right text-[11px] text-subtle">{other.length}/300</p>
                        </div>
                      </m.div>
                    )}
                  </AnimatePresence>
                  {showDurations && (
                    <>
                      <p className="pt-1 text-sm font-semibold text-ink">Duration</p>
                      <div className="flex gap-2">
                        {DURATIONS.map((d) => (
                          <Chip
                            key={d.days}
                            active={days === d.days}
                            onClick={() => setDays(d.days)}
                            data-testid={`mod-days-${d.days}`}
                            icon={<Clock className="h-3.5 w-3.5" />}
                            className="h-11 flex-1 justify-center"
                          >
                            {d.label}
                          </Chip>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {step === 'confirm' && (
                <div className="space-y-2" data-testid="mod-confirm">
                  <p className="text-sm font-semibold text-ink">Confirm</p>
                  <div className="divide-y divide-divider rounded-card bg-surface px-4 text-sm">
                    <div className="flex justify-between gap-3 py-3">
                      <span className="text-muted">Action</span>
                      <strong className={`text-right ${accent}`}>{custom ? custom.actionLabel(days) : isBan ? 'Ban (points reset to 0)' : `Suspend for ${days} day${days > 1 ? 's' : ''}`}</strong>
                    </div>
                    <div className="flex justify-between gap-3 py-3">
                      <span className="shrink-0 text-muted">Reason</span>
                      <strong className="min-w-0 break-words text-right text-ink">{reasonText}</strong>
                    </div>
                    {showDurations && (
                      <div className="flex justify-between gap-3 py-3">
                        <span className="text-muted">Until</span>
                        <strong className="text-ink">
                          {new Date(Date.now() + days * 86400000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </strong>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </m.div>
          </AnimatePresence>
        </div>

        <div className="shrink-0 border-t border-divider p-4">
          {step === 'warning' && (
            <Button
              full
              size="lg"
              arrow
              onClick={() => {
                setAck(true);
                go('reason');
              }}
              data-testid="mod-ack"
            >
              I understand, continue
            </Button>
          )}
          {step === 'reason' && (
            <Button full size="lg" arrow disabled={!reasonOk} onClick={() => go('confirm')} data-testid="mod-continue">
              Continue
            </Button>
          )}
          {step === 'confirm' && (
            <Button
              full
              size="lg"
              haptics
              loading={busy}
              disabled={busy}
              onClick={() => {
                void submit();
              }}
              data-testid="mod-submit"
              className={isBan ? '!bg-error' : '!bg-accent'}
              icon={isBan ? <Ban className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
            >
              {flowTitle}
            </Button>
          )}
        </div>
      </m.div>
    </m.div>
  );
};
