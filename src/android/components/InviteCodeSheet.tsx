import React, { useEffect, useState } from 'react';
import { m } from 'motion/react';
import { KeyRound, CheckCircle2 } from 'lucide-react';
import { redeemInvite } from '../../firebase/communityService';
import { Sheet, ErrorBanner } from './ui';
import { Button, Input, haptic } from '../ds';

/** Join a private community with an invite code (or a code taken from an invite link / QR). */
export const InviteCodeSheet: React.FC<{
  open: boolean;
  initialCode?: string;
  onClose: () => void;
  onJoined: (communityId: string, communityName: string) => void;
}> = ({ open, initialCode = '', onClose, onJoined }) => {
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    if (open) {
      setCode(initialCode);
      setError(null);
      setDone(null);
    }
  }, [open, initialCode]);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length < 6) {
      setError('Enter the 8-character invite code.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await redeemInvite({ code: clean });
      haptic('success');
      setDone({ id: res.communityId, name: res.communityName });
    } catch (err: any) {
      setError(String(err?.message || '').replace(/\s*\[\d+\]\s*$/, '') || 'This invite code is not valid.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Join with invite code" testId="invite-code-sheet">
      {done ? (
        <div className="space-y-4 py-2 text-center" data-testid="invite-joined">
          <m.div initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }} className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#e8f6ee] text-success">
            <CheckCircle2 className="h-8 w-8" />
          </m.div>
          <p className="text-base font-semibold text-ink">You joined {done.name}!</p>
          <Button variant="primary" size="lg" arrow full onClick={() => onJoined(done.id, done.name)}>
            Open community
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-muted">Private communities are invite only. Paste the code or link an admin shared with you.</p>
          <Input
            icon={<KeyRound className="h-4 w-4" />}
            value={code}
            onChange={(e) => {
              const v = e.target.value;
              const m = v.match(/[?&]invite=([A-Za-z0-9]+)/);
              setCode((m ? m[1] : v).toUpperCase().slice(0, 12));
            }}
            autoFocus
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="e.g. 7KQ2MXPA"
            aria-label="Invite code"
            data-testid="invite-code-input"
            error={!!error}
            className="font-semibold uppercase tracking-[0.2em]"
          />
          <ErrorBanner message={error} />
          <Button type="submit" variant="primary" size="lg" arrow full loading={busy} disabled={busy} data-testid="invite-code-submit">
            Join community
          </Button>
        </form>
      )}
    </Sheet>
  );
};
