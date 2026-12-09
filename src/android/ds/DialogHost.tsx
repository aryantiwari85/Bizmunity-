/** v3.4.0 renders the queued useConfirm()/useInputDialog() requests (one at a time). Mounted once in AndroidShell. */
import React, { useEffect, useState } from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import { InputDialog } from './InputDialog';
import { subscribeDialogs, settleDialog, type DialogRequest } from './dialogStore';

export const DialogHost: React.FC = () => {
  const [queue, setQueue] = useState<DialogRequest[]>([]);
  useEffect(() => subscribeDialogs(setQueue), []);
  const cur = queue[0];
  const confirmReq = cur?.kind === 'confirm' ? cur : null;
  const inputReq = cur?.kind === 'input' ? cur : null;
  // keep the last options around so the exit animation still shows the right text
  const [lastConfirm, setLastConfirm] = useState(confirmReq);
  const [lastInput, setLastInput] = useState(inputReq);
  useEffect(() => {
    if (confirmReq) setLastConfirm(confirmReq);
    if (inputReq) setLastInput(inputReq);
  }, [confirmReq, inputReq]);
  const c = confirmReq || lastConfirm;
  const i = inputReq || lastInput;
  return (
    <>
      <ConfirmDialog
        open={!!confirmReq}
        title={c?.opts.title || ''}
        description={c?.opts.description}
        confirmLabel={c?.opts.confirmLabel || (c?.opts.variant === 'danger' ? 'Delete' : 'Confirm')}
        cancelLabel={c?.opts.cancelLabel || 'Cancel'}
        variant={c?.opts.variant || 'default'}
        icon={c?.opts.icon}
        onConfirm={() => confirmReq && settleDialog(confirmReq.id, true)}
        onCancel={() => confirmReq && settleDialog(confirmReq.id, false)}
      />
      <InputDialog
        open={!!inputReq}
        {...(i?.opts || { title: '' })}
        onSubmit={(v) => inputReq && settleDialog(inputReq.id, v)}
        onCancel={() => inputReq && settleDialog(inputReq.id, null)}
      />
    </>
  );
};
