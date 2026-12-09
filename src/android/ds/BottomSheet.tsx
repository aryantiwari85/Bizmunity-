import React from 'react';
import { createPortal } from 'react-dom';
import { useBackHandler } from './backStack';
import { AnimatePresence, m, useDragControls, PanInfo } from 'motion/react';
import { SPRING_SHEET } from './motion';

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  children: React.ReactNode;
  /** max height as % of the screen */
  maxHeight?: string;
  footer?: React.ReactNode;
  className?: string;
  labelledBy?: string;
  zIndex?: number;
  testId?: string;
  /** v3.4.0: fixed height (e.g. '70%') instead of fitting the content */
  height?: string;
  /** render at the app shell level (needed when the sheet's owner sits inside a positioned field) */
  portal?: boolean;
}

/** Rounded sheet with drag handle; slides up with a spring over a dimmed backdrop; drag down (or flick) dismisses. */
export const BottomSheet: React.FC<BottomSheetProps> = ({ open, onClose, title, children, maxHeight = '88%', footer, className = '', zIndex = 120, testId, height, portal = false }) => {
  const controls = useDragControls();
  // v3.4.0: Android back / ESC close the top-most sheet only
  useBackHandler(open, onClose);
  const onDragEnd = (_: any, info: PanInfo) => {
    if (info.offset.y > 110 || info.velocity.y > 600) onClose();
  };
  const node = (
    <AnimatePresence>
      {open && (
        <div className="absolute inset-0 flex flex-col justify-end" style={{ zIndex }} role="dialog" aria-modal="true" data-testid={testId}>
          <m.div
            className="absolute inset-0 bg-[#0b1b3f]/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
          />
          <m.div
            className={`relative flex w-full flex-col rounded-t-[28px] bg-white shadow-float ${className}`}
            style={{ maxHeight, height, paddingBottom: 'var(--sab)' }}
            initial={{ y: '100%' }}
            animate={{ y: 0, transition: SPRING_SHEET }}
            exit={{ y: '100%', transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }}
            drag="y"
            dragControls={controls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.9 }}
            onDragEnd={onDragEnd}
          >
            <div
              className="flex shrink-0 cursor-grab touch-none flex-col items-center pb-1 pt-2.5 no-press"
              onPointerDown={(e) => controls.start(e)}
            >
              <span className="h-1.5 w-10 rounded-full bg-divider" />
              {title && <div className="mt-3 w-full px-5 pb-2 text-center text-base font-semibold text-ink">{title}</div>}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
            {footer}
          </m.div>
        </div>
      )}
    </AnimatePresence>
  );
  const host = portal && typeof document !== 'undefined' ? document.getElementById('bz-overlay-root') : null;
  return host ? createPortal(node, host) : node;
};
