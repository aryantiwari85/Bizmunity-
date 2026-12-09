import React, { useEffect, useState } from 'react';
import { m } from 'motion/react';
import { X } from 'lucide-react';
import type { PostImage } from '../../types/bizmunity';
import { PhotoStack, StackDots } from './PhotoStack';
import { RollingNumber } from '../ds/Like';
import { useFullResImages } from '../../uploads/inlinePhotos';

/** v3.2 full-screen photo viewer: the same fanned photo stack as the post viewer, with counter and dots. */
const ImageViewer: React.FC<{ images: PostImage[]; startIndex?: number; onClose: () => void }> = ({ images: shown, startIndex = 0, onClose }) => {
  // v3.3.0: photos stored without Firebase Storage get their full 1600 px copy here
  const images = useFullResImages(shown);
  const [index, setIndex] = useState(Math.max(0, Math.min(images.length - 1, startIndex)));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <m.div
      className="fixed inset-0 z-[150] flex flex-col bg-white"
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      role="dialog"
      aria-modal="true"
      data-testid="image-viewer"
    >
      <div className="flex items-center justify-between px-4 pb-2" style={{ paddingTop: 'calc(var(--sat) + 12px)' }}>
        <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-full border border-divider bg-white text-ink">
          <X className="h-5 w-5" />
        </button>
        {images.length > 1 && (
          <span className="rounded-full bg-surface px-3 py-1.5 text-sm font-semibold text-ink" data-testid="viewer-counter">
            <RollingNumber value={index + 1} format={(n) => String(n)} />/{images.length}
          </span>
        )}
        <span className="w-11" />
      </div>
      <div className="flex flex-1 flex-col justify-center pb-10">
        <PhotoStack images={images} index={index} onIndexChange={setIndex} aspect={(images[0]?.width && images[0]?.height ? Math.min(1.25, Math.max(0.7, images[0].width / images[0].height)) : 4 / 5)} />
        <StackDots count={images.length} index={index} className="mt-6" />
      </div>
    </m.div>
  );
};

export default ImageViewer;
