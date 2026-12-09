import React, { useState } from 'react';

export interface BizmunityLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero';
  variant?: 'icon' | 'horizontal';
  showText?: boolean;
  tagline?: string;
  animate?: boolean;
  className?: string;
  onClick?: () => void;
  /**
   * Which artwork to use. 'auto' (default) shows the navy logo on light
   * backgrounds and the white-"b" logo when the app is in dark mode.
   * 'light' always uses the navy logo (for surfaces that stay white/coloured),
   * 'dark' always uses the white-"b" logo.
   */
  tone?: 'auto' | 'light' | 'dark';
}

/*
 * Real Bizmunity logo files (raster, taken from the official logo artwork —
 * not redrawn). All live in /public/brand:
 *   bizmunity-logo.png / -dark.png        stacked lockup ("b" mark + wordmark)
 *   bizmunity-horizontal.png / -dark.png  horizontal lockup
 *   bizmunity-mark.png / -dark.png        "b" mark only
 * "-dark" = white "b" + white "biz", for dark backgrounds.
 */
const LOGO_SRC = {
  stacked: { light: '/brand/bizmunity-logo.png', dark: '/brand/bizmunity-logo-dark.png' },
  horizontal: { light: '/brand/bizmunity-horizontal.png', dark: '/brand/bizmunity-horizontal-dark.png' },
  mark: { light: '/brand/bizmunity-mark.png', dark: '/brand/bizmunity-mark-dark.png' },
};

export const BizmunityLogo: React.FC<BizmunityLogoProps> = ({
  size = 'md',
  variant = 'icon',
  showText = true,
  animate = false,
  className = '',
  onClick,
  tone = 'auto',
}) => {
  const [imageError, setImageError] = useState(false);

  // Height mappings for exact PNG renders
  const iconHeightMap = {
    xs: 'h-7 w-auto',
    sm: 'h-9 w-auto',
    md: 'h-12 w-auto',
    lg: 'h-20 w-auto',
    xl: 'h-28 w-auto',
    hero: 'h-40 w-auto',
  };

  const horizontalHeightMap = {
    xs: 'h-6 w-auto',
    sm: 'h-8 w-auto',
    md: 'h-10 w-auto',
    lg: 'h-12 w-auto',
    xl: 'h-16 w-auto',
    hero: 'h-20 w-auto',
  };

  const renderImages = (src: { light: string; dark: string }, sizeClass: string, extra: string) => {
    const base = `${sizeClass} object-contain shrink-0 ${extra}`;
    if (tone === 'light') {
      return <img src={src.light} alt="Bizmunity" draggable={false} onError={() => setImageError(true)} className={base} />;
    }
    if (tone === 'dark') {
      return <img src={src.dark} alt="Bizmunity" draggable={false} onError={() => setImageError(true)} className={base} />;
    }
    return (
      <>
        <img src={src.light} alt="Bizmunity" draggable={false} onError={() => setImageError(true)} className={`${base} dark:hidden`} />
        <img src={src.dark} alt="" aria-hidden="true" draggable={false} onError={() => setImageError(true)} className={`${base} hidden dark:block`} />
      </>
    );
  };

  // 1. HORIZONTAL LOGO
  if (variant === 'horizontal') {
    return (
      <div
        onClick={onClick}
        className={`inline-flex items-center select-none ${onClick ? 'cursor-pointer' : ''} ${className}`}
      >
        {renderImages(
          LOGO_SRC.horizontal,
          horizontalHeightMap[size],
          animate ? 'transition-transform duration-300 hover:scale-105' : ''
        )}
      </div>
    );
  }

  // 2. VERTICAL / SPLASH LOGO (stacked), or the "b" mark alone when showText is false
  return (
    <div
      onClick={onClick}
      className={`inline-flex flex-col items-center select-none ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {renderImages(
        showText ? LOGO_SRC.stacked : LOGO_SRC.mark,
        iconHeightMap[size],
        animate ? 'transition-transform duration-500 hover:scale-105' : ''
      )}
    </div>
  );
};
