import React from 'react';
import { m } from 'motion/react';
import { listItem } from './motion';

export const Card: React.FC<React.HTMLAttributes<HTMLDivElement> & { tone?: 'white' | 'surface' | 'navy'; pad?: boolean }> = ({
  tone = 'surface',
  pad = true,
  className = '',
  children,
  ...rest
}) => (
  <div
    {...rest}
    className={`rounded-card ${tone === 'navy' ? 'bg-navy text-white' : tone === 'white' ? 'bg-white border border-divider' : 'bg-surface'} ${pad ? 'p-4' : ''} ${className}`}
  >
    {children}
  </div>
);

/** Shimmer placeholder block. */
export const Skeleton: React.FC<{ className?: string; style?: React.CSSProperties }> = ({ className = '', style }) => (
  <div className={`relative overflow-hidden bg-surface-2 ${className}`} style={style} aria-hidden>
    <div className="absolute inset-0 animate-shimmer bg-gradient-to-r from-transparent via-white/70 to-transparent" />
  </div>
);

export const PostSkeleton: React.FC = () => (
  <div className="space-y-3 px-4 py-3">
    <div className="flex items-center gap-3">
      <Skeleton className="h-10 w-10 rounded-full" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-3 w-1/3 rounded-full" />
        <Skeleton className="h-3 w-1/5 rounded-full" />
      </div>
    </div>
    <Skeleton className="aspect-[4/5] w-full rounded-card" />
    <Skeleton className="h-3 w-4/5 rounded-full" />
  </div>
);

export const RowSkeleton: React.FC<{ rows?: number }> = ({ rows = 6 }) => (
  <div className="space-y-4 px-4 py-3">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="flex items-center gap-3">
        <Skeleton className="h-12 w-12 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-2/5 rounded-full" />
          <Skeleton className="h-3 w-3/5 rounded-full" />
        </div>
      </div>
    ))}
  </div>
);

export const EmptyState: React.FC<{ icon: React.ReactNode; title: string; text?: string; action?: React.ReactNode; className?: string }> = ({
  icon,
  title,
  text,
  action,
  className = '',
}) => (
  <m.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`flex flex-col items-center px-8 py-12 text-center ${className}`}>
    <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-accent-soft text-accent [&>svg]:h-7 [&>svg]:w-7">{icon}</div>
    <h3 className="text-base font-semibold text-ink">{title}</h3>
    {text && <p className="mt-1 max-w-[260px] text-sm text-muted">{text}</p>}
    {action && <div className="mt-5">{action}</div>}
  </m.div>
);

/** Wrap list items to get the staggered fade-up once (first load). */
export const StaggerItem: React.FC<{ index: number; animate?: boolean; className?: string; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>> = ({
  index,
  animate = true,
  className = '',
  children,
  ...rest
}) =>
  animate ? (
    <m.div variants={listItem} initial="hidden" animate="show" custom={index} className={className} {...(rest as any)}>
      {children}
    </m.div>
  ) : (
    <div className={className} {...rest}>
      {children}
    </div>
  );
